# Checklist trước khi phát hành

Đánh dấu từng mục khi đã **thực sự chạy** — không đánh dấu dựa trên suy đoán.

---

## A. Cổng kiểm tra tự động

Chạy một lệnh, phải xanh hết:

```bash
npm run verify
```

Gồm ba tầng:

| Tầng | Lệnh | Kỳ vọng |
|---|---|---|
| Kiểu TypeScript | `npm run typecheck` | không lỗi |
|  Test logic (13 suite) | `npm run test:logic` | 267 test đạt |
| Đối chiếu Kotlin ↔ TypeScript | `npm run verify:kotlin` | 147 assertion đạt |

- [ ] `npm run verify` xanh, chạy trên máy sạch (không phải máy đã cài đủ thứ)
- [ ] `npx expo config --type public` chạy được — bắt lỗi import thiếu đuôi trong `plugins/`
- [ ] `npx expo start` khởi động được Metro Bundler, không có `PluginError`
- [ ] `npx expo-doctor` không có cảnh báo nghiêm trọng

> ⚠️ Ba tầng trong bảng trên **không** kiểm chứng được: Gradle build Android, Xcode build
> iOS, và hành vi trên thiết bị thật. Ba mục B, C, D dưới đây là bắt buộc, không thay thế được.
>
> ℹ️ Riêng nhóm lỗi "config plugin nạp không được" (ví dụ import tương đối thiếu đuôi
> `.ts`) **đã** được `npm run verify` phủ — xem
> `__tests__/logic/configPluginResolution.test.ts` và README mục 6.1.

---

## B. Android — build & chạy thật

```bash
npx expo prebuild -p android --clean
npx expo run:android --device
```

- [ ] Gradle build thành công (chưa từng chạy trên máy dev — không có Android SDK)
- [ ] Manifest sau prebuild có `BlockerVpnService` với `foregroundServiceType="specialUse"`
- [ ] Manifest có `<property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE">`
- [ ] `BootReceiver` có mặt và `exported="true"` (cần thiết để nhận `BOOT_COMPLETED`)
- [ ] Bật VPN → dialog xin quyền hiện ra → đồng ý → VPN bật
- [ ] Notification foreground hiện, có nút "Tắt"
- [ ] `nslookup facebook.com 10.111.222.2` trên thiết bị trả `0.0.0.0`
- [ ] Mở web bình thường **không bị chậm** (kiểm tra split tunnel hoạt động)
- [ ] Thêm domain khi VPN đang bật → có hiệu lực **ngay** (không cần tắt/bật lại)
- [ ] Xoá domain → domain đó vào được trở lại
- [ ] Tắt VPN → web vào được bình thường
- [ ] Bật "tự bật lại sau khởi động" → khởi động lại máy → VPN tự bật
- [ ] Tắt app khỏi recent apps → VPN **vẫn chạy** (foreground service)
- [ ] Vào Cài đặt hệ thống thu hồi quyền VPN → app hiện lỗi `PERMISSION_REVOKED`
- [ ] Xin miễn tối ưu pin → trạng thái đổi thành "đã miễn"
- [ ] Màn Chẩn đoán: `ruleCount` (native) khớp số rule trong app
- [ ] Kiểm tra trên **Android 14** trở lên (yêu cầu `specialUse` khắt khe nhất)

---

## C. iOS — build & chạy thật

```bash
npx expo prebuild -p ios --clean
npx expo run:ios --device
```

Phần cấu hình Xcode có thể phải làm tay — xem `docs/ios-extension-setup.md`.

- [ ] Đã **xin entitlement Network Extension** trên Apple Developer Portal (duyệt có thể mất vài ngày)
- [ ] Target `DomainBlockerTunnel` tồn tại trong `project.pbxproj`
- [ ] `GENERATE_INFOPLIST_FILE = NO` cho target extension
- [ ] App Group `group.com.domainblocker.shared` có ở **CẢ HAI** target
- [ ] Extension đã được nhúng vào app (Copy Files → Frameworks → Code Sign On Copy)
- [ ] `log stream --predicate 'subsystem == "com.domainblocker.app.tunnel"'` thấy dòng
      `Bắt đầu DNS proxy … đọc được=true`
- [ ] Bật VPN → dialog hệ thống → đồng ý → VPN bật
- [ ] `nslookup facebook.com 10.111.222.2` trên thiết bị trả `0.0.0.0`
- [ ] Mở web bình thường **không bị chậm**
- [ ] Thêm domain khi VPN đang bật → có hiệu lực **trong vòng 2 giây**
- [ ] Tắt VPN khi on-demand đang bật → VPN **ở yên trạng thái tắt**
- [ ] Xoá cấu hình VPN trong Cài đặt hệ thống → app hiện `PERMISSION_REVOKED`
- [ ] Màn Chẩn đoán hiển thị `appGroupReachable = true`
- [ ] Thử nghiệm **trên thiết bị thật**, không chỉ simulator (simulator không chạy
      Network Extension đầy đủ)

---

