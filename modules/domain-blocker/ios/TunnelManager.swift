import Foundation
import NetworkExtension

/// Lỗi của tầng quản lý tunnel, kèm mã lỗi theo hợp đồng JS.
///
/// Ánh xạ sang `VpnErrorCode` trong `modules/domain-blocker/src/types.ts`.
/// Nguyên tắc: UI cần một CÂU HƯỚNG DẪN cụ thể, không phải một stack trace.
public enum TunnelManagerError: Error {
    /// Không đọc được App Group — lỗi cấu hình entitlement.
    case appGroupUnreachable
    /// Không lưu được cấu hình tunnel vào hệ thống.
    case saveFailed(Error)
    /// Hệ thống từ chối bật tunnel (thường là người dùng bấm "Cancel" ở dialog xin quyền).
    case startFailed(Error)
    /// Chưa cài cấu hình tunnel.
    case notInstalled
    /// Gửi provider message thất bại.
    case messageFailed(Error?)
    /// Provider message trả về dữ liệu không đọc được.
    case invalidResponse

    /// Mã lỗi theo hợp đồng JS.
    public var code: String {
        switch self {
        case .appGroupUnreachable: return VpnConstants.VpnErrorCodeString.tunnelConfigMissing
        case .saveFailed: return VpnConstants.VpnErrorCodeString.tunnelConfigMissing
        case .notInstalled: return VpnConstants.VpnErrorCodeString.tunnelConfigMissing
        case .messageFailed: return VpnConstants.VpnErrorCodeString.tunnelStartFailed
        case .invalidResponse: return VpnConstants.VpnErrorCodeString.unknown
        case .startFailed(let error):
            return TunnelManager.errorCode(for: error)
        }
    }

    public var message: String {
        switch self {
        case .appGroupUnreachable:
            return "Không đọc được vùng dữ liệu chung (App Group). Kiểm tra entitlement ở cả app và extension."
        case .saveFailed:
            return "Không lưu được cấu hình VPN vào hệ thống."
        case .notInstalled:
            return "Chưa cài đặt cấu hình VPN. Hãy bật lại để cài."
        case .messageFailed:
            return "Không liên lạc được với extension."
        case .invalidResponse:
            return "Extension trả về dữ liệu không đọc được."
        case .startFailed(let error):
            return error.localizedDescription
        }
    }
}

/// TunnelManager — quản lý cấu hình VPN của hệ thống trên iOS.
///
/// ⚠️ ĐÂY LÀ BẢN ĐỐI ỨNG của `BlockerVpnService.kt` (Android), nhưng mô hình hoàn toàn khác:
///
///   ┌─────────────┬──────────────────────────────┬──────────────────────────────────┐
///   │             │ Android                      │ iOS                              │
///   ├─────────────┼──────────────────────────────┼──────────────────────────────────┤
///   │ Ai chạy VPN  │ Service trong chính app      │ Tiến trình extension riêng       │
///   │ Bật bằng     │ startForegroundService       │ NETunnelProviderManager +        │
///   │             │                              │ saveToPreferences + startVPNTunnel│
///   │ Xin quyền    │ Dialog của VpnService.prepare│ Dialog hệ thống khi start lần đầu │
///   │ Trạng thái   │ Biến trong tiến trình        │ NEVPNStatus của hệ thống          │
///   │ Gửi dữ liệu  │ Gọi hàm trực tiếp            │ App Group + provider message      │
///   └─────────────┴──────────────────────────────┴──────────────────────────────────┘
///
/// Hệ quả quan trọng nhất: trên iOS, TRẠNG THÁI THẬT nằm ở HỆ THỐNG, không phải ở app.
/// Người dùng có thể tắt VPN từ Cài đặt hệ thống, hoặc hệ thống tự tắt khi hết pin.
/// Vì vậy app KHÔNG bao giờ được ghi nhớ trạng thái của riêng mình — luôn đọc
/// `manager.connection.status` (xem `useVpnStore` phía JS cũng không persist trạng thái).
public final class TunnelManager {

    private let appGroupId: String
    private let providerBundleIdentifier: String
    private let serverAddress: String

    private let lock = NSLock()
    private var cachedManager: NETunnelProviderManager?

    /// Tên hiển thị trong Cài đặt > VPN của hệ thống.
    public static let tunnelDescription = "Chặn domain"

