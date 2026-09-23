# Chính sách bảo mật — Domain Blocker

**Cập nhật lần cuối:** <!-- điền ngày phát hành -->
**Liên hệ:** <!-- điền email liên hệ thật trước khi phát hành -->

> ⚠️ **Trước khi phát hành:** phải điền ngày và email liên hệ. Google Play và App Store
> đều yêu cầu một URL công khai trỏ tới chính sách này, không chấp nhận file local.

---

## Tóm tắt trong một câu

**App không thu thập, không lưu trữ và không gửi đi bất kỳ dữ liệu nào của bạn.**
Danh sách domain bạn chặn và mọi cấu hình đều chỉ nằm trên thiết bị của bạn.

---

## 1. Chúng tôi thu thập gì

**Không gì cả.**

Cụ thể, app KHÔNG thu thập:

- Tên, email, số điện thoại hay bất kỳ thông tin định danh nào
- Danh sách domain bạn chặn
- Lịch sử duyệt web hoặc lịch sử truy vấn DNS
- Vị trí
- Mã nhận dạng thiết bị (IDFA, GAID, hay bất kỳ mã nào khác)
- Dữ liệu phân tích, telemetry, crash report

App **không có** SDK quảng cáo, SDK phân tích, hay bất kỳ thư viện bên thứ ba nào
thu thập dữ liệu.

---

## 2. App hoạt động như thế nào

Để hiểu vì sao app cần quyền VPN, cần biết nó làm gì:

```
Trình duyệt hỏi "facebook.com là gì?"
        │
        ▼
App chặn truy vấn này NGAY TRÊN THIẾT BỊ
        │
        ├─ Nếu domain có trong danh sách bạn đã thêm → trả về địa chỉ rỗng (chặn)
        │
        └─ Nếu không → chuyển tiếp tới DNS server bạn đã chọn (mặc định 1.1.1.1)
```

Ba đặc điểm quan trọng:

**a) App chỉ định tuyến lưu lượng DNS.**
Không phải toàn bộ lưu lượng mạng. Kỹ thuật này gọi là **split tunnel**: chỉ các gói tin
DNS đi qua app. Mọi lưu lượng khác (web, video, ứng dụng) đi thẳng ra Internet, **không
qua app**. Vì vậy app không thể đọc nội dung bạn truy cập, chỉ thấy *tên miền* bạn hỏi.

**b) Danh sách chặn nằm hoàn toàn trên thiết bị.**
Không có server nào của chúng tôi. Danh sách được lưu trong bộ nhớ riêng của app
(Android: `SharedPreferences`; iOS: `UserDefaults` trong App Group dùng chung giữa app
và extension). Không có gì được gửi đi.

**c) DNS server bạn chọn là của bên thứ ba.**
Mặc định app dùng `1.1.1.1` (Cloudflare) và `8.8.8.8` (Google). Khi một domain **không**
bị chặn, truy vấn được chuyển tiếp tới các server này — nghĩa là họ thấy truy vấn đó,
đúng như khi bạn không dùng app. Bạn có thể đổi DNS server trong phần Cài đặt, hoặc
dùng DNS server của riêng bạn.

> Đây là lựa chọn có chủ ý và cần nói rõ: **chặn ở tầng DNS nghĩa là nhà cung cấp DNS
> vẫn thấy các domain bạn không chặn.** Nếu bạn muốn tránh điều đó, hãy dùng DNS server
> bạn tin tưởng, hoặc bật DoH (nhưng khi đó app không chặn được — xem mục 5).

---

## 3. Quyền app yêu cầu

### Android

