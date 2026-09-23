import Foundation
import NetworkExtension

/// PacketTunnelProvider — điểm vào của Network Extension trên iOS.
///
/// ═══════════════════════════════════════════════════════════════════════════
/// VÌ SAO iOS CẦN CẢ MỘT TARGET RIÊNG
/// ═══════════════════════════════════════════════════════════════════════════
/// Trên Android, VpnService chỉ là một class trong app — cùng tiến trình, cùng bộ nhớ,
/// chỉ cần khai báo trong manifest. Trên iOS, extension là một TIẾN TRÌNH RIÊNG do hệ
/// thống quản lý: bundle riêng, Info.plist riêng, entitlements riêng, vòng đời riêng.
/// Hệ quả trực tiếp: app chính và extension KHÔNG chia sẻ bộ nhớ, nên mọi dữ liệu phải
/// đi qua App Group (xem `SharedBlocklist.swift`).
///
/// ═══════════════════════════════════════════════════════════════════════════
/// AI GỌI CÁI NÀY
/// ═══════════════════════════════════════════════════════════════════════════
/// KHÔNG phải app chính gọi trực tiếp. Luồng thật:
///
///   App chính: NETunnelProviderManager.saveToPreferences()
///        │        + session.startVPNTunnel()
///        ▼
///   iOS kiểm tra Info.plist của extension, tìm
///   NSExtensionPrincipalClass = $(PRODUCT_MODULE_NAME).PacketTunnelProvider
///        │
///        ▼
///   iOS khởi động tiến trình extension và gọi startTunnel()
///
/// Vì vậy: đổi tên class ở đây mà quên đổi `NSExtensionPrincipalClass` (hoặc ngược lại)
/// sẽ khiến iOS IM LẶNG không khởi động extension. Không có exception, không có log.
/// `startTunnel` chỉ đơn giản là không bao giờ được gọi. Xem `buildExtensionInfoPlist`.
///
/// ═══════════════════════════════════════════════════════════════════════════
/// ⚠️ MỨC ĐỘ TIN CẬY
/// ═══════════════════════════════════════════════════════════════════════════
/// File này được viết trên Windows, KHÔNG biên dịch được ở đây (cần macOS + Xcode).
///   ✅ Logic thuần đã kiểm chứng qua bản Kotlin tương đương + harness 147 assertion:
///      chuẩn hoá domain, so khớp rule, đọc/dựng gói IP/UDP, đọc/dựng DNS message.
///   ⚠️ Phần đặc thù iOS (vòng đời NEPacketTunnelProvider, NEPacketTunnelNetworkSettings,
///      NWConnection) CHƯA chạy trên thiết bị. Bắt buộc phải kiểm trên máy thật trước
///      khi phát hành — xem `docs/ios-extension-setup.md`.
final class PacketTunnelProvider: NEPacketTunnelProvider {

    /// DNS proxy. Nil khi tunnel chưa chạy hoặc đã dừng.
    private var engine: DnsProxyEngine?

    /// App Group id đã giải mã — giữ lại để dùng trong `handleAppMessage`.
    private lazy var resolvedAppGroupId: String = Self.resolveAppGroupId()

    // ═════════════════════════════════════════════════════════════════════════
    // Giải mã cấu hình từ Info.plist
    // ═════════════════════════════════════════════════════════════════════════

    /// Đọc App Group id từ Info.plist của CHÍNH extension.
    ///
    /// Vì sao không hardcode trong Swift: giá trị này phải khớp TUYỆT ĐỐI với
    /// `com.apple.security.application-groups` trong entitlements. Viết cứng ở hai nơi
    /// nghĩa là hai cơ hội để lệch nhau, và hậu quả khi lệch là lỗi im lặng nguy hiểm
    /// nhất của kiến trúc này: extension chạy với danh sách chặn RỖNG, VPN hiện "đang bật",
    /// mà không chặn gì cả.
    ///
    /// Giá trị chảy từ MỘT nguồn: `app.config.ts` -> plugin -> Info.plist -> đọc lúc chạy.
    static func resolveAppGroupId() -> String {
        if let value = Bundle.main.object(forInfoDictionaryKey: VpnConstants.appGroupIdPlistKey) as? String,
           !value.isEmpty {
            return value
        }
        // Thiếu khoá nghĩa là plugin chưa chạy hoặc ai đó sửa Info.plist bằng tay.
        extLog.error(
            "Info.plist thiếu \(VpnConstants.appGroupIdPlistKey, privacy: .public) — dùng giá trị dự phòng. Hãy chạy lại prebuild."
        )
        return VpnConstants.fallbackAppGroupId
    }

