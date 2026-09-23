import {
  REQUIRED_PERMISSIONS,
  SPECIAL_USE_SUBTYPE,
  VPN_SERVICE_NAME,
  BOOT_RECEIVER_NAME,
  applyVpnManifestChanges,
} from '@/plugins/withVpnConfig';

/**
 * Test cho Config Plugin Android.
 *
 * VÌ SAO TEST ĐƯỢC MÀ KHÔNG CẦN ANDROID SDK:
 *   Toàn bộ logic nằm trong hàm thuần `applyVpnManifestChanges`, nhận một object
 *   manifest và sửa tại chỗ. Test chỉ cần dựng object đó bằng tay.
 *
 * Đây là điểm quan trọng: lỗi trong config plugin thường chỉ lộ ra ở bước prebuild
 * cuối cùng, sau vài phút build — đúng lúc khó gỡ nhất. Test ở đây bắt được:
 *   - thiếu quyền
 *   - chạy hai lần sinh ra phần tử trùng (prebuild hay chạy lại)
 *   - quên property `specialUse` (khiến Android 14 chặn foreground service)
 */

/** Manifest tối thiểu giống những gì Expo CLI đưa vào plugin. */
function emptyManifest(): Parameters<typeof applyVpnManifestChanges>[0] {
  return {
    manifest: {
      application: [{}],
    },
  };
}

function permissionNames(manifest: ReturnType<typeof emptyManifest>): string[] {
  return (manifest.manifest['uses-permission'] ?? []).map((n) => n.$['android:name'] ?? '');
}

function findService(manifest: ReturnType<typeof emptyManifest>) {
  return (manifest.manifest.application?.[0]?.service ?? []).find(
    (n) => n.$['android:name'] === VPN_SERVICE_NAME,
  );
}

function findReceiver(manifest: ReturnType<typeof emptyManifest>) {
  return (manifest.manifest.application?.[0]?.receiver ?? []).find(
    (n) => n.$['android:name'] === BOOT_RECEIVER_NAME,
  );
}

describe('applyVpnManifestChanges — quyền', () => {
  it('thêm toàn bộ quyền cần thiết', () => {
    const manifest = emptyManifest();
    const result = applyVpnManifestChanges(manifest);

    expect(result.permissionsAdded).toEqual([...REQUIRED_PERMISSIONS]);

    const names = permissionNames(manifest);
    for (const permission of REQUIRED_PERMISSIONS) {
      expect(names).toContain(permission);
    }
  });

  it('bao gồm các quyền sống còn của một VPN app', () => {
    const names = [...REQUIRED_PERMISSIONS] as string[];
    // Thiếu bất kỳ quyền nào dưới đây thì app chặn không hoạt động hoặc bị hệ thống kill.
    expect(names).toContain('android.permission.FOREGROUND_SERVICE');
    expect(names).toContain('android.permission.FOREGROUND_SERVICE_SPECIAL_USE');
    expect(names).toContain('android.permission.POST_NOTIFICATIONS');
    expect(names).toContain('android.permission.RECEIVE_BOOT_COMPLETED');
    expect(names).toContain('android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS');
  });

  it('không thêm trùng quyền đã có sẵn trong manifest', () => {
    const manifest = emptyManifest();
    manifest.manifest['uses-permission'] = [
      { $: { 'android:name': 'android.permission.INTERNET' } },
    ];

    const result = applyVpnManifestChanges(manifest);

    expect(result.permissionsAdded).not.toContain('android.permission.INTERNET');
    expect(permissionNames(manifest).filter((n) => n === 'android.permission.INTERNET')).toHaveLength(1);
  });
});

describe('applyVpnManifestChanges — VpnService', () => {
  it('tạo service với đầy đủ thuộc tính bắt buộc', () => {
    const manifest = emptyManifest();
    const result = applyVpnManifestChanges(manifest);

    expect(result.serviceCreated).toBe(true);

    const service = findService(manifest);
    expect(service).toBeDefined();
    // Thiếu BIND_VPN_SERVICE thì VpnService không hoạt động — Android ghi log lỗi.
    expect(service?.$['android:permission']).toBe('android.permission.BIND_VPN_SERVICE');
    // Không cho app khác gọi trực tiếp.
    expect(service?.$['android:exported']).toBe('false');
    // Bắt buộc từ Android 14.
    expect(service?.$['android:foregroundServiceType']).toBe('specialUse');
  });

  it('gắn intent-filter đúng action của VpnService', () => {
    const manifest = emptyManifest();
    applyVpnManifestChanges(manifest);

    const service = findService(manifest);
    const intentFilter = service?.['intent-filter'] as
      | { action?: { $: Record<string, string> }[] }[]
      | undefined;

    const actions = (intentFilter ?? []).flatMap((filter) =>
      (filter.action ?? []).map((a) => a.$['android:name']),
    );
    expect(actions).toContain('android.net.VpnService');
  });

  it('thêm property giải trình specialUse (bắt buộc để Play chấp nhận)', () => {
    const manifest = emptyManifest();
    const result = applyVpnManifestChanges(manifest);

    expect(result.propertyAdded).toBe(true);

    const properties = findService(manifest)?.property as
      | { $: Record<string, string> }[]
      | undefined;

    const subtype = properties?.find(
      (p) => p.$['android:name'] === 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
    );
    expect(subtype).toBeDefined();
    expect(subtype?.$['android:value']).toBe(SPECIAL_USE_SUBTYPE);
    // Nội dung giải trình phải cụ thể — Play từ chối mô tả mơ hồ.
    expect(SPECIAL_USE_SUBTYPE.length).toBeGreaterThan(60);
  });
});

