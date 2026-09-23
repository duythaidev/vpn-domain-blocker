/**
 * configPluginResolution.test.ts — chống tái phát lỗi "PluginError: Cannot find module".
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * SỰ CỐ THẬT ĐÃ XẢY RA (đừng xoá ghi chú này)
 * ═══════════════════════════════════════════════════════════════════════════
 * `npm run start` chết ngay khi khởi động:
 *
 *     PluginError: Cannot find module './ios/extensionTemplates'
 *     Require stack:
 *     - plugins\withVpnConfigIos.js:43:30
 *
 * Trong khi `npm run typecheck` (tsc) và `npm run test:logic` (Jest) đều XANH.
 * Lỗi chỉ lộ ra lúc chạy `expo start` / `expo prebuild`.
 *
 * ── NGUYÊN NHÂN (đã kiểm chứng bằng thí nghiệm, không phải suy đoán) ──
 * Expo nạp config plugin qua `@expo/require-utils` → `loadModuleSync`. Hàm này:
 *
 *   1. Biên dịch `.ts` bằng `ts.transpileModule` với `module: ModuleKind.Preserve`.
 *      Hệ quả: output **giữ nguyên cú pháp ESM `import`**, không dịch thành `require`.
 *   2. Chạy module dưới một **tên file tổng hợp `.js`**:
 *          plugins/withVpnConfigIos.ts  →  plugins/withVpnConfigIos.js
 *   3. Việc resolve specifier tương đối vì vậy đi theo **đường CJS**, và đường CJS
 *      chỉ dò các đuôi trong `Module._extensions` = `.js`, `.json`, `.node`.
 *      **`.ts` KHÔNG nằm trong danh sách đó.**
 *
 * Kết quả: `import ... from './ios/extensionTemplates'` → `MODULE_NOT_FOUND`
 * (kèm "Require stack"), đúng như thông báo lỗi ở trên.
 *
 * ── VÌ SAO tsc VÀ Jest KHÔNG BẮT ĐƯỢC ──
 * Cả hai đều tự dò `.ts` khi resolve — tsc theo `moduleResolution`, Jest theo
 * `moduleFileExtensions` của preset jest-expo. Chúng nhìn thấy file thật nên báo
 * xanh. Chỉ loader của Expo mới dùng tên `.js` tổng hợp.
 *
 * ⚠️ HỆ QUẢ QUAN TRỌNG CHO FILE NÀY: **không được** dùng `require.resolve` của Jest
 * để kiểm tra luật này — nó dò `.ts` nên sẽ báo xanh cho đúng cái specifier đã làm
 * sập `expo start`. Vì vậy test dưới đây kiểm bằng hai cách không thể bị đánh lừa:
 *   - kiểm tĩnh: specifier phải có đuôi, và file đích phải tồn tại (dùng `fs`);
 *   - kiểm động: gọi thẳng `loadModuleSync` — đúng loader mà Expo dùng.
 *
 * ── CÁCH SỬA ──
 * Viết tường minh đuôi `.ts` trong specifier. Kèm `allowImportingTsExtensions: true`
 * trong tsconfig.json (hợp lệ vì `noEmit: true`).
 *
 * ── CÁI BẪY KÈM THEO (đã kiểm chứng) ──
 * Nếu ai đó "sửa" bằng cách tạo thêm một file `.js` cùng tên cạnh file `.ts`, thì
 * specifier không đuôi sẽ **âm thầm chọn `.js`** — có thể là bản build cũ, lệch nội
 * dung với `.ts`. Test `describe` thứ ba ghim hành vi này.
 *
 * ── LUẬT RÚT RA ──
 * **Mọi import tương đối bên trong `plugins/` PHẢI có đuôi file tường minh.**
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadModuleSync } = require('@expo/require-utils');

const PLUGINS_DIR = path.resolve(__dirname, '../../plugins');

interface RelativeSpecifier {
  /** Đường dẫn như viết trong source, ví dụ `./ios/extensionTemplates.ts`. */
  specifier: string;
  /** Số dòng trong file gốc, để báo lỗi chỉ đúng chỗ. */
  line: number;
}

/**
 * Xoá comment nhưng GIỮ NGUYÊN số dòng (thay bằng khoảng trắng, không xoá `\n`).
 *
 * Cần bước này vì chính file `withVpnConfigIos.ts` có một comment nhắc lại
 * `from './ios/extensionTemplates'` (không đuôi) để giải thích lỗi. Nếu không xoá
 * comment, bộ quét sẽ tưởng đó là import thật và báo lỗi sai.
 */
function stripComments(source: string): string {
  const withoutBlockComments = source.replace(/\/\*[\s\S]*?\*\//g, (match) =>
    match.replace(/[^\n]/g, ' '),
  );
  return withoutBlockComments.replace(/\/\/[^\n]*/g, (match) => ' '.repeat(match.length));
}

