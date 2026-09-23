import { MemoryKVStore, __setKVForTesting } from '@/lib/storage/kv';
import { __setDomainBlockerForTesting, getDomainBlocker } from '@/modules/domain-blocker/src';
import { DomainBlockerMock } from '@/modules/domain-blocker/src/DomainBlockerMock';
import { useDomainStore } from '@/stores/useDomainStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { __resetVpnInitForTesting, toErrorCode, useVpnStore } from '@/stores/useVpnStore';

/**
 * Test cho `useVpnStore` — lớp điều phối giữa UI và native.
 *
 * Trọng tâm: các NHÁNH LỖI và các tình huống đua dữ liệu. Đường đi thành công
 * thì dễ đúng; thứ làm app VPN hỏng là: quyền bị từ chối, native ném lỗi,
 * sự kiện đến không đúng thứ tự.
 */

function setup(options: { denyPermission?: boolean; failStart?: boolean } = {}): DomainBlockerMock {
  __setKVForTesting(new MemoryKVStore());
  useDomainStore.setState({ domains: [] });
  useSettingsStore.getState().resetToDefaults();

  const mock = new DomainBlockerMock({ latencyMs: 0, ...options });
  __setDomainBlockerForTesting(mock);
  __resetVpnInitForTesting();

  useVpnStore.setState({
    machine: { status: 'stopped', revision: 0 },
    permissionGranted: false,
    blockedCount: 0,
    recentBlocked: [],
    isMock: false,
    ready: false,
    syncedRuleCount: 0,
  });

  return mock;
}

describe('init', () => {
  it('phát hiện đang chạy mock và đánh dấu ready', async () => {
    setup();
    await useVpnStore.getState().init();

    const state = useVpnStore.getState();
    expect(state.ready).toBe(true);
    expect(state.isMock).toBe(true);
    expect(state.machine.status).toBe('stopped');
  });

  it('gọi nhiều lần chỉ đăng ký listener một lần', async () => {
    const mock = setup();
    await useVpnStore.getState().init();
    await useVpnStore.getState().init();
    await useVpnStore.getState().init();

    // 2 sự kiện: onVpnStatusChanged và onDomainBlocked.
    expect(mock.__listenerCount('onVpnStatusChanged')).toBe(1);
    expect(mock.__listenerCount('onDomainBlocked')).toBe(1);
  });

  it('đẩy settings xuống native ngay khi khởi động', async () => {
    const mock = setup();
    useSettingsStore.getState().setBlockResponseMode('nxdomain');

    await useVpnStore.getState().init();

    await expect(mock.getSettings()).resolves.toMatchObject({ blockResponseMode: 'nxdomain' });
  });

  it('đồng bộ blocklist hiện có xuống native', async () => {
    const mock = setup();
    useDomainStore.setState({ domains: ['facebook.com'] });

    await useVpnStore.getState().init();

    expect(mock.__rules()).toEqual(['facebook.com']);
    expect(useVpnStore.getState().syncedRuleCount).toBe(1);
  });
});

describe('start', () => {
  it('xin quyền rồi bật VPN, kết thúc ở trạng thái running', async () => {
    const mock = setup();
    useDomainStore.setState({ domains: ['facebook.com'] });
    await useVpnStore.getState().init();

    await useVpnStore.getState().start();

    expect(useVpnStore.getState().machine.status).toBe('running');
    expect(useVpnStore.getState().permissionGranted).toBe(true);
    expect(mock.__rules()).toEqual(['facebook.com']);
  });

  it('gửi kèm danh sách ngay trong lệnh start (không có cửa sổ tunnel rỗng)', async () => {
    const mock = setup();
    useDomainStore.setState({ domains: ['a.com', 'b.com'] });
    await useVpnStore.getState().init();

    await useVpnStore.getState().start();

    // Nếu code gọi startVpn([]) rồi mới syncDomains, trong khoảng giữa
    // tunnel đã bật nhưng chưa chặn gì — đây là lỗi bảo mật.
    expect(mock.__rules()).toHaveLength(2);
  });

  it('bị từ chối quyền thì vào error với PERMISSION_DENIED và KHÔNG gọi native start', async () => {
    const mock = setup({ denyPermission: true });
    await useVpnStore.getState().init();

    await useVpnStore.getState().start();

    const state = useVpnStore.getState();
    expect(state.machine.status).toBe('error');
    expect(state.machine.errorCode).toBe('PERMISSION_DENIED');
    expect(state.permissionGranted).toBe(false);
    expect(mock.__rules()).toEqual([]);
  });

  it('native báo lỗi khi start thì state vào error với mã dịch được', async () => {
    setup({ failStart: true });
    await useVpnStore.getState().init();

    await useVpnStore.getState().start();

    const state = useVpnStore.getState();
    expect(state.machine.status).toBe('error');
    expect(state.machine.errorCode).toBe('TUNNEL_START_FAILED');
  });
});

