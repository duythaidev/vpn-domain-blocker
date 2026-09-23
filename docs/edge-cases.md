# Xử lý biên & giới hạn đã biết

Tài liệu này ghi lại **những gì app làm khi mọi thứ không diễn ra như mong đợi**, và
**những gì app cố tình KHÔNG làm**. Mục đích: người đọc mã nguồn (kể cả chính bạn sáu
tháng sau) không phải suy đoán, và không "sửa" một hành vi vốn là chủ ý.

Nguyên tắc xuyên suốt: **thất bại ồn ào tốt hơn thành công giả.**

---

## 1. Vòng đời VPN

### 1.1. Quyền bị thu hồi ngoài ý muốn

Người dùng có thể vào Cài đặt hệ thống và tắt/xoá VPN bất cứ lúc nào. App không được
gọi. Cách hai nền tảng phát hiện:

| | Android | iOS |
|---|---|---|
| Tín hiệu | `VpnService.onRevoke()` — hệ thống gọi tường minh | Không có. Suy ra từ việc cấu hình VPN **không còn tồn tại** |
| Phát ra | `status: error`, `errorCode: PERMISSION_REVOKED` | `status: error`, `errorCode: PERMISSION_REVOKED` |

⚠️ Trên iOS phải phát `status: "error"`, **không phải** `"stopped"`.
`NEVPNStatus` không có trạng thái lỗi — nếu chỉ phát `stopped` kèm `errorCode`, UI sẽ
hiển thị "Đang tắt" và người dùng mất hẳn hướng dẫn "hãy bật lại để cấp quyền".
Xem `DomainBlockerModule.emitStatus` và test `platformContract.test.ts`.

### 1.2. Trạng thái không được lưu (persist)

`useVpnStore` **cố ý không persist**. Trạng thái VPN là sự thật của hệ điều hành.
Nếu lưu lại rồi mở app sau khi hệ thống đã kill service, ta sẽ hiển thị "Đang chặn"
trong khi thực tế không có gì chạy — sai lệch nguy hiểm về niềm tin.

Thay vào đó, mỗi lần app quay lại foreground, `app/_layout.tsx` gọi `refreshStatus()`.

### 1.3. Service bị hệ thống kill (Android)

`BlockerVpnService` phát `SERVICE_KILLED` khi bị kill ngoài ý muốn (thường do tối ưu pin).
Có lối thoát: màn Cài đặt có nút **xin miễn tối ưu pin**.

Trên iOS không có khái niệm tương đương — extension do hệ thống quản lý vòng đời.

### 1.4. Khởi động lại máy (Android)

`BootReceiver` chỉ tự bật lại khi **cả ba** điều kiện đúng:

1. `autoStartOnBoot` đang bật
2. Danh sách chặn **không rỗng** (bật VPN với danh sách rỗng là vô nghĩa)
3. Quyền VPN vẫn còn (`VpnService.prepare()` trả `null`)

Thiếu điều kiện (3) thì việc bật sẽ thất bại, và người dùng thấy một thông báo lỗi
khó hiểu ngay sau khi khởi động máy — nên ta không thử.

**iOS:** không có khái niệm "khởi động máy". Cài đặt `autoStartOnBoot` ánh xạ sang
**on-demand VPN** — hệ thống tự bật tunnel mỗi khi có mạng. Đây là hành vi **mạnh tay
hơn** Android: kể cả sau khi người dùng tắt tay hoặc chuyển Wi-Fi/4G.

> ⚠️ Hệ quả cần biết: khi on-demand bật, `stopVPNTunnel()` đơn thuần sẽ bị hệ thống
> bật lại ngay. `TunnelManager.stop()` **tắt on-demand trước rồi mới dừng** — đây là
> lý do không được gọi thẳng `connection.stopVPNTunnel()` ở nơi khác.

---

## 2. Trạng thái "VPN bật nhưng không chặn gì"

Đây là **nhóm lỗi nguy hiểm nhất** của app: người dùng tin rằng mình đã được bảo vệ.
Có bốn nguyên nhân khác nhau, và chúng trông giống hệt nhau từ bên ngoài:

| Nguyên nhân | Phát hiện bằng |
|---|---|
| iOS: App Group cấu hình sai ở một trong hai target | `SharedBlocklist.loadRules` trả `nil` (khác mảng rỗng). `startTunnel` **từ chối bật** |
| Danh sách chặn rỗng | `startVpn` ném `TUNNEL_CONFIG_MISSING` |
| Danh sách JS và native lệch nhau | Màn Chẩn đoán so `ruleCount` (native) với số rule (JS) |
| Trình duyệt dùng DoH, bỏ qua DNS hệ thống | Màn Chẩn đoán có mục hướng dẫn tắt DoH |

