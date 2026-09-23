/**
 * plugins/ios/extensionTemplates.ts — sinh nội dung file cho Network Extension.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO TÁCH RIÊNG FILE NÀY
 * ═══════════════════════════════════════════════════════════════════════════
 * Phần khó kiểm chứng nhất của config plugin iOS là thao tác trên project.pbxproj —
 * nó cần Xcode và macOS thật. Nhưng phần SINH NỘI DUNG FILE (Info.plist, entitlements)
 * thì thuần tuý: nhận tham số, trả về chuỗi. Tách ra đây để:
 *   - test được trên mọi máy, kể cả Windows
 *   - plugin chính chỉ còn lo việc ghi file và sửa project
 *
 * Nhờ vậy, ngay cả khi không có Mac, ta vẫn bảo đảm được các giá trị sống còn:
 * bundle id, App Group, extension point identifier, principal class.
 */

export interface ExtensionContext {
  /** Tên target, ví dụ "DomainBlockerTunnel". */
  targetName: string;
  /** Bundle id của extension, ví dụ "com.domainblocker.app.tunnel". */
  bundleIdentifier: string;
  /** App Group dùng chung giữa app chính và extension. */
  appGroupId: string;
  /** IP ảo của DNS proxy trong tunnel — extension cần để dựng network settings. */
  tunnelDnsAddress: string;
  /** Tên class gốc của extension trong Swift. */
  principalClass: string;
}

/**
 * Info.plist của Network Extension.
 *
 * BA KHOÁ BẮT BUỘC — sai một khoá là extension không bao giờ chạy, và iOS KHÔNG
 * báo lỗi rõ ràng (chỉ im lặng không khởi động):
 *
 *  - NSExtensionPointIdentifier = com.apple.networkextension.packet-tunnel
 *    Khai báo đây là Packet Tunnel Provider. Dùng sai identifier (ví dụ
 *    `...dns-proxy`) sẽ khiến iOS không gọi `startTunnel`.
 *
 *  - NSExtensionPrincipalClass = $(PRODUCT_MODULE_NAME).PacketTunnelProvider
 *    Dùng biến $(PRODUCT_MODULE_NAME) thay vì hardcode tên module: khi Xcode đổi
 *    tên product, giá trị này tự đúng theo.
 *
 *  - CFBundlePackageType = XPC!
 *    Bắt buộc với mọi extension. Thiếu nó, iOS coi bundle là app và từ chối tải.
 *
 * HAI KHOÁ RIÊNG CỦA APP (không phải chuẩn của Apple):
 *
 *  - DomainBlockerAppGroupId
 *  - DomainBlockerTunnelDnsAddress
 *
 *    Vì sao nhét vào Info.plist thay vì hardcode trong Swift: App Group id phải khớp
 *    TUYỆT ĐỐI giữa entitlements và mã nguồn. Nếu viết cứng ở hai nơi, một lần đổi tên
 *    là đủ để sinh ra lỗi im lặng nguy hiểm nhất của kiến trúc này (extension chạy với
 *    danh sách chặn rỗng). Ở đây giá trị chảy từ MỘT nguồn duy nhất là `app.config.ts`
 *    -> plugin -> Info.plist -> Swift đọc lúc chạy. Xem `PacketTunnelProvider.resolveAppGroupId()`.
 */
export function buildExtensionInfoPlist(context: ExtensionContext): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleDevelopmentRegion</key>
	<string>$(DEVELOPMENT_LANGUAGE)</string>
	<key>CFBundleDisplayName</key>
	<string>${context.targetName}</string>
	<key>CFBundleExecutable</key>
	<string>$(EXECUTABLE_NAME)</string>
	<key>CFBundleIdentifier</key>
	<string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
	<key>CFBundleInfoDictionaryVersion</key>
	<string>6.0</string>
	<key>CFBundleName</key>
	<string>$(PRODUCT_NAME)</string>
	<key>CFBundlePackageType</key>
	<string>XPC!</string>
	<key>CFBundleShortVersionString</key>
	<string>1.0.0</string>
	<key>CFBundleVersion</key>
	<string>1</string>
	<key>DomainBlockerAppGroupId</key>
	<string>${context.appGroupId}</string>
	<key>DomainBlockerTunnelDnsAddress</key>
	<string>${context.tunnelDnsAddress}</string>
	<key>NSExtension</key>
	<dict>
		<key>NSExtensionPointIdentifier</key>
		<string>com.apple.networkextension.packet-tunnel</string>
		<key>NSExtensionPrincipalClass</key>
		<string>$(PRODUCT_MODULE_NAME).${context.principalClass}</string>
	</dict>
