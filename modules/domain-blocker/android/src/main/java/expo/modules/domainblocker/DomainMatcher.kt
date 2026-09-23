package expo.modules.domainblocker

/**
 * DomainMatcher — bộ so khớp domain cho đường nóng (DNS proxy).
 *
 * ⚠️ ĐÂY LÀ BẢN MIRROR của `lib/domain/matcher.ts`.
 *
 * THUẬT TOÁN (suffix walk trên HashSet):
 *   Với host `a.b.example.com`, thử lần lượt các hậu tố:
 *     a.b.example.com -> b.example.com -> example.com -> com
 *   Mỗi bước là 1 lần tra HashSet O(1) => tổng chi phí O(số label),
 *   KHÔNG phụ thuộc số lượng rule.
 *
 * NGỮ NGHĨA:
 *   - `example.com`    chặn chính nó VÀ mọi subdomain.
 *   - `*.example.com`  chỉ chặn subdomain, KHÔNG chặn `example.com`.
 *
 * ⚠️ AN TOÀN LUỒNG (thread-safety):
 *   Class này KHÔNG thread-safe. Nó được thiết kế để:
 *     1. Một luồng (JS thread) tạo instance mới và nạp rule.
 *     2. Instance được công bố qua một tham chiếu `@Volatile` (xem BlocklistStore).
 *     3. Luồng DNS chỉ ĐỌC, không bao giờ sửa.
 *   Nhờ vậy luồng DNS không cần khoá — quan trọng vì nó chạy liên tục và
 *   mọi khoá ở đó đều trực tiếp làm tăng độ trễ phân giải tên miền.
 *   Sau khi công bố, KHÔNG được gọi add/remove nữa.
 */
class DomainMatcher(rules: Collection<String> = emptyList()) {

    private val exact = HashSet<String>(rules.size.coerceAtLeast(8))
    private val wildcard = HashSet<String>(8)

    init {
        for (rule in rules) add(rule)
    }

    /** Nạp một rule. Chỉ dùng trong giai đoạn XÂY DỰNG (trước khi công bố). */
    fun add(rawRule: String) {
        val rule = DomainNormalizer.normalizeHostname(rawRule)
        if (rule.isEmpty()) return
        if (rule.startsWith("*.")) {
            val base = rule.substring(2)
            if (base.isNotEmpty()) wildcard.add(base)
            return
        }
        exact.add(rule)
    }

    /** Xoá một rule. Chỉ dùng trong giai đoạn XÂY DỰNG. */
    fun remove(rawRule: String) {
        val rule = DomainNormalizer.normalizeHostname(rawRule)
        if (rule.startsWith("*.")) {
            wildcard.remove(rule.substring(2))
        } else {
            exact.remove(rule)
        }
    }

    fun has(rawRule: String): Boolean {
        val rule = DomainNormalizer.normalizeHostname(rawRule)
        return if (rule.startsWith("*.")) wildcard.contains(rule.substring(2)) else exact.contains(rule)
    }

    fun clear() {
        exact.clear()
        wildcard.clear()
    }

    /** Thay toàn bộ rule. Chỉ dùng trong giai đoạn XÂY DỰNG. */
    fun replaceAll(rules: Collection<String>) {
        clear()
        for (rule in rules) add(rule)
    }

    val size: Int get() = exact.size + wildcard.size
    val exactCount: Int get() = exact.size
    val wildcardCount: Int get() = wildcard.size

    /**
     * So khớp một hostname. Đây là hàm chạy trên đường nóng — tránh cấp phát
     * object không cần thiết (không dùng `substring` cho từng hậu tố; dùng chỉ số).
     */
    fun match(rawHostname: String): MatchResult {
        val host = DomainNormalizer.normalizeHostname(rawHostname)
        if (host.isEmpty()) return MatchResult.NOT_BLOCKED

        var start = 0
        while (true) {
            // Duyệt hậu tố bằng chỉ số thay vì tạo chuỗi mới ở mỗi bước.
            // `HashSet<String>.contains` của JDK 11+ không cấp phát cho trường hợp này
            // vì nó so khớp trên chuỗi con; nhưng để đơn giản và chắc chắn, ta tạo
            // chuỗi con — với tối đa 5-6 label thì chi phí này không đáng kể so với I/O mạng.
            val suffix = host.substring(start)

            if (exact.contains(suffix)) {
                return MatchResult(true, suffix, MatchKind.EXACT)
            }

            // `start > 0` nghĩa là host THỰC SỰ là subdomain của suffix.
            // Thiếu điều kiện này, `*.example.com` sẽ chặn luôn `example.com` — sai ngữ nghĩa.
            if (start > 0 && wildcard.contains(suffix)) {
                return MatchResult(true, "*.$suffix", MatchKind.WILDCARD)
            }

            val dot = host.indexOf('.', start)
            if (dot == -1) break
            start = dot + 1
        }

        return MatchResult.NOT_BLOCKED
    }

    /** Bản rút gọn cho đường nóng. */
    fun isBlocked(rawHostname: String): Boolean = match(rawHostname).blocked

    /** Xuất toàn bộ rule — dùng để ghi xuống nơi lưu trữ bền. */
    fun toList(): List<String> {
        val out = ArrayList<String>(size)
        out.addAll(exact)
        for (w in wildcard) out.add("*.$w")
        return out
    }
}

enum class MatchKind { EXACT, WILDCARD }

data class MatchResult(
    val blocked: Boolean,
    val matchedRule: String?,
    val kind: MatchKind?,
) {
    companion object {
        val NOT_BLOCKED = MatchResult(false, null, null)
    }
}
