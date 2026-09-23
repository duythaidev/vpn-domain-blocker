import Foundation
import Network
import os

/// Logger dùng chung cho extension.
///
/// Dùng `os.Logger` thay vì `print` vì log của extension không ra stdout: nó chỉ hiện
/// trong Console.app (lọc theo subsystem) hoặc qua `log stream --predicate`. Đây là
/// kênh DUY NHẤT để chẩn đoán khi extension chạy trên thiết bị thật.
///
/// Subsystem nên khớp với bundle id của extension để dễ lọc.
let extLog = Logger(subsystem: "com.domainblocker.app.tunnel", category: "vpn")

/// Chạy một closure đúng MỘT lần, dù bị gọi từ nhiều luồng.
///
/// Vì sao cần: một truy vấn thượng nguồn có thể kết thúc theo ba đường khác nhau
/// (nhận được dữ liệu, timeout, lỗi kết nối) và cả ba đều cần gọi `completion`.
/// Không có chốt này, callback bị gọi 2-3 lần -> ghi 2-3 gói trả lời trùng vào flow.
private final class RunOnce {
    private let lock = NSLock()
    private var done = false

    func run(_ block: () -> Void) {
        lock.lock()
        if done {
            lock.unlock()
            return
        }
        done = true
        lock.unlock()
        block()
    }
}

/// DnsProxyEngine — trái tim của việc chặn: một DNS resolver cục bộ chạy trong tunnel.
///
/// ⚠️ ĐÂY LÀ BẢN MIRROR của `DnsProxy.kt` (Android), nhưng KHÁC ở một điểm cốt lõi:
/// Android đọc gói từ `ParcelFileDescriptor` của `tun`; iOS đọc gói từ
/// `NEPacketTunnelFlow`. Về mặt logic là như nhau, nhưng API vào/ra hoàn toàn khác,
/// nên không thể chia sẻ mã nguồn giữa hai nền tảng. Phần dùng chung được (chuẩn hoá
/// domain, so khớp rule) đã nằm ở `ios/shared/` và `android/.../Domain*.kt`.
///
/// ═══════════════════════════════════════════════════════════════════════════
/// LUỒNG DỮ LIỆU
/// ═══════════════════════════════════════════════════════════════════════════
///
///   Trình duyệt hỏi "www.facebook.com là gì?"
///            │
///            ▼  (hệ điều hành gửi tới DNS server của tunnel: 10.111.222.2)
///   ┌──────────────────────────────────────────┐
///   │  packetFlow (chỉ định tuyến /32 DNS)     │
///   └──────────────────────────────────────────┘
///            │  gói IPv4/UDP thô
///            ▼
///   ┌──────────────────────────────────────────┐
///   │  readNextBatch() — đọc, đẩy vào workQueue│
///   └──────────────────────────────────────────┘
///            │
///            ▼
///   ┌──────────────────────────────────────────┐
///   │  handlePacket()                          │
///   │   1. IpUdpPacket.parse   -> src/dst/port │
///   │   2. DnsMessage.parseQuery -> tên miền   │
///   │   3. DomainMatcher.match -> chặn?        │
///   └──────────────────────────────────────────┘
///            │                        │
///      bị chặn │                        │ không bị chặn
///            ▼                        ▼
///   ┌──────────────────┐   ┌──────────────────────────────┐
///   │ Dựng câu trả lời │   │ Forward lên DNS thượng nguồn │
///   │ sinkhole/NXDOMAIN│   │ (NWConnection UDP)           │
///   └──────────────────┘   └──────────────────────────────┘
///            │                        │
///            └───────────┬────────────┘
///                        ▼
///            packetFlow.writePackets (đã đảo chiều nguồn/đích)
///
/// ═══════════════════════════════════════════════════════════════════════════
/// BỐN QUYẾT ĐỊNH THIẾT KẾ QUAN TRỌNG
/// ═══════════════════════════════════════════════════════════════════════════
///
/// 1. KHÔNG CẦN `protect()` NHƯNG CHỈ VÌ ĐANG DÙNG SPLIT TUNNEL.
///    iOS không có API `protect(socket)`. Trên Android, thiếu `protect()` gây vòng lặp
///    vô hạn vì gói đi ra lại bị định tuyến vào tunnel. Ở đây điều đó KHÔNG xảy ra,
///    và lý do rất cụ thể: `NEIPv4Settings.includedRoutes` chỉ chứa ĐÚNG một route
///    /32 tới 10.111.222.2. Gói từ extension tới 1.1.1.1 không khớp route đó nên đi
///    thẳng ra interface vật lý.
///
///    ⚠️ CẢNH BÁO: nếu ai đó đổi `includedRoutes` thành `0.0.0.0/0` (full tunnel),
///    tính chất trên MẤT HIỆU LỰC. Truy vấn thượng nguồn của extension sẽ quay lại
///    chính tunnel -> đệ quy vô hạn -> DNS chết hoàn toàn, và triệu chứng là "bật VPN
///    là mất mạng". Khi đó BẮT BUỘC phải ghim `NWParameters.requiredInterface` vào
///    interface vật lý (lấy từ `NWPathMonitor`). Xem `makeUpstreamParameters()`.
///
/// 2. MỘT KẾT NỐI MỚI CHO MỖI TRUY VẤN (có đánh đổi).
///    Cách khác là dùng 1 socket và ghép cặp hỏi/đáp theo DNS transaction ID.
///    Cách đó tiết kiệm hơn nhưng phải tự quản lý bảng chờ, timeout, ID trùng — phức
///    tạp và dễ sai. Với tần suất DNS thực tế, kết nối theo từng truy vấn nằm trong
///    ngưỡng chấp nhận được, đổi lại là code đúng đắn, dễ kiểm chứng.
///
/// 3. ĐỌC VÀ XỬ LÝ TÁCH HÀNG ĐỢI.
///    `readNextBatch` chỉ đọc và chuyển gói cho `workQueue`. Nếu xử lý (gọi mạng ra
///    ngoài, chờ tối đa 4 giây) ngay trong completion handler của `readPackets`,
///    một DNS thượng nguồn chậm sẽ làm nghẽn toàn bộ tunnel -> mọi trang web đứng.
///    Đây là lỗi "chặn xong thì mạng chết".
///
/// 4. DANH SÁCH CHẶN ĐƯỢC NẠP LẠI THEO CHU KỲ, KHÔNG CHỈ KHI CÓ TIN NHẮN.
///    Trên Android, module và service cùng tiến trình nên chỉ cần công bố lại biến
///    `@Volatile`. Trên iOS, extension là TIẾN TRÌNH RIÊNG: nó không thấy thay đổi
///    trong App Group trừ khi được bảo. Ta dùng hai lớp:
///      a. app chính gửi provider message `syncBlocklist` (đường nhanh, tức thời);
///      b. `refreshTimer` đọc lại App Group mỗi 2 giây (lưới an toàn khi (a) thất bại
///         — ví dụ app bị hệ thống kill trước khi kịp gửi).
///    Lớp (b) là thứ khiến "thêm domain rồi quay lại app là đã chặn" luôn đúng.
final class DnsProxyEngine {

