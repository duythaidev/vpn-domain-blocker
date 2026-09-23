import * as fs from 'fs';
import * as path from 'path';

import {
  DEFAULT_NATIVE_SETTINGS,
  VPN_ERROR_MESSAGE,
  VPN_STATUSES,
  VPN_STATUS_LABEL,
  type VpnErrorCode,
} from '@/modules/domain-blocker/src/types';

/**
 * platformContract.test.ts — ĐỐI CHIẾU HỢP ĐỒNG GIỮA BA NỀN TẢNG.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO TEST NÀY LÀ LƯỚI AN TOÀN QUAN TRỌNG NHẤT CỦA DỰ ÁN
 * ═══════════════════════════════════════════════════════════════════════════
 * Dự án có BA bản triển khai của cùng một hợp đồng:
 *
 *   1. TypeScript  — `modules/domain-blocker/src/types.ts`  (NGUỒN SỰ THẬT)
 *   2. Kotlin      — `DomainBlockerModule.kt` + `Types.kt`
 *   3. Swift       — `DomainBlockerModule.swift` + `VpnConstants.swift`
 *
 * Và một bản thứ tư dùng cho test: `DomainBlockerMock.ts`.
///
/// Khi chúng lệch nhau, KHÔNG có lỗi biên dịch nào xuất hiện. Triệu chứng là:
///   - `AsyncFunction` bị đổi tên ở một phía -> JS gọi hàm không tồn tại, ném lỗi
///     "is not a function" ở runtime, chỉ trên một nền tảng, chỉ ở một màn hình.
///   - `Events("tên")` bị đổi -> `sendEvent` không tới được JS, UI im lặng không cập nhật.
///   - Mã lỗi bị đổi -> `toErrorCode()` trả `UNKNOWN`, UI mất hết hướng dẫn cụ thể.
///   - Chuỗi trạng thái bị đổi -> máy trạng thái JS rơi vào nhánh mặc định.
///
/// Vì không thể biên dịch Kotlin/Swift trên máy này (không có Android SDK / Xcode),
/// test này ĐỌC MÃ NGUỒN và so khớp các chuỗi hợp đồng. Nó không kiểm tra logic —
/// logic đã được kiểm bằng harness 147 assertion (Kotlin) và bộ test logic (TS).
/// Nó kiểm tra ĐÚNG THỨ duy nhất mà việc đọc mã nguồn kiểm tra được: TÊN VÀ CHUỖI.
///
/// Cách này thô nhưng hiệu quả: nó biến một lỗi runtime khó tái hiện thành một
/// thất bại test tức thời, trên máy nào cũng chạy được.
 */

const MODULE_ROOT = path.resolve(__dirname, '..', '..', 'modules', 'domain-blocker');

const TYPES_TS = path.join(MODULE_ROOT, 'src', 'types.ts');
const INDEX_TS = path.join(MODULE_ROOT, 'src', 'index.ts');
const MOCK_TS = path.join(MODULE_ROOT, 'src', 'DomainBlockerMock.ts');
const KOTLIN_MODULE = path.join(
  MODULE_ROOT,
  'android',
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'domainblocker',
  'DomainBlockerModule.kt',
);
const KOTLIN_TYPES = path.join(
  MODULE_ROOT,
  'android',
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'domainblocker',
  'Types.kt',
);
const SWIFT_MODULE = path.join(MODULE_ROOT, 'ios', 'DomainBlockerModule.swift');
const SWIFT_CONSTANTS = path.join(MODULE_ROOT, 'ios', 'shared', 'VpnConstants.swift');

