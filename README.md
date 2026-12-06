# TIDE Domain Blocker

App mobile chặn tên miền bằng DNS ngay trên điện thoại. Bạn tự quản lý danh sách
tên miền, còn app lo phần còn lại. Không server, không tài khoản, không dữ liệu gửi đi.

## Giới thiệu sản phẩm

TIDE tạo một VPN cục bộ chỉ để lọc truy vấn DNS. Khi một tên miền nằm trong danh sách,
app trả về địa chỉ chặn. Khi không nằm trong danh sách, truy vấn được chuyển tiếp tới
DNS server bạn chọn. Mọi lưu lượng khác vẫn đi thẳng, app không đọc nội dung bạn truy cập.

### Điểm nổi bật

- Chặn theo tên miền hoặc mẫu `*.example.com`, do bạn thêm và xoá bất kỳ lúc nào.
- Lọc DNS cục bộ, không cần root, không qua máy chủ trung gian.
- Chỉ một tuyến DNS đi qua app. Web, video và ứng dụng khác không bị ảnh hưởng.
- Xem số liệu và lịch sử chặn theo từng cửa sổ thời gian.
- Ưu tiên Android, iOS đang hoàn thiện.

## Giao diện

<p align="center">
  <img src="docs/screenshots/home.png" width="260" alt="Màn Chặn" />
  <img src="docs/screenshots/activity.png" width="260" alt="Màn Hoạt động" />
</p>

**Trái:** màn Chặn, nơi bật tắt bảo vệ và quản lý tên miền.  
**Phải:** màn Hoạt động, nơi xem số liệu và lịch sử chặn.

---

## 1. App làm gì và làm bằng cách nào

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

**Điểm mấu chốt về kỹ thuật: split tunnel.** App **không** định tuyến toàn bộ
lưu lượng mạng. Nó chỉ thêm **một tuyến `/32` duy nhất** trỏ tới địa chỉ DNS cục bộ
`10.111.222.2`. Mọi lưu lượng khác (web, video, ứng dụng) đi thẳng ra Internet, không
qua app. Vì vậy app không thể đọc nội dung bạn truy cập, nó chỉ thấy tên miền, và chỉ
khi thiết bị đang hỏi DNS.

Đây là lý do app cần quyền `VpnService` / Network Extension mà **không** phải là VPN
thương mại: không có máy chủ nào, không có gì được gửi đi.

---

## 2. Kiến trúc

### Sơ đồ tầng

```
┌─────────────────────────────────────────────────────────────┐
│  UI  (app/, components/)                                    │
│  expo-router, NativeWind, gluestack-style primitives        │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│  STATE  (stores/)                                           │
│  Zustand + persist → MMKV (fallback in-memory)              │
│  useDomainStore, useSettingsStore, useVpnStore              │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│  LOGIC DÙNG CHUNG  (lib/)                                   │
│  normalize.ts   ← nguồn sự thật của việc chuẩn hoá domain   │
│  matcher.ts     ← thuật toán so khớp hậu tố (suffix-walk)   │
│  stateMachine.ts, schema/, sync/, query/                   │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│  BRIDGE  (modules/domain-blocker/src/)                      │
│  types.ts, index.ts (DomainBlockerClient), Mock             │
│  ── hợp đồng chuỗi: 16 hàm, 2 event, 7 mã lỗi, 5 status    │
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
Đây là điều đáng lẽ không nên có, nhưng đường nóng DNS chạy trong tiến trình native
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
│       ├── index.tsx             #   màn Chặn, danh sách domain
│       ├── activity.tsx          #   màn Hoạt động, lịch sử chặn
│       ├── settings.tsx          #   DNS, chế độ chặn, tuỳ chọn hệ thống
│       └── diagnostics.tsx       #   trạng thái native, đối chiếu ruleCount
│
├── components/                   # UI tái sử dụng
│   ├── AddDomainForm.tsx         #   RHF + Zod + lazyZodResolver
│   ├── DomainListItem.tsx
│   ├── HeroHeader.tsx
│   ├── ProtectionCard.tsx
│   ├── QuickActions.tsx
│   ├── ActivityFeed.tsx
│   ├── FeedRow.tsx
│   ├── MenuSheet.tsx
│   └── ui/                       #   Button, Card, Badge, Input, FormInput, SwitchRow
│                                 #   ElevationStack, PagePeelSheet, IconTile3D, Orb
│                                 #   GlassCard, FloatingTabBar, StatTile
│
├── stores/                       # Zustand
│   ├── useDomainStore.ts         #   danh sách chặn + trần MAX_DOMAINS
│   ├── useSettingsStore.ts       #   cấu hình, validate IPv4 trước khi xuống native
│   └── useVpnStore.ts            #   trạng thái VPN, bộ đếm, sự kiện chặn
│
├── lib/                          # logic thuần, không phụ thuộc React
│   ├── config.ts                 #   đọc Constants.expoConfig.extra
│   ├── design/tokens.ts          #   màu, kích thước, chuyển động
│   ├── domain/
│   │   ├── normalize.ts          #   NGUỒN SỰ THẬT của chuẩn hoá domain
│   │   ├── matcher.ts            #   thuật toán so khớp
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
│   │   ├── types.ts              #   HỢP ĐỒNG: hàm, event, mã lỗi, status
│   │   ├── index.ts              #   DomainBlockerClient (chọn native hay mock)
│   │   └── DomainBlockerMock.ts  #   harness in-memory
│   ├── android/src/main/java/expo/modules/domainblocker/
│   │   ├── BlockerVpnService.kt  #   VpnService + foreground + onRevoke
│   │   ├── DnsProxy.kt           #   vòng đọc gói tin, tra matcher, trả lời
│   │   ├── DnsMessage.kt         #   parse/build DNS (RFC 1035), xử lý con trỏ nén
│   │   ├── IpUdpPacket.kt        #   dựng gói IPv4/UDP, checksum
│   │   ├── DomainNormalizer.kt   #   bản sao #2
│   │   ├── DomainMatcher.kt      #   bản sao #2
│   │   ├── DomainBlockerModule.kt#   16 AsyncFunction + Events
│   │   ├── BlocklistStore.kt, SettingsStore.kt, VpnStateRepository.kt
│   │   ├── NotificationHelper.kt, BootReceiver.kt, Types.kt, VpnConstants.kt
│   ├── ios/
│   │   ├── shared/               #   dùng chung app ↔ extension
│   │   │   ├── DomainNormalizer.swift  # bản sao #3
│   │   │   ├── DomainMatcher.swift     # bản sao #3
│   │   │   ├── SharedBlocklist.swift   # App Group UserDefaults
│   │   │   └── VpnConstants.swift      # tên plist key, status, mã lỗi
│   │   ├── extension/            #   CHỈ extension target biên dịch
│   │   │   ├── PacketTunnelProvider.swift  # NEPacketTunnelProvider
│   │   │   ├── DnsProxyEngine.swift        # engine ~640 dòng
│   │   │   ├── DnsMessage.swift, IpUdpPacket.swift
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
└── docs/
    └── screenshots/              #   ảnh demo Chặn và Hoạt động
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

Lần đầu chạy trên máy mới, phải build native vì dự án dùng native module tự viết,
Expo Go không chạy được.

---

## 6. Kiểm tra và các lệnh quan trọng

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

## Giấy phép

Xem `LICENSE`.
