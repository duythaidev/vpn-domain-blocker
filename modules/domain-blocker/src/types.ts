/**
 * modules/domain-blocker/src/types.ts — HỢP ĐỒNG giữa JS và native.
 *
 * Đây là file quan trọng nhất của module: nó định nghĩa ranh giới.
 * Nếu sửa file này, phải sửa đồng thời:
 *   - Android: DomainBlockerModule.kt  (tên hàm + kiểu tham số)
 *   - iOS:     DomainBlockerModule.swift
 *   - Mock:    DomainBlockerMock.ts
 * Lệch một chỗ là app crash ở runtime chứ không phải lỗi compile.
 */

/** Vòng đời của VPN. `error` là trạng thái cuối, cần người dùng can thiệp. */
export type VpnStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'error';

export const VPN_STATUSES: readonly VpnStatus[] = [
  'stopped',
  'starting',
  'running',
  'stopping',
  'error',
] as const;

/** Nhãn tiếng Việt cho UI. */
export const VPN_STATUS_LABEL: Record<VpnStatus, string> = {
  stopped: 'Đang tắt',
  starting: 'Đang bật…',
  running: 'Đang chặn',
  stopping: 'Đang tắt…',
  error: 'Lỗi',
};

/**
 * Mã lỗi có cấu trúc — UI dịch sang câu hướng dẫn cụ thể, không hiện stack trace.
 *
 * ⚠️ NGUYÊN TẮC: mỗi mã ở đây PHẢI có ít nhất một nơi thực sự sinh ra nó
 * (Kotlin, Swift, hoặc lớp mock JS). Một mã được khai báo mà không ai sinh ra là
 * một lời nói dối trong hợp đồng: UI có nhánh xử lý cho một tình huống không bao giờ
 * xảy ra, và ta tưởng nhầm rằng tình huống đó đã được xử lý.
 * `__tests__/logic/platformContract.test.ts` kiểm tra bất biến này.
 *
 * Hai mã đã bị XOÁ khỏi hợp đồng vì lý do trên:
 *   - `ALREADY_RUNNING` / `NOT_RUNNING`: cả ba bản triển khai (Kotlin, Swift, mock) đều
 *     xử lý bật/tắt trùng một cách IDEMPOTENT — đúng như mô tả ở `startVpn`/`stopVpn`
 *     bên dưới. Không có nhánh nào ném hai mã này, nên chúng chỉ tạo cảm giác an toàn giả.
 */
export type VpnErrorCode =
  | 'PERMISSION_DENIED'
  | 'PERMISSION_REVOKED'
  | 'UNSUPPORTED_PLATFORM'
  | 'TUNNEL_START_FAILED'
  | 'TUNNEL_CONFIG_MISSING'
  | 'SERVICE_KILLED'
  | 'UNKNOWN';

export const VPN_ERROR_MESSAGE: Record<VpnErrorCode, string> = {
  PERMISSION_DENIED: 'Bạn đã từ chối quyền VPN. Vào Cài đặt để cấp lại.',
  PERMISSION_REVOKED: 'Quyền VPN đã bị thu hồi. Hãy bật lại để tiếp tục chặn.',
  UNSUPPORTED_PLATFORM: 'Nền tảng này không hỗ trợ chặn ở tầng VPN.',
  TUNNEL_START_FAILED: 'Không dựng được tunnel. Kiểm tra lại quyền VPN.',
  TUNNEL_CONFIG_MISSING: 'Chưa cài đặt cấu hình tunnel (iOS). Thử tắt rồi bật lại.',
  SERVICE_KILLED: 'Hệ thống đã dừng dịch vụ VPN (thường do tối ưu pin).',
  UNKNOWN: 'Có lỗi không xác định.',
};

export interface VpnStatusPayload {
  status: VpnStatus;
  errorCode?: VpnErrorCode;
  message?: string;
  /** epoch ms — dùng để UI hiển thị "vừa xong" / "2 phút trước". */
  at: number;
}

export interface BlockedEventPayload {
  /** Hostname thô lấy từ truy vấn DNS. */
  domain: string;
  /** Rule đã khớp, ở dạng chuẩn hoá. */
  matchedRule: string;
  kind: 'exact' | 'wildcard';
  layer: 'dns';
  at: number;
}

/** Sự kiện native đẩy lên JS. Tên khoá phải trùng với `Events("tên")` trong Kotlin/Swift. */
export type DomainBlockerEvents = {
  onVpnStatusChanged: (payload: VpnStatusPayload) => void;
  onDomainBlocked: (payload: BlockedEventPayload) => void;
};

