package expo.modules.domainblocker

import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.VpnService
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Log
import java.io.IOException

/**
 * BlockerVpnService — service thực thi việc chặn.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO LÀ FOREGROUND SERVICE
 * ═══════════════════════════════════════════════════════════════════════════
 * Từ Android 8 (API 26), service chạy nền lâu dài phải là foreground service.
 * Nếu không, hệ thống sẽ kill nó sau vài phút ở chế độ Doze — VPN "tự tắt" mà
 * người dùng không hiểu vì sao. Đây là lý do notification là bắt buộc, không
 * phải để trang trí.
 *
 * Từ Android 14 (API 34), còn phải khai báo LOẠI foreground service. App dùng
 * `specialUse` kèm phần giải trình trong manifest.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÒNG ĐỜI
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *   startVpn()                          stopVpn()
 *      │                                   │
 *      ├─ startForeground(notification)    ├─ updateStatus(STOPPING)
 *      ├─ establish() -> fd của tun        ├─ teardown()
 *      ├─ DnsProxy.start()                 └─ stopSelf()
 *      └─ updateStatus(RUNNING)
 *
 *   onRevoke()  <- hệ thống gọi khi quyền VPN bị thu hồi
 *      └─ updateStatus(ERROR, PERMISSION_REVOKED) + teardown()
 *
 *   onDestroy()
 *      └─ teardown()  (dọn sạch, không phụ thuộc việc ai gọi trước)
 */
class BlockerVpnService : VpnService() {

    companion object {
        private const val TAG = "BlockerVpnService"
        private const val NOTIFICATION_REFRESH_MS = 15_000L

        /**
         * Instance đang sống, dùng cho `isRunning()`.
         *
         * Lưu ý: đây KHÔNG phải nguồn sự thật về trạng thái — trạng thái thật nằm ở
         * `VpnStateRepository` (được cập nhật có kèm phát sự kiện cho JS).
         */
        @Volatile
        private var instance: BlockerVpnService? = null

        fun isAlive(): Boolean = instance != null
    }

    private var tun: ParcelFileDescriptor? = null
    private var proxy: DnsProxy? = null
    private var notificationHandler: Handler? = null
    private var notificationTask: Runnable? = null

    override fun onCreate() {
        super.onCreate()
        instance = this

        // Khởi tạo store ở đây (không chỉ ở Module) vì service có thể được hệ thống
        // khởi động lại sau khi app bị kill — lúc đó Module chưa tồn tại.
        BlocklistStore.init(this)
        SettingsStore.init(this)
        NotificationHelper.ensureChannel(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            VpnConstants.ACTION_STOP -> {
                stopVpn()
                return START_NOT_STICKY
            }

            VpnConstants.ACTION_START -> {
                startVpn()
                return START_STICKY
            }

            else -> {
                // intent == null: hệ thống khởi động lại service sau khi tiến trình bị kill.
                // Ta phải TỰ PHỤC HỒI, vì trạng thái trong RAM đã mất sạch.
                // Điều kiện: còn rule để chặn. Nếu không còn gì thì dừng hẳn, tránh
                // để lại một service nền vô nghĩa.
                if (BlocklistStore.currentRules().isNotEmpty()) {
                    Log.i(TAG, "Service được khởi động lại bởi hệ thống — phục hồi tunnel.")
                    startVpn()
                    return START_STICKY
                }
                stopSelf()
                return START_NOT_STICKY
            }
        }
    }

    /**
     * Hệ thống gọi khi quyền VPN bị thu hồi: người dùng tắt trong Cài đặt,
     * hoặc một app VPN khác chiếm quyền.
     *
     * Đây là ĐIỂM DUY NHẤT hệ thống thông báo cho ta. Không bắt sự kiện này thì
     * app sẽ hiển thị "đang chặn" trong khi thực tế không chặn gì — sai lệch
     * nghiêm trọng về niềm tin.
     */
    override fun onRevoke() {
        Log.i(TAG, "onRevoke(): quyền VPN bị thu hồi.")
        VpnStateRepository.updateStatus(
            VpnStatus.ERROR,
            VpnErrorCode.PERMISSION_REVOKED,
            "Quyền VPN đã bị thu hồi. Hãy bật lại để tiếp tục chặn.",
        )
        teardown()
        stopSelf()
        super.onRevoke()
    }

