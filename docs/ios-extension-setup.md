# Thiết lập Network Extension trên iOS

> **Đọc file này khi nào:** khi `npx expo prebuild -p ios` báo không thêm được target,
> hoặc khi bạn muốn hiểu chính xác cái gì được tự động hoá và cái gì không.
>
> File này được tham chiếu từ `plugins/withVpnConfigIos.ts` — khi phần tự động hoá thất bại,
> plugin in ra đường dẫn tới đây.

---

## 1. Vì sao iOS cần một target riêng

Trên Android, `VpnService` chỉ là một class trong app: cùng tiến trình, cùng bộ nhớ, chỉ
cần khai báo trong `AndroidManifest.xml` là xong. Config plugin sửa XML, hết việc.

Trên iOS thì khác về bản chất. Network Extension là một **tiến trình riêng do hệ thống
quản lý**, có:

| Thành phần | Của app chính | Của extension |
|---|---|---|
| Bundle | `com.domainblocker.app` | `com.domainblocker.app.tunnel` |
| Info.plist | của app | riêng, chứa `NSExtensionPointIdentifier` |
| Entitlements | riêng | riêng, cần `packet-tunnel-provider` |
| Bộ nhớ | chia sẻ với JS | **hoàn toàn tách biệt** |
| Vòng đời | do người dùng | do hệ thống |

Hệ quả trực tiếp và quan trọng nhất: **app chính và extension không chia sẻ bộ nhớ**.
Mọi dữ liệu phải đi qua App Group (`UserDefaults(suiteName:)`).

Và vì là target riêng nên nó phải được **thêm vào `project.pbxproj`** — một file định
dạng cũ của Xcode, không có API chính thức. Đây chính là phần không thể kiểm chứng ngoài macOS.

---

## 2. Mức độ tin cậy — đọc trước khi tin

Phần này được viết trên Windows, **không có Xcode**. Cần phân biệt rõ:

### ✅ Đã kiểm chứng (bằng unit test, chạy trên mọi máy)

Chạy `npm run test:logic` — nhóm test `configPluginIos.test.ts` và `platformContract.test.ts`:

- Nội dung `Info.plist` của extension: `NSExtensionPointIdentifier`, `NSExtensionPrincipalClass`,
  `CFBundlePackageType`
- Nội dung entitlements của **cả hai** target (extension và app chính)
- Việc ghi file vào đúng thư mục `ios/DomainBlockerTunnel/`
- Tính idempotent của `applyAppEntitlements` và `applyAppInfoPlist`
- Danh sách file Swift trong plugin khớp với file thật trên đĩa
- Logic của `addExtensionTarget` (dùng một đối tượng Xcode **giả**)

### ⚠️ Chưa kiểm chứng (cần macOS)

- Thao tác thật trên `project.pbxproj` bằng thư viện `xcode`
- Việc Xcode build được target extension
- Việc extension thực sự chạy trên thiết bị

**Bắt buộc kiểm trên máy thật trước khi phát hành.** Xem mục 5.

---

## 3. Quy trình tự động (đường chính)

```bash
npx expo prebuild -p ios --clean
```

Plugin `withVpnConfigIos` chạy 4 bước, theo thứ tự:

1. **`withAppEntitlements`** — thêm `packet-tunnel-provider` và App Group vào entitlements
   của app chính. Hàm thuần, đã test.

2. **`withAppInfoPlist`** — nhúng `DomainBlockerAppGroupId` và `DomainBlockerTunnelDnsAddress`
   vào Info.plist của app chính. Swift đọc lúc chạy, nên không có giá trị nào bị viết cứng
   ở hai nơi.

3. **`withExtensionFiles`** — sinh `ios/DomainBlockerTunnel/` gồm:
   - `Info.plist` (đã test nội dung)
   - `DomainBlockerTunnel.entitlements` (đã test nội dung)
   - 4 file Swift từ `modules/domain-blocker/ios/shared/` (dùng chung hai target)
   - 4 file Swift từ `modules/domain-blocker/ios/extension/` (chỉ cho extension)
   - `ios/DomainBlockerApp.entitlements` (bản tham chiếu, để đối chiếu bằng mắt)

4. **`withExtensionTarget`** — thêm target vào `project.pbxproj` bằng thư viện `xcode`.
   ⚠️ Đây là bước **duy nhất** chưa kiểm chứng.

Kiểm tra kết quả:

```bash
ls ios/DomainBlockerTunnel/
# Info.plist
# DomainBlockerTunnel.entitlements
# VpnConstants.swift  DomainNormalizer.swift  DomainMatcher.swift  SharedBlocklist.swift
# PacketTunnelProvider.swift  DnsProxyEngine.swift  DnsMessage.swift  IpUdpPacket.swift
```