describe('stop', () => {
  it('tắt VPN và hỏi lại native để lấy sự thật', async () => {
    setup();
    await useVpnStore.getState().init();
    await useVpnStore.getState().start();
    expect(useVpnStore.getState().machine.status).toBe('running');

    await useVpnStore.getState().stop();

    expect(useVpnStore.getState().machine.status).toBe('stopped');
  });

  it('tắt khi đang tắt là no-op an toàn', async () => {
    setup();
    await useVpnStore.getState().init();
    await useVpnStore.getState().stop();
    expect(useVpnStore.getState().machine.status).toBe('stopped');
  });
});

describe('toggle', () => {
  it('bật khi đang tắt', async () => {
    setup();
    await useVpnStore.getState().init();
    await useVpnStore.getState().toggle();
    expect(useVpnStore.getState().machine.status).toBe('running');
  });

  it('tắt khi đang bật', async () => {
    setup();
    await useVpnStore.getState().init();
    await useVpnStore.getState().toggle();
    await useVpnStore.getState().toggle();
    expect(useVpnStore.getState().machine.status).toBe('stopped');
  });
});

describe('sự kiện từ native', () => {
  it('onVpnStatusChanged cập nhật máy trạng thái', async () => {
    const mock = setup();
    await useVpnStore.getState().init();
    // Phải đang chạy thì việc thu hồi quyền mới có ý nghĩa — mock cố ý không phát
    // sự kiện khi VPN đang tắt (đã kiểm chứng ở nativeContract.test.ts).
    await useVpnStore.getState().start();
    expect(useVpnStore.getState().machine.status).toBe('running');

    mock.__forcePermissionRevoked();

    const state = useVpnStore.getState();
    expect(state.machine.status).toBe('error');
    expect(state.machine.errorCode).toBe('PERMISSION_REVOKED');
    // UI phải biết là quyền đã mất để hiện hướng dẫn cấp lại.
    expect(state.permissionGranted).toBe(false);
  });

  it('onDomainBlocked tăng bộ đếm và thêm vào danh sách gần đây', async () => {
    const mock = setup();
    useDomainStore.setState({ domains: ['facebook.com'] });
    await useVpnStore.getState().init();

    mock.simulateDnsQuery('www.facebook.com');
    mock.simulateDnsQuery('m.facebook.com');

    const state = useVpnStore.getState();
    expect(state.blockedCount).toBe(2);
    expect(state.recentBlocked).toHaveLength(2);
    expect(state.recentBlocked[0]?.domain).toBe('m.facebook.com'); // mới nhất đứng đầu
  });

  it('danh sách gần đây bị giới hạn 50 phần tử', async () => {
    const mock = setup();
    await useDomainStore.getState().addDomain('facebook.com');
    await useVpnStore.getState().init();

    for (let i = 0; i < 60; i += 1) {
      mock.simulateDnsQuery(`sub${i}.facebook.com`);
    }

    expect(useVpnStore.getState().recentBlocked).toHaveLength(50);
    expect(useVpnStore.getState().blockedCount).toBe(60);
  });
});

describe('syncBlocklist', () => {
  it('đẩy danh sách hiện tại xuống native và ghi nhận số rule', async () => {
    const mock = setup();
    await useVpnStore.getState().init();

    useDomainStore.setState({ domains: ['a.com', 'b.com', 'c.com'] });
    await useVpnStore.getState().syncBlocklist();

    expect(mock.__rules()).toHaveLength(3);
    expect(useVpnStore.getState().syncedRuleCount).toBe(3);
  });

  it('native ném lỗi thì không làm sập store', async () => {
    setup();
    await useVpnStore.getState().init();

    const broken = getDomainBlocker();
    // Ghi đè tạm bằng client hỏng.
    __setDomainBlockerForTesting({
      ...broken,
      isMock: true,
      syncDomains: () => Promise.reject(new Error('bridge chết')),
    });

    await expect(useVpnStore.getState().syncBlocklist()).resolves.toBeUndefined();
  });
});

describe('resetBlockedCount', () => {
  it('xoá bộ đếm ở cả native lẫn store', async () => {
    const mock = setup();
    await useDomainStore.getState().addDomain('a.com');
    await useVpnStore.getState().init();
    mock.simulateDnsQuery('a.com');

    expect(useVpnStore.getState().blockedCount).toBe(1);

    await useVpnStore.getState().resetBlockedCount();

    expect(useVpnStore.getState().blockedCount).toBe(0);
    expect(useVpnStore.getState().recentBlocked).toEqual([]);
    await expect(mock.getBlockedCount()).resolves.toBe(0);
  });
});

describe('toErrorCode', () => {
  it('dịch Error của native thành mã có cấu trúc', () => {
    expect(toErrorCode(new Error('PERMISSION_DENIED'))).toBe('PERMISSION_DENIED');
    expect(toErrorCode(new Error('java.lang.IllegalStateException: TUNNEL_START_FAILED'))).toBe(
      'TUNNEL_START_FAILED',
    );
  });

  it('trả về UNKNOWN cho lỗi không nhận diện được', () => {
    expect(toErrorCode(new Error('gì đó lạ'))).toBe('UNKNOWN');
    expect(toErrorCode('chuỗi trần')).toBe('UNKNOWN');
    expect(toErrorCode(undefined)).toBe('UNKNOWN');
  });
});