    override fun onDestroy() {
        teardown()
        instance = null
        super.onDestroy()
    }

    // ═══════════════════════════════════════════════════════════════════ bật

    private fun startVpn() {
        // Idempotent: đã chạy rồi thì chỉ cập nhật trạng thái.
        if (proxy != null) {
            VpnStateRepository.updateStatus(VpnStatus.RUNNING)
            return
        }

        VpnStateRepository.updateStatus(VpnStatus.STARTING)

        val rules = BlocklistStore.currentRules()
        if (rules.isEmpty()) {
            // Bật VPN mà không có rule nào là vô nghĩa: tunnel sẽ chặn DNS nhưng
            // không lọc gì, khiến mạng chậm mà người dùng không hiểu vì sao.
            VpnStateRepository.updateStatus(
                VpnStatus.ERROR,
                VpnErrorCode.TUNNEL_CONFIG_MISSING,
                "Chưa có domain nào trong danh sách chặn.",
            )
            stopSelf()
            return
        }

        // PHẢI gọi startForeground trước khi establish(): nếu không, hệ thống có thể
        // kill service ngay trong lúc đang dựng tunnel.
        if (!startForegroundCompat(rules.size)) {
            VpnStateRepository.updateStatus(
                VpnStatus.ERROR,
                VpnErrorCode.TUNNEL_START_FAILED,
                "Không khởi động được dịch vụ nền.",
            )
            stopSelf()
            return
        }

        val descriptor = establishTunnel()
        if (descriptor == null) {
            VpnStateRepository.updateStatus(
                VpnStatus.ERROR,
                VpnErrorCode.TUNNEL_START_FAILED,
                "Không dựng được tunnel. Kiểm tra lại quyền VPN.",
            )
            teardown()
            stopSelf()
            return
        }
        tun = descriptor

        val dnsProxy = DnsProxy(
            tun = descriptor,
            // Truyền lambda thay vì object: matcher/settings có thể được thay mới
            // bất cứ lúc nào, proxy luôn đọc bản mới nhất.
            matcherProvider = { BlocklistStore.matcher },
            settingsProvider = { SettingsStore.current },
            protectSocket = { socket -> protect(socket) },
            onBlocked = { domain, matchedRule, kind ->
                // Tôn trọng lựa chọn riêng tư: nếu người dùng tắt log thì không lưu
                // lịch sử domain nào cả (chỉ đếm tổng).
                if (SettingsStore.current.logBlockedEvents) {
                    VpnStateRepository.recordBlocked(domain, matchedRule, kind)
                }
            },
            onUnexpectedStop = { reason ->
                Log.w(TAG, "DNS proxy dừng ngoài ý muốn: $reason")
                VpnStateRepository.updateStatus(VpnStatus.ERROR, VpnErrorCode.SERVICE_KILLED, reason)
                // Không gọi teardown() ở đây: ta đang chạy TRÊN luồng đọc của proxy,
                // đóng fd ngay sẽ gây trạng thái khó đoán. Để onDestroy lo.
                stopSelf()
            },
        )
        proxy = dnsProxy
        dnsProxy.start()

        VpnStateRepository.updateStatus(VpnStatus.RUNNING)
        startNotificationRefresh()
    }

    /**
     * Dựng interface `tun` với cấu hình SPLIT TUNNEL.
     *
     * ĐÂY LÀ QUYẾT ĐỊNH THIẾT KẾ TRUNG TÂM (xem giải thích đầy đủ ở VpnConstants.MTU):
     * chỉ định tuyến /32 tới DNS proxy. Mọi traffic khác đi thẳng, không qua app.
     */
    private fun establishTunnel(): ParcelFileDescriptor? {
        val builder = Builder()
            .setSession(VpnConstants.SESSION_NAME)
            .setMtu(VpnConstants.MTU)
            .addAddress(VpnConstants.TUNNEL_IPV4_ADDRESS, VpnConstants.TUNNEL_PREFIX_LENGTH)
            .addDnsServer(VpnConstants.TUNNEL_DNS_ADDRESS)
            .addRoute(VpnConstants.TUNNEL_DNS_ADDRESS, VpnConstants.TUNNEL_PREFIX_LENGTH)
            // Chặn ở chế độ blocking: `read()` sẽ chờ thay vì trả 0 liên tục,
            // tránh vòng lặp quay nóng CPU.
            .setBlocking(true)

        // Loại chính app ra khỏi tunnel: các truy vấn DNS của app (ví dụ khi tải ảnh
        // từ xa trong tương lai) không đi qua bộ lọc của chính mình.
        try {
            builder.addDisallowedApplication(packageName)
        } catch (e: Exception) {
            // Không nghiêm trọng: chỉ là tối ưu.
            Log.w(TAG, "Không loại được app khỏi tunnel: ${e.message}")
        }

        return try {
            builder.establish()
        } catch (e: Exception) {
            Log.e(TAG, "establish() thất bại", e)
            null
        }
    }

