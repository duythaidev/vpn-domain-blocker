import Foundation

/// SharedBlocklist — cầu nối dữ liệu giữa app chính và Network Extension qua App Group.
///
/// ═══════════════════════════════════════════════════════════════════════════
/// VÌ SAO CẦN APP GROUP
/// ═══════════════════════════════════════════════════════════════════════════
/// Trên iOS, extension là một TIẾN TRÌNH RIÊNG BIỆT. Nó không dùng chung bộ nhớ,
/// không dùng chung sandbox với app chính. `UserDefaults.standard` của app chính
/// và của extension là HAI vùng dữ liệu hoàn toàn khác nhau.
///
/// App Group tạo ra một vùng chứa chung mà cả hai đọc/ghi được. Đây là kênh DUY NHẤT
/// để đưa danh sách chặn từ app chính vào extension.
///
/// ⚠️ LỖI IM LẶNG NGUY HIỂM NHẤT CỦA KIẾN TRÚC NÀY:
///   Nếu App Group chưa được cấu hình (thiếu entitlement ở một trong hai target),
///   `UserDefaults(suiteName:)` trả về nil hoặc một vùng rỗng. Extension vẫn khởi động,
///   VPN vẫn hiện "đang bật", nhưng danh sách rule RỖNG -> không chặn gì cả.
///   Người dùng thấy VPN bật mà web vẫn vào được — và không có log nào báo lỗi.
///
///   Vì vậy: `loadRules()` trả về nil khi KHÔNG đọc được App Group (khác với mảng rỗng
///   khi App Group hoạt động nhưng chưa có rule). Caller PHẢI phân biệt hai trường hợp này.
public enum SharedBlocklist {

    /// Vùng dữ liệu chung. Nil nghĩa là App Group CHƯA được cấu hình đúng.
    ///
    /// Truyền `suiteName` tường minh; KHÔNG dùng `UserDefaults.standard`.
    public static func sharedDefaults(appGroupId: String) -> UserDefaults? {
        return UserDefaults(suiteName: appGroupId)
    }

    /// Đọc danh sách rule.
    ///
    /// - Returns: `nil` khi không truy cập được App Group (lỗi cấu hình — cần báo động).
    ///            Mảng rỗng khi App Group hoạt động nhưng chưa có rule nào.
    public static func loadRules(appGroupId: String) -> [String]? {
        guard let defaults = sharedDefaults(appGroupId: appGroupId) else { return nil }

        // Đọc từ khoá dạng JSON string thay vì `stringArray(forKey:)`.
        // Lý do: `stringArray` trả về nil cho cả "chưa có" và "kiểu dữ liệu sai",
        // không phân biệt được. JSON cho phép kiểm tra tường minh.
        guard let raw = defaults.string(forKey: VpnConstants.blocklistKey) else {
            return []
        }
        guard let data = raw.data(using: .utf8) else { return [] }

        do {
            return try JSONDecoder().decode([String].self, from: data)
        } catch {
            // JSON hỏng -> coi như rỗng. Không được để extension crash vì dữ liệu lỗi.
            NSLog("[SharedBlocklist] JSON danh sách chặn không đọc được: \(error)")
            return []
        }
    }

    /// Ghi danh sách rule (chỉ app chính gọi).
    public static func saveRules(_ rules: [String], appGroupId: String) -> Bool {
        guard let defaults = sharedDefaults(appGroupId: appGroupId) else { return false }
        guard let data = try? JSONEncoder().encode(rules),
              let json = String(data: data, encoding: .utf8) else {
            return false
        }
        defaults.set(json, forKey: VpnConstants.blocklistKey)

        // Đồng bộ ngay. Không có `synchronize()`, thay đổi có thể chỉ được ghi ra đĩa
        // sau vài giây — trong khoảng đó extension vẫn đọc bản cũ. Với danh sách chặn
        // thì độ trễ này gây ra hành vi "vừa thêm domain mà chưa chặn được".
        defaults.synchronize()
        return true
    }

    /// Xây matcher từ dữ liệu đang có trong App Group.
    /// Trả về nil khi App Group không truy cập được (xem ghi chú ở đầu file).
    public static func loadMatcher(appGroupId: String) -> DomainMatcher? {
        guard let rules = loadRules(appGroupId: appGroupId) else { return nil }
        return DomainMatcher(rules: rules)
    }

    // ───────────────────────────────────────────────────────── cấu hình

    /// Đọc cấu hình do app chính ghi xuống. Trả về giá trị mặc định nếu chưa có.
    public static func loadSettings(appGroupId: String) -> [String: Any] {
        guard let defaults = sharedDefaults(appGroupId: appGroupId),
              let raw = defaults.string(forKey: VpnConstants.settingsKey),
              let data = raw.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else {
            return defaultSettings()
        }
        return object
    }

