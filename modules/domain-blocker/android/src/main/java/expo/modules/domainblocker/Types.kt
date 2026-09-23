package expo.modules.domainblocker

/**
 * Types.kt — các kiểu dữ liệu dùng chung, KHÔNG phụ thuộc Android.
 *
 * Giữ file này thuần Kotlin là có chủ ý: nó cho phép compile và test phần logic
 * bằng `kotlinc` trên JVM, không cần Android SDK. Đây là cách duy nhất kiểm chứng
 * được bản mirror Kotlin trên máy dev không cài Android SDK.
 */

/** Trạng thái VPN. Chuỗi phải khớp CHÍNH XÁC với `VpnStatus` bên TypeScript. */
object VpnStatus {
    const val STOPPED = "stopped"
    const val STARTING = "starting"
    const val RUNNING = "running"
    const val STOPPING = "stopping"
    const val ERROR = "error"
}

/**
 * Mã lỗi. Chuỗi phải khớp CHÍNH XÁC với `VpnErrorCode` bên TypeScript.
 *
 * ⚠️ Mỗi mã ở đây PHẢI có nơi thực sự sinh ra nó. Mã chết làm UI có nhánh xử lý cho
 * một tình huống không bao giờ xảy ra — xem ghi chú đầy đủ trong `types.ts`.
 *
 * Đã XOÁ khỏi hợp đồng (lý do: cả Kotlin, Swift và mock đều xử lý bật/tắt trùng
 * một cách idempotent, không nơi nào ném hai mã này):
 *   - ALREADY_RUNNING
 *   - NOT_RUNNING
 */
object VpnErrorCode {
    const val PERMISSION_DENIED = "PERMISSION_DENIED"
    const val PERMISSION_REVOKED = "PERMISSION_REVOKED"
    const val UNSUPPORTED_PLATFORM = "UNSUPPORTED_PLATFORM"
    const val TUNNEL_START_FAILED = "TUNNEL_START_FAILED"
    const val TUNNEL_CONFIG_MISSING = "TUNNEL_CONFIG_MISSING"
    const val SERVICE_KILLED = "SERVICE_KILLED"
    const val UNKNOWN = "UNKNOWN"
}

/**
 * Cách trả lời một truy vấn DNS bị chặn.
 *  - SINKHOLE: A -> 0.0.0.0, AAAA -> ::. Trình duyệt fail ngay, dễ nhận biết.
 *  - NXDOMAIN: RCODE=3, không có answer. Giống domain không tồn tại.
 */
enum class BlockResponseMode {
    SINKHOLE,
    NXDOMAIN;

    companion object {
        fun fromWire(value: String?): BlockResponseMode =
            if (value.equals("nxdomain", ignoreCase = true)) NXDOMAIN else SINKHOLE

        fun toWire(mode: BlockResponseMode): String =
            if (mode == NXDOMAIN) "nxdomain" else "sinkhole"
    }
}

/**
 * Cấu hình do JS đẩy xuống. Native tự persist bản sao của nó.
 *
 * VÌ SAO NATIVE PHẢI TỰ PERSIST:
 *   VPN service chạy như một tiến trình nền độc lập. Khi người dùng tắt app (swipe away),
 *   JS biến mất nhưng service vẫn phải tiếp tục chặn. Nếu settings chỉ nằm trong RAM
 *   do JS đẩy xuống, service sẽ mất cấu hình ngay sau khi app bị kill.
 */
data class VpnSettings(
    val upstreamDns: List<String>,
    val blockResponseMode: BlockResponseMode,
    val autoStartOnBoot: Boolean,
    val logBlockedEvents: Boolean,
    val maxLogEntries: Int,
) {
    companion object {
        /** Trùng với DEFAULT_NATIVE_SETTINGS bên TypeScript. */
        val DEFAULT = VpnSettings(
            upstreamDns = listOf("1.1.1.1", "8.8.8.8"),
            blockResponseMode = BlockResponseMode.SINKHOLE,
            autoStartOnBoot = false,
            logBlockedEvents = true,
            maxLogEntries = 500,
        )
    }
}
