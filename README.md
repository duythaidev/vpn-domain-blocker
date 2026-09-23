# Domain Blocker

App mobile (Android trước, iOS sau) để **tự quản lý danh sách domain bị chặn** và
**chặn ở tầng DNS bằng một VPN cục bộ**.

Không có server. Không có tài khoản. Không thu thập dữ liệu. Toàn bộ danh sách chặn
và cấu hình nằm trên thiết bị.

---

## 1. App làm gì — và làm bằng cách nào

```
Trình duyệt hỏi: "facebook.com là gì?"
        │
        ▼
┌──────────────────────────────────────────────┐
│  DNS proxy CỤC BỘ (chạy trong app)           │
│                                              │
│  domain có trong danh sách chặn?             │
│      ├── CÓ  → trả 0.0.0.0 / ::  (chặn)      │
│      └── KHÔNG → chuyển tiếp tới DNS server  │
│                  người dùng chọn (1.1.1.1)   │
└──────────────────────────────────────────────┘
```

**Điểm mấu chốt về mặt kỹ thuật — split tunnel:** app **không** định tuyến toàn bộ
lưu lượng mạng. Nó chỉ thêm **một tuyến `/32` duy nhất** trỏ tới địa chỉ DNS cục bộ
`10.111.222.2`. Mọi lưu lượng khác (web, video, ứng dụng) đi thẳng ra Internet, không
qua app. Vì vậy app không thể đọc nội dung bạn truy cập — nó chỉ thấy tên miền, và chỉ
khi thiết bị đang hỏi DNS.

Đây là lý do app cần quyền `VpnService` / Network Extension mà **không** phải là VPN
thương mại: không có máy chủ nào, không có gì được gửi đi.

---

## 2. Kiến trúc

### Sơ đồ tầng

```
┌─────────────────────────────────────────────────────────────┐
│  UI  (app/, components/)                                    │
│  expo-router · NativeWind · gluestack-style primitives      │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│  STATE  (stores/)                                           │
│  Zustand + persist → MMKV (fallback in-memory)              │
│  useDomainStore · useSettingsStore · useVpnStore            │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│  LOGIC DÙNG CHUNG  (lib/)                                   │
│  normalize.ts   ← nguồn sự thật của việc chuẩn hoá domain   │
│  matcher.ts     ← thuật toán so khớp hậu tố (suffix-walk)   │
│  stateMachine.ts · schema/ · sync/ · query/                 │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│  BRIDGE  (modules/domain-blocker/src/)                      │
│  types.ts · index.ts (DomainBlockerClient) · Mock           │
│  ── hợp đồng chuỗi: 16 hàm · 2 event · 7 mã lỗi · 5 status  │
└──────────┬──────────────────────────────────┬───────────────┘
           │                                  │
┌──────────▼──────────────┐      ┌────────────▼───────────────┐
│  ANDROID  (Kotlin)      │      │  iOS  (Swift)              │
│  VpnService             │      │  NEPacketTunnelProvider    │
│  ├ DnsProxy             │      │  ├ DnsProxyEngine          │
│  ├ DnsMessage           │      │  ├ DnsMessage              │
│  ├ IpUdpPacket          │      │  ├ IpUdpPacket             │
│  └ DomainMatcher        │      │  └ DomainMatcher           │
│  SharedPreferences      │      │  App Group UserDefaults    │
└─────────────────────────┘      └────────────────────────────┘
```

### Ba bản sao của cùng một logic

Chuẩn hoá domain và so khớp hậu tố tồn tại **ba lần**: TypeScript, Kotlin, Swift.
Đây là điều đáng lẽ không nên có — nhưng đường nóng DNS chạy trong tiến trình native
và không thể gọi sang JS (mỗi gói tin là một vòng qua cầu nối, không khả thi về độ trễ).

Cách kiểm soát rủi ro "ba bản sao lệch nhau":