</dict>
</plist>
`;
}

/**
 * Entitlements của extension.
 *
 * Entitlement Network Extension phải xin qua Apple Developer Portal (không tự động
 * được duyệt). Đây là lý do kế hoạch dự án khuyến nghị xin SỚM, trước khi code xong.
 *
 * App Group phải được khai báo ở CẢ HAI phía (app chính và extension) với CÙNG giá trị.
 * Nếu chỉ một bên có, `UserDefaults(suiteName:)` sẽ trả về nil trong extension —
 * và extension sẽ chạy với danh sách chặn RỖNG, tức là không chặn gì cả.
 */
export function buildExtensionEntitlements(context: ExtensionContext): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.developer.networking.networkextension</key>
	<array>
		<string>packet-tunnel-provider</string>
	</array>
	<key>com.apple.security.application-groups</key>
	<array>
		<string>${context.appGroupId}</string>
	</array>
</dict>
</plist>
`;
}

/**
 * Entitlements của APP CHÍNH.
 *
 * App chính KHÔNG cần `networkextension` (nó không tự chạy extension), nhưng cần
 * `application-groups` để ghi danh sách chặn vào vùng dữ liệu chung.
 *
 * Vì sao vẫn thêm cả `networkextension` cho app chính: khi gọi
 * `NETunnelProviderManager.saveToPreferences`, iOS kiểm tra entitlement của app.
 * Nhiều cấu hình thiếu khoá này và thất bại với lỗi khó hiểu
 * ("The operation couldn't be completed. (NEVPNErrorDomain error 1.)").
 * Khai báo thừa ở đây là vô hại và giúp tránh hẳn lớp lỗi đó.
 */
export function buildAppEntitlements(appGroupId: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.developer.networking.networkextension</key>
	<array>
		<string>packet-tunnel-provider</string>
	</array>
	<key>com.apple.security.application-groups</key>
	<array>
		<string>${appGroupId}</string>
	</array>
</dict>
</plist>
`;
}

/**
 * Mã nguồn Swift được chia làm hai nhóm theo TARGET BIÊN DỊCH:
 *
 *  - `shared/`   : compile vào CẢ HAI target (app chính qua podspec, extension qua bản sao).
 *                  Đây là logic phải giống nhau tuyệt đối ở hai phía: chuẩn hoá domain,
 *                  so khớp rule, khoá lưu trữ chung.
 *
 *  - `extension/`: CHỈ compile vào extension target. Chứa NEPacketTunnelProvider và
 *                  DNS proxy. Không được đưa vào app chính — app chính không có quyền
 *                  đọc `packetFlow`, và việc subclass NEPacketTunnelProvider trong app
 *                  chính chỉ tổ làm phình binary.
 */
export const SHARED_SWIFT_FILES = [
  'VpnConstants.swift',
  'DomainNormalizer.swift',
  'DomainMatcher.swift',
  'SharedBlocklist.swift',
] as const;

export const EXTENSION_SWIFT_FILES = [
  'PacketTunnelProvider.swift',
  'DnsProxyEngine.swift',
  'DnsMessage.swift',
  'IpUdpPacket.swift',
] as const;

/** Đường dẫn các thư mục nguồn Swift trong repo. */
export function swiftSourceDirs(projectRoot: string): { shared: string; extension: string } {
  const base = `${projectRoot}/modules/domain-blocker/ios`;
  return {
    shared: `${base}/shared`,
    extension: `${base}/extension`,
  };
}

/** Sinh bundle id của extension từ bundle id của app. */
export function tunnelBundleIdentifier(appBundleIdentifier: string): string {
  return `${appBundleIdentifier}.tunnel`;
}
