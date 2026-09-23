import ExpoModulesCore
import Foundation
import NetworkExtension

/// Lỗi có mã cấu trúc, ném từ module sang JS.
///
/// ⚠️ VÌ SAO `reason` PHẢI CHỨA MÃ LỖI Ở DẠNG CHUỖI:
///   Phía JS, `stores/useVpnStore.ts` có hàm `toErrorCode(error)` hoạt động bằng cách
///   QUÉT CHUỖI message để tìm mã đã biết:
///       for (const code of KNOWN_ERROR_CODES) if (message.includes(code)) return code;
///   Đây là hợp đồng ngầm giữa hai phía. Nếu `reason` chỉ chứa câu tiếng Việt mô tả lỗi,
///   JS sẽ luôn nhận `UNKNOWN` và UI không đưa ra được hướng dẫn cụ thể cho người dùng.
///   Android làm điều tương tự bằng `IllegalStateException(VpnErrorCode.XXX)`.
final class DomainBlockerException: Exception {
    private let code: String
    private let detail: String

    init(code: String, detail: String) {
        self.code = code
        self.detail = detail
        super.init()
    }

    override var reason: String {
        return "\(code): \(detail)"
    }
}

/// DomainBlockerModule — cầu nối JS ↔ native cho iOS.
///
/// ⚠️ BẢN ĐỐI ỨNG của `DomainBlockerModule.kt` (Android). Cùng 16 hàm, cùng 2 sự kiện,
/// cùng hình dạng dữ liệu trả về. Nhưng có BA KHÁC BIỆT CĂN BẢN cần hiểu rõ:
///
/// ┌────────────────────┬──────────────────────────┬─────────────────────────────────────┐
/// │                    │ Android                  │ iOS                                 │
/// ├────────────────────┼──────────────────────────┼─────────────────────────────────────┤
/// │ Tiến trình VPN     │ Cùng tiến trình với app  │ Tiến trình riêng (extension)        │
/// │ Xin quyền          │ Dialog VpnService.prepare│ Dialog hệ thống ở lần start đầu tiên│
/// │ "Quyền" nghĩa là   │ prepare() == null        │ Cấu hình tunnel đã cài & isEnabled  │
/// │ Trạng thái VPN     │ Biến trong tiến trình    │ NEVPNStatus của hệ thống            │
/// │ Sự kiện onDomain-  │ Đẩy trực tiếp từ service │ KHÔNG đẩy được -> phải POLL        │
/// │   Blocked          │                          │                                     │
/// │ Tối ưu pin         │ Có khái niệm             │ Không có -> luôn trả true           │
/// └────────────────────┴──────────────────────────┴─────────────────────────────────────┘
///
/// Điểm cuối cùng là điểm dễ gây hiểu nhầm nhất, nên nói rõ: extension là tiến trình
/// RIÊNG, nó KHÔNG THỂ gọi `sendEvent` của module này. Cách duy nhất để đưa sự kiện
/// "domain X vừa bị chặn" lên JS là: extension ghi vào App Group -> module này đọc theo
/// chu kỳ 2 giây -> phát sự kiện. Hệ quả: trên iOS, luồng sự kiện chặn có độ trễ tới
/// 2 giây, còn trên Android là tức thời. Đây là giới hạn của nền tảng, không phải lựa chọn.
public class DomainBlockerModule: Module {

    // ─────────────────────────────────────────────────────────── hằng số

    /// Chu kỳ đọc App Group để phát sự kiện chặn. Khớp với chu kỳ ghi của extension
    /// (`DnsProxyEngine.refreshInterval`) — đọc nhanh hơn ghi là vô nghĩa.
    private static let blockedPollInterval: TimeInterval = 2

    private static let pollQueue = DispatchQueue(
        label: "com.domainblocker.module.blocked-poll",
        qos: .utility
    )

    // ─────────────────────────────────────────────────────────── trạng thái

    private var appGroupId: String = VpnConstants.fallbackAppGroupId
    private var tunnelDnsAddress: String = VpnConstants.fallbackTunnelDnsAddress

    private var blocklistStore: AppGroupBlocklistStore?
    private var tunnelManager: TunnelManager?

    /// Người quan sát `NEVPNStatusDidChange` — tương ứng `VpnStateRepository.statusListener`
    /// bên Android, nhưng ở đây là observer của NotificationCenter.
    private var statusObserver: NSObjectProtocol?

