package expo.modules.domainblocker

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * DomainBlockerModule — cầu nối JS ↔ native cho Android.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * NHIỆM VỤ
 * ═══════════════════════════════════════════════════════════════════════════
 *  1. Cung cấp API cho JS (khớp CHÍNH XÁC với `modules/domain-blocker/src/types.ts`).
 *  2. Chuyển sự kiện từ native lên JS (trạng thái VPN, domain bị chặn).
 *  3. Xin quyền VPN — việc này BẮT BUỘC phải qua một Activity thật, vì
 *     `VpnService.prepare()` trả về Intent để hệ thống hiện dialog xác nhận.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO DÙNG `startActivityForResult` + `OnActivityResult`
 * ═══════════════════════════════════════════════════════════════════════════
 * Expo SDK 57 đã bỏ interface `ActivityResultListener` cũ. Cơ chế mới
 * (`AppContextActivityResultCaller`) nằm trong `AppContext` với phạm vi `internal`
 * nên module bên ngoài không gọi được. `OnActivityResult` trong `ModuleDefinition`
 * là API công khai và được phát tới mọi module đã đăng ký — nên ta lọc theo
 * `requestCode` của chính mình. Đây là cách ổn định nhất với SDK hiện tại.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * QUAN HỆ VỚI BlockerVpnService
 * ═══════════════════════════════════════════════════════════════════════════
 *  Module KHÔNG tự giữ trạng thái VPN. Nó chỉ:
 *    - ghi rule/settings vào store (BlocklistStore / SettingsStore)
 *    - ra lệnh bật/tắt service qua Intent
 *    - đọc trạng thái từ VpnStateRepository (singleton ở tầng tiến trình)
 *  Nhờ vậy, sau mỗi lần JS reload (Fast Refresh), module mới vẫn đọc được đúng
 *  trạng thái mà service đang có — không bị "mất trí nhớ".
 */
class DomainBlockerModule : Module() {

    /** Promise đang chờ kết quả dialog xin quyền VPN. Null nghĩa là không có yêu cầu nào đang chờ. */
    private var pendingPermissionPromise: Promise? = null

    /** Promise đang chờ kết quả dialog xin miễn tối ưu pin. */
    private var pendingBatteryPromise: Promise? = null

