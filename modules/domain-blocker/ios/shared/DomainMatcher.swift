import Foundation

/// DomainMatcher — bộ so khớp domain cho đường nóng (DNS proxy trong extension).
///
/// ⚠️ ĐÂY LÀ BẢN MIRROR của `lib/domain/matcher.ts` và `DomainMatcher.kt`.
///
/// THUẬT TOÁN (suffix walk trên Set):
///   Với host `a.b.example.com`, thử lần lượt các hậu tố:
///     a.b.example.com -> b.example.com -> example.com -> com
///   Mỗi bước là 1 lần tra Set O(1) => chi phí O(số label), KHÔNG phụ thuộc số rule.
///
/// NGỮ NGHĨA:
///   - `example.com`    chặn chính nó VÀ mọi subdomain.
///   - `*.example.com`  chỉ chặn subdomain, KHÔNG chặn `example.com`.
///
/// ⚠️ AN TOÀN LUỒNG:
///   Class này KHÔNG thread-safe trong giai đoạn xây dựng. Quy ước sử dụng:
///     1. App chính (hoặc extension) tạo instance MỚI và nạp đủ rule.
///     2. Instance được gán vào một thuộc tính chỉ đọc (xem `SharedBlocklist`).
///     3. Luồng DNS chỉ ĐỌC.
///   Nhờ vậy luồng DNS không cần khoá.
///
/// Vì sao dùng `final class` thay vì `struct`:
///   `Set<String>` là kiểu giá trị, nên một `struct` sẽ bị COPY mỗi lần truyền vào
///   hàm — với vài nghìn rule thì đó là chi phí thật trên mỗi truy vấn DNS.
///   `final class` truyền theo tham chiếu, và `final` cho phép compiler tối ưu
///   dispatch tĩnh.
public final class DomainMatcher {

    public enum MatchKind: String {
        case exact
        case wildcard
    }

    public struct MatchResult {
        public let blocked: Bool
        public let matchedRule: String?
        public let kind: MatchKind?

        public static let notBlocked = MatchResult(blocked: false, matchedRule: nil, kind: nil)
    }

    /// Rule dạng `example.com` — khớp cả host lẫn subdomain.
    private var exact = Set<String>()
    /// Rule dạng `*.example.com` — chỉ khớp subdomain.
    private var wildcard = Set<String>()

    public init(rules: [String] = []) {
        exact.reserveCapacity(rules.count)
        for rule in rules { add(rule) }
    }

    /// Nạp một rule. Chỉ dùng trong giai đoạn XÂY DỰNG (trước khi công bố).
    public func add(_ rawRule: String) {
        let rule = DomainNormalizer.normalizeHostname(rawRule)
        if rule.isEmpty { return }

        if rule.hasPrefix("*.") {
            let base = String(rule.dropFirst(2))
            if !base.isEmpty { wildcard.insert(base) }
            return
        }
        exact.insert(rule)
    }

    /// Xoá một rule. Chỉ dùng trong giai đoạn XÂY DỰNG.
    public func remove(_ rawRule: String) {
        let rule = DomainNormalizer.normalizeHostname(rawRule)
        if rule.hasPrefix("*.") {
            wildcard.remove(String(rule.dropFirst(2)))
        } else {
            exact.remove(rule)
        }
    }

    public func contains(_ rawRule: String) -> Bool {
        let rule = DomainNormalizer.normalizeHostname(rawRule)
        if rule.hasPrefix("*.") { return wildcard.contains(String(rule.dropFirst(2))) }
        return exact.contains(rule)
    }

    public func removeAll() {
        exact.removeAll()
        wildcard.removeAll()
    }

    public func replaceAll(_ rules: [String]) {
        removeAll()
        for rule in rules { add(rule) }
    }

    public var count: Int { exact.count + wildcard.count }
    public var exactCount: Int { exact.count }
    public var wildcardCount: Int { wildcard.count }

    /// So khớp một hostname. Đây là hàm chạy trên đường nóng.
    public func match(_ rawHostname: String) -> MatchResult {
        let host = DomainNormalizer.normalizeHostname(rawHostname)
        if host.isEmpty { return .notBlocked }

        var start = host.startIndex

        while true {
            let suffix = String(host[start...])

            if exact.contains(suffix) {
                return MatchResult(blocked: true, matchedRule: suffix, kind: .exact)
            }

            // `start != host.startIndex` nghĩa là host THỰC SỰ là subdomain của suffix.
            // Thiếu điều kiện này, `*.example.com` sẽ chặn luôn `example.com` — sai ngữ nghĩa.
            if start != host.startIndex && wildcard.contains(suffix) {
                return MatchResult(blocked: true, matchedRule: "*.\(suffix)", kind: .wildcard)
            }

            guard let dot = host[start...].firstIndex(of: ".") else { break }
            start = host.index(after: dot)
        }

        return .notBlocked
    }

    /// Bản rút gọn cho đường nóng.
    public func isBlocked(_ rawHostname: String) -> Bool {
        return match(rawHostname).blocked
    }

    /// Xuất toàn bộ rule để ghi xuống App Group.
    public func toArray() -> [String] {
        var out = Array(exact)
        out.append(contentsOf: wildcard.map { "*." + $0 })
        return out
    }
}