    // ───────────────────────────────────────────────────────────── phụ thuộc

    private let packetFlow: NEPacketTunnelFlow
    private let appGroupId: String

    /// Hàng đợi xử lý gói. Serial để tránh hai truy vấn cùng domain tranh nhau ghi
    /// counter; đồng thời vẫn tách hẳn khỏi luồng đọc của `readPackets`.
    private let workQueue = DispatchQueue(label: "com.domainblocker.tunnel.work", qos: .userInitiated)

    /// Hàng đợi cho hoạt động mạng thượng nguồn. Tách khỏi `workQueue` để một truy vấn
    /// đang chờ timeout không chặn việc xử lý các gói khác.
    private let upstreamQueue = DispatchQueue(
        label: "com.domainblocker.tunnel.upstream",
        qos: .userInitiated,
        attributes: .concurrent
    )

    /// Hàng đợi cho timer làm mới danh sách chặn.
    private let refreshQueue = DispatchQueue(label: "com.domainblocker.tunnel.refresh", qos: .utility)

    // ───────────────────────────────────────────────────────────── trạng thái

    private var running = false
    private var refreshTimer: DispatchSourceTimer?

    /// Khoá bảo vệ `matcher`/`settings`.
    ///
    /// Vì sao dùng khoá mà không phải `@Volatile` như Android: Swift không có từ khoá
    /// tương đương. Đoạn gãy ở đây chỉ là ĐỌC MỘT THAM CHIẾU (không copy `Set`), nên
    /// chi phí ở mức vài chục nano giây — không đáng kể so với một truy vấn mạng.
    /// Điều quan trọng là `DomainMatcher` sau khi công bố KHÔNG BAO GIỜ bị sửa nữa.
    private let stateLock = NSLock()
    private var matcher: DomainMatcher?
    private var settings: CachedSettings = .defaults

