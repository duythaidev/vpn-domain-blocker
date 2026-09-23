# Data Safety — đối chiếu với form khai báo trên Google Play Console

Tài liệu này để **copy sang form**, không phải để đọc cho vui. Mỗi mục dưới đây
tương ứng một câu hỏi thật trong Play Console → App content → Data safety.

> **Nguyên tắc đọc form:** Play định nghĩa "thu thập" (collect) là dữ liệu **được
> truyền ra khỏi thiết bị** hoặc **truy cập được từ bên ngoài thiết bị**. Dữ liệu chỉ
> nằm trong bộ nhớ riêng của app, không ai ngoài app đọc được, **không tính là thu thập**.
> Đây là điểm dễ khai sai nhất và cũng là điểm quyết định toàn bộ tài liệu này.

---

## 0. Tóm tắt câu trả lời

| Câu hỏi | Trả lời |
|---|---|
| App có thu thập hoặc chia sẻ dữ liệu người dùng không? | **Không** |
| Dữ liệu thu thập có được mã hoá khi truyền? | **Không áp dụng** (không có dữ liệu nào được truyền đi) |
| Có cung cấp cách để người dùng yêu cầu xoá dữ liệu? | **Có** — nút "Xoá toàn bộ dữ liệu" trong Cài đặt, và gỡ app |
| App có tuân thủ Play Families Policy? | **Có** (app không nhắm tới trẻ em và không thu thập dữ liệu) |

Nếu form bắt chọn, chọn **"No"** ở câu đầu tiên. Toàn bộ mục 1–4 dưới đây là phần
giải trình cho lựa chọn đó, để nếu bị review hỏi lại thì có căn cứ trả lời.

---

## 1. Từng loại dữ liệu trong form — app này chạm tới cái gì

Form liệt kê 14 nhóm. Đây là bảng đối chiếu **đầy đủ**, kể cả những nhóm app không
chạm tới — cố ý, để người đọc không phải tự suy.

| # | Nhóm dữ liệu | App có? | Ghi chú |
|---|---|---|---|
| 1 | **Vị trí** (Location) | Không | Không xin quyền vị trí, không đọc GPS |
| 2 | **Thông tin cá nhân** (Personal info) | Không | Không có tài khoản, không có form nhập tên/email/SĐT |
| 3 | **Thông tin tài chính** (Financial info) | Không | Không có thanh toán, không có IAP |
| 4 | **Sức khoẻ & thể lực** | Không | Không xin quyền, không đọc sensor |
| 5 | **Tin nhắn** (Messages) | Không | Không xin quyền SMS, không đọc thông báo |
| 6 | **Ảnh & video** | Không | Không xin quyền thư viện ảnh |
| 7 | **Tệp & tài liệu** (Files) | **Một phần** | Xem mục 2 — chỉ đọc file **do người dùng tự chọn** để nhập danh sách |
| 8 | **Âm thanh** | Không | — |
| 9 | **Lịch** | Không | — |
| 10 | **Danh bạ** | Không | — |
| 11 | **Hoạt động trong app** (App activity) | Không | Không có analytics, không log thao tác người dùng ra ngoài |
| 12 | **Lịch sử duyệt web** (Web browsing) | **KHÔNG** — xem mục 3 | Đây là mục dễ bị khai sai nhất, đọc kỹ |
| 13 | **Hiệu năng & lỗi** (App info and performance) | Không | Không có crash reporter, không có telemetry |
| 14 | **Mã thiết bị** (Device or other IDs) | Không | Không đọc GAID/IDFA/Android ID |

**Chỉ có mục 7 và mục 12 cần giải trình.** Hai mục đó là mục 2 và mục 3 dưới đây.

---

## 2. Mục 7 — "Tệp & tài liệu": tại sao là "một phần", và tại sao vẫn không phải thu thập

App có tính năng nhập danh sách chặn từ file (người dùng chọn file, app đọc từng dòng
domain rồi thêm vào danh sách).

| Câu hỏi của form | Trả lời | Vì sao |
|---|---|---|
| Thu thập hay chia sẻ? | **Không thu thập, không chia sẻ** | File được đọc **trên thiết bị**, nội dung không rời khỏi máy |
| Có bắt buộc không? | Không bắt buộc | Là tính năng phụ; người dùng vẫn dùng app bình thường nếu không dùng |
| Mục đích? | Chức năng app (App functionality) | — |

**Điểm mấu chốt:** quyền đọc file ở đây hoạt động theo cơ chế *document picker* của hệ
điều hành — người dùng tự chọn file nào thì app chỉ thấy đúng file đó, không quét được
toàn bộ bộ nhớ. Và nội dung file chỉ được **biến thành danh sách domain** rồi lưu local;
file gốc không bị sao chép, không bị gửi đi.

