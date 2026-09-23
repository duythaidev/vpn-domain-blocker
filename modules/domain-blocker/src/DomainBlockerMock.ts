import { Platform } from 'react-native';

import { DomainMatcher } from '@/lib/domain/matcher';
import { Emitter } from '@/lib/utils/emitter';
import { TUNNEL_DNS_ADDRESS } from '@/lib/config';

import type {
  BlockedEventPayload,
  DomainBlockerEvents,
  DomainBlockerNativeApi,
  NativeSettings,
  PermissionResult,
  VpnDiagnostics,
  VpnErrorCode,
  VpnStatus,
  VpnStatusPayload,
} from './types';
import { DEFAULT_NATIVE_SETTINGS } from './types';

/**
 * DomainBlockerMock — bản cài đặt thuần JS của hợp đồng native.
 *
 * VÌ SAO CẦN:
 *  1. Expo Go / web / jest không có native module -> `requireNativeModule` sẽ throw.
 *     Không có mock thì app không mở được, và toàn bộ UI trở thành code chết.
 *  2. Cho phép phát triển UI trước khi Kotlin/Swift xong (đúng thứ tự Phase 1–3).
 *  3. Là "harness in-memory" để kiểm chứng logic mà không cần máy thật —
 *     quan trọng vì máy dev này không build được Android/iOS.
 *
 * Mock dùng CHÍNH `DomainMatcher` của app, nên nếu matcher sai thì test cũng sai
 * theo đúng cách native sẽ sai. Đây là chủ ý: mock không phải "đồ chơi" mà là
 * bản mô phỏng trung thực của tầng lọc.
 */

export interface MockOptions {
  /** Độ trễ giả lập cho thao tác start/stop (ms). Đặt 0 trong test. */
  latencyMs?: number;
  /** Nếu true, `requestPermission` luôn trả về từ chối — để test nhánh lỗi. */
  denyPermission?: boolean;
  /** Nếu true, `startVpn` luôn ném lỗi — để test nhánh lỗi. */
  failStart?: boolean;
}

export class DomainBlockerMock implements DomainBlockerNativeApi {
  private readonly emitter = new Emitter<DomainBlockerEvents>();
  private readonly matcher = new DomainMatcher();
  private readonly stats = new Map<string, number>();
  private readonly options: Required<MockOptions>;

  private status: VpnStatus = 'stopped';
  private lastError: VpnErrorCode | undefined;
  private permissionGranted = false;
  private startedAt: number | undefined;
  private blockedCount = 0;
  private settings: NativeSettings = { ...DEFAULT_NATIVE_SETTINGS };

  constructor(options: MockOptions = {}) {
    this.options = {
      latencyMs: options.latencyMs ?? 220,
      denyPermission: options.denyPermission ?? false,
      failStart: options.failStart ?? false,
    };
  }

  // ---------------------------------------------------------------- sự kiện

  addListener<K extends keyof DomainBlockerEvents>(
    event: K,
    listener: DomainBlockerEvents[K],
  ): { remove: () => void } {
    const off = this.emitter.on(event, listener);
    return { remove: off };
  }

  private setStatus(status: VpnStatus, errorCode?: VpnErrorCode, message?: string): void {
    this.status = status;
    this.lastError = errorCode;
    const payload: VpnStatusPayload = { status, at: Date.now() };
    if (errorCode) payload.errorCode = errorCode;
    if (message) payload.message = message;
    this.emitter.emit('onVpnStatusChanged', payload);
  }

  private emitBlocked(domain: string, matchedRule: string, kind: 'exact' | 'wildcard'): void {
    this.blockedCount += 1;
    this.stats.set(domain, (this.stats.get(domain) ?? 0) + 1);
    const payload: BlockedEventPayload = {
      domain,
      matchedRule,
      kind,
      layer: 'dns',
      at: Date.now(),
    };
    this.emitter.emit('onDomainBlocked', payload);
  }