    /// Timer đọc App Group để phát `onDomainBlocked`.
    private var blockedPollTimer: DispatchSourceTimer?
    private var lastSeenBlockedAt: Int = 0
    private var blockedPollSeeded = false

    /// Trạng thái đã phát lần trước, để phát hiện quyền bị thu hồi.
    private var lastEmittedStatus: String = "stopped"

    // ═════════════════════════════════════════════════════════════════════════
    // Định nghĩa module
    // ═════════════════════════════════════════════════════════════════════════

    public func definition() -> ModuleDefinition {
        Name("DomainBlocker")

        Events("onVpnStatusChanged", "onDomainBlocked")

        OnCreate {
            self.setup()
        }

        OnDestroy {
            self.teardown()
        }

        // ══════════════════════════════════════════════════════ vòng đời VPN

        AsyncFunction("startVpn") { (domains: [String]) async throws in
            try await self.startVpn(domains: domains)
        }

        AsyncFunction("stopVpn") { () async throws in
            try await self.stopVpn()
        }

        AsyncFunction("syncDomains") { (domains: [String]) async throws in
            try await self.syncDomains(domains: domains)
        }

        AsyncFunction("addDomain") { (domain: String) async throws in
            guard let store = self.blocklistStore else {
                throw DomainBlockerException(code: VpnConstants.VpnErrorCodeString.unknown, detail: "Module chưa khởi tạo xong.")
            }
            guard store.add(domain) else {
                throw DomainBlockerException(
                    code: VpnConstants.VpnErrorCodeString.unknown,
                    detail: "Không ghi được vào App Group (kiểm tra entitlement)."
                )
            }
            await self.pushBlocklistToExtension()
        }

        AsyncFunction("removeDomain") { (domain: String) async throws in
            guard let store = self.blocklistStore else {
                throw DomainBlockerException(code: VpnConstants.VpnErrorCodeString.unknown, detail: "Module chưa khởi tạo xong.")
            }
            guard store.remove(domain) else {
                throw DomainBlockerException(
                    code: VpnConstants.VpnErrorCodeString.unknown,
                    detail: "Không ghi được vào App Group (kiểm tra entitlement)."
                )
            }
            await self.pushBlocklistToExtension()
        }

        AsyncFunction("getStatus") { () async -> [String: Any?] in
            return await self.statusPayload()
        }

        // ══════════════════════════════════════════════════════════ quyền

        AsyncFunction("isPermissionGranted") { () async -> Bool in
            return await self.isPermissionGranted()
        }

        AsyncFunction("requestPermission") { () async -> [String: Any?] in
            return await self.requestPermission()
        }

        // ══════════════════════════════════════════════════════ tối ưu pin

        AsyncFunction("isIgnoringBatteryOptimizations") { () async -> Bool in
            // iOS không có cơ chế tương đương. Trả `true` (không phải `false`) là có chủ ý:
            // màn Cài đặt dùng giá trị này để quyết định có hiện cảnh báo "pin có thể tắt VPN"
            // hay không. Trả `false` sẽ hiện một cảnh báo vô nghĩa, kèm một nút bấm không
            // làm gì được — tệ hơn là không hiện gì.
            return true
        }

        AsyncFunction("requestIgnoreBatteryOptimizations") { () async -> Bool in
            return true
        }

        // ══════════════════════════════════════════════════════ chẩn đoán

        AsyncFunction("getDiagnostics") { () async -> [String: Any?] in
            return await self.diagnostics()
        }

        AsyncFunction("getBlockedCount") { () async -> Int in
            return await self.blockedCount()
        }

        AsyncFunction("resetBlockedCount") { () async throws in
            try await self.resetBlockedCount()
        }

        AsyncFunction("getBlockedStats") { () async -> [String: Int] in
            return await self.blockedStats()
        }

        // ══════════════════════════════════════════════════════════ cấu hình

        AsyncFunction("applySettings") { (raw: [String: Any?]) async throws in
            try await self.applySettings(raw)
        }

        AsyncFunction("getSettings") { () async -> [String: Any?] in
            return self.currentSettings()
        }
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Vòng đời module
    // ═════════════════════════════════════════════════════════════════════════

    private func setup() {
        appGroupId = Self.resolvePlistString(
            key: VpnConstants.appGroupIdPlistKey,
            fallback: VpnConstants.fallbackAppGroupId
        )
        tunnelDnsAddress = Self.resolvePlistString(
            key: VpnConstants.tunnelDnsAddressPlistKey,
            fallback: VpnConstants.fallbackTunnelDnsAddress
        )

        let store = AppGroupBlocklistStore(appGroupId: appGroupId)
        let reachable = store.load()
        blocklistStore = store
        tunnelManager = TunnelManager(appGroupId: appGroupId, serverAddress: tunnelDnsAddress)

        if !reachable {
            extLog.error(
                "App Group \(self.appGroupId, privacy: .public) không đọc được từ app chính — kiểm tra entitlement."
            )
        }

        observeStatusChanges()
        startBlockedPolling()

        // Đẩy trạng thái hiện tại lên JS ngay khi module được tạo. Nếu bỏ bước này, app
        // mở lên sẽ hiển thị trạng thái mặc định ("đang tắt") cho tới khi có sự kiện
        // đầu tiên — sai nếu VPN thực tế đang chạy.
        Task { [weak self] in
            guard let self else { return }
            let status = await self.tunnelManager?.refreshStatus() ?? "stopped"
            self.emitStatus(status)
        }
    }

    private func teardown() {
        if let observer = statusObserver {
            NotificationCenter.default.removeObserver(observer)
            statusObserver = nil
        }
        blockedPollTimer?.cancel()
        blockedPollTimer = nil
        // Không gọi stopVpn ở đây: module bị huỷ khi JS reload (Fast Refresh) hoặc khi
        // app vào nền, KHÔNG có nghĩa là người dùng muốn tắt VPN. Tắt ở đây sẽ khiến
        // VPN nhấp nháy mỗi lần sửa code. Trên Android cũng có quyết định tương tự.
    }

    /// Đọc một khoá chuỗi từ Info.plist, có ghi log khi thiếu.
    ///
    /// Dùng CHUNG một khoá cho cả app chính và extension (config plugin ghi vào cả hai).
    /// Nhờ vậy chỉ có một nguồn giá trị: `app.config.ts`.
    private static func resolvePlistString(key: String, fallback: String) -> String {
        if let value = Bundle.main.object(forInfoDictionaryKey: key) as? String, !value.isEmpty {
            return value
        }
        extLog.error(
            "Info.plist thiếu \(key, privacy: .public) — dùng giá trị dự phòng. Hãy chạy lại prebuild."
        )
        return fallback
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Theo dõi trạng thái
    // ═════════════════════════════════════════════════════════════════════════

    /// Đăng ký nhận `NEVPNStatusDidChange`.
    ///
    /// Quan sát với `object: nil` (mọi kết nối) thay vì một connection cụ thể, vì đối tượng
    /// `NEVPNConnection` bị THAY MỚI mỗi lần `loadAllFromPreferences` / `saveToPreferences`.
    /// Nếu gắn chặt vào một connection, sau lần lưu cấu hình đầu tiên ta sẽ không nhận được
    /// thông báo nào nữa — lỗi rất khó phát hiện vì "chỉ xảy ra sau khi người dùng đổi cài đặt".
    private func observeStatusChanges() {
        statusObserver = NotificationCenter.default.addObserver(
            forName: .NEVPNStatusDidChange,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            guard let self else { return }
            Task { [weak self] in
                guard let self else { return }
                let status = await self.tunnelManager?.refreshStatus() ?? "stopped"
                self.emitStatus(status)
            }
        }
    }

    /// Phát `onVpnStatusChanged` lên JS, kèm phát hiện quyền bị thu hồi.
    ///
    /// Vì sao cần phát hiện: người dùng có thể vào Cài đặt hệ thống và xoá cấu hình VPN
    /// bất cứ lúc nào. Khi đó trạng thái chuyển từ `running` sang `stopped` mà KHÔNG có
    /// lời gọi nào từ app. Nếu ta chỉ phát "stopped", UI sẽ hiển thị như thể người dùng
    /// vừa tự tắt — và nút bật sẽ không giải thích được vì sao bật lại không lên.
    /// Android có tín hiệu tường minh (`onRevoke()`); trên iOS ta suy ra từ việc
    /// cấu hình KHÔNG còn tồn tại nữa.
    ///
    /// ⚠️ KHI PHÁT HIỆN SỰ CỐ, PHẢI PHÁT `status = "error"`, KHÔNG phải `"stopped"`.
    /// Đây là điểm dễ làm sai: `mapStatus` chỉ biết `NEVPNStatus`, và `NEVPNStatus` không
    /// có trạng thái lỗi. Nếu ta gửi `{status: "stopped", errorCode: "PERMISSION_REVOKED"}`,
    /// máy trạng thái bên JS sẽ chuyển sang `stopped` và UI hiển thị "Đang tắt" kèm một
    /// mã lỗi không ai đọc — người dùng mất hẳn hướng dẫn "hãy bật lại để cấp quyền".
    /// Android làm đúng điều này bằng `VpnStatus.ERROR + VpnErrorCode.PERMISSION_REVOKED`.
    private func emitStatus(_ status: String) {
        let previous = lastEmittedStatus

        Task { [weak self] in
            guard let self else { return }

            var errorCode: String? = nil
            var message: String? = nil

            if status == VpnConstants.VpnStatusString.stopped,
               previous == VpnConstants.VpnStatusString.running
                   || previous == VpnConstants.VpnStatusString.starting {
                let stillInstalled = await self.tunnelManager?.isInstalled() ?? false
                if !stillInstalled {
                    errorCode = VpnConstants.VpnErrorCodeString.permissionRevoked
                    message = "Cấu hình VPN đã bị xoá khỏi hệ thống."
                }
            }

            // Trạng thái PHÁT ĐI khác trạng thái hệ thống khi có sự cố (xem ghi chú trên).
            let emitted = errorCode == nil ? status : VpnConstants.VpnStatusString.error
            self.lastEmittedStatus = emitted

            self.sendEvent(
                "onVpnStatusChanged",
                [
                    "status": emitted,
                    "errorCode": errorCode,
                    "message": message,
                    "at": Self.nowMs(),
                ]
            )
        }
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Cầu polling cho onDomainBlocked
    // ═════════════════════════════════════════════════════════════════════════

    /// Khởi động timer đọc App Group để phát `onDomainBlocked`.
    ///
    /// ⚠️ ĐÂY LÀ KHÁC BIỆT LỚN NHẤT SO VỚI ANDROID. Ghi lại đầy đủ vì đây là chỗ dễ
    /// "tối ưu" sai nhất:
    ///
    ///   Android: service gọi thẳng `VpnStateRepository.blockedListener` -> `sendEvent`.
    ///            Sự kiện tới JS ngay lập tức, không tốn gì.
    ///
    ///   iOS:     extension là tiến trình riêng, không có kênh nào để gọi `sendEvent`.
    ///            Cách duy nhất là ghi vào App Group rồi đọc lại. Vì vậy phải POLL.
    ///
    /// Đánh đổi đã chấp nhận: tốn một lần đọc UserDefaults mỗi 2 giây, và sự kiện có độ
    /// trễ tối đa 2 giây. Phương án thay thế (đẩy từ extension qua `NETunnelProviderSession`
    /// thì không có chiều ngược; dùng Darwin notification thì phải thêm entitlement và
    /// vẫn không mang được dữ liệu) đều tệ hơn.
    private func startBlockedPolling() {
        let timer = DispatchSource.makeTimerSource(queue: Self.pollQueue)
        timer.schedule(
            deadline: .now() + Self.blockedPollInterval,
            repeating: Self.blockedPollInterval,
            leeway: .milliseconds(300)
        )
        timer.setEventHandler { [weak self] in
            self?.pollBlockedEvents()
        }
        timer.resume()
        blockedPollTimer = timer
    }

    private func pollBlockedEvents() {
        // Chỉ đọc khi tunnel đang chạy: extension không chạy thì không có gì mới, và
        // tránh đánh thức tiến trình đọc đĩa vô ích khi người dùng đã tắt VPN.
        let events = SharedBlocklist.readRecentBlocked(appGroupId: appGroupId)
        guard !events.isEmpty else {
            blockedPollSeeded = true
            return
        }

        // Lần đọc đầu tiên sau khi module được tạo: CHỈ ghi nhận mốc thời gian, KHÔNG phát
        // sự kiện. Lý do: App Group có thể đang chứa tới `maxLogEntries` sự kiện từ phiên
        // trước. Phát hết chúng lên JS sẽ làm `blockedCount` trong store tăng vọt sai lệch
        // so với số thật, và màn Chẩn đoán sẽ tràn một loạt sự kiện cũ.
        // Lịch sử đầy đủ vẫn xem được qua `getDiagnostics`/danh sách gần đây.
        guard blockedPollSeeded else {
            blockedPollSeeded = true
            lastSeenBlockedAt = events.first?["at"] as? Int ?? 0
            return
        }

        // `events` xếp mới nhất trước -> duyệt ngược để phát theo đúng thứ tự thời gian.
        var fresh: [[String: Any]] = []
        for event in events {
            guard let at = event["at"] as? Int, at > lastSeenBlockedAt else { continue }
            fresh.append(event)
        }

        guard !fresh.isEmpty else { return }
        lastSeenBlockedAt = fresh.compactMap { $0["at"] as? Int }.max() ?? lastSeenBlockedAt

        // Phát trên main queue: `sendEvent` chạm tới JS runtime, không nên gọi từ queue nền.
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            for event in fresh.reversed() {
                self.sendEvent(
                    "onDomainBlocked",
                    [
                        "domain": event["domain"] as? String ?? "",
                        "matchedRule": event["matchedRule"] as? String ?? "",
                        "kind": event["kind"] as? String ?? "exact",
                        "layer": "dns",
                        "at": event["at"] as? Int ?? Self.nowMs(),
                    ]
                )
            }
        }
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Nghiệp vụ
    // ═════════════════════════════════════════════════════════════════════════

    private func startVpn(domains: [String]) async throws {
        guard let store = blocklistStore, let manager = tunnelManager else {
            throw DomainBlockerException(code: VpnConstants.VpnErrorCodeString.unknown, detail: "Module chưa khởi tạo xong.")
        }

        // ── Bước 1: ghi danh sách chặn XUỐNG APP GROUP TRƯỚC KHI BẬT TUNNEL.
        // Thứ tự này bắt buộc. Nếu bật tunnel trước rồi mới ghi rule, sẽ có một khoảng
        // thời gian tunnel đang chạy với danh sách RỖNG — mọi truy vấn DNS đi qua tự do.
        // Người dùng thấy VPN "đang bật" nhưng không có gì được chặn.
        guard store.replaceAll(domains) else {
            throw DomainBlockerException(
                code: VpnConstants.VpnErrorCodeString.tunnelConfigMissing,
                detail: "Không ghi được danh sách chặn vào App Group. Kiểm tra entitlement application-groups."
            )
        }

        guard store.count > 0 else {
            // Bật VPN với danh sách rỗng là vô nghĩa và gây hiểu nhầm. Từ chối ồn ào
            // tốt hơn im lặng chạy.
            throw DomainBlockerException(
                code: VpnConstants.VpnErrorCodeString.tunnelConfigMissing,
                detail: "Chưa có domain nào trong danh sách chặn."
            )
        }

        // ── Bước 2: idempotent. Đang chạy thì chỉ đồng bộ danh sách.
        let current = await manager.refreshStatus()
        if current == "running" || current == "starting" {
            await pushBlocklistToExtension()
            return
        }

        // ── Bước 3: bật tunnel. Lần đầu sẽ hiện dialog xin quyền của hệ thống.
        do {
            try await manager.start()
        } catch let error as TunnelManagerError {
            throw DomainBlockerException(code: error.code, detail: error.message)
        } catch {
            throw DomainBlockerException(
                code: TunnelManager.errorCode(for: error),
                detail: error.localizedDescription
            )
        }

        lastEmittedStatus = "starting"
    }

    private func stopVpn() async throws {
        guard let manager = tunnelManager else {
            throw DomainBlockerException(code: VpnConstants.VpnErrorCodeString.unknown, detail: "Module chưa khởi tạo xong.")
        }

        // Dùng `stop()` (chứ không gọi thẳng `connection.stopVPNTunnel()`): nếu on-demand
        // đang bật (tương ứng "tự bật lại" trong Cài đặt), dừng đơn thuần sẽ bị hệ thống
        // bật lại ngay lập tức. `stop()` tắt on-demand trước rồi mới dừng.
        do {
            try await manager.stop()
        } catch let error as TunnelManagerError {
            throw DomainBlockerException(code: error.code, detail: error.message)
        } catch {
            throw DomainBlockerException(
                code: TunnelManager.errorCode(for: error),
                detail: error.localizedDescription
            )
        }
    }

    private func syncDomains(domains: [String]) async throws {
        guard let store = blocklistStore else {
            throw DomainBlockerException(code: VpnConstants.VpnErrorCodeString.unknown, detail: "Module chưa khởi tạo xong.")
        }
        guard store.replaceAll(domains) else {
            throw DomainBlockerException(
                code: VpnConstants.VpnErrorCodeString.tunnelConfigMissing,
                detail: "Không ghi được danh sách chặn vào App Group."
            )
        }
        await pushBlocklistToExtension()
    }

    /// Báo extension nạp lại danh sách — ĐƯỜNG NHANH, không chờ timer 2 giây.
    ///
    /// Thất bại ở đây KHÔNG phải lỗi: extension cũng tự đọc lại App Group theo chu kỳ,
    /// nên rule mới vẫn có hiệu lực trong tối đa 2 giây. Vì vậy ta chỉ ghi log ở mức debug
    /// và không ném lỗi — ném lỗi sẽ khiến `addDomain` trông như thất bại dù thực tế đã ghi xong.
    private func pushBlocklistToExtension() async {
        guard let manager = tunnelManager else { return }
        let status = await manager.refreshStatus()
        guard status == VpnConstants.VpnStatusString.running
            || status == VpnConstants.VpnStatusString.starting else { return }

        do {
            _ = try await manager.send("syncBlocklist")
        } catch {
            extLog.debug("Không gửi được syncBlocklist (sẽ tự đồng bộ theo chu kỳ): \(String(describing: error), privacy: .public)")
        }
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Quyền
    // ═════════════════════════════════════════════════════════════════════════

    /// Trên iOS, "có quyền VPN" nghĩa là: cấu hình tunnel đã được cài vào hệ thống
    /// VÀ đang ở trạng thái bật.
    ///
    /// Khác Android (nơi `VpnService.prepare() == null` là đủ). iOS không có API
    /// "xin quyền" riêng — quyền được cấp ngầm khi người dùng đồng ý ở dialog xuất hiện
    /// trong lần `startVPNTunnel()` đầu tiên. Vì vậy trước lần bật đầu tiên, hàm này
    /// trả `false` một cách trung thực.
    private func isPermissionGranted() async -> Bool {
        guard let manager = tunnelManager else { return false }
        guard await manager.isInstalled() else { return false }
        // Cấu hình tồn tại nhưng bị vô hiệu hoá (người dùng tắt trong Cài đặt) -> coi như chưa có quyền.
        return await manager.isEnabledConfiguration()
    }

    /// "Xin quyền" trên iOS = cài/cập nhật cấu hình tunnel.
    ///
    /// KHÔNG hiện dialog nào: dialog xin quyền VPN của iOS chỉ xuất hiện khi thực sự
    /// bắt đầu tunnel. Vì vậy hàm này chỉ CHUẨN BỊ, còn `startVpn` mới là nơi người dùng
    /// nhìn thấy hộp thoại và bấm Đồng ý / Huỷ.
    private func requestPermission() async -> [String: Any?] {
        guard let manager = tunnelManager else {
            return ["granted": false, "userConsented": false, "errorCode": "UNKNOWN"]
        }

        do {
            try await manager.installOrUpdateConfiguration()
            let granted = await manager.isEnabledConfiguration()
            return [
                "granted": granted,
                "userConsented": granted,
                "errorCode": granted ? nil : "PERMISSION_DENIED",
            ]
        } catch let error as TunnelManagerError {
            return ["granted": false, "userConsented": false, "errorCode": error.code]
        } catch {
            return [
                "granted": false,
                "userConsented": false,
                "errorCode": TunnelManager.errorCode(for: error),
            ]
        }
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Trạng thái & chẩn đoán
    // ═════════════════════════════════════════════════════════════════════════

    private func statusPayload() async -> [String: Any?] {
        let status = await tunnelManager?.refreshStatus() ?? "stopped"
        lastEmittedStatus = status

        // Đọc mã lỗi gần nhất mà extension báo về (nếu có). Extension ghi trạng thái của
        // nó vào App Group, và trạng thái đó có thể chứa lý do dừng mà app chính không biết.
        let extensionStatus = SharedBlocklist.readExtensionStatus(appGroupId: appGroupId)
        let errorCode = extensionStatus?["errorCode"] as? String
        let message = extensionStatus?["message"] as? String

        return [
            "status": status,
            "errorCode": errorCode,
            "message": message,
            "at": Self.nowMs(),
        ]
    }

    private func diagnostics() async -> [String: Any?] {
        guard let manager = tunnelManager else {
            return ["platform": "ios", "status": VpnConstants.VpnStatusString.stopped, "isMock": false]
        }

        let status = await manager.refreshStatus()
        let installed = await manager.isInstalled()
        let extensionActive = await manager.isExtensionActive()
        let extensionStatus = SharedBlocklist.readExtensionStatus(appGroupId: appGroupId)
        let settings = currentSettings()

        // `ruleCount` lấy từ App Group (app chính vừa ghi) — đây là con số mà extension
        // SẼ đọc. Nếu khác `useDomainStore.domains.length` bên JS, ta biết việc ghi đã hỏng.
        let ruleCount = blocklistStore?.count ?? 0

        return [
            "platform": "ios",
            "status": status,
            "ruleCount": ruleCount,
            "blockedCount": extensionStatus?["blockedCount"] as? Int
                ?? SharedBlocklist.readBlockedCount(appGroupId: appGroupId),
            "permissionGranted": installed && (await manager.isEnabledConfiguration()),
            // iOS không có khái niệm miễn tối ưu pin.
            "ignoringBatteryOptimizations": true,
            "tunnelInstalled": installed,
            // `serviceRunning` là khái niệm của Android; trên iOS để false để UI không
            // hiển thị một dòng vô nghĩa.
            "serviceRunning": false,
            "extensionActive": extensionActive,
            "startedAt": extensionStatus?["startedAt"] as? Int,
            "uptimeMs": extensionStatus?["uptimeMs"] as? Int,
            "dnsUpstreams": settings["upstreamDns"] as? [String] ?? [],
            "blocklistSource": "App Group(\(appGroupId))",
            "isMock": false,
            // Trường bổ sung riêng của iOS — quan trọng vì đây là dấu hiệu DUY NHẤT
            // phân biệt "App Group hỏng" với "chưa có rule nào". Xem `SharedBlocklist.loadRules`.
            "appGroupReachable": extensionStatus?["appGroupReachable"] as? Bool
                ?? (blocklistStore != nil),
        ]
    }

    private func blockedCount() async -> Int {
        // Ưu tiên provider message (số liệu tươi nhất, đọc từ bộ nhớ extension).
        if let manager = tunnelManager,
           let response = try? await manager.send("getBlockedCount"),
           let count = response["blockedCount"] as? Int {
            return count
        }
        // Dự phòng: đọc App Group. Đây là đường đi khi tunnel chưa chạy — và cũng là lý do
        // số liệu vẫn đúng sau khi app bị hệ thống kill rồi mở lại.
        return SharedBlocklist.readBlockedCount(appGroupId: appGroupId)
    }

    private func blockedStats() async -> [String: Int] {
        if let manager = tunnelManager,
           let response = try? await manager.send("getBlockedStats"),
           let stats = response["stats"] as? [String: Int] {
            return stats
        }
        return SharedBlocklist.readBlockedStats(appGroupId: appGroupId)
    }

    private func resetBlockedCount() async throws {
        // Xoá ở App Group trước: nếu extension đang chạy và ta chỉ gửi message, việc
        // reset sẽ mất khi extension khởi động lại (nó đọc từ App Group).
        SharedBlocklist.writeBlockedCount(0, appGroupId: appGroupId)
        SharedBlocklist.writeBlockedStats([:], appGroupId: appGroupId)
        SharedBlocklist.writeRecentBlocked([], appGroupId: appGroupId)
        lastSeenBlockedAt = 0

        if let manager = tunnelManager, (try? await manager.send("resetBlockedCount")) == nil {
            extLog.debug("Không reset được bộ đếm trong extension (có thể tunnel đang tắt).")
        }
    }

    // ═════════════════════════════════════════════════════════════════════════
    // Cấu hình
    // ═════════════════════════════════════════════════════════════════════════

    /// Chuẩn hoá cấu hình từ JS rồi ghi xuống App Group.
    ///
    /// Dùng `[String: Any?]` (từ điển) thay vì một struct `Codable`: JS có thể gửi THIẾU
    /// trường (ví dụ sau khi nâng cấp app, store cũ chưa có khoá mới). Với từ điển, ta áp
    /// giá trị mặc định cho từng trường một cách tường minh. Với `Codable`, thiếu trường
    /// là lỗi giải mã — và cả cấu hình bị bỏ, tệ hơn nhiều so với việc chỉ một trường về mặc định.
    private func applySettings(_ raw: [String: Any?]) async throws {
        var sanitized = SharedBlocklist.defaultSettings()

        // ── DNS thượng nguồn: tối đa 3, bỏ rỗng, kiểm tra định dạng IPv4.
        if let list = raw["upstreamDns"] as? [String] {
            let cleaned = list
                .map { $0.trimmingCharacters(in: .whitespaces) }
                .filter { Self.isValidIpv4($0) }
                .prefix(3)
            // Danh sách rỗng sẽ làm MỌI truy vấn không chặn bị treo -> quay về mặc định.
            if !cleaned.isEmpty {
                sanitized["upstreamDns"] = Array(cleaned)
            }
        }

        if let mode = raw["blockResponseMode"] as? String,
           mode == VpnConstants.blockResponseSinkhole || mode == VpnConstants.blockResponseNxdomain {
            sanitized["blockResponseMode"] = mode
        }

        if let autoStart = raw["autoStartOnBoot"] as? Bool {
            sanitized["autoStartOnBoot"] = autoStart
        }

        if let logBlocked = raw["logBlockedEvents"] as? Bool {
            sanitized["logBlockedEvents"] = logBlocked
        }

        if let maxEntries = raw["maxLogEntries"] as? Int {
            sanitized["maxLogEntries"] = min(max(maxEntries, 0), 5000)
        }

        guard SharedBlocklist.saveSettings(sanitized, appGroupId: appGroupId) else {
            throw DomainBlockerException(
                code: VpnConstants.VpnErrorCodeString.tunnelConfigMissing,
                detail: "Không ghi được cấu hình vào App Group."
            )
        }

        // ── On-demand (tương ứng "tự bật lại" của Android). Xem ghi chú về khác biệt
        //    ngữ nghĩa trong `TunnelManager.setOnDemand`.
        if let manager = tunnelManager {
            let desired = sanitized["autoStartOnBoot"] as? Bool ?? false
            do {
                try await manager.setOnDemand(enabled: desired)
            } catch {
                // Không ném lỗi: cấu hình đã ghi thành công, chỉ phần on-demand thất bại.
                // Ném ở đây sẽ khiến người dùng thấy "lưu cài đặt thất bại" dù mọi thứ khác đã lưu.
                extLog.error("Không đặt được on-demand: \(String(describing: error), privacy: .public)")
            }
        }

        // Đẩy ngay xuống extension nếu đang chạy, để cài đặt có hiệu lực tức thì.
        await pushBlocklistToExtension()
    }

    private func currentSettings() -> [String: Any?] {
        let raw = SharedBlocklist.loadSettings(appGroupId: appGroupId)
        return [
            "upstreamDns": SharedBlocklist.upstreamDns(from: raw),
            "blockResponseMode": raw["blockResponseMode"] as? String ?? VpnConstants.blockResponseSinkhole,
            "autoStartOnBoot": raw["autoStartOnBoot"] as? Bool ?? false,
            "logBlockedEvents": raw["logBlockedEvents"] as? Bool ?? true,
            "maxLogEntries": raw["maxLogEntries"] as? Int ?? 500,
        ]
    }

    /// Kiểm tra IPv4 hợp lệ. Khớp với `isValidIpv4` trong `stores/useSettingsStore.ts`
    /// và `SettingsStore.sanitize()` bên Kotlin — ba nơi phải cho cùng kết quả.
    static func isValidIpv4(_ value: String) -> Bool {
        let parts = value.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4 else { return false }
        for part in parts {
            // `Int("01")` trả 1, nhưng "01" là octet không hợp lệ theo cách viết thông thường.
            // Chấp nhận nó cũng không gây hại, nên ta chỉ kiểm tra dải giá trị.
            guard let number = Int(part), number >= 0, number <= 255 else { return false }
            // Chặn chuỗi rỗng và ký tự lạ mà `Int` có thể bỏ qua (ví dụ "+1").
            guard part.allSatisfy({ $0.isNumber }) else { return false }
        }
        return true
    }

    private static func nowMs() -> Int {
        return Int(Date().timeIntervalSince1970 * 1000)
    }
}