| Cơ chế | Kiểm cái gì |
|---|---|
| `tools/kotlin-parity/ParityHarness.kt` | 147 assertion: Kotlin ↔ TS cho ra **cùng kết quả** trên cùng input |
| `__tests__/logic/platformContract.test.ts` | Đọc source Kotlin/Swift/TS như **văn bản**, so khớp tên hàm, tên event, mã lỗi, chuỗi status |
| `DomainBlockerMock` | Chạy toàn bộ tầng JS không cần thiết bị |

Test thứ hai là test giá trị nhất trong dự án: nó biến lỗi "chạy trên một nền tảng,
ở một màn hình" thành lỗi test tức thì trên mọi máy.

---

## 3. Cấu trúc thư mục

```
domain-blocker/
├── app/                          # expo-router: màn hình
│   ├── _layout.tsx               #   root layout, providers
│   └── (tabs)/
│       ├── index.tsx             #   danh sách domain + nút bật/tắt VPN
│       ├── settings.tsx          #   DNS, chế độ chặn, tuỳ chọn hệ thống
│       └── diagnostics.tsx       #   trạng thái native, đối chiếu ruleCount
│
├── components/                   # UI tái sử dụng
│   ├── AddDomainForm.tsx         #   RHF + Zod + lazyZodResolver
│   ├── DomainListItem.tsx
│   ├── VpnToggleButton.tsx
│   └── ui/                       #   Button, Card, Badge, Input, FormInput, SwitchRow
│
├── stores/                       # Zustand
│   ├── useDomainStore.ts         #   danh sách chặn + trần MAX_DOMAINS
│   ├── useSettingsStore.ts       #   cấu hình, validate IPv4 trước khi xuống native
│   └── useVpnStore.ts            #   trạng thái VPN, bộ đếm, sự kiện chặn
│
├── lib/                          # logic thuần, không phụ thuộc React
│   ├── config.ts                 #   đọc Constants.expoConfig.extra
│   ├── domain/
│   │   ├── normalize.ts          #   ⭐ NGUỒN SỰ THẬT của chuẩn hoá domain
│   │   ├── matcher.ts            #   ⭐ thuật toán so khớp
│   │   └── index.ts
│   ├── schema/domain.schema.ts   #   Zod, có kiểm tra trần danh sách
│   ├── forms/zodResolver.ts      #   lazyZodResolver (schema đổi theo state)
│   ├── storage/{kv,mmkv}.ts      #   MMKV + fallback in-memory
│   ├── sync/index.ts             #   debounce 250ms, dedupe theo signature
│   ├── query/                    #   TanStack Query client + hooks
│   ├── vpn/stateMachine.ts       #   máy trạng thái VPN (thuần, test được)
│   └── utils/emitter.ts
│
├── modules/domain-blocker/       # Expo Native Module
│   ├── src/
│   │   ├── types.ts              #   ⭐ HỢP ĐỒNG: hàm, event, mã lỗi, status
│   │   ├── index.ts              #   DomainBlockerClient (chọn native hay mock)
│   │   └── DomainBlockerMock.ts  #   harness in-memory
│   ├── android/src/main/java/expo/modules/domainblocker/
│   │   ├── BlockerVpnService.kt  #   VpnService + foreground + onRevoke
│   │   ├── DnsProxy.kt           #   vòng đọc gói tin, tra matcher, trả lời
│   │   ├── DnsMessage.kt         #   parse/build DNS (RFC 1035), xử lý con trỏ nén
│   │   ├── IpUdpPacket.kt        #   dựng gói IPv4/UDP, checksum
│   │   ├── DomainNormalizer.kt   #   ⭐ bản sao #2
│   │   ├── DomainMatcher.kt      #   ⭐ bản sao #2
│   │   ├── DomainBlockerModule.kt#   16 AsyncFunction + Events
│   │   ├── BlocklistStore.kt · SettingsStore.kt · VpnStateRepository.kt
│   │   ├── NotificationHelper.kt · BootReceiver.kt · Types.kt · VpnConstants.kt
│   ├── ios/
│   │   ├── shared/               #   dùng chung app ↔ extension
│   │   │   ├── DomainNormalizer.swift  # ⭐ bản sao #3
│   │   │   ├── DomainMatcher.swift     # ⭐ bản sao #3
│   │   │   ├── SharedBlocklist.swift   # App Group UserDefaults
│   │   │   └── VpnConstants.swift      # tên plist key, status, mã lỗi
│   │   ├── extension/            #   CHỈ extension target biên dịch
│   │   │   ├── PacketTunnelProvider.swift  # NEPacketTunnelProvider
│   │   │   ├── DnsProxyEngine.swift        # engine ~640 dòng
│   │   │   ├── DnsMessage.swift · IpUdpPacket.swift
│   │   ├── DomainBlockerModule.swift   # Expo Module (app target)
│   │   ├── TunnelManager.swift         # NETunnelProviderManager
│   │   └── AppGroupBlocklistStore.swift
│   └── DomainBlocker.podspec     # exclude_files = ios/extension/**  ← quan trọng
│
├── plugins/                      # Expo Config Plugins
│   ├── withVpnConfig.ts          #   Android: quyền + VpnService + specialUse
│   ├── withVpnConfigIos.ts       #   iOS: entitlement + App Group + extension target
│   └── ios/extensionTemplates.ts #   template Info.plist, entitlements, danh sách file Swift
│
├── tools/kotlin-parity/          # harness đối chiếu Kotlin ↔ TS
│   ├── ParityHarness.kt          #   147 assertion
│   └── run.sh                    #   biên dịch + chạy trên JVM, KHÔNG cần Android SDK
│
├── __tests__/logic/              # 13 suite, 267 test
└── docs/                         # xem mục 7
```

