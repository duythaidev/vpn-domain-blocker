package expo.modules.domainblocker

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray

/**
 * BlocklistStore — nơi lưu danh sách chặn, và là điểm công bố DomainMatcher.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO PHẢI CÔNG BỐ QUA `@Volatile` (safe publication)
 * ═══════════════════════════════════════════════════════════════════════════
 * Có HAI luồng truy cập dữ liệu này:
 *   - Luồng JS (qua Module): ghi rule mới khi người dùng thêm/xoá domain.
 *   - Luồng DNS (trong VpnService): đọc rule cho MỖI truy vấn, liên tục.
 *
 * Nếu dùng chung một `DomainMatcher` có thể sửa được, ta phải khoá ở luồng DNS —
 * và mọi khoá ở đó đều trực tiếp làm tăng độ trễ phân giải tên miền.
 *
 * Giải pháp: bất biến hoá sau khi công bố.
 *   1. Luồng JS dựng một `DomainMatcher` MỚI từ danh sách đầy đủ.
 *   2. Gán nó vào trường `@Volatile matcher`.
 *   3. Từ đó trở đi, instance đó chỉ được ĐỌC.
 *
 * `@Volatile` đảm bảo:
 *   - Luồng DNS luôn thấy một instance đã dựng xong hoàn toàn (không thấy trạng thái
 *     dở dang do reordering).
 *   - Không cần khoá, không có tranh chấp.
 *
 * Đánh đổi: mỗi lần đổi danh sách phải dựng lại toàn bộ HashSet. Với vài nghìn rule
 * thì mất vài mili-giây, chỉ xảy ra khi người dùng thao tác — hoàn toàn chấp nhận được.
 */
object BlocklistStore {

    private lateinit var prefs: SharedPreferences

    @Volatile
    private var published: DomainMatcher = DomainMatcher()

    /** Matcher đang được dùng để lọc. An toàn khi gọi từ bất kỳ thread nào. */
    val matcher: DomainMatcher get() = published

    fun init(context: Context) {
        prefs = context.applicationContext.getSharedPreferences(
            VpnConstants.PREFS_BLOCKLIST,
            Context.MODE_PRIVATE,
        )
        // Nạp lại từ đĩa khi tiến trình khởi động: VPN service phải chặn đúng ngay cả
        // khi app bị kill rồi mở lại, trước cả khi JS kịp đẩy danh sách xuống.
        publish(loadFromDisk())
    }

    /** Đọc danh sách rule đã lưu. Trả về danh sách rỗng nếu chưa có hoặc JSON hỏng. */
    fun loadFromDisk(): List<String> {
        if (!::prefs.isInitialized) return emptyList()
        val raw = prefs.getString(VpnConstants.KEY_RULES, null) ?: return emptyList()
        return try {
            val array = JSONArray(raw)
            val out = ArrayList<String>(array.length())
            for (i in 0 until array.length()) {
                val value = array.optString(i, "")
                if (value.isNotEmpty()) out.add(value)
            }
            out
        } catch (e: Exception) {
            // JSON hỏng -> coi như danh sách rỗng. Không được để app chết vì dữ liệu lỗi.
            emptyList()
        }
    }

    /**
     * Thay toàn bộ danh sách. Ghi xuống đĩa TRƯỚC, rồi mới công bố ra bộ nhớ —
     * thứ tự này quan trọng: nếu tiến trình bị kill ngay sau đó, dữ liệu trên đĩa
     * vẫn là bản đầy đủ mới nhất.
     */
    fun replaceAll(rules: List<String>) {
        persist(rules)
        publish(rules)
    }

    fun add(rule: String): List<String> {
        val current = published.toList()
        val normalized = DomainNormalizer.normalizeHostname(rule)
        if (normalized.isEmpty()) return current
        if (current.any { it.equals(normalized, ignoreCase = true) }) return current
        val next = current + normalized
        replaceAll(next)
        return next
    }

    fun remove(rule: String): List<String> {
        val normalized = DomainNormalizer.normalizeHostname(rule)
        val next = published.toList().filter { !it.equals(normalized, ignoreCase = true) }
        replaceAll(next)
        return next
    }

    fun clear() {
        replaceAll(emptyList())
    }

    fun currentRules(): List<String> = published.toList()

    private fun publish(rules: List<String>) {
        // Dựng instance mới hoàn toàn rồi mới gán. KHÔNG sửa instance đang được công bố.
        published = DomainMatcher(rules)
    }

    private fun persist(rules: List<String>) {
        if (!::prefs.isInitialized) return
        val array = JSONArray()
        for (rule in rules) array.put(rule)
        prefs.edit().putString(VpnConstants.KEY_RULES, array.toString()).apply()
    }
}
