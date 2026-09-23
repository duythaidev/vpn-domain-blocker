import { isValidIpv4, toNativeSettings, useSettingsStore } from '@/stores/useSettingsStore';
import { DEFAULT_NATIVE_SETTINGS } from '@/modules/domain-blocker/src/types';
import { MemoryKVStore, __setKVForTesting } from '@/lib/storage/kv';

/** Test cho store cài đặt: validate DNS và chuyển đổi sang payload native. */

beforeEach(() => {
  __setKVForTesting(new MemoryKVStore());
  useSettingsStore.getState().resetToDefaults();
});

describe('isValidIpv4', () => {
  it('nhận địa chỉ hợp lệ', () => {
    expect(isValidIpv4('1.1.1.1')).toBe(true);
    expect(isValidIpv4('192.168.0.1')).toBe(true);
    expect(isValidIpv4('0.0.0.0')).toBe(true);
    expect(isValidIpv4('255.255.255.255')).toBe(true);
  });

  it('từ chối địa chỉ sai', () => {
    expect(isValidIpv4('256.1.1.1')).toBe(false);
    expect(isValidIpv4('1.1.1')).toBe(false);
    expect(isValidIpv4('1.1.1.1.1')).toBe(false);
    expect(isValidIpv4('abc')).toBe(false);
    expect(isValidIpv4('')).toBe(false);
    expect(isValidIpv4('1.1.1.-1')).toBe(false);
  });

  it('cắt khoảng trắng thừa', () => {
    expect(isValidIpv4('  8.8.8.8  ')).toBe(true);
  });
});

describe('setUpstreamDns', () => {
  it('lưu danh sách hợp lệ', () => {
    useSettingsStore.getState().setUpstreamDns(['9.9.9.9', '1.0.0.1']);
    expect(useSettingsStore.getState().upstreamDns).toEqual(['9.9.9.9', '1.0.0.1']);
  });

  it('lọc bỏ giá trị không hợp lệ', () => {
    useSettingsStore.getState().setUpstreamDns(['9.9.9.9', 'không-phải-ip', '']);
    expect(useSettingsStore.getState().upstreamDns).toEqual(['9.9.9.9']);
  });

  it('quay về mặc định nếu không còn DNS nào hợp lệ', () => {
    // Quan trọng: tunnel không được phép chạy mà không có DNS thượng nguồn,
    // nếu không mọi truy vấn sẽ bị treo.
    useSettingsStore.getState().setUpstreamDns(['rác']);
    expect(useSettingsStore.getState().upstreamDns).toEqual(DEFAULT_NATIVE_SETTINGS.upstreamDns);
  });

  it('giới hạn tối đa 3 DNS', () => {
    useSettingsStore.getState().setUpstreamDns(['1.1.1.1', '8.8.8.8', '9.9.9.9', '1.0.0.1']);
    expect(useSettingsStore.getState().upstreamDns).toHaveLength(3);
  });

  it('cắt khoảng trắng', () => {
    useSettingsStore.getState().setUpstreamDns(['  9.9.9.9  ']);
    expect(useSettingsStore.getState().upstreamDns).toEqual(['9.9.9.9']);
  });
});

describe('setMaxLogEntries', () => {
  it('kẹp trong khoảng 0..5000', () => {
    useSettingsStore.getState().setMaxLogEntries(-10);
    expect(useSettingsStore.getState().maxLogEntries).toBe(0);

    useSettingsStore.getState().setMaxLogEntries(99_999);
    expect(useSettingsStore.getState().maxLogEntries).toBe(5000);

    useSettingsStore.getState().setMaxLogEntries(250.7);
    expect(useSettingsStore.getState().maxLogEntries).toBe(250);
  });
});

describe('hydrateFromNative', () => {
  it('ghi đè toàn bộ state bằng dữ liệu native', () => {
    useSettingsStore.getState().hydrateFromNative({
      upstreamDns: ['9.9.9.9'],
      blockResponseMode: 'nxdomain',
      autoStartOnBoot: true,
      logBlockedEvents: false,
      maxLogEntries: 42,
    });

    const state = useSettingsStore.getState();
    expect(state.upstreamDns).toEqual(['9.9.9.9']);
    expect(state.blockResponseMode).toBe('nxdomain');
    expect(state.autoStartOnBoot).toBe(true);
    expect(state.logBlockedEvents).toBe(false);
    expect(state.maxLogEntries).toBe(42);
  });
});

describe('toNativeSettings', () => {
  it('chuyển state thành payload phẳng', () => {
    useSettingsStore.getState().setBlockResponseMode('nxdomain');
    const payload = toNativeSettings(useSettingsStore.getState());

    expect(payload).toEqual({
      upstreamDns: DEFAULT_NATIVE_SETTINGS.upstreamDns,
      blockResponseMode: 'nxdomain',
      autoStartOnBoot: false,
      logBlockedEvents: true,
      maxLogEntries: 500,
    });
  });

  it('payload không chứa hàm (chỉ dữ liệu thuần, gửi được qua bridge)', () => {
    const payload = toNativeSettings(useSettingsStore.getState());
    for (const value of Object.values(payload)) {
      expect(['string', 'number', 'boolean', 'object']).toContain(typeof value);
    }
    expect(JSON.parse(JSON.stringify(payload))).toEqual(payload);
  });
});

describe('resetToDefaults', () => {
  it('khôi phục mọi giá trị mặc định', () => {
    useSettingsStore.getState().setBlockResponseMode('nxdomain');
    useSettingsStore.getState().setAutoStartOnBoot(true);
    useSettingsStore.getState().setLogBlockedEvents(false);

    useSettingsStore.getState().resetToDefaults();

    const state = useSettingsStore.getState();
    expect(state.blockResponseMode).toBe('sinkhole');
    expect(state.autoStartOnBoot).toBe(false);
    expect(state.logBlockedEvents).toBe(true);
  });
});
