import Foundation

/// DomainNormalizer — chuẩn hoá input người dùng thành "rule" domain.
///
/// ⚠️ ĐÂY LÀ BẢN MIRROR của `lib/domain/normalize.ts` và `DomainNormalizer.kt`.
/// Ba bản phải cho cùng kết quả với cùng input.
///
/// Vì sao native cũng phải chuẩn hoá dù JS đã làm:
///   1. Extension tự persist danh sách chặn. Sau khi app được cập nhật, dữ liệu cũ
///      vẫn còn trên đĩa — native phải tự bảo vệ mình.
///   2. Hostname từ tầng DNS là dữ liệu KHÔNG tin cậy (do phần mềm bên ngoài kiểm soát).
public enum DomainNormalizer {

    private static let maxHostnameLength = 253
    private static let maxLabelLength = 63

    public enum Result: Equatable {
        case ok(domain: String, isWildcard: Bool)
        case invalid(reason: String)
    }

    /// Chuẩn hoá chuỗi bất kỳ thành rule domain.
    ///
    /// Lưu ý về hiệu năng: hàm này chạy trên đường nóng (mỗi truy vấn DNS). Vì vậy
    /// phần validate đầy đủ chỉ dùng cho input người dùng; hostname từ DNS đi qua
    /// `normalizeHostname` — chỉ hạ chữ hoa và bỏ dấu chấm cuối.
    public static func normalize(_ input: String) -> Result {
        var value = input.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        if value.isEmpty { return .invalid(reason: "empty") }

        // 1. Bỏ scheme (`https://`, `ftp://`...).
        if let range = value.range(of: "^[a-z][a-z0-9+.-]*://", options: .regularExpression) {
            value.removeSubrange(range)
        }

        // 2. Bỏ userinfo (`user:pass@host`).
        if let atIndex = value.lastIndex(of: "@") {
            value = String(value[value.index(after: atIndex)...])
        }

        // 3. Cắt tại path / query / fragment. Làm TRƯỚC khi bỏ port vì
        //    "example.com:8080/path" — cắt tại "/" ra "example.com:8080" rồi mới bỏ port.
        if let cutIndex = firstIndex(ofAny: ["/", "?", "#"], in: value) {
            value = String(value[value.startIndex..<cutIndex])
        }

        // 4. Bỏ port ở cuối.
        if let range = value.range(of: ":\\d{1,5}$", options: .regularExpression) {
            value.removeSubrange(range)
        }

        // 5. Bỏ dấu chấm cuối (FQDN root), kể cả lặp nhiều lần.
        while value.hasSuffix(".") { value.removeLast() }

        if value.isEmpty { return .invalid(reason: "empty") }

        // 6. Wildcard: chỉ chấp nhận `*.` ở đầu.
        var isWildcard = false
        if value.contains("*") {
            if value.hasPrefix("*.") {
                isWildcard = true
                value = String(value.dropFirst(2))
            } else {
                return .invalid(reason: "wildcard_not_at_start")
            }
        }

        if value.isEmpty { return .invalid(reason: "empty") }

        // 7. Chỉ ASCII. Dùng `unicodeScalars` để bắt được mọi ký tự ngoài ASCII,
        //    kể cả ký tự tổ hợp (ví dụ "ế" có thể là 2 scalar).
        for scalar in value.unicodeScalars where scalar.value > 127 {
            return .invalid(reason: "non_ascii")
        }

        // 8. Độ dài.
        if value.count > maxHostnameLength { return .invalid(reason: "too_long") }

        // 9. Từ chối IP literal (IPv4 hoặc IPv6 — IPv6 luôn chứa ':').
        if value.contains(":") { return .invalid(reason: "ip_literal") }
        if value.range(of: "^\\d{1,3}(\\.\\d{1,3}){3}$", options: .regularExpression) != nil {
            return .invalid(reason: "ip_literal")
        }

        // 10. Kiểm tra từng label.
        let labels = value.split(separator: ".", omittingEmptySubsequences: false).map(String.init)
        if labels.count < 2 { return .invalid(reason: "needs_two_labels") }

        for label in labels {
            if label.isEmpty || label.count > maxLabelLength {
                return .invalid(reason: "invalid_label")
            }
            // Cho phép `_` vì có record kiểu `_dmarc.example.com`.
            if label.range(of: "^[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?$", options: .regularExpression) == nil {
                return .invalid(reason: "invalid_label")
            }
        }

        // 11. TLD không được là số thuần.
        if let tld = labels.last, tld.range(of: "^\\d+$", options: .regularExpression) != nil {
            return .invalid(reason: "invalid_label")
        }

        return .ok(domain: isWildcard ? "*.\(value)" : value, isWildcard: isWildcard)
    }

    /// Trả về domain đã chuẩn hoá, hoặc nil nếu không hợp lệ.
    public static func tryNormalize(_ input: String) -> String? {
        if case let .ok(domain, _) = normalize(input) { return domain }
        return nil
    }

    /// Chuẩn hoá hostname nhận từ tầng DNS — đường nóng, chỉ làm phần tối thiểu.
    ///
    /// `lowercased()` của Swift dùng Unicode full case mapping, khác với Kotlin/JS ở
    /// một số ký tự đặc biệt. Nhưng ở đây ta đã giới hạn ASCII (hostname hợp lệ chỉ
    /// chứa a-z0-9-.), nên ba nền tảng cho kết quả giống nhau.
    public static func normalizeHostname(_ raw: String) -> String {
        var value = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        while value.hasSuffix(".") { value.removeLast() }
        return value
    }

    private static func firstIndex(ofAny characters: [Character], in value: String) -> String.Index? {
        var best: String.Index?
        for character in characters {
            guard let index = value.firstIndex(of: character) else { continue }
            if best == nil || index < best! { best = index }
        }
        return best
    }
}
