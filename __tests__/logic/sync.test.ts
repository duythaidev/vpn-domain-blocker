import { MemoryKVStore, __setKVForTesting } from '@/lib/storage/kv';
import { startBlocklistSync } from '@/lib/sync';
import { __setDomainBlockerForTesting } from '@/modules/domain-blocker/src';
import { DomainBlockerMock } from '@/modules/domain-blocker/src/DomainBlockerMock';
import { useDomainStore } from '@/stores/useDomainStore';
import { useSettingsStore } from '@/stores/useSettingsStore';

/**
 * Test cho lớp đồng bộ JS -> native.
 *
 * Ba tính chất phải giữ:
 *  1. GỘP: nhiều thay đổi liên tiếp chỉ tạo MỘT lệnh native.
 *  2. KHÔNG TRÙNG: cùng dữ liệu thì không gửi lại.
 *  3. ĐẨY NGAY ĐƯỢC: khi app sắp xuống nền, `flush()` phải gửi ngay không chờ debounce.
 *
 * Nếu (1) hoặc (2) hỏng, mỗi ký tự người dùng gõ sẽ tạo một lệnh IPC — với
 * danh sách vài nghìn domain thì đó là cách nhanh nhất để treo app.
 */

const DEBOUNCE_MS = 250;

/** Đếm số lần gọi syncDomains của mock, giữ nguyên hành vi gốc. */
function instrument(mock: DomainBlockerMock): { syncCalls: () => number } {
  let count = 0;
  const original = mock.syncDomains.bind(mock);
  mock.syncDomains = async (domains: string[]): Promise<void> => {
    count += 1;
    await original(domains);
  };
  return { syncCalls: () => count };
}

beforeEach(() => {
  jest.useFakeTimers();
  __setKVForTesting(new MemoryKVStore());
  useDomainStore.setState({ domains: [] });
  useSettingsStore.getState().resetToDefaults();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('startBlocklistSync', () => {
  it('đẩy trạng thái hiện tại ngay khi khởi động', async () => {
    const mock = new DomainBlockerMock({ latencyMs: 0 });
    __setDomainBlockerForTesting(mock);
    useDomainStore.setState({ domains: ['existing.com'] });

    const handle = startBlocklistSync();
    await jest.advanceTimersByTimeAsync(0);

    expect(mock.__rules()).toEqual(['existing.com']);
    handle.dispose();
  });

  it('gộp nhiều thay đổi liên tiếp thành một lệnh native', async () => {
    const mock = new DomainBlockerMock({ latencyMs: 0 });
    __setDomainBlockerForTesting(mock);
    const counter = instrument(mock);

    const handle = startBlocklistSync();
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);
    const baseline = counter.syncCalls();

    // Mô phỏng người dùng thêm 3 domain trong lúc gõ.
    useDomainStore.getState().addDomain('a.com');
    useDomainStore.getState().addDomain('b.com');
    useDomainStore.getState().addDomain('c.com');

    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);

    expect(counter.syncCalls() - baseline).toBe(1);
    expect(mock.__rules()).toHaveLength(3);
    handle.dispose();
  });

  it('không gửi lại khi dữ liệu không đổi', async () => {
    const mock = new DomainBlockerMock({ latencyMs: 0 });
    __setDomainBlockerForTesting(mock);
    const counter = instrument(mock);

    const handle = startBlocklistSync();
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);
    const baseline = counter.syncCalls();

    // Thêm rồi xoá ngay -> trạng thái cuối giống ban đầu.
    useDomainStore.getState().addDomain('a.com');
    useDomainStore.getState().removeDomain('a.com');

    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);

    expect(counter.syncCalls() - baseline).toBe(0);
    handle.dispose();
  });

  it('thay đổi cài đặt được đẩy xuống native', async () => {
    const mock = new DomainBlockerMock({ latencyMs: 0 });
    __setDomainBlockerForTesting(mock);

    const handle = startBlocklistSync();
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);

    useSettingsStore.getState().setBlockResponseMode('nxdomain');
    useSettingsStore.getState().setAutoStartOnBoot(true);

    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);

    await expect(mock.getSettings()).resolves.toMatchObject({
      blockResponseMode: 'nxdomain',
      autoStartOnBoot: true,
    });
    handle.dispose();
  });

  it('flush đẩy ngay, không chờ hết debounce', async () => {
    const mock = new DomainBlockerMock({ latencyMs: 0 });
    __setDomainBlockerForTesting(mock);

    const handle = startBlocklistSync();
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);

    useDomainStore.getState().addDomain('urgent.com');

    // Chỉ 10ms trôi qua — chưa đủ debounce.
    await jest.advanceTimersByTimeAsync(10);
    expect(mock.__rules()).toEqual([]);

    await handle.flush();

    expect(mock.__rules()).toEqual(['urgent.com']);
    handle.dispose();
  });

  it('sau dispose thì không đẩy gì nữa', async () => {
    const mock = new DomainBlockerMock({ latencyMs: 0 });
    __setDomainBlockerForTesting(mock);

    const handle = startBlocklistSync();
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS + 10);
    handle.dispose();

    useDomainStore.getState().addDomain('after-dispose.com');
    await jest.advanceTimersByTimeAsync(DEBOUNCE_MS * 4);

    expect(mock.__rules()).toEqual([]);
  });

  it('gọi flush sau dispose không gây lỗi', async () => {
    const mock = new DomainBlockerMock({ latencyMs: 0 });
    __setDomainBlockerForTesting(mock);

    const handle = startBlocklistSync();
    handle.dispose();

    await expect(handle.flush()).resolves.toBeUndefined();
  });

  it('native ném lỗi khi đẩy thì không làm hỏng subscriber', async () => {
    const mock = new DomainBlockerMock({ latencyMs: 0 });
    mock.syncDomains = () => Promise.reject(new Error('bridge chết'));
    __setDomainBlockerForTesting(mock);

    const handle = startBlocklistSync();
    useDomainStore.getState().addDomain('a.com');

    await expect(jest.advanceTimersByTimeAsync(DEBOUNCE_MS * 2)).resolves.toBeUndefined();

    handle.dispose();
  });
});