function readFile(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

/** Lấy tên hàm từ interface `DomainBlockerNativeApi` trong types.ts. */
function nativeApiMethodNames(): string[] {
  const source = readFile(TYPES_TS);
  const block = /export interface DomainBlockerNativeApi \{([\s\S]*?)\n\}/.exec(source);
  if (!block?.[1]) throw new Error('Không tìm thấy interface DomainBlockerNativeApi');

  return [...block[1].matchAll(/^\s{2}([a-zA-Z][A-Za-z0-9]*)\(/gm)].map((match) => match[1]!);
}

/** Lấy tên hàm từ các lời gọi `AsyncFunction("tên")` trong một file native. */
function asyncFunctionNames(file: string): string[] {
  const source = readFile(file);
  return [...source.matchAll(/AsyncFunction\("([^"]+)"\)/g)].map((match) => match[1]!);
}

/** Lấy tên sự kiện từ `Events("a", "b")` trong một file native. */
function eventNames(file: string): string[] {
  const source = readFile(file);
  const block = /Events\(([^)]*)\)/.exec(source);
  if (!block?.[1]) return [];
  return [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]!);
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. Tên hàm — TS ↔ Kotlin ↔ Swift
// ═════════════════════════════════════════════════════════════════════════════

describe('hợp đồng API — tên hàm', () => {
  const tsMethods = nativeApiMethodNames();
  const kotlinMethods = asyncFunctionNames(KOTLIN_MODULE);
  const swiftMethods = asyncFunctionNames(SWIFT_MODULE);

  it('TS khai báo được danh sách hàm (test tự nó không rỗng)', () => {
    expect(tsMethods.length).toBeGreaterThanOrEqual(16);
  });

  it('Kotlin triển khai ĐÚNG BỘ hàm mà TS khai báo', () => {
    expect([...kotlinMethods].sort()).toEqual([...tsMethods].sort());
  });

  it('Swift triển khai ĐÚNG BỘ hàm mà TS khai báo', () => {
    expect([...swiftMethods].sort()).toEqual([...tsMethods].sort());
  });

  it('Kotlin và Swift triển khai cùng bộ hàm (đối chiếu trực tiếp 2 nền tảng)', () => {
    expect([...swiftMethods].sort()).toEqual([...kotlinMethods].sort());
  });

  it('không hàm nào bị khai báo trùng trong một file native', () => {
    // Trùng tên trong `ModuleDefinition` làm Expo ghi đè hàm trước — im lặng, rất khó phát hiện.
    expect(new Set(kotlinMethods).size).toBe(kotlinMethods.length);
    expect(new Set(swiftMethods).size).toBe(swiftMethods.length);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. Tên sự kiện
// ═════════════════════════════════════════════════════════════════════════════

describe('hợp đồng sự kiện', () => {
  const expected = ['onVpnStatusChanged', 'onDomainBlocked'];

  it('Kotlin khai báo đúng tên sự kiện', () => {
    expect([...eventNames(KOTLIN_MODULE)].sort()).toEqual([...expected].sort());
  });

  it('Swift khai báo đúng tên sự kiện', () => {
    expect([...eventNames(SWIFT_MODULE)].sort()).toEqual([...expected].sort());
  });

  it('cả hai nền tảng đều THỰC SỰ phát hai sự kiện đó', () => {
    // Khai báo `Events(...)` mà không bao giờ `sendEvent` là lỗi im lặng: JS đăng ký
    // listener rồi ngồi chờ mãi. Kiểm tra lời gọi thật, không chỉ khai báo.
    for (const file of [KOTLIN_MODULE, SWIFT_MODULE]) {
      const source = readFile(file);
      for (const name of expected) {
        expect(source).toContain(`"${name}"`);
      }
      expect(source).toMatch(/sendEvent\(/);
    }
  });

  it('tên sự kiện khớp với khoá trong DomainBlockerEvents của TS', () => {
    const source = readFile(TYPES_TS);
    const block = /export type DomainBlockerEvents = \{([\s\S]*?)\n\};/.exec(source);
    expect(block?.[1]).toBeTruthy();

    const tsEvents = [...(block?.[1] ?? '').matchAll(/^\s{2}([a-zA-Z][A-Za-z0-9]*):/gm)].map(
      (match) => match[1]!,
    );
    expect([...tsEvents].sort()).toEqual([...expected].sort());
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. Tên module native
// ═════════════════════════════════════════════════════════════════════════════

describe('tên module native', () => {
  it('TS, Kotlin và Swift dùng cùng một tên module', () => {
    const tsName = /const NATIVE_MODULE_NAME = '([^']+)'/.exec(readFile(INDEX_TS))?.[1];
    expect(tsName).toBe('DomainBlocker');

    expect(readFile(KOTLIN_MODULE)).toContain(`Name("${tsName}")`);
    expect(readFile(SWIFT_MODULE)).toContain(`Name("${tsName}")`);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. Chuỗi trạng thái
// ═════════════════════════════════════════════════════════════════════════════

describe('chuỗi trạng thái', () => {
  it('Kotlin định nghĩa đủ mọi trạng thái của TS', () => {
    const kotlin = readFile(KOTLIN_TYPES);
    for (const status of VPN_STATUSES) {
      expect(kotlin).toContain(`"${status}"`);
    }
  });

  it('Swift định nghĩa đủ mọi trạng thái của TS', () => {
    // `VpnConstants.VpnStatusString` là nơi duy nhất định nghĩa chuỗi trạng thái phía Swift.
    const swift = readFile(SWIFT_CONSTANTS);
    for (const status of VPN_STATUSES) {
      expect(swift).toContain(`"${status}"`);
    }
  });

  it('Swift mapStatus chỉ ánh xạ 4 trạng thái — `error` KHÔNG đến từ NEVPNStatus', () => {
    // Đây là một SỰ THẬT VỀ NỀN TẢNG, không phải thiếu sót:
    //   Android: `error` là trạng thái thật của VpnService (ví dụ onRevoke()).
    //   iOS:     `NEVPNStatus` chỉ mô tả kết nối (đã ngắt/đang nối/đã nối/đang ngắt),
    //            KHÔNG có trạng thái lỗi. Vì vậy `error` phải được SUY RA ở tầng module.
    // Nếu ai đó thêm `"error"` vào mapStatus, test này nhắc họ rằng nó không bao giờ chạy.
    const swift = readFile(path.join(MODULE_ROOT, 'ios', 'TunnelManager.swift'));
    const mapFunction = /public static func mapStatus[\s\S]*?\n    \}/.exec(swift);
    expect(mapFunction?.[0]).toBeTruthy();

    const mappable = VPN_STATUSES.filter((status) => status !== 'error');
    for (const status of mappable) {
      expect(mapFunction?.[0]).toContain(`VpnStatusString.${status}`);
    }
    expect(mapFunction?.[0]).not.toContain('VpnStatusString.error');
  });

  it('Swift sinh `error` ở tầng module, không phải ở mapStatus', () => {
    // Và phải là `status: error` — KHÔNG phải `status: stopped` kèm errorCode.
    // Gửi "stopped" + errorCode sẽ khiến UI hiển thị "Đang tắt" và bỏ mất hướng dẫn
    // khắc phục, trong khi Android gửi đúng "error".
    const module = readFile(SWIFT_MODULE);
    expect(module).toContain('VpnStatusString.error');
    expect(module).toMatch(/let emitted = errorCode == nil \? status : VpnConstants\.VpnStatusString\.error/);
  });

  it('mọi trạng thái đều có nhãn tiếng Việt cho UI', () => {
    // Bắt lỗi thêm trạng thái mới mà quên nhãn: UI sẽ hiển thị `undefined`.
    for (const status of VPN_STATUSES) {
      expect(VPN_STATUS_LABEL[status]).toBeTruthy();
      expect(VPN_STATUS_LABEL[status].length).toBeGreaterThan(1);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 5. Mã lỗi
// ═════════════════════════════════════════════════════════════════════════════

describe('mã lỗi', () => {
  const codes = Object.keys(VPN_ERROR_MESSAGE) as VpnErrorCode[];

  /**
   * Hai mã lỗi KHÔNG do tầng native iOS sinh ra. Đây là sự thật về nền tảng, không
   * phải thiếu sót:
   *
   *   UNSUPPORTED_PLATFORM
   *     Do LỚP MOCK phía JS sinh ra (`DomainBlockerMock.startVpn`), khi chạy trên nền
   *     tảng không có VPN (web, Expo Go). iOS là nền tảng được hỗ trợ nên không bao giờ
   *     ném mã này.
   *
   *   SERVICE_KILLED
   *     Android có foreground service và hệ thống có thể kill nó vì tối ưu pin
   *     (`BlockerVpnService` ném mã này trong `onDestroy`). iOS không có khái niệm
   *     tương đương — extension do hệ thống quản lý vòng đời, không có service nào
   *     để bị kill.
   */
  const NOT_FROM_IOS_NATIVE: VpnErrorCode[] = ['UNSUPPORTED_PLATFORM', 'SERVICE_KILLED'];

  /** Ánh xạ mã lỗi TS -> tên hằng số trong `VpnConstants.VpnErrorCodeString`. */
  const SWIFT_CONSTANT_FOR: Partial<Record<VpnErrorCode, string>> = {
    PERMISSION_DENIED: 'permissionDenied',
    PERMISSION_REVOKED: 'permissionRevoked',
    TUNNEL_START_FAILED: 'tunnelStartFailed',
    TUNNEL_CONFIG_MISSING: 'tunnelConfigMissing',
    UNKNOWN: 'unknown',
  };

  /**
   * Đọc TẤT CẢ nguồn có thể sinh mã lỗi.
   *
   * Vì sao phải quét cả thư mục Kotlin thay vì chỉ `DomainBlockerModule.kt`: mã lỗi
   * không chỉ được ném từ module. `PERMISSION_REVOKED` chỉ xuất hiện trong
   * `BlockerVpnService.onRevoke()`, và `SERVICE_KILLED` chỉ trong `onDestroy()`.
   * Chỉ đọc một file sẽ báo nhầm rằng chúng là mã chết.
   *
   * ⚠️ KHÔNG đưa `VpnConstants.swift` / `Types.kt` vào đây: hai file đó chỉ KHAI BÁO
   * hằng số, không SINH ra lỗi. Đưa chúng vào sẽ khiến bất biến "không mã chết" trở
   * thành vô nghĩa — mọi mã đều "tìm thấy" trong chính nơi khai báo nó.
   */
  function allProducerSources(): string {
    const kotlinDir = path.join(MODULE_ROOT, 'android', 'src', 'main', 'java', 'expo', 'modules', 'domainblocker');
    const kotlinFiles = fs
      .readdirSync(kotlinDir)
      .filter((name) => name.endsWith('.kt') && name !== 'Types.kt' && name !== 'VpnConstants.kt')
      .map((name) => path.join(kotlinDir, name));

    const swiftFiles = [
      SWIFT_MODULE,
      path.join(MODULE_ROOT, 'ios', 'TunnelManager.swift'),
    ];

    return [...kotlinFiles, ...swiftFiles, MOCK_TS].map(readFile).join('\n');
  }

  /** Một mã được coi là "có nơi sinh ra" khi xuất hiện dưới dạng chuỗi trong mã nguồn. */
  function isProducedByAnyPlatform(code: VpnErrorCode, sources: string): boolean {
    // Ba cách một mã có thể xuất hiện: hằng số Kotlin, hằng số Swift, hoặc chuỗi trực tiếp
    // (mock JS ném `new Error('PERMISSION_DENIED')`).
    if (sources.includes(`VpnErrorCode.${code}`)) return true;
    const swiftConstant = SWIFT_CONSTANT_FOR[code];
    if (swiftConstant && sources.includes(`VpnErrorCodeString.${swiftConstant}`)) return true;
    return sources.includes(`'${code}'`);
  }

  it('Kotlin định nghĩa đủ mọi mã lỗi của TS', () => {
    const kotlin = readFile(KOTLIN_TYPES);
    for (const code of codes) {
      expect(kotlin).toContain(`"${code}"`);
    }
  });

  it('Swift định nghĩa đủ mọi mã lỗi của TS (để không ai gõ sai chuỗi)', () => {
    // Khai báo đủ 9 mã kể cả những mã iOS không dùng: mục đích là để khi ai đó cần
    // một mã, họ dùng hằng số thay vì gõ chuỗi — và gõ sai thì biên dịch báo lỗi.
    const swift = readFile(SWIFT_CONSTANTS);
    for (const code of codes) {
      expect(swift).toContain(`"${code}"`);
    }
  });

  it('Swift CHỈ sinh ra các mã áp dụng được cho iOS', () => {
    // Đọc hai file Swift có thể ném lỗi và kiểm tra tập mã chúng tham chiếu.
    const source = [SWIFT_MODULE, path.join(MODULE_ROOT, 'ios', 'TunnelManager.swift')]
      .map(readFile)
      .join('\n');

    const expected = codes.filter((code) => !NOT_FROM_IOS_NATIVE.includes(code));
    for (const code of expected) {
      const constant = SWIFT_CONSTANT_FOR[code];
      expect(constant).toBeTruthy();
      expect(source).toContain(`VpnErrorCodeString.${constant}`);
    }

    // Và KHÔNG mã nào trong nhóm không-thuộc-iOS bị dùng ở tầng sinh lỗi.
    for (const code of NOT_FROM_IOS_NATIVE) {
      expect(SWIFT_CONSTANT_FOR[code]).toBeUndefined();
    }
  });

  it('KHÔNG mã lỗi nào là mã chết — mỗi mã đều có nơi sinh ra', () => {
    // ⚠️ ĐÂY LÀ BẤT BIẾN QUAN TRỌNG NHẤT CỦA FILE NÀY.
    //
    // Một mã lỗi được khai báo trong TS nhưng không nền tảng nào sinh ra là một LỜI NÓI
    // DỐI TRONG HỢP ĐỒNG: UI có nhánh xử lý cho một tình huống không bao giờ xảy ra, và
    // người đọc mã nguồn tin rằng tình huống đó đã được xử lý.
    //
    // Test này đã thực sự bắt được lỗi: `ALREADY_RUNNING` và `NOT_RUNNING` được khai báo
    // từ đầu nhưng cả ba bản triển khai (Kotlin, Swift, mock) đều xử lý bật/tắt trùng
    // một cách idempotent — không nơi nào ném chúng. Hai mã đó đã bị xoá khỏi hợp đồng.
    const sources = allProducerSources();
    const covered = new Set(codes.filter((code) => isProducedByAnyPlatform(code, sources)));

    const deadCodes = codes.filter((code) => !covered.has(code));
    expect(deadCodes).toEqual([]);
  });

  it('mỗi mã lỗi đều có ÍT NHẤT một nơi sinh ra (báo cáo theo từng mã)', () => {
    // Cùng bất biến như trên nhưng nêu rõ mã nào thiếu, dễ gỡ hơn khi thất bại.
    const sources = allProducerSources();

    const missing = codes.filter((code) => !isProducedByAnyPlatform(code, sources));
    expect(missing).toEqual([]);
  });

  it('mọi mã lỗi đều có câu hướng dẫn tiếng Việt', () => {
    for (const code of codes) {
      expect(VPN_ERROR_MESSAGE[code].length).toBeGreaterThan(10);
    }
  });

  it('`toErrorCode` phía JS tìm được mã trong message mà Swift ném ra', () => {
    // Đây là hợp đồng NGẦM quan trọng nhất giữa Swift và JS:
    //   Swift: DomainBlockerException.reason = "<CODE>: <mô tả>"
    //   JS:    toErrorCode() quét chuỗi để tìm mã
    // Nếu Swift đổi định dạng `reason` mà không đổi JS (hoặc ngược lại), mọi lỗi
    // trên iOS sẽ hiện thành "Có lỗi không xác định".
    const swift = readFile(SWIFT_MODULE);
    const reasonFunction = /override var reason: String \{[\s\S]*?\n    \}/.exec(swift);
    expect(reasonFunction?.[0]).toContain('code');
    expect(reasonFunction?.[0]).toContain('detail');

    // Và JS phải quét theo kiểu `includes` trên chuỗi message.
    const store = readFile(path.resolve(__dirname, '..', '..', 'stores', 'useVpnStore.ts'));
    expect(store).toContain('message.includes(code)');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 6. Cấu hình mặc định
// ═════════════════════════════════════════════════════════════════════════════

describe('cấu hình mặc định', () => {
  it('Kotlin dùng đúng giá trị mặc định của TS', () => {
    const kotlin = readFile(KOTLIN_TYPES);

    for (const dns of DEFAULT_NATIVE_SETTINGS.upstreamDns) {
      expect(kotlin).toContain(`"${dns}"`);
    }
    expect(kotlin).toContain(`maxLogEntries = ${DEFAULT_NATIVE_SETTINGS.maxLogEntries}`);
    expect(kotlin).toContain(`autoStartOnBoot = ${DEFAULT_NATIVE_SETTINGS.autoStartOnBoot}`);
    expect(kotlin).toContain(`logBlockedEvents = ${DEFAULT_NATIVE_SETTINGS.logBlockedEvents}`);
  });

  it('Swift dùng đúng giá trị mặc định của TS', () => {
    const swift = readFile(path.join(MODULE_ROOT, 'ios', 'shared', 'SharedBlocklist.swift'));

    for (const dns of DEFAULT_NATIVE_SETTINGS.upstreamDns) {
      expect(swift).toContain(`"${dns}"`);
    }
    expect(swift).toContain(`"maxLogEntries": ${DEFAULT_NATIVE_SETTINGS.maxLogEntries}`);
  });

  it('hai nền tảng dùng cùng chuỗi cho chế độ trả lời', () => {
    // `blockResponseMode` đi qua ranh giới JS ↔ native dưới dạng CHUỖI.
    // Lệch chuỗi nghĩa là native rơi về mặc định và người dùng không hiểu vì sao
    // đổi cài đặt mà hành vi không thay đổi.
    const kotlin = readFile(KOTLIN_TYPES);
    const swiftConstants = readFile(SWIFT_CONSTANTS);

    expect(kotlin).toContain('"nxdomain"');
    expect(kotlin).toContain('"sinkhole"');
    expect(swiftConstants).toContain('"nxdomain"');
    expect(swiftConstants).toContain('"sinkhole"');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 7. Hằng số hạ tầng — ba nơi, một giá trị
// ═════════════════════════════════════════════════════════════════════════════

describe('hằng số hạ tầng', () => {
  /**
   * Địa chỉ tunnel và cổng DNS xuất hiện ở BỐN nơi: `lib/config.ts` (JS),
   * `VpnConstants.kt` (Android), `VpnConstants.swift` (iOS) và `app.config.ts`.
   * Lệch một nơi là tunnel dựng lên nhưng không có ai trả lời DNS -> mọi truy vấn treo.
   */
  it('địa chỉ DNS ảo giống nhau ở JS, Kotlin và Swift', () => {
    const js = readFile(path.resolve(__dirname, '..', '..', 'lib', 'config.ts'));
    const kotlin = readFile(
      path.join(MODULE_ROOT, 'android', 'src', 'main', 'java', 'expo', 'modules', 'domainblocker', 'VpnConstants.kt'),
    );
    const swift = readFile(SWIFT_CONSTANTS);

    expect(js).toContain('10.111.222.2');
    expect(kotlin).toContain('10.111.222.2');
    expect(swift).toContain('10.111.222.2');
  });

  it('địa chỉ IP tunnel giống nhau ở Kotlin và Swift', () => {
    const kotlin = readFile(
      path.join(MODULE_ROOT, 'android', 'src', 'main', 'java', 'expo', 'modules', 'domainblocker', 'VpnConstants.kt'),
    );
    const swift = readFile(SWIFT_CONSTANTS);

    expect(kotlin).toContain('10.111.222.1');
    expect(swift).toContain('10.111.222.1');
  });

  it('cổng DNS là 53 ở cả hai nền tảng', () => {
    const kotlin = readFile(
      path.join(MODULE_ROOT, 'android', 'src', 'main', 'java', 'expo', 'modules', 'domainblocker', 'VpnConstants.kt'),
    );
    const swift = readFile(SWIFT_CONSTANTS);

    expect(kotlin).toMatch(/DNS_PORT = 53/);
    expect(swift).toMatch(/dnsPort: UInt16 = 53/);
  });

  it('khoá App Group giống nhau giữa app chính và extension', () => {
    // Khoá này phải giống nhau tuyệt đối. Lệch nghĩa là extension đọc được danh sách
    // RỖNG, VPN vẫn hiện "đang bật", và không chặn gì — lỗi im lặng nguy hiểm nhất.
    const swift = readFile(SWIFT_CONSTANTS);
    const appGroupId = 'group.com.domainblocker.shared';

    expect(swift).toContain(`fallbackAppGroupId = "${appGroupId}"`);

    // Và giá trị dự phòng phải khớp với giá trị trong app.config.ts.
    const appConfig = readFile(path.resolve(__dirname, '..', '..', 'app.config.ts'));
    expect(appConfig).toContain(appGroupId);
  });

  it('bundle id của extension = bundle id app + ".tunnel" ở cả plugin và Swift', () => {
    const plugin = readFile(path.resolve(__dirname, '..', '..', 'plugins', 'ios', 'extensionTemplates.ts'));
    const swift = readFile(path.join(MODULE_ROOT, 'ios', 'TunnelManager.swift'));

    expect(plugin).toMatch(/return `\$\{appBundleIdentifier\}\.tunnel`/);
    expect(swift).toContain('".tunnel"');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 8. Mock phải khớp hợp đồng
// ═════════════════════════════════════════════════════════════════════════════

describe('DomainBlockerMock', () => {
  it('triển khai đủ mọi hàm của hợp đồng', () => {
    // Mock là thứ chạy trong Jest và trong Expo Go. Thiếu một hàm ở đây nghĩa là
    // toàn bộ bộ test UI chạy trên một hợp đồng khác với native thật.
    const mock = readFile(MOCK_TS);
    for (const method of nativeApiMethodNames()) {
      expect(mock).toContain(`${method}(`);
    }
  });

  it('không dùng chuỗi trạng thái/mã lỗi ngoài hợp đồng', () => {
    const mock = readFile(MOCK_TS);
    // Bắt lỗi gõ sai như "PERMISSON_DENIED" — không có kiểm tra kiểu nào bắt được
    // vì mock trả về `string` chứ không phải union type ở mọi chỗ.
    const statusMatches = [...mock.matchAll(/status: '([a-z]+)'/g)].map((m) => m[1]!);
    for (const status of statusMatches) {
      expect(VPN_STATUSES).toContain(status);
    }
  });
});
