import * as fs from 'fs';
import * as path from 'path';

import {
  EXTENSION_SWIFT_FILES,
  SHARED_SWIFT_FILES,
  buildAppEntitlements,
  buildExtensionEntitlements,
  buildExtensionInfoPlist,
  swiftSourceDirs,
  tunnelBundleIdentifier,
  type ExtensionContext,
} from '@/plugins/ios/extensionTemplates';
import { EXTENSION_TARGET_NAME, addExtensionTarget, applyAppEntitlements, applyAppInfoPlist } from '@/plugins/withVpnConfigIos';

/**
 * Test cho Config Plugin iOS.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO TEST NÀY QUAN TRỌNG HƠN BẢN ANDROID
 * ═══════════════════════════════════════════════════════════════════════════
 * Trên Android, một khai báo sai trong manifest thường làm build thất bại — lỗi ồn ào,
 * biết ngay. Trên iOS thì khác hẳn: các lỗi dưới đây đều IM LẶNG:
 *
 *   - Sai `NSExtensionPointIdentifier`  -> iOS không gọi `startTunnel`, không log gì.
 *   - Sai `NSExtensionPrincipalClass`   -> tìm không thấy class, extension không chạy.
 *   - Thiếu App Group ở MỘT trong hai target -> extension chạy với danh sách RỖNG.
 *   - Thiếu `GENERATE_INFOPLIST_FILE = NO`   -> Info.plist ta viết bị Xcode bỏ qua.
 *
 * Triệu chứng bên ngoài của cả bốn lỗi đều giống nhau: "VPN bật nhưng không chặn gì".
 * Không có cách nào phân biệt chúng nếu không kiểm tra cấu hình. Vì vậy test ở đây
 * không kiểm tra "code chạy được" mà kiểm tra ĐÚNG TỪNG GIÁ TRỊ SỐNG CÒN.
 *
 * Phần không test được ở đây (thao tác trên project.pbxproj thật) được kiểm bằng một
 * đối tượng Xcode giả — đủ để bắt lỗi logic, không đủ để thay thế việc chạy
 * `npx expo prebuild -p ios` trên macOS.
 */

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function testContext(overrides: Partial<ExtensionContext> = {}): ExtensionContext {
  return {
    targetName: EXTENSION_TARGET_NAME,
    bundleIdentifier: 'com.domainblocker.app.tunnel',
    appGroupId: 'group.com.domainblocker.shared',
    tunnelDnsAddress: '10.111.222.2',
    principalClass: 'PacketTunnelProvider',
    ...overrides,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. Info.plist của extension
// ═════════════════════════════════════════════════════════════════════════════

describe('buildExtensionInfoPlist — các khoá sống còn', () => {
  it('khai báo đúng extension point của Packet Tunnel Provider', () => {
    const plist = buildExtensionInfoPlist(testContext());

    // Sai giá trị này (ví dụ dùng '...dns-proxy') là extension không bao giờ được gọi.
    expect(plist).toMatch(
      /<key>NSExtensionPointIdentifier<\/key>\s*<string>com\.apple\.networkextension\.packet-tunnel<\/string>/,
    );
  });

  it('dùng $(PRODUCT_MODULE_NAME) cho principal class, không hardcode tên module', () => {
    const plist = buildExtensionInfoPlist(testContext({ principalClass: 'PacketTunnelProvider' }));

    // Dùng biến của Xcode để khi đổi tên product, giá trị này tự đúng theo.
    expect(plist).toMatch(
      /<key>NSExtensionPrincipalClass<\/key>\s*<string>\$\(PRODUCT_MODULE_NAME\)\.PacketTunnelProvider<\/string>/,
    );
  });

  it('có CFBundlePackageType = XPC! (bắt buộc với mọi extension)', () => {
    const plist = buildExtensionInfoPlist(testContext());
    expect(plist).toMatch(/<key>CFBundlePackageType<\/key>\s*<string>XPC!<\/string>/);
  });

  it('nhúng App Group id để Swift đọc lúc chạy (một nguồn sự thật)', () => {
    const plist = buildExtensionInfoPlist(testContext({ appGroupId: 'group.test.shared' }));

    // Giá trị này phải khớp với entitlements. Nhúng vào Info.plist để Swift không phải
    // hardcode — xem PacketTunnelProvider.resolveAppGroupId().
    expect(plist).toMatch(
      /<key>DomainBlockerAppGroupId<\/key>\s*<string>group\.test\.shared<\/string>/,
    );
  });

  it('nhúng địa chỉ DNS ảo của tunnel', () => {
    const plist = buildExtensionInfoPlist(testContext({ tunnelDnsAddress: '10.111.222.2' }));

    expect(plist).toMatch(
      /<key>DomainBlockerTunnelDnsAddress<\/key>\s*<string>10\.111\.222\.2<\/string>/,
    );
  });

  it('là XML plist hợp lệ về mặt cấu trúc', () => {
    const plist = buildExtensionInfoPlist(testContext());

    expect(plist.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(plist).toContain('<!DOCTYPE plist PUBLIC');
    // Số thẻ mở và đóng phải cân nhau, nếu không Xcode từ chối đọc file.
    const opens = (plist.match(/<dict>/g) ?? []).length;
    const closes = (plist.match(/<\/dict>/g) ?? []).length;
    expect(opens).toBe(closes);
    expect(opens).toBeGreaterThanOrEqual(2); // dict gốc + dict NSExtension
  });

  it('dùng $(PRODUCT_BUNDLE_IDENTIFIER) thay vì viết cứng bundle id', () => {
    const plist = buildExtensionInfoPlist(testContext());
    expect(plist).toMatch(
      /<key>CFBundleIdentifier<\/key>\s*<string>\$\(PRODUCT_BUNDLE_IDENTIFIER\)<\/string>/,
    );
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. Entitlements
// ═════════════════════════════════════════════════════════════════════════════

describe('buildExtensionEntitlements', () => {
  it('xin quyền packet-tunnel-provider', () => {
    const entitlements = buildExtensionEntitlements(testContext());
    expect(entitlements).toMatch(
      /<key>com\.apple\.developer\.networking\.networkextension<\/key>\s*<array>\s*<string>packet-tunnel-provider<\/string>/,
    );
  });

  it('khai báo App Group trùng với giá trị truyền vào', () => {
    const entitlements = buildExtensionEntitlements(testContext({ appGroupId: 'group.abc.xyz' }));
    expect(entitlements).toMatch(
      /<key>com\.apple\.security\.application-groups<\/key>\s*<array>\s*<string>group\.abc\.xyz<\/string>/,
    );
  });
});

describe('buildAppEntitlements', () => {
  it('app chính cũng cần application-groups để ghi danh sách chặn', () => {
    const entitlements = buildAppEntitlements('group.com.domainblocker.shared');
    expect(entitlements).toContain('com.apple.security.application-groups');
    expect(entitlements).toContain('group.com.domainblocker.shared');
  });

  it('app chính cũng khai báo networkextension để tránh NEVPNErrorDomain error 1', () => {
    // Không bắt buộc về mặt kỹ thuật, nhưng nhiều cấu hình thiếu khoá này và thất bại
    // với thông báo lỗi rất khó đoán khi gọi saveToPreferences().
    const entitlements = buildAppEntitlements('group.com.domainblocker.shared');
    expect(entitlements).toContain('com.apple.developer.networking.networkextension');
    expect(entitlements).toContain('packet-tunnel-provider');
  });

  it('App Group của app chính và extension phải GIỐNG NHAU', () => {
    // Đây là bất biến quan trọng nhất của toàn bộ kiến trúc iOS. Lệch nhau ở đây nghĩa là
    // extension đọc được vùng dữ liệu rỗng -> VPN bật mà không chặn gì, không có log lỗi.
    const context = testContext({ appGroupId: 'group.consistency.check' });
    const extensionEntitlements = buildExtensionEntitlements(context);
    const appEntitlements = buildAppEntitlements(context.appGroupId);

    expect(extensionEntitlements).toContain(context.appGroupId);
    expect(appEntitlements).toContain(context.appGroupId);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. applyAppEntitlements — hàm thuần, sửa tại chỗ
// ═════════════════════════════════════════════════════════════════════════════

describe('applyAppEntitlements', () => {
  it('thêm cả hai khoá vào object rỗng', () => {
    const entitlements: Record<string, unknown> = {};
    const result = applyAppEntitlements(entitlements, 'group.x.y');

    expect(result).toEqual({ networkExtensionAdded: true, appGroupAdded: true });
    expect(entitlements['com.apple.developer.networking.networkextension']).toEqual([
      'packet-tunnel-provider',
    ]);
    expect(entitlements['com.apple.security.application-groups']).toEqual(['group.x.y']);
  });

  it('idempotent — chạy lần hai không thêm gì', () => {
    // prebuild có thể chạy lại nhiều lần. Nếu không idempotent, mảng sẽ phình ra
    // với các phần tử trùng và Xcode có thể từ chối entitlements.
    const entitlements: Record<string, unknown> = {};
    applyAppEntitlements(entitlements, 'group.x.y');
    const second = applyAppEntitlements(entitlements, 'group.x.y');

    expect(second).toEqual({ networkExtensionAdded: false, appGroupAdded: false });
    expect(entitlements['com.apple.developer.networking.networkextension']).toEqual([
      'packet-tunnel-provider',
    ]);
    expect(entitlements['com.apple.security.application-groups']).toEqual(['group.x.y']);
  });

  it('giữ nguyên entitlement của plugin khác', () => {
    // Ví dụ một plugin khác đã thêm 'app-proxy-provider'. Ghi đè mảng sẽ âm thầm
    // vô hiệu hoá plugin đó.
    const entitlements: Record<string, unknown> = {
      'com.apple.developer.networking.networkextension': ['app-proxy-provider'],
      'com.apple.security.application-groups': ['group.other.plugin'],
      'aps-environment': 'production',
    };

    const result = applyAppEntitlements(entitlements, 'group.x.y');

    expect(result).toEqual({ networkExtensionAdded: true, appGroupAdded: true });
    expect(entitlements['com.apple.developer.networking.networkextension']).toEqual([
      'app-proxy-provider',
      'packet-tunnel-provider',
    ]);
    expect(entitlements['com.apple.security.application-groups']).toEqual([
      'group.other.plugin',
      'group.x.y',
    ]);
    // Khoá không liên quan không được đụng tới.
    expect(entitlements['aps-environment']).toBe('production');
  });

  it('bỏ qua khi giá trị đã tồn tại nhưng mảng có phần tử khác', () => {
    const entitlements: Record<string, unknown> = {
      'com.apple.developer.networking.networkextension': ['packet-tunnel-provider'],
      'com.apple.security.application-groups': ['group.x.y'],
    };

    const result = applyAppEntitlements(entitlements, 'group.x.y');
    expect(result).toEqual({ networkExtensionAdded: false, appGroupAdded: false });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 3b. applyAppInfoPlist — cấu hình dùng chung cho cả app chính
// ═════════════════════════════════════════════════════════════════════════════

describe('applyAppInfoPlist', () => {
  const config = { appGroupId: 'group.x.y', tunnelDnsAddress: '10.111.222.2' };

  it('ghi cả hai khoá vào Info.plist của app chính', () => {
    // App chính cũng cần App Group id: nó phải ghi danh sách chặn vào ĐÚNG vùng mà
    // extension sẽ đọc. Nếu chỉ extension có khoá này còn app chính viết cứng trong
    // Swift, ta có hai nguồn có thể lệch — và lệch ở đây là lỗi im lặng.
    const plist: Record<string, unknown> = {};
    const result = applyAppInfoPlist(plist, config);

    expect(result).toEqual({ appGroupIdWritten: true, tunnelDnsAddressWritten: true });
    expect(plist['DomainBlockerAppGroupId']).toBe('group.x.y');
    expect(plist['DomainBlockerTunnelDnsAddress']).toBe('10.111.222.2');
  });

  it('idempotent — chạy lại báo không ghi gì', () => {
    const plist: Record<string, unknown> = {};
    applyAppInfoPlist(plist, config);
    const second = applyAppInfoPlist(plist, config);

    expect(second).toEqual({ appGroupIdWritten: false, tunnelDnsAddressWritten: false });
  });

  it('cập nhật khi giá trị đổi', () => {
    const plist: Record<string, unknown> = {};
    applyAppInfoPlist(plist, config);
    const result = applyAppInfoPlist(plist, { ...config, appGroupId: 'group.moi' });

    expect(result.appGroupIdWritten).toBe(true);
    expect(plist['DomainBlockerAppGroupId']).toBe('group.moi');
  });

  it('không xoá các khoá khác của Info.plist', () => {
    const plist: Record<string, unknown> = { CFBundleDisplayName: 'Chặn domain' };
    applyAppInfoPlist(plist, config);

    expect(plist['CFBundleDisplayName']).toBe('Chặn domain');
  });

  it('dùng CÙNG tên khoá với extension (một hợp đồng cho cả hai phía)', () => {
    // Swift ở cả hai target đọc bằng cùng một tên khoá. Lệch tên nghĩa là một phía
    // rơi về giá trị dự phòng — và giá trị dự phòng lệch với cấu hình thật thì
    // extension đọc App Group rỗng.
    const plist: Record<string, unknown> = {};
    applyAppInfoPlist(plist, config);

    const extensionPlist = buildExtensionInfoPlist(testContext({ appGroupId: 'group.x.y' }));

    for (const key of Object.keys(plist)) {
      expect(extensionPlist).toContain(`<key>${key}</key>`);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. Đường dẫn & tên
// ═════════════════════════════════════════════════════════════════════════════

describe('swiftSourceDirs & tunnelBundleIdentifier', () => {
  it('trỏ tới hai thư mục nguồn tách biệt', () => {
    const dirs = swiftSourceDirs('/repo');

    expect(dirs.shared).toBe('/repo/modules/domain-blocker/ios/shared');
    expect(dirs.extension).toBe('/repo/modules/domain-blocker/ios/extension');
    expect(dirs.shared).not.toBe(dirs.extension);
  });

  it('sinh bundle id của extension từ bundle id của app', () => {
    expect(tunnelBundleIdentifier('com.domainblocker.app')).toBe('com.domainblocker.app.tunnel');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 5. Danh sách file Swift phải khớp THỰC TẾ trên đĩa
// ═════════════════════════════════════════════════════════════════════════════

describe('danh sách file Swift', () => {
  /**
   * Test này bắt một loại lỗi rất cụ thể: danh sách hằng số trong plugin bị lệch với
   * các file thật trong repo.
   *
   * Hậu quả nếu lệch: `withExtensionFiles` chỉ `console.warn` rồi bỏ qua file thiếu.
   * Prebuild vẫn "thành công". Lỗi chỉ lộ ra khi build trên Xcode với thông báo
   * "cannot find type 'DomainMatcher' in scope" — sau vài phút chờ build, trên một
   * máy khác, bởi một người khác. Test ở đây biến lỗi đó thành thất bại tức thời.
   */
  const dirs = swiftSourceDirs(PROJECT_ROOT);

  it.each([...SHARED_SWIFT_FILES])('file shared "%s" tồn tại trên đĩa', (file) => {
    expect(fs.existsSync(path.join(dirs.shared, file))).toBe(true);
  });

  it.each([...EXTENSION_SWIFT_FILES])('file extension "%s" tồn tại trên đĩa', (file) => {
    expect(fs.existsSync(path.join(dirs.extension, file))).toBe(true);
  });

  it('không file nào nằm ở cả hai nhóm (tránh khai báo trùng khi build)', () => {
    const shared = new Set<string>(SHARED_SWIFT_FILES);
    const overlap = EXTENSION_SWIFT_FILES.filter((file) => shared.has(file));
    expect(overlap).toEqual([]);
  });

  it('file dùng chung không import NetworkExtension (để app chính compile được)', () => {
    // Nếu một file trong `shared/` import NetworkExtension, nó vẫn compile được vào
    // extension nhưng sẽ kéo framework nặng vào app chính, và quan trọng hơn: nó ngụ ý
    // logic dùng chung đang phụ thuộc nền tảng — điều cần tránh.
    for (const file of SHARED_SWIFT_FILES) {
      const source = fs.readFileSync(path.join(dirs.shared, file), 'utf8');
      expect(source).not.toContain('import NetworkExtension');
      expect(source).not.toContain('import Network');
    }
  });

  it('extension có đúng class principal mà Info.plist trỏ tới', () => {
    // NSExtensionPrincipalClass = $(PRODUCT_MODULE_NAME).PacketTunnelProvider.
    // Nếu class bị đổi tên mà quên sửa một trong hai phía, iOS IM LẶNG không khởi động
    // extension — không exception, không log. Test này là lưới duy nhất bắt được.
    const source = fs.readFileSync(path.join(dirs.extension, 'PacketTunnelProvider.swift'), 'utf8');
    expect(source).toContain('class PacketTunnelProvider: NEPacketTunnelProvider');

    const plist = buildExtensionInfoPlist(testContext());
    expect(plist).toContain('.PacketTunnelProvider<');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 6. addExtensionTarget — dùng đối tượng Xcode GIẢ
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Xcode project giả, chỉ mô phỏng đúng những gì `addExtensionTarget` chạm tới.
 *
 * Đủ để bắt: lỗi idempotency, build settings không được áp, dependency không được thêm,
 * và quan trọng nhất — ném ngoại lệ ra ngoài làm hỏng cả prebuild.
 */
class FakeXcodeProject {
  readonly nativeTargets: Record<string, { name?: string; productType?: string }> = {
    APP_TARGET_UUID: { name: 'domainblocker', productType: 'com.apple.product-type.application' },
  };

  readonly configurationLists: Record<
    string,
    { buildConfigurations?: { value: string }[] }
  > = {
    APP_CFG_LIST: { buildConfigurations: [{ value: 'APP_DEBUG' }, { value: 'APP_RELEASE' }] },
  };

  readonly buildConfigurations: Record<
    string,
    { buildSettings?: Record<string, string>; name?: string }
  > = {
    APP_DEBUG: { buildSettings: { PRODUCT_NAME: 'domainblocker' }, name: 'Debug' },
    APP_RELEASE: { buildSettings: { PRODUCT_NAME: 'domainblocker' }, name: 'Release' },
  };

  readonly buildPhases: { targetUuid: string; type: string; comment: string }[] = [];
  readonly dependencies: { target: string; dependencies: string[] }[] = [];

  /** Cho test mô phỏng lỗi của thư viện xcode. */
  constructor(private readonly failOnAddTarget = false) {}

  pbxNativeTargetSection() {
    return this.nativeTargets;
  }

  pbxXCConfigurationList() {
    return this.configurationLists;
  }

  pbxXCBuildConfigurationSection() {
    return this.buildConfigurations;
  }

  addTarget(name: string, _type: string, _subfolder: string, _bundleId: string) {
    if (this.failOnAddTarget) {
      throw new Error('thư viện xcode từ chối');
    }

    const uuid = 'EXT_TARGET_UUID';
    this.nativeTargets[uuid] = {
      name,
      productType: 'com.apple.product-type.app-extension',
    };
    this.configurationLists['EXT_CFG_LIST'] = {
      buildConfigurations: [{ value: 'EXT_DEBUG' }, { value: 'EXT_RELEASE' }],
    };
    this.buildConfigurations['EXT_DEBUG'] = { buildSettings: {}, name: 'Debug' };
    this.buildConfigurations['EXT_RELEASE'] = { buildSettings: {}, name: 'Release' };

    return { uuid, pbxNativeTarget: { buildConfigurationList: 'EXT_CFG_LIST' } };
  }

  addBuildPhase(_paths: string[], type: string, comment: string, targetUuid: string) {
    this.buildPhases.push({ targetUuid, type, comment });
    return true;
  }

  addTargetDependency(target: string, dependencies: string[]) {
    this.dependencies.push({ target, dependencies });
    return true;
  }

  addBuildProperty() {
    return true;
  }
}

describe('addExtensionTarget', () => {
  const params = { targetName: EXTENSION_TARGET_NAME, bundleIdentifier: 'com.domainblocker.app.tunnel' };

  it('thêm target và trả về uuid', () => {
    const project = new FakeXcodeProject();
    const uuid = addExtensionTarget(project as never, params);

    expect(uuid).toBe('EXT_TARGET_UUID');
    expect(project.nativeTargets['EXT_TARGET_UUID']?.name).toBe(EXTENSION_TARGET_NAME);
  });

  it('tạo đủ ba build phase tối thiểu', () => {
    const project = new FakeXcodeProject();
    addExtensionTarget(project as never, params);

    const types = project.buildPhases.map((phase) => phase.type).sort();
    expect(types).toEqual(['PBXFrameworksBuildPhase', 'PBXResourcesBuildPhase', 'PBXSourcesBuildPhase']);
    // Tất cả phase phải gắn vào target MỚI, không phải target app.
    expect(new Set(project.buildPhases.map((phase) => phase.targetUuid))).toEqual(
      new Set(['EXT_TARGET_UUID']),
    );
  });

  it('idempotent — chạy lại không tạo target thứ hai', () => {
    // prebuild chạy lại là chuyện thường. Không idempotent thì project.pbxproj sẽ có
    // nhiều target trùng tên và Xcode báo lỗi khó hiểu.
    const project = new FakeXcodeProject();
    addExtensionTarget(project as never, params);
    const second = addExtensionTarget(project as never, params);

    expect(second).toBeNull();
    const extensionTargets = Object.values(project.nativeTargets).filter(
      (entry) => entry.name === EXTENSION_TARGET_NAME,
    );
    expect(extensionTargets).toHaveLength(1);
  });

  it('áp build settings sống còn cho extension', () => {
    const project = new FakeXcodeProject();
    addExtensionTarget(project as never, params);

    for (const configName of ['EXT_DEBUG', 'EXT_RELEASE']) {
      const settings = project.buildConfigurations[configName]?.buildSettings ?? {};

      // Bắt buộc: Xcode 13+ mặc định TỰ SINH Info.plist. Để mặc định thì file ta viết
      // bị bỏ qua, extension thiếu NSExtensionPointIdentifier và iOS im lặng không chạy.
      expect(settings['GENERATE_INFOPLIST_FILE']).toBe('NO');
      expect(settings['INFOPLIST_FILE']).toBe(`${EXTENSION_TARGET_NAME}/Info.plist`);
      expect(settings['CODE_SIGN_ENTITLEMENTS']).toBe(
        `${EXTENSION_TARGET_NAME}/${EXTENSION_TARGET_NAME}.entitlements`,
      );
      expect(settings['PRODUCT_BUNDLE_IDENTIFIER']).toBe('com.domainblocker.app.tunnel');
      expect(settings['IPHONEOS_DEPLOYMENT_TARGET']).toBe('16.4');
      expect(settings['SKIP_INSTALL']).toBe('YES');
    }
  });

  it('KHÔNG đụng vào build settings của target app chính', () => {
    // Đây là lý do không dùng `addBuildProperty`: hàm đó áp cho mọi configuration khớp
    // tên, có thể vô tình ghi đè cấu hình của app chính.
    const project = new FakeXcodeProject();
    addExtensionTarget(project as never, params);

    expect(project.buildConfigurations['APP_DEBUG']?.buildSettings).toEqual({
      PRODUCT_NAME: 'domainblocker',
    });
    expect(project.buildConfigurations['APP_RELEASE']?.buildSettings).toEqual({
      PRODUCT_NAME: 'domainblocker',
    });
  });

  it('thêm extension làm dependency của app chính', () => {
    const project = new FakeXcodeProject();
    addExtensionTarget(project as never, params);

    expect(project.dependencies).toEqual([
      { target: 'APP_TARGET_UUID', dependencies: ['EXT_TARGET_UUID'] },
    ]);
  });

  it('nuốt lỗi và trả null thay vì làm sập prebuild', () => {
    // Một lỗi ở bước này KHÔNG được làm hỏng cả prebuild: người dùng vẫn cần thư mục
    // `ios/` được sinh ra để thêm target bằng tay theo docs/ios-extension-setup.md.
    const project = new FakeXcodeProject(true);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    let result: string | null = 'chưa gọi';
    expect(() => {
      result = addExtensionTarget(project as never, params);
    }).not.toThrow();

    expect(result).toBeNull();
    expect(warn).toHaveBeenCalled();
    expect(warn.mock.calls.some((call) => String(call[0]).includes('ios-extension-setup.md'))).toBe(
      true,
    );

    warn.mockRestore();
  });
});