Điểm thiết kế quan trọng: `loadRules` trả **`nil`** khi App Group không truy cập được,
và trả **mảng rỗng** khi App Group hoạt động nhưng chưa có rule. Hai tình huống này cần
xử lý hoàn toàn khác nhau, và `UserDefaults.stringArray(forKey:)` không phân biệt được
chúng — nên dữ liệu được lưu dạng chuỗi JSON để kiểm tra tường minh.

---

## 3. Biên dữ liệu

### 3.1. Trần danh sách: 5.000 domain

`MAX_DOMAINS` trong `lib/config.ts`. Vượt trần thì **từ chối và nói rõ**, không âm thầm
cắt bớt.

**Vì sao cần trần** (đây là xử lý biên, không phải tối ưu hoá):

- Danh sách được ghi **nguyên vẹn** xuống `SharedPreferences` (Android) và `UserDefaults`
  trong App Group (iOS) mỗi lần đồng bộ.
- `UserDefaults` không được thiết kế cho khối dữ liệu vài MB. Extension iOS có giới hạn
  bộ nhớ rất chặt (thường 15–50 MB) — đọc một chuỗi JSON quá lớn có thể khiến nó bị kill.
- Đường nóng DNS tra cứu **O(số label)**, không phụ thuộc số rule. Nút thắt nằm ở I/O
  và bộ nhớ, **không** ở thuật toán.

`replaceAll` (dùng cho import file) là **chỗ duy nhất âm thầm cắt bớt** — và là có chủ ý,
vì nó nhận dữ liệu từ file người dùng chọn nên không thể hỏi lại từng dòng. Nó **trả về
`{ added, dropped }`** để UI nói rõ với người dùng.

### 3.2. Chuỗi rác trong file import

`replaceAll` bỏ qua dòng không chuẩn hoá được (`8.8.8.8`, chuỗi có dấu tiếng Việt, …) và
**đếm vào `dropped`**. Trùng lặp trong chính file **không** tính là "bị bỏ" — đó là
chuyện bình thường khi người dùng nối hai danh sách, báo nó sẽ khiến thông báo trông
đáng lo hơn thực tế.

### 3.3. Gói tin dị dạng từ mạng

`IpUdpPacket.parse` và `DnsMessage.parseQuery` **không bao giờ ném ngoại lệ** — dữ liệu
đến từ mạng phải coi là không tin cậy. Một gói dị dạng không được phép làm chết luồng đọc
của VPN.

Đã kiểm bằng harness 147 assertion, gồm: QDCOUNT ≠ 1, QR = 1 (đây là response),
tên bị cắt cụt, con trỏ nén tự trỏ về chính nó, con trỏ trỏ về phía sau, label quá dài.

Trên iOS điều này còn quan trọng hơn: **crash của extension khiến iOS TẮT VPN và hiện
cảnh báo hệ thống** cho người dùng.

### 3.4. DNS thượng nguồn chết

`forwardUpstream` thử **lần lượt** từng DNS trong cấu hình. Nếu tất cả thất bại, truy vấn
bị **bỏ** (không trả lời sai) — client sẽ tự thử lại. Timeout 4 giây mỗi DNS.

### 3.5. Vòng lặp vô hạn khi forward (chỉ Android)

Android **bắt buộc** gọi `VpnService.protect(socket)` trước khi gửi ra ngoài. Thiếu nó,
gói đi ra lại bị định tuyến vào chính tunnel → đệ quy vô hạn → DNS chết hoàn toàn.
Đây là lỗi phổ biến nhất khi viết VpnService.

Nếu `protect()` thất bại, truy vấn bị **bỏ**, tuyệt đối không gửi.

iOS không có `protect()`, và **không cần** — nhưng chỉ vì đang dùng split tunnel.
Xem cảnh báo ở đầu `DnsProxyEngine.swift`: đổi `includedRoutes` thành `0.0.0.0/0`
sẽ làm mất tính chất này.

---

## 4. Đồng bộ giữa JS và native

### 4.1. Độ trễ đồng bộ

| | Android | iOS |
|---|---|---|
| Cùng tiến trình | ✅ | ❌ |
| Cơ chế | biến `@Volatile published` — tức thời | App Group + provider message |
| Độ trễ rule mới | tức thời | ≤ 2 giây |

Trên iOS có **hai lớp**, cố ý chồng nhau:

