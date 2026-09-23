import Foundation

/// VpnConstants — hằng số hạ tầng phía iOS.
///
/// ⚠️ File này được compile vào CẢ HAI target (app chính và Network Extension).
/// Các giá trị phải khớp với `lib/config.ts` (JS) và `VpnConstants.kt` (Android).
/// Ba nơi, một hợp đồng.
public enum VpnConstants {

    /// IP ảo gán cho interface tunnel. Chỉ tồn tại bên trong tunnel.
    /// Dùng dải 10.111.222.x để tránh trùng mạng nhà/công ty thường gặp.
    public static let tunnelIpv4Address = "10.111.222.1"

    /// IP ảo của DNS proxy. `NEDNSSettings.servers` trỏ về đây, nên MỌI truy vấn DNS
    /// của hệ thống sẽ đi vào tunnel.
    public static let tunnelDnsAddress = "10.111.222.2"

    /// Tiền tố mạng của tunnel. /32 = chỉ một địa chỉ.
    public static let tunnelPrefixLength = 32

    /// MTU của tunnel. 1500 là giá trị chuẩn của Ethernet và an toàn với mọi mạng.
    public static let mtu = 1500

    /// Tên hiển thị của cấu hình VPN trong Cài đặt hệ thống.
    public static let tunnelDescription = "Chặn domain"

    /// Cổng DNS chuẩn.
    public static let dnsPort: UInt16 = 53

    /// Kích thước buffer đọc gói từ `packetFlow`.
    /// Gói IP tối đa 65535 byte; 32767 là ngưỡng an toàn mà Apple khuyến nghị.
    public static let maxPacketSize = 32767

    /// Buffer cho câu trả lời từ DNS thượng nguồn (EDNS0 cho phép tới 4096).
    public static let maxDnsResponseSize = 4096

    /// Chờ tối đa cho mỗi DNS thượng nguồn trước khi thử cái tiếp theo.
    public static let upstreamTimeoutSeconds: TimeInterval = 4

    // ────────────────────────────────────────────────────── cấu hình tiêm lúc build

    /// Khoá Info.plist chứa App Group id, do config plugin ghi vào lúc prebuild.
    ///
    /// Giá trị ở Info.plist là nguồn SỰ THẬT (chảy từ `app.config.ts`). Hai hằng số
    /// bên dưới chỉ là phương án dự phòng khi chạy ngoài ngữ cảnh build của Expo
    /// (ví dụ unit test, hoặc ai đó copy file thủ công).
    public static let appGroupIdPlistKey = "DomainBlockerAppGroupId"

    /// Khoá Info.plist chứa địa chỉ DNS ảo của tunnel.
    public static let tunnelDnsAddressPlistKey = "DomainBlockerTunnelDnsAddress"

    /// Dự phòng khi Info.plist thiếu khoá. PHẢI khớp với `app.config.ts`.
    public static let fallbackAppGroupId = "group.com.domainblocker.shared"

    /// Dự phòng khi Info.plist thiếu khoá. PHẢI khớp với `tunnelDnsAddress` ở trên.
    public static let fallbackTunnelDnsAddress = "10.111.222.2"

    // ─────────────────────────────────────────────────────────── khoá App Group

    /// Khoá UserDefaults chung, chứa danh sách rule. PHẢI giống nhau ở cả hai target.
    ///
    /// Nếu app chính và extension dùng khoá khác nhau, extension sẽ đọc được danh sách
    /// RỖNG và chạy mà không chặn gì — lỗi im lặng, rất khó phát hiện vì VPN vẫn "bật".
    public static let blocklistKey = "domain-blocker:blocklist:v1"

    /// Khoá chứa cấu hình (DNS thượng nguồn, chế độ trả lời...).
    public static let settingsKey = "domain-blocker:settings:v1"

    // ───────────────────────────────────────────────── trạng thái chia sẻ

    /// Extension ghi trạng thái thật của tunnel vào đây để app chính đọc được.
    public static let extensionStatusKey = "domain-blocker:extension-status:v1"

    /// Số lần chặn, extension ghi, app chính đọc.
    public static let blockedCountKey = "domain-blocker:blocked-count:v1"

    /// Số lần chặn theo từng domain. Extension ghi, app chính đọc cho màn Chẩn đoán.
    ///
    /// Vì sao phải qua App Group chứ không phải đọc trực tiếp: extension là tiến trình
    /// riêng, không có cách nào để nó gọi hàm trong app chính. App Group là kênh duy nhất.
    /// Hệ quả: số liệu trên màn Chẩn đoán có độ trễ tới 1 giây (xem chu kỳ ghi trong
    /// `DnsProxyEngine.flushBlockedCount`).
    public static let blockedStatsKey = "domain-blocker:blocked-stats:v1"

    /// Danh sách các lần chặn gần đây (mới nhất trước) — cho luồng sự kiện trên UI.
    public static let recentBlockedKey = "domain-blocker:recent-blocked:v1"

    // ───────────────────────────────────────────────────────────── chế độ

    public static let blockResponseSinkhole = "sinkhole"
    public static let blockResponseNxdomain = "nxdomain"

    // ───────────────────────────────────────────────────── chuỗi theo hợp đồng

    /// Chuỗi trạng thái VPN. PHẢI khớp `VpnStatus` trong `types.ts` (TS) và
    /// `VpnStatus` trong `Types.kt` (Android). Ba nơi, một hợp đồng.
    ///
    /// Vì sao khai báo thành hằng số thay vì viết chuỗi rải rác: một lần gõ sai
    /// (`"Stopped"` thay vì `"stopped"`) là đủ để máy trạng thái bên JS rơi vào nhánh
    /// mặc định — UI kẹt ở trạng thái cũ mà không có lỗi nào được ném ra.
    public enum VpnStatusString {
        public static let stopped = "stopped"
        public static let starting = "starting"
        public static let running = "running"
        public static let stopping = "stopping"
        /// ⚠️ Không có `NEVPNStatus` nào ánh xạ sang giá trị này. Trạng thái `error`
        /// chỉ được phát khi phát hiện sự cố (ví dụ cấu hình VPN bị xoá khỏi hệ thống)
        /// — xem `DomainBlockerModule.emitStatus`.
        public static let error = "error"
    }

    /// Mã lỗi theo hợp đồng JS. PHẢI khớp `VpnErrorCode` trong `types.ts` và `Types.kt`.
    ///
    /// Lưu ý: khai báo ở đây là để Swift có một nơi định nghĩa ĐẦY ĐỦ (tránh gõ sai),
    /// KHÔNG có nghĩa là iOS sinh ra được tất cả. Hai mã dưới đây không bao giờ xuất
    /// hiện trên iOS — xem `__tests__/logic/platformContract.test.ts`:
    ///   - `UNSUPPORTED_PLATFORM`: do LỚP MOCK phía JS sinh ra (khi chạy trên web hoặc
    ///     khi không có native module). iOS là nền tảng được hỗ trợ.
    ///   - `SERVICE_KILLED`: iOS không có foreground service để bị hệ thống kill.
    public enum VpnErrorCodeString {
        public static let permissionDenied = "PERMISSION_DENIED"
        public static let permissionRevoked = "PERMISSION_REVOKED"
        public static let unsupportedPlatform = "UNSUPPORTED_PLATFORM"
        public static let tunnelStartFailed = "TUNNEL_START_FAILED"
        public static let tunnelConfigMissing = "TUNNEL_CONFIG_MISSING"
        public static let serviceKilled = "SERVICE_KILLED"
        public static let unknown = "UNKNOWN"
    }
}
