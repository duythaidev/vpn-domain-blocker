import { DomainBlockerMock, type MockOptions } from '@/modules/domain-blocker/src/DomainBlockerMock';
import {
  DEFAULT_NATIVE_SETTINGS,
  VPN_ERROR_MESSAGE,
  VPN_STATUSES,
  type DomainBlockerNativeApi,
  type VpnErrorCode,
  type VpnStatusPayload,
} from '@/modules/domain-blocker/src/types';

/**
 * Test HỢP ĐỒNG giữa JS và native.
 *
 * Mục đích: lớp mock phải cư xử GIỐNG HỆT những gì Kotlin/Swift được yêu cầu làm.
 * Nếu mock dễ dãi hơn native, UI sẽ chạy tốt trong test rồi vỡ khi lên máy thật.
 * Vì vậy các test dưới đây kiểm tra cả những nhánh KHÓ: từ chối quyền, start thất bại,
 * gọi lặp, gọi sai thứ tự.
 *
 * Đây cũng là lưới an toàn cho việc mirror sang Kotlin/Swift: cùng bộ test này
 * mô tả hành vi mà 2 bản native phải tái hiện.
 */

/** Độ trễ 0 để test chạy nhanh, không phải chờ setTimeout. */
function createMock(options: MockOptions = {}): DomainBlockerMock {
  return new DomainBlockerMock({ latencyMs: 0, ...options });
}

/** Thu thập sự kiện để assert sau đó. */
function collectStatusEvents(mock: DomainBlockerMock): VpnStatusPayload[] {
  const events: VpnStatusPayload[] = [];
  mock.addListener('onVpnStatusChanged', (payload) => events.push(payload));
  return events;
}

describe('DomainBlockerMock — hợp đồng API', () => {
  it('cài đặt đầy đủ mọi hàm của DomainBlockerNativeApi', () => {
    // Kiểm tra ở mức KIỂU: nếu mock thiếu hàm nào, dòng gán dưới đây sẽ lỗi biên dịch.
    const mock = createMock();
    const asApi: DomainBlockerNativeApi = mock;

    const expectedMethods: (keyof DomainBlockerNativeApi)[] = [
      'startVpn',
      'stopVpn',
      'syncDomains',
      'addDomain',
      'removeDomain',
      'getStatus',
      'requestPermission',
      'isPermissionGranted',
      'getDiagnostics',
      'getBlockedCount',
      'resetBlockedCount',
      'requestIgnoreBatteryOptimizations',
      'isIgnoringBatteryOptimizations',
      'getBlockedStats',
      'applySettings',
      'getSettings',
    ];

    for (const method of expectedMethods) {
      expect(typeof asApi[method]).toBe('function');
    }
  });

  it('mọi trạng thái đều có nhãn lỗi tiếng Việt khi cần', () => {
    for (const status of VPN_STATUSES) {
      expect(typeof status).toBe('string');
    }
    // Duyệt TẤT CẢ khoá của VPN_ERROR_MESSAGE thay vì chép tay danh sách: chép tay
    // nghĩa là thêm mã mới sẽ không được kiểm tra ở đây (và danh sách chép tay sẽ
    // lệch dần theo thời gian — đúng những gì đã xảy ra với ALREADY_RUNNING/NOT_RUNNING).
    for (const code of Object.keys(VPN_ERROR_MESSAGE) as VpnErrorCode[]) {
      expect(VPN_ERROR_MESSAGE[code].length).toBeGreaterThan(0);
    }
  });
});

describe('DomainBlockerMock — quyền VPN', () => {
  it('ban đầu chưa có quyền', async () => {
    const mock = createMock();
    await expect(mock.isPermissionGranted()).resolves.toBe(false);
  });

  it('xin quyền thành công thì quyền được cấp', async () => {
    const mock = createMock();
    const result = await mock.requestPermission();
    expect(result).toEqual({ granted: true, userConsented: true });
    await expect(mock.isPermissionGranted()).resolves.toBe(true);
  });

  it('từ chối quyền thì trả về mã lỗi cụ thể', async () => {
    const mock = createMock({ denyPermission: true });
    const result = await mock.requestPermission();
    expect(result.granted).toBe(false);
    expect(result.errorCode).toBe('PERMISSION_DENIED');
  });

  it('startVpn khi chưa có quyền thì ném lỗi và chuyển sang error', async () => {
    const mock = createMock();
    const events = collectStatusEvents(mock);

    await expect(mock.startVpn(['example.com'])).rejects.toThrow('PERMISSION_DENIED');

    const status = await mock.getStatus();
    expect(status.status).toBe('error');
    expect(status.errorCode).toBe('PERMISSION_DENIED');
    expect(events.map((e) => e.status)).toContain('error');
  });
});

