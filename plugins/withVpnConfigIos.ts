import * as fs from 'fs';
import * as path from 'path';

import {
  IOSConfig,
  withDangerousMod,
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
  type ConfigPlugin,
} from '@expo/config-plugins';

/**
 * ⚠️ ĐUÔI `.ts` Ở CUỐI ĐƯỜNG DẪN LÀ BẮT BUỘC — KHÔNG ĐƯỢC BỎ.
 *
 * Expo nạp config plugin bằng `@expo/require-utils`: nó biên dịch file TS rồi
 * chạy module dưới một **tên file tổng hợp `.js`** (`withVpnConfigIos.js`).
 * Hệ quả: mọi `import` tương đối bên trong file này đi qua resolver CJS của Node,
 * và resolver đó chỉ thử `.js` / `.json` / `.node` — **không bao giờ thử `.ts`**.
 *
 * Nên `from './ios/extensionTemplates'` (không đuôi) sẽ chết với:
 *     PluginError: Cannot find module './ios/extensionTemplates'
 * trong khi `tsc --noEmit` và Jest đều báo xanh — vì cả hai đều tự thử `.ts`.
 * Đây là lỗi chỉ lộ ra lúc chạy `expo start` / `expo prebuild`.
 *
 * Viết rõ đuôi `.ts` thì `require.resolve` tìm thấy file thật, và Node 22.18+
 * tự bóc kiểu TypeScript khi nạp. Đi kèm là `allowImportingTsExtensions: true`
 * trong tsconfig.json (hợp lệ vì `noEmit: true`).
 *
 * Cùng lý do: KHÔNG đặt file dùng chung cho plugin ở định dạng mà Node không
 * resolve được nếu không có đuôi. Xem thêm ghi chú trong `plugins/ios/`.
 */
import {
  EXTENSION_SWIFT_FILES,
  SHARED_SWIFT_FILES,
  buildAppEntitlements,
  buildExtensionEntitlements,
  buildExtensionInfoPlist,
  swiftSourceDirs,
  tunnelBundleIdentifier,
  type ExtensionContext,
} from './ios/extensionTemplates.ts';

/**
 * withVpnConfigIos — Config Plugin cho iOS: Network Extension + App Group.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * ⚠️ MỨC ĐỘ TIN CẬY CỦA TỪNG PHẦN — ĐỌC TRƯỚC KHI DÙNG
 * ═══════════════════════════════════════════════════════════════════════════
 * Phần này được viết trên Windows, KHÔNG có Xcode. Cần phân biệt rõ:
 *
 *   ✅ ĐÃ KIỂM CHỨNG (bằng unit test, chạy trên mọi máy):
 *      - Nội dung Info.plist / entitlements của extension
 *      - Giá trị bundle id, App Group, extension point identifier, principal class
 *      - Việc ghi file vào đúng thư mục `ios/`
 *      - Entitlements của app chính
 *
 *   ⚠️ CHƯA KIỂM CHỨNG (cần chạy `npx expo prebuild -p ios` trên macOS):
 *      - Thao tác trên project.pbxproj (thêm target, build settings, embed phase)
 *      Đây là phần duy nhất không thể test ngoài macOS. Xem
 *      `docs/ios-extension-setup.md` để có quy trình thủ công dự phòng.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO iOS KHÓ HƠN ANDROID NHIỀU
 * ═══════════════════════════════════════════════════════════════════════════
 * Android: chỉ cần sửa XML — khai báo service là xong, hệ điều hành lo phần còn lại.
 * iOS: cần thêm một TARGET BUILD riêng (một tiến trình độc lập do hệ thống quản lý),
 *      với bundle id riêng, Info.plist riêng, entitlements riêng, và phải được nhúng
 *      (embed) vào app chính. Không có cách nào làm việc này chỉ bằng sửa file cấu hình.
 */

/** Tên target extension. Phải khớp với tên thư mục sinh ra trong `ios/`. */
const EXTENSION_TARGET_NAME = 'DomainBlockerTunnel';

/**
 * Bật/tắt phần tự động sửa project.pbxproj.
 *
 * Cho phép tắt bằng biến môi trường khi phần tự động gặp trục trặc trên một phiên bản
 * Xcode cụ thể: `DOMAIN_BLOCKER_SKIP_XCODE=1 npx expo prebuild -p ios`.
 * Khi tắt, plugin vẫn sinh đủ file (Info.plist, entitlements, Swift) để làm thủ công.
 */