## D. Kiểm thử chấp nhận — hành vi người dùng thấy

- [ ] Dán `https://www.facebook.com/feed?x=1` vào ô nhập → lưu thành `www.facebook.com`
- [ ] Nhập `*.example.com` → chặn `a.example.com` nhưng **không** chặn `example.com`
- [ ] Nhập `example.com` khi đã có `*.example.com` → cảnh báo dư thừa nhưng **vẫn thêm**
- [ ] Nhập domain trùng → báo "đã có trong danh sách"
- [ ] Nhập `8.8.8.8` → báo không chặn được IP
- [ ] Nhập chuỗi có dấu tiếng Việt → báo chỉ hỗ trợ ASCII
- [ ] Tắt app hoàn toàn → VPN vẫn chặn (native tự giữ danh sách)
- [ ] Mở lại app sau khi hệ thống kill → trạng thái hiển thị **đúng** (không hiển thị
      "đang chặn" khi thực tế đã tắt)
- [ ] Màn Chẩn đoán: DNS probe cho kết quả khớp với hành vi thật
- [ ] Bật DoH trong Chrome → xác nhận chặn **không** còn hiệu lực, và app có hướng dẫn
      tắt DoH (đây là giới hạn đã biết, không phải lỗi)

---

## E. Tài liệu

- [ ] `README.md` mô tả đúng cách build và kiến trúc
- [ ] `docs/ios-extension-setup.md` khớp với thực tế đã làm
- [ ] `docs/edge-cases.md` đã cập nhật nếu có hành vi mới
- [ ] `docs/privacy-policy.md` đã điền thông tin liên hệ thật
- [ ] `docs/data-safety.md` đã đối chiếu với bảng khai báo thật trên Play Console

---

## F. Chuẩn bị cửa hàng

### Chung

- [ ] Icon 1024×1024 (không có alpha) cho App Store
- [ ] Icon 512×512 cho Play Store
- [ ] Feature graphic 1024×500 (Play)
- [ ] Ít nhất 4 ảnh chụp màn hình mỗi kích cỡ
- [ ] Mô tả ngắn (80 ký tự) + mô tả đầy đủ (4000 ký tự)
- [ ] `version` trong `app.config.ts` đã tăng
- [ ] `extra.eas.projectId` đã thay bằng project id thật

### Riêng Google Play

- [ ] **Data Safety form** — đối chiếu `docs/data-safety.md`
- [ ] **Khai báo VpnService**: Play yêu cầu giải trình vì sao dùng `VpnService`.
      Nội dung cần nêu rõ: chặn ở tầng DNS, split tunnel, **không** thu thập hay
      chuyển tiếp dữ liệu người dùng.
- [ ] **Foreground service type `specialUse`**: cần mô tả lý do trong Play Console.
- [ ] Chính sách bảo mật có URL công khai (không được để file local)
- [ ] Target API level đáp ứng yêu cầu hiện hành của Play (hiện là 35)
- [ ] Đã kiểm tra trên Android 14+ (nơi yêu cầu `specialUse` được thực thi)

### Riêng App Store

- [ ] **Khai báo sử dụng Network Extension** trong App Review Notes
- [ ] Giải thích rõ đây là **chặn nội dung do người dùng tự cấu hình** — không phải
      VPN thương mại, không có server, không thu thập dữ liệu
- [ ] App Privacy: khai báo **không thu thập dữ liệu**
- [ ] TestFlight: thử trên thiết bị thật trước khi submit
- [ ] Ghi chú cho reviewer: cách bật VPN và kiểm tra chặn (kèm domain thử nghiệm)

---

## G. Sau khi phát hành

- [ ] Theo dõi crash report 48 giờ đầu
- [ ] Kiểm tra tỉ lệ người dùng bật VPN thành công (nếu có analytics — hiện chưa có)
- [ ] Theo dõi phản hồi về "bật VPN mà không chặn được" → đây là dấu hiệu của nhóm lỗi
      "VPN bật nhưng không chặn gì" trong `docs/edge-cases.md`
- [ ] Chuẩn bị kế hoạch cho DoH (giới hạn lớn nhất của v1)

---

## Những gì KHÔNG được bỏ qua

Ba mục sau là điểm mù thật sự của quy trình phát triển này — code được viết trên một
máy Windows không có Android SDK và không có Xcode:

1. **Chưa từng chạy Gradle build.** Kotlin đã được kiểm bằng harness 147 assertion
   (logic thuần), nhưng phần phụ thuộc Android SDK (`VpnService`, module, Gradle) chưa
   từng biên dịch.
2. **Chưa từng chạy Xcode build.** Swift đã được viết cẩn thận và logic dùng chung đã
   được đối chiếu, nhưng chưa từng biên dịch.
3. **Thao tác `project.pbxproj` chưa từng chạy thật.** Đã test bằng đối tượng Xcode giả,
   nhưng thư viện `xcode` thật có thể hành xử khác.

**Không được phát hành trước khi cả ba mục này được kiểm trên máy thật.**