---

## 4. Yêu cầu môi trường

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| Node | ≥ 22 | |
| JDK | ≥ 17 | cho `verify:kotlin` và Gradle |
| Kotlin compiler | 1.x | đặt ở `../.tools/kotlinc` hoặc đặt biến `KOTLINC` |
| Android SDK | API 35 | **chỉ cần khi build app**, không cần cho `npm run verify` |
| Xcode | 15+ | chỉ cần khi build iOS |
| Apple Developer Program | có trả phí | **bắt buộc** để xin entitlement Network Extension |

> Máy phát triển dự án này là Windows, **không có Android SDK và không có Xcode**.
> Vì vậy `npm run verify` được thiết kế để chạy được mà không cần cả hai. Xem mục 8.

---

## 5. Cài đặt và chạy

```bash
npm install

# Chạy dev server (cần dev client đã build, xem bên dưới)
npm start

# Build native rồi chạy trên thiết bị
npx expo prebuild --clean
npm run android      # hoặc: npm run ios
```

Lần đầu chạy trên máy mới, phải build native vì dự án dùng native module tự viết —
Expo Go không chạy được.

---

## 6. Kiểm tra — lệnh quan trọng nhất

```bash
npm run verify
```

Chạy ba tầng, phải xanh hết:

| Tầng | Lệnh riêng | Kỳ vọng |
|---|---|---|
| Kiểu TypeScript | `npm run typecheck` | không lỗi |
| Test logic | `npm run test:logic` | **267 test / 13 suite** đạt |
| Đối chiếu Kotlin ↔ TS | `npm run verify:kotlin` | **147 assertion** đạt |

Các lệnh khác:

```bash
npm run test          # tất cả project (logic + ui)
npm run test:ui       # chỉ test component
npm run doctor        # expo-doctor
```

### `verify:kotlin` hoạt động thế nào (không cần Android SDK)

`tools/kotlin-parity/run.sh` biên dịch **6 file Kotlin thuần logic** (không phụ thuộc
Android SDK) bằng `K2JVMCompiler`, rồi chạy `ParityHarness` trên JVM. Harness nạp cùng
bộ input như test TypeScript và so kết quả từng dòng.

> **Cạm bẫy đã gặp và cách xử lý:** `kotlinc.bat` tự suy ra thư mục cài đặt từ **tên
> file dạng 8.3** của chính nó (`for %%i in (%~sf0)`). Trên ổ đĩa đã tắt 8.3, nó tính
> sai `_KOTLIN_HOME` → classpath rỗng → lỗi gây nhầm lẫn
> `Could not find or load main class … Preloader`. Script vì vậy **gọi thẳng
> `java -cp "<KOTLINC_HOME>/lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler`**, bỏ qua
> hoàn toàn lớp bọc `.bat`.

