package expo.modules.domainblocker

/**
 * DomainNormalizer — chuẩn hoá input người dùng thành "rule" domain.
 *
 * ⚠️ ĐÂY LÀ BẢN MIRROR của `lib/domain/normalize.ts`.
 * Mọi thay đổi ở đây PHẢI được phản chiếu sang:
 *   - TypeScript: lib/domain/normalize.ts
 *   - Swift:      ios/DomainNormalizer.swift
 * Ba bản phải cho cùng kết quả với cùng input. Nếu lệch, người dùng sẽ thấy
 * rule hiển thị đúng trong app nhưng không chặn được gì (hoặc ngược lại).
 *
 * Vì sao native cũng cần chuẩn hoá (dù JS đã làm):
 *   1. Native tự persist blocklist (SharedPreferences / App Group). Nếu app bị
 *      cập nhật và JS đọc lại dữ liệu cũ, native vẫn phải tự bảo vệ mình.
 *   2. Hostname đến từ tầng DNS là dữ liệu KHÔNG tin cậy (do phần mềm bên ngoài
 *      kiểm soát) — phải chuẩn hoá trước khi so khớp.
 */
object DomainNormalizer {

    private const val MAX_HOSTNAME_LENGTH = 253
    private const val MAX_LABEL_LENGTH = 63

    private val SCHEME = Regex("^[a-z][a-z0-9+.-]*://", RegexOption.IGNORE_CASE)
    private val IPV4 = Regex("^\\d{1,3}(\\.\\d{1,3}){3}$")
    private val LABEL = Regex("^[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?$")
    private val TRAILING_PORT = Regex(":\\d{1,5}$")
    private val PURE_DIGITS = Regex("^\\d+$")

    /** Kết quả chuẩn hoá. Dùng sealed class để `when` bắt buộc xử lý hết nhánh. */
    sealed class Result {
        data class Ok(val domain: String, val isWildcard: Boolean) : Result()
        data class Invalid(val reason: String) : Result()
    }

    /**
     * Chuẩn hoá chuỗi bất kỳ thành rule domain.
     * Hàm thuần: không đọc/ghi state, nên test được và gọi được từ mọi thread.
     */
    fun normalize(input: String): Result {
        if (input.isEmpty() && input.trim().isEmpty()) return Result.Invalid("empty")

        // 1. Bỏ khoảng trắng + hạ chữ hoa. `lowercase()` của Kotlin dùng Locale.ROOT
        //    nên không bị ảnh hưởng bởi locale của máy (khác với toLowerCase(Locale)).
        var value = input.trim().lowercase()

        // 2. Bỏ scheme.
        value = SCHEME.replace(value, "")

        // 3. Bỏ userinfo (user:pass@host).
        val at = value.lastIndexOf('@')
        if (at != -1) value = value.substring(at + 1)

        // 4. Cắt tại path / query / fragment.
        val cut = firstIndexOfAny(value, charArrayOf('/', '?', '#'))
        if (cut != -1) value = value.substring(0, cut)

        // 5. Bỏ port.
        value = TRAILING_PORT.replace(value, "")

        // 6. Bỏ dấu chấm cuối (FQDN root).
        value = value.trimEnd('.')

        if (value.isEmpty()) return Result.Invalid("empty")

        // 7. Wildcard: chỉ chấp nhận `*.` ở đầu.
        var isWildcard = false
        if (value.contains('*')) {
            if (value.startsWith("*.")) {
                isWildcard = true
                value = value.substring(2)
            } else {
                return Result.Invalid("wildcard_not_at_start")
            }
        }

        if (value.isEmpty()) return Result.Invalid("empty")

        // 8. Chỉ ASCII.
        for (ch in value) {
            if (ch.code > 127) return Result.Invalid("non_ascii")
        }

        // 9. Độ dài.
        if (value.length > MAX_HOSTNAME_LENGTH) return Result.Invalid("too_long")

        // 10. Từ chối IP literal (IPv4 hoặc bất cứ thứ gì chứa ':' như IPv6).
        if (IPV4.matches(value) || value.contains(':')) return Result.Invalid("ip_literal")

        // 11. Kiểm tra từng label.
        val labels = value.split('.')
        if (labels.size < 2) return Result.Invalid("needs_two_labels")
        for (label in labels) {
            if (label.isEmpty() || label.length > MAX_LABEL_LENGTH) {
                return Result.Invalid("invalid_label")
            }
            if (!LABEL.matches(label)) return Result.Invalid("invalid_label")
        }

        // 12. TLD không được là số thuần.
        val tld = labels[labels.size - 1]
        if (PURE_DIGITS.matches(tld)) return Result.Invalid("invalid_label")

        val normalized = if (isWildcard) "*.$value" else value
        return Result.Ok(normalized, isWildcard)
    }

    /** Trả về domain đã chuẩn hoá, hoặc null nếu không hợp lệ. */
    fun tryNormalize(input: String): String? = when (val r = normalize(input)) {
        is Result.Ok -> r.domain
        is Result.Invalid -> null
    }

    /**
     * Chuẩn hoá hostname nhận từ tầng DNS.
     * Khác với `normalize`: KHÔNG cắt path (hostname không có path) và KHÔNG validate
     * (đây là đường nóng — chỉ làm phần tối thiểu cần thiết để so khớp).
     */
    fun normalizeHostname(raw: String): String = raw.trim().lowercase().trimEnd('.')

    private fun firstIndexOfAny(value: String, chars: CharArray): Int {
        var best = -1
        for (ch in chars) {
            val idx = value.indexOf(ch)
            if (idx != -1 && (best == -1 || idx < best)) best = idx
        }
        return best
    }
}