describe('DomainBlockerMock — vòng đời VPN', () => {
  it('phát sự kiện theo đúng thứ tự starting -> running', async () => {
    const mock = createMock();
    await mock.requestPermission();
    const events = collectStatusEvents(mock);

    await mock.startVpn(['example.com']);

    expect(events.map((e) => e.status)).toEqual(['starting', 'running']);
  });

  it('tắt VPN phát sự kiện stopping -> stopped', async () => {
    const mock = createMock();
    await mock.requestPermission();
    await mock.startVpn(['example.com']);

    const events: string[] = [];
    mock.addListener('onVpnStatusChanged', (p) => events.push(p.status));
    await mock.stopVpn();

    expect(events).toEqual(['stopping', 'stopped']);
  });

  it('startVpn khi đang chạy là idempotent, không phát lại sự kiện', async () => {
    const mock = createMock();
    await mock.requestPermission();
    await mock.startVpn(['a.com']);

    const events: string[] = [];
    mock.addListener('onVpnStatusChanged', (p) => events.push(p.status));

    await mock.startVpn(['a.com', 'b.com']);

    expect(events).toEqual([]);
    // Nhưng danh sách chặn phải được cập nhật.
    expect(mock.__rules()).toEqual(['a.com', 'b.com']);
  });

  it('stopVpn khi đã tắt là idempotent', async () => {
    const mock = createMock();
    const events: string[] = [];
    mock.addListener('onVpnStatusChanged', (p) => events.push(p.status));

    await mock.stopVpn();

    expect(events).toEqual([]);
    await expect(mock.getStatus()).resolves.toMatchObject({ status: 'stopped' });
  });

  it('startVpn thất bại thì chuyển sang error với mã TUNNEL_START_FAILED', async () => {
    const mock = createMock({ failStart: true });
    await mock.requestPermission();

    await expect(mock.startVpn(['a.com'])).rejects.toThrow('TUNNEL_START_FAILED');
    const status = await mock.getStatus();
    expect(status.status).toBe('error');
    expect(status.errorCode).toBe('TUNNEL_START_FAILED');
  });

  it('startVpn gửi kèm danh sách -> blocklist được nạp ngay, không có cửa sổ hở', async () => {
    const mock = createMock();
    await mock.requestPermission();
    await mock.startVpn(['facebook.com', '*.tiktok.com']);

    expect(mock.__rules()).toHaveLength(2);
    expect(mock.simulateDnsQuery('facebook.com').blocked).toBe(true);
  });
});

describe('DomainBlockerMock — đồng bộ blocklist', () => {
  it('syncDomains thay sạch danh sách cũ', async () => {
    const mock = createMock();
    await mock.syncDomains(['old.com']);
    await mock.syncDomains(['new.com']);

    expect(mock.__rules()).toEqual(['new.com']);
    expect(mock.simulateDnsQuery('old.com').blocked).toBe(false);
  });

  it('addDomain và removeDomain thao tác trên tập rule hiện có', async () => {
    const mock = createMock();
    await mock.addDomain('a.com');
    await mock.addDomain('b.com');
    await mock.removeDomain('a.com');

    expect(mock.__rules()).toEqual(['b.com']);
  });

  it('diagnostics phản ánh đúng số rule đang giữ', async () => {
    const mock = createMock();
    await mock.syncDomains(['a.com', 'b.com', '*.c.com']);

    const diag = await mock.getDiagnostics();
    expect(diag.ruleCount).toBe(3);
    expect(diag.isMock).toBe(true);
  });
});

describe('DomainBlockerMock — sự kiện chặn domain', () => {
  it('phát sự kiện onDomainBlocked khi domain khớp rule', async () => {
    const mock = createMock();
    await mock.syncDomains(['facebook.com']);

    const events: { domain: string; matchedRule: string }[] = [];
    mock.addListener('onDomainBlocked', (p) =>
      events.push({ domain: p.domain, matchedRule: p.matchedRule }),
    );

    const result = mock.simulateDnsQuery('www.facebook.com');

    expect(result).toEqual({ blocked: true, matchedRule: 'facebook.com' });
    expect(events).toEqual([{ domain: 'www.facebook.com', matchedRule: 'facebook.com' }]);
  });

  it('không phát sự kiện khi domain không bị chặn', async () => {
    const mock = createMock();
    await mock.syncDomains(['facebook.com']);

    const events: unknown[] = [];
    mock.addListener('onDomainBlocked', (p) => events.push(p));

    mock.simulateDnsQuery('example.org');

    expect(events).toHaveLength(0);
  });

  it('bộ đếm chặn tăng và reset được', async () => {
    const mock = createMock();
    await mock.syncDomains(['a.com']);
    mock.simulateDnsQuery('a.com');
    mock.simulateDnsQuery('sub.a.com');

    await expect(mock.getBlockedCount()).resolves.toBe(2);

    await mock.resetBlockedCount();
    await expect(mock.getBlockedCount()).resolves.toBe(0);
  });

  it('getBlockedStats đếm theo từng domain', async () => {
    const mock = createMock();
    await mock.syncDomains(['a.com', 'b.com']);
    mock.simulateDnsQuery('a.com');
    mock.simulateDnsQuery('a.com');
    mock.simulateDnsQuery('b.com');

    await expect(mock.getBlockedStats()).resolves.toEqual({ 'a.com': 2, 'b.com': 1 });
  });
});