> **Cạm bẫy thứ hai — đừng dùng thư mục build cố định.** Bản đầu của script chạy
> `rm -rf tools/kotlin-parity/.build` trước khi compile. Cách đó hỏng ở hai điểm:
> (1) một số môi trường chặn `rm -rf` trên thư mục trong repo, khiến script thoát
> exit 1 **trước khi compile** — và vì `npm run verify` nối bằng `&&`, toàn bộ cổng
> kiểm tra đổ theo; (2) thư mục cố định có thể sót `.class` cũ khi file nguồn bị đổi
> tên, gây kết quả sai rất khó truy.
> Script nay dùng `mktemp -d` — mỗi lần chạy một thư mục **hoàn toàn mới**, không cần
> xoá gì, không bao giờ có stale class. Việc dọn dẹp là best-effort (`|| true`) nên
> không thể làm hỏng kết quả kiểm tra.

### 6.1 Khắc phục sự cố: `PluginError: Cannot find module`

**Triệu chứng** — `npm run start` (hoặc `expo prebuild`) chết ngay khi khởi động:

```
PluginError: Cannot find module './ios/extensionTemplates'
Require stack:
- plugins\withVpnConfigIos.js
- node_modules\@expo\require-utils\build\load.js
```

Trong khi `npm run typecheck` và `npm run test:logic` **đều xanh**.

**Nguyên nhân** — Expo nạp config plugin qua `@expo/require-utils`, hàm `loadModuleSync`:

1. Biên dịch file `.ts` bằng `ts.transpileModule` với `module: ModuleKind.Preserve`.
   Output **giữ nguyên cú pháp ESM `import`**, không dịch thành `require`.
2. Chạy module dưới một **tên file tổng hợp `.js`**:
   `plugins/withVpnConfigIos.ts` → `plugins/withVpnConfigIos.js`.
3. Việc resolve specifier tương đối vì vậy đi theo **đường CJS**, và đường CJS chỉ dò
   các đuôi trong `Module._extensions` = `.js`, `.json`, `.node`.
   **`.ts` không nằm trong danh sách đó.**

→ `import ... from './ios/extensionTemplates'` (không đuôi) ⇒ `MODULE_NOT_FOUND`.

**Vì sao tsc và Jest không bắt được:** cả hai đều tự dò `.ts` khi resolve — tsc theo
`moduleResolution`, Jest theo `moduleFileExtensions`. Chúng nhìn thấy file thật nên báo
xanh. Chỉ loader của Expo mới dùng tên `.js` tổng hợp.

**Cách sửa** — viết **tường minh đuôi `.ts`** trong specifier:

```ts
// ❌ chết lúc expo start
import { ... } from './ios/extensionTemplates';

// ✅ đúng
import { ... } from './ios/extensionTemplates.ts';
```

kèm `"allowImportingTsExtensions": true` trong `tsconfig.json` (hợp lệ vì base config
của Expo đã đặt `noEmit: true`).

**Cái bẫy kèm theo:** đừng "sửa" bằng cách tạo thêm một file `.js` cùng tên cạnh file
`.ts`. Khi cả hai cùng tồn tại, specifier không đuôi sẽ **âm thầm chọn `.js`** — có thể
là bản build cũ, lệch nội dung với `.ts`.

**Luật rút ra:** *mọi import tương đối bên trong `plugins/` phải có đuôi file tường minh.*
`__tests__/logic/configPluginResolution.test.ts` canh luật này ở bốn tầng, tầng mạnh nhất
gọi thẳng `getConfig()` của `@expo/config` — đúng hàm `expo start` gọi lúc khởi động.

---

## 7. Tài liệu