    /**
     * Gọi `startForeground` với đúng loại service theo phiên bản Android.
     *
     * Android 14 (API 34) bắt buộc truyền type. App dùng `specialUse` — cần quyền
     * `FOREGROUND_SERVICE_SPECIAL_USE` và phần giải trình trong manifest
     * (xem plugins/withVpnConfig.ts).
     *
     * GHI CHÚ CHO NGƯỜI BẢO TRÌ: nếu Google Play từ chối `specialUse`, lựa chọn thay thế
     * là `FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED` — tài liệu Android nêu rõ VPN đang
     * hoạt động nằm trong nhóm được phép dùng type này. Đổi ở đây và trong manifest.
     */
    private fun startForegroundCompat(ruleCount: Int): Boolean {
        val notification = NotificationHelper.build(this, ruleCount, VpnStateRepository.blockedCount())
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    VpnConstants.NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
                )
            } else {
                startForeground(VpnConstants.NOTIFICATION_ID, notification)
            }
            true
        } catch (e: Exception) {
            Log.e(TAG, "startForeground thất bại", e)
            false
        }
    }

    // ═══════════════════════════════════════════════════════════════════ tắt

    private fun stopVpn() {
        VpnStateRepository.updateStatus(VpnStatus.STOPPING)
        teardown()
        stopSelf()
    }

    /**
     * Dọn sạch tài nguyên. Idempotent — an toàn khi gọi từ bất kỳ đường nào
     * (stopVpn, onRevoke, onDestroy).
     */
    private fun teardown() {
        stopNotificationRefresh()

        proxy?.stop()
        proxy = null

        try {
            tun?.close()
        } catch (e: IOException) {
            Log.w(TAG, "Đóng tun thất bại: ${e.message}")
        }
        tun = null

        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } catch (e: Exception) {
            // Có thể ném nếu service chưa từng vào foreground.
        }
        NotificationHelper.cancel(this)

        // Chỉ đặt STOPPED nếu không đang ở trạng thái lỗi — không được ghi đè
        // thông tin lỗi mà JS cần để hiển thị hướng dẫn.
        if (VpnStateRepository.status != VpnStatus.ERROR) {
            VpnStateRepository.updateStatus(VpnStatus.STOPPED)
        }
    }

    // ═════════════════════════════════════════════════════════ notification

    /**
     * Cập nhật notification định kỳ để hiển thị số lần đã chặn.
     *
     * VÌ SAO KHÔNG CẬP NHẬT MỖI KHI CHẶN:
     *   Một trang web có thể tạo hàng chục truy vấn DNS trong một giây. Gọi
     *   `NotificationManager.notify` cho mỗi truy vấn sẽ tạo ra hàng trăm lệnh IPC
     *   mỗi giây — tốn pin và có thể làm nghẽn hệ thống thông báo.
     *   Cập nhật mỗi 15 giây là đủ để người dùng thấy app đang làm việc.
     */
    private fun startNotificationRefresh() {
        val handler = Handler(Looper.getMainLooper())
        notificationHandler = handler

        val task = object : Runnable {
            override fun run() {
                if (proxy == null) return
                NotificationHelper.update(
                    this@BlockerVpnService,
                    BlocklistStore.currentRules().size,
                    VpnStateRepository.blockedCount(),
                )
                handler.postDelayed(this, NOTIFICATION_REFRESH_MS)
            }
        }
        notificationTask = task
        handler.postDelayed(task, NOTIFICATION_REFRESH_MS)
    }

    private fun stopNotificationRefresh() {
        val task = notificationTask
        if (task != null) {
            notificationHandler?.removeCallbacks(task)
        }
        notificationTask = null
        notificationHandler = null
    }
}