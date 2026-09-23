import { MAX_DOMAINS } from '@/lib/config';
import { useDomainStore, addDomainFailureMessage } from '@/stores/useDomainStore';
import { MemoryKVStore, __setKVForTesting } from '@/lib/storage/kv';

/**
 * Test cho `useDomainStore`.
 *
 * Store là chốt chặn cuối của dữ liệu: kể cả khi UI bỏ qua validate, store vẫn
 * không được cho dữ liệu bẩn vào. Vì vậy test ở đây tập trung vào tính toàn vẹn
 * của dữ liệu, không phải vào việc UI hiển thị gì.
 */

/** Reset cả store lẫn backend lưu trữ giữa các test. */
function resetStore(): void {
  __setKVForTesting(new MemoryKVStore());
  useDomainStore.setState({ domains: [] });
}

beforeEach(resetStore);

describe('addDomain', () => {
  it('thêm domain hợp lệ', () => {
    const result = useDomainStore.getState().addDomain('facebook.com');
    expect(result.ok).toBe(true);
    expect(useDomainStore.getState().domains).toEqual(['facebook.com']);
  });

  it('chuẩn hoá trước khi lưu và báo đã chuẩn hoá', () => {
    const result = useDomainStore.getState().addDomain('https://WWW.Facebook.com/feed?x=1');
    expect(result).toEqual({
      ok: true,
      domain: 'www.facebook.com',
      normalized: true,
      shadowedBy: null,
    });
    expect(useDomainStore.getState().domains).toEqual(['www.facebook.com']);
  });

  it('không báo "đã chuẩn hoá" khi input vốn đã sạch', () => {
    const result = useDomainStore.getState().addDomain('facebook.com');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.normalized).toBe(false);
  });

  it('từ chối input không hợp lệ và không ghi gì', () => {
    const result = useDomainStore.getState().addDomain('192.168.1.1');
    expect(result).toEqual({ ok: false, reason: 'ip_literal' });
    expect(useDomainStore.getState().domains).toEqual([]);
  });

  it('từ chối trùng lặp (không phân biệt hoa thường)', () => {
    const store = useDomainStore.getState();
    store.addDomain('facebook.com');
    const second = useDomainStore.getState().addDomain('Facebook.COM');
    expect(second).toEqual({ ok: false, reason: 'duplicate' });
    expect(useDomainStore.getState().domains).toHaveLength(1);
  });

  it('từ chối trùng sau khi chuẩn hoá', () => {
    useDomainStore.getState().addDomain('facebook.com');
    const second = useDomainStore.getState().addDomain('https://facebook.com/path');
    expect(second).toEqual({ ok: false, reason: 'duplicate' });
  });

  it('cảnh báo rule dư thừa nhưng vẫn thêm', () => {
    useDomainStore.getState().addDomain('example.com');
    const result = useDomainStore.getState().addDomain('www.example.com');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.shadowedBy).toBe('example.com');
    // Vẫn được thêm: người dùng có thể cố ý giữ rule riêng.
    expect(useDomainStore.getState().domains).toEqual(['example.com', 'www.example.com']);
  });

  it('thêm được wildcard', () => {
    useDomainStore.getState().addDomain('*.tiktok.com');
    expect(useDomainStore.getState().domains).toEqual(['*.tiktok.com']);
  });

  it('giữ nguyên thứ tự thêm vào', () => {
    const store = useDomainStore.getState();
    store.addDomain('zeta.com');
    useDomainStore.getState().addDomain('alpha.com');
    useDomainStore.getState().addDomain('mid.com');
    expect(useDomainStore.getState().domains).toEqual(['zeta.com', 'alpha.com', 'mid.com']);
  });
});

describe('removeDomain', () => {
  it('xoá đúng domain', () => {
    useDomainStore.getState().addDomain('a.com');
    useDomainStore.getState().addDomain('b.com');
    const removed = useDomainStore.getState().removeDomain('a.com');
    expect(removed).toBe(true);
    expect(useDomainStore.getState().domains).toEqual(['b.com']);
  });

  it('không phân biệt hoa thường', () => {
    useDomainStore.getState().addDomain('a.com');
    expect(useDomainStore.getState().removeDomain('A.COM')).toBe(true);
  });

  it('trả về false khi không tìm thấy', () => {
    expect(useDomainStore.getState().removeDomain('nope.com')).toBe(false);
  });
});

describe('replaceAll', () => {
  it('lọc sạch dữ liệu bẩn khi import', () => {
    useDomainStore.getState().replaceAll([
      'good.com',
      'https://also-good.com/path',
      '192.168.1.1', // IP -> loại
      'localhost', // 1 label -> loại
      '', // rỗng -> loại
      'good.com', // trùng -> loại
      'GOOD.com', // trùng sau chuẩn hoá -> loại
    ]);

    expect(useDomainStore.getState().domains).toEqual(['good.com', 'also-good.com']);
  });
});

describe('clearAll', () => {
  it('xoá toàn bộ danh sách', () => {
    useDomainStore.getState().addDomain('a.com');
    useDomainStore.getState().clearAll();
    expect(useDomainStore.getState().domains).toEqual([]);
  });
});