function shouldAutomateXcode(): boolean {
  return process.env.DOMAIN_BLOCKER_SKIP_XCODE !== '1';
}

/** Lấy bundle id của app, có fallback hợp lý để không làm sập prebuild. */
function resolveAppBundleIdentifier(config: Parameters<ConfigPlugin>[0]): string {
  return (
    IOSConfig.BundleIdentifier.getBundleIdentifier(config) ??
    config.ios?.bundleIdentifier ??
    'com.domainblocker.app'
  );
}

/** Lấy App Group id từ `extra` (khai báo trong app.config.ts). */
function resolveAppGroupId(config: Parameters<ConfigPlugin>[0]): string {
  const extra = (config.extra ?? {}) as { appGroupId?: string };
  return extra.appGroupId ?? 'group.com.domainblocker.shared';
}

/**
 * Lấy địa chỉ DNS ảo của tunnel từ `extra`.
 *
 * Phải khớp với `TUNNEL_DNS_ADDRESS` trong `lib/config.ts` và `VpnConstants.kt`.
 * Extension dùng giá trị này để dựng `NEDNSSettings.servers` — nếu lệch với địa chỉ
 * mà app chính đã ghi vào cấu hình, hệ thống sẽ hỏi DNS ở một địa chỉ không có ai
 * trả lời, và MỌI truy vấn DNS sẽ treo cho tới khi timeout.
 */