Nếu bản phát hành **không** kèm tính năng nhập file, đánh dấu mục 7 là "Không" và bỏ
qua phần này.

---

## 3. Mục 12 — "Lịch sử duyệt web": câu trả lời là KHÔNG, và đây là lý do

Đây là chỗ gần như chắc chắn sẽ bị reviewer hỏi, vì app dùng `VpnService` và nhìn thấy
truy vấn DNS. Cần trả lời **"Không"**, và cần hiểu vì sao trả lời đó là đúng.

### App có thấy tên miền người dùng truy cập không? — Có.

Đúng. Ở tầng DNS, app nhìn thấy **tên miền** trong truy vấn (ví dụ `facebook.com`).
Không phải nội dung trang, không phải URL đầy đủ, không phải dữ liệu gửi/nhận — chỉ
tên miền, và chỉ khi thiết bị đang hỏi DNS.

### Vậy tại sao vẫn khai "không thu thập lịch sử duyệt web"?

Vì **"thu thập" trong form nghĩa là dữ liệu rời khỏi thiết bị**. Ba lý do cụ thể:

1. **Tên miền chỉ tồn tại trong RAM, trong lúc xử lý gói tin.** Không được ghi vào
   bất kỳ đâu dưới dạng lịch sử duyệt web. Không có bảng "domain X được hỏi lúc Y".
2. **Không có server của nhà phát triển.** Không có backend, không có API, không có
   endpoint nào để gửi dữ liệu tới. Đây là điều kiểm chứng được: đọc `AndroidManifest.xml`
   sẽ thấy không có địa chỉ nào của chúng tôi.
3. **Thứ duy nhất được lưu là *số đếm* và *danh sách chặn do người dùng tự nhập*.**
   Cả hai đều nằm trong bộ nhớ riêng của app và không ra khỏi thiết bị.

### Cái được lưu là gì — nói chính xác, không nói gọn

| Dữ liệu | Nội dung thật | Ra khỏi thiết bị? |
|---|---|---|
| Danh sách chặn | Đúng những domain **người dùng tự gõ vào** | Không |
| Bộ đếm chặn | Một con số tổng (ví dụ `47`) | Không |
| Domain bị chặn gần đây | Tối đa N domain gần nhất **đã bị chặn**, kèm thời điểm | Không |
| Cấu hình | DNS server, chế độ chặn, các công tắc | Không |

Dòng thứ ba là dòng duy nhất có thể gây tranh cãi: nó là một danh sách tên miền có
thật. Nhưng nó **vẫn không phải lịch sử duyệt web**, vì:

- Nó chỉ chứa domain **bị chặn** — tức là domain mà chính người dùng đã yêu cầu chặn.
  Không chứa domain họ truy cập bình thường.
- Nó nằm trong bộ nhớ riêng của app, không ai ngoài app đọc được.
- Người dùng **tắt được** (`logBlockedEvents`) và **xoá được** (nút "Đặt lại bộ đếm").

Nếu muốn tuyệt đối an toàn về mặt khai báo, có thể đặt `logBlockedEvents: false` làm
mặc định — khi đó app không lưu tên miền nào cả, chỉ còn con số tổng. Đánh đổi: màn
Chẩn đoán mất phần "domain bị chặn gần đây". Đây là lựa chọn của người phát hành, và
cần ghi lại đã chọn gì.

---

## 4. Giải trình riêng cho `VpnService` (Play yêu cầu)

Play không cho publish app dùng `VpnService` mà không giải trình. Nội dung cần điền,
viết sẵn để copy:

> Ứng dụng sử dụng `VpnService` để chạy một **DNS proxy cục bộ ngay trên thiết bị**.
> Ứng dụng **không** kết nối tới bất kỳ máy chủ VPN nào, không có máy chủ nào của nhà
> phát triển, và không định tuyến lưu lượng của người dùng qua hạ tầng bên ngoài.
>
> Tunnel được cấu hình theo dạng **split tunnel**: chỉ một tuyến `/32` duy nhất trỏ tới
> địa chỉ DNS cục bộ `10.111.222.2`. Mọi lưu lượng khác — web, video, ứng dụng — **không**
> đi qua ứng dụng.
>
> Ứng dụng chỉ trả lời truy vấn DNS: nếu tên miền có trong danh sách **do chính người
> dùng nhập**, trả về địa chỉ rỗng; nếu không, chuyển tiếp tới DNS server do người dùng
> chọn. Ứng dụng không thu thập, không lưu trữ và không truyền đi dữ liệu người dùng.
>
> Đây là công cụ chặn nội dung do người dùng tự cấu hình, không phải dịch vụ VPN thương mại.

Kèm theo, cho mục **Foreground service type `specialUse`**:

> Ứng dụng dùng foreground service để duy trì DNS proxy khi ứng dụng ở nền. Không có
> loại foreground service nào khác phù hợp: đây không phải phát nhạc, không phải định vị,
> không phải đồng bộ dữ liệu. Nếu proxy dừng, việc chặn dừng theo — đó là chức năng
> chính của ứng dụng, người dùng bật và mong đợi nó chạy liên tục cho tới khi tắt.
> Thông báo foreground luôn hiển thị trạng thái và có nút tắt.

---

## 5. Phần "Security practices" của form

| Câu hỏi | Trả lời | Ghi chú |
|---|---|---|
| Dữ liệu được mã hoá khi truyền? | **Không áp dụng** | Không có dữ liệu nào được truyền. Form thường bắt chọn "Có/Không" — chọn "Không" là chính xác, vì không có gì để mã hoá |
| Người dùng có thể yêu cầu xoá dữ liệu? | **Có** | Nút "Xoá toàn bộ dữ liệu" trong Cài đặt xoá sạch danh sách, cấu hình và bộ đếm. Gỡ app cũng xoá hết |
| Đã cam kết tuân thủ Play Families Policy? | **Có** | App không nhắm tới trẻ em, không thu thập dữ liệu |
| Có đánh giá bảo mật độc lập? | Không | — |

---

## 6. Chỗ dễ khai sai — đọc trước khi bấm gửi

**Sai lầm 1: khai "có thu thập lịch sử duyệt web" vì app thấy tên miền.**
Khai dư không bị phạt, nhưng nó mâu thuẫn với chính sách bảo mật và làm app trông
đáng ngờ hơn thực tế. Xem mục 3 để trả lời đúng.

**Sai lầm 2: khai "không thu thập gì" nhưng lại quên phần DNS server bên thứ ba.**
Đây là điểm cần phân biệt rõ: khi một domain **không** bị chặn, app chuyển tiếp truy vấn
tới DNS server (mặc định `1.1.1.1` của Cloudflare và `8.8.8.8` của Google). Nghĩa là
**Cloudflare và Google thấy truy vấn đó** — nhưng:

- Đây là hành vi của **hệ điều hành**, không phải của app. Không có app nào không dùng
  DNS thì tránh được việc này; kể cả khi không cài app, thiết bị vẫn hỏi DNS server của
  nhà mạng.
- App **không gửi dữ liệu tới Cloudflare/Google** theo nghĩa của form — app chuyển tiếp
  truy vấn DNS, đúng việc mà mọi resolver phải làm. Nhà phát triển không nhận được gì,
  không có quan hệ dữ liệu nào với hai bên đó.
- Người dùng **đổi được** DNS server, kể cả sang server của chính họ.

→ Vẫn khai **"Không thu thập, không chia sẻ"**. Nhưng **phải nói rõ điều này trong
chính sách bảo mật** — `docs/privacy-policy.md` mục 2c đã ghi đúng. Nếu im lặng ở đây
thì đó mới là vấn đề.

**Sai lầm 3: quên khai tính năng nhập file.**
Nếu bản phát hành có tính năng đọc file danh sách, xem mục 2.

---

## 7. Đối chiếu chéo — phải khớp cả ba nơi

Ba tài liệu dưới đây nói về cùng một sự thật. Trước khi phát hành, đọc lại và đảm bảo
chúng **không mâu thuẫn**:

| Nơi | Nội dung phải khớp |
|---|---|
| `docs/data-safety.md` (file này) | Form Play Console |
| `docs/privacy-policy.md` | Chính sách công khai, có URL |
| App Privacy trên App Store Connect | Khai "không thu thập dữ liệu" |

Nếu một nơi nói "có thu thập" và nơi khác nói "không", đó là lỗi nghiêm trọng hơn cả
việc khai dư.

---

## 8. Việc phải làm trước khi bấm gửi

- [ ] Đối chiếu bảng mục 1 với form thật trên Play Console (form có thể đổi theo thời gian)
- [ ] Quyết định `logBlockedEvents` mặc định `true` hay `false`, ghi lại lý do
- [ ] Nếu có tính năng nhập file → khai mục 7 theo hướng dẫn mục 2
- [ ] Copy đoạn giải trình `VpnService` ở mục 4 vào ô tương ứng của Play Console
- [ ] Copy đoạn giải trình `specialUse` ở mục 4
- [ ] Đảm bảo `docs/privacy-policy.md` đã có URL công khai và đã điền email liên hệ
- [ ] Kiểm tra App Store Connect khai khớp với tài liệu này
- [ ] Chạy lại `npm run verify` và lưu kết quả

> ⚠️ **Chưa kiểm chứng được:** nội dung form Play Console trong tài liệu này viết theo
> cấu trúc form tại thời điểm soạn. Google thay đổi form theo thời gian và theo loại
> app. Khi vào Play Console thật, phải đọc lại từng câu hỏi và đối chiếu — không copy
> máy móc.