describe('DomainBlockerMock — cấu hình', () => {
  it('mặc định khớp với DEFAULT_NATIVE_SETTINGS', async () => {
    const mock = createMock();
    await expect(mock.getSettings()).resolves.toEqual(DEFAULT_NATIVE_SETTINGS);
  });

  it('applySettings rồi getSettings trả về đúng dữ liệu', async () => {
    const mock = createMock();
    await mock.applySettings({
      upstreamDns: ['9.9.9.9'],
      blockResponseMode: 'nxdomain',
      autoStartOnBoot: true,
      logBlockedEvents: false,
      maxLogEntries: 100,
    });

    await expect(mock.getSettings()).resolves.toEqual({
      upstreamDns: ['9.9.9.9'],
      blockResponseMode: 'nxdomain',
      autoStartOnBoot: true,
      logBlockedEvents: false,
      maxLogEntries: 100,
    });
  });

  it('danh sách DNS rỗng thì quay về mặc định (không để tunnel không có DNS)', async () => {
    const mock = createMock();
    await mock.applySettings({ ...DEFAULT_NATIVE_SETTINGS, upstreamDns: [] });

    const settings = await mock.getSettings();
    expect(settings.upstreamDns).toEqual(DEFAULT_NATIVE_SETTINGS.upstreamDns);
  });

  it('không giữ reference tới mảng của bên gọi', async () => {
    const mock = createMock();
    const dns = ['1.1.1.1'];
    await mock.applySettings({ ...DEFAULT_NATIVE_SETTINGS, upstreamDns: dns });

    // Bên gọi sửa mảng sau khi đã gửi -> native không được thấy thay đổi đó.
    dns.push('8.8.8.8');

    const settings = await mock.getSettings();
    expect(settings.upstreamDns).toEqual(['1.1.1.1']);
  });

  it('maxLogEntries âm được kẹp về 0', async () => {
    const mock = createMock();
    await mock.applySettings({ ...DEFAULT_NATIVE_SETTINGS, maxLogEntries: -5 });
    await expect(mock.getSettings()).resolves.toMatchObject({ maxLogEntries: 0 });
  });
});

describe('DomainBlockerMock — đăng ký sự kiện', () => {
  it('huỷ đăng ký thì không nhận sự kiện nữa', async () => {
    const mock = createMock();
    await mock.requestPermission();

    const events: string[] = [];
    const subscription = mock.addListener('onVpnStatusChanged', (p) => events.push(p.status));

    await mock.startVpn(['a.com']);
    expect(events).toHaveLength(2);

    subscription.remove();
    await mock.stopVpn();

    // Không nhận thêm sự kiện nào sau khi huỷ.
    expect(events).toHaveLength(2);
    expect(mock.__listenerCount('onVpnStatusChanged')).toBe(0);
  });

  it('một listener ném lỗi không làm chết các listener khác', async () => {
    const mock = createMock();
    await mock.requestPermission();

    const received: string[] = [];
    mock.addListener('onVpnStatusChanged', () => {
      throw new Error('listener hỏng');
    });
    mock.addListener('onVpnStatusChanged', (p) => received.push(p.status));

    // Phải không ném ra ngoài.
    await expect(mock.startVpn(['a.com'])).resolves.toBeUndefined();
    expect(received).toEqual(['starting', 'running']);
  });
});

describe('DomainBlockerMock — thu hồi quyền giữa chừng', () => {
  it('thu hồi quyền khi đang chạy thì chuyển sang error PERMISSION_REVOKED', async () => {
    const mock = createMock();
    await mock.requestPermission();
    await mock.startVpn(['a.com']);

    const events: VpnStatusPayload[] = [];
    mock.addListener('onVpnStatusChanged', (p) => events.push(p));

    mock.__forcePermissionRevoked();

    expect(events).toHaveLength(1);
    expect(events[0]?.status).toBe('error');
    expect(events[0]?.errorCode).toBe('PERMISSION_REVOKED');
    await expect(mock.isPermissionGranted()).resolves.toBe(false);
  });

  it('thu hồi quyền khi VPN đang tắt thì không phát sự kiện', async () => {
    const mock = createMock();
    await mock.requestPermission();

    const events: VpnStatusPayload[] = [];
    mock.addListener('onVpnStatusChanged', (p) => events.push(p));

    mock.__forcePermissionRevoked();

    expect(events).toHaveLength(0);
  });
});
