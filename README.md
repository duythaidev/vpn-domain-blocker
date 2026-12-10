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

| Thành phần | Phiên bản | Ghi chú |
|---|---|---|
| Node | ≥ 22 | |
| JDK | ≥ 17 | cho `verify:kotlin` và Gradle |
| Kotlin compiler | 1.x | đặt ở `../.tools/kotlinc` hoặc đặt biến `KOTLINC` |
| Android SDK | API 35 | **chỉ cần khi build app**, không cần cho `npm run verify` |
| Xcode | 15+ | chỉ cần khi build iOS |
| Apple Developer Program | có trả phí | **bắt buộc** để xin entitlement Network Extension |

> Máy phát triển dự án này là Windows, **không có Android SDK và không có Xcode**.

---

## Cài đặt và chạy

```bash
npm install

# Chạy dev server (cần dev client đã build, xem bên dưới)
npm start

# Build native rồi chạy trên thiết bị
npx expo prebuild --clean
npm run android      # hoặc: npm run ios
```

## Giấy phép

Xem `LICENSE`.
