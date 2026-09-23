import Foundation

/// AppGroupBlocklistStore — phía APP CHÍNH giữ danh sách chặn.
///
/// ⚠️ ĐÂY LÀ BẢN ĐỐI ỨNG của `BlocklistStore.kt` (Android), nhưng có một khác biệt
/// cốt lõi về kiến trúc cần hiểu rõ:
///
///   Android: module và service CÙNG tiến trình. Ghi rule xong là service thấy ngay
///            (qua biến `@Volatile published`). Không có độ trễ.
///
///   iOS:     app chính và extension là HAI tiến trình. Ghi vào App Group không tự
///            thông báo cho extension. Cần hai lớp:
///              a. `NETunnelProviderSession.sendProviderMessage("syncBlocklist")` — tức thời
///              b. extension tự đọc lại App Group mỗi 2 giây — lưới an toàn
///            Lớp (b) nằm trong `DnsProxyEngine.startRefreshTimer()`, không phải ở đây.
///
/// Vì sao class này vẫn giữ một `DomainMatcher` trong bộ nhớ dù app chính không chặn gì:
///   1. Kiểm tra trùng rule trước khi ghi (đồng bộ với `useDomainStore.addDomain` bên JS).
///   2. Đếm rule để hiển thị và để phát hiện lệch với số rule extension báo về.
///   3. Màn Chẩn đoán có "DNS probe" — chạy thử một hostname qua matcher mà không cần bật VPN.
/// Cả ba việc này đều phải cho ra KẾT QUẢ GIỐNG HỆT extension, nên dùng chung `DomainMatcher`.
public final class AppGroupBlocklistStore {

    private let appGroupId: String
    private let lock = NSLock()

    /// Danh sách rule ở dạng chuẩn hoá, đã loại trùng.
    private var rules: [String] = []

    /// Matcher dựng từ `rules`. Chỉ dùng cho việc kiểm tra/đếm ở app chính.
    private var matcher = DomainMatcher()

    public init(appGroupId: String) {
        self.appGroupId = appGroupId
    }

    /// Đọc danh sách hiện có từ App Group vào bộ nhớ.
    ///
    /// - Returns: `false` khi App Group KHÔNG truy cập được (lỗi cấu hình entitlement).
    ///            Đây là tín hiệu phải báo cho người dùng, khác hẳn với "danh sách rỗng".
    @discardableResult
    public func load() -> Bool {
        guard let loaded = SharedBlocklist.loadRules(appGroupId: appGroupId) else {
            lock.lock()
            rules = []
            matcher = DomainMatcher()
            lock.unlock()
            return false
        }

        applyInternal(loaded)
        return true
    }

    /// Thay toàn bộ danh sách. Đây là hàm `startVpn`/`syncDomains` gọi.
    ///
    /// Ghi xuống App Group TRƯỚC rồi mới cập nhật bộ nhớ: nếu ghi thất bại, trạng thái
    /// trong bộ nhớ không được phép "đi trước" trạng thái trên đĩa. Nếu làm ngược lại,
    /// app sẽ hiển thị "đã chặn 12 domain" trong khi extension vẫn thấy danh sách cũ.
    @discardableResult
    public func replaceAll(_ newRules: [String]) -> Bool {
        let normalized = Self.normalizeAll(newRules)
        guard SharedBlocklist.saveRules(normalized, appGroupId: appGroupId) else { return false }
        applyInternal(normalized)
        return true
    }

    @discardableResult
    public func add(_ rule: String) -> Bool {
        let normalized = DomainNormalizer.normalizeHostname(rule)
        guard !normalized.isEmpty else { return false }

        lock.lock()
        var next = rules
        let alreadyPresent = next.contains(normalized)
        if !alreadyPresent { next.append(normalized) }
        lock.unlock()

        guard !alreadyPresent else { return true }

        guard SharedBlocklist.saveRules(next, appGroupId: appGroupId) else { return false }
        applyInternal(next)
        return true
    }

    @discardableResult
    public func remove(_ rule: String) -> Bool {
        let normalized = DomainNormalizer.normalizeHostname(rule)

        lock.lock()
        let next = rules.filter { $0 != normalized }
        let changed = next.count != rules.count
        lock.unlock()

        guard changed else { return true }

        guard SharedBlocklist.saveRules(next, appGroupId: appGroupId) else { return false }
        applyInternal(next)
        return true
    }

    @discardableResult
    public func clear() -> Bool {
        return replaceAll([])
    }

    public func currentRules() -> [String] {
        lock.lock()
        defer { lock.unlock() }
        return rules
    }

    public var count: Int {
        lock.lock()
        defer { lock.unlock() }
        return rules.count
    }

    /// Kiểm tra một hostname có bị chặn không — dùng cho "DNS probe" ở màn Chẩn đoán.
    /// Kết quả phải trùng với những gì extension sẽ làm, vì dùng chung `DomainMatcher`.
    public func probe(_ hostname: String) -> DomainMatcher.MatchResult {
        lock.lock()
        let current = matcher
        lock.unlock()
        return current.match(hostname)
    }

    // ─────────────────────────────────────────────────────────── nội bộ

    private func applyInternal(_ newRules: [String]) {
        let rebuilt = DomainMatcher(rules: newRules)
        lock.lock()
        rules = newRules
        matcher = rebuilt
        lock.unlock()
    }

    /// Chuẩn hoá + loại trùng, GIỮ NGUYÊN THỨ TỰ người dùng thêm vào.
    ///
    /// Vì sao giữ thứ tự thay vì dùng `Set`: UI hiển thị danh sách theo thứ tự thêm vào,
    /// và người dùng nhận ra ngay khi thứ tự nhảy lung tung sau mỗi lần đồng bộ.
    private static func normalizeAll(_ raw: [String]) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        out.reserveCapacity(raw.count)

        for entry in raw {
            let normalized = DomainNormalizer.normalizeHostname(entry)
            if normalized.isEmpty { continue }
            if seen.insert(normalized).inserted { out.append(normalized) }
        }
        return out
    }
}
