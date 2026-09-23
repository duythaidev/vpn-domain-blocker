package expo.modules.domainblocker

/**
 * VpnConstants — hằng số hạ tầng phía Android.
 *
 * ⚠️ Các giá trị địa chỉ/tiền tố phải khớp với `lib/config.ts` (JS) và
 * `VpnConstants.swift` (iOS). Đây là hợp đồng giữa 3 nơi.
 */
object VpnConstants {

    /**
     * IP ảo gán cho interface `tun`. Chỉ tồn tại bên trong tunnel, không định tuyến ra ngoài.
     * Chọn dải 10.111.222.x để tránh trùng với mạng nhà/công ty thường dùng (192.168.x, 10.0.x).
     */
    const val TUNNEL_IPV4_ADDRESS = "10.111.222.1"

    /** IP ảo của DNS proxy do app tự dựng. Hệ điều hành sẽ gửi MỌI truy vấn DNS tới đây. */
    const val TUNNEL_DNS_ADDRESS = "10.111.222.2"

    /** Mạng con /32 quanh DNS proxy — đây là ROUTE DUY NHẤT đi vào tunnel. */
    const val TUNNEL_PREFIX_LENGTH = 32

    /**
     * MTU của tunnel.
     *
     * VÌ SAO CHỈ 1500 MÀ KHÔNG PHẢI 0.0.0.0/0 (full tunnel):
     *   Đây là quyết định thiết kế quan trọng nhất của app.
     *   - FULL TUNNEL: định tuyến toàn bộ traffic qua app. Muốn làm đúng thì app phải
     *     chuyển tiếp mọi gói tin ra Internet, tức là tự viết một TCP/IP stack —
     *     rất phức tạp, tốn pin, và dễ sai.
     *   - SPLIT TUNNEL (chọn cách này): chỉ định tuyến /32 tới DNS proxy. Mọi traffic
     *     khác đi thẳng ra ngoài, KHÔNG qua app. Hệ quả:
     *       + Không tốn pin, không giảm tốc độ mạng
     *       + Không cần chuyển tiếp gói tin
     *       + Chặn được ở tầng DNS (đủ cho mục tiêu v1)
     *     Đánh đổi: chỉ chặn được ở tầng DNS. Nếu trình duyệt dùng DoH thì không chặn được.
     */
    const val MTU = 1500

    const val SESSION_NAME = "Domain Blocker"

    /** Cổng DNS chuẩn. Cả truy vấn vào và truy vấn ra đều dùng cổng này. */
    const val DNS_PORT = 53

    /**
     * Kích thước buffer đọc từ `tun`. 32767 là giới hạn cứng của một gói IP
     * (65535) trừ header; dùng giá trị này để không bao giờ bỏ sót gói.
     */
    const val MAX_PACKET_SIZE = 32767

    /** Buffer cho câu trả lời từ DNS thượng nguồn (EDNS0 cho phép tới 4096). */
    const val MAX_DNS_RESPONSE_SIZE = 4096

    /** Chờ tối đa 4 giây cho mỗi DNS thượng nguồn trước khi thử cái tiếp theo. */
    const val UPSTREAM_TIMEOUT_MS = 4000

    /** Số truy vấn xử lý song song. Đủ cho tải thực tế, vẫn giữ số socket mở ở mức thấp. */
    const val WORKER_THREADS = 4

    // ------------------------------------------------------------------ lưu trữ

    const val PREFS_BLOCKLIST = "domain-blocker:blocklist:v1"
    const val PREFS_SETTINGS = "domain-blocker:settings:v1"
    const val KEY_RULES = "rules"
    const val KEY_BLOCKED_LOG = "blocked-log"

    // ------------------------------------------------------------- thông báo

    const val NOTIFICATION_CHANNEL_ID = "domain-blocker-vpn"
    const val NOTIFICATION_CHANNEL_NAME = "Chặn domain"
    const val NOTIFICATION_ID = 1001

    // --------------------------------------------------------------- intent

    const val ACTION_START = "expo.modules.domainblocker.action.START"
    const val ACTION_STOP = "expo.modules.domainblocker.action.STOP"

    /** Mã request khi xin quyền VPN. Phải khớp với hằng số trong DomainBlockerModule. */
    const val REQUEST_CODE_VPN_PERMISSION = 0x5641 // "VA"
    const val REQUEST_CODE_BATTERY_OPTIMIZATION = 0x5642
}
