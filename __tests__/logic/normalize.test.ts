import { normalizeDomain, normalizeQueriedHostname, tryNormalizeDomain } from '@/lib/domain/normalize';

/**
 * Test cho `normalizeDomain` — hàm chuẩn hoá input người dùng.
 *
 * Đây là hàm quan trọng nhất của tầng JS: nó quyết định dữ liệu nào được lưu.
 * Nếu hàm này sai, mọi thứ phía sau (matcher, native, DNS proxy) đều sai theo.
 * Vì vậy test ở đây phải phủ cả các trường hợp "bẩn" thực tế người dùng hay dán vào.
 */

describe('normalizeDomain — trường hợp hợp lệ', () => {
  it('giữ nguyên domain đã chuẩn', () => {
    const result = normalizeDomain('facebook.com');
    expect(result).toEqual({
      ok: true,
      domain: 'facebook.com',
      isWildcard: false,
      changed: false,
    });
  });

  it('hạ chữ hoa và cắt khoảng trắng', () => {
    const result = normalizeDomain('  FACEBOOK.CoM  ');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.domain).toBe('facebook.com');
    expect(result.changed).toBe(true);
  });

  it('chỉ có khoảng trắng thừa thì KHÔNG báo "đã chuẩn hoá"', () => {
    // Khoảng trắng đầu/cuối không đáng để làm phiền người dùng.
    const result = normalizeDomain('  facebook.com  ');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.changed).toBe(false);
  });

  it('bỏ scheme https', () => {
    expect(tryNormalizeDomain('https://facebook.com')).toBe('facebook.com');
  });

  it('bỏ scheme lạ (chrome://, ftp://)', () => {
    expect(tryNormalizeDomain('chrome://settings')).toBe(null); // "settings" chỉ 1 label
    expect(tryNormalizeDomain('ftp://files.example.com')).toBe('files.example.com');
  });

  it('bỏ path, query và fragment', () => {
    expect(tryNormalizeDomain('https://www.facebook.com/feed?x=1#top')).toBe('www.facebook.com');
    expect(tryNormalizeDomain('example.com/path/to/page')).toBe('example.com');
  });

  it('bỏ port', () => {
    expect(tryNormalizeDomain('example.com:8080')).toBe('example.com');
    expect(tryNormalizeDomain('https://example.com:443/path')).toBe('example.com');
  });

  it('bỏ dấu chấm cuối (FQDN root), kể cả lặp nhiều lần', () => {
    expect(tryNormalizeDomain('example.com.')).toBe('example.com');
    expect(tryNormalizeDomain('example.com...')).toBe('example.com');
  });

  it('bỏ userinfo', () => {
    expect(tryNormalizeDomain('user:pass@example.com')).toBe('example.com');
  });

  it('giữ dấu gạch ngang và gạch dưới trong label', () => {
    expect(tryNormalizeDomain('my-site.co.uk')).toBe('my-site.co.uk');
    expect(tryNormalizeDomain('_dmarc.example.com')).toBe('_dmarc.example.com');
  });

  it('nhận wildcard ở đầu', () => {
    const result = normalizeDomain('*.tiktok.com');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.domain).toBe('*.tiktok.com');
    expect(result.isWildcard).toBe(true);
  });

  it('chuẩn hoá wildcard viết hoa + có dấu chấm cuối', () => {
    expect(tryNormalizeDomain('*.TikTok.com.')).toBe('*.tiktok.com');
  });
});

describe('normalizeDomain — trường hợp bị từ chối', () => {
  it('chuỗi rỗng', () => {
    expect(normalizeDomain('')).toEqual({ ok: false, reason: 'empty' });
    expect(normalizeDomain('   ')).toEqual({ ok: false, reason: 'empty' });
  });

  it('chỉ có một label (không phải domain)', () => {
    expect(normalizeDomain('localhost')).toEqual({ ok: false, reason: 'needs_two_labels' });
  });

  it('từ chối địa chỉ IPv4', () => {
    expect(normalizeDomain('192.168.1.1')).toEqual({ ok: false, reason: 'ip_literal' });
    expect(normalizeDomain('8.8.8.8')).toEqual({ ok: false, reason: 'ip_literal' });
  });

  it('từ chối IPv6', () => {
    expect(normalizeDomain('::1')).toEqual({ ok: false, reason: 'ip_literal' });
    expect(normalizeDomain('[2001:db8::1]')).toEqual({ ok: false, reason: 'ip_literal' });
  });

  it('từ chối ký tự ngoài ASCII (yêu cầu punycode)', () => {
    expect(normalizeDomain('vietnam.vn'.replace('vietnam', 'tiếngviệt'))).toEqual({
      ok: false,
      reason: 'non_ascii',
    });
  });

  it('từ chối ký tự không hợp lệ', () => {
    expect(normalizeDomain('exa mple.com')).toEqual({ ok: false, reason: 'invalid_label' });
    expect(normalizeDomain('example!.com')).toEqual({ ok: false, reason: 'invalid_label' });
  });

  it('từ chối label bắt đầu hoặc kết thúc bằng gạch ngang', () => {
    expect(normalizeDomain('-example.com')).toEqual({ ok: false, reason: 'invalid_label' });
    expect(normalizeDomain('example-.com')).toEqual({ ok: false, reason: 'invalid_label' });
  });

  it('từ chối dấu * không nằm ở đầu', () => {
    expect(normalizeDomain('foo.*.com')).toEqual({ ok: false, reason: 'wildcard_not_at_start' });
    expect(normalizeDomain('exa*mple.com')).toEqual({ ok: false, reason: 'wildcard_not_at_start' });
  });

  it('từ chối TLD là số thuần', () => {
    expect(normalizeDomain('example.123')).toEqual({ ok: false, reason: 'invalid_label' });
  });

  it('từ chối domain quá dài', () => {
    const longLabel = 'a'.repeat(64);
    expect(normalizeDomain(`${longLabel}.com`)).toEqual({ ok: false, reason: 'invalid_label' });

    // 4 label x 60 ký tự = 243 ký tự -> vẫn hợp lệ
    const okLabel = 'a'.repeat(60);
    const longDomain = [okLabel, okLabel, okLabel, 'com'].join('.');
    expect(normalizeDomain(longDomain).ok).toBe(true);
  });

  it('chuỗi chỉ có dấu chấm', () => {
    expect(normalizeDomain('...')).toEqual({ ok: false, reason: 'empty' });
  });
});

describe('normalizeQueriedHostname', () => {
  it('hạ chữ hoa và bỏ dấu chấm cuối', () => {
    expect(normalizeQueriedHostname('WWW.Facebook.COM.')).toBe('www.facebook.com');
  });

  it('không cắt path (hostname từ DNS không có path)', () => {
    expect(normalizeQueriedHostname('a.b.c')).toBe('a.b.c');
  });

  it('chuỗi rỗng trả về rỗng', () => {
    expect(normalizeQueriedHostname('')).toBe('');
  });
});
