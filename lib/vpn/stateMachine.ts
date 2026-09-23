import type { VpnErrorCode, VpnStatus, VpnStatusPayload } from '@/modules/domain-blocker/src/types';

/**
 * lib/vpn/stateMachine.ts — máy trạng thái VPN, viết thuần (pure).
 *
 * VÌ SAO TÁCH RA:
 *   Trạng thái VPN bị thay đổi từ HAI nguồn: thao tác người dùng (JS) và sự kiện
 *   hệ thống (native đẩy lên, ví dụ người dùng thu hồi quyền, hệ thống kill service).
 *   Nếu để logic rải rác trong store, rất dễ sinh trạng thái vô lý:
 *     - "đang bật" trong khi native báo đã dừng
 *     - spinner quay mãi vì sự kiện `running` bị nuốt
 *   Gom vào một reducer thuần => test được toàn bộ ma trận chuyển trạng thái
 *   mà không cần máy thật, không cần native.
 *
 * Mô hình: trạng thái = { status, errorCode } + cờ `busy` suy ra được.
 */

export interface VpnMachineState {
  status: VpnStatus;
  errorCode?: VpnErrorCode;
  errorMessage?: string;
  /** epoch ms, chỉ có khi status === 'running'. */
  startedAt?: number;
  /** Số lần native báo trạng thái — dùng để phát hiện "sự kiện đến muộn". */
  revision: number;
}

export const initialVpnState: VpnMachineState = {
  status: 'stopped',
  revision: 0,
};

/**
 * Ma trận chuyển trạng thái hợp lệ.
 * Quy tắc: mọi trạng thái đều có thể về `stopped` (hệ thống có thể kill bất cứ lúc nào),
 * nhưng chỉ được vào `running` từ `starting`.
 */
const TRANSITIONS: Record<VpnStatus, readonly VpnStatus[]> = {
  stopped: ['starting', 'stopped', 'error'],
  starting: ['running', 'stopped', 'error'],
  running: ['stopping', 'stopped', 'error', 'starting'],
  stopping: ['stopped', 'error'],
  error: ['starting', 'stopped', 'error'],
};

export function canTransition(from: VpnStatus, to: VpnStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Trạng thái đang có thao tác dở dang -> UI nên disable nút và hiện spinner. */
export function isBusy(status: VpnStatus): boolean {
  return status === 'starting' || status === 'stopping';
}

/** Có coi như đang bảo vệ không. Dùng cho badge + logic chặn thao tác. */
export function isActive(status: VpnStatus): boolean {
  return status === 'running' || status === 'starting';
}

export type VpnAction =
  /** Người dùng bấm bật. */
  | { type: 'USER_START' }
  /** Người dùng bấm tắt. */
  | { type: 'USER_STOP' }
  /** Native báo trạng thái mới (nguồn sự thật). */
  | { type: 'NATIVE_STATUS'; payload: VpnStatusPayload }
  /** Đồng bộ lại trạng thái khi mở app (reconcile). */
  | { type: 'RECONCILE'; payload: VpnStatusPayload }
  /** Quyền VPN bị thu hồi. */
  | { type: 'PERMISSION_REVOKED' };

/**
 * Reducer. Luôn trả về state mới (không mutate) để Zustand so sánh reference.
 *
 * Điểm quan trọng: sự kiện từ NATIVE luôn thắng trạng thái do người dùng khởi tạo,
 * vì native là nguồn sự thật duy nhất (nó biết hệ điều hành đang thực sự làm gì).
 */
export function vpnReducer(state: VpnMachineState, action: VpnAction): VpnMachineState {
  switch (action.type) {
    case 'USER_START': {
      if (state.status === 'running' || state.status === 'starting') return state;
      return { status: 'starting', revision: state.revision + 1 };
    }

    case 'USER_STOP': {
      if (state.status === 'stopped' || state.status === 'stopping') return state;
      return { status: 'stopping', revision: state.revision + 1 };
    }

    case 'NATIVE_STATUS':
    case 'RECONCILE': {
      const { payload } = action;
      // Bỏ qua sự kiện đến muộn (revision thấp hơn) — có thể xảy ra khi
      // listener được đăng ký lại và native replay trạng thái cũ.
      if (action.type === 'RECONCILE' && payload.at < state.revision) {
        return state;
      }

      const next: VpnMachineState = {
        status: payload.status,
        revision: payload.at,
      };
      if (payload.errorCode) next.errorCode = payload.errorCode;
      if (payload.message) next.errorMessage = payload.message;
      if (payload.status === 'running') {
        next.startedAt = state.startedAt ?? Date.now();
      }
      return next;
    }

    case 'PERMISSION_REVOKED': {
      return {
        status: 'error',
        errorCode: 'PERMISSION_REVOKED',
        revision: state.revision + 1,
      };
    }

    default: {
      // Với `noFallthroughCasesInSwitch` + union kín, nhánh này không bao giờ chạy
      // ở runtime; giữ lại để TypeScript bắt được việc thêm action mới mà quên xử lý.
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

/**
 * Tính trạng thái hiển thị cuối cùng sau khi hợp nhất trạng thái JS với dữ liệu native.
 * Dùng khi mở app: JS có thể nghĩ VPN đang chạy (do persist) nhưng native đã chết.
 */
export function reconcile(current: VpnMachineState, native: VpnStatusPayload): VpnMachineState {
  return vpnReducer(current, { type: 'RECONCILE', payload: native });
}

/** Mô tả ngắn cho UI: nút bấm và badge. */
export function describeStatus(state: VpnMachineState): {
  label: string;
  detail: string;
  tone: 'neutral' | 'ok' | 'warn' | 'danger';
} {
  switch (state.status) {
    case 'running':
      return { label: 'Đang chặn', detail: 'VPN đang bật và danh sách đã được nạp.', tone: 'ok' };
    case 'starting':
      return { label: 'Đang bật…', detail: 'Đang xin quyền và dựng tunnel.', tone: 'warn' };
    case 'stopping':
      return { label: 'Đang tắt…', detail: 'Đang đóng tunnel.', tone: 'warn' };
    case 'error':
      return {
        label: 'Lỗi',
        detail: state.errorMessage ?? 'Cần bạn xử lý thủ công.',
        tone: 'danger',
      };
    case 'stopped':
    default:
      return { label: 'Đang tắt', detail: 'Chưa có domain nào bị chặn.', tone: 'neutral' };
  }
}