    /// Danh sách rule thô lần đọc gần nhất, dùng để phát hiện thay đổi.
    private var cachedRules: [String]?

    /// Số lần chặn trong phiên chạy này.
    private var blockedCount = 0
    /// Số lần chặn đã ghi xuống App Group — để biết khi nào cần ghi thêm.
    private var flushedBlockedCount = 0

    /// Số lần chặn theo từng domain. Giới hạn số khoá để không phình vô hạn.
    private var blockedStats: [String: Int] = [:]

    /// Các lần chặn gần đây, MỚI NHẤT TRƯỚC. Dùng cho luồng sự kiện trên UI.
    private var recentBlocked: [[String: Any]] = []

    private let startedAt = Date()

    /// Cấu hình đã giải mã sẵn, tránh đọc UserDefaults trên mỗi truy vấn.
    private struct CachedSettings {
        let upstreamDns: [String]
        let blockResponseMode: BlockResponseMode
        let logBlockedEvents: Bool
        let maxLogEntries: Int

        static let defaults = CachedSettings(
            upstreamDns: ["1.1.1.1", "8.8.8.8"],
            blockResponseMode: .sinkhole,
            logBlockedEvents: true,
            maxLogEntries: 500
        )
    }

    // ───────────────────────────────────────────────────────── hằng số nội bộ

    /// Chu kỳ đọc lại App Group. 2 giây là điểm cân bằng: đủ nhanh để người dùng không
    /// nhận ra độ trễ khi vừa thêm rule, đủ thưa để không đọc UserDefaults liên tục.
    ///
    /// Chu kỳ này cũng là nhịp ghi số liệu chặn xuống App Group — nhờ vậy số liệu trên
    /// màn Chẩn đoán có độ trễ tối đa 2 giây, thay vì ghi mỗi truy vấn (tốn I/O vô ích).
    private static let refreshInterval: TimeInterval = 2

    /// Trần số domain được theo dõi trong bảng đếm.
    ///
    /// Vì sao cần trần: một ứng dụng hỏi hàng nghìn hostname ngẫu nhiên (tracker, quảng cáo)
    /// sẽ làm từ điển phình vô hạn trong một tiến trình chạy nền lâu ngày — mà extension
    /// bị giới hạn bộ nhớ rất chặt (thường ~15-50 MB), vượt ngưỡng là bị hệ thống kill.
    private static let maxTrackedDomains = 200

    // ─────────────────────────────────────────────────────────── vòng đời

    init(packetFlow: NEPacketTunnelFlow, appGroupId: String) {
        self.packetFlow = packetFlow
        self.appGroupId = appGroupId
    }

    /// Trạng thái hiện tại để app chính đọc (qua provider message).
    func statusSnapshot() -> [String: Any] {
        stateLock.lock()
        let ruleCount = matcher?.count ?? 0
        let blocked = blockedCount
        stateLock.unlock()

        return [
            "state": running ? "running" : "stopped",
            "startedAt": Int(startedAt.timeIntervalSince1970 * 1000),
            "uptimeMs": Int(Date().timeIntervalSince(startedAt) * 1000),
            "ruleCount": ruleCount,
            "blockedCount": blocked,
            "appGroupId": appGroupId,
        ]
    }

    func blockedCountSnapshot() -> Int {
        stateLock.lock()
        defer { stateLock.unlock() }
        return blockedCount
    }

    /// Bảng đếm theo domain (đã sắp xếp giảm dần để UI hiển thị thẳng).
    func blockedStatsSnapshot() -> [String: Int] {
        stateLock.lock()
        defer { stateLock.unlock() }
        return blockedStats
    }

    /// Các lần chặn gần đây, mới nhất trước.
    func recentBlockedSnapshot() -> [[String: Any]] {
        stateLock.lock()
        defer { stateLock.unlock() }
        return recentBlocked
    }

