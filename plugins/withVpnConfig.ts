import {
  withAndroidManifest,
  type ConfigPlugin,
} from '@expo/config-plugins';

/**
 * withVpnConfig — Config Plugin cho Android.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO PHẢI LÀ CONFIG PLUGIN, KHÔNG PHẢI SỬA `android/` TRỰC TIẾP
 * ═══════════════════════════════════════════════════════════════════════════
 * Thư mục `android/` được SINH RA bởi `expo prebuild`. Mọi thay đổi tay trong đó sẽ
 * mất sạch ở lần prebuild tiếp theo (ví dụ khi nâng Expo SDK, hoặc khi chạy
 * `--clean`). Config plugin là cách duy nhất để thay đổi manifest một cách BỀN VỮNG:
 * nó chạy lại sau mỗi lần prebuild và luôn tạo ra cùng kết quả.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO SERVICE ĐƯỢC KHAI BÁO Ở ĐÂY MÀ KHÔNG PHẢI TRONG MANIFEST CỦA MODULE
 * ═══════════════════════════════════════════════════════════════════════════
 * Có một chi tiết dễ bị bỏ qua: config plugin chạy TRƯỚC khi Gradle thực hiện
 * manifest merger. Nghĩa là ở thời điểm plugin chạy, manifest của app CHƯA có service
 * nào từ module. Vì `<property>` phải là phần tử CON của `<service>`, plugin không thể
 * thêm property vào một service chưa tồn tại.
 *
 * Do đó, để mọi thứ nằm ở MỘT nguồn sự thật, plugin này khai báo toàn bộ service và
 * receiver. Manifest của module cố ý để trống phần `<application>`.
 *
 * Đánh đổi đã cân nhắc: nếu ai đó build mà bỏ qua prebuild (không chạy plugin),
 * service sẽ không tồn tại. Nhưng prebuild là bắt buộc trong quy trình Expo, và
 * `npm run prebuild` đã được khai báo sẵn trong package.json.
 */

/**
 * Quyền cần xin. Giữ ở dạng hằng số xuất ra được để unit test kiểm chứng
 * mà không cần đọc lại file.
 */
export const REQUIRED_PERMISSIONS = [
  // Gửi/nhận gói tin. VpnService không hoạt động nếu thiếu.
  'android.permission.INTERNET',
  // Đọc trạng thái mạng để biết khi nào mất kết nối.
  'android.permission.ACCESS_NETWORK_STATE',
  // Bắt buộc từ Android 8 (API 26): VpnService chạy nền phải là foreground service.
  'android.permission.FOREGROUND_SERVICE',
  // Bắt buộc từ Android 14 (API 34): phải khai báo LOẠI foreground service.
  // VpnService dùng type `specialUse` nên cần quyền này.
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
  // Android 13+: notification của foreground service cần quyền này.
  // Thiếu nó, service VẪN chạy nhưng người dùng không thấy gì — trải nghiệm xấu
  // và dễ bị hiểu nhầm là app theo dõi ngầm.
  'android.permission.POST_NOTIFICATIONS',
  // Tự bật lại VPN sau khi khởi động máy (chỉ khi người dùng bật tùy chọn).
  'android.permission.RECEIVE_BOOT_COMPLETED',
  // Xin miễn tối ưu pin. Không có nó, hệ thống có thể kill VPN trong chế độ Doze.
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
] as const;

/** Tên đầy đủ của service (manifest của thư viện không có package context). */
export const VPN_SERVICE_NAME = 'expo.modules.domainblocker.BlockerVpnService';
export const BOOT_RECEIVER_NAME = 'expo.modules.domainblocker.BootReceiver';

/**
 * Giá trị giải trình cho foreground service type `specialUse`.
 *
 * ⚠️ ĐÂY LÀ NỘI DUNG BỊ GOOGLE PLAY KIỂM TRA.
 * Play yêu cầu giải thích RÕ vì sao cần `specialUse`. Câu trả lời phải cụ thể và
 * đúng với thực tế — mô tả mơ hồ ("cần cho hoạt động của app") sẽ bị từ chối.
 * Khi đổi chuỗi này, phải khai báo lại trong Play Console cho khớp.
 */
export const SPECIAL_USE_SUBTYPE =
  'Local VPN used only to filter DNS queries for user-specified domains. No traffic leaves the device and no data is collected.';

/** Thuộc tính của service, gom một chỗ để plugin và test dùng chung. */
const SERVICE_ATTRIBUTES: Record<string, string> = {
  'android:name': VPN_SERVICE_NAME,
  'android:enabled': 'true',
  // Không cho app khác gọi trực tiếp. Chỉ app và BootReceiver nội bộ khởi động nó.
  'android:exported': 'false',
  // BẮT BUỘC: đảm bảo chỉ hệ thống bind được. Thiếu nó, VpnService không hoạt động.
  'android:permission': 'android.permission.BIND_VPN_SERVICE',
  // Bắt buộc khai báo từ Android 14 (API 34).
  'android:foregroundServiceType': 'specialUse',
};

// ─────────────────────────────────────────────────────────────────────────────
// Kiểu dữ liệu tối thiểu của manifest.
// `@expo/config-plugins` dùng kiểu rất lỏng (nhiều `any`), nên ta khai báo kiểu
// riêng cho phần mình chạm tới — vừa dễ đọc, vừa bắt lỗi sớm hơn.
// ─────────────────────────────────────────────────────────────────────────────