Nếu thiếu file Swift nào, plugin đã in cảnh báo `THIẾU n file Swift` — **đừng bỏ qua
cảnh báo đó**, Xcode sẽ báo lỗi khó hiểu kiểu `cannot find type 'DomainMatcher' in scope`.

---

## 4. Quy trình thủ công (khi bước 4 thất bại)

Chạy prebuild với chế độ bỏ qua phần Xcode — vẫn sinh đủ file để làm tay:

```bash
DOMAIN_BLOCKER_SKIP_XCODE=1 npx expo prebuild -p ios --clean
```

Rồi trong Xcode:

### 4.1. Thêm target

1. Mở `ios/domainblocker.xcworkspace` (mở **workspace**, không phải `.xcodeproj` —
   mở sai sẽ thiếu hết Pods).
2. **File → New → Target… → Network Extension**.
3. Đặt tên chính xác: **`DomainBlockerTunnel`**
   (phải khớp `EXTENSION_TARGET_NAME` trong `plugins/withVpnConfigIos.ts`).
4. Ngôn ngữ **Swift**, **không** chọn "Include UI Extension".
5. Khi Xcode hỏi có muốn activate scheme không → **Cancel** (không cần scheme riêng).
6. Nếu Xcode sinh `PacketTunnelProvider.swift` mẫu → **xoá đi**, ta đã có bản của mình.

### 4.2. Thay Info.plist

Xoá `Info.plist` Xcode vừa sinh, thay bằng bản do plugin tạo:

```bash
cp ios/DomainBlockerTunnel/Info.plist ios/DomainBlockerTunnel/Info.plist
```

Thực ra plugin đã ghi đúng file đó rồi — việc cần làm là **kiểm tra** trong Xcode
(Build Settings của target) rằng:

| Setting | Giá trị bắt buộc | Vì sao |
|---|---|---|
| `INFOPLIST_FILE` | `DomainBlockerTunnel/Info.plist` | trỏ tới file của ta, không phải file Xcode sinh |
| `GENERATE_INFOPLIST_FILE` | **`NO`** | ⚠️ Xcode 13+ mặc định `YES` và sẽ **bỏ qua hoàn toàn** file ta viết. Extension khi đó thiếu `NSExtensionPointIdentifier` và iOS **im lặng không khởi động nó** |
| `PRODUCT_BUNDLE_IDENTIFIER` | `com.domainblocker.app.tunnel` | phải là bundle id app + `.tunnel` |
| `CODE_SIGN_ENTITLEMENTS` | `DomainBlockerTunnel/DomainBlockerTunnel.entitlements` | |
| `IPHONEOS_DEPLOYMENT_TARGET` | `16.4` | trùng với `app.config.ts` |
| `SKIP_INSTALL` | `YES` | |

### 4.3. Thêm file Swift vào target

Kéo toàn bộ file trong `ios/DomainBlockerTunnel/` vào target `DomainBlockerTunnel`.
Trong dialog, chọn **Create groups** (không phải "Create folder references") và
**chỉ tick target `DomainBlockerTunnel`** — các file trong `shared/` về mặt khái niệm
dùng chung, nhưng bản sao trong thư mục extension chỉ thuộc target extension.

### 4.4. Thêm App Group

1. Chọn target app chính → **Signing & Capabilities** → **+ Capability** →
   **App Groups** → thêm `group.com.domainblocker.shared`.
2. Làm y hệt cho target `DomainBlockerTunnel` với **cùng giá trị**.

> ⚠️ **Đây là lỗi nguy hiểm nhất của toàn bộ kiến trúc iOS.**
> Nếu chỉ một trong hai target có App Group, `UserDefaults(suiteName:)` trả về `nil`
> trong extension. Extension **vẫn khởi động**, VPN **vẫn hiện "đang bật"**, nhưng
> danh sách chặn **RỖNG** → không chặn gì cả, và **không có log lỗi nào**.
>
> Mã nguồn đã được viết để phát hiện tình huống này: `SharedBlocklist.loadRules` trả về
> `nil` (khác mảng rỗng) khi App Group không truy cập được, và `PacketTunnelProvider.startTunnel`
> **từ chối bật tunnel** thay vì chạy vô dụng. Màn Chẩn đoán hiển thị `appGroupReachable`.

### 4.5. Thêm Network Extension entitlement

Cả hai target đều cần `com.apple.developer.networking.networkextension` với giá trị
`packet-tunnel-provider`.

> Entitlement này **phải xin qua Apple Developer Portal** — không tự động được duyệt.
> Hãy xin **sớm**, trước khi code xong, vì thời gian duyệt có thể mất vài ngày.

### 4.6. Nhúng extension vào app

Target app chính → **Build Phases** → **+** → **New Copy Files Phase**:

- Destination: **Frameworks**
- Thêm `DomainBlockerTunnel.appex`
- Tick **Code Sign On Copy**
- **Bỏ tick** "Copy only when installing"

