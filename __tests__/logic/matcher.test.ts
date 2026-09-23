import { DomainMatcher, findShadowingRule } from '@/lib/domain/matcher';

/**
 * Test cho `DomainMatcher` — trái tim của việc chặn.
 *
 * Ngữ nghĩa đã cam kết:
 *   - `example.com`    chặn cả `example.com` LẪN mọi subdomain.
 *   - `*.example.com`  chỉ chặn subdomain, KHÔNG chặn `example.com`.
 *
 * Đây là chỗ dễ sai nhất khi mirror sang Kotlin/Swift, nên test phải chỉ rõ
 * từng ranh giới (boundary) thay vì chỉ test vài case "vui vẻ".
 */

describe('DomainMatcher — ngữ nghĩa exact', () => {
  const matcher = new DomainMatcher(['example.com']);

  it('chặn chính domain đó', () => {
    expect(matcher.match('example.com').blocked).toBe(true);
    expect(matcher.match('example.com').kind).toBe('exact');
  });

  it('chặn mọi subdomain', () => {
    expect(matcher.match('www.example.com').blocked).toBe(true);
    expect(matcher.match('a.b.c.example.com').blocked).toBe(true);
  });

  it('KHÔNG chặn domain khác có cùng hậu tố không phải label', () => {
    // "notexample.com" chứa "example.com" nhưng KHÔNG phải subdomain.
    // Nếu dùng so khớp chuỗi thay vì so khớp label, đây là bug kinh điển.
    expect(matcher.match('notexample.com').blocked).toBe(false);
    expect(matcher.match('example.com.evil.net').blocked).toBe(false);
  });

  it('KHÔNG chặn TLD cha', () => {
    expect(matcher.match('com').blocked).toBe(false);
    expect(matcher.match('another.com').blocked).toBe(false);
  });

  it('chuẩn hoá chữ hoa và dấu chấm cuối khi so khớp', () => {
    expect(matcher.match('WWW.Example.COM.').blocked).toBe(true);
  });
});

describe('DomainMatcher — ngữ nghĩa wildcard', () => {
  const matcher = new DomainMatcher(['*.example.com']);

  it('chặn subdomain', () => {
    expect(matcher.match('www.example.com').blocked).toBe(true);
    expect(matcher.match('www.example.com').kind).toBe('wildcard');
    expect(matcher.match('a.b.example.com').blocked).toBe(true);
  });

  it('KHÔNG chặn domain gốc', () => {
    // Đây là điểm khác biệt cốt lõi so với rule exact.
    expect(matcher.match('example.com').blocked).toBe(false);
  });

  it('KHÔNG chặn domain khác', () => {
    expect(matcher.match('notexample.com').blocked).toBe(false);
  });
});

describe('DomainMatcher — thứ tự ưu tiên khi có nhiều rule', () => {
  it('rule exact khớp chính host được ưu tiên báo cáo trước rule wildcard của cha', () => {
    const matcher = new DomainMatcher(['www.example.com', '*.example.com']);
    const result = matcher.match('www.example.com');
    expect(result.blocked).toBe(true);
    expect(result.matchedRule).toBe('www.example.com');
    expect(result.kind).toBe('exact');
  });

  it('host không có rule riêng thì rơi về wildcard của cha', () => {
    const matcher = new DomainMatcher(['www.example.com', '*.example.com']);
    const result = matcher.match('api.example.com');
    expect(result.matchedRule).toBe('*.example.com');
    expect(result.kind).toBe('wildcard');
  });

  it('chặn theo rule cha gần nhất', () => {
    const matcher = new DomainMatcher(['example.com', 'a.example.com']);
    expect(matcher.match('x.a.example.com').matchedRule).toBe('a.example.com');
    expect(matcher.match('x.b.example.com').matchedRule).toBe('example.com');
  });
});

describe('DomainMatcher — quản lý tập rule', () => {
  it('add/remove/has hoạt động với cả exact và wildcard', () => {
    const matcher = new DomainMatcher();
    matcher.add('example.com');
    matcher.add('*.tiktok.com');

    expect(matcher.size).toBe(2);
    expect(matcher.exactCount).toBe(1);
    expect(matcher.wildcardCount).toBe(1);
    expect(matcher.has('example.com')).toBe(true);
    expect(matcher.has('*.tiktok.com')).toBe(true);

    matcher.remove('example.com');
    expect(matcher.has('example.com')).toBe(false);
    expect(matcher.size).toBe(1);
  });

  it('remove rule không tồn tại không gây lỗi', () => {
    const matcher = new DomainMatcher(['example.com']);
    expect(() => matcher.remove('nope.com')).not.toThrow();
    expect(matcher.size).toBe(1);
  });

  it('bỏ qua rule rỗng', () => {
    const matcher = new DomainMatcher(['', '  ', 'example.com']);
    expect(matcher.size).toBe(1);
  });

  it('replaceAll thay sạch tập rule cũ', () => {
    const matcher = new DomainMatcher(['old.com']);
    matcher.replaceAll(['new.com']);
    expect(matcher.has('old.com')).toBe(false);
    expect(matcher.has('new.com')).toBe(true);
    expect(matcher.size).toBe(1);
  });

  it('toArray khôi phục đúng dạng đã lưu, giữ tiền tố wildcard', () => {
    const matcher = new DomainMatcher(['b.com', '*.a.com']);
    const arr = matcher.toArray();
    expect(arr).toContain('b.com');
    expect(arr).toContain('*.a.com');
    expect(arr).toHaveLength(2);
  });
});

describe('DomainMatcher — hostname không hợp lệ', () => {
  const matcher = new DomainMatcher(['example.com']);

  it('chuỗi rỗng không bị chặn', () => {
    expect(matcher.match('').blocked).toBe(false);
  });

  it('dấu chấm đơn lẻ không bị chặn', () => {
    expect(matcher.match('.').blocked).toBe(false);
  });
});

describe('DomainMatcher — hiệu năng (kiểm chứng thuật toán suffix walk)', () => {
  it('10.000 rule vẫn so khớp nhanh vì chi phí không phụ thuộc số rule', () => {
    const rules: string[] = [];
    for (let i = 0; i < 10_000; i += 1) rules.push(`blocked-${i}.example.net`);
    const matcher = new DomainMatcher(rules);

    const start = Date.now();
    for (let i = 0; i < 10_000; i += 1) {
      matcher.match(`sub.blocked-${i % 10_000}.example.net`);
    }
    const elapsed = Date.now() - start;

    // Ngưỡng rộng rãi: chỉ để bắt trường hợp thuật toán bị đổi thành O(n).
    // 10.000 truy vấn trên HashSet phải xong trong vài chục ms.
    expect(elapsed).toBeLessThan(2000);
  });
});

describe('findShadowingRule', () => {
  it('phát hiện rule mới bị rule cũ che', () => {
    expect(findShadowingRule(['example.com'], 'www.example.com')).toBe('example.com');
    expect(findShadowingRule(['*.example.com'], 'www.example.com')).toBe('*.example.com');
  });

  it('trả về null khi rule mới độc lập', () => {
    expect(findShadowingRule(['example.com'], 'other.com')).toBe(null);
  });

  it('không coi chính nó là che khuất', () => {
    expect(findShadowingRule(['example.com'], 'example.com')).toBe(null);
  });
});