1. App gửi provider message `syncBlocklist` — **đường nhanh**, tức thời
2. Extension tự đọc lại App Group mỗi 2 giây — **lưới an toàn** khi (1) thất bại
   (ví dụ app bị hệ thống kill trước khi kịp gửi)

Lớp (2) là thứ khiến câu "thêm domain rồi quay lại app là đã chặn" luôn đúng.

Gửi provider message thất bại **không phải lỗi** — chỉ ghi log mức `debug` và không ném
ra ngoài. Ném lỗi sẽ khiến `addDomain` trông như thất bại dù thực tế đã ghi xong.

### 4.2. Đồng bộ settings lúc khởi động

`useVpnStore.init()` đẩy settings xuống native **trước** khi hỏi trạng thái, để service
khởi động là đã có sẵn cấu hình.

Thứ tự này quan trọng ở chiều ngược lại với `startVpn`: `startVpn` ghi **danh sách chặn**
xuống native **trước khi** bật tunnel. Nếu bật trước rồi mới ghi, sẽ có một khoảng thời
gian tunnel đang chạy với danh sách **rỗng** — mọi truy vấn DNS đi qua tự do.

### 4.3. Listener và Fast Refresh

`VpnStateRepository` (Android) giữ listener trỏ tới `sendEvent` của module hiện tại.
Khi module bị huỷ (JS reload), `OnDestroy` xoá chúng để không rò rỉ tham chiếu.

`OnDestroy` trên iOS **không** dừng VPN — module bị huỷ khi sửa code không có nghĩa là
người dùng muốn tắt VPN. Tắt ở đó sẽ khiến VPN nhấp nháy mỗi lần lưu file.

### 4.4. Promise bị bỏ rơi (Android)

Nếu module bị huỷ khi đang chờ dialog xin quyền, `OnDestroy` **giải phóng promise** bằng
kết quả thất bại. Không làm vậy, JS sẽ treo vô hạn ở `await requestPermission()`.

---

## 5. Hợp đồng ba nền tảng

Hợp đồng JS ↔ native được triển khai **ba lần**: TypeScript, Kotlin, Swift (cộng thêm
lớp mock). Lệch nhau **không có lỗi biên dịch nào** — chỉ có hành vi sai trên một nền tảng.

`__tests__/logic/platformContract.test.ts` kiểm tra các chuỗi hợp đồng bằng cách **đọc
mã nguồn**:

- Tên hàm: TS ↔ Kotlin ↔ Swift phải trùng khớp từng cái một
- Tên sự kiện: cả hai nền tảng phải khai báo **và thực sự phát** hai sự kiện
- Chuỗi trạng thái và mã lỗi
- Hằng số hạ tầng (địa chỉ tunnel, cổng DNS, App Group id)
- **Không mã lỗi nào là mã chết** — mỗi mã phải có ít nhất một nơi sinh ra nó

> Test "không mã chết" đã thực sự bắt được lỗi: `ALREADY_RUNNING` và `NOT_RUNNING` được
> khai báo từ đầu nhưng cả ba bản triển khai đều xử lý bật/tắt trùng một cách idempotent.
> Hai mã đó đã bị xoá khỏi hợp đồng.

---

## 6. Giới hạn đã biết của v1

Ghi lại để không ai tưởng đây là lỗi cần sửa:

1. **DoH/DoT không bị chặn.** Trình duyệt có thể tự gửi DNS qua HTTPS, bỏ qua DNS hệ thống.
   → Hướng khắc phục tương lai: `NEFilterDataProvider` (chặn theo SNI) hoặc full tunnel.
   Cả hai tốn pin hơn đáng kể.

2. **Domain đã phân giải trước khi bật VPN** vẫn dùng được tới khi hết TTL.
   → Giảm nhẹ: response chặn dùng TTL 60 giây.

3. **Không chặn được kết nối trực tiếp tới IP.** Ứng dụng đã có sẵn IP kết nối được
   mà không cần DNS.

4. **Chỉ hỗ trợ IPv4.** Gói IPv6 bị bỏ qua. Tunnel chỉ định tuyến tới DNS server IPv4
   nên hệ điều hành gửi truy vấn qua IPv4.

5. **Luồng sự kiện chặn trên iOS trễ tới 2 giây** (extension là tiến trình riêng).
   Android không có độ trễ này.

6. **Chưa có: đồng bộ cloud, chặn theo lịch, chặn theo từng app, thống kê lưu lượng.**
   Đây là những mục nằm ngoài phạm vi v1 theo kế hoạch.
