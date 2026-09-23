/**
 * lib/domain/normalize.ts — chuẩn hoá input người dùng thành một "rule" domain.
 *
 * ⚠️ ĐÂY LÀ LOGIC GỐC. Hai bản mirror phải giữ hành vi y hệt:
 *   - Android: modules/domain-blocker/android/.../DomainNormalizer.kt
 *   - iOS:     modules/domain-blocker/ios/.../DomainNormalizer.swift
 *
 * Lý do phải chuẩn hoá: người dùng dán đủ kiểu chuỗi —
 *   "https://www.Facebook.com/feed?x=1"  -> "www.facebook.com"
 *   "*.TikTok.com."                      -> "*.tiktok.com"
 *   "example.com:8080"                   -> "example.com"
 * Nếu không chuẩn hoá, cùng một domain sẽ tồn tại nhiều biến thể trong DB
 * và việc so khớp ở tầng DNS (vốn chỉ thấy hostname thô) sẽ trượt.
 */

export type NormalizeErrorCode =
  | 'empty'
  | 'too_long'
  | 'non_ascii'
  | 'invalid_characters'
  | 'needs_two_labels'
  | 'invalid_label'
  | 'ip_literal'
  | 'wildcard_not_at_start';

export type NormalizeResult =
  | { ok: true; domain: string; isWildcard: boolean; changed: boolean }
  | { ok: false; reason: NormalizeErrorCode };

/** Độ dài tối đa của một hostname hợp lệ theo RFC 1035. */
const MAX_HOSTNAME_LENGTH = 253;
/** Độ dài tối đa của một label. */
const MAX_LABEL_LENGTH = 63;

/** Thông điệp tiếng Việt cho từng mã lỗi — UI dùng trực tiếp. */
export const NORMALIZE_MESSAGES: Record<NormalizeErrorCode, string> = {
  empty: 'Chưa nhập domain.',
  too_long: `Domain quá dài (tối đa ${MAX_HOSTNAME_LENGTH} ký tự).`,
  non_ascii: 'Domain chứa ký tự ngoài ASCII. Hãy dùng dạng punycode (ví dụ: xn--tên-miền).',
  invalid_characters: 'Domain chỉ được chứa chữ, số, dấu chấm và dấu gạch ngang.',
  needs_two_labels: 'Domain cần có ít nhất 2 phần, ví dụ "example.com".',
  invalid_label: 'Mỗi phần của domain phải dài 1–63 ký tự và không bắt đầu/kết thúc bằng "-".',
  ip_literal: 'Không chặn được bằng địa chỉ IP. Hãy nhập tên miền.',
  wildcard_not_at_start: 'Dấu "*" chỉ được đặt ở đầu, ví dụ "*.example.com".',
};