function resolveTunnelDnsAddress(config: Parameters<ConfigPlugin>[0]): string {
  const extra = (config.extra ?? {}) as { tunnelDnsAddress?: string };
  return extra.tunnelDnsAddress ?? '10.111.222.2';
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. Entitlements cho APP CHÍNH
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Hàm thuần, test được: thêm entitlement vào object entitlements của app.
 * Tách ra để unit test không phải chạy qua `withEntitlementsPlist`.
 */
export function applyAppEntitlements(
  entitlements: Record<string, unknown>,
  appGroupId: string,
): { networkExtensionAdded: boolean; appGroupAdded: boolean } {
  const result = { networkExtensionAdded: false, appGroupAdded: false };

  const current = entitlements['com.apple.developer.networking.networkextension'];
  if (!Array.isArray(current)) {
    entitlements['com.apple.developer.networking.networkextension'] = ['packet-tunnel-provider'];
    result.networkExtensionAdded = true;
  } else if (!current.includes('packet-tunnel-provider')) {
    // Giữ nguyên các giá trị khác (ví dụ 'app-proxy-provider' do plugin khác thêm).
    current.push('packet-tunnel-provider');
    result.networkExtensionAdded = true;
  }

  const groups = entitlements['com.apple.security.application-groups'];
  if (!Array.isArray(groups)) {
    entitlements['com.apple.security.application-groups'] = [appGroupId];
    result.appGroupAdded = true;
  } else if (!groups.includes(appGroupId)) {
    groups.push(appGroupId);
    result.appGroupAdded = true;
  }

  return result;
}

const withAppEntitlements: ConfigPlugin = (config) => {
  const appGroupId = resolveAppGroupId(config);
  return withEntitlementsPlist(config, (configWithEntitlements) => {
    const result = applyAppEntitlements(
      configWithEntitlements.modResults as unknown as Record<string, unknown>,
      appGroupId,
    );
    console.log(
      `[withVpnConfigIos] entitlements app: networkextension=${result.networkExtensionAdded}, ` +
        `appGroup=${result.appGroupAdded}`,
    );
    return configWithEntitlements;
  });
};

// ═════════════════════════════════════════════════════════════════════════════
// 1b. Cấu hình dùng chung nhúng vào Info.plist của APP CHÍNH
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Hàm thuần, test được: nhúng cấu hình dùng chung vào Info.plist của app chính.
 *
 * VÌ SAO CẦN CẢ HAI PHÍA ĐỀU CÓ KHOÁ NÀY:
 *   Extension đọc App Group id từ Info.plist CỦA NÓ. App chính cũng cần đúng giá trị đó
 *   để ghi danh sách chặn vào cùng một vùng. Nếu app chính viết cứng giá trị trong Swift
 *   còn extension đọc từ Info.plist, ta có hai nguồn có thể lệch nhau — và lệch ở đây
 *   nghĩa là extension đọc được danh sách RỖNG, VPN vẫn hiện "đang bật", không chặn gì.
 *
 *   Nhúng cùng một khoá vào cả hai Info.plist, cả hai phía đọc bằng cùng một hàm, và
 *   giá trị chảy từ MỘT nguồn duy nhất (`app.config.ts` -> plugin).
 */
export function applyAppInfoPlist(
  plist: Record<string, unknown>,
  config: { appGroupId: string; tunnelDnsAddress: string },
): { appGroupIdWritten: boolean; tunnelDnsAddressWritten: boolean } {
  const appGroupIdWritten = plist['DomainBlockerAppGroupId'] !== config.appGroupId;
  const tunnelDnsAddressWritten = plist['DomainBlockerTunnelDnsAddress'] !== config.tunnelDnsAddress;

  plist['DomainBlockerAppGroupId'] = config.appGroupId;
  plist['DomainBlockerTunnelDnsAddress'] = config.tunnelDnsAddress;

  return { appGroupIdWritten, tunnelDnsAddressWritten };
}

const withAppInfoPlist: ConfigPlugin = (config) => {
  return withInfoPlist(config, (configWithPlist) => {
    const result = applyAppInfoPlist(configWithPlist.modResults as Record<string, unknown>, {
      appGroupId: resolveAppGroupId(configWithPlist),
      tunnelDnsAddress: resolveTunnelDnsAddress(configWithPlist),
    });
    console.log(
      `[withVpnConfigIos] Info.plist app chính: appGroup=${result.appGroupIdWritten}, ` +
        `tunnelDns=${result.tunnelDnsAddressWritten}`,
    );
    return configWithPlist;
  });
};

// ═════════════════════════════════════════════════════════════════════════════
// 2. Sinh file cho extension (Info.plist, entitlements, Swift)
// ═════════════════════════════════════════════════════════════════════════════

const withExtensionFiles: ConfigPlugin = (config) => {
  return withDangerousMod(config, [
    'ios',
    async (configWithMod) => {
      const projectRoot = configWithMod.modRequest.projectRoot;
      const platformRoot = configWithMod.modRequest.platformProjectRoot;
      const extensionDir = path.join(platformRoot, EXTENSION_TARGET_NAME);

      const context: ExtensionContext = {
        targetName: EXTENSION_TARGET_NAME,
        bundleIdentifier: tunnelBundleIdentifier(resolveAppBundleIdentifier(configWithMod)),
        appGroupId: resolveAppGroupId(configWithMod),
        tunnelDnsAddress: resolveTunnelDnsAddress(configWithMod),
        principalClass: 'PacketTunnelProvider',
      };

      fs.mkdirSync(extensionDir, { recursive: true });

      // Info.plist và entitlements của extension.
      fs.writeFileSync(
        path.join(extensionDir, 'Info.plist'),
        buildExtensionInfoPlist(context),
        'utf8',
      );
      fs.writeFileSync(
        path.join(extensionDir, `${EXTENSION_TARGET_NAME}.entitlements`),
        buildExtensionEntitlements(context),
        'utf8',
      );

      // Entitlements của app chính — ghi kèm để tham chiếu khi cần cấu hình tay.
      fs.writeFileSync(
        path.join(platformRoot, 'DomainBlockerApp.entitlements'),
        buildAppEntitlements(context.appGroupId),
        'utf8',
      );

      // Sao chép mã nguồn Swift từ module vào thư mục extension.
      // Copy thay vì tham chiếu trực tiếp: Xcode target cần file nằm trong cây
      // thư mục của nó để build được, và cách này tránh phải sửa đường dẫn nhóm.
      const dirs = swiftSourceDirs(projectRoot);
      const copied: string[] = [];
      const missing: string[] = [];

      const copyGroup = (fromDir: string, files: readonly string[]): void => {
        for (const file of files) {
          const from = path.join(fromDir, file);
          if (!fs.existsSync(from)) {
            missing.push(from);
            continue;
          }
          fs.copyFileSync(from, path.join(extensionDir, file));
          copied.push(file);
        }
      };

      // File dùng chung phải có ở CẢ HAI target, nếu không extension sẽ không biết
      // cách chuẩn hoá/so khớp domain và sẽ chặn sai.
      copyGroup(dirs.shared, SHARED_SWIFT_FILES);
      copyGroup(dirs.extension, EXTENSION_SWIFT_FILES);

      const expected = SHARED_SWIFT_FILES.length + EXTENSION_SWIFT_FILES.length;
      if (missing.length > 0) {
        // Cảnh báo rõ ràng: thiếu file Swift thì extension build sẽ lỗi ở Xcode với
        // thông báo khó hiểu ("cannot find type 'DomainMatcher' in scope").
        console.warn(
          `[withVpnConfigIos] THIẾU ${missing.length} file Swift:\n  ${missing.join('\n  ')}`,
        );
      }

      console.log(
        `[withVpnConfigIos] Đã sinh ${EXTENSION_TARGET_NAME}/ (Info.plist, entitlements, ` +
          `${copied.length}/${expected} file Swift).`,
      );

      return configWithMod;
    },
  ]);
};

// ═════════════════════════════════════════════════════════════════════════════
// 3. Thêm target vào project.pbxproj  ⚠️ CHƯA KIỂM CHỨNG TRÊN macOS
// ═════════════════════════════════════════════════════════════════════════════

interface XcodeProjectLike {
  pbxNativeTargetSection(): Record<string, unknown>;
  pbxXCConfigurationList(): Record<string, { buildConfigurations?: { value: string }[] }>;
  pbxXCBuildConfigurationSection(): Record<string, { buildSettings?: Record<string, string>; name?: string }>;
  addTarget(name: string, type: string, subfolder: string, bundleId: string): unknown;
  addBuildPhase(
    filePaths: string[],
    type: string,
    comment: string,
    targetUuid: string,
    options?: unknown,
  ): unknown;
  addTargetDependency(target: string, dependencies: string[]): unknown;
  addBuildProperty(prop: string, value: string, buildName?: string): unknown;
}

/**
 * Cấu hình build cho extension.
 *
 * `GENERATE_INFOPLIST_FILE: NO` rất quan trọng: Xcode 13+ mặc định tự sinh Info.plist,
 * và nếu để mặc định, file Info.plist ta viết sẽ bị bỏ qua — extension sẽ không có
 * `NSExtensionPointIdentifier` và iOS sẽ im lặng không khởi động nó.
 */
function extensionBuildSettings(bundleIdentifier: string, targetName: string): Record<string, string> {
  return {
    PRODUCT_BUNDLE_IDENTIFIER: bundleIdentifier,
    PRODUCT_NAME: '$(TARGET_NAME)',
    INFOPLIST_FILE: `${targetName}/Info.plist`,
    CODE_SIGN_ENTITLEMENTS: `${targetName}/${targetName}.entitlements`,
    GENERATE_INFOPLIST_FILE: 'NO',
    SWIFT_VERSION: '5.0',
    // Network Extension cần iOS 16.4+ khi build bằng SDK mới.
    IPHONEOS_DEPLOYMENT_TARGET: '16.4',
    TARGETED_DEVICE_FAMILY: '1,2',
    SKIP_INSTALL: 'YES',
    MARKETING_VERSION: '1.0.0',
    CURRENT_PROJECT_VERSION: '1',
    SWIFT_EMIT_LOC_STRINGS: 'NO',
    CLANG_ENABLE_MODULES: 'YES',
    ALWAYS_SEARCH_USER_PATHS: 'NO',
    LD_RUNPATH_SEARCH_PATHS: '$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks',
  };
}

/**
 * Thêm extension target vào project.
 *
 * Trả về uuid của target mới, hoặc null nếu không thêm được (đã tồn tại / lỗi).
 * Không ném ngoại lệ: một lỗi ở bước này không được làm hỏng cả prebuild — người dùng
 * vẫn cần `ios/` được sinh ra để làm thủ công theo hướng dẫn.
 */
export function addExtensionTarget(
  project: XcodeProjectLike,
  params: { targetName: string; bundleIdentifier: string },
): string | null {
  const { targetName, bundleIdentifier } = params;

  try {
    // ── Idempotent: đã có target thì bỏ qua (prebuild có thể chạy lại).
    const nativeTargets = project.pbxNativeTargetSection();
    for (const key of Object.keys(nativeTargets)) {
      const entry = nativeTargets[key] as { name?: string } | undefined;
      if (entry?.name === targetName) {
        console.log(`[withVpnConfigIos] Target "${targetName}" đã tồn tại — bỏ qua.`);
        return null;
      }
    }

    const target = project.addTarget(targetName, 'app_extension', targetName, bundleIdentifier) as {
      uuid: string;
      pbxNativeTarget: { buildConfigurationList: string };
    } | null;

    if (!target?.uuid) {
      console.warn('[withVpnConfigIos] addTarget không trả về uuid.');
      return null;
    }

    // ── Ba build phase tối thiểu của một target.
    project.addBuildPhase([], 'PBXSourcesBuildPhase', 'Sources', target.uuid);
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid);
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);

    // ── Build settings: gán trực tiếp vào các configuration của CHÍNH target này.
    //    Không dùng addBuildProperty vì hàm đó áp cho mọi configuration khớp tên,
    //    có thể vô tình sửa cả target của app chính.
    const configurationList = project.pbxXCConfigurationList()[
      target.pbxNativeTarget.buildConfigurationList
    ];
    const buildConfigurations = configurationList?.buildConfigurations ?? [];
    const settingsSection = project.pbxXCBuildConfigurationSection();

    for (const ref of buildConfigurations) {
      const configuration = settingsSection[ref.value];
      if (!configuration) continue;
      configuration.buildSettings = {
        ...(configuration.buildSettings ?? {}),
        ...extensionBuildSettings(bundleIdentifier, targetName),
      };
    }

    // ── Thêm extension như dependency của app chính để Xcode build theo thứ tự đúng.
    const appTarget = findAppTarget(project);
    if (appTarget) {
      try {
        project.addTargetDependency(appTarget, [target.uuid]);
      } catch (error) {
        console.warn(`[withVpnConfigIos] Không thêm được dependency: ${String(error)}`);
      }
    }

    console.log(`[withVpnConfigIos] Đã thêm target "${targetName}" (uuid ${target.uuid}).`);
    return target.uuid;
  } catch (error) {
    console.warn(
      `[withVpnConfigIos] Không tự động thêm được extension target: ${String(error)}\n` +
        `  → Hãy làm theo hướng dẫn thủ công trong docs/ios-extension-setup.md`,
    );
    return null;
  }
}