    /// Đọc địa chỉ DNS ảo của tunnel từ Info.plist của CHÍNH extension.
    static func resolveTunnelDnsAddress() -> String {
        if let value = Bundle.main.object(forInfoDictionaryKey: VpnConstants.tunnelDnsAddressPlistKey) as? String,
           !value.isEmpty {
            return value
        }
        extLog.error(
            "Info.plist thiếu \(VpnConstants.tunnelDnsAddressPlistKey, privacy: .public) — dùng giá trị dự phòng."
        )
        return VpnConstants.fallbackTunnelDnsAddress
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Dựng network settings — tách riêng để test được
    // ═════════════════════════════════════════════════════════════════════════

    /// Dựng cấu hình mạng cho tunnel. Hàm THUẦN (không đụng trạng thái), nên có thể
    /// kiểm chứng bằng unit test trên macOS mà không cần bật VPN thật.
    ///
    /// ─────────────────────────────────────────────────────────────────────────
    /// ĐÂY LÀ NƠI QUYẾT ĐỊNH TOÀN BỘ HÀNH VI CỦA APP
    /// ─────────────────────────────────────────────────────────────────────────
    /// Ba dòng quan trọng nhất, theo thứ tự:
    ///
    /// 1. `ipv4.includedRoutes = [/32 tới DNS proxy]`
    ///    → SPLIT TUNNEL. Chỉ gói tin tới 10.111.222.2 đi vào tunnel. Mọi traffic khác
    ///      (web, video, game) đi thẳng ra ngoài, KHÔNG qua app.
    ///      Hệ quả: không tốn pin, không giảm tốc độ, không cần tự viết TCP/IP stack.
    ///      Đánh đổi: chỉ chặn được ở tầng DNS (xem ghi chú DoH ở cuối file).
    ///
    ///      ⚠️ Nếu để `includedRoutes` rỗng, iOS hiểu là "định tuyến TẤT CẢ" — full tunnel.
    ///      Khi đó app phải tự chuyển tiếp mọi gói tin ra Internet, và truy vấn thượng
    ///      nguồn của chính extension sẽ quay lại tunnel (đệ quy vô hạn). Xem CẢNH BÁO
    ///      ở đầu `DnsProxyEngine.swift`.
    ///
    /// 2. `dnsSettings.servers = [DNS proxy]`
    ///    → Hệ thống hỏi DNS ở địa chỉ ảo này. Kết hợp với (1), truy vấn DNS đi vào tunnel
    ///      và extension đọc được ở `packetFlow`.
    ///
    /// 3. `dnsSettings.matchDomains = [""]`
    ///    → Chuỗi RỖNG nghĩa là "khớp MỌI domain", tức đây là resolver mặc định cho toàn
    ///      hệ thống. Không có dòng này, iOS có thể vẫn dùng DNS của mạng vật lý cho một
    ///      số truy vấn — và những truy vấn đó KHÔNG bị chặn, trong khi VPN vẫn hiện "bật".
    ///      Đây là dạng lỗi im lặng khó phát hiện nhất của cấu hình iOS.
    static func buildNetworkSettings(dnsAddress: String) -> NEPacketTunnelNetworkSettings {
        let settings = NEPacketTunnelNetworkSettings(tunnelRemoteAddress: dnsAddress)

        // ── (1) Địa chỉ và định tuyến
        let ipv4 = NEIPv4Settings(
            addresses: [VpnConstants.tunnelIpv4Address],
            subnetMasks: ["255.255.255.255"]
        )
        ipv4.includedRoutes = [
            NEIPv4Route(destinationAddress: dnsAddress, subnetMask: "255.255.255.255"),
        ]
        // Không loại trừ gì: mọi thứ không khớp route ở trên đơn giản là không vào tunnel.
        ipv4.excludedRoutes = []
        settings.ipv4Settings = ipv4

        // ── (2) + (3) DNS
        let dns = NEDNSSettings(servers: [dnsAddress])
        dns.matchDomains = [""]
        settings.dnsSettings = dns

        settings.mtu = NSNumber(value: VpnConstants.mtu)

        return settings
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Vòng đời tunnel
    // ═════════════════════════════════════════════════════════════════════════

    override func startTunnel(
        options: [String: NSObject]?,
        completionHandler: @escaping (Error?) -> Void
    ) {
        let appGroupId = resolvedAppGroupId
        let dnsAddress = Self.resolveTunnelDnsAddress()

        extLog.notice(
            "startTunnel: appGroup=\(appGroupId, privacy: .public) dns=\(dnsAddress, privacy: .public)"
        )

        // ── Kiểm tra App Group TRƯỚC khi bật tunnel.
        // Thà từ chối bật còn hơn bật lên rồi không chặn gì: người dùng thấy VPN "đang bật",
        // tin rằng mình đã được bảo vệ, nhưng thực tế không có gì được chặn. Thất bại ồn ào
        // tốt hơn thành công giả.
        guard SharedBlocklist.sharedDefaults(appGroupId: appGroupId) != nil else {
            extLog.error(
                "App Group \(appGroupId, privacy: .public) không truy cập được — từ chối bật tunnel. Kiểm tra com.apple.security.application-groups ở CẢ HAI target."
            )
            completionHandler(NEVPNError(.configurationInvalid))
            return
        }

        let networkSettings = Self.buildNetworkSettings(dnsAddress: dnsAddress)

        setTunnelNetworkSettings(networkSettings) { [weak self] error in
            guard let self else {
                completionHandler(error)
                return
            }

            if let error {
                extLog.error("setTunnelNetworkSettings thất bại: \(error.localizedDescription, privacy: .public)")
                completionHandler(error)
                return
            }

            // Chỉ khởi động DNS proxy SAU KHI cấu hình mạng đã được áp dụng thành công.
            // Nếu đọc gói trước khi route được thiết lập, gói sẽ không bao giờ tới.
            let engine = DnsProxyEngine(packetFlow: self.packetFlow, appGroupId: appGroupId)
            engine.start()
            self.engine = engine

            extLog.notice("Tunnel đã sẵn sàng.")
            completionHandler(nil)
        }
    }

    override func stopTunnel(
        with reason: NEProviderStopReason,
        completionHandler: @escaping () -> Void
    ) {
        extLog.notice("stopTunnel, lý do=\(reason.rawValue, privacy: .public)")

        // `engine.stop()` ghi nốt số lần chặn và trạng thái "stopped" xuống App Group,
        // để app chính không hiển thị số liệu cũ sau khi VPN đã tắt.
        engine?.stop()
        engine = nil

        completionHandler()
    }

    /// iOS gọi khi hệ thống tạm ngưng extension (chuyển mạng, thiết bị ngủ sâu).
    /// Ta không cần làm gì: route và DNS settings vẫn được giữ, `packetFlow` vẫn mở.
    /// Ghi log để khi chẩn đoán biết được thời điểm này có xảy ra hay không.
    override var reasserting: Bool {
        didSet {
            extLog.notice("reasserting = \(self.reasserting, privacy: .public)")
        }
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Kênh điều khiển từ app chính
    // ═════════════════════════════════════════════════════════════════════════

    /// Nhận lệnh từ app chính qua `NETunnelProviderSession.sendProviderMessage`.
    ///
    /// Vì sao cần kênh này khi đã có App Group: App Group là kênh DỮ LIỆU (một chiều,
    /// không có thông báo). Extension không biết app vừa ghi rule mới trừ khi được bảo,
    /// và app không biết extension có thực sự đọc được hay không.
    /// `handleAppMessage` lấp cả hai khoảng trống đó.
    ///
    /// Giao thức: JSON một chiều, trường `cmd` quyết định hành vi.
    ///   - `getStatus`         -> trạng thái đầy đủ của engine
    ///   - `getBlockedCount`   -> số lần chặn trong phiên
    ///   - `getBlockedStats`   -> số lần chặn theo từng domain
    ///   - `getRecentBlocked`  -> các lần chặn gần đây (cho luồng sự kiện trên UI)
    ///   - `resetBlockedCount` -> đặt lại bộ đếm
    ///   - `syncBlocklist`     -> nạp lại danh sách chặn NGAY (đường nhanh)
    ///
    /// `syncBlocklist` trả về cả `appGroupReachable` để app chính phân biệt được
    /// "đã đồng bộ, 0 rule" với "không đọc được App Group" — hai tình huống trông giống
    /// nhau từ bên ngoài nhưng cần xử lý hoàn toàn khác nhau.
    override func handleAppMessage(_ messageData: Data, completionHandler: ((Data?) -> Void)?) {
        guard let object = try? JSONSerialization.jsonObject(with: messageData),
              let request = object as? [String: Any],
              let command = request["cmd"] as? String else {
            extLog.error("Provider message không đọc được (không phải JSON có trường 'cmd').")
            completionHandler?(nil)
            return
        }

        extLog.debug("Provider message: \(command, privacy: .public)")

        switch command {
        case "getStatus":
            completionHandler?(Self.encode(engine?.statusSnapshot() ?? ["state": "stopped"]))

        case "getBlockedCount":
            completionHandler?(Self.encode(["blockedCount": engine?.blockedCountSnapshot() ?? 0]))

        case "getBlockedStats":
            completionHandler?(Self.encode(["stats": engine?.blockedStatsSnapshot() ?? [:]]))
            // Ghi ngay số liệu đang có xuống App Group, để app chính đọc được kể cả khi
            // kênh provider message không khả dụng (ví dụ extension vừa bị hệ thống tạm ngưng).
            engine?.publishStatus()

        case "getRecentBlocked":
            completionHandler?(Self.encode(["events": engine?.recentBlockedSnapshot() ?? []]))

        case "resetBlockedCount":
            engine?.resetBlockedCount()
            completionHandler?(Self.encode(["blockedCount": 0]))

        case "syncBlocklist":
            guard let engine else {
                completionHandler?(Self.encode([
                    "appGroupReachable": false,
                    "ruleCount": 0,
                    "reason": "tunnel chưa chạy",
                ]))
                return
            }
            // Nạp lại CẢ rule lẫn settings: app chính có thể vừa đổi cả hai trong cùng
            // một lần gọi (xem `applySettings` phía Swift của app).
            let reachable = engine.reloadFromAppGroup()
            engine.publishStatus()
            completionHandler?(Self.encode([
                "appGroupReachable": reachable,
                "ruleCount": engine.statusSnapshot()["ruleCount"] ?? 0,
            ]))

        default:
            extLog.error("Lệnh không hỗ trợ: \(command, privacy: .public)")
            completionHandler?(nil)
        }
    }

    private static func encode(_ payload: [String: Any]) -> Data? {
        return try? JSONSerialization.data(withJSONObject: payload)
    }
}

// ═════════════════════════════════════════════════════════════════════════════
// GIỚI HẠN ĐÃ BIẾT CỦA PHƯƠNG ÁN CHẶN Ở TẦNG DNS
// ═════════════════════════════════════════════════════════════════════════════
// Ghi lại ở đây để người đọc mã nguồn không phải suy đoán, và để không ai vô tình
// "sửa" bằng cách thêm định tuyến rộng hơn.
//
// 1. DoH / DoT (DNS over HTTPS/TLS) KHÔNG bị chặn.
//    Trình duyệt hiện đại (Chrome, Firefox, Safari có Private Relay) có thể tự gửi
//    truy vấn DNS qua HTTPS tới 1.1.1.1 hoặc 8.8.8.8, bỏ qua hoàn toàn DNS của hệ thống.
//    Khi đó app không thấy truy vấn nào và không chặn được gì.
//    Đây là đánh đổi ĐÃ BIẾT của kiến trúc split-tunnel ở tầng DNS, không phải lỗi.
//    Hướng khắc phục trong tương lai: chuyển sang NEFilterDataProvider (chặn theo SNI)
//    hoặc full tunnel — cả hai đều tốn pin hơn đáng kể.
//    Màn hình Chẩn đoán trong app có mục hướng dẫn người dùng tắt DoH.
//
// 2. Domain đã được phân giải TRƯỚC khi VPN bật vẫn dùng được cho tới khi hết TTL.
//    Giảm nhẹ: response chặn dùng TTL 60 giây (xem `DnsMessage.buildSinkholeAnswer`).
//
// 3. Chỉ chặn được domain, KHÔNG chặn được kết nối trực tiếp tới địa chỉ IP.
//    Nếu một ứng dụng đã có sẵn IP (hardcode), nó kết nối được mà không cần DNS.