  private delay(): Promise<void> {
    if (this.options.latencyMs <= 0) return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, this.options.latencyMs));
  }

  // ------------------------------------------------------------- hợp đồng API

  async startVpn(domains: string[]): Promise<void> {
    this.matcher.replaceAll(domains);

    if (this.status === 'running') {
      // Idempotent: đang chạy thì chỉ đồng bộ lại danh sách.
      return;
    }

    // ⚠️ ĐÂY LÀ NƠI DUY NHẤT SINH RA `UNSUPPORTED_PLATFORM`.
    //
    // Vì sao cần: mock tồn tại để app vẫn mở được khi thiếu native module (web, Expo Go,
    // jest). Nhưng "mở được" KHÁC "chặn được". Trên web, không có VPN, không có DNS proxy,
    // không có gì được chặn cả. Nếu mock cứ báo `running` một cách vui vẻ, UI sẽ hiển thị
    // "Đang chặn" và người dùng tin rằng mình đã được bảo vệ — đúng loại lỗi im lặng mà
    // toàn bộ thiết kế của app này đang chống lại.
    //
    // Thất bại ồn ào tốt hơn thành công giả. Trên android/ios (kể cả trong Jest, nơi
    // jest-expo đặt Platform.OS = 'ios'), hàm này chạy bình thường.
    if (Platform.OS !== 'android' && Platform.OS !== 'ios') {
      this.setStatus('error', 'UNSUPPORTED_PLATFORM');
      throw new Error('UNSUPPORTED_PLATFORM');
    }

    if (!this.permissionGranted) {
      this.setStatus('error', 'PERMISSION_DENIED');
      throw new Error('PERMISSION_DENIED');
    }

    this.setStatus('starting');
    await this.delay();

    if (this.options.failStart) {
      this.setStatus('error', 'TUNNEL_START_FAILED');
      throw new Error('TUNNEL_START_FAILED');
    }

    this.startedAt = Date.now();
    this.setStatus('running');
  }

  async stopVpn(): Promise<void> {
    if (this.status === 'stopped') return;
    this.setStatus('stopping');
    await this.delay();
    this.startedAt = undefined;
    this.setStatus('stopped');
  }

  async syncDomains(domains: string[]): Promise<void> {
    this.matcher.replaceAll(domains);
  }

  async addDomain(domain: string): Promise<void> {
    this.matcher.add(domain);
  }

  async removeDomain(domain: string): Promise<void> {
    this.matcher.remove(domain);
  }

  async getStatus(): Promise<VpnStatusPayload> {
    const payload: VpnStatusPayload = { status: this.status, at: Date.now() };
    if (this.lastError) payload.errorCode = this.lastError;
    return payload;
  }

  async requestPermission(): Promise<PermissionResult> {
    await this.delay();
    if (this.options.denyPermission) {
      this.permissionGranted = false;
      return { granted: false, userConsented: false, errorCode: 'PERMISSION_DENIED' };
    }
    this.permissionGranted = true;
    return { granted: true, userConsented: true };
  }

  async isPermissionGranted(): Promise<boolean> {
    return this.permissionGranted;
  }

  async getDiagnostics(): Promise<VpnDiagnostics> {
    const now = Date.now();
    const diag: VpnDiagnostics = {
      platform: 'unsupported',
      status: this.status,
      ruleCount: this.matcher.size,
      blockedCount: this.blockedCount,
      permissionGranted: this.permissionGranted,
      ignoringBatteryOptimizations: true,
      tunnelInstalled: this.permissionGranted,
      serviceRunning: this.status === 'running',
      extensionActive: this.status === 'running',
      dnsUpstreams: [TUNNEL_DNS_ADDRESS],
      blocklistSource: 'mock (RAM)',
      isMock: true,
    };
    if (this.startedAt !== undefined) {
      diag.startedAt = this.startedAt;
      diag.uptimeMs = now - this.startedAt;
    }
    return diag;
  }

  async getBlockedCount(): Promise<number> {
    return this.blockedCount;
  }

  async resetBlockedCount(): Promise<void> {
    this.blockedCount = 0;
    this.stats.clear();
  }

  async requestIgnoreBatteryOptimizations(): Promise<boolean> {
    return true;
  }

  async isIgnoringBatteryOptimizations(): Promise<boolean> {
    return true;
  }

  async getBlockedStats(): Promise<Record<string, number>> {
    return Object.fromEntries(this.stats);
  }

  async applySettings(settings: NativeSettings): Promise<void> {
    // Sao chép + chuẩn hoá nhẹ để không giữ reference từ bên ngoài.
    this.settings = {
      ...settings,
      upstreamDns:
        settings.upstreamDns.length > 0
          ? [...settings.upstreamDns]
          : [...DEFAULT_NATIVE_SETTINGS.upstreamDns],
      maxLogEntries: Math.max(0, Math.floor(settings.maxLogEntries)),
    };
  }

  async getSettings(): Promise<NativeSettings> {
    return { ...this.settings, upstreamDns: [...this.settings.upstreamDns] };
  }

  // ------------------------------------------------------- API chỉ dùng test

  /**
   * Mô phỏng một truy vấn DNS đi qua bộ lọc.
   * Trả về `{ blocked, matchedRule }` — dùng trong test và trong màn Diagnostics
   * để người dùng thử ngay xem domain có bị chặn không mà không cần bật VPN thật.
   */
  simulateDnsQuery(hostname: string): { blocked: boolean; matchedRule: string | null } {
    const result = this.matcher.match(hostname);
    if (result.blocked && result.matchedRule) {
      this.emitBlocked(hostname, result.matchedRule, result.kind ?? 'exact');
    }
    return { blocked: result.blocked, matchedRule: result.matchedRule };
  }

  /** Ép trạng thái — test nhánh "quyền bị thu hồi giữa chừng". */
  __forcePermissionRevoked(): void {
    this.permissionGranted = false;
    if (this.status === 'running') {
      this.setStatus('error', 'PERMISSION_REVOKED');
    }
  }

  /** Danh sách rule native đang giữ — để test đồng bộ JS <-> native. */
  __rules(): string[] {
    return this.matcher.toArray();
  }

  __listenerCount(event: keyof DomainBlockerEvents): number {
    return this.emitter.listenerCount(event);
  }
}