export interface VpnDiagnostics {
  platform: 'android' | 'ios' | 'web' | 'unsupported';
  status: VpnStatus;
  /** Số rule native đang giữ. Nếu khác JS -> blocklist chưa đồng bộ. */
  ruleCount: number;
  blockedCount: number;
  permissionGranted: boolean;
  /** Android: đã được miễn tối ưu pin chưa. */
  ignoringBatteryOptimizations: boolean;
  /** iOS: đã cài cấu hình tunnel chưa. Android: luôn false. */
  tunnelInstalled: boolean;
  /** Android: foreground service đang chạy? */
  serviceRunning: boolean;
  /** iOS: extension có đang chạy không (theo `manager.connection.status`). */
  extensionActive: boolean;
  startedAt?: number;
  uptimeMs?: number;
  dnsUpstreams: string[];
  /** Nguồn dữ liệu native đọc blocklist (SharedPreferences / App Group). */
  blocklistSource: string;
  /** true nếu đang chạy lớp mock thay vì native thật. */
  isMock: boolean;
}

/** Kết quả xin quyền — kèm lý do để UI hiển thị đúng hướng dẫn. */
export interface PermissionResult {
  granted: boolean;
  /** Android: người dùng bấm "OK" trong dialog hệ thống. */
  userConsented: boolean;
  errorCode?: VpnErrorCode;
}

/**
 * Cách trả lời cho một truy vấn DNS bị chặn.
 *  - `sinkhole`: trả A = 0.0.0.0 / AAAA = ::  -> trình duyệt fail ngay, cảm giác "chặn" rõ.
 *  - `nxdomain`: trả NXDOMAIN (RCODE 3)     -> giống domain không tồn tại, sạch hơn về mặt DNS.
 * Mặc định `sinkhole` vì nhiều resolver/OS cache NXDOMAIN theo cách gây khó chịu.
 */
export type BlockResponseMode = 'sinkhole' | 'nxdomain';

/** Cấu hình do JS đẩy xuống native. Native tự persist (SharedPreferences / App Group). */
export interface NativeSettings {
  /** DNS thượng nguồn để forward truy vấn không bị chặn. */
  upstreamDns: string[];
  blockResponseMode: BlockResponseMode;
  /** Tự bật lại VPN sau khi khởi động máy. */
  autoStartOnBoot: boolean;
  /** Ghi log domain bị chặn. Tắt đi để tăng riêng tư (không lưu lịch sử duyệt web). */
  logBlockedEvents: boolean;
  /** Giới hạn số domain giữ trong log — tránh phình bộ nhớ. */
  maxLogEntries: number;
}

export const DEFAULT_NATIVE_SETTINGS: NativeSettings = {
  upstreamDns: ['1.1.1.1', '8.8.8.8'],
  blockResponseMode: 'sinkhole',
  autoStartOnBoot: false,
  logBlockedEvents: true,
  maxLogEntries: 500,
};

/**
 * API native. Tên hàm phải khớp CHÍNH XÁC với `AsyncFunction("tên")` bên Kotlin/Swift.
 */
export interface DomainBlockerNativeApi {
  /** Bật VPN và nạp danh sách chặn. Idempotent: gọi khi đang chạy chỉ đồng bộ lại list. */
  startVpn(domains: string[]): Promise<void>;
  /** Tắt VPN. Idempotent. */
  stopVpn(): Promise<void>;
  /** Chỉ đồng bộ danh sách chặn, không đổi trạng thái VPN. */
  syncDomains(domains: string[]): Promise<void>;
  addDomain(domain: string): Promise<void>;
  removeDomain(domain: string): Promise<void>;
  getStatus(): Promise<VpnStatusPayload>;
  /** Xin quyền VPN. Android: mở dialog hệ thống. iOS: cài/cập nhật tunnel config. */
  requestPermission(): Promise<PermissionResult>;
  isPermissionGranted(): Promise<boolean>;
  getDiagnostics(): Promise<VpnDiagnostics>;
  getBlockedCount(): Promise<number>;
  resetBlockedCount(): Promise<void>;
  /** Android: xin miễn tối ưu pin. iOS: trả về true (không có khái niệm tương đương). */
  requestIgnoreBatteryOptimizations(): Promise<boolean>;
  isIgnoringBatteryOptimizations(): Promise<boolean>;
  /** Số lần chặn theo từng domain — cho màn Diagnostics. */
  getBlockedStats(): Promise<Record<string, number>>;
  /** Đẩy cấu hình xuống native. Native tự persist để service/extension đọc được khi app tắt. */
  applySettings(settings: NativeSettings): Promise<void>;
  /** Đọc cấu hình native đang giữ — dùng để phát hiện lệch giữa JS và native. */
  getSettings(): Promise<NativeSettings>;
}