describe('persist qua KV store', () => {
  it('ghi vào backend khi state đổi', () => {
    const kv = new MemoryKVStore();
    __setKVForTesting(kv);

    useDomainStore.getState().addDomain('persisted.com');

    // Zustand persist ghi bất đồng bộ ở một số cấu hình; chờ 1 microtask.
    return Promise.resolve().then(() => {
      const raw = kv.getString('domain-blocker:domains:v1');
      expect(raw).toBeTruthy();
      expect(raw).toContain('persisted.com');
    });
  });
});

describe('trần danh sách (xử lý biên)', () => {
  /**
   * Vì sao cần trần: danh sách được ghi NGUYÊN VẸN xuống SharedPreferences (Android)
   * và UserDefaults trong App Group (iOS) mỗi lần đồng bộ. Với hàng trăm nghìn rule,
   * chuỗi JSON vượt ngưỡng mà hai nơi lưu trữ đó xử lý được — và extension iOS có
   * thể bị hệ thống kill vì vượt giới hạn bộ nhớ (thường 15–50 MB).
   */
  function fillToCapacity(): void {
    const domains = Array.from({ length: MAX_DOMAINS }, (_, index) => `d${index}.example.com`);
    useDomainStore.setState({ domains });
  }

  it('từ chối thêm khi đã đạt trần, và nói rõ lý do', () => {
    fillToCapacity();
    const result = useDomainStore.getState().addDomain('one-more.example.com');

    expect(result).toEqual({ ok: false, reason: 'tooMany' });
    // Bất biến quan trọng: KHÔNG được âm thầm thêm rồi cắt bớt. Danh sách phải nguyên vẹn.
    expect(useDomainStore.getState().domains).toHaveLength(MAX_DOMAINS);
  });

  it('vẫn thêm được ngay dưới trần', () => {
    const domains = Array.from({ length: MAX_DOMAINS - 1 }, (_, index) => `d${index}.example.com`);
    useDomainStore.setState({ domains });

    const result = useDomainStore.getState().addDomain('one-more.example.com');
    expect(result.ok).toBe(true);
    expect(useDomainStore.getState().domains).toHaveLength(MAX_DOMAINS);
  });

  it('xoá bớt một domain thì thêm lại được', () => {
    fillToCapacity();
    useDomainStore.getState().removeDomain('d0.example.com');

    const result = useDomainStore.getState().addDomain('one-more.example.com');
    expect(result.ok).toBe(true);
  });

  it('replaceAll cắt ở trần và BÁO số đã bỏ', () => {
    // Hàm này nhận dữ liệu từ file người dùng chọn nên không thể hỏi lại từng dòng.
    // Cắt là bắt buộc, nhưng phải trả về con số để UI nói rõ — im lặng là điều
    // không được phép, vì người dùng sẽ tin rằng mọi domain trong file đã được chặn.
    const oversized = Array.from({ length: MAX_DOMAINS + 25 }, (_, index) => `x${index}.example.com`);
    const result = useDomainStore.getState().replaceAll(oversized);

    expect(result.added).toBe(MAX_DOMAINS);
    expect(result.dropped).toBe(25);
    expect(useDomainStore.getState().domains).toHaveLength(MAX_DOMAINS);
  });

  it('replaceAll bỏ qua dòng không hợp lệ và đếm vào `dropped`', () => {
    const result = useDomainStore
      .getState()
      // `8.8.8.8`        -> ip_literal
      // `không-hợp-lệ`   -> non_ascii (có dấu tiếng Việt)
      .replaceAll(['ok.example.com', '8.8.8.8', 'không-hợp-lệ', 'khac.example.com']);

    expect(result.added).toBe(2);
    expect(result.dropped).toBe(2);
    expect(useDomainStore.getState().domains).toEqual(['ok.example.com', 'khac.example.com']);
  });

  it('replaceAll KHÔNG tính dòng trùng là "bị bỏ"', () => {
    // Trùng lặp trong chính file là chuyện bình thường (người dùng nối hai danh sách).
    // Báo nó là "bị bỏ" sẽ khiến thông báo trông đáng lo hơn thực tế.
    const result = useDomainStore
      .getState()
      .replaceAll(['a.example.com', 'A.EXAMPLE.COM', 'a.example.com']);

    expect(result.added).toBe(1);
    expect(result.dropped).toBe(0);
  });

  it('mọi lý do từ chối đều có câu tiếng Việt', () => {
    // Bắt lỗi thêm lý do mới mà quên thông điệp -> UI hiện `undefined`.
    const reasons = [
      'duplicate',
      'tooMany',
      'empty',
      'too_long',
      'non_ascii',
      'invalid_characters',
      'needs_two_labels',
      'invalid_label',
      'ip_literal',
      'wildcard_not_at_start',
    ] as const;

    for (const reason of reasons) {
      const message = addDomainFailureMessage(reason);
      expect(message).toBeTruthy();
      expect(message).not.toContain('undefined');
    }
  });
});
