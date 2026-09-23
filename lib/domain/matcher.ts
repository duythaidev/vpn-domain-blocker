import { normalizeQueriedHostname } from './normalize';

/**
 * lib/domain/matcher.ts — bộ so khớp domain, thiết kế cho đường nóng (hot path).
 *
 * ⚠️ LOGIC GỐC. Mirror bắt buộc:
 *   - Android: DomainMatcher.kt
 *   - iOS:     DomainMatcher.swift
 *
 * Tại sao không dùng regex:
 *   DNS proxy xử lý hàng trăm truy vấn/giây trên một thread duy nhất. Regex cho mỗi
 *   rule là O(n) với hằng số lớn, và bộ rule vài nghìn dòng sẽ làm nghẽn luồng packet.
 *
 * Thuật toán: "suffix walk" trên HashSet.
 *   Với host `a.b.example.com`, ta thử lần lượt các hậu tố:
 *     a.b.example.com  -> b.example.com -> example.com -> com
 *   Mỗi bước là 1 lần tra HashSet O(1). Tổng chi phí O(số label), không phụ thuộc
 *   số lượng rule => 10 rule hay 100.000 rule đều nhanh như nhau.
 *
 * Ngữ nghĩa (giống adblock domain rule):
 *   - Rule `example.com`     khớp CHÍNH NÓ và MỌI subdomain (www.example.com, a.b.example.com).
 *   - Rule `*.example.com`   chỉ khớp subdomain, KHÔNG khớp `example.com`.
 */

export type MatchKind = 'exact' | 'wildcard';

export interface MatchResult {
  blocked: boolean;
  /** Rule đã khớp, ở dạng đã chuẩn hoá (có thể kèm tiền tố `*.`). */
  matchedRule: string | null;
  kind: MatchKind | null;
}

const NOT_BLOCKED: MatchResult = { blocked: false, matchedRule: null, kind: null };

export class DomainMatcher {
  /** Rule dạng `example.com` — khớp cả host lẫn subdomain. */
  private readonly exact = new Set<string>();
  /** Rule dạng `*.example.com` — chỉ khớp subdomain. */
  private readonly wildcard = new Set<string>();

  constructor(rules: Iterable<string> = []) {
    for (const rule of rules) this.add(rule);
  }

  /**
   * Nạp rule. Rule đã được chuẩn hoá từ trước (do normalizeDomain lo).
   * Nếu nhận được chuỗi chưa chuẩn hoá, hàm vẫn cố gắng hạ chữ thường + bỏ dấu chấm cuối.
   */
  add(rawRule: string): void {
    const rule = normalizeQueriedHostname(rawRule);
    if (rule.length === 0) return;
    if (rule.startsWith('*.')) {
      const base = rule.slice(2);
      if (base.length > 0) this.wildcard.add(base);
      return;
    }
    this.exact.add(rule);
  }

  remove(rawRule: string): void {
    const rule = normalizeQueriedHostname(rawRule);
    if (rule.startsWith('*.')) this.wildcard.delete(rule.slice(2));
    else this.exact.delete(rule);
  }

  has(rawRule: string): boolean {
    const rule = normalizeQueriedHostname(rawRule);
    return rule.startsWith('*.') ? this.wildcard.has(rule.slice(2)) : this.exact.has(rule);
  }

  clear(): void {
    this.exact.clear();
    this.wildcard.clear();
  }

  /** Tổng số rule (exact + wildcard). */
  get size(): number {
    return this.exact.size + this.wildcard.size;
  }

  get exactCount(): number {
    return this.exact.size;
  }

  get wildcardCount(): number {
    return this.wildcard.size;
  }

  /** Thay toàn bộ rule trong một lần — dùng khi native đẩy blocklist mới xuống. */
  replaceAll(rules: Iterable<string>): void {
    this.clear();
    for (const rule of rules) this.add(rule);
  }

  /**
   * So khớp một hostname. Đây là hàm được gọi trên đường nóng.
   * `rawHostname` có thể có dấu chấm cuối hoặc chữ hoa — hàm tự chuẩn hoá.
   */
  match(rawHostname: string): MatchResult {
    const host = normalizeQueriedHostname(rawHostname);
    if (host.length === 0) return NOT_BLOCKED;

    let start = 0;
    // Vòng lặp duyệt mọi hậu tố của host, từ dài nhất (chính host) tới ngắn nhất (TLD).
    for (;;) {
      const suffix = host.slice(start);

      // 1. Rule exact khớp suffix. Ở start === 0 nghĩa là khớp chính host;
      //    ở start > 0 nghĩa là host là subdomain của một domain bị chặn.
      if (this.exact.has(suffix)) {
        return { blocked: true, matchedRule: suffix, kind: 'exact' };
      }

      // 2. Rule wildcard `*.suffix` chỉ khớp khi host THỰC SỰ là subdomain
      //    (start > 0). Nếu không có điều kiện này, `*.example.com` sẽ chặn luôn
      //    `example.com` — sai với ngữ nghĩa đã cam kết.
      if (start > 0 && this.wildcard.has(suffix)) {
        return { blocked: true, matchedRule: `*.${suffix}`, kind: 'wildcard' };
      }

      const dot = host.indexOf('.', start);
      if (dot === -1) break;
      start = dot + 1;
    }

    return NOT_BLOCKED;
  }

  /** Bản rút gọn cho đường nóng, tránh cấp phát object. */
  isBlocked(rawHostname: string): boolean {
    return this.match(rawHostname).blocked;
  }

  /** Xuất toàn bộ rule — dùng để ghi xuống App Group / MMKV cho tiến trình khác đọc. */
  toArray(): string[] {
    const out: string[] = [];
    for (const rule of this.exact) out.push(rule);
    for (const rule of this.wildcard) out.push(`*.${rule}`);
    return out;
  }
}

/**
 * Kiểm tra một rule mới có bị "che khuất" bởi rule đã có hay không.
 * UI dùng để cảnh báo: thêm `www.facebook.com` khi đã có `facebook.com` là thừa.
 */
export function findShadowingRule(rules: string[], candidate: string): string | null {
  const matcher = new DomainMatcher(rules);
  const result = matcher.match(candidate.replace(/^\*\./, ''));
  if (!result.blocked) return null;
  // Rule đang xét chính nó thì không tính là che khuất.
  if (result.matchedRule === candidate) return null;
  return result.matchedRule;
}