describe('applyVpnManifestChanges — BootReceiver', () => {
  it('tạo receiver nhận BOOT_COMPLETED', () => {
    const manifest = emptyManifest();
    const result = applyVpnManifestChanges(manifest);

    expect(result.receiverCreated).toBe(true);

    const receiver = findReceiver(manifest);
    // Broadcast đến từ hệ thống -> bắt buộc exported = true.
    expect(receiver?.$['android:exported']).toBe('true');

    const intentFilter = receiver?.['intent-filter'] as
      | { action?: { $: Record<string, string> }[] }[]
      | undefined;
    const actions = (intentFilter ?? []).flatMap((filter) =>
      (filter.action ?? []).map((a) => a.$['android:name']),
    );

    expect(actions).toContain('android.intent.action.BOOT_COMPLETED');
    expect(actions).toContain('android.intent.action.MY_PACKAGE_REPLACED');
  });
});

describe('applyVpnManifestChanges — tính idempotent', () => {
  it('chạy hai lần cho kết quả giống chạy một lần', () => {
    const manifest = emptyManifest();

    applyVpnManifestChanges(manifest);
    const afterFirst = JSON.stringify(manifest);

    const second = applyVpnManifestChanges(manifest);

    // Lần hai không được thêm gì.
    expect(second.permissionsAdded).toEqual([]);
    expect(second.serviceCreated).toBe(false);
    expect(second.propertyAdded).toBe(false);
    expect(second.receiverCreated).toBe(false);
    expect(JSON.stringify(manifest)).toBe(afterFirst);
  });

  it('chạy ba lần vẫn không sinh phần tử trùng', () => {
    const manifest = emptyManifest();
    applyVpnManifestChanges(manifest);
    applyVpnManifestChanges(manifest);
    applyVpnManifestChanges(manifest);

    expect(permissionNames(manifest)).toHaveLength(REQUIRED_PERMISSIONS.length);
    expect(manifest.manifest.application?.[0]?.service).toHaveLength(1);
    expect(manifest.manifest.application?.[0]?.receiver).toHaveLength(1);
    expect(
      (findService(manifest)?.property as unknown[] | undefined) ?? [],
    ).toHaveLength(1);
  });

  it('bổ sung thuộc tính còn thiếu nhưng KHÔNG ghi đè giá trị đã có', () => {
    const manifest = emptyManifest();
    // Mô phỏng service do người dùng tự khai báo thêm với session tag riêng.
    manifest.manifest.application![0]!.service = [
      {
        $: {
          'android:name': VPN_SERVICE_NAME,
          'android:foregroundServiceType': 'systemExempted',
        },
      },
    ];

    const result = applyVpnManifestChanges(manifest);

    expect(result.serviceCreated).toBe(false);
    const service = findService(manifest);
    // Giá trị do người dùng đặt phải được giữ nguyên.
    expect(service?.$['android:foregroundServiceType']).toBe('systemExempted');
    // Nhưng thuộc tính còn thiếu vẫn được bổ sung.
    expect(service?.$['android:permission']).toBe('android.permission.BIND_VPN_SERVICE');
  });
});

describe('applyVpnManifestChanges — manifest dị dạng', () => {
  it('tạo mảng application nếu thiếu', () => {
    const manifest = { manifest: {} } as ReturnType<typeof emptyManifest>;
    expect(() => applyVpnManifestChanges(manifest)).not.toThrow();
    expect(manifest.manifest.application).toHaveLength(1);
    expect(findService(manifest)).toBeDefined();
  });

  it('xử lý application là mảng rỗng', () => {
    const manifest = { manifest: { application: [] } } as ReturnType<typeof emptyManifest>;
    expect(() => applyVpnManifestChanges(manifest)).not.toThrow();
    expect(findService(manifest)).toBeDefined();
  });

  it('không làm mất các phần tử khác đã có trong application', () => {
    const manifest = emptyManifest();
    manifest.manifest.application![0]!['meta-data'] = [
      { $: { 'android:name': 'custom.meta', 'android:value': 'giữ nguyên' } },
    ];

    applyVpnManifestChanges(manifest);

    expect(manifest.manifest.application?.[0]?.['meta-data']).toEqual([
      { $: { 'android:name': 'custom.meta', 'android:value': 'giữ nguyên' } },
    ]);
  });

  it('không làm mất activity đã khai báo', () => {
    const manifest = emptyManifest();
    manifest.manifest.application![0]!.activity = [
      { $: { 'android:name': '.MainActivity' } },
    ];

    applyVpnManifestChanges(manifest);

    expect(manifest.manifest.application?.[0]?.activity).toEqual([
      { $: { 'android:name': '.MainActivity' } },
    ]);
  });
});
