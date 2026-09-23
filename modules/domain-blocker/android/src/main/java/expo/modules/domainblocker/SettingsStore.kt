package expo.modules.domainblocker

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray

/**
 * SettingsStore — cấu hình do JS đẩy xuống, native tự persist.
 *
 * VÌ SAO NATIVE PHẢI TỰ LƯU (không chỉ giữ trong RAM):
 *   VPN service chạy nền độc lập. Người dùng tắt app (swipe away) -> JS biến mất
 *   nhưng service vẫn phải chặn. Nếu cấu hình chỉ nằm trong RAM do JS đẩy xuống,
 *   service sẽ mất hết ngay sau khi app bị kill: không biết DNS thượng nguồn nào,
 *   không biết trả lời kiểu gì. Kết quả là DNS treo hoặc chặn sai.
 */
object SettingsStore {

    private lateinit var prefs: SharedPreferences

    @Volatile
    private var published: VpnSettings = VpnSettings.DEFAULT

    val current: VpnSettings get() = published

    fun init(context: Context) {
        prefs = context.applicationContext.getSharedPreferences(
            VpnConstants.PREFS_SETTINGS,
            Context.MODE_PRIVATE,
        )
        published = readFromDisk()
    }

    /** Áp dụng cấu hình mới. Ghi đĩa trước, công bố sau (giống BlocklistStore). */
    fun apply(settings: VpnSettings) {
        val normalized = sanitize(settings)
        persist(normalized)
        published = normalized
    }

    /**
     * Chuẩn hoá dữ liệu đến từ JS.
     * Không tin tưởng dữ liệu bên ngoài: một danh sách DNS rỗng sẽ làm MỌI truy vấn
     * không chặn bị treo (không có nơi để forward), khiến người dùng mất mạng hoàn toàn.
     */
    private fun sanitize(settings: VpnSettings): VpnSettings {
        val dns = settings.upstreamDns
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .distinct()
            .take(3)

        return settings.copy(
            upstreamDns = if (dns.isEmpty()) VpnSettings.DEFAULT.upstreamDns else dns,
            maxLogEntries = settings.maxLogEntries.coerceIn(0, 5000),
        )
    }

    private fun readFromDisk(): VpnSettings {
        if (!::prefs.isInitialized) return VpnSettings.DEFAULT
        return try {
            VpnSettings(
                upstreamDns = readDnsList(),
                blockResponseMode = BlockResponseMode.fromWire(
                    prefs.getString(KEY_BLOCK_RESPONSE_MODE, null),
                ),
                autoStartOnBoot = prefs.getBoolean(KEY_AUTO_START_ON_BOOT, VpnSettings.DEFAULT.autoStartOnBoot),
                logBlockedEvents = prefs.getBoolean(KEY_LOG_BLOCKED, VpnSettings.DEFAULT.logBlockedEvents),
                maxLogEntries = prefs.getInt(KEY_MAX_LOG_ENTRIES, VpnSettings.DEFAULT.maxLogEntries),
            )
        } catch (e: Exception) {
            VpnSettings.DEFAULT
        }
    }

    private fun readDnsList(): List<String> {
        val raw = prefs.getString(KEY_UPSTREAM_DNS, null) ?: return VpnSettings.DEFAULT.upstreamDns
        return try {
            val array = JSONArray(raw)
            val out = ArrayList<String>(array.length())
            for (i in 0 until array.length()) {
                val value = array.optString(i, "").trim()
                if (value.isNotEmpty()) out.add(value)
            }
            if (out.isEmpty()) VpnSettings.DEFAULT.upstreamDns else out
        } catch (e: Exception) {
            VpnSettings.DEFAULT.upstreamDns
        }
    }

    private fun persist(settings: VpnSettings) {
        if (!::prefs.isInitialized) return
        val dnsArray = JSONArray()
        for (dns in settings.upstreamDns) dnsArray.put(dns)

        prefs.edit()
            .putString(KEY_UPSTREAM_DNS, dnsArray.toString())
            .putString(KEY_BLOCK_RESPONSE_MODE, BlockResponseMode.toWire(settings.blockResponseMode))
            .putBoolean(KEY_AUTO_START_ON_BOOT, settings.autoStartOnBoot)
            .putBoolean(KEY_LOG_BLOCKED, settings.logBlockedEvents)
            .putInt(KEY_MAX_LOG_ENTRIES, settings.maxLogEntries)
            .apply()
    }

    private const val KEY_UPSTREAM_DNS = "upstreamDns"
    private const val KEY_BLOCK_RESPONSE_MODE = "blockResponseMode"
    private const val KEY_AUTO_START_ON_BOOT = "autoStartOnBoot"
    private const val KEY_LOG_BLOCKED = "logBlockedEvents"
    private const val KEY_MAX_LOG_ENTRIES = "maxLogEntries"
}
