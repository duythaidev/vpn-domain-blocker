package expo.modules.domainblocker

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.util.Log
import androidx.core.content.ContextCompat

/**
 * BootReceiver — tự bật lại VPN sau khi khởi động máy (tùy chọn).
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * BA ĐIỀU KIỆN PHẢI ĐỦ, THIẾU MỘT LÀ KHÔNG BẬT
 * ═══════════════════════════════════════════════════════════════════════════
 *  1. Người dùng đã BẬT tùy chọn `autoStartOnBoot` trong Cài đặt.
 *     Tự bật VPN khi người dùng không yêu cầu là hành vi xâm phạm — không làm.
 *  2. Còn rule để chặn. Không có gì để chặn thì bật VPN chỉ tổ tốn pin.
 *  3. Quyền VPN vẫn còn (`VpnService.prepare()` trả về null).
 *     Sau khi cài lại hoặc xóa dữ liệu, quyền có thể đã mất — khi đó ta KHÔNG được
 *     tự hiện dialog xin quyền (không có Activity để hiện), nên phải bỏ qua.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * GIỚI HẠN CỦA ANDROID CẦN BIẾT
 * ═══════════════════════════════════════════════════════════════════════════
 *  - Từ Android 12, khởi động foreground service từ background bị hạn chế, nhưng
 *    `BOOT_COMPLETED` nằm trong danh sách ngoại lệ, nên cách này hợp lệ.
 *  - Một số nhà sản xuất (Xiaomi, Huawei, Oppo) có cơ chế tiết kiệm pin riêng,
 *    chặn cả BOOT_COMPLETED. Không có cách vượt qua từ phía app; chỉ có thể hướng dẫn
 *    người dùng thêm app vào danh sách trắng. Đây là hạn chế của nền tảng, không phải
 *    lỗi của app — nên không cố "sửa".
 */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED &&
            action != Intent.ACTION_MY_PACKAGE_REPLACED &&
            action != "android.intent.action.QUICKBOOT_POWERON"
        ) {
            return
        }

        try {
            BlocklistStore.init(context)
            SettingsStore.init(context)
        } catch (e: Exception) {
            Log.e(TAG, "Không khởi tạo được store khi boot", e)
            return
        }

        // Điều kiện 1
        if (!SettingsStore.current.autoStartOnBoot) {
            Log.i(TAG, "Bỏ qua: người dùng chưa bật tự khởi động.")
            return
        }

        // Điều kiện 2
        if (BlocklistStore.currentRules().isEmpty()) {
            Log.i(TAG, "Bỏ qua: danh sách chặn rỗng.")
            return
        }

        // Điều kiện 3 — không có Activity nên không thể xin quyền ở đây.
        val prepareIntent = VpnService.prepare(context)
        if (prepareIntent != null) {
            Log.i(TAG, "Bỏ qua: quyền VPN chưa được cấp (cần người dùng mở app).")
            return
        }

        val serviceIntent = Intent(context, BlockerVpnService::class.java).apply {
            this.action = VpnConstants.ACTION_START
        }

        try {
            ContextCompat.startForegroundService(context, serviceIntent)
            Log.i(TAG, "Đã yêu cầu bật lại VPN sau khi khởi động máy.")
        } catch (e: Exception) {
            // Android 12+ có thể ném ForegroundServiceStartNotAllowedException.
            Log.w(TAG, "Không khởi động được service khi boot: ${e.message}")
        }
    }

    private companion object {
        const val TAG = "BootReceiver"
    }
}