    func start() {
        guard !running else { return }
        running = true

        // Nạp lần đầu TRƯỚC khi bắt đầu đọc gói: nếu App Group hỏng, ta muốn biết ngay
        // và ghi trạng thái đó ra, chứ không phải chạy im lặng với danh sách rỗng.
        let loaded = refreshBlocklist(force: true)
        refreshSettings()

        extLog.notice("Bắt đầu DNS proxy. App Group=\(self.appGroupId, privacy: .public) đọc được=\(loaded, privacy: .public)")

        writeStatusToAppGroup(extra: ["appGroupReachable": loaded])

        startRefreshTimer()
        readNextBatch()
    }

    func stop() {
        guard running else { return }
        running = false

        refreshTimer?.cancel()
        refreshTimer = nil

        // Ghi nốt số lần chặn còn đang giữ trong bộ nhớ. Nếu bỏ bước này, người dùng
        // tắt VPN sẽ thấy số liệu bị "lùi" so với lúc đang chạy.
        flushBlockedCount(force: true)

        var snapshot = statusSnapshot()
        snapshot["state"] = "stopped"
        snapshot["stoppedAt"] = Int(Date().timeIntervalSince1970 * 1000)
        SharedBlocklist.writeExtensionStatus(snapshot, appGroupId: appGroupId)

        extLog.notice("Dừng DNS proxy. Đã chặn \(self.blockedCountSnapshot(), privacy: .public) truy vấn.")
    }

    // ───────────────────────────────────────────────────────── đọc gói

    /// Đọc một lô gói rồi tự gọi lại chính mình.
    ///
    /// Đây KHÔNG phải đệ quy trên stack: `readPackets` là API callback, mỗi lần gọi
    /// trả về ngay và lời gọi kế tiếp nằm trong completion handler. Mẫu này là cách
    /// chuẩn để dùng `NEPacketTunnelFlow`.
    private func readNextBatch() {
        guard running else { return }

        packetFlow.readPackets { [weak self] packets, protocols in
            guard let self, self.running else { return }

            for (index, packet) in packets.enumerated() {
                // Chỉ xử lý IPv4. Gói IPv6 sẽ tới đây với AF_INET6 và bị bỏ qua —
                // đúng như thiết kế (xem giới hạn đã biết trong IpUdpPacket.swift).
                guard index < protocols.count, protocols[index].int32Value == AF_INET else { continue }
                let bytes = [UInt8](packet)
                self.workQueue.async { self.handlePacket(bytes) }
            }

            self.readNextBatch()
        }
    }

    /// Xử lý một gói: đọc, so khớp, trả lời hoặc chuyển tiếp.
    private func handlePacket(_ bytes: [UInt8]) {
        guard let view = IpUdpPacket.parse(bytes, bytes.count) else { return }
        guard view.dstPort == VpnConstants.dnsPort else { return }
        guard view.payloadLength >= DnsMessage.headerSize else { return }

        let payload = Array(bytes[view.payloadOffset..<(view.payloadOffset + view.payloadLength)])
        guard let query = DnsMessage.parseQuery(payload, payload.count) else { return }

        let host = DomainNormalizer.normalizeHostname(query.questionName)
        guard !host.isEmpty else { return }

        // Đọc matcher/settings trong một lát cắt nhất quán.
        stateLock.lock()
        let currentMatcher = matcher
        let currentSettings = settings
        stateLock.unlock()

        let match = currentMatcher?.match(host) ?? .notBlocked

        if match.blocked {
            let matchedRule = match.matchedRule ?? host
            let kind = match.kind == .wildcard ? "wildcard" : "exact"

            if currentSettings.logBlockedEvents {
                extLog.debug("CHẶN \(host, privacy: .public) bởi \(matchedRule, privacy: .public) (\(kind, privacy: .public))")
            }

            recordBlocked(host: host, matchedRule: matchedRule, kind: kind)

            guard let response = DnsMessage.buildBlockedResponse(
                query: payload,
                queryLength: payload.count,
                parsed: query,
                mode: currentSettings.blockResponseMode
            ) else { return }

            writeBack(view, response)
            return
        }

        // Không bị chặn -> chuyển tiếp. Chạy bất đồng bộ nên `handlePacket` trả về ngay,
        // worker rảnh để xử lý gói kế tiếp.
        forwardUpstream(payload, currentSettings) { [weak self] response in
            guard let self, let response else { return }
            self.writeBack(view, response)
        }
    }

    /// Dựng gói trả lời và ghi lại vào flow.
    private func writeBack(_ request: IpUdpPacket.View, _ responsePayload: [UInt8]) {
        var out = IpUdpPacket.zeroBuffer(
            IpUdpPacket.ipv4MinHeader + IpUdpPacket.udpHeaderSize + responsePayload.count
        )
        let totalLength = IpUdpPacket.buildResponse(
            original: request,
            payload: responsePayload,
            payloadLength: responsePayload.count,
            out: &out
        )

        // `writePackets` an toàn khi gọi từ nhiều hàng đợi — hệ thống tự nối gói vào flow.
        // Khác với Android, nơi ta phải tự khoá `FileOutputStream` vì fd của `tun`
        // không bảo đảm tính nguyên tử cho gói lớn.
        packetFlow.writePackets([Data(out[0..<totalLength])], withProtocols: [NSNumber(value: AF_INET)])
    }

    // ─────────────────────────────────────────────────── chuyển tiếp thượng nguồn

    /// Chuyển tiếp truy vấn tới DNS thượng nguồn, thử lần lượt từng DNS cho tới khi có
    /// câu trả lời. Gọi `completion(nil)` nếu tất cả đều thất bại.
    private func forwardUpstream(
        _ payload: [UInt8],
        _ settings: CachedSettings,
        completion: @escaping ([UInt8]?) -> Void
    ) {
        tryUpstream(settings.upstreamDns, index: 0, payload: payload, completion: completion)
    }

    private func tryUpstream(
        _ servers: [String],
        index: Int,
        payload: [UInt8],
        completion: @escaping ([UInt8]?) -> Void
    ) {
        guard index < servers.count else {
            completion(nil)
            return
        }
        let server = servers[index]

        guard let port = NWEndpoint.Port(rawValue: VpnConstants.dnsPort) else {
            completion(nil)
            return
        }

        let connection = NWConnection(
            host: NWEndpoint.Host(server),
            port: port,
            using: makeUpstreamParameters()
        )

        // Chốt chống gọi `completion` nhiều lần — xem ghi chú ở lớp `RunOnce`.
        let once = RunOnce()
        let timeout = DispatchWorkItem {
            once.run {
                extLog.debug("Timeout \(VpnConstants.upstreamTimeoutSeconds, privacy: .public)s khi hỏi \(server, privacy: .public)")
                connection.cancel()
                self.tryUpstream(servers, index: index + 1, payload: payload, completion: completion)
            }
        }
        upstreamQueue.asyncAfter(
            deadline: .now() + VpnConstants.upstreamTimeoutSeconds,
            execute: timeout
        )

        connection.stateUpdateHandler = { state in
            switch state {
            case .ready:
                connection.send(content: Data(payload), completion: .contentProcessed { error in
                    if error != nil {
                        timeout.cancel()
                        once.run {
                            connection.cancel()
                            self.tryUpstream(servers, index: index + 1, payload: payload, completion: completion)
                        }
                        return
                    }

                    connection.receiveMessage { data, _, _, _ in
                        timeout.cancel()
                        once.run {
                            connection.cancel()
                            if let data, !data.isEmpty {
                                completion([UInt8](data))
                            } else {
                                // DNS thượng nguồn trả rỗng -> coi như thất bại, thử cái kế.
                                self.tryUpstream(servers, index: index + 1, payload: payload, completion: completion)
                            }
                        }
                    }
                })

            case .failed, .cancelled:
                timeout.cancel()
                once.run {
                    connection.cancel()
                    self.tryUpstream(servers, index: index + 1, payload: payload, completion: completion)
                }

            default:
                break
            }
        }

        connection.start(queue: upstreamQueue)
    }