Và thêm dependency: app chính → **Build Phases** → **Target Dependencies** →
thêm `DomainBlockerTunnel` (để Xcode build đúng thứ tự).

---

## 5. Kiểm trên máy thật — danh sách bắt buộc

Không có bước nào dưới đây thay thế được bằng test tự động.

### 5.1. Extension có chạy không?

```bash
# Xem log của extension theo subsystem
log stream --predicate 'subsystem == "com.domainblocker.app.tunnel"' --level debug
```

Bật VPN trong app. Phải thấy:

```
Bắt đầu DNS proxy. App Group=group.com.domainblocker.shared đọc được=true
Nạp lại danh sách chặn: N rule.
Tunnel đã sẵn sàng.
```

Nếu **không thấy gì cả** → iOS không khởi động extension. Kiểm theo thứ tự:

1. `NSExtensionPointIdentifier` trong Info.plist có đúng `com.apple.networkextension.packet-tunnel`?
2. `GENERATE_INFOPLIST_FILE` có phải `NO`?
3. `NSExtensionPrincipalClass` có khớp tên class thật (`PacketTunnelProvider`)?

Nếu thấy `đọc được=false` → App Group cấu hình sai. Xem lại 4.4.

### 5.2. Chặn có thật sự hoạt động?

```bash
# Trên thiết bị, dùng terminal (hoặc một app DNS lookup)
nslookup facebook.com 10.111.222.2
```

Kỳ vọng: trả về `0.0.0.0` (chế độ sinkhole).

### 5.3. DNS không bị treo

Mở vài trang web bất kỳ. Nếu web **không vào được**, DNS đang bị treo — kiểm:

- `NEDNSSettings.matchDomains = [""]` có được set không
- `includedRoutes` có đúng là `/32` tới `10.111.222.2` không
- Log có dòng `Timeout 4.0s khi hỏi …` không (nếu có → upstream DNS không tới được)

### 5.4. Thêm rule khi VPN đang bật

Thêm một domain mới trong app. Trong vòng **2 giây**, truy vấn domain đó phải bị chặn
(không cần tắt/bật lại VPN). Nếu không → cơ chế refresh trong `DnsProxyEngine` hỏng.

### 5.5. Tắt VPN thật sự tắt

Bật "tự bật lại" (on-demand) trong Cài đặt, rồi tắt VPN. VPN phải **ở yên trạng thái tắt**.
Nếu nó tự bật lại → `TunnelManager.stop()` không tắt on-demand trước khi dừng.

---

## 6. Những gì mã nguồn đã làm để giảm rủi ro

Vì phần lớn quy trình trên không kiểm chứng được trên máy dev, logic đã được thiết kế
để **thất bại ồn ào** thay vì im lặng:

| Tình huống | Hành vi |
|---|---|
| App Group không truy cập được | `startTunnel` **từ chối bật** (`NEVPNError.configurationInvalid`) thay vì chạy với danh sách rỗng |
| Info.plist thiếu khoá cấu hình | Ghi log `error` kèm tên khoá, dùng giá trị dự phòng |
| Danh sách chặn rỗng | `startVpn` ném `TUNNEL_CONFIG_MISSING` |
| Cấu hình VPN bị xoá khỏi hệ thống | Phát `onVpnStatusChanged` với `status: "error"`, `errorCode: "PERMISSION_REVOKED"` |
| Thiếu file Swift khi prebuild | `console.warn` liệt kê đường dẫn từng file thiếu |
| Không thêm được target | Bắt lỗi, in hướng dẫn trỏ về file này, **không làm sập prebuild** |

---

## 7. Giới hạn đã biết của phương án chặn ở tầng DNS

Ghi lại ở đây để không ai tưởng đây là lỗi cần sửa:

1. **DoH/DoT không bị chặn.** Trình duyệt hiện đại có thể tự gửi DNS qua HTTPS tới
   `1.1.1.1`, bỏ qua hoàn toàn DNS của hệ thống. App không thấy truy vấn nào.
   → Hướng khắc phục trong tương lai: `NEFilterDataProvider` (chặn theo SNI) hoặc
   full tunnel. Cả hai tốn pin hơn đáng kể.

2. **Domain đã phân giải trước khi bật VPN** vẫn dùng được tới khi hết TTL.
   → Giảm nhẹ: response chặn dùng TTL 60 giây.

3. **Không chặn được kết nối trực tiếp tới địa chỉ IP.** Ứng dụng đã có sẵn IP
   (hardcode) kết nối được mà không cần DNS.

4. **Luồng sự kiện chặn có độ trễ tới 2 giây.** Extension là tiến trình riêng, không
   thể gọi `sendEvent`. App chính đọc App Group theo chu kỳ 2 giây.
   → Đây là giới hạn của nền tảng, không phải lựa chọn thiết kế. Android không có độ trễ này.