    override fun definition() = ModuleDefinition {
        Name("DomainBlocker")

        Events("onVpnStatusChanged", "onDomainBlocked")

        OnCreate {
            val context = appContext.reactContext ?: return@OnCreate

            // Khởi tạo store — cần thiết khi module được tạo trước cả service.
            BlocklistStore.init(context)
            SettingsStore.init(context)
            NotificationHelper.ensureChannel(context)

            // Đăng ký listener để đẩy sự kiện từ service lên JS.
            // Các listener này trỏ tới `sendEvent` của module hiện tại; khi module bị huỷ
            // (JS reload), OnDestroy sẽ xoá chúng để không rò rỉ tham chiếu.
            VpnStateRepository.statusListener = { status, errorCode, message, at ->
                sendEvent(
                    "onVpnStatusChanged",
                    mapOf(
                        "status" to status,
                        "errorCode" to errorCode,
                        "message" to message,
                        "at" to at,
                    ),
                )
            }

            VpnStateRepository.blockedListener = { domain, matchedRule, kind, at ->
                sendEvent(
                    "onDomainBlocked",
                    mapOf(
                        "domain" to domain,
                        "matchedRule" to matchedRule,
                        "kind" to kind,
                        "layer" to "dns",
                        "at" to at,
                    ),
                )
            }
        }

        OnDestroy {
            VpnStateRepository.clearListeners()
            // Nếu có promise đang chờ mà module bị huỷ, phải giải phóng nó,
            // nếu không JS sẽ treo vô hạn ở `await requestPermission()`.
            pendingPermissionPromise?.resolve(permissionResult(false, false, VpnErrorCode.UNKNOWN))
            pendingPermissionPromise = null
            pendingBatteryPromise?.resolve(false)
            pendingBatteryPromise = null
        }

        OnActivityResult { _, payload ->
            when (payload.requestCode) {
                VpnConstants.REQUEST_CODE_VPN_PERMISSION -> {
                    val promise = pendingPermissionPromise
                    pendingPermissionPromise = null
                    if (promise == null) return@OnActivityResult

                    // RESULT_OK nghĩa là người dùng đã đồng ý.
                    val granted = payload.resultCode == Activity.RESULT_OK
                    promise.resolve(
                        permissionResult(
                            granted = granted,
                            userConsented = granted,
                            errorCode = if (granted) null else VpnErrorCode.PERMISSION_DENIED,
                        ),
                    )
                }

                VpnConstants.REQUEST_CODE_BATTERY_OPTIMIZATION -> {
                    val promise = pendingBatteryPromise
                    pendingBatteryPromise = null
                    // Không tin resultCode: một số ROM trả về RESULT_CANCELED dù người dùng
                    // đã đồng ý. Kiểm tra trạng thái thật của hệ thống là nguồn sự thật.
                    promise?.resolve(isIgnoringBatteryOptimizationsInternal())
                }
            }
        }

        // ══════════════════════════════════════════════════════ vòng đời VPN

        AsyncFunction("startVpn") { domains: List<String> ->
            BlocklistStore.replaceAll(domains)

            if (BlocklistStore.currentRules().isEmpty()) {
                VpnStateRepository.updateStatus(
                    VpnStatus.ERROR,
                    VpnErrorCode.TUNNEL_CONFIG_MISSING,
                    "Chưa có domain nào trong danh sách chặn.",
                )
                throw IllegalStateException(VpnErrorCode.TUNNEL_CONFIG_MISSING)
            }

            // Idempotent: đang chạy thì chỉ đồng bộ danh sách.
            if (!VpnStateRepository.isRunning) {
                if (VpnService.prepare(appContext.reactContext) != null) {
                    VpnStateRepository.updateStatus(
                        VpnStatus.ERROR,
                        VpnErrorCode.PERMISSION_DENIED,
                        "Chưa được cấp quyền VPN.",
                    )
                    throw IllegalStateException(VpnErrorCode.PERMISSION_DENIED)
                }

                startService(VpnConstants.ACTION_START)
            }
        }

        AsyncFunction("stopVpn") {
            if (VpnStateRepository.status != VpnStatus.STOPPED) {
                startService(VpnConstants.ACTION_STOP)
            }
        }

        AsyncFunction("syncDomains") { domains: List<String> ->
            BlocklistStore.replaceAll(domains)
        }

        AsyncFunction("addDomain") { domain: String ->
            BlocklistStore.add(domain)
        }

        AsyncFunction("removeDomain") { domain: String ->
            BlocklistStore.remove(domain)
        }

        AsyncFunction("getStatus") {
            mapOf(
                "status" to VpnStateRepository.status,
                "errorCode" to VpnStateRepository.lastErrorCode,
                "message" to VpnStateRepository.lastErrorMessage,
                "at" to System.currentTimeMillis(),
            )
        }

        // ══════════════════════════════════════════════════════════ quyền

        AsyncFunction("isPermissionGranted") {
            VpnService.prepare(appContext.reactContext) == null
        }

        AsyncFunction("requestPermission") { promise: Promise ->
            val context = appContext.reactContext
            if (context == null) {
                promise.resolve(permissionResult(false, false, VpnErrorCode.UNKNOWN))
                return@AsyncFunction
            }

            // Đã có quyền -> không cần hiện dialog.
            if (VpnService.prepare(context) == null) {
                promise.resolve(permissionResult(true, true, null))
                return@AsyncFunction
            }

            val activity = appContext.currentActivity
            if (activity == null) {
                // Không có Activity thì không thể hiện dialog hệ thống.
                // Trả về "chưa có quyền" một cách trung thực, KHÔNG giả vờ thành công.
                promise.resolve(permissionResult(false, false, VpnErrorCode.PERMISSION_DENIED))
                return@AsyncFunction
            }

            // Chỉ giữ 1 yêu cầu tại một thời điểm. Nếu có yêu cầu cũ chưa xong,
            // giải phóng nó trước để không bỏ rơi promise.
            pendingPermissionPromise?.resolve(permissionResult(false, false, VpnErrorCode.UNKNOWN))

            val prepareIntent = VpnService.prepare(context)
            if (prepareIntent == null) {
                promise.resolve(permissionResult(true, true, null))
                return@AsyncFunction
            }

            pendingPermissionPromise = promise
            try {
                activity.startActivityForResult(prepareIntent, VpnConstants.REQUEST_CODE_VPN_PERMISSION)
            } catch (e: Exception) {
                pendingPermissionPromise = null
                Log.e(TAG, "Không mở được dialog xin quyền VPN", e)
                promise.resolve(permissionResult(false, false, VpnErrorCode.UNKNOWN))
            }
        }

        // ══════════════════════════════════════════════════════ tối ưu pin

        AsyncFunction("isIgnoringBatteryOptimizations") {
            isIgnoringBatteryOptimizationsInternal()
        }

        AsyncFunction("requestIgnoreBatteryOptimizations") { promise: Promise ->
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                promise.resolve(true)
                return@AsyncFunction
            }
            if (isIgnoringBatteryOptimizationsInternal()) {
                promise.resolve(true)
                return@AsyncFunction
            }

            val activity = appContext.currentActivity
            val context = appContext.reactContext
            if (activity == null || context == null) {
                promise.resolve(false)
                return@AsyncFunction
            }

            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${context.packageName}")
            }

            pendingBatteryPromise?.resolve(false)
            pendingBatteryPromise = promise