/** Tìm uuid của target app chính (target đầu tiên không phải extension/test). */
function findAppTarget(project: XcodeProjectLike): string | null {
  const nativeTargets = project.pbxNativeTargetSection();
  for (const key of Object.keys(nativeTargets)) {
    const entry = nativeTargets[key] as
      | { name?: string; productType?: string }
      | undefined;
    if (!entry?.name) continue;
    // Bỏ qua extension và test target.
    if (entry.name === EXTENSION_TARGET_NAME) continue;
    if (entry.productType && /extension|unit-test|ui-testing/.test(entry.productType)) continue;
    return key;
  }
  return null;
}

const withExtensionTarget: ConfigPlugin = (config) => {
  if (!shouldAutomateXcode()) {
    console.log(
      '[withVpnConfigIos] Bỏ qua tự động sửa project.pbxproj (DOMAIN_BLOCKER_SKIP_XCODE=1).\n' +
        '  → Làm theo docs/ios-extension-setup.md để thêm target bằng Xcode.',
    );
    return config;
  }

  const bundleIdentifier = tunnelBundleIdentifier(resolveAppBundleIdentifier(config));

  return withXcodeProject(config, (configWithProject) => {
    addExtensionTarget(configWithProject.modResults as unknown as XcodeProjectLike, {
      targetName: EXTENSION_TARGET_NAME,
      bundleIdentifier,
    });
    return configWithProject;
  });
};

// ═════════════════════════════════════════════════════════════════════════════

export const withVpnConfigIos: ConfigPlugin = (config) => {
  config = withAppEntitlements(config);
  config = withAppInfoPlist(config);
  config = withExtensionFiles(config);
  config = withExtensionTarget(config);
  return config;
};

export default withVpnConfigIos;
export { EXTENSION_TARGET_NAME };