/** Tìm mọi specifier tương đối trong `import` / `export ... from` / `require()` / `import()`. */
function extractRelativeSpecifiers(source: string): RelativeSpecifier[] {
  const code = stripComments(source);
  const pattern = /(?:from\s*|require\s*\(\s*|import\s*\(\s*)['"](\.[^'"]*)['"]/g;
  const found: RelativeSpecifier[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code)) !== null) {
    const specifier = match[1];
    if (specifier === undefined) continue;
    found.push({
      specifier,
      line: code.slice(0, match.index).split('\n').length,
    });
  }
  return found;
}

/** Liệt kê đệ quy mọi file `.ts` trong thư mục. */
function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTsFiles(full));
    } else if (entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

/** Có đuôi file tường minh không (`.ts`, `.js`, `.json`, …)? */
function hasExplicitExtension(specifier: string): boolean {
  return /\.(ts|tsx|js|jsx|mjs|cjs|json)$/.test(specifier);
}

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

const PLUGIN_FILES = listTsFiles(PLUGINS_DIR);

describe('config plugin — import tương đối trong plugins/', () => {
  it('tìm thấy file plugin để quét (test không được rỗng)', () => {
    // ⚠️ BẢO VỆ CHỐNG TEST VÔ NGHĨA: nếu bộ quét không tìm thấy file nào thì mọi
    // assertion phía dưới sẽ "đạt" một cách vô nghĩa. Phải chặn trước.
    expect(PLUGIN_FILES.length).toBeGreaterThanOrEqual(3);
    expect(PLUGIN_FILES.map((f) => toPosix(path.relative(PLUGINS_DIR, f)))).toEqual(
      expect.arrayContaining([
        'withVpnConfig.ts',
        'withVpnConfigIos.ts',
        'ios/extensionTemplates.ts',
      ]),
    );
  });

  it('bộ quét thật sự bắt được import tương đối (không quét rỗng)', () => {
    // Cùng mục đích: nếu regex hỏng thì `offenders` rỗng và test dưới xanh giả.
    // Neo vào đúng import đã gây ra sự cố.
    const iosPlugin = path.join(PLUGINS_DIR, 'withVpnConfigIos.ts');
    const specifiers = extractRelativeSpecifiers(fs.readFileSync(iosPlugin, 'utf8'));
    expect(specifiers.map((s) => s.specifier)).toEqual(['./ios/extensionTemplates.ts']);
  });

  it('mọi specifier tương đối đều có đuôi file tường minh', () => {
    const offenders: string[] = [];
    for (const file of PLUGIN_FILES) {
      for (const { specifier, line } of extractRelativeSpecifiers(
        fs.readFileSync(file, 'utf8'),
      )) {
        if (!hasExplicitExtension(specifier)) {
          offenders.push(`${toPosix(path.relative(PLUGINS_DIR, file))}:${line}  →  '${specifier}'`);
        }
      }
    }

    // Jest không nhận tham số thứ hai của `expect` (đó là cú pháp Vitest), nên gộp
    // phần giải thích vào chính giá trị đem so sánh — khi đỏ, Jest in ra nguyên đoạn.
    const report =
      offenders.length === 0
        ? ''
        : [
            'Import tương đối thiếu đuôi file — sẽ chết lúc `expo start` / `expo prebuild`.',
            'Loader của Expo chạy module dưới tên `.js` tổng hợp, và đường CJS chỉ dò',
            '`.js` / `.json` / `.node`. Thêm đuôi `.ts` vào specifier.',
            '',
            ...offenders,
          ].join('\n');

    expect(report).toBe('');
  });

  it('mọi specifier tương đối đều trỏ tới file có thật', () => {
    const missing: string[] = [];
    for (const file of PLUGIN_FILES) {
      for (const { specifier, line } of extractRelativeSpecifiers(
        fs.readFileSync(file, 'utf8'),
      )) {
        const target = path.resolve(path.dirname(file), specifier);
        if (!fs.existsSync(target)) {
          missing.push(`${toPosix(path.relative(PLUGINS_DIR, file))}:${line}  →  '${specifier}'`);
        }
      }
    }

    const report =
      missing.length === 0
        ? ''
        : ['Specifier trỏ tới file không tồn tại:', '', ...missing].join('\n');

    expect(report).toBe('');
  });

  it('cả hai plugin đều nạp được bằng đúng loader của Expo', () => {
    // Mô phỏng sát nhất lỗi gốc: gọi thẳng `loadModuleSync` mà Expo dùng.
    // Nếu test này đỏ thì `expo start` chắc chắn đỏ.
    const android = loadModuleSync(path.join(PLUGINS_DIR, 'withVpnConfig.ts'));
    expect(typeof android.default).toBe('function');
    expect(typeof android.withVpnConfig).toBe('function');

    const ios = loadModuleSync(path.join(PLUGINS_DIR, 'withVpnConfigIos.ts'));
    expect(typeof ios.default).toBe('function');
    expect(typeof ios.withVpnConfigIos).toBe('function');
    expect(typeof ios.applyAppInfoPlist).toBe('function');
  });

  it('Expo tự resolve được toàn bộ config (đúng việc `expo start` làm)', () => {
    // ⭐ TẦNG MẠNH NHẤT: gọi thẳng `getConfig` của `@expo/config` — chính hàm mà
    // `expo start` / `expo prebuild` gọi lúc khởi động. Nó nạp `app.config.ts`, rồi
    // resolve từng phần tử trong mảng `plugins` qua loader của Expo, rồi nạp tiếp
    // `./ios/extensionTemplates.ts`.
    //
    // Đây là tầng duy nhất trong file này mô phỏng ĐẦY ĐỦ chuỗi nhân quả đã gây ra
    // lỗi gốc. Nếu chỉ được giữ một test, giữ test này.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { getConfig } = require('@expo/config');

    const result = getConfig(process.cwd(), { skipSDKVersionRequirement: true });

    // Không throw = cả hai plugin đã nạp thành công.
    expect(result.exp.slug).toBe('domain-blocker');

    // Xác nhận hai plugin thật sự có trong mảng (nếu ai đó xoá khỏi app.config.ts,
    // test này đỏ thay vì im lặng bỏ qua phần iOS).
    expect(result.exp.plugins).toEqual(
      expect.arrayContaining(['./plugins/withVpnConfig', './plugins/withVpnConfigIos']),
    );

    // Và `extra` vẫn đi qua nguyên vẹn — đây là dữ liệu JS đọc lúc chạy.
    expect(result.exp.extra?.tunnelDnsAddress).toBe('10.111.222.2');
    expect(result.exp.extra?.appGroupId).toBe('group.com.domainblocker.shared');
  });
});

/**
 * Tái hiện cơ chế bằng fixture tự chứa, dùng ĐÚNG loader của Expo.
 *
 * Vì sao cần: các test trên chỉ kiểm file thật. Nhóm này ghim *cơ chế* — để nếu
 * Node hoặc Expo đổi hành vi, ta biết ngay và biết chính xác đổi ở đâu.
 */
describe('cơ chế: vì sao thiếu đuôi lại chết (fixture tự chứa)', () => {
  const DEP_TS = `export const VALUE = 'from-ts';\nexport function fn() { return 'fn-ts'; }\n`;
  const ENTRY_BARE = `import { VALUE } from './dep';\nexport default VALUE;\n`;
  const ENTRY_EXPLICIT = `import { VALUE } from './dep.ts';\nexport default VALUE;\n`;

  let workDir: string;
  let caseIndex = 0;

  /** Mỗi ca một thư mục riêng — tránh để lẫn file giữa các ca. */
  function fixture(files: Record<string, string>): string {
    caseIndex += 1;
    const dir = path.join(workDir, `case-${caseIndex}`);
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), content, 'utf8');
    }
    return dir;
  }

  beforeAll(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'domain-blocker-plugin-resolution-'));
  });

  afterAll(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it('specifier KHÔNG đuôi, chỉ có dep.ts → MODULE_NOT_FOUND (đúng lỗi gốc)', () => {
    const dir = fixture({ 'dep.ts': DEP_TS, 'entry.ts': ENTRY_BARE });

    let caught: NodeJS.ErrnoException | undefined;
    try {
      loadModuleSync(path.join(dir, 'entry.ts'));
    } catch (error) {
      caught = error as NodeJS.ErrnoException;
    }

    expect(caught).toBeDefined();
    expect(caught?.code).toBe('MODULE_NOT_FOUND');
    expect(String(caught?.message)).toContain("Cannot find module './dep'");
    // "Require stack" là dấu hiệu của đường CJS — khớp với thông báo lỗi đã gặp.
    expect(String(caught?.message)).toContain('Require stack');
  });

  it('specifier CÓ đuôi .ts → nạp được', () => {
    const dir = fixture({ 'dep.ts': DEP_TS, 'entry.ts': ENTRY_EXPLICIT });
    const mod = loadModuleSync(path.join(dir, 'entry.ts'));
    expect(mod.default).toBe('from-ts');
  });

  it('nếu có CẢ dep.js lẫn dep.ts thì specifier không đuôi ÂM THẦM chọn dep.js', () => {
    // Đây là cái bẫy: "sửa" bằng cách thêm file .js cùng tên sẽ khiến bare specifier
    // resolve sang .js — có thể là bản build cũ, lệch nội dung với .ts.
    const dir = fixture({
      'dep.ts': DEP_TS,
      'dep.js': `exports.VALUE = 'from-js';\n`,
      'entry.ts': ENTRY_BARE,
    });
    const mod = loadModuleSync(path.join(dir, 'entry.ts'));
    expect(mod.default).toBe('from-js');
  });
});
