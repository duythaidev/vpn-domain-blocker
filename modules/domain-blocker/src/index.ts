import { Platform } from 'react-native';
import { requireNativeModule, type EventSubscription } from 'expo-modules-core';

import { DomainBlockerMock } from './DomainBlockerMock';
import type { DomainBlockerEvents, DomainBlockerNativeApi, NativeSettings } from './types';

/**
 * modules/domain-blocker/src/index.ts — cửa duy nhất để app nói chuyện với native.
 *
 * QUYẾT ĐỊNH THIẾT KẾ:
 *  - `requireNativeModule` NÉM LỖI nếu module không có trong binary (Expo Go, web, jest).
 *    Vì vậy phải bọc try/catch và hạ cấp xuống `DomainBlockerMock`.
 *  - App KHÔNG được import trực tiếp `expo-modules-core` ở nơi khác. Mọi thứ đi qua đây.
 *    Nhờ vậy chỉ có 1 chỗ biết về sự tồn tại của native, và chỉ 1 chỗ cần sửa khi
 *    đổi hợp đồng.
 *  - `addListener` được chuẩn hoá về cùng một chữ ký cho cả native lẫn mock.
 *    Native trả `EventSubscription` (có `.remove()`), mock cũng trả `{ remove() }`
 *    => code UI gọi `.remove()` mà không cần rẽ nhánh.
 */

export interface DomainBlockerClient extends DomainBlockerNativeApi {
  /** true khi đang chạy mock — UI hiển thị cảnh báo "chế độ mô phỏng". */
  readonly isMock: boolean;
  addListener<K extends keyof DomainBlockerEvents>(
    event: K,
    listener: DomainBlockerEvents[K],
  ): { remove: () => void };
}

/** Hình dạng thật của module native: hợp đồng API + addListener của expo-modules-core. */
type NativeDomainBlocker = DomainBlockerNativeApi & {
  addListener<K extends keyof DomainBlockerEvents>(
    event: K,
    listener: DomainBlockerEvents[K],
  ): EventSubscription;
};

const NATIVE_MODULE_NAME = 'DomainBlocker';

/** Nền tảng có hỗ trợ native module không. Web thì không. */
function platformSupportsNative(): boolean {
  return Platform.OS === 'android' || Platform.OS === 'ios';
}

function loadNativeModule(): NativeDomainBlocker | null {
  if (!platformSupportsNative()) return null;
  try {
    const mod = requireNativeModule<NativeDomainBlocker>(NATIVE_MODULE_NAME);
    return mod;
  } catch (error) {
    // Đây là nhánh BÌNH THƯỜNG khi dev bằng Expo Go, không phải lỗi.
    if (__DEV__) {
      console.log(
        `[domain-blocker] Không tìm thấy native module "${NATIVE_MODULE_NAME}", ` +
          `chuyển sang chế độ mô phỏng. Chi tiết: ${String(error)}`,
      );
    }
    return null;
  }
}

class NativeClient implements DomainBlockerClient {
  readonly isMock = false;
  constructor(private readonly native: NativeDomainBlocker) {}

  startVpn(domains: string[]): Promise<void> {
    return this.native.startVpn(domains);
  }
  stopVpn(): Promise<void> {
    return this.native.stopVpn();
  }
  syncDomains(domains: string[]): Promise<void> {
    return this.native.syncDomains(domains);
  }
  addDomain(domain: string): Promise<void> {
    return this.native.addDomain(domain);
  }
  removeDomain(domain: string): Promise<void> {
    return this.native.removeDomain(domain);
  }
  getStatus(): ReturnType<DomainBlockerNativeApi['getStatus']> {
    return this.native.getStatus();
  }
  requestPermission(): ReturnType<DomainBlockerNativeApi['requestPermission']> {
    return this.native.requestPermission();
  }
  isPermissionGranted(): Promise<boolean> {
    return this.native.isPermissionGranted();
  }
  getDiagnostics(): ReturnType<DomainBlockerNativeApi['getDiagnostics']> {
    return this.native.getDiagnostics();
  }
  getBlockedCount(): Promise<number> {
    return this.native.getBlockedCount();
  }
  resetBlockedCount(): Promise<void> {
    return this.native.resetBlockedCount();
  }
  requestIgnoreBatteryOptimizations(): Promise<boolean> {
    return this.native.requestIgnoreBatteryOptimizations();
  }
  isIgnoringBatteryOptimizations(): Promise<boolean> {
    return this.native.isIgnoringBatteryOptimizations();
  }
  getBlockedStats(): Promise<Record<string, number>> {
    return this.native.getBlockedStats();
  }
  applySettings(settings: NativeSettings): Promise<void> {
    return this.native.applySettings(settings);
  }
  getSettings(): Promise<NativeSettings> {
    return this.native.getSettings();
  }

