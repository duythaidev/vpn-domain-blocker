package expo.modules.domainblocker

import android.content.Context
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * VpnStateRepository — trạng thái VPN dùng chung giữa Module (JS) và VpnService.
 *
 * VẤN ĐỀ CẦN GIẢI:
 *   Module và Service là hai đối tượng có vòng đời KHÁC NHAU:
 *     - Module được tạo/huỷ theo mỗi lần JS reload (Fast Refresh, dev menu).
 *     - Service sống lâu hơn, có thể tồn tại khi app đã bị đóng.
 *   Nếu Module tự giữ trạng thái, sau mỗi lần reload nó sẽ mất hết và hiển thị sai.
 *
 * GIẢI PHÁP:
 *   Một singleton ở tầng tiến trình. Service ghi vào đây; Module đọc và đăng ký listener.
 *   Vì `VpnService` chạy cùng tiến trình với app (không đặt `android:process`), singleton
 *   này được chia sẻ thật sự.
 *
 * ⚠️ NẾU TIẾN TRÌNH BỊ KILL:
 *   Singleton reset về STOPPED. Điều này ĐÚNG về mặt logic: khi tiến trình chết,
 *   tunnel cũng chết theo. Không có trạng thái "ma" nào bị giữ lại.
 */
object VpnStateRepository {

    /** Trạng thái hiện tại. `@Volatile` vì được đọc/ghi từ nhiều thread. */
    @Volatile
    var status: String = VpnStatus.STOPPED
        private set

    @Volatile
    var lastErrorCode: String? = null
        private set

    @Volatile
    var lastErrorMessage: String? = null
        private set

    /** epoch ms khi VPN bắt đầu chạy. 0 nếu chưa từng chạy. */
    @Volatile
    var startedAt: Long = 0L
        private set

    private val blockedCounter = AtomicInteger(0)
    private val blockedStats = ConcurrentHashMap<String, AtomicInteger>()

    /**
     * Listener do Module đăng ký để đẩy sự kiện lên JS.
     * Có thể null (khi app đã bị đóng nhưng service vẫn chạy) — luôn phải kiểm tra null.
     */
    @Volatile
    var statusListener: ((status: String, errorCode: String?, message: String?, at: Long) -> Unit)? = null

    @Volatile
    var blockedListener: ((domain: String, matchedRule: String, kind: String, at: Long) -> Unit)? = null

    val isRunning: Boolean get() = status == VpnStatus.RUNNING

    val uptimeMs: Long
        get() = if (startedAt == 0L || status != VpnStatus.RUNNING) 0L else System.currentTimeMillis() - startedAt

    /**
     * Cập nhật trạng thái và phát sự kiện.
     * Đây là hàm DUY NHẤT được phép đổi `status` — mọi nơi khác phải đi qua đây
     * để không bao giờ có chuyện đổi trạng thái mà JS không được thông báo.
     */
    fun updateStatus(status: String, errorCode: String? = null, message: String? = null) {
        this.status = status
        this.lastErrorCode = errorCode
        this.lastErrorMessage = message
        if (status == VpnStatus.RUNNING) {
            if (startedAt == 0L) startedAt = System.currentTimeMillis()
        } else if (status == VpnStatus.STOPPED || status == VpnStatus.ERROR) {
            startedAt = 0L
        }
        statusListener?.invoke(status, errorCode, message, System.currentTimeMillis())
    }

    fun recordBlocked(domain: String, matchedRule: String, kind: String) {
        blockedCounter.incrementAndGet()
        blockedStats.computeIfAbsent(domain) { AtomicInteger(0) }.incrementAndGet()
        blockedListener?.invoke(domain, matchedRule, kind, System.currentTimeMillis())
    }

    fun blockedCount(): Int = blockedCounter.get()

    fun blockedStatsSnapshot(): Map<String, Int> =
        blockedStats.entries.associate { it.key to it.value.get() }

    fun resetBlocked() {
        blockedCounter.set(0)
        blockedStats.clear()
    }

    /** Xoá listener khi Module bị huỷ — tránh rò rỉ tham chiếu tới object đã chết. */
    fun clearListeners() {
        statusListener = null
        blockedListener = null
    }
}
