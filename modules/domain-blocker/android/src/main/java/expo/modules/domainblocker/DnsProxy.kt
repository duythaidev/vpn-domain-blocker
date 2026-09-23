package expo.modules.domainblocker

import android.os.ParcelFileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * DnsProxy — trái tim của việc chặn: một DNS resolver cục bộ chạy trong tunnel.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * LUỒNG DỮ LIỆU
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *   Trình duyệt hỏi "www.facebook.com là gì?"
 *            │
 *            ▼  (hệ điều hành gửi tới DNS server của tunnel: 10.111.222.2)
 *   ┌──────────────────────────────────────────┐
 *   │  interface tun (chỉ định tuyến /32 DNS)  │
 *   └──────────────────────────────────────────┘
 *            │  gói IPv4/UDP thô
 *            ▼
 *   ┌──────────────────────────────────────────┐
 *   │  readLoop()  — đọc gói, đẩy vào worker   │
 *   └──────────────────────────────────────────┘
 *            │
 *            ▼
 *   ┌──────────────────────────────────────────┐
 *   │  handleQuery()                           │
 *   │   1. IpUdpPacket.parse   -> src/dst/port │
 *   │   2. DnsMessage.parseQuery -> tên miền   │
 *   │   3. DomainMatcher.match -> chặn?        │
 *   └──────────────────────────────────────────┘
 *            │                        │
 *      bị chặn │                        │ không bị chặn
 *            ▼                        ▼
 *   ┌──────────────────┐   ┌──────────────────────────────┐
 *   │ Dựng câu trả lời │   │ Forward lên DNS thượng nguồn │
 *   │ sinkhole/NXDOMAIN│   │ (socket đã được protect())   │
 *   └──────────────────┘   └──────────────────────────────┘
 *            │                        │
 *            └───────────┬────────────┘
 *                        ▼
 *            ghi lại gói vào tun (đã đảo chiều nguồn/đích)
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * BA QUYẾT ĐỊNH THIẾT KẾ QUAN TRỌNG
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * 1. PROTECT SOCKET LÀ BẮT BUỘC.
 *    Socket dùng để forward phải được gọi `VpnService.protect()` TRƯỚC khi gửi.
 *    Nếu không, gói đi ra sẽ lại bị định tuyến vào chính tunnel của ta -> vòng lặp
 *    vô hạn, DNS treo hoàn toàn. Đây là lỗi phổ biến nhất khi viết VpnService.
 *
 * 2. MỘT SOCKET MỚI CHO MỖI TRUY VẤN (có đánh đổi).
 *    Cách khác là dùng 1 socket và ghép cặp hỏi/đáp theo DNS transaction ID.
 *    Cách đó tiết kiệm socket hơn nhưng phải tự quản lý bảng chờ, timeout, ID trùng —
 *    phức tạp và dễ sai. Với tần suất DNS thực tế (vài chục truy vấn/giây khi tải nặng),
 *    socket theo từng truy vấn nằm trong ngưỡng chấp nhận được, và đổi lại là code
 *    đúng đắn, dễ kiểm chứng. Nếu sau này đo thấy đây là điểm nóng, có thể chuyển sang
 *    socket pool — nhưng chỉ khi có số liệu.
 *
 * 3. ĐỌC VÀ XỬ LÝ TÁCH LUỒNG.
 *    `readLoop` chỉ đọc và chuyển gói cho worker pool. Nếu xử lý (gọi mạng ra ngoài,
 *    chờ tối đa 4 giây) ngay trong luồng đọc, một DNS thượng nguồn chậm sẽ làm nghẽn
 *    toàn bộ tunnel -> mọi trang web đứng. Đây là lỗi "chặn xong thì mạng chết".
 */
class DnsProxy(
    private val tun: ParcelFileDescriptor,
    /** Đọc matcher hiện hành. Trả về instance đã công bố, không bao giờ null. */
    private val matcherProvider: () -> DomainMatcher,
    /** Đọc cấu hình hiện hành. */
    private val settingsProvider: () -> VpnSettings,
    /**
     * Gọi `VpnService.protect(socket)`. Trả về false nếu bảo vệ thất bại —
     * khi đó PHẢI bỏ truy vấn, tuyệt đối không gửi (xem quyết định #1).
     */
    private val protectSocket: (DatagramSocket) -> Boolean,
    /** Callback khi một domain bị chặn. */
    private val onBlocked: (domain: String, matchedRule: String, kind: String) -> Unit,
    /** Callback khi proxy dừng ngoài ý muốn (lỗi I/O) — service dùng để cập nhật trạng thái. */
    private val onUnexpectedStop: (reason: String) -> Unit,
) {

    private val running = AtomicBoolean(false)
    private var readerThread: Thread? = null
    private var workers: ExecutorService? = null
    private var output: FileOutputStream? = null

    /**
     * Ghi vào `tun` từ nhiều worker thread -> phải khoá.
     * `FileOutputStream.write` trên fd của tun không đảm bảo tính nguyên tử cho
     * các gói lớn, nên hai gói ghi xen kẽ sẽ tạo ra rác và làm hỏng cả hai.
     */
    private val writeLock = Any()

    fun start() {
        if (!running.compareAndSet(false, true)) return

        workers = Executors.newFixedThreadPool(VpnConstants.WORKER_THREADS) { runnable ->
            Thread(runnable, "dns-worker").apply { isDaemon = true }
        }
        output = FileOutputStream(tun.fileDescriptor)

        readerThread = Thread({ readLoop() }, "dns-reader").apply {
            isDaemon = true
            start()
        }
    }

    fun stop() {
        if (!running.compareAndSet(true, false)) return
        // Không interrupt luồng đọc: `FileInputStream.read` trên fd của tun có thể
        // không thoát ra khi bị interrupt. Thay vào đó ta đóng fd từ bên ngoài
        // (service làm việc đó), khiến `read` ném IOException và vòng lặp kết thúc.
        workers?.shutdownNow()
        workers = null
        try {
            output?.close()
        } catch (_: IOException) {
            // Bỏ qua: đang tắt.
        }
        output = null
    }

    private fun readLoop() {
        val input = FileInputStream(tun.fileDescriptor)
        val buffer = ByteArray(VpnConstants.MAX_PACKET_SIZE)

        try {
            while (running.get()) {
                val length = try {
                    input.read(buffer)
                } catch (e: IOException) {
                    // fd bị đóng (service dừng) hoặc lỗi I/O -> thoát.
                    if (running.get()) {
                        running.set(false)
                        onUnexpectedStop(e.message ?: "read() thất bại")
                    }
                    break
                }

                if (length <= 0) continue

                // Sao chép ra mảng riêng: buffer sẽ bị ghi đè ở vòng lặp sau,
                // mà worker xử lý bất đồng bộ.
                val packet = buffer.copyOf(length)
                val pool = workers
                if (pool == null || pool.isShutdown) break

                try {
                    pool.execute { handleQuery(packet, length) }
                } catch (e: java.util.concurrent.RejectedExecutionException) {
                    // Đang tắt -> bỏ gói này là đúng.
                    break
                }
            }
        } finally {
            try {
                input.close()
            } catch (_: IOException) {
                // Bỏ qua.
            }
        }
    }

    /** Xử lý một gói: đọc, so khớp, trả lời hoặc chuyển tiếp. */
    private fun handleQuery(packet: ByteArray, length: Int) {
        val view = IpUdpPacket.parse(packet, length) ?: return
        if (view.dstPort != VpnConstants.DNS_PORT) return
        if (view.payloadLength < DnsMessage.HEADER_SIZE) return

        val payload = packet.copyOfRange(view.payloadOffset, view.payloadOffset + view.payloadLength)
        val query = DnsMessage.parseQuery(payload, payload.size) ?: return

        val host = DomainNormalizer.normalizeHostname(query.questionName)
        if (host.isEmpty()) return

        val settings = settingsProvider()
        val match = matcherProvider().match(host)

        val responsePayload: ByteArray = if (match.blocked) {
            val matchedRule = match.matchedRule ?: host
            val kind = if (match.kind == MatchKind.WILDCARD) "wildcard" else "exact"
            onBlocked(host, matchedRule, kind)
            DnsMessage.buildBlockedResponse(payload, payload.size, query, settings.blockResponseMode)
                ?: return
        } else {
            forwardUpstream(payload, payload.size, settings) ?: return
        }

        writeBack(view, responsePayload)
    }

    /** Dựng gói trả lời và ghi lại vào tun. */
    private fun writeBack(request: IpUdpPacket.View, responsePayload: ByteArray) {
        val out = ByteArray(
            IpUdpPacket.IPV4_MIN_HEADER + IpUdpPacket.UDP_HEADER_SIZE + responsePayload.size,
        )
        val totalLength = IpUdpPacket.buildResponse(request, responsePayload, responsePayload.size, out)

        val stream = output ?: return
        synchronized(writeLock) {
            try {
                stream.write(out, 0, totalLength)
                stream.flush()
            } catch (e: IOException) {
                // Không ném ra ngoài: một gói ghi lỗi không nên làm chết worker.
                if (running.get()) {
                    onUnexpectedStop(e.message ?: "write() thất bại")
                }
            }
        }
    }

    /**
     * Chuyển tiếp truy vấn tới DNS thượng nguồn, thử lần lượt từng DNS cho tới khi có
     * câu trả lời. Trả về null nếu tất cả đều thất bại.
     */
    private fun forwardUpstream(payload: ByteArray, length: Int, settings: VpnSettings): ByteArray? {
        for (upstream in settings.upstreamDns) {
            val response = tryUpstream(upstream, payload, length)
            if (response != null) return response
        }
        return null
    }

    private fun tryUpstream(upstream: String, payload: ByteArray, length: Int): ByteArray? {
        var socket: DatagramSocket? = null
        return try {
            socket = DatagramSocket()
            socket.soTimeout = VpnConstants.UPSTREAM_TIMEOUT_MS

            // BẮT BUỘC: nếu không protect, gói ra sẽ quay lại tunnel -> vòng lặp vô hạn.
            if (!protectSocket(socket)) {
                return null
            }

            val address = InetAddress.getByName(upstream)
            socket.send(DatagramPacket(payload, length, address, VpnConstants.DNS_PORT))

            val responseBuffer = ByteArray(VpnConstants.MAX_DNS_RESPONSE_SIZE)
            val responsePacket = DatagramPacket(responseBuffer, responseBuffer.size)
            socket.receive(responsePacket)

            responseBuffer.copyOf(responsePacket.length)
        } catch (e: IOException) {
            // Timeout, mạng lỗi, DNS không phân giải được -> thử DNS tiếp theo.
            null
        } catch (e: SecurityException) {
            null
        } finally {
            try {
                socket?.close()
            } catch (_: Exception) {
                // Bỏ qua.
            }
        }
    }
}