    public init(appGroupId: String, serverAddress: String) {
        self.appGroupId = appGroupId
        self.serverAddress = serverAddress
        // Bundle id của extension LUÔN là bundle id của app + ".tunnel".
        // Suy ra thay vì viết cứng: một lần đổi tên app là đủ để giá trị viết cứng sai,
        // và hậu quả là iOS không tìm thấy extension (không có log lỗi rõ ràng).
        // Quy tắc này phải khớp với `tunnelBundleIdentifier()` trong plugins/ios/extensionTemplates.ts.
        let appBundleId = Bundle.main.bundleIdentifier ?? "com.domainblocker.app"
        self.providerBundleIdentifier = "\(appBundleId).tunnel"
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Ánh xạ trạng thái & lỗi
    // ═════════════════════════════════════════════════════════════════════════

    /// Ánh xạ `NEVPNStatus` của hệ thống sang chuỗi `VpnStatus` của hợp đồng JS.
    ///
    /// ⚠️ Hàm này KHÔNG BAO GIỜ trả `"error"`: `NEVPNStatus` không có trạng thái lỗi —
    /// nó chỉ mô tả kết nối đang ở đâu (đã ngắt / đang nối / đã nối / đang ngắt).
    /// Trạng thái `"error"` của hợp đồng JS được sinh ở `DomainBlockerModule.emitStatus`
    /// khi phát hiện một sự cố cụ thể (ví dụ cấu hình VPN bị xoá khỏi hệ thống).
    /// Trên Android, `error` là một trạng thái thật của service; trên iOS nó là SUY LUẬN.
    ///
    /// `.reasserting` (hệ thống đang dựng lại tunnel sau khi đổi mạng) được coi là
    /// `running`: theo góc nhìn người dùng, việc chặn vẫn đang diễn ra. Nếu coi nó là
    /// `starting`, UI sẽ nhấp nháy mỗi lần điện thoại chuyển từ Wi-Fi sang 4G.
    public static func mapStatus(_ status: NEVPNStatus) -> String {
        switch status {
        case .invalid, .disconnected: return VpnConstants.VpnStatusString.stopped
        case .connecting: return VpnConstants.VpnStatusString.starting
        case .connected, .reasserting: return VpnConstants.VpnStatusString.running
        case .disconnecting: return VpnConstants.VpnStatusString.stopping
        @unknown default: return VpnConstants.VpnStatusString.stopped
        }
    }

    /// Ánh xạ lỗi của `NEVPNError` sang `VpnErrorCode`.
    ///
    /// `configurationDisabled` là trường hợp PHỔ BIẾN NHẤT và cũng dễ hiểu nhầm nhất:
    /// nó xảy ra khi người dùng bấm "Cancel" ở dialog xin quyền VPN lần đầu. Thông báo
    /// thô của hệ thống ("The operation couldn't be completed") không nói gì cho người
    /// dùng biết phải làm gì — nên ta ánh xạ nó sang PERMISSION_DENIED.
    public static func errorCode(for error: Error) -> String {
        let nsError = error as NSError
        guard nsError.domain == NEVPNErrorDomain,
              let code = NEVPNError.Code(rawValue: nsError.code) else {
            return VpnConstants.VpnErrorCodeString.unknown
        }

        switch code {
        case .configurationInvalid: return VpnConstants.VpnErrorCodeString.tunnelConfigMissing
        case .configurationDisabled: return VpnConstants.VpnErrorCodeString.permissionDenied
        case .configurationStale: return VpnConstants.VpnErrorCodeString.tunnelConfigMissing
        case .configurationReadWriteFailed: return VpnConstants.VpnErrorCodeString.tunnelConfigMissing
        case .connectionFailed: return VpnConstants.VpnErrorCodeString.tunnelStartFailed
        case .configurationUnknown: return VpnConstants.VpnErrorCodeString.unknown
        @unknown default: return VpnConstants.VpnErrorCodeString.unknown
        }
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Cài đặt / cập nhật cấu hình
    // ═════════════════════════════════════════════════════════════════════════

    /// Nạp cấu hình tunnel đã có, hoặc tạo mới nếu chưa có.
    ///
    /// Vì sao phải `saveToPreferences` rồi `loadFromPreferences` lại: sau khi lưu, đối
    /// tượng manager trong bộ nhớ chưa có `connection` hợp lệ. Apple yêu cầu nạp lại
    /// trước khi dùng. Bỏ bước này, `startVPNTunnel` sẽ ném lỗi khó hiểu.
    @discardableResult
    public func loadOrCreate() async throws -> NETunnelProviderManager {
        let existing = try await loadExisting()

        let manager = existing ?? NETunnelProviderManager()

        if existing == nil {
            let proto = NETunnelProviderProtocol()
            proto.providerBundleIdentifier = providerBundleIdentifier
            // `serverAddress` với packet tunnel chỉ là nhãn hiển thị, không phải địa chỉ
            // thật sự được kết nối tới. Dùng địa chỉ DNS ảo cho quán nhất với cấu hình
            // mà extension dựng trong `PacketTunnelProvider.buildNetworkSettings`.
            proto.serverAddress = serverAddress
            manager.protocolConfiguration = proto
            manager.localizedDescription = Self.tunnelDescription
            manager.isEnabled = true
        }

        try await save(manager)

        // Nạp lại để lấy `connection` hợp lệ.
        let reloaded = try await loadExisting()
        guard let reloaded else { throw TunnelManagerError.saveFailed(NSError(domain: "TunnelManager", code: -1)) }

        setCachedManager(reloaded)
        return reloaded
    }

    private func loadExisting() async throws -> NETunnelProviderManager? {
        let managers: [NETunnelProviderManager] = try await withCheckedThrowingContinuation { continuation in
            NETunnelProviderManager.loadAllFromPreferences { managers, error in
                if let error {
                    continuation.resume(throwing: error)
                    return
                }
                continuation.resume(returning: managers ?? [])
            }
        }

        // Tìm cấu hình của CHÍNH extension này. Không lấy phần tử đầu tiên: máy có thể
        // đang có VPN của ứng dụng khác, và nhặt nhầm sẽ khiến app điều khiển VPN lạ.
        return managers.first { manager in
            guard let proto = manager.protocolConfiguration as? NETunnelProviderProtocol else { return false }
            return proto.providerBundleIdentifier == providerBundleIdentifier
        }
    }

    private func save(_ manager: NETunnelProviderManager) async throws {
        do {
            try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                manager.saveToPreferences { error in
                    if let error {
                        continuation.resume(throwing: error)
                    } else {
                        continuation.resume(returning: ())
                    }
                }
            }
        } catch {
            throw TunnelManagerError.saveFailed(error)
        }
    }

    /// Cài mới hoặc cập nhật cấu hình tunnel, KHÔNG bật tunnel.
    ///
    /// Đây là thứ `requestPermission()` gọi tới. Trên iOS, việc "xin quyền" không phải
    /// một hành động riêng: quyền được cấp ngầm khi người dùng bấm "Allow" ở dialog hệ
    /// thống trong lần `startVPNTunnel()` đầu tiên. Chuẩn bị cấu hình trước giúp lần bật
    /// đầu tiên chỉ còn đúng một dialog, không kèm độ trễ lưu cấu hình.
    public func installOrUpdateConfiguration() async throws {
        _ = try await loadOrCreate()
    }

    /// Cấu hình có tồn tại VÀ đang được bật không.
    ///
    /// Đây là định nghĩa "có quyền VPN" trên iOS — khác Android, nơi quyền là một trạng
    /// thái do người dùng cấp qua dialog và được hệ thống ghi nhớ riêng. Trên iOS, người
    /// dùng có thể vào Cài đặt > VPN và tắt cấu hình; khi đó `isEnabled == false` và ta
    /// phải coi như chưa có quyền, nếu không nút bật sẽ im lặng không làm gì.
    public func isEnabledConfiguration() async -> Bool {
        guard let manager = try? await loadExisting() else { return false }
        return manager.isEnabled
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Bật / tắt
    // ═════════════════════════════════════════════════════════════════════════

    /// Bật tunnel. Lần đầu sẽ hiện dialog xin quyền của hệ thống.
    public func start() async throws {
        let manager = try await loadOrCreate()

        do {
            try manager.connection.startVPNTunnel()
        } catch {
            // Lỗi ở đây hầu như luôn là `configurationDisabled` (người dùng bấm Cancel)
            // hoặc `connectionFailed` (hệ thống không dựng được tunnel).
            throw TunnelManagerError.startFailed(error)
        }
    }

    /// Dừng tunnel theo cách CHẮC CHẮN dừng được.
    ///
    /// ⚠️ KHÔNG được gọi thẳng `connection.stopVPNTunnel()` ở nơi khác. Khi on-demand
    /// đang bật (tương ứng "tự bật lại"), hệ thống sẽ BẬT LẠI tunnel ngay sau khi ta dừng,
    /// và triệu chứng là "bấm tắt mà VPN vẫn bật" — rất khó đoán nếu không biết.
    /// Phải tắt on-demand TRƯỚC, rồi mới dừng.
    public func stop() async throws {
        guard let manager = try await loadExisting() else {
            // Chưa từng cài cấu hình -> đã ở trạng thái tắt, không phải lỗi.
            return
        }

        if manager.isOnDemandEnabled {
            manager.isOnDemandEnabled = false
            manager.onDemandRules = []
            try await save(manager)
        }

        manager.connection.stopVPNTunnel()
        setCachedManager(manager)
    }

    /// Trạng thái VPN theo hệ thống. Đây là NGUỒN SỰ THẬT duy nhất trên iOS.
    public func currentStatus() -> String {
        guard let manager = cachedManager ?? loadSynchronouslyIfPossible() else {
            return VpnConstants.VpnStatusString.stopped
        }
        return Self.mapStatus(manager.connection.status)
    }

    /// Đọc trạng thái kèm việc nạp lại cấu hình nếu chưa có trong bộ nhớ.
    ///
    /// `NETunnelProviderManager.loadAllFromPreferences` là API bất đồng bộ, nên đây là
    /// hàm async. Dùng ở mọi chỗ cần trạng thái CHÍNH XÁC (ví dụ khi app quay lại foreground).
    public func refreshStatus() async -> String {
        guard let manager = try? await loadExisting() else {
            return VpnConstants.VpnStatusString.stopped
        }
        setCachedManager(manager)
        return Self.mapStatus(manager.connection.status)
    }

    /// Đã cài cấu hình tunnel chưa (khác với "đang bật").
    public func isInstalled() async -> Bool {
        return (try? await loadExisting()) != nil
    }

    /// Extension có đang chạy không.
    public func isExtensionActive() async -> Bool {
        guard let manager = try? await loadExisting() else { return false }
        return manager.connection.status == .connected || manager.connection.status == .reasserting
    }

    /// Đối tượng `connection` để đăng ký theo dõi `NEVPNStatusDidChange`.
    public func connection() async -> NEVPNConnection? {
        guard let manager = try? await loadExisting() else { return nil }
        setCachedManager(manager)
        return manager.connection
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Provider message — kênh duy nhất để nói chuyện với extension
    // ═════════════════════════════════════════════════════════════════════════

    /// Gửi một lệnh tới extension và nhận phản hồi.
    ///
    /// Chỉ hoạt động khi tunnel đang chạy. Khi tunnel tắt, extension không tồn tại nên
    /// không có ai trả lời — hàm này sẽ ném `messageFailed`. Caller PHẢI có đường dự
    /// phòng đọc từ App Group (xem `DomainBlockerModule.readStatusWithFallback`).
    public func send(_ command: String, payload: [String: Any] = [:]) async throws -> [String: Any] {
        let manager = try await loadOrCreate()

        guard let session = manager.connection as? NETunnelProviderSession else {
            throw TunnelManagerError.messageFailed(nil)
        }

        var request = payload
        request["cmd"] = command

        guard let data = try? JSONSerialization.data(withJSONObject: request) else {
            throw TunnelManagerError.invalidResponse
        }

        let responseData: Data? = try await withCheckedThrowingContinuation { continuation in
            do {
                try session.sendProviderMessage(data) { response in
                    continuation.resume(returning: response)
                }
            } catch {
                continuation.resume(throwing: TunnelManagerError.messageFailed(error))
            }
        }

        guard let responseData else { return [:] }
        guard let object = try? JSONSerialization.jsonObject(with: responseData) as? [String: Any] else {
            throw TunnelManagerError.invalidResponse
        }
        return object
    }

    // ═════════════════════════════════════════════════════════════════════════
    // On-demand (tương ứng "always-on" của Android)
    // ═════════════════════════════════════════════════════════════════════════

    /// Bật/tắt chế độ tự kết nối lại của hệ thống.
    ///
    /// ⚠️ KHÁC BIỆT NGỮ NGHĨA so với Android — ghi rõ để không ai hiểu nhầm:
    ///   Android `autoStartOnBoot`: chỉ chạy khi KHỞI ĐỘNG MÁY.
    ///   iOS on-demand: hệ thống tự bật tunnel MỖI KHI có mạng, kể cả sau khi người dùng
    ///   tắt tay hoặc sau khi chuyển Wi-Fi/4G. Nói cách khác, iOS "mạnh tay" hơn.
    ///
    /// Hệ quả cần biết: khi bật on-demand, người dùng KHÔNG thể tắt VPN từ app bằng cách
    /// thông thường — `stopVPNTunnel()` sẽ bị hệ thống bật lại ngay. Muốn tắt thật, phải
    /// tắt `isOnDemandEnabled` trước rồi mới dừng tunnel. Hàm này làm đúng thứ tự đó.
    public func setOnDemand(enabled: Bool) async throws {
        guard let manager = try await loadExisting() else { return }

        manager.isOnDemandEnabled = enabled
        if enabled {
            let rule = NEOnDemandRuleConnect()
            rule.interfaceTypeMatch = .any
            manager.onDemandRules = [rule]
        } else {
            manager.onDemandRules = []
        }

        try await save(manager)
        setCachedManager(manager)
    }

    // ─────────────────────────────────────────────────────────── nội bộ

    private func setCachedManager(_ manager: NETunnelProviderManager) {
        lock.lock()
        cachedManager = manager
        lock.unlock()
    }

    /// Đọc manager đã cache nếu có. Trả nil khi chưa từng nạp — caller phải dùng
    /// đường async. Không tự gọi API đồng bộ vì `NETunnelProviderManager` không có
    /// biến thể đồng bộ nào đáng tin cậy.
    private func loadSynchronouslyIfPossible() -> NETunnelProviderManager? {
        lock.lock()
        defer { lock.unlock() }
        return cachedManager
    }
}
