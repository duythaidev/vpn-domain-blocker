import { create } from 'zustand';

import {
  initialVpnState,
  vpnReducer,
  type VpnAction,
  type VpnMachineState,
} from '@/lib/vpn/stateMachine';
import { getDomainBlocker } from '@/modules/domain-blocker/src';
import type {
  BlockedEventPayload,
  VpnErrorCode,
  VpnStatusPayload,
} from '@/modules/domain-blocker/src/types';

import { toNativeSettings, useSettingsStore } from './useSettingsStore';
import { useDomainStore } from './useDomainStore';

/**
 * stores/useVpnStore.ts — trạng thái VPN, KHÔNG persist.
 *
 * VÌ SAO KHÔNG PERSIST:
 *   Trạng thái VPN là sự thật của HỆ ĐIỀU HÀNH, không phải của app. Nếu persist
 *   rồi mở lại app sau khi hệ thống đã kill service, ta sẽ hiển thị "đang chặn"
 *   trong khi thực tế không có gì chạy — sai lệch nguy hiểm về mặt niềm tin.
 *   Thay vào đó, mỗi lần mở app gọi `refreshStatus()` để hỏi native.
 *
 * ĐÂY LÀ NƠI DUY NHẤT gọi native cho các thao tác người dùng. UI chỉ gọi action
 * của store, không bao giờ chạm vào module native.
 */

/** Số sự kiện "đã chặn" giữ lại cho UI. Không phải lịch sử đầy đủ (để v2). */
const RECENT_BLOCKED_LIMIT = 50;

/**
 * Danh sách mã lỗi đã biết. PHẢI khớp `VpnErrorCode` trong
 * `modules/domain-blocker/src/types.ts`.
 *
 * Thứ tự có ý nghĩa: `toErrorCode` quét chuỗi message theo thứ tự này và trả về mã
 * KHỚP ĐẦU TIÊN. Vì vậy không được để một mã là chuỗi con của mã khác đứng trước nó
 * (ví dụ `TUNNEL_START_FAILED` phải đứng trước... — hiện tại không mã nào là chuỗi con
 * của mã khác, nhưng cần nhớ quy tắc này khi thêm mã mới).
 */
const KNOWN_ERROR_CODES: VpnErrorCode[] = [
  'PERMISSION_DENIED',
  'PERMISSION_REVOKED',
  'UNSUPPORTED_PLATFORM',
  'TUNNEL_START_FAILED',
  'TUNNEL_CONFIG_MISSING',
  'SERVICE_KILLED',
  'UNKNOWN',
];

/**
 * Native ném `Error` với message là mã lỗi (ví dụ "PERMISSION_DENIED").
 * Hàm này dịch ngược lại thành mã có cấu trúc để UI xử lý.
 */
export function toErrorCode(error: unknown): VpnErrorCode {
  const message = error instanceof Error ? error.message : String(error);
  for (const code of KNOWN_ERROR_CODES) {
    if (message.includes(code)) return code;
  }
  return 'UNKNOWN';
}

interface VpnStoreState {
  machine: VpnMachineState;
  permissionGranted: boolean;
  blockedCount: number;
  recentBlocked: BlockedEventPayload[];
  /** Đang chạy mock thay vì native — UI hiển thị cảnh báo. */
  isMock: boolean;
  /** Đã hoàn tất khởi động (đăng ký listener + reconcile) chưa. */
  ready: boolean;
  /** Số rule đã đẩy xuống native lần cuối — để phát hiện lệch. */
  syncedRuleCount: number;

  init(): Promise<void>;
  dispatch(action: VpnAction): void;
  refreshStatus(): Promise<void>;
  ensurePermission(): Promise<boolean>;
  start(): Promise<void>;
  stop(): Promise<void>;
  toggle(): Promise<void>;
  syncBlocklist(): Promise<void>;
  resetBlockedCount(): Promise<void>;
  /** Ép máy trạng thái sang lỗi — dùng khi native báo quyền bị thu hồi. */
  markPermissionRevoked(): void;
}

/**
 * Promise của lần init đầu tiên. Nhờ nó, gọi `init()` nhiều lần (StrictMode,
 * hot reload, nhiều component cùng mount) cũng chỉ đăng ký listener MỘT lần.
 */
let initPromise: Promise<void> | null = null;