| File | Nội dung |
|---|---|
| `docs/main-flow-tutorial.md` | **Hướng dẫn đọc code**: kiến trúc, luồng chặn, giải thích từng dòng code Kotlin/Swift, setup từ đầu, cẩm nang ngôn ngữ cho người từ React+TS |
| `docs/ios-extension-setup.md` | Cách thêm target Network Extension — cả luồng tự động và thủ công bằng Xcode |
| `docs/edge-cases.md` | Hành vi ở các trường hợp biên: thu hồi quyền, reboot, on-demand, gói tin hỏng, upstream chết… |
| `docs/release-checklist.md` | Checklist A–G trước khi phát hành, kèm danh sách **điểm mù thật sự** |
| `docs/privacy-policy.md` | Chính sách bảo mật (phải điền ngày + email trước khi phát hành) |
| `docs/data-safety.md` | Đối chiếu từng mục với form Data Safety trên Play Console |

---

## 8. Điều gì ĐÃ kiểm chứng — và điều gì CHƯA

Phần này quan trọng hơn phần còn lại của README. Đọc kỹ trước khi tin bất cứ điều gì.

### Đã chạy thật, có kết quả

- ✅ `npm run typecheck` — sạch
- ✅ `npm run test:logic` — **267 test / 13 suite** đạt
- ✅ `npm run verify:kotlin` — **147 assertion** đạt, Kotlin ↔ TS cho cùng kết quả
- ✅ Logic thuần Kotlin (chuẩn hoá, matcher, DNS message, gói IPv4/UDP) **đã biên dịch
  và chạy** trên JVM
- ✅ Hàm thuần của config plugin (thao tác manifest, plist, entitlements) đã test
- ✅ Toàn bộ tầng JS chạy được qua `DomainBlockerMock`
- ✅ `npx expo config --type public` — Expo resolve được **toàn bộ** config, cả hai
  config plugin nạp thành công (đây là tầng đã bắt được lỗi import thiếu đuôi)
- ✅ `npx expo start` — Metro Bundler khởi động được, không còn `PluginError`

### CHƯA từng chạy — điểm mù thật sự

- ❌ **Gradle build Android chưa từng chạy.** Máy dev không có Android SDK. Kotlin đã
  kiểm bằng harness (logic thuần), nhưng phần phụ thuộc Android SDK — `VpnService`,
  `DomainBlockerModule.kt`, `build.gradle` — **chưa từng được biên dịch**.
- ❌ **Xcode build iOS chưa từng chạy.** Máy dev không có Xcode. Swift đã viết cẩn thận
  và logic dùng chung đã đối chiếu, nhưng **chưa từng được biên dịch**.
- ❌ **Thao tác `project.pbxproj` chưa từng chạy trên file thật.** Đã test bằng đối
  tượng Xcode giả; thư viện `xcode` thật có thể hành xử khác.
- ❌ **Chưa từng chạy trên thiết bị thật.** Mọi hành vi liên quan đến quyền hệ thống,
  foreground service, foreground notification, reboot, on-demand… đều là **suy luận từ
  tài liệu**, chưa phải quan sát.

Nói cách khác: **logic đã được chứng minh, tích hợp thì chưa.** Ba mục ❌ đầu là điều
kiện chặn phát hành — xem mục cuối của `docs/release-checklist.md`.

---

## 9. Hợp đồng JS ↔ Native

Toàn bộ hợp đồng nằm ở `modules/domain-blocker/src/types.ts`. Đây là nguồn sự thật duy
nhất; Kotlin và Swift phải khớp **chính xác từng chuỗi**.

| Loại | Số lượng | Ràng buộc |
|---|---|---|
| `AsyncFunction` | 16 | Tên trong `AsyncFunction("…")` phải trùng `types.ts` |
| Event | 2 | `onVpnStatusChanged`, `onDomainBlocked` |
| `VpnStatus` | 5 | `stopped` `starting` `running` `stopping` `error` |
| `VpnErrorCode` | 7 | Mỗi mã **phải có nơi sinh ra thật** |

### Bất biến "không có mã lỗi chết"

`platformContract.test.ts` quét source Kotlin (mọi `*.kt` trừ `Types.kt`/`VpnConstants.kt`
— hai file đó chỉ *khai báo* hằng số, quét chúng sẽ làm bất biến vô nghĩa) và hai file
Swift, rồi khẳng định **mỗi mã lỗi đều có ít nhất một nơi thực sự ném ra nó**.