| Quyền | Vì sao cần |
|---|---|
| `INTERNET` | Chuyển tiếp truy vấn DNS chưa bị chặn tới DNS server |
| `ACCESS_NETWORK_STATE` | Biết khi nào có mạng để không chuyển tiếp vô ích |
| `FOREGROUND_SERVICE` | Duy trì VPN khi app ở nền (bắt buộc từ Android 8) |
| `FOREGROUND_SERVICE_SPECIAL_USE` | Khai báo loại foreground service (bắt buộc từ Android 14) |
| `POST_NOTIFICATIONS` | Hiện thông báo "đang chặn" (bắt buộc từ Android 13) |
| `RECEIVE_BOOT_COMPLETED` | Tự bật lại VPN sau khi khởi động máy — **chỉ khi bạn bật tuỳ chọn này** |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Tránh bị hệ thống tắt VPN — **chỉ khi bạn bấm nút xin miễn** |
| Quyền VPN (`VpnService`) | Dựng tunnel cục bộ. **Không** kết nối tới server nào |

### iOS

| Quyền | Vì sao cần |
|---|---|
| Network Extension (`packet-tunnel-provider`) | Dựng tunnel cục bộ. **Không** kết nối tới server nào |
| App Group | Chia sẻ danh sách chặn giữa app và extension. Đây là vùng dữ liệu **riêng của app**, hệ thống không đọc được |

---

## 4. Dữ liệu được lưu trên thiết bị

| Dữ liệu | Nơi lưu | Xoá bằng cách nào |
|---|---|---|
| Danh sách domain bạn chặn | Bộ nhớ riêng của app | Nút "Xoá toàn bộ dữ liệu" trong Cài đặt, hoặc gỡ app |
| Cấu hình (DNS server, chế độ chặn, …) | Bộ nhớ riêng của app | Như trên |
| Số lần chặn / domain bị chặn gần đây | Bộ nhớ riêng của app | Như trên, hoặc nút "Đặt lại bộ đếm" |

Tất cả dữ liệu này **chỉ nằm trên thiết bị**. Gỡ app là xoá hết.

---

## 5. Giới hạn cần biết

**DoH/DoT không bị chặn.** Trình duyệt hiện đại có thể tự gửi truy vấn DNS qua HTTPS
(DoH) hoặc TLS (DoT), bỏ qua DNS của hệ thống. Khi đó app không thấy truy vấn nào và
**không chặn được**. Đây là giới hạn của phương án chặn ở tầng DNS, không phải lỗi.

**Domain đã được phân giải trước khi bật VPN** vẫn truy cập được cho tới khi hết bộ đệm
(đệm có thời hạn 60 giây).

**Không chặn được kết nối trực tiếp tới địa chỉ IP.** Nếu một ứng dụng đã có sẵn địa chỉ
IP, nó kết nối được mà không cần hỏi DNS.

---

## 6. Trẻ em

App không dành cho trẻ dưới 13 tuổi và không thu thập dữ liệu từ bất kỳ ai, kể cả trẻ em.

---

## 7. Thay đổi chính sách

Nếu chính sách này thay đổi, ngày "Cập nhật lần cuối" ở đầu tài liệu sẽ đổi. Vì app
không thu thập dữ liệu, mọi thay đổi theo hướng thu thập dữ liệu sẽ là thay đổi lớn và
sẽ được thông báo trong bản cập nhật app.

---

## 8. Liên hệ

<!-- ĐIỀN THÔNG TIN THẬT TRƯỚC KHI PHÁT HÀNH -->
Email: `<!-- email@example.com -->`

---

## Phụ lục: vì sao app không cần internet để chặn

Có thể bạn thắc mắc: nếu app chặn ở tầng DNS và mọi thứ nằm trên thiết bị, vì sao cần
quyền `INTERNET`?

Vì khi một domain **không** bị chặn, app phải chuyển tiếp truy vấn tới DNS server thật
để bạn vào được trang web đó. Quyền `INTERNET` chỉ dùng cho việc đó — nó **không** dùng
để gửi dữ liệu của bạn đi đâu cả.

Nếu bạn tò mò, có thể tự kiểm chứng: bật chế độ máy bay, thêm domain vào danh sách chặn,
rồi thử truy cập. Domain bị chặn vẫn bị chặn (vì việc chặn diễn ra trên thiết bị), nhưng
các trang khác sẽ không vào được (vì không có mạng để chuyển tiếp).