  addListener<K extends keyof DomainBlockerEvents>(
    event: K,
    listener: DomainBlockerEvents[K],
  ): { remove: () => void } {
    const sub = this.native.addListener(event, listener);
    return { remove: () => sub.remove() };
  }
}

class MockClient implements DomainBlockerClient {
  readonly isMock = true;
  /** Giữ tham chiếu công khai để màn Diagnostics gọi `simulateDnsQuery`. */
  readonly mock: DomainBlockerMock;
  constructor(mock: DomainBlockerMock) {
    this.mock = mock;
  }

  startVpn(domains: string[]): Promise<void> {
    return this.mock.startVpn(domains);
  }
  stopVpn(): Promise<void> {
    return this.mock.stopVpn();
  }
  syncDomains(domains: string[]): Promise<void> {
    return this.mock.syncDomains(domains);
  }
  addDomain(domain: string): Promise<void> {
    return this.mock.addDomain(domain);
  }
  removeDomain(domain: string): Promise<void> {
    return this.mock.removeDomain(domain);
  }
  getStatus(): ReturnType<DomainBlockerNativeApi['getStatus']> {
    return this.mock.getStatus();
  }
  requestPermission(): ReturnType<DomainBlockerNativeApi['requestPermission']> {
    return this.mock.requestPermission();
  }
  isPermissionGranted(): Promise<boolean> {
    return this.mock.isPermissionGranted();
  }
  getDiagnostics(): ReturnType<DomainBlockerNativeApi['getDiagnostics']> {
    return this.mock.getDiagnostics();
  }
  getBlockedCount(): Promise<number> {
    return this.mock.getBlockedCount();
  }
  resetBlockedCount(): Promise<void> {
    return this.mock.resetBlockedCount();
  }
  requestIgnoreBatteryOptimizations(): Promise<boolean> {
    return this.mock.requestIgnoreBatteryOptimizations();
  }
  isIgnoringBatteryOptimizations(): Promise<boolean> {
    return this.mock.isIgnoringBatteryOptimizations();
  }
  getBlockedStats(): Promise<Record<string, number>> {
    return this.mock.getBlockedStats();
  }
  applySettings(settings: NativeSettings): Promise<void> {
    return this.mock.applySettings(settings);
  }
  getSettings(): Promise<NativeSettings> {
    return this.mock.getSettings();
  }

  addListener<K extends keyof DomainBlockerEvents>(
    event: K,
    listener: DomainBlockerEvents[K],
  ): { remove: () => void } {
    return this.mock.addListener(event, listener);
  }
}

let client: DomainBlockerClient | null = null;

/** Lấy client dùng chung. Khởi tạo lười, chỉ 1 lần cho cả vòng đời app. */
export function getDomainBlocker(): DomainBlockerClient {
  if (client) return client;
  const native = loadNativeModule();
  client = native ? new NativeClient(native) : new MockClient(new DomainBlockerMock());
  return client;
}

/**
 * Cho test bơm client giả.
 * Nhận cả `DomainBlockerMock` (tiện cho test) lẫn một `DomainBlockerClient` tự viết
 * (dùng khi cần giả lập hành vi lỗi mà mock chuẩn không có).
 */
export function __setDomainBlockerForTesting(
  next: DomainBlockerClient | DomainBlockerMock | null,
): void {
  if (next === null) {
    client = null;
    return;
  }
  client = next instanceof DomainBlockerMock ? new MockClient(next) : next;
}

/** Truy cập mock hiện tại (nếu có) để gọi `simulateDnsQuery` trong màn Diagnostics. */
export function getMockInstance(): DomainBlockerMock | null {
  const current = client;
  if (current instanceof MockClient) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (current as unknown as { mock: DomainBlockerMock }).mock;
  }
  return null;
}

export { DomainBlockerMock } from './DomainBlockerMock';
export * from './types';