/** Bắt scheme ở đầu: `http://`, `https://`, `ftp://`, `chrome://`... */
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
/** Bắt IPv4 literal. */
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
/** Ký tự hợp lệ trong một label (cho phép `_` vì có record kiểu `_dmarc.example.com`). */
const LABEL_RE = /^[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?$/;
/** Port ở cuối chuỗi. */
const TRAILING_PORT_RE = /:\d{1,5}$/;

/**
 * Chuẩn hoá một chuỗi bất kỳ thành rule domain.
 * Hàm thuần (pure) — không phụ thuộc platform, nên test được ở mọi nơi.
 */
export function normalizeDomain(input: string): NormalizeResult {
  if (typeof input !== 'string') return { ok: false, reason: 'empty' };

  const original = input;

  // 1. Bỏ khoảng trắng thừa + hạ chữ thường (DNS không phân biệt hoa/thường).
  let value = input.trim().toLowerCase();

  if (value.length === 0) return { ok: false, reason: 'empty' };

  // 2. Bỏ scheme.
  value = value.replace(SCHEME_RE, '');

  // 3. Bỏ userinfo (user:pass@host).
  const atIndex = value.lastIndexOf('@');
  if (atIndex !== -1) value = value.slice(atIndex + 1);

  // 4. Cắt tại path / query / fragment. Làm trước khi bỏ port vì
  //    "example.com:8080/path" — cắt tại "/" trước sẽ ra "example.com:8080" rồi mới bỏ port.
  const cutIndex = firstIndexOfAny(value, ['/', '?', '#']);
  if (cutIndex !== -1) value = value.slice(0, cutIndex);

  // 5. Bỏ port.
  value = value.replace(TRAILING_PORT_RE, '');

  // 6. Bỏ dấu chấm cuối (FQDN root) — lặp để xử lý "example.com..".
  while (value.endsWith('.')) value = value.slice(0, -1);

  if (value.length === 0) return { ok: false, reason: 'empty' };

  // 7. Xử lý wildcard: chỉ chấp nhận `*.` ở đầu.
  let isWildcard = false;
  if (value.includes('*')) {
    if (value.startsWith('*.')) {
      isWildcard = true;
      value = value.slice(2);
    } else {
      return { ok: false, reason: 'wildcard_not_at_start' };
    }
  }

  if (value.length === 0) return { ok: false, reason: 'empty' };

  // 8. Kiểm tra ASCII — chặn sớm vì RN không có sẵn thư viện punycode.
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7F]/.test(value)) return { ok: false, reason: 'non_ascii' };

  // 9. Độ dài.
  if (value.length > MAX_HOSTNAME_LENGTH) return { ok: false, reason: 'too_long' };

  // 10. Từ chối IP literal.
  if (IPV4_RE.test(value) || value.includes(':')) {
    return { ok: false, reason: 'ip_literal' };
  }

  // 11. Tách label và kiểm tra từng label.
  const labels = value.split('.');
  if (labels.length < 2) return { ok: false, reason: 'needs_two_labels' };
  for (const label of labels) {
    if (label.length === 0 || label.length > MAX_LABEL_LENGTH) {
      return { ok: false, reason: 'invalid_label' };
    }
    if (!LABEL_RE.test(label)) return { ok: false, reason: 'invalid_label' };
  }

  // 12. TLD không được là số thuần (tránh "1.2" hay "example.123").
  const tld = labels[labels.length - 1];
  if (tld !== undefined && /^\d+$/.test(tld)) {
    return { ok: false, reason: 'invalid_label' };
  }

  const normalized = isWildcard ? `*.${value}` : value;

  return {
    ok: true,
    domain: normalized,
    isWildcard,
    // `changed` = kết quả khác với CHUỖI NGƯỜI DÙNG GÕ (chỉ cắt khoảng trắng thừa).
    // So sánh với `trim()` chứ không phải `trim().toLowerCase()`, vì việc hạ chữ hoa
    // cũng là một thay đổi đáng để thông báo ("đã chuẩn hoá thành facebook.com").
    // Còn khoảng trắng đầu/cuối thì không đáng nhắc — người dùng dán vào là có ngay.
    changed: normalized !== original.trim(),
  };
}

/** Trả về vị trí nhỏ nhất của một trong các ký tự, hoặc -1. */
function firstIndexOfAny(value: string, chars: string[]): number {
  let best = -1;
  for (const ch of chars) {
    const idx = value.indexOf(ch);
    if (idx !== -1 && (best === -1 || idx < best)) best = idx;
  }
  return best;
}

/** Tiện ích: trả về domain đã chuẩn hoá, hoặc null nếu không hợp lệ. */
export function tryNormalizeDomain(input: string): string | null {
  const result = normalizeDomain(input);
  return result.ok ? result.domain : null;
}

/**
 * Chuẩn hoá hostname nhận được từ tầng DNS (khác với input người dùng).
 * Hostname ở đây đã là dạng thô, không có scheme/path, nhưng vẫn có thể có
 * dấu chấm cuối hoặc chữ hoa.
 */
export function normalizeQueriedHostname(raw: string): string {
  let value = raw.trim().toLowerCase();
  while (value.endsWith('.')) value = value.slice(0, -1);
  return value;
}