    /// Tham số cho kết nối UDP tới DNS thượng nguồn.
    ///
    /// KHÔNG ghim `requiredInterface` — và đây là quyết định có chủ ý, không phải thiếu sót.
    /// Lý do: `NEIPv4Settings.includedRoutes` chỉ chứa route /32 tới DNS proxy, nên gói
    /// từ extension tới 1.1.1.1/8.8.8.8 không khớp route đó và đi thẳng ra interface vật lý.
    /// Ghim interface sẽ thêm một điểm hỏng mới (nếu `NWPathMonitor` chưa kịp báo interface
    /// nào, kết nối sẽ không bao giờ `.ready` và DNS chết) mà không giải quyết vấn đề nào
    /// đang tồn tại.
    ///
    /// Xem CẢNH BÁO ở đầu file cho trường hợp full tunnel.
    private func makeUpstreamParameters() -> NWParameters {
        let parameters = NWParameters.udp
        // Cho phép gói đi trên interface vật lý dù tunnel đang bật.
        parameters.allowLocalEndpointReuse = true
        return parameters
    }

    // ─────────────────────────────────────────── nạp lại danh sách chặn

    /// Khởi động timer đọc lại App Group theo chu kỳ.
    private func startRefreshTimer() {
        let timer = DispatchSource.makeTimerSource(queue: refreshQueue)
        timer.schedule(
            deadline: .now() + Self.refreshInterval,
            repeating: Self.refreshInterval,
            leeway: .milliseconds(200)
        )
        timer.setEventHandler { [weak self] in
            guard let self, self.running else { return }
            _ = self.refreshBlocklist(force: false)
            self.refreshSettings()
            self.flushBlockedCount(force: false)
        }
        timer.resume()
        refreshTimer = timer
    }

    /// Đọc lại danh sách chặn từ App Group. Chỉ xây `DomainMatcher` mới khi dữ liệu
    /// THỰC SỰ đổi — so sánh mảng trước, vì dựng lại matcher với vài nghìn rule là
    /// công việc thật, còn so sánh mảng thì thoát ngay ở phần tử đầu khác nhau.
    ///
    /// - Parameter force: bỏ qua so sánh (dùng cho lần nạp đầu tiên).
    /// - Returns: `true` nếu App Group đọc được (kể cả khi danh sách rỗng).
    @discardableResult
    func refreshBlocklist(force: Bool) -> Bool {
        guard let rules = SharedBlocklist.loadRules(appGroupId: appGroupId) else {
            // App Group KHÔNG đọc được — đây là lỗi cấu hình, không phải "chưa có rule".
            // Ghi lại trạng thái để app chính hiện cảnh báo, vì triệu chứng bên ngoài
            // (VPN bật mà không chặn gì) hoàn toàn giống "danh sách rỗng".
            extLog.error("KHÔNG đọc được App Group \(self.appGroupId, privacy: .public) — kiểm tra entitlement ở CẢ HAI target.")
            stateLock.lock()
            matcher = DomainMatcher(rules: [])
            stateLock.unlock()
            return false
        }

        if !force, let cached = cachedRules, cached == rules {
            return true
        }

        let rebuilt = DomainMatcher(rules: rules)

        stateLock.lock()
        cachedRules = rules
        matcher = rebuilt
        stateLock.unlock()

        extLog.notice("Nạp lại danh sách chặn: \(rebuilt.count, privacy: .public) rule.")
        return true
    }

    /// Đọc lại cấu hình từ App Group.
    private func refreshSettings() {
        let raw = SharedBlocklist.loadSettings(appGroupId: appGroupId)
        let parsed = CachedSettings(
            upstreamDns: SharedBlocklist.upstreamDns(from: raw),
            blockResponseMode: BlockResponseMode.from(raw["blockResponseMode"]),
            logBlockedEvents: (raw["logBlockedEvents"] as? Bool) ?? true,
            maxLogEntries: (raw["maxLogEntries"] as? Int) ?? 500
        )

        stateLock.lock()
        settings = parsed
        stateLock.unlock()
    }

    /// Nạp lại CẢ danh sách chặn LẪN cấu hình, ngay lập tức.
    ///
    /// Dùng khi app chính vừa đổi cài đặt và muốn hiệu lực tức thì thay vì chờ timer 2 giây.
    /// Tách thành một hàm riêng để không ai vô tình chỉ nạp một nửa (chỉ rule, quên settings —
    /// dẫn tới trạng thái nửa cũ nửa mới rất khó chẩn đoán).
    ///
    /// - Returns: `true` nếu App Group đọc được.
    @discardableResult
    func reloadFromAppGroup() -> Bool {
        let reachable = refreshBlocklist(force: true)
        refreshSettings()
        return reachable
    }

    // ───────────────────────────────────────────────────── đếm & báo cáo