type XmlAttributes = Record<string, string | undefined>;
interface XmlNode {
  $: XmlAttributes;
  [children: string]: unknown;
}
interface AndroidManifestShape {
  manifest: {
    'uses-permission'?: XmlNode[];
    application?: {
      service?: XmlNode[];
      receiver?: XmlNode[];
      [key: string]: unknown;
    }[];
    [key: string]: unknown;
  };
}

export interface ApplyResult {
  /** Quyền được thêm mới (không tính quyền đã có sẵn). */
  permissionsAdded: string[];
  /** true nếu plugin phải tạo service (chưa tồn tại trong manifest). */
  serviceCreated: boolean;
  /** true nếu property `specialUse` được thêm mới. */
  propertyAdded: boolean;
  /** true nếu receiver nhận BOOT_COMPLETED được tạo mới. */
  receiverCreated: boolean;
}

/**
 * Hàm THUẦN thực hiện mọi thay đổi lên manifest.
 *
 * Tách khỏi `withAndroidManifest` là có chủ ý: nhờ vậy unit test có thể gọi trực tiếp
 * với một manifest giả, kiểm chứng từng nhánh (đã có sẵn / chưa có / chạy hai lần)
 * mà không cần chạy prebuild hay cài Android SDK.
 *
 * Hàm IDEMPOTENT: chạy nhiều lần trên cùng manifest cho kết quả như chạy một lần.
 * Tính chất này bắt buộc — prebuild có thể chạy lại nhiều lần trên cùng thư mục.
 */
export function applyVpnManifestChanges(manifest: AndroidManifestShape): ApplyResult {
  const result: ApplyResult = {
    permissionsAdded: [],
    serviceCreated: false,
    propertyAdded: false,
    receiverCreated: false,
  };

  // ───────────────────────────────────────────── 1. Quyền
  const permissions = manifest.manifest['uses-permission'] ?? [];
  const existingNames = new Set(
    permissions.map((node) => node.$?.['android:name']).filter(Boolean) as string[],
  );

  for (const permission of REQUIRED_PERMISSIONS) {
    if (existingNames.has(permission)) continue;
    permissions.push({ $: { 'android:name': permission } });
    existingNames.add(permission);
    result.permissionsAdded.push(permission);
  }
  manifest.manifest['uses-permission'] = permissions;

  // ───────────────────────────────────────────── 2. Application
  if (!Array.isArray(manifest.manifest.application)) {
    manifest.manifest.application = [];
  }
  if (manifest.manifest.application.length === 0) {
    manifest.manifest.application.push({});
  }
  const application = manifest.manifest.application[0];
  if (!application) {
    // Không thể xảy ra sau bước trên, nhưng TypeScript cần được thuyết phục.
    return result;
  }

  // ───────────────────────────────────────────── 3. VpnService
  const services = application.service ?? [];
  let service = services.find((node) => node.$?.['android:name'] === VPN_SERVICE_NAME);

  if (!service) {
    service = {
      $: { ...SERVICE_ATTRIBUTES },
      'intent-filter': [
        {
          action: [{ $: { 'android:name': 'android.net.VpnService' } }],
        },
      ],
      property: [],
    };
    services.push(service);
    result.serviceCreated = true;
  } else {
    // Đã tồn tại (ví dụ do manifest của module merge vào ở lần build trước):
    // chỉ bổ sung thuộc tính còn thiếu, KHÔNG ghi đè giá trị đã có.
    for (const [key, value] of Object.entries(SERVICE_ATTRIBUTES)) {
      if (service.$[key] === undefined) service.$[key] = value;
    }
  }
  application.service = services;

  // ───────────────────────────────────────────── 4. Property giải trình specialUse
  const properties = Array.isArray(service.property) ? (service.property as XmlNode[]) : [];
  const hasSubtype = properties.some(
    (node) => node.$?.['android:name'] === 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
  );

  if (!hasSubtype) {
    properties.push({
      $: {
        'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
        'android:value': SPECIAL_USE_SUBTYPE,
      },
    });
    service.property = properties;
    result.propertyAdded = true;
  }

  // ───────────────────────────────────────────── 5. BootReceiver
  const receivers = application.receiver ?? [];
  const hasBootReceiver = receivers.some(
    (node) => node.$?.['android:name'] === BOOT_RECEIVER_NAME,
  );

  if (!hasBootReceiver) {
    receivers.push({
      $: {
        'android:name': BOOT_RECEIVER_NAME,
        'android:enabled': 'true',
        // Bắt buộc true: broadcast đến từ HỆ THỐNG, không phải từ trong app.
        'android:exported': 'true',
      },
      'intent-filter': [
        {
          action: [
            { $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } },
            { $: { 'android:name': 'android.intent.action.QUICKBOOT_POWERON' } },
            { $: { 'android:name': 'android.intent.action.MY_PACKAGE_REPLACED' } },
          ],
        },
      ],
    });
    application.receiver = receivers;
    result.receiverCreated = true;
  }

  return result;
}

/** Config plugin. */
export const withVpnConfig: ConfigPlugin = (config) => {
  return withAndroidManifest(config, (configWithManifest) => {
    const manifest = configWithManifest.modResults as unknown as AndroidManifestShape;
    const result = applyVpnManifestChanges(manifest);

    // Log ra để khi prebuild lỗi, người đọc biết plugin có thực sự chạy hay không.
    console.log(
      `[withVpnConfig] quyền thêm mới: ${result.permissionsAdded.length}, ` +
        `service tạo mới: ${result.serviceCreated}, ` +
        `property specialUse: ${result.propertyAdded}, ` +
        `boot receiver: ${result.receiverCreated}`,
    );

    return configWithManifest;
  });
};

export default withVpnConfig;
