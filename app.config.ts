import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.config.ts — cấu hình động cho Expo.
 *
 * Tại sao dùng `.ts` thay vì `app.json`:
 *  - Cần tính toán giá trị theo môi trường (dev/prod) — ví dụ bundle id suffix.
 *  - Cần nhúng hằng số dùng chung (App Group id, extension bundle id) vào `extra`
 *    để JS đọc lại qua `expo-constants`, tránh hardcode 2 nơi.
 *
 * Lưu ý: 2 config plugin của app nằm ở `./plugins/`:
 *  - withVpnConfig      -> Android: quyền + khai báo VpnService + foreground service type
 *  - withVpnConfigIos   -> iOS: entitlement Network Extension + App Group + extension target
 */

/** App Group dùng để chia sẻ blocklist giữa app chính và Network Extension trên iOS. */
export const IOS_APP_GROUP_ID = 'group.com.domainblocker.shared';

/** Bundle id của Network Extension target (Packet Tunnel Provider). */
export const IOS_TUNNEL_BUNDLE_ID = 'com.domainblocker.app.tunnel';

/** Bundle id của extension đã trừ đi prefix của app (Xcode yêu cầu extension phải là con của app). */
const ANDROID_PACKAGE = 'com.domainblocker.app';
const IOS_BUNDLE_ID = 'com.domainblocker.app';

/** Địa chỉ IP ảo của tunnel + DNS proxy. Trùng với hằng số trong code Kotlin/Swift. */
export const TUNNEL_IPV4_ADDRESS = '10.111.222.1';
export const TUNNEL_DNS_ADDRESS = '10.111.222.2';

export default ({ config }: ConfigContext): ExpoConfig => {
  const isDev = process.env.APP_VARIANT !== 'production';

  return {
    ...config,
    name: isDev ? 'Domain Blocker (dev)' : 'Domain Blocker',
    slug: 'domain-blocker',
    version: '1.0.0',
    orientation: 'portrait',
    scheme: 'domainblocker',
    userInterfaceStyle: 'light',
    icon: './assets/icon.png',

    assetBundlePatterns: ['**/*'],

    ios: {
      supportsTablet: true,
      bundleIdentifier: IOS_BUNDLE_ID,
      // Network Extension bắt buộc phải bật `useFrameworks` khi build.
      // Nếu dùng EAS Build thì plugin withVpnConfigIos sẽ lo phần entitlements.
      //
      // ⚠️ KHÔNG khai báo `UIBackgroundModes` ở đây.
      // Một Packet Tunnel Provider KHÔNG cần background mode nào: extension do hệ thống
      // quản lý vòng đời và được phép chạy nền vì có entitlement `packet-tunnel-provider`.
      // Khai báo thừa (ví dụ `network-authentication` — vốn dành cho WiFi auth extension)
      // chỉ tổ làm App Review hỏi thêm và có thể bị từ chối vì "khai báo không tương ứng
      // với tính năng thực tế".
    },

    android: {
      package: ANDROID_PACKAGE,
      adaptiveIcon: {
        backgroundColor: '#0F1115',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
      permissions: [
        'android.permission.INTERNET',
        'android.permission.ACCESS_NETWORK_STATE',
        // Bắt buộc từ Android 8 (API 26) khi chạy VpnService ở dạng foreground.
        'android.permission.FOREGROUND_SERVICE',
        // Bắt buộc từ Android 14 (API 34): phải khai báo *loại* foreground service.
        // VpnService dùng type `specialUse` (kèm property giải trình trong manifest).
        'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
        // Android 13+: hiện notification của foreground service cần quyền này.
        'android.permission.POST_NOTIFICATIONS',
        // Tự bật lại VPN sau khi reboot (tùy chọn người dùng bật trong Settings).
        'android.permission.RECEIVE_BOOT_COMPLETED',
        // Xin miễn tối ưu pin để VPN không bị hệ thống kill.
        'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
      ],
    },

    web: {
      favicon: './assets/favicon.png',
      bundler: 'metro',
      output: 'static',
    },

    plugins: [
      'expo-router',
      'expo-font',
      [
        'expo-build-properties',
        {
          android: {
            // Bump lên API 36 để tương thích với các thư viện AndroidX mới trong Expo SDK 57 (androidx.browser:1.9.0, androidx.core:1.18.0)
            compileSdkVersion: 36,
            targetSdkVersion: 36,
            buildToolsVersion: '36.0.0',
            minSdkVersion: 26,
            // MMKV v4 (Nitro) cần C++20.
            extraMavenRepos: [],
          },
          ios: {
            // Network Extension (NEPacketTunnelProvider) + Network.framework
            // yêu cầu tối thiểu iOS 16.4 khi build bằng SDK mới.
            deploymentTarget: '16.4',
            useFrameworks: 'static',
          },
        },
      ],
      './plugins/withVpnConfig',
      './plugins/withVpnConfigIos',
    ],

    extra: {
      // JS đọc lại các giá trị này qua expo-constants (xem lib/config.ts).
      appGroupId: IOS_APP_GROUP_ID,
      tunnelBundleId: IOS_TUNNEL_BUNDLE_ID,
      tunnelIpv4Address: TUNNEL_IPV4_ADDRESS,
      tunnelDnsAddress: TUNNEL_DNS_ADDRESS,
      appVariant: process.env.APP_VARIANT ?? 'development',
      eas: {
        projectId: '00000000-0000-0000-0000-000000000000',
      },
    },
  };
};