    /// Ghi nhận một lần chặn vào bộ đếm trong bộ nhớ.
    ///
    /// KHÔNG ghi xuống App Group ở đây: `UserDefaults` là nơi lưu trữ, ghi mỗi truy vấn
    /// sẽ tạo I/O liên tục và làm chậm chính đường nóng DNS. Việc ghi được dồn lại trong
    /// `flushBlockedCount` (tối đa 1 lần/giây).
    private func recordBlocked(host: String, matchedRule: String, kind: String) {
        stateLock.lock()

        blockedCount += 1

        blockedStats[host, default: 0] += 1

        // Chèn lên đầu để UI đọc được ngay mà không phải sắp xếp lại.
        recentBlocked.insert(
            [
                "domain": host,
                "matchedRule": matchedRule,
                "kind": kind,
                "layer": "dns",
                "at": Int(Date().timeIntervalSince1970 * 1000),
            ],
            at: 0
        )

        // Cắt bớt theo cấu hình người dùng. `maxLogEntries = 0` nghĩa là không lưu lịch sử
        // (tăng riêng tư) — khi đó chỉ giữ bộ đếm tổng, không giữ danh sách.
        let limit = settings.maxLogEntries
        if recentBlocked.count > max(limit, 0) {
            recentBlocked.removeSubrange(max(limit, 0)..<recentBlocked.count)
        }

        // Bảng đếm theo domain cũng phải có trần: một ứng dụng hỏi hàng nghìn hostname
        // ngẫu nhiên (ví dụ tracker) sẽ làm từ điển phình vô hạn.
        // Giữ lại các domain chặn nhiều nhất — đó là phần thông tin có giá trị.
        if blockedStats.count > Self.maxTrackedDomains {
            let trimmed = blockedStats.sorted { $0.value > $1.value }.prefix(Self.maxTrackedDomains)
            blockedStats = Dictionary(uniqueKeysWithValues: trimmed)
        }

        stateLock.unlock()
    }

    /// Ghi số lần chặn xuống App Group nếu có thay đổi chưa được ghi.
    private func flushBlockedCount(force: Bool) {
        stateLock.lock()
        let snapshot = blockedCount
        let alreadyFlushed = flushedBlockedCount
        let stats = blockedStats
        let recent = recentBlocked
        stateLock.unlock()

        guard force || snapshot != alreadyFlushed else { return }

        SharedBlocklist.writeBlockedCount(snapshot, appGroupId: appGroupId)
        SharedBlocklist.writeBlockedStats(stats, appGroupId: appGroupId)
        SharedBlocklist.writeRecentBlocked(recent, appGroupId: appGroupId)

        stateLock.lock()
        flushedBlockedCount = snapshot
        stateLock.unlock()
    }

    /// Đặt lại bộ đếm (app chính gọi qua provider message `resetBlockedCount`).
    func resetBlockedCount() {
        stateLock.lock()
        blockedCount = 0
        flushedBlockedCount = 0
        blockedStats = [:]
        recentBlocked = []
        stateLock.unlock()

        SharedBlocklist.writeBlockedCount(0, appGroupId: appGroupId)
        SharedBlocklist.writeBlockedStats([:], appGroupId: appGroupId)
        SharedBlocklist.writeRecentBlocked([], appGroupId: appGroupId)
    }

    /// Ghi trạng thái đầy đủ xuống App Group để app chính đọc khi không gửi được message.
    private func writeStatusToAppGroup(extra: [String: Any] = [:]) {
        var snapshot = statusSnapshot()
        for (key, value) in extra { snapshot[key] = value }
        SharedBlocklist.writeExtensionStatus(snapshot, appGroupId: appGroupId)
    }

    /// Ghi lại toàn bộ trạng thái + số liệu chặn xuống App Group ngay lập tức.
    ///
    /// Dùng khi app chính yêu cầu qua provider message: lúc đó người dùng đang NHÌN màn
    /// hình Chẩn đoán, nên số liệu trễ 2 giây theo timer là cảm giác "app bị đơ".
    /// Ghi ngay đổi lấy một lần I/O — hoàn toàn xứng đáng cho một thao tác do người dùng chủ động.
    func publishStatus() {
        flushBlockedCount(force: true)
        writeStatusToAppGroup()
    }
}
