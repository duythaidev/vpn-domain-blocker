import Constants from 'expo-constants';

/**
 * lib/config.ts — một nguồn sự thật duy nhất cho các hằng số hạ tầng.
 *
 * Giá trị được nhúng vào app.config.ts -> `extra`, JS đọc lại ở đây.
 * Nhờ vậy Kotlin/Swift/TS không phải hardcode 3 nơi khác nhau.
 */

type ExtraShape = {
  appGroupId?: string;
  tunnelBundleId?: string;
  tunnelIpv4Address?: string;
  tunnelDnsAddress?: string;
  appVariant?: string;
};

const extra = (Constants.expoConfig?.extra ?? {}) as ExtraShape;

export const APP_GROUP_ID = extra.appGroupId ?? 'group.com.domainblocker.shared';
export const TUNNEL_BUNDLE_ID = extra.tunnelBundleId ?? 'com.domainblocker.app.tunnel';

/** IP ảo gán cho interface tun. Chỉ dùng nội bộ, không định tuyến ra ngoài. */
export const TUNNEL_IPV4_ADDRESS = extra.tunnelIpv4Address ?? '10.111.222.1';

/** IP ảo của DNS proxy do app tự dựng. Hệ điều hành sẽ gửi mọi truy vấn DNS tới đây. */
export const TUNNEL_DNS_ADDRESS = extra.tunnelDnsAddress ?? '10.111.222.2';

/** Mạng con /32 quanh DNS proxy — đây là route DUY NHẤT đi vào tunnel (split tunnel). */
export const TUNNEL_DNS_PREFIX = 32;

export const APP_VARIANT = extra.appVariant ?? 'development';

export const IS_DEV = APP_VARIANT !== 'production';

/** Key dùng cho MMKV / UserDefaults. Đổi key = mất dữ liệu người dùng cũ. */
export const STORAGE_KEYS = {
  domainStore: 'domain-blocker:domains:v1',
  settingsStore: 'domain-blocker:settings:v1',
} as const;

/**
 * Số domain tối đa cho phép trong danh sách chặn.
 *
 * ⚠️ VÌ SAO CẦN TRẦN NÀY — ĐÂY LÀ XỬ LÝ BIÊN, KHÔNG PHẢI TỐI ƯU HOÁ:
 *
 *   1. Ghi xuống native là ghi NGUYÊN danh sách mỗi lần đồng bộ:
 *        Android -> JSON trong SharedPreferences
 *        iOS     -> JSON trong UserDefaults của App Group
 *      Với 100.000 rule, chuỗi JSON dài vài MB; `UserDefaults` không được thiết kế
 *      cho khối dữ liệu cỡ đó — extension có thể bị hệ thống kill khi đọc (giới hạn
 *      bộ nhớ của extension rất chặt, thường 15–50 MB).
 *
 *   2. Đường nóng DNS tra cứu O(số label) nên KHÔNG phải vấn đề — bảng băm không
 *      chậm đi theo số rule. Nút thắt nằm ở I/O và ở bộ nhớ, không ở thuật toán.
 *
 *   3. 5.000 là mức rộng rãi cho nhu cầu cá nhân (danh sách chặn quảng cáo phổ biến
 *      thường 1.000–3.000 dòng) và vẫn nằm trong ngưỡng an toàn của cả hai nền tảng.
 *
 * Vượt trần thì THÔNG BÁO RÕ, không âm thầm cắt bớt — cắt im lặng nghĩa là người dùng
 * tin rằng domain đã được chặn trong khi nó không có trong danh sách.
 */
export const MAX_DOMAINS = 5000;