            try {
                activity.startActivityForResult(intent, VpnConstants.REQUEST_CODE_BATTERY_OPTIMIZATION)
            } catch (e: Exception) {
                pendingBatteryPromise = null
                Log.e(TAG, "Không mở được màn hình miễn tối ưu pin", e)
                promise.resolve(false)
            }
        }

        // ══════════════════════════════════════════════════════ chẩn đoán

        AsyncFunction("getDiagnostics") {
            val context = appContext.reactContext
            mapOf(
                "platform" to "android",
                "status" to VpnStateRepository.status,
                "ruleCount" to BlocklistStore.currentRules().size,
                "blockedCount" to VpnStateRepository.blockedCount(),
                "permissionGranted" to (VpnService.prepare(context) == null),
                "ignoringBatteryOptimizations" to isIgnoringBatteryOptimizationsInternal(),
                // Android không có khái niệm "cài cấu hình tunnel" như iOS.
                "tunnelInstalled" to false,
                "serviceRunning" to (BlockerVpnService.isAlive() && VpnStateRepository.isRunning),
                "extensionActive" to false,
                "startedAt" to VpnStateRepository.startedAt,
                "uptimeMs" to VpnStateRepository.uptimeMs,
                "dnsUpstreams" to SettingsStore.current.upstreamDns,
                "blocklistSource" to "SharedPreferences(${VpnConstants.PREFS_BLOCKLIST})",
                "isMock" to false,
            )
        }

        AsyncFunction("getBlockedCount") {
            VpnStateRepository.blockedCount()
        }

        AsyncFunction("resetBlockedCount") {
            VpnStateRepository.resetBlocked()
        }

        AsyncFunction("getBlockedStats") {
            VpnStateRepository.blockedStatsSnapshot()
        }

        // ══════════════════════════════════════════════════════ cấu hình

        AsyncFunction("applySettings") { raw: Map<String, Any?> ->
            SettingsStore.apply(parseSettings(raw))
        }

        AsyncFunction("getSettings") {
            val settings = SettingsStore.current
            mapOf(
                "upstreamDns" to settings.upstreamDns,
                "blockResponseMode" to BlockResponseMode.toWire(settings.blockResponseMode),
                "autoStartOnBoot" to settings.autoStartOnBoot,
                "logBlockedEvents" to settings.logBlockedEvents,
                "maxLogEntries" to settings.maxLogEntries,
            )
        }
    }

    // ══════════════════════════════════════════════════════════════ tiện ích

    /**
     * Gửi lệnh bật/tắt tới service.
     *
     * Dùng `startForegroundService` trên API 26+ để hệ thống biết service sẽ vào
     * foreground — nếu dùng `startService` thường, Android 8+ sẽ ném
     * IllegalStateException khi service gọi `startForeground`.
     */
    private fun startService(action: String) {
        val context = appContext.reactContext ?: return
        val intent = Intent(context, BlockerVpnService::class.java).apply { this.action = action }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Không khởi động được VpnService", e)
            VpnStateRepository.updateStatus(
                VpnStatus.ERROR,
                VpnErrorCode.TUNNEL_START_FAILED,
                e.message ?: "Không khởi động được dịch vụ VPN.",
            )
        }
    }

    private fun isIgnoringBatteryOptimizationsInternal(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val context = appContext.reactContext ?: return false
        val manager = context.getSystemService(PowerManager::class.java) ?: return false
        return manager.isIgnoringBatteryOptimizations(context.packageName)
    }

    /**
     * Chuyển Map từ JS thành `VpnSettings`.
     *
     * Dùng Map thay vì `Record`: JS có thể gửi thiếu trường (ví dụ sau khi nâng cấp app),
     * và ở đây ta áp giá trị mặc định cho từng trường một cách tường minh. Với Record,
     * thiếu trường sẽ là lỗi runtime khó đoán.
     */
    private fun parseSettings(raw: Map<String, Any?>): VpnSettings {
        val dns = (raw["upstreamDns"] as? List<*>)
            ?.mapNotNull { it as? String }
            ?.filter { it.isNotBlank() }
            ?: VpnSettings.DEFAULT.upstreamDns

        return VpnSettings(
            upstreamDns = dns,
            blockResponseMode = BlockResponseMode.fromWire(raw["blockResponseMode"] as? String),
            autoStartOnBoot = raw["autoStartOnBoot"] as? Boolean ?: VpnSettings.DEFAULT.autoStartOnBoot,
            logBlockedEvents = raw["logBlockedEvents"] as? Boolean ?: VpnSettings.DEFAULT.logBlockedEvents,
            maxLogEntries = (raw["maxLogEntries"] as? Number)?.toInt() ?: VpnSettings.DEFAULT.maxLogEntries,
        )
    }

    private fun permissionResult(granted: Boolean, userConsented: Boolean, errorCode: String?): Map<String, Any?> =
        mapOf(
            "granted" to granted,
            "userConsented" to userConsented,
            "errorCode" to errorCode,
        )

    private companion object {
        const val TAG = "DomainBlockerModule"

        /** Kiểm tra quyền POST_NOTIFICATIONS (chỉ có từ API 33). */
        @Suppress("unused")
        fun hasNotificationPermission(context: android.content.Context): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
            return context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
        }
    }
}