Bất biến này đã tìm ra một lỗi hợp đồng thật: `ALREADY_RUNNING` và `NOT_RUNNING` được
khai báo ở cả ba nơi nhưng **không nơi nào sinh ra** — vì cả Kotlin, Swift lẫn mock đều
coi start/stop là idempotent. Sửa đúng là **xoá hai mã đó**, không phải thêm nơi sinh ra
chúng cho test xanh. Việc xoá phải sửa 5 file, và bất biến này giờ canh cả 5.

### Bất đối xứng giữa hai nền tảng — ghi lại, không giấu

| Điểm khác | Android | iOS |
|---|---|---|
| `SERVICE_KILLED` | Có (`onDestroy` của service) | Không sinh ra |
| `UNSUPPORTED_PLATFORM` | Không | Không — do **mock JS** sinh ra khi chạy web |
| `status: "error"` | Native phát trực tiếp | Native **không có** trạng thái error (`NEVPNStatus` không có) → tầng module tự suy ra |
| Độ trễ `onDomainBlocked` | Tức thì (cùng tiến trình) | **≤ 2 giây** — extension là tiến trình riêng, ghi vào App Group rồi module poll |
| Bật lại sau reboot | `BootReceiver` (tuỳ chọn) | On-demand rule của hệ thống (mạnh hơn) |

---

## 10. Giới hạn đã biết của v1

1. **DoH/DoT không bị chặn.** Trình duyệt tự gửi DNS qua HTTPS thì app không thấy truy
   vấn nào. Đây là giới hạn của phương án chặn ở tầng DNS, không phải lỗi. Đã ghi trong
   chính sách bảo mật và có hướng dẫn tắt DoH trong app.
2. **Không chặn được kết nối trực tiếp tới IP.** Ứng dụng đã có sẵn địa chỉ IP thì kết
   nối được mà không cần hỏi DNS.
3. **Đệm DNS tồn tại tối đa 60 giây** (TTL do app đặt). Domain đã phân giải trước khi
   bật VPN vẫn vào được tới khi hết đệm.
4. **Trần 5 000 domain.** Không phải giới hạn thuật toán (đường nóng là O(số label),
   không phụ thuộc số rule) mà là giới hạn I/O: ghi nguyên danh sách thành một chuỗi
   JSON xuống `UserDefaults`/`SharedPreferences`, và extension iOS có giới hạn bộ nhớ
   rất chặt (15–50 MB).
5. **v1 không có:** đồng bộ cloud, lịch chặn theo giờ, chặn theo từng app, thống kê
   lưu lượng chi tiết.

Chi tiết đầy đủ: `docs/edge-cases.md`.

---

## 11. Lộ trình đã đi qua

| Phase | Nội dung |
|---|---|
| 0 | Scaffold Expo + toolchain (TS, NativeWind, Jest 2 project) |
| 1 | UI: 3 tab, component primitives |
| 2 | State: Zustand + MMKV, máy trạng thái VPN |
| 3 | Scaffold native module `domain-blocker` |
| 4 | Android `VpnService` + DNS filtering (Kotlin) |
| 5 | Config plugin Android (manifest + quyền + `specialUse`) |
| 6 | Bridge JS ↔ Native + test end-to-end qua mock |
| 7 | iOS Network Extension (Swift) |
| 8 | Config plugin iOS (entitlements + App Group + extension target) |
| 9 | Bridge & test iOS + đối chiếu hai nền tảng |
| 10 | Edge cases: trần danh sách, thu hồi quyền, reboot, pin, on-demand |
| 11 | Release prep: EAS, tài liệu, chính sách, checklist |

---

## 12. Việc cần làm trước khi phát hành

Đọc `docs/release-checklist.md` và làm hết. Ngắn gọn, ba việc không được bỏ qua:

1. **Build và chạy thật trên Android** (Gradle + thiết bị Android 14+)
2. **Build và chạy thật trên iOS** (Xcode + thiết bị thật, không phải simulator)
3. **Điền thông tin thật** vào `docs/privacy-policy.md` (ngày + email) và dựng URL công khai

---

## Giấy phép

Xem `LICENSE`.