export const useVpnStore = create<VpnStoreState>()((set, get) => ({
  machine: initialVpnState,
  permissionGranted: false,
  blockedCount: 0,
  recentBlocked: [],
  isMock: false,
  ready: false,
  syncedRuleCount: 0,

  dispatch(action: VpnAction): void {
    set((state) => ({ machine: vpnReducer(state.machine, action) }));
  },

  async init(): Promise<void> {
    if (initPromise) return initPromise;

    initPromise = (async () => {
      const client = getDomainBlocker();
      set({ isMock: client.isMock });

      // 1. Đăng ký listener TRƯỚC khi hỏi trạng thái. Nếu làm ngược lại, ta có thể
      //    bỏ lỡ sự kiện xảy ra giữa 2 bước và UI kẹt ở trạng thái cũ.
      client.addListener('onVpnStatusChanged', (payload) => {
        set((state) => ({ machine: vpnReducer(state.machine, { type: 'NATIVE_STATUS', payload }) }));
        if (payload.status === 'error' && payload.errorCode === 'PERMISSION_REVOKED') {
          set({ permissionGranted: false });
        }
      });

      client.addListener('onDomainBlocked', (payload) => {
        set((state) => ({
          blockedCount: state.blockedCount + 1,
          recentBlocked: [payload, ...state.recentBlocked].slice(0, RECENT_BLOCKED_LIMIT),
        }));
      });

      // 2. Đẩy cấu hình xuống native trước khi bật, để service khởi động là có sẵn.
      try {
        await client.applySettings(toNativeSettings(useSettingsStore.getState()));
      } catch (error) {
        console.warn('[vpn] Không đẩy được settings xuống native:', error);
      }

      // 3. Hỏi sự thật từ native và reconcile.
      const [status, permission, blocked] = await Promise.all([
        safeCall(() => client.getStatus(), { status: 'stopped' as const, at: 0 }),
        safeCall(() => client.isPermissionGranted(), false),
        safeCall(() => client.getBlockedCount(), 0),
      ]);

      set((state) => ({
        machine: vpnReducer(state.machine, { type: 'RECONCILE', payload: status }),
        permissionGranted: permission,
        blockedCount: blocked,
        ready: true,
      }));

      // 4. Đồng bộ blocklist ngay, phòng trường hợp app bị kill lần trước
      //    giữa lúc đang ghi.
      await get().syncBlocklist();
    })();

    return initPromise;
  },

  async refreshStatus(): Promise<void> {
    const client = getDomainBlocker();
    const status = await safeCall<VpnStatusPayload>(
      () => client.getStatus(),
      { status: 'stopped', at: 0 },
    );
    set((state) => ({ machine: vpnReducer(state.machine, { type: 'RECONCILE', payload: status }) }));
  },

  async ensurePermission(): Promise<boolean> {
    const client = getDomainBlocker();
    if (await client.isPermissionGranted()) {
      set({ permissionGranted: true });
      return true;
    }
    const result = await client.requestPermission();
    set({ permissionGranted: result.granted });
    return result.granted;
  },

  async start(): Promise<void> {
    const client = getDomainBlocker();

    // Bước 1: quyền. Không có quyền thì bật VPN chắc chắn thất bại, nên chặn sớm
    // và đưa ra thông điệp cụ thể thay vì để native ném lỗi khó hiểu.
    const granted = await get().ensurePermission();
    if (!granted) {
      set((state) => ({
        machine: vpnReducer(state.machine, {
          type: 'NATIVE_STATUS',
          payload: { status: 'error', errorCode: 'PERMISSION_DENIED', at: Date.now() },
        }),
      }));
      return;
    }

    get().dispatch({ type: 'USER_START' });

    try {
      // Bước 2: gửi kèm danh sách ngay trong lệnh start -> tránh khoảng thời gian
      // tunnel đã bật nhưng blocklist còn rỗng (mọi thứ đi qua tự do).
      const domains = useDomainStore.getState().domains;
      await client.startVpn(domains);
      set({ syncedRuleCount: domains.length });
      await get().refreshStatus();
    } catch (error) {
      const errorCode = toErrorCode(error);
      set((state) => ({
        machine: vpnReducer(state.machine, {
          type: 'NATIVE_STATUS',
          payload: { status: 'error', errorCode, at: Date.now() },
        }),
      }));
    }
  },

  async stop(): Promise<void> {
    get().dispatch({ type: 'USER_STOP' });
    try {
      await getDomainBlocker().stopVpn();
    } catch (error) {
      console.warn('[vpn] stopVpn lỗi:', error);
    }
    // Luôn hỏi lại native thay vì tự đoán — hệ thống có thể đã dừng từ trước.
    await get().refreshStatus();
  },

  async toggle(): Promise<void> {
    const { status } = get().machine;
    if (status === 'running' || status === 'starting') {
      await get().stop();
    } else {
      await get().start();
    }
  },

  async syncBlocklist(): Promise<void> {
    const domains = useDomainStore.getState().domains;
    try {
      await getDomainBlocker().syncDomains(domains);
      set({ syncedRuleCount: domains.length });
    } catch (error) {
      console.warn('[vpn] syncDomains lỗi:', error);
    }
  },

  async resetBlockedCount(): Promise<void> {
    await safeCall(() => getDomainBlocker().resetBlockedCount(), undefined);
    set({ blockedCount: 0, recentBlocked: [] });
  },

  markPermissionRevoked(): void {
    set((state) => ({
      permissionGranted: false,
      machine: vpnReducer(state.machine, { type: 'PERMISSION_REVOKED' }),
    }));
  },
}));

/**
 * Gọi một hàm async có thể ném lỗi, trả về giá trị mặc định nếu lỗi.
 * Dùng cho các lệnh "chỉ để hiển thị": không nên làm sập UI khi native vắng mặt.
 */
async function safeCall<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (__DEV__) console.warn('[vpn] safeCall thất bại:', error);
    return fallback;
  }
}

/** Cho test reset trạng thái module giữa các case. */
export function __resetVpnInitForTesting(): void {
  initPromise = null;
}
