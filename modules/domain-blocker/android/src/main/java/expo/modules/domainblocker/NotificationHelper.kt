package expo.modules.domainblocker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * NotificationHelper — tạo notification bắt buộc cho foreground service.
 *
 * VÌ SAO BẮT BUỘC:
 *   Từ Android 8 (API 26), một service chạy nền lâu dài PHẢI là foreground service,
 *   và foreground service PHẢI có notification hiển thị cho người dùng. Không có
 *   notification -> hệ thống kill service sau vài phút, VPN tắt im lặng.
 *
 * THIẾT KẾ NOTIFICATION:
 *   - Nội dung nói RÕ đang chặn bao nhiêu domain, để người dùng biết app đang làm gì
 *     (minh bạch — yêu cầu quan trọng với app VPN khi lên Store).
 *   - Có nút "Tắt" ngay trên notification: người dùng phải luôn tắt được VPN mà
 *     không cần mở app. Đây vừa là yêu cầu trải nghiệm, vừa là yêu cầu chính sách.
 *   - Không hiển thị tên domain đã chặn (riêng tư).
 */
object NotificationHelper {

    /** Tạo notification channel. Idempotent — gọi nhiều lần không sao. */
    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return

        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(VpnConstants.NOTIFICATION_CHANNEL_ID) != null) return

        val channel = NotificationChannel(
            VpnConstants.NOTIFICATION_CHANNEL_ID,
            VpnConstants.NOTIFICATION_CHANNEL_NAME,
            // IMPORTANCE_LOW: hiện trên thanh trạng thái nhưng không kêu/không rung.
            // VPN chạy liên tục, làm ồn mỗi lần bật là không cần thiết.
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Hiển thị khi VPN cục bộ đang chặn domain."
            setShowBadge(false)
            enableVibration(false)
        }
        manager.createNotificationChannel(channel)
    }

    fun build(context: Context, ruleCount: Int, blockedCount: Int): Notification {
        ensureChannel(context)

        val openAppIntent = context.packageManager
            .getLaunchIntentForPackage(context.packageName)
            ?.let { intent ->
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                PendingIntent.getActivity(
                    context,
                    0,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
            }

        // Nút "Tắt" gửi thẳng lệnh tới service, không cần mở app.
        val stopIntent = Intent(context, BlockerVpnService::class.java).apply {
            action = VpnConstants.ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            context,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val text = buildString {
            append(ruleCount)
            append(if (ruleCount == 1) " domain đang chặn" else " domain đang chặn")
            if (blockedCount > 0) {
                append(" · đã chặn ")
                append(blockedCount)
                append(" lần")
            }
        }

        return NotificationCompat.Builder(context, VpnConstants.NOTIFICATION_CHANNEL_ID)
            .setContentTitle("Đang chặn domain")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setOngoing(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET)
            .apply { openAppIntent?.let { setContentIntent(it) } }
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Tắt", stopPendingIntent)
            .build()
    }

    fun update(context: Context, ruleCount: Int, blockedCount: Int) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        try {
            manager.notify(VpnConstants.NOTIFICATION_ID, build(context, ruleCount, blockedCount))
        } catch (e: SecurityException) {
            // Thiếu quyền POST_NOTIFICATIONS (Android 13+, người dùng từ chối).
            // Foreground service vẫn chạy được, chỉ không hiện notification.
        }
    }

    fun cancel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.cancel(VpnConstants.NOTIFICATION_ID)
    }
}