    public static func saveSettings(_ settings: [String: Any], appGroupId: String) -> Bool {
        guard let defaults = sharedDefaults(appGroupId: appGroupId),
              let data = try? JSONSerialization.data(withJSONObject: settings),
              let json = String(data: data, encoding: .utf8)
        else {
            return false
        }
        defaults.set(json, forKey: VpnConstants.settingsKey)
        defaults.synchronize()
        return true
    }

    public static func defaultSettings() -> [String: Any] {
        return [
            "upstreamDns": ["1.1.1.1", "8.8.8.8"],
            "blockResponseMode": VpnConstants.blockResponseSinkhole,
            "autoStartOnBoot": false,
            "logBlockedEvents": true,
            "maxLogEntries": 500,
        ]
    }

    /// Lấy danh sách DNS thượng nguồn từ cấu hình, có kiểm tra hợp lệ.
    public static func upstreamDns(from settings: [String: Any]) -> [String] {
        guard let list = settings["upstreamDns"] as? [String] else {
            return ["1.1.1.1", "8.8.8.8"]
        }
        let cleaned = list
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
        // Danh sách rỗng sẽ làm MỌI truy vấn không chặn bị treo -> quay về mặc định.
        return cleaned.isEmpty ? ["1.1.1.1", "8.8.8.8"] : cleaned
    }

    // ─────────────────────────────────────────── trạng thái extension -> app

    /// Extension ghi trạng thái thật của tunnel để app chính đọc.
    ///
    /// Vì sao cần: `NETunnelProviderManager.connection.status` của app chính phản ánh
    /// trạng thái theo góc nhìn của hệ thống, nhưng KHÔNG cho biết extension có thực sự
    /// đọc được danh sách chặn hay không. Nếu App Group hỏng, extension vẫn chạy nhưng
    /// vô dụng — app chính cần phát hiện điều đó.
    public static func writeExtensionStatus(_ status: [String: Any], appGroupId: String) {
        guard let defaults = sharedDefaults(appGroupId: appGroupId),
              let data = try? JSONSerialization.data(withJSONObject: status),
              let json = String(data: data, encoding: .utf8)
        else { return }
        defaults.set(json, forKey: VpnConstants.extensionStatusKey)
    }

    public static func readExtensionStatus(appGroupId: String) -> [String: Any]? {
        guard let defaults = sharedDefaults(appGroupId: appGroupId),
              let raw = defaults.string(forKey: VpnConstants.extensionStatusKey),
              let data = raw.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return nil }
        return object
    }

    public static func writeBlockedCount(_ count: Int, appGroupId: String) {
        guard let defaults = sharedDefaults(appGroupId: appGroupId) else { return }
        defaults.set(count, forKey: VpnConstants.blockedCountKey)
        defaults.synchronize()
    }

    public static func readBlockedCount(appGroupId: String) -> Int {
        guard let defaults = sharedDefaults(appGroupId: appGroupId) else { return 0 }
        return defaults.integer(forKey: VpnConstants.blockedCountKey)
    }

    // ─────────────────────────── số liệu chặn theo domain (extension -> app)

    /// Ghi bảng đếm theo domain. Extension gọi theo chu kỳ, không phải mỗi truy vấn —
    /// UserDefaults là nơi lưu trữ, không phải cơ sở dữ liệu.
    public static func writeBlockedStats(_ stats: [String: Int], appGroupId: String) {
        guard let defaults = sharedDefaults(appGroupId: appGroupId),
              let data = try? JSONSerialization.data(withJSONObject: stats),
              let json = String(data: data, encoding: .utf8)
        else { return }
        defaults.set(json, forKey: VpnConstants.blockedStatsKey)
    }

    public static func readBlockedStats(appGroupId: String) -> [String: Int] {
        guard let defaults = sharedDefaults(appGroupId: appGroupId),
              let raw = defaults.string(forKey: VpnConstants.blockedStatsKey),
              let data = raw.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return [:] }

        // JSONSerialization trả số về dạng NSNumber, phải ép kiểu tường minh.
        var out: [String: Int] = [:]
        for (key, value) in object {
            if let number = value as? NSNumber { out[key] = number.intValue }
        }
        return out
    }

    /// Ghi danh sách các lần chặn gần đây (mới nhất TRƯỚC).
    public static func writeRecentBlocked(_ events: [[String: Any]], appGroupId: String) {
        guard let defaults = sharedDefaults(appGroupId: appGroupId),
              let data = try? JSONSerialization.data(withJSONObject: events),
              let json = String(data: data, encoding: .utf8)
        else { return }
        defaults.set(json, forKey: VpnConstants.recentBlockedKey)
    }

    public static func readRecentBlocked(appGroupId: String) -> [[String: Any]] {
        guard let defaults = sharedDefaults(appGroupId: appGroupId),
              let raw = defaults.string(forKey: VpnConstants.recentBlockedKey),
              let data = raw.data(using: .utf8),
              let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
        else { return [] }
        return array
    }
}
