# Luồng chính của Domain Blocker — đọc code để hiểu, không chỉ để chạy

> **Dành cho ai:** bạn đã quen ReactJS + TypeScript trên web, giờ muốn hiểu app này
> chặn website bằng cách nào, và muốn học Kotlin/Swift qua một ví dụ thật thay vì
> qua bài tập hello-world.
>
> **Cách đọc:** đọc tuần tự. Phần 0–2 xây nền, phần 3 là trái tim (đọc kỹ nhất),
> phần 4 là setup, phần 5 là cẩm nang ngôn ngữ, phần 6 là bài tập tự làm.
>
> **Quy ước trong tài liệu:** mọi đoạn code đều trích từ dự án thật, không phải
> code minh hoạ. Chỗ nào tôi suy luận thay vì đọc được từ code, tôi ghi rõ.

---

## Mục lục

- [Phần 0 — Bản đồ khái niệm: từ web sang app native](#phần-0)
- [Phần 1 — Kiến trúc và hai luồng chính](#phần-1)
- [Phần 2 — Bản chất: tại sao phải chặn ở tầng DNS](#phần-2)
- [Phần 3 — Đọc từng dòng code chặn](#phần-3)
- [Phần 4 — Setup dự án từ đầu, đúng thứ tự](#phần-4)
- [Phần 5 — Kotlin/Swift cho người từ React + TS](#phần-5)
- [Phần 6 — Tự học theo: bài tập](#phần-6)

---

<a id="phần-0"></a>
## Phần 0 — Bản đồ khái niệm: từ web sang app native

### 0.1. Năm khác biệt lớn so với web

Khi bạn viết React web, mọi thứ chạy trong **một** môi trường: trình duyệt, một
tiến trình, một luồng chính, và bạn có toàn quyền với DOM. App này khác ở năm điểm:

| | React web | App này |
|---|---|---|
| **Số tiến trình** | 1 (tab) | Nhiều: JS engine, Android/iOS service, và trên iOS còn **extension** là tiến trình riêng |
| **Ai được làm gì** | JS làm được hết | JS **không** đọc được gói tin mạng. Phải nhờ native |
| **"Hiệu ứng phụ" của code** | Thay đổi DOM | Thay đổi **cấu hình mạng của cả hệ điều hành** |
| **Vòng đời** | Tab mở là chạy | Hệ điều hành có thể kill service bất cứ lúc nào, rồi **tự khởi động lại** |
| **Đơn vị dữ liệu nhỏ nhất** | object, string | `ByteArray` — mảng byte thô, phải tự dịch |

Điểm thứ hai là quan trọng nhất và cũng là lý do toàn bộ kiến trúc trông phức tạp:
**JavaScript không thể đọc gói tin IP.** Trình duyệt web không cho bạn làm việc đó
(vì lý do bảo mật), và React Native cũng vậy. Muốn chạm vào tầng mạng, bạn buộc phải
viết code native.

### 0.2. Từ vựng tối thiểu

| Thuật ngữ | Nghĩa dễ hiểu |
|---|---|
| **DNS** | Hệ thống đổi tên miền thành địa chỉ IP. Giống danh bạ điện thoại: bạn biết tên "facebook.com", cần biết số "157.240.x.x" |
| **Truy vấn DNS (query)** | Câu hỏi "facebook.com là gì?" |
| **Resolver** | Máy chủ trả lời câu hỏi đó |
| **Tunnel** | Đường hầm ảo. Hệ điều hành coi nó như một card mạng, nhưng thực ra dữ liệu chảy vào app của bạn |
| **`tun`** | Tên interface của tunnel đó. Đọc/ghi vào nó = nhận/gửi gói tin |
| **Split tunnel** | Chỉ *một phần* lưu lượng đi qua tunnel, phần còn lại đi thẳng |
| **Sinkhole** | Trả về địa chỉ rỗng (0.0.0.0) để kết nối thất bại ngay |
| **NXDOMAIN** | Trả lời "tên miền này không tồn tại" |
| **Foreground service** | Service Android có thông báo hiển thị, được hệ thống ưu tiên không kill |

---

<a id="phần-1"></a>
## Phần 1 — Kiến trúc và hai luồng chính

### 1.1. Sơ đồ tầng

```
┌───────────────────────────────────────────────────────────────────┐
│  TẦNG 1 — UI (React, giống web)                                   │
│  app/(tabs)/index.tsx        danh sách domain + nút bật/tắt        │
│  app/(tabs)/settings.tsx     cấu hình DNS, chế độ chặn             │
│  app/(tabs)/diagnostics.tsx  xem native đang nghĩ gì               │
└──────────────────────────────┬────────────────────────────────────┘
                               │  đọc/ghi state
┌──────────────────────────────▼────────────────────────────────────┐
│  TẦNG 2 — STATE (Zustand, cũng giống web)                         │
│  stores/useDomainStore.ts    danh sách domain                      │
│  stores/useSettingsStore.ts  cấu hình                              │
│  stores/useVpnStore.ts       trạng thái VPN + bộ đếm               │
└──────────────────────────────┬────────────────────────────────────┘
                               │  debounce 250ms
┌──────────────────────────────▼────────────────────────────────────┐
│  TẦNG 3 — LOGIC DÙNG CHUNG (TS thuần, không phụ thuộc React)      │
│  lib/domain/normalize.ts     chuẩn hoá input người dùng            │
│  lib/domain/matcher.ts       ⭐ thuật toán so khớp                 │
│  lib/sync/index.ts           đẩy state xuống native                │
└──────────────────────────────┬────────────────────────────────────┘
                               │  ← ĐÂY LÀ RANH GIỚI JS/NATIVE
┌──────────────────────────────▼────────────────────────────────────┐
│  TẦNG 4 — BRIDGE                                                  │
│  modules/domain-blocker/src/index.ts   chọn native hay mock        │
│  modules/domain-blocker/src/types.ts   ⭐ hợp đồng chuỗi           │
└───────────────┬───────────────────────────────┬───────────────────┘
                │                               │
┌───────────────▼──────────────┐  ┌─────────────▼───────────────────┐
│  TẦNG 5A — ANDROID (Kotlin)  │  │  TẦNG 5B — iOS (Swift)          │
│  BlockerVpnService.kt        │  │  PacketTunnelProvider.swift     │
│  DnsProxy.kt        ⭐       │  │  DnsProxyEngine.swift  ⭐       │
│  DnsMessage.kt      ⭐       │  │  DnsMessage.swift      ⭐       │
│  IpUdpPacket.kt     ⭐       │  │  IpUdpPacket.swift     ⭐       │
│  DomainMatcher.kt   ⭐       │  │  DomainMatcher.swift   ⭐       │
│  BlocklistStore.kt           │  │  SharedBlocklist.swift          │
└──────────────────────────────┘  └─────────────────────────────────┘
```

⭐ = nằm trong đường chặn. Đọc hết phần 3 là bạn nắm được toàn bộ.

**Nhận xét quan trọng cho người từ web:** tầng 1, 2, 3 giống hệt thế giới web bạn
đã biết — React, state management, hàm thuần. Chỉ từ tầng 4 trở xuống mới là đất mới.
Đừng để phần native làm bạn choáng; nó chỉ chiếm khoảng một nửa code.

### 1.2. Luồng A — người dùng thêm một domain

Đây là luồng bạn đã quen, chỉ khác đích đến cuối cùng.

```
Người dùng gõ:  "https://www.Facebook.com/feed?x=1"
        │
        ▼  components/AddDomainForm.tsx
        │
        ▼  lib/domain/normalize.ts → normalizeDomain()
        │     cắt scheme, bỏ path, hạ chữ thường, kiểm tra hợp lệ
        │     ⇒ "www.facebook.com"
        │
        ▼  stores/useDomainStore.ts → addDomain()
        │     kiểm tra trùng, kiểm tra trần 5000
        │     ⇒ state.domains = [..., "www.facebook.com"]
        │
        ▼  lib/sync/index.ts  (debounce 250ms)
        │     gộp nhiều thay đổi liên tiếp thành 1 lần đẩy
        │
        ▼  modules/domain-blocker/src/index.ts → getDomainBlocker().syncDomains(...)
        │     ═══════ RANH GIỚI JS / NATIVE ═══════
        │
        ▼  DomainBlockerModule.kt → AsyncFunction("syncDomains")
        │
        ▼  BlocklistStore.kt → replaceAll()
        │     1. ghi JSON xuống SharedPreferences  (bền vững)
        │     2. dựng DomainMatcher MỚI
        │     3. gán vào @Volatile published       (công bố)
        │
        ▼  DnsProxy đang chạy sẽ đọc matcher mới ở truy vấn tiếp theo
           ⇒ hiệu lực NGAY, không cần tắt/bật VPN
```

**Điểm cần nhớ:** bước cuối không cần khởi động lại gì cả. Vì `DnsProxy` không giữ
matcher trong biến riêng — nó gọi `matcherProvider()` mỗi lần có truy vấn. Đây là
lý do dùng lambda thay vì truyền object (giải thích ở phần 3.6).

### 1.3. Luồng B — chặn (luồng chính của cả app)

```
①  Trình duyệt hỏi hệ điều hành: "www.facebook.com là gì?"
        │
        ▼
②  Hệ điều hành tra cấu hình DNS → thấy DNS server là 10.111.222.2
   (do app đặt lúc dựng tunnel)
        │
        ▼
③  Hệ điều hành đóng gói câu hỏi thành gói IPv4/UDP, gửi tới 10.111.222.2
   → vì có route /32 tới địa chỉ này, gói tin chảy vào interface `tun`
        │
        ▼
④  DnsProxy.readLoop()          đọc gói thô từ tun
        │                        (luồng riêng, chỉ đọc và chuyển tiếp)
        ▼
⑤  DnsProxy.handleQuery()       ⭐ TRÁI TIM — 25 dòng quyết định tất cả
        │
        ├── IpUdpPacket.parse()        tách src/dst/port/payload
        ├── DnsMessage.parseQuery()    tách tên miền khỏi gói DNS
        ├── DomainNormalizer.normalizeHostname()
        └── DomainMatcher.match()      ⭐ QUYẾT ĐỊNH CHẶN HAY KHÔNG
        │
        ├───────────── bị chặn ─────────────┐
        │                                   │
        ▼                                   ▼
   DnsMessage.buildBlockedResponse()   forwardUpstream()
   dựng câu trả lời 0.0.0.0            gửi tiếp tới 1.1.1.1
        │                              (socket đã protect())
        │                                   │
        └──────────────┬────────────────────┘
                       ▼
⑥  IpUdpPacket.buildResponse()   đảo chiều nguồn/đích, tính lại checksum
        │
        ▼
⑦  DnsProxy.writeBack()          ghi gói trả lời vào tun
        │
        ▼
⑧  Hệ điều hành nhận câu trả lời, đưa cho trình duyệt
   → "0.0.0.0" ⇒ trình duyệt thất bại ngay ⇒ trang không mở được
```

### 1.4. Bảng tra: việc gì nằm ở file nào

| Việc | File | Hàm |
|---|---|---|
| Chuẩn hoá input người dùng | `lib/domain/normalize.ts` | `normalizeDomain()` |
| **Quyết định chặn hay không** | `lib/domain/matcher.ts` | `DomainMatcher.match()` |
| Dựng tunnel + khai báo route | `BlockerVpnService.kt` | `establishTunnel()` |
| Đọc gói tin từ tunnel | `DnsProxy.kt` | `readLoop()` |
| **Điều phối: chặn hay chuyển tiếp** | `DnsProxy.kt` | `handleQuery()` |
| Dịch gói DNS ⇄ tên miền | `DnsMessage.kt` | `parseQuery()`, `buildBlockedResponse()` |
| Đóng gói lại thành gói IP/UDP | `IpUdpPacket.kt` | `parse()`, `buildResponse()` |
| Công bố blocklist cho luồng DNS | `BlocklistStore.kt` | `replaceAll()` |
| Đồng bộ JS → native | `lib/sync/index.ts` | `startBlocklistSync()` |

---

<a id="phần-2"></a>
## Phần 2 — Bản chất: tại sao phải chặn ở tầng DNS

### 2.1. Ba cách chặn, và tại sao chọn cách thứ ba

**Cách 1 — Sửa file hosts.**
Ghi `0.0.0.0 facebook.com` vào file hosts của hệ điều hành. Đơn giản nhất.

*Vì sao không dùng:* trên Android/iOS, app **không có quyền** ghi file hosts (nằm
trong phân vùng hệ thống chỉ đọc). Bất khả thi, không phải lựa chọn.

**Cách 2 — Proxy HTTP.**
Chạy một proxy, bắt trình duyệt trỏ vào đó, proxy đọc URL đầy đủ và quyết định.

*Vì sao không dùng:* chỉ hoạt động với HTTP. Ngày nay hầu hết web là HTTPS — proxy
chỉ thấy **tên miền**, không thấy đường dẫn, vì phần còn lại đã được mã hoá. Mà nếu
chỉ thấy tên miền thì... cũng giống hệt cách 3. Vậy thêm một tầng proxy chỉ để làm
điều mà DNS đã làm được, lại còn phải cấu hình trên từng app.

**Cách 3 — Chặn ở tầng DNS. ✅ Cách này được chọn.**

Ý tưởng: **mọi** kết nối ra Internet đều bắt đầu bằng câu hỏi "tên miền này là IP
nào?". Nếu ta chặn ngay ở câu hỏi đó, kết nối không bao giờ được thiết lập — bất kể
đó là trình duyệt, app Facebook, hay một game.

```
Cách 2 (proxy):   [bạn] ──HTTPS mã hoá──▶ [proxy] ──▶ 🌐
                          proxy chỉ thấy "facebook.com"

Cách 3 (DNS):     [bạn] ──"facebook.com là gì?"──▶ [DNS của ta] ──▶ 🌐
                                                          │
                          chặn ở đây ⇒ kết nối không bao giờ hình thành
```

**Điểm mạnh:** chặn được ở tầng thấp nhất, không phụ thuộc app nào, không cần đọc
được nội dung mã hoá.

**Điểm yếu — và phải nói thẳng:** nếu một ứng dụng **không hỏi DNS** thì không chặn
được. Hai trường hợp:

- Trình duyệt bật **DoH** (DNS over HTTPS): nó tự gửi câu hỏi qua HTTPS tới Cloudflare,
  bỏ qua DNS của hệ điều hành. Ta không thấy gì cả.
- Ứng dụng đã **có sẵn địa chỉ IP** (hardcode), hoặc đã phân giải từ trước và còn
  trong bộ đệm.

Đây là giới hạn **cố hữu của phương án**, không phải lỗi lập trình. Nó đã được ghi
trong `docs/privacy-policy.md` mục 5 và `docs/edge-cases.md`.

### 2.2. Tại sao split tunnel — quyết định thiết kế quan trọng nhất

Đây là chỗ dễ hiểu sai nhất, nên tôi nói kỹ.

Khi bạn dựng một VPN, bạn phải khai báo **route** — tức là "lưu lượng tới dải địa chỉ
này thì đi qua tunnel". Có hai lựa chọn:

**Full tunnel — `0.0.0.0/0`:** mọi gói tin đều vào tunnel.
Nghe có vẻ "mạnh hơn", nhưng để làm đúng thì app phải **chuyển tiếp mọi gói tin ra
Internet** — tức là tự viết một phần của TCP/IP stack. Cực kỳ phức tạp, tốn pin, và
là nơi sản sinh vô số lỗi tinh vi. Ngoài ra nó còn làm **chậm toàn bộ mạng** của
người dùng.

**Split tunnel — `/32`:** chỉ lưu lượng tới **một địa chỉ duy nhất** đi qua tunnel.

```kotlin
// BlockerVpnService.kt — establishTunnel()
val builder = Builder()
    .setSession(VpnConstants.SESSION_NAME)
    .setMtu(VpnConstants.MTU)
    .addAddress(VpnConstants.TUNNEL_IPV4_ADDRESS, VpnConstants.TUNNEL_PREFIX_LENGTH)
    .addDnsServer(VpnConstants.TUNNEL_DNS_ADDRESS)
    .addRoute(VpnConstants.TUNNEL_DNS_ADDRESS, VpnConstants.TUNNEL_PREFIX_LENGTH)  // ⭐
    .setBlocking(true)
```

Dòng `.addRoute(VpnConstants.TUNNEL_DNS_ADDRESS, 32)` là **toàn bộ bí quyết**:

| | Ý nghĩa |
|---|---|
| `TUNNEL_DNS_ADDRESS` | `10.111.222.2` — địa chỉ ảo của DNS proxy do app tự dựng |
| `32` | Prefix length. `/32` = mặt nạ `255.255.255.255` = **đúng một địa chỉ**, không phải một dải |

Vậy: **chỉ những gói tin gửi tới `10.111.222.2` mới đi vào tunnel.** Mọi thứ khác —
video, web, game — đi thẳng ra Internet, không qua app.

Ba hệ quả, và cả ba đều tốt:

1. **Không tốn pin, không giảm tốc độ.** App không nhìn thấy lưu lượng thật.
2. **Không cần chuyển tiếp gói tin.** App chỉ trả lời DNS; phần còn lại hệ điều hành lo.
3. **Riêng tư hơn về mặt kỹ thuật.** App *không thể* đọc nội dung bạn truy cập, vì
   nội dung đó không bao giờ chảy qua app. Đây là sự thật kỹ thuật, không phải lời hứa.

Đánh đổi duy nhất: chỉ chặn được ở tầng DNS (xem 2.1).

### 2.3. Vì sao dùng địa chỉ `10.111.222.x`

`VpnConstants.kt` giải thích:

```kotlin
/**
 * IP ảo gán cho interface `tun`. Chỉ tồn tại bên trong tunnel, không định tuyến ra ngoài.
 * Chọn dải 10.111.222.x để tránh trùng với mạng nhà/công ty thường dùng (192.168.x, 10.0.x).
 */
const val TUNNEL_IPV4_ADDRESS = "10.111.222.1"
```

Nếu bạn chọn `192.168.1.1` — địa chỉ router nhà phổ biến — thì khi người dùng vào
mạng WiFi có dải đó, hai mạng trùng nhau và định tuyến sẽ rối. `10.111.222.x` nằm
trong dải private (an toàn, không xung đột với Internet) nhưng đủ lạ để gần như
không bao giờ trùng.

---

<a id="phần-3"></a>
## Phần 3 — Đọc từng dòng code chặn

Đây là phần quan trọng nhất. Tôi sẽ đi từ hàm trung tâm ra ngoài.

### 3.1. `handleQuery()` — 25 dòng quyết định tất cả

**File:** `modules/domain-blocker/android/src/main/java/expo/modules/domainblocker/DnsProxy.kt`

```kotlin
/** Xử lý một gói: đọc, so khớp, trả lời hoặc chuyển tiếp. */
private fun handleQuery(packet: ByteArray, length: Int) {
    val view = IpUdpPacket.parse(packet, length) ?: return
    if (view.dstPort != VpnConstants.DNS_PORT) return
    if (view.payloadLength < DnsMessage.HEADER_SIZE) return

    val payload = packet.copyOfRange(view.payloadOffset, view.payloadOffset + view.payloadLength)
    val query = DnsMessage.parseQuery(payload, payload.size) ?: return

    val host = DomainNormalizer.normalizeHostname(query.questionName)
    if (host.isEmpty()) return

    val settings = settingsProvider()
    val match = matcherProvider().match(host)

    val responsePayload: ByteArray = if (match.blocked) {
        val matchedRule = match.matchedRule ?: host
        val kind = if (match.kind == MatchKind.WILDCARD) "wildcard" else "exact"
        onBlocked(host, matchedRule, kind)
        DnsMessage.buildBlockedResponse(payload, payload.size, query, settings.blockResponseMode)
            ?: return
    } else {
        forwardUpstream(payload, payload.size, settings) ?: return
    }

    writeBack(view, responsePayload)
}
```

#### Tại sao dòng nào cũng có `?: return`

`?:` là **elvis operator** của Kotlin — nghĩa là "nếu vế trái là null thì làm vế phải".
Tương đương `if (x === null) return` trong TS.

Đây không phải code phòng thủ cho vui. **Dữ liệu ở đây đến từ mạng, và mạng là môi
trường không tin cậy.** Một gói tin dị dạng — do lỗi mạng, do phần mềm lạ, hoặc do
ai đó cố tình gửi — **không được phép làm chết luồng đọc**. Nếu luồng đọc chết, VPN
vẫn "đang bật" nhưng không chặn gì và toàn bộ DNS của người dùng treo.

Triết lý ở đây: **thà bỏ một gói còn hơn chết cả tunnel.** Gói đó sẽ được gửi lại
(DNS dùng UDP, client tự thử lại).

#### Tại sao `IpUdpPacket.parse(packet, length) ?: return` là dòng đầu tiên

Vì gói từ `tun` là **gói IP thô**. Chưa ai nói cho bạn biết nó có phải IPv4 không,
có phải UDP không, có bị cắt cụt không. Hàm `parse` trả về `null` cho mọi trường hợp
không hợp lệ. Xem 3.4.

#### Tại sao `copyOfRange` chứ không dùng thẳng `packet`

```kotlin
val payload = packet.copyOfRange(view.payloadOffset, view.payloadOffset + view.payloadLength)
```

`payload` là phần DNS nằm giữa gói IP. Ta cắt nó ra thành mảng riêng vì `DnsMessage`
chỉ quan tâm phần này — và vì chỉ số offset của mảng đã cắt bắt đầu từ 0, dễ đọc hơn
nhiều so với việc cộng trừ offset trên mảng gốc.

#### Tại sao truyền lambda `settingsProvider()` chứ không truyền object

```kotlin
val settings = settingsProvider()
val match = matcherProvider().match(host)
```

Vì matcher và settings **có thể bị thay mới bất cứ lúc nào** (khi người dùng thêm
domain, hoặc đổi DNS server). Nếu `DnsProxy` giữ một tham chiếu cố định, nó sẽ mãi
dùng bản cũ cho tới khi khởi động lại. Gọi qua lambda ⇒ luôn đọc bản mới nhất ⇒
**thêm domain có hiệu lực ngay lập tức**.

Chi tiết này chính là điều làm cho trải nghiệm "thêm domain khi VPN đang bật → có
hiệu lực ngay" hoạt động được.

#### Tại sao `if (view.dstPort != VpnConstants.DNS_PORT) return`

Chỉ xử lý lưu lượng DNS (cổng 53). Về lý thuyết tunnel chỉ nhận lưu lượng tới
`10.111.222.2`, mà địa chỉ đó chỉ phục vụ DNS — nhưng kiểm tra vẫn rẻ và làm code
rõ ràng.

#### Nhánh `if (match.blocked)` — nơi quyết định chặn

```kotlin
onBlocked(host, matchedRule, kind)   // báo lên JS để hiện trong màn Chẩn đoán
DnsMessage.buildBlockedResponse(payload, payload.size, query, settings.blockResponseMode)
```

Đọc kỹ dòng `val kind = if (match.kind == MatchKind.WILDCARD) "wildcard" else "exact"`.
Ở đây Kotlin `enum` được chuyển thành `String` để gửi qua cầu nối JS. Cầu nối chỉ
truyền được kiểu dữ liệu đơn giản — đây là chi tiết bạn sẽ gặp nhiều khi làm việc
với native module.

#### Nhánh `else` — chuyển tiếp

```kotlin
forwardUpstream(payload, payload.size, settings) ?: return
```

Chuyển tiếp nguyên văn gói DNS tới DNS server thật (mặc định `1.1.1.1`). Ta không
dịch lại gói tin — cứ gửi thẳng, nhận về nguyên văn, rồi đóng gói lại. Đơn giản và
không làm hỏng gì.

### 3.2. `DomainMatcher.match()` — thuật toán chặn

**File:** `lib/domain/matcher.ts` (bản gốc TS) và `DomainMatcher.kt` (bản sao Kotlin)

Đây là hàm trả lời câu hỏi "domain này có bị chặn không".

```ts
match(rawHostname: string): MatchResult {
  const host = normalizeQueriedHostname(rawHostname);
  if (host.length === 0) return NOT_BLOCKED;

  let start = 0;
  // Vòng lặp duyệt mọi hậu tố của host, từ dài nhất (chính host) tới ngắn nhất (TLD).
  for (;;) {
    const suffix = host.slice(start);

    // 1. Rule exact khớp suffix.
    if (this.exact.has(suffix)) {
      return { blocked: true, matchedRule: suffix, kind: 'exact' };
    }

    // 2. Rule wildcard chỉ khớp khi host THỰC SỰ là subdomain (start > 0).
    if (start > 0 && this.wildcard.has(suffix)) {
      return { blocked: true, matchedRule: `*.${suffix}`, kind: 'wildcard' };
    }

    const dot = host.indexOf('.', start);
    if (dot === -1) break;
    start = dot + 1;
  }

  return NOT_BLOCKED;
}
```

#### Tại sao không dùng regex

Comment gốc trong file nói rõ:

> DNS proxy xử lý hàng trăm truy vấn/giây trên một thread duy nhất. Regex cho mỗi
> rule là O(n) với hằng số lớn, và bộ rule vài nghìn dòng sẽ làm nghẽn luồng packet.

Cách "ngây thơ" là: với mỗi truy vấn, duyệt qua từng rule và so khớp chuỗi. Với
5.000 rule và 200 truy vấn/giây, đó là 1 triệu phép so sánh chuỗi mỗi giây — trên
luồng đọc gói tin. Mạng sẽ khựng.

#### Thuật toán "suffix walk" — ý tưởng

Thay vì duyệt rule, ta duyệt **hậu tố của hostname**. Với `a.b.example.com`:

```
lần 1:  a.b.example.com     ← kiểm tra cái này
lần 2:    b.example.com     ← rồi cái này
lần 3:      example.com     ← rồi cái này
lần 4:          com         ← rồi cái này
```

Mỗi bước là **một lần tra HashSet**, tức O(1). Tổng chi phí là **O(số label)** —
`a.b.example.com` có 4 label nên 4 bước. **Không phụ thuộc số rule.** 10 rule hay
100.000 rule đều nhanh như nhau.

Đây là kỹ thuật bạn sẽ gặp lại nhiều lần trong lập trình hệ thống: **đổi cấu trúc dữ
liệu để biến O(n) thành O(1)**. Bảng băm là công cụ rẻ nhất và mạnh nhất.

**Con số thật, đo được trên máy này** (chạy `DomainMatcher` với 5.000 rule, so khớp
10.000 hostname):

```
10000 lần match trên 5000 rule: 30ms     →  ~3 micro-giây mỗi lần
```

Với 200 truy vấn DNS mỗi giây, chi phí so khớp là 0,6 ms/giây — tức 0,06% thời gian
CPU. Không đáng kể. Nếu dùng cách duyệt tuần tự, con số này sẽ lớn hơn khoảng 5.000 lần.

#### Kết quả thật của từng trường hợp (đã kiểm chứng)

Với rule `*.example.com`:

| Hostname | Bị chặn? | Rule khớp |
|---|---|---|
| `example.com` | ❌ không | — |
| `www.example.com` | ✅ có | `*.example.com` |
| `a.b.example.com` | ✅ có | `*.example.com` |
| `notexample.com` | ❌ **không** | — |
| `example.com.evil.net` | ❌ **không** | — |

Hai dòng cuối là chỗ dễ hiểu sai nhất:

- **`notexample.com` KHÔNG bị chặn.** Thoạt nhìn tưởng có, vì chuỗi "example.com" nằm
  trong nó. Nhưng thuật toán cắt theo **dấu chấm**, không so khớp chuỗi con. Các hậu tố
  của `notexample.com` là `notexample.com` rồi `com` — không có `example.com`.
  Đây chính là lý do **không được** dùng `string.includes()` hay regex kiểu `endsWith`.

- **`example.com.evil.net` KHÔNG bị chặn.** Hậu tố của nó là `example.com.evil.net` →
  `com.evil.net` → `evil.net` → `net`. Rule `example.com` không khớp hậu tố nào. Đúng:
  kẻ tấn công không thể vượt qua bộ lọc bằng cách chèn tên miền bị chặn vào giữa.

#### Tại sao phải tách hai Set (`exact` và `wildcard`)

Vì hai loại rule có ngữ nghĩa khác nhau, và ngữ nghĩa đó **không thể** biểu diễn
bằng một Set:

| Rule | Chặn `example.com`? | Chặn `www.example.com`? |
|---|---|---|
| `example.com` | ✅ có | ✅ có |
| `*.example.com` | ❌ **không** | ✅ có |

Điều kiện `start > 0` ở nhánh wildcard chính là chỗ thực thi quy tắc này:

```ts
if (start > 0 && this.wildcard.has(suffix)) {
```

`start > 0` nghĩa là "ta đã bỏ ít nhất một label ở đầu", tức host **thực sự là**
subdomain. Ở lần lặp đầu tiên `start === 0` — host chính nó — nên wildcard không
khớp. Nếu bỏ điều kiện này, `*.example.com` sẽ chặn luôn `example.com`, sai với
cam kết trong UI.

Comment trong code nói thẳng điều này, và `ParityHarness.kt` có test riêng cho nó.
Đây là kiểu bug rất dễ mắc: nhìn thì đúng, nhưng lệch một trường hợp biên.

### 3.3. `buildBlockedResponse()` — dựng câu trả lời "chặn"

**File:** `modules/domain-blocker/android/.../DnsMessage.kt`

Đây là chỗ thực sự "chặn" — tạo ra gói trả lời khiến trình duyệt không kết nối được.

Trước hết, cấu trúc một gói DNS (RFC 1035):

```
┌─────────────────────────────────────────────┐
│ Header (12 byte)                            │
│   ID(2) FLAGS(2) QDCOUNT(2) ANCOUNT(2)      │
│   NSCOUNT(2) ARCOUNT(2)                     │
├─────────────────────────────────────────────┤
│ Question: QNAME (chuỗi label) QTYPE(2) QCLASS(2) │
├─────────────────────────────────────────────┤
│ Answer / Authority / Additional (tùy)       │
└─────────────────────────────────────────────┘

QNAME được mã hoá dạng: [độ dài 1 byte][label] ... [0x00]
  "www.facebook.com" -> 03 'w' 'w' 'w' 08 'f'... 03 'c' 'o' 'm' 00
```

Chú ý dạng mã hoá QNAME — đây là chi tiết bạn phải biết để đọc code:

```
"www.facebook.com"
  │
  ├─ 0x03  'w' 'w' 'w'          ← 3 = độ dài label "www"
  ├─ 0x08  'f' 'a' 'c' 'e' 'b' 'o' 'o' 'k'   ← 8 = độ dài "facebook"
  ├─ 0x03  'c' 'o' 'm'          ← 3 = "com"
  └─ 0x00                        ← kết thúc
```

Độ dài **đứng trước** nội dung, không phải dấu chấm phân cách. Vì vậy code phải tự
dịch qua lại.

```kotlin
fun buildBlockedResponse(
    query: ByteArray,
    queryLength: Int,
    parsed: Query,
    mode: BlockResponseMode,
): ByteArray? {
    if (parsed.questionEndOffset > queryLength) return null

    val questionLength = parsed.questionEndOffset - HEADER_SIZE
    if (questionLength <= 0) return null

    val answer = buildSinkholeAnswer(parsed.questionType, mode)
    val answerLength = answer?.size ?: 0

    val out = ByteArray(HEADER_SIZE + questionLength + answerLength)

    // ---- ID: sao chép nguyên từ truy vấn để client ghép được cặp hỏi/đáp.
    out[0] = query[0]
    out[1] = query[1]

    // ---- FLAGS: QR=1 (đây là response), giữ Opcode và RD từ truy vấn, bật RA.
    val opcode = parsed.flags and FLAG_OPCODE_MASK
    val rd = parsed.flags and FLAG_RD
    val rcode = if (mode == BlockResponseMode.NXDOMAIN) RCODE_NXDOMAIN else RCODE_NOERROR
    val flags = FLAG_QR or opcode or rd or FLAG_RA or rcode
    writeU16(out, 2, flags)

    // ---- Số lượng bản ghi.
    writeU16(out, 4, 1)                              // QDCOUNT
    writeU16(out, 6, if (answer != null) 1 else 0)   // ANCOUNT
    writeU16(out, 8, 0)                              // NSCOUNT
    writeU16(out, 10, 0)                             // ARCOUNT

    // ---- Question: sao chép nguyên văn (đã đúng định dạng).
    System.arraycopy(query, HEADER_SIZE, out, HEADER_SIZE, questionLength)

    // ---- Answer.
    if (answer != null) {
        System.arraycopy(answer, 0, out, HEADER_SIZE + questionLength, answerLength)
    }

    return out
}
```

#### Tại sao phải sao chép ID từ truy vấn

```kotlin
out[0] = query[0]
out[1] = query[1]
```

DNS chạy trên UDP — không có kết nối. Client gửi nhiều câu hỏi cùng lúc và **ghép
câu trả lời với câu hỏi dựa vào trường ID**. Nếu bạn đổi ID, client sẽ coi câu trả
lời này là của một câu hỏi khác và bỏ đi. Kết quả: trình duyệt chờ tới khi timeout.

Đây là ví dụ điển hình của việc "phải hiểu giao thức mới viết đúng được" — nhìn code
thì thấy vô nghĩa, hiểu giao thức thì thấy bắt buộc.

#### Tại sao `flags` được ghép bằng phép OR bit

```kotlin
val flags = FLAG_QR or opcode or rd or FLAG_RA or rcode
```

Trường FLAGS là **một số 16 bit** nhưng chứa 6 trường con nằm ở các vị trí bit khác
nhau. `or` là cách ghép chúng lại. Trong TS bạn sẽ viết `a | b | c` — Kotlin dùng
từ khoá `or` thay vì ký hiệu `|` cho toán tử này (nhưng `|` vẫn hợp lệ).

| Bit | Tên | Ý nghĩa | Ta đặt |
|---|---|---|---|
| 15 | QR | Query(0) hay Response(1) | **1** — đây là câu trả lời |
| 11–14 | Opcode | Loại truy vấn | giữ nguyên từ câu hỏi |
| 8 | RD | Recursion Desired | giữ nguyên |
| 7 | RA | Recursion Available | 1 |
| 0–3 | RCODE | Mã kết quả | 0 (NOERROR) hoặc 3 (NXDOMAIN) |

#### Sinkhole hay NXDOMAIN — và tại sao mặc định là sinkhole

```kotlin
private fun buildSinkholeAnswer(questionType: Int, mode: BlockResponseMode): ByteArray? {
    if (mode == BlockResponseMode.NXDOMAIN) return null

    val rdLength = when (questionType) {
        TYPE_A -> 4
        TYPE_AAAA -> 16
        else -> return null
    }

    // NAME(2) TYPE(2) CLASS(2) TTL(4) RDLENGTH(2) RDATA(rdLength)
    val answer = ByteArray(12 + rdLength)
    writeU16(answer, 0, 0xC00C) // con trỏ nén trỏ tới QNAME ở offset 12
    writeU16(answer, 2, questionType)
    writeU16(answer, 4, CLASS_IN)
    writeU32(answer, 6, 60L)    // TTL 60s
    writeU16(answer, 10, rdLength)
    // RDATA đã là 0 sẵn (0.0.0.0 hoặc ::) nhờ ByteArray khởi tạo bằng 0.
    return answer
}
```

**`when` là gì:** đây là `switch` của Kotlin, nhưng mạnh hơn — nó là **biểu thức**,
tức là trả về giá trị. Ở đây `when` gán thẳng vào `rdLength`. Trong TS bạn phải viết
`let rdLength; switch (...) { case ...: rdLength = 4; break; }`. Kotlin gọn hơn nhiều.

**`0xC00C` — con trỏ nén.** Đây là mẹo tiết kiệm byte của DNS. Thay vì lặp lại tên
miền trong phần Answer, ta ghi 2 byte `0xC00C` nghĩa là "tên ở đây chính là tên đã
ghi ở offset 12" (offset 12 = ngay sau header 12 byte = nơi QNAME bắt đầu).

```
0xC00C = 1100 0000 0000 1100
         ││└──────────────┘
         ││      └─ 14 bit thấp: offset 12
         └┴─ hai bit cao = 11 ⇒ "đây là con trỏ"
```

**`ByteArray(12 + rdLength)` và "RDATA đã là 0 sẵn".** Trong Kotlin (và Java),
`ByteArray` **luôn** được khởi tạo bằng 0. Nên với sinkhole, ta không cần ghi gì vào
phần RDATA — nó đã là `0.0.0.0` (4 byte 0) hoặc `::` (16 byte 0). Đây là loại chi
tiết mà nếu không biết ngôn ngữ, bạn sẽ đi tìm dòng code ghi `0.0.0.0` và không thấy.

**TTL 60 giây.** TTL là "bộ đệm câu trả lời này trong bao lâu". Chọn 60 vì:
- Quá dài (ví dụ 86400) ⇒ người dùng xoá domain khỏi danh sách chặn nhưng vẫn bị
  chặn tới hết ngày, vì máy còn nhớ câu trả lời cũ.
- Quá ngắn ⇒ tăng lưu lượng DNS vô ích.

60 giây là điểm cân bằng: đổi rule có hiệu lực trong vòng một phút.

**Sinkhole vs NXDOMAIN — đánh đổi thật:**

| | Sinkhole (0.0.0.0) | NXDOMAIN |
|---|---|---|
| Trình duyệt làm gì | Thử kết nối tới 0.0.0.0 → **bị từ chối ngay** | Hiểu là "không tồn tại" |
| Cảm giác người dùng | Trang lỗi hiện nhanh | Có thể chờ lâu hơn |
| Vấn đề | Một số app thử lại nhiều lần | Nhiều resolver **đệm NXDOMAIN rất lâu** và rất "hung hăng" |

Chọn sinkhole làm mặc định vì nó cho cảm giác "chặn" rõ ràng và nhanh. Người dùng
vẫn đổi được trong Cài đặt.

### 3.4. `IpUdpPacket` — đóng gói lại

**File:** `modules/domain-blocker/android/.../IpUdpPacket.kt`

#### Tại sao phải tự dựng gói tin

Comment đầu file nói ngắn gọn:

> VPN service nhận được ở `tun` những gói IP thô. Muốn trả lời một truy vấn DNS, ta
> phải tự tạo gói IP/UDP hoàn chỉnh (đảo chiều nguồn/đích, tính lại checksum) rồi
> ghi lại vào `tun`. **Không có thư viện nào làm việc này thay.**

Đây là điều gây sốc với người làm web: ở tầng này, bạn làm việc với **mảng byte** và
**tự tay tính checksum**. Không có abstraction nào cả.

#### Tại sao `and 0xFF` xuất hiện khắp nơi

```kotlin
val versionAndIhl = buffer[0].toInt() and 0xFF
```

Đây là câu hỏi mà mọi người mới học Kotlin/Java đều hỏi. Trả lời:

**Kotlin (và Java) không có kiểu số nguyên không dấu.** `Byte` là số **có dấu**, từ
−128 đến 127. Nhưng dữ liệu mạng là byte **không dấu**, từ 0 đến 255.

Vậy byte `0xFF` (255 không dấu) sẽ được đọc thành `-1` (có dấu). Nếu bạn dùng nó làm
độ dài label, bạn nhận được −1 và logic sụp đổ.

```
byte trong bộ nhớ:   1111 1111
  đọc có dấu    →   -1        ❌
  đọc không dấu →    255      ✅
```

`and 0xFF` là phép biến đổi: nó lấy 8 bit thấp và **coi chúng là số dương**.

```kotlin
-1 and 0xFF   // = 255
```

Còn `shl` / `shr` / `ushr` là dịch bit: `shl` = shift left, `ushr` = unsigned shift
right (dịch phải nhưng không mang dấu).

**Ghi nhớ:** thấy `and 0xFF` ở đâu, ở đó có byte không dấu đang được đọc. Trong dữ
liệu mạng, điều này gần như luôn đúng.

#### Tại sao `sum` phải là `Long` chứ không phải `Int`

```kotlin
fun checksum(data: ByteArray, offset: Int, length: Int): Int {
    var sum = 0L     // ← Long, không phải Int
```

Comment trong code giải thích: *"cộng dồn nhiều word 16 bit có thể tràn Int"*.

Cụ thể: cộng 1.500 word 16 bit, mỗi word tối đa 65535, tổng tối đa ~98 triệu. `Int`
chứa được tới ~2,1 tỉ nên nghe có vẻ ổn... nhưng đây là cách nghĩ sai. Trong một
checksum trên buffer lớn hơn, hoặc khi cộng dồn nhiều vòng, việc tràn là hoàn toàn
có thể. Dùng `Long` (64 bit) loại bỏ hoàn toàn lo lắng này với chi phí bằng 0.

**Bài học chung:** khi cộng dồn số học trên dữ liệu nhị phân, luôn chọn kiểu rộng
hơn mức bạn nghĩ là cần.

#### Tại sao phải đảo chiều nguồn/đích

```kotlin
// Đảo chiều: nguồn mới = đích cũ, đích mới = nguồn cũ.
System.arraycopy(original.dstIp, 0, out, 12, 4)
System.arraycopy(original.srcIp, 0, out, 16, 4)
```

Vì đây là **câu trả lời**, không phải câu hỏi. Người hỏi trở thành người nhận.

```
Câu hỏi:    192.168.1.5:54321  →  10.111.222.2:53
Câu trả lời: 10.111.222.2:53   →  192.168.1.5:54321
```

Nếu bạn quên đảo, gói tin sẽ được gửi tới... chính mình, và client không bao giờ
nhận được câu trả lời.

#### Tại sao UDP checksum phải xử lý trường hợp bằng 0

```kotlin
val result = (sum.inv() and 0xFFFF).toInt()
// Với UDP, checksum bằng 0 có nghĩa là "không tính checksum".
// Nếu phép tính ra đúng 0, phải gửi 0xFFFF để phân biệt với "bỏ qua".
return if (result == 0) 0xFFFF else result
```

Trong giao thức UDP, giá trị checksum `0` mang nghĩa đặc biệt: **"tôi không tính
checksum"**. Vậy nếu phép tính hợp lệ cho ra đúng 0, ta phải gửi `0xFFFF` thay thế,
nếu không bên nhận sẽ hiểu sai và bỏ qua việc kiểm tra.

Đây là loại "quy ước ngầm" trong giao thức mà bạn chỉ biết được khi đọc RFC. Nó cũng
là lý do vì sao code tầng thấp thường trông kỳ lạ với người mới.

### 3.5. `BlockerVpnService` — vòng đời và ba cái bẫy

**File:** `modules/domain-blocker/android/.../BlockerVpnService.kt`

#### Bẫy 1 — `protect(socket)` là bắt buộc

Comment trong `DnsProxy.kt` gọi đây là *"lỗi phổ biến nhất khi viết VpnService"*:

```kotlin
// BẮT BUỘC: nếu không protect, gói ra sẽ quay lại tunnel -> vòng lặp vô hạn.
if (!protectSocket(socket)) {
    return null
}
```

Hãy hình dung: bạn đang chuyển tiếp truy vấn DNS ra `1.1.1.1`. Nhưng bạn đang có một
tunnel đang hoạt động, và mọi gói tin gửi ra đều... đi vào tunnel. Tức là gói tin đó
lại chảy vào chính `DnsProxy` của bạn. `DnsProxy` lại chuyển tiếp ra `1.1.1.1`. Lại
vào tunnel. **Vòng lặp vô hạn.** DNS treo hoàn toàn.

`VpnService.protect(socket)` là lời hứa với hệ điều hành: "socket này đừng đưa vào
tunnel của tôi". Bắt buộc, và phải gọi **trước** khi gửi.

Chú ý cách xử lý khi `protect` thất bại: trả `null`, tức là **bỏ truy vấn** — tuyệt
đối không gửi. Nếu gửi, ta đã tạo ra vòng lặp.

#### Bẫy 2 — `startForeground` phải gọi TRƯỚC `establish`

```kotlin
// PHẢI gọi startForeground trước khi establish(): nếu không, hệ thống có thể
// kill service ngay trong lúc đang dựng tunnel.
if (!startForegroundCompat(rules.size)) { ... }

val descriptor = establishTunnel()
```

Từ Android 8, service chạy nền lâu dài phải là foreground service. Nếu bạn dựng
tunnel trước rồi mới gọi `startForeground`, hệ thống có thể coi bạn là service nền
và kill ngay giữa chừng — để lại tunnel dở dang.

Đây là **thứ tự bắt buộc**, không phải sở thích. Và nó giải thích tại sao app phải
hiện một thông báo thường trực: thông báo đó không phải để trang trí, nó là cái giá
bắt buộc để được chạy nền.

#### Bẫy 3 — `setBlocking(true)`

```kotlin
// Chặn ở chế độ blocking: `read()` sẽ chờ thay vì trả 0 liên tục,
// tránh vòng lặp quay nóng CPU.
.setBlocking(true)
```

Nếu không đặt, `read()` trên fd của tunnel có thể trả về `0` ngay lập tức khi chưa
có dữ liệu. Vòng `while` của bạn sẽ quay hàng triệu vòng mỗi giây, đốt pin, mà không
làm gì. `setBlocking(true)` khiến `read()` **chờ** cho tới khi thực sự có gói tin.

Đây là ví dụ của một khái niệm bạn sẽ gặp nhiều khi làm hệ thống: **busy-wait vs
blocking**. Cùng một vòng lặp, khác một cờ, khác hoàn toàn về pin.

#### `onRevoke()` — tại sao không thể bỏ qua

```kotlin
override fun onRevoke() {
    Log.i(TAG, "onRevoke(): quyền VPN bị thu hồi.")
    VpnStateRepository.updateStatus(
        VpnStatus.ERROR,
        VpnErrorCode.PERMISSION_REVOKED,
        "Quyền VPN đã bị thu hồi. Hãy bật lại để tiếp tục chặn.",
    )
    teardown()
    stopSelf()
    super.onRevoke()
}
```

Comment trong code nói rõ đây là **điểm duy nhất** hệ thống thông báo cho bạn khi
người dùng tắt VPN từ Cài đặt, hoặc khi một app VPN khác chiếm quyền.

Nếu bạn không bắt sự kiện này, app sẽ hiển thị "đang chặn" trong khi thực tế không
chặn gì. Đó là lỗi nghiêm trọng về niềm tin — người dùng tin rằng mình được bảo vệ
trong khi không phải vậy.

Nguyên tắc chung của dự án này, được ghi trong `MEMORY.md`: **fail loudly, đừng chạy
rỗng.** Thà báo lỗi rõ ràng còn hơn chạy trong trạng thái sai mà UI nói dối.

#### `onStartCommand` — khi `intent` là `null`

```kotlin
else -> {
    // intent == null: hệ thống khởi động lại service sau khi tiến trình bị kill.
    // Ta phải TỰ PHỤC HỒI, vì trạng thái trong RAM đã mất sạch.
    if (BlocklistStore.currentRules().isNotEmpty()) {
        Log.i(TAG, "Service được khởi động lại bởi hệ thống — phục hồi tunnel.")
        startVpn()
        return START_STICKY
    }
    stopSelf()
    return START_NOT_STICKY
}
```

Đây là khác biệt triết học lớn so với web. Trên web, bạn không bao giờ nghĩ tới việc
"tiến trình của tôi bị hệ điều hành kill rồi khởi động lại". Trên Android, điều đó
xảy ra thường xuyên.

Khi hệ thống khởi động lại service, **mọi biến trong RAM đã mất**. Không có cách nào
biết trước đó service đang làm gì. Vì vậy code phải đọc lại từ đĩa
(`BlocklistStore.currentRules()`) và tự quyết định phục hồi.

Chú ý điều kiện: nếu danh sách chặn rỗng, **dừng hẳn** thay vì chạy một service nền
vô nghĩa. Đây là cách xử lý đúng — không phục hồi mù quáng.

### 3.6. `@Volatile` và `BlocklistStore` — hai luồng, một dữ liệu

**File:** `modules/domain-blocker/android/.../BlocklistStore.kt`

Đây là đoạn code tinh tế nhất trong toàn bộ dự án, và là chỗ bạn học được nhiều nhất
về lập trình đa luồng.

```kotlin
object BlocklistStore {

    private lateinit var prefs: SharedPreferences

    @Volatile
    private var published: DomainMatcher = DomainMatcher()

    /** Matcher đang được dùng để lọc. An toàn khi gọi từ bất kỳ thread nào. */
    val matcher: DomainMatcher get() = published
```

#### Vấn đề: hai luồng cùng chạm một dữ liệu

Comment trong file mô tả:

> Có HAI luồng truy cập dữ liệu này:
>   - Luồng JS (qua Module): ghi rule mới khi người dùng thêm/xoá domain.
>   - Luồng DNS (trong VpnService): đọc rule cho MỖI truy vấn, liên tục.
>
> Nếu dùng chung một `DomainMatcher` có thể sửa được, ta phải khoá ở luồng DNS —
> và mọi khoá ở đó đều trực tiếp làm tăng độ trễ phân giải tên miền.

Đây là điểm mấu chốt: **bạn không được khoá luồng DNS.** Mỗi lần khoá là một lần
chờ, và luồng DNS chạy hàng trăm lần mỗi giây. Khoá ở đó nghĩa là làm chậm mạng của
người dùng.

#### Giải pháp: bất biến hoá + công bố an toàn

```
Luồng JS                              Luồng DNS
   │                                      │
   │ 1. dựng DomainMatcher MỚI            │
   │    (từ danh sách đầy đủ)             │
   │                                      │
   │ 2. gán vào @Volatile published ──────┼──▶ 3. đọc published
   │                                      │       (đã dựng xong hoàn toàn)
   │ 3. instance cũ bị bỏ, GC thu hồi     │
   │    KHÔNG BAO GIỜ sửa instance đang   │
   │    được công bố                      │
```

Ba điểm cần hiểu:

**(a) Không bao giờ sửa instance đang được công bố.**

```kotlin
private fun publish(rules: List<String>) {
    // Dựng instance mới hoàn toàn rồi mới gán. KHÔNG sửa instance đang được công bố.
    published = DomainMatcher(rules)
}
```

Nếu bạn gọi `published.add(rule)` để sửa tại chỗ, luồng DNS có thể đang duyệt
HashSet giữa lúc bạn sửa nó. Kết quả là dữ liệu rác hoặc crash. Dựng instance mới
thì instance cũ trở thành **bất biến** — luồng DNS có thể đọc nó thoải mái.

**(b) `@Volatile` giải quyết vấn đề gì.**

Không có `@Volatile`, trình biên dịch và CPU có thể **đổi thứ tự** các phép ghi, và
luồng khác có thể thấy giá trị cũ do cache. Cụ thể: luồng DNS có thể thấy con trỏ
`published` mới **trước khi** nội dung `DomainMatcher` mới được ghi xong — và đọc
phải dữ liệu dở dang.

`@Volatile` là lời hứa: "mọi luồng đọc biến này sẽ thấy giá trị mới nhất, và mọi
phép ghi trước nó đã hoàn tất". Đây gọi là **safe publication**.

**(c) Đánh đổi được ghi rõ trong code.**

> Đánh đổi: mỗi lần đổi danh sách phải dựng lại toàn bộ HashSet. Với vài nghìn rule
> thì mất vài mili-giây, chỉ xảy ra khi người dùng thao tác — hoàn toàn chấp nhận được.

Đây là **quy tắc vàng** khi tối ưu: bạn không thể làm mọi thứ nhanh. Bạn phải chọn
chỗ nào nhanh. Ở đây chọn: đường đọc (hàng trăm lần/giây) nhanh tuyệt đối, đường ghi
(vài lần/phút, khi người dùng bấm) chậm hơn chút — đổi lại code đơn giản và đúng.

#### Tại sao ghi xuống đĩa TRƯỚC khi công bố ra bộ nhớ

```kotlin
/**
 * Thay toàn bộ danh sách. Ghi xuống đĩa TRƯỚC, rồi mới công bố ra bộ nhớ —
 * thứ tự này quan trọng: nếu tiến trình bị kill ngay sau đó, dữ liệu trên đĩa
 * vẫn là bản đầy đủ mới nhất.
 */
fun replaceAll(rules: List<String>) {
    persist(rules)
    publish(rules)
}
```

Nếu làm ngược lại (công bố trước, ghi đĩa sau) và tiến trình bị kill ở giữa, thì:
RAM có danh sách mới, đĩa vẫn có danh sách cũ. Lần sau service khởi động lại, nó đọc
đĩa và chặn theo danh sách cũ — người dùng mất thay đổi vừa thực hiện mà không hiểu
vì sao.

### 3.7. `lib/domain/matcher.ts` vs `DomainMatcher.kt` — cùng logic, hai ngôn ngữ

Bạn sẽ thắc mắc: tại sao phải viết thuật toán so khớp **hai lần**?

Lý do: `DomainMatcher.match()` chạy **cho mỗi truy vấn DNS**, trong tiến trình
native. Không thể gọi sang JS được — mỗi lần gọi là một vòng qua cầu nối
(serialize → JS → deserialize), tốn hàng mili-giây. Với hàng trăm truy vấn mỗi giây,
điều đó bất khả thi.

Vậy tại sao vẫn có bản TS? Vì:
1. Bản TS là **nguồn sự thật** — dễ đọc, dễ test nhất.
2. UI cũng cần so khớp, để cảnh báo "domain này đã bị rule kia che khuất".
3. Test TS chạy trên mọi máy, không cần Android SDK.

Đây là cái giá phải trả, và dự án kiểm soát nó bằng hai cơ chế:

- `tools/kotlin-parity/ParityHarness.kt` — 147 assertion, chạy **cùng bộ input** qua
  cả Kotlin lẫn TS và so kết quả.
- `__tests__/logic/platformContract.test.ts` — đọc source Kotlin/Swift như **văn bản**
  và so khớp tên hàm, tên event, mã lỗi.

Xem `docs/edge-cases.md` để biết thêm về cách kiểm soát rủi ro ba bản sao.

---

<a id="phần-4"></a>
## Phần 4 — Setup dự án từ đầu, đúng thứ tự

Phần này để bạn **dựng lại dự án từ con số 0**. Làm đúng thứ tự quan trọng — nhiều
lỗi khó hiểu đến từ việc cài sai thứ tự.

### Bước 0 — Cài môi trường

| Công cụ | Vì sao cần | Kiểm tra |
|---|---|---|
| **Node.js ≥ 22** | Chạy Expo, Metro, Jest | `node -v` |
| **JDK ≥ 17** | Biên dịch Kotlin, chạy Gradle | `java -version` |
| **Android Studio** | Chứa Android SDK — **bắt buộc** để build Android | Mở Android Studio → SDK Manager |
| **Xcode 15+** | Chỉ trên macOS. **Bắt buộc** để build iOS | `xcodebuild -version` |
| **Kotlin compiler** | Chỉ cần cho `npm run verify:kotlin` | `kotlinc -version` |
| **Tài khoản Apple Developer** | **Có trả phí.** Bắt buộc để xin entitlement Network Extension | — |

**Biến môi trường Android** (thêm vào `.bashrc` / `.zshrc`):

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export PATH="$PATH:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator"
```

Kiểm tra: `adb devices` phải chạy được (dù chưa có thiết bị nào).

> ⚠️ **Lưu ý về môi trường của chính dự án này:** dự án được viết trên Windows
> **không có Android SDK và không có Xcode**. Vì vậy `npm run verify` được thiết kế
> để chạy được mà không cần cả hai — nó chỉ kiểm logic thuần. Việc build thật
> **chưa từng chạy**. Xem `README.md` mục 8.

### Bước 1 — Tạo project Expo

```bash
npx create-expo-app@latest domain-blocker --template blank-typescript
cd domain-blocker
```

Template `blank-typescript` cho bạn TypeScript sẵn. Chọn cái này thay vì template
mặc định (có sẵn ví dụ) để bắt đầu sạch.

### Bước 2 — Cài dependencies, chia theo nhóm

Đừng cài từng cái một cách ngẫu hứng. Chia nhóm để hiểu mình đang thêm gì.

**Nhóm A — nền tảng Expo** (thường đã có sẵn):

```bash
npx expo install expo-router expo-constants expo-status-bar \
  expo-system-ui expo-linking expo-dev-client
```

**Nhóm B — UI và style:**

```bash
npx expo install nativewind tailwindcss
npx expo install react-native-reanimated react-native-gesture-handler \
  react-native-safe-area-context react-native-screens
npx expo install react-native-worklets
```

| Thư viện | Vì sao |
|---|---|
| `nativewind` | Cho phép dùng `className` trên component RN — bạn không phải học StyleSheet mới |
| `tailwindcss` | NativeWind v4 cần Tailwind v3 làm engine |
| `react-native-reanimated` | Animation chạy trên UI thread, không giật |
| `react-native-worklets` | Reanimated 4 tách phần "worklet" ra package riêng |
| `react-native-screens` | Tối ưu điều hướng — bắt buộc cho expo-router |

**Nhóm C — state và data:**

```bash
npx expo install zustand @tanstack/react-query
npx expo install react-hook-form zod
npx expo install react-native-mmkv react-native-nitro-modules
```

| Thư viện | Vì sao |
|---|---|
| `zustand` | State management, nhẹ hơn Redux nhiều |
| `@tanstack/react-query` | Quản lý dữ liệu bất đồng bộ (gọi native là async) |
| `react-hook-form` + `zod` | Form + validate. Bạn đã quen nếu làm web |
| `react-native-mmkv` | Lưu trữ nhanh. Nhanh hơn AsyncStorage nhiều lần |
| `react-native-nitro-modules` | MMKV v4 dùng Nitro làm engine — **bắt buộc** đi kèm |

**Nhóm D — build native:**

```bash
npx expo install expo-build-properties
```

**Nhóm E — dev dependencies:**

```bash
npm install -D @expo/config-plugins @expo/config-types \
  @testing-library/react-native jest jest-expo @types/jest @types/react \
  babel-preset-expo typescript
```

> 💡 **Loại trừ version check.** `react-native-mmkv` và `react-native-nitro-modules`
> thường bị `expo-doctor` báo lệch version. Thêm vào `package.json`:
>
> ```json
> "expo": {
>   "install": {
>     "exclude": ["react-native-mmkv", "react-native-nitro-modules"]
>   }
> }
> ```

### Bước 3 — Cấu hình TypeScript

`tsconfig.json`:

```json
{
  "extends": "expo/tsconfig.base",
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "allowImportingTsExtensions": true,
    "types": ["jest", "node"],
    "paths": { "@/*": ["./*"] }
  },
  "include": [
    "**/*.ts", "**/*.tsx",
    ".expo/types/**/*.ts", "expo-env.d.ts",
    "nativewind-env.d.ts", "types/**/*.d.ts"
  ],
  "exclude": ["node_modules", "android", "ios", "modules/**/android/build", "modules/**/ios/build"]
}
```

Hai điểm đáng chú ý:

- **`noUncheckedIndexedAccess: true`** — khi bạn truy cập `arr[0]`, TS sẽ coi kết quả
  là `T | undefined` thay vì `T`. Khắt khe hơn, nhưng cứu bạn khỏi lỗi
  `undefined is not a function` — loại lỗi phổ biến nhất trong JS.
- **`allowImportingTsExtensions: true`** — cần cho config plugin. Xem README mục 6.1
  để hiểu vì sao (đây là lỗi đã thực sự xảy ra trong dự án này).

`exclude` bỏ qua `android/` và `ios/` vì đó là thư mục **sinh tự động** bởi
`expo prebuild` — không phải code bạn viết, và không nên đưa vào typecheck.

### Bước 4 — Cấu hình NativeWind (4 file)

Đây là phần gây nhầm lẫn nhất khi mới setup. Cần **đúng bốn file**:

**4.1. `global.css`** — entry point của Tailwind:

```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

**4.2. `tailwind.config.js`** — khai báo file nào chứa `className`:

```js
module.exports = {
  content: [
    './app/**/*.{js,jsx,ts,tsx}',
    './components/**/*.{js,jsx,ts,tsx}',
    './lib/**/*.{js,jsx,ts,tsx}',
    './modules/**/src/**/*.{js,jsx,ts,tsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: { extend: { colors: { /* ... */ } } },
  plugins: [],
};
```

> ⚠️ **Lỗi hay gặp nhất:** quên thêm thư mục mới vào `content`. Tailwind sẽ *purge*
> (xoá) các class trong đó, và giao diện mất style mà không có thông báo lỗi nào.

**4.3. `metro.config.js`** — dạy Metro biên dịch CSS:

```js
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

module.exports = withNativeWind(config, {
  input: './global.css',
  inlineRem: 16,
});
```

**4.4. `babel.config.js`** — dạy Babel xử lý `className`:

```js
module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    plugins: [
      // Đặt cuối cùng. Nếu thiếu, NativeWind/Reanimated sẽ báo lỗi runtime.
      'react-native-worklets/plugin',
    ],
  };
};
```

Ba file này liên quan chặt với nhau. Nếu chỉ sửa một cái, bạn sẽ nhận lỗi khó hiểu.
**Sửa NativeWind thì sửa cả ba.**

**4.5. `nativewind-env.d.ts`** — cho TypeScript hiểu prop `className`:

```ts
/// <reference types="nativewind/types" />
import 'react-native';

declare module 'react-native' {
  interface ViewProps { className?: string; }
  interface TextProps { className?: string; }
  // ... các component khác
}
```

NativeWind thêm prop `className` ở runtime, nhưng TypeScript không biết. File này
khai báo thủ công. Không có nó, bạn sẽ thấy gạch đỏ dưới mọi `className`.

### Bước 5 — Cấu hình Jest (2 project)

`jest.config.js`:

```js
const shared = {
  preset: 'jest-expo',
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/$1' },
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/'],
};

module.exports = {
  projects: [
    {
      ...shared,
      displayName: 'logic',
      testMatch: ['<rootDir>/__tests__/logic/**/*.test.ts'],
      setupFilesAfterEnv: ['<rootDir>/jest.setup.logic.js'],
    },
    {
      ...shared,
      displayName: 'ui',
      testMatch: ['<rootDir>/__tests__/ui/**/*.test.tsx'],
      setupFilesAfterEnv: ['<rootDir>/jest.setup.ui.js'],
    },
  ],
};
```

**Vì sao tách hai project:** test logic chạy trong ~2 giây và không cần native. Test
UI chậm hơn nhiều và cần mock React Native. Tách ra để có thể chạy riêng cái nhanh —
đây là điều kiện để bạn thực sự chạy test thường xuyên.

`jest.setup.logic.js`:

```js
global.__DEV__ = true;

// Chặn MMKV để lib/storage/kv.ts luôn rơi vào nhánh MemoryKVStore
jest.mock('react-native-mmkv', () => {
  throw new Error('react-native-mmkv không có trong môi trường test');
});
```

`__DEV__` là biến do React Native định nghĩa ở runtime, không có trong Node. Phải
gán thủ công. Còn việc chặn MMKV là để test **không phụ thuộc native** — nhờ vậy
`npm run test:logic` chạy được trên mọi máy, kể cả CI không có Android SDK.

### Bước 6 — Tạo native module scaffold

Đây là bước biến dự án từ "app Expo bình thường" thành "app có code native tự viết".

**6.1. Cấu trúc thư mục:**

```
modules/domain-blocker/
├── expo-module.config.json
├── src/
│   ├── types.ts      ⭐ hợp đồng JS ↔ native
│   ├── index.ts      chọn native hay mock
│   └── DomainBlockerMock.ts
├── android/
│   ├── build.gradle
│   └── src/main/java/expo/modules/domainblocker/*.kt
├── ios/
│   ├── shared/*.swift
│   ├── extension/*.swift
│   └── DomainBlockerModule.swift
└── DomainBlocker.podspec
```

**6.2. `expo-module.config.json`** — nói cho Expo biết module nằm ở đâu:

```json
{
  "platforms": ["android", "ios"],
  "android": {
    "modules": ["expo.modules.domainblocker.DomainBlockerModule"]
  },
  "ios": {
    "modules": ["DomainBlockerModule"]
  }
}
```

**6.3. `src/types.ts`** — viết cái này **TRƯỚC TIÊN**, trước cả code native.

Đây là bài học quan trọng: **hợp đồng trước, cài đặt sau.** File này định nghĩa:

```ts
export type VpnStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'error';

export type VpnErrorCode =
  | 'PERMISSION_DENIED' | 'PERMISSION_REVOKED' | 'UNSUPPORTED_PLATFORM'
  | 'TUNNEL_START_FAILED' | 'TUNNEL_CONFIG_MISSING' | 'SERVICE_KILLED' | 'UNKNOWN';

export interface DomainBlockerNativeApi {
  startVpn(domains: string[]): Promise<void>;
  stopVpn(): Promise<void>;
  syncDomains(domains: string[]): Promise<void>;
  // ... 16 hàm tổng cộng
}
```

Tên hàm ở đây phải khớp **chính xác từng ký tự** với `AsyncFunction("startVpn")` bên
Kotlin. Có test riêng canh việc này (`platformContract.test.ts`).

### Bước 7 — Viết config plugin

Config plugin là code JS/TS chạy trong lúc `expo prebuild`, dùng để sửa file cấu
hình native sinh ra. Cần vì có những thứ `app.config.ts` không diễn đạt được — ví
dụ khai báo `<service>` trong `AndroidManifest.xml`.

**`plugins/withVpnConfig.ts`** (Android) — thêm quyền và khai báo service.
**`plugins/withVpnConfigIos.ts`** (iOS) — thêm entitlement và extension target.

Đăng ký trong `app.config.ts`:

```ts
plugins: [
  'expo-router',
  ['expo-build-properties', { /* ... */ }],
  './plugins/withVpnConfig',
  './plugins/withVpnConfigIos',
],
```

> ⚠️ **Bắt buộc:** mọi import tương đối trong `plugins/` phải có đuôi `.ts`.
> Đây là lỗi thật đã xảy ra trong dự án này và làm `expo start` chết. Xem
> `README.md` mục 6.1.

### Bước 8 — Prebuild và chạy

```bash
# Sinh thư mục android/ và ios/ từ app.config.ts + plugins
npx expo prebuild --clean

# Chạy trên thiết bị thật (KHÔNG dùng Expo Go — nó không có native module của bạn)
npx expo run:android --device
npx expo run:ios --device
```

**Vì sao không dùng Expo Go:** Expo Go là một app có sẵn, chỉ chứa các module phổ
biến. Native module bạn tự viết không có trong đó. Vì vậy dự án dùng
`expo-dev-client` và build app riêng.

**Kiểm tra tự động không cần thiết bị:**

```bash
npm run verify           # typecheck + test logic + đối chiếu Kotlin
npx expo config --type public   # bắt lỗi config plugin nạp không được
CI=1 npx expo start      # xác nhận Metro khởi động
```

---

<a id="phần-5"></a>
## Phần 5 — Kotlin/Swift cho người từ React + TS

Phần này là "từ điển" để bạn đọc code native mà không phải tra Google liên tục.

### 5.1. Bảng so sánh cú pháp

| Khái niệm | TypeScript | Kotlin | Swift |
|---|---|---|---|
| Khai báo biến | `const x = 1` | `val x = 1` | `let x = 1` |
| Biến đổi được | `let x = 1` | `var x = 1` | `var x = 1` |
| Kiểu tuỳ chọn | `string \| null` | `String?` | `String?` |
| Giá trị mặc định | `a ?? b` | `a ?: b` | `a ?? b` |
| Gọi method trên optional | `a?.b()` | `a?.b()` | `a?.b()` |
| Khẳng định không null | `a!` (TS) | `a!!` | `a!` |
| Hàm | `function f(): number` | `fun f(): Int` | `func f() -> Int` |
| Hàm mũi tên | `(x) => x * 2` | `{ x -> x * 2 }` | `{ x in x * 2 }` |
| Switch | `switch (x) { case ... }` | `when (x) { ... }` | `switch x { case ... }` |
| Interface | `interface A {}` | `interface A {}` | `protocol A {}` |
| Class | `class A {}` | `class A {}` | `class A {}` |
| Singleton | `const obj = { ... }` | `object Obj { ... }` | `enum` / `static let` |
| Nối chuỗi | `` `a${b}c` `` | `"a${b}c"` | `"a\(b)c"` |
| Bitwise OR | `a \| b` | `a or b` | `a \| b` |
| Bitwise AND | `a & b` | `a and b` | `a & b` |

### 5.2. `object` — singleton của Kotlin

Bạn sẽ thấy `object DnsMessage`, `object IpUdpPacket`, `object VpnConstants`. Đây là
cách Kotlin khai báo singleton:

```kotlin
object VpnConstants {
    const val DNS_PORT = 53
}
// dùng: VpnConstants.DNS_PORT
```

Tương đương trong TS là một object literal export:

```ts
export const VpnConstants = { DNS_PORT: 53 } as const;
```

Nhưng `object` của Kotlin mạnh hơn: nó có thể chứa hàm, biến `var`, và được khởi tạo
lười (lazy) khi lần đầu truy cập.

**Vì sao dùng `object` cho các class này:** chúng là tập hợp hàm thuần, không giữ
trạng thái. `DnsMessage.parseQuery()` không phụ thuộc instance nào. Dùng `object`
tránh phải tạo instance vô nghĩa.

### 5.3. `lateinit` — biến chưa có giá trị ngay

```kotlin
private lateinit var prefs: SharedPreferences
```

Kotlin bắt mọi biến `var` phải được khởi tạo. Nhưng có trường hợp bạn **không thể**
khởi tạo ngay — ở đây `SharedPreferences` cần một `Context` mà chỉ có khi app khởi
động.

`lateinit` là lời hứa: "tôi sẽ gán giá trị trước khi ai đó đọc nó". Nếu bạn đọc trước
khi gán, Kotlin ném `UninitializedPropertyAccessException`.

Tương đương TS: `let prefs!: SharedPreferences` (dấu `!` là definite assignment).

Trong code có kiểm tra an toàn:

```kotlin
fun loadFromDisk(): List<String> {
    if (!::prefs.isInitialized) return emptyList()
```

`::prefs.isInitialized` là cách hỏi "biến này đã được gán chưa".

### 5.4. `get() = ...` — property có logic

```kotlin
val matcher: DomainMatcher get() = published
```

Đây là **computed property**. Mỗi lần đọc `matcher`, Kotlin thực thi `published` và
trả về. Nó **không** lưu giá trị.

Tương đương TS: `get matcher() { return this.published; }`.

Tại sao quan trọng: nếu viết `val matcher: DomainMatcher = published`, giá trị được
chụp lại một lần và mãi mãi trả về instance cũ. Dùng `get()` thì mỗi lần đọc đều lấy
bản mới nhất — chính xác điều ta cần sau khi công bố matcher mới.

### 5.5. `and 0xFF`, `shl`, `ushr`, `inv` — thao tác bit

Kotlin **không có kiểu số nguyên không dấu** (`Byte` là −128..127). Dữ liệu mạng là
0..255. Vì vậy mọi chỗ đọc byte đều cần `and 0xFF`:

```kotlin
val length = buffer[i].toInt() and 0xFF     // -1 → 255
```

Các toán tử dịch bit:

| Kotlin | Nghĩa | TS tương đương |
|---|---|---|
| `a shl n` | dịch trái n bit | `a << n` |
| `a shr n` | dịch phải, giữ dấu | `a >> n` |
| `a ushr n` | dịch phải, không giữ dấu | `a >>> n` |
| `a and b` | AND | `a & b` |
| `a or b` | OR | `a \| b` |
| `a xor b` | XOR | `a ^ b` |
| `a.inv()` | đảo bit | `~a` |

Đọc ghi số 16 bit big-endian (dạng chuẩn của dữ liệu mạng):

```kotlin
private fun readU16(buffer: ByteArray, offset: Int): Int =
    ((buffer[offset].toInt() and 0xFF) shl 8) or (buffer[offset + 1].toInt() and 0xFF)
```

Dịch byte đầu lên 8 bit rồi ghép với byte sau. Big-endian nghĩa là byte **cao** đứng
trước.

### 5.6. `when` — switch mạnh hơn

```kotlin
val rdLength = when (questionType) {
    TYPE_A -> 4
    TYPE_AAAA -> 16
    else -> return null
}
```

Hai điểm khác `switch`:
- Là **biểu thức** — trả về giá trị, gán thẳng được.
- **Không cần `break`** — không có fall-through.

`else -> return null` là cú pháp gọn: nếu không khớp case nào, thoát khỏi hàm luôn.

### 5.7. Thread và đa luồng — khác biệt lớn nhất

Trên web, bạn gần như không bao giờ nghĩ về thread (Web Worker là ngoại lệ hiếm).
Trong code native, đây là vấn đề trung tâm.

```kotlin
workers = Executors.newFixedThreadPool(VpnConstants.WORKER_THREADS) { runnable ->
    Thread(runnable, "dns-worker").apply { isDaemon = true }
}
```

| Khái niệm | Nghĩa |
|---|---|
| `Thread` | Luồng thực thi. Nhiều thread chạy song song thật sự (khác JS) |
| `isDaemon = true` | Luồng "nền" — JVM không chờ nó kết thúc mới thoát |
| `ExecutorService` | Pool thread. Tạo sẵn N thread, tái sử dụng |
| `AtomicBoolean` | Biến boolean an toàn giữa các thread, có thao tác so-sánh-và-đổi nguyên tử |
| `synchronized(lock) { }` | Khoá — chỉ một thread được vào khối này tại một thời điểm |
| `@Volatile` | Đọc/ghi biến luôn thấy giá trị mới nhất giữa các thread |

**`AtomicBoolean.compareAndSet`** xuất hiện trong `DnsProxy.start()`:

```kotlin
fun start() {
    if (!running.compareAndSet(false, true)) return
```

Dòng này làm hai việc **nguyên tử** (không thể bị xen ngang): kiểm tra `running` có
phải `false` không, và nếu đúng thì đặt thành `true`. Kết quả `false` nghĩa là đã có
người khác start trước → thoát.

Nếu viết bằng hai dòng `if (!running.get()) { running.set(true) }`, hai thread có thể
cùng vượt qua kiểm tra và cả hai đều start → hai reader thread cùng đọc một fd → hỗn
loạn. Đây là **race condition** kinh điển.

### 5.8. Swift — vài điểm khác biệt

| Kotlin | Swift |
|---|---|
| `object X { }` | `enum X { static ... }` hoặc `final class` + `static let` |
| `fun f(): Int` | `func f() -> Int` |
| `when` | `switch` |
| `?:` (elvis) | `??` |
| `!!` | `!` |
| `ByteArray` | `[UInt8]` hoặc `Data` |
| `synchronized(lock) { }` | `NSLock` + `lock()` / `unlock()` |
| `@Volatile` | Không có tương đương trực tiếp → dùng `NSLock` bọc |

**Swift không có `@Volatile`.** Vì vậy bản iOS dùng cách khác để đạt cùng mục đích:
bọc trong `NSLock` và giữ **tham chiếu bất biến**. Xem `DnsProxyEngine.swift` — có
`stateLock = NSLock()`.

Đây là ví dụ về việc cùng một **ý tưởng** nhưng hai nền tảng có **công cụ** khác
nhau. Đừng cố dịch máy móc từ Kotlin sang Swift.

### 5.9. Ghi chú về iOS — vì sao khó hơn nhiều

Comment trong `withVpnConfigIos.ts` tóm gọn:

> Android: chỉ cần sửa XML — khai báo service là xong, hệ điều hành lo phần còn lại.
> iOS: cần thêm một TARGET BUILD riêng (một tiến trình độc lập do hệ thống quản lý),
> với bundle id riêng, Info.plist riêng, entitlements riêng, và phải được nhúng
> (embed) vào app chính. **Không có cách nào làm việc này chỉ bằng sửa file cấu hình.**

Hệ quả: trên iOS, code chặn chạy trong một **tiến trình riêng** (Network Extension).
Điều này dẫn tới hai khó khăn bạn sẽ gặp khi đọc code iOS:

1. **Không gọi được `sendEvent`.** Extension không nói chuyện trực tiếp với JS được.
   Giải pháp: extension ghi kết quả vào **App Group** (vùng lưu trữ dùng chung), và
   app chính **poll** (hỏi lại) mỗi 2 giây. Vì vậy `onDomainBlocked` trên iOS có độ
   trễ tới 2 giây, còn Android thì tức thì.

2. **App Group có thể không truy cập được.** Nếu cấu hình sai, `UserDefaults(suiteName:)`
   trả về `nil`. Code phải **từ chối khởi động tunnel** thay vì chạy với danh sách
   rỗng — xem `PacketTunnelProvider.startTunnel()`.

---

<a id="phần-6"></a>
## Phần 6 — Tự học theo: bài tập

Cách học hiệu quả nhất với codebase này: **đọc code, đoán kết quả, rồi kiểm chứng
bằng test**. Dưới đây là các bài tập theo thứ tự tăng dần.

### Bài 1 — Chạy test và đọc kết quả

```bash
npm run test:logic
npm run verify:kotlin
```

**Câu hỏi:** có bao nhiêu test? Bao nhiêu assertion Kotlin? File test nào dài nhất?

**Mục đích:** làm quen với vòng phản hồi nhanh. Đây là công cụ bạn sẽ dùng liên tục.

### Bài 2 — Tự tay kiểm tra thuật toán matcher

Tạo file `__tests__/logic/baitap.test.ts`:

```ts
import { DomainMatcher } from '@/lib/domain/matcher';

test('baitap: hieu ngu nghia wildcard', () => {
  const m = new DomainMatcher(['*.example.com']);

  // Đoán trước khi chạy!
  console.log('example.com     ->', m.match('example.com').blocked);
  console.log('www.example.com ->', m.match('www.example.com').blocked);
  console.log('a.b.example.com ->', m.match('a.b.example.com').blocked);
  console.log('notexample.com  ->', m.match('notexample.com').blocked);
});
```

**Đoán kết quả trước khi chạy.** Rồi đối chiếu với phần 3.2.

**Câu hỏi phụ:** `notexample.com` có bị chặn không? Vì sao? (Gợi ý: thuật toán cắt
theo **dấu chấm**, không phải so khớp chuỗi con.)

### Bài 3 — Đọc và giải thích một hàm Kotlin

Mở `DnsMessage.kt`, hàm `readName()`. Đây là hàm phức tạp nhất trong dự án.

**Câu hỏi:**
1. `MAX_POINTER_JUMPS = 16` để làm gì? Nếu bỏ đi thì chuyện gì xảy ra?
2. Tại sao `if (pointer >= offset) return null`?
3. Biến `afterName` để làm gì? Tại sao chỉ gán ở lần nhảy **đầu tiên**?

**Gợi ý:** đọc `ParityHarness.kt`, tìm nhóm test "gói dị dạng" — sẽ thấy các ca
kiểm tra tương ứng.

### Bài 4 — Vẽ lại luồng bằng tay

Không nhìn tài liệu. Vẽ lại luồng từ "trình duyệt hỏi DNS" tới "trang web không mở
được", ghi tên file và hàm ở mỗi bước. Rồi so với sơ đồ phần 1.3.

**Mục đích:** đây là bài kiểm tra hiểu biết thật sự. Nếu vẽ được không cần nhìn, bạn
đã nắm được kiến trúc.

### Bài 5 — Thêm một chế độ chặn mới

**Yêu cầu:** thêm chế độ `refused` — trả về RCODE 5 (REFUSED) thay vì 0.0.0.0.

Các bước:
1. Thêm `'refused'` vào `BlockResponseMode` trong `modules/domain-blocker/src/types.ts`
2. Thêm hằng `RCODE_REFUSED = 5` trong `DnsMessage.kt`
3. Xử lý trong `buildBlockedResponse()` — chú ý `buildSinkholeAnswer` phải trả `null`
4. Thêm vào `lib/domain/...` nếu UI cần
5. Cập nhật `ParityHarness.kt`
6. Chạy `npm run verify`

**Đây là bài tập mô phỏng đúng quy trình thật của dự án.** Chú ý bạn phải sửa **ba
nơi** (TS, Kotlin, và có thể Swift) — đó chính là cái giá của kiến trúc đa nền tảng,
và là lý do có `ParityHarness`.

### Bài 6 — Tìm một lỗi thật

Mở `DnsProxy.kt`, hàm `handleQuery()`. Giả sử `matcherProvider().match(host)` trả về
`blocked = true` nhưng `matchedRule = null`. Chuyện gì xảy ra?

```kotlin
val matchedRule = match.matchedRule ?: host
```

Dòng này xử lý trường hợp đó. **Câu hỏi:** có bao giờ `matchedRule` là `null` khi
`blocked = true` không? Đọc `DomainMatcher.match()` để trả lời. Nếu câu trả lời là
"không bao giờ", thì dòng `?: host` có phải code thừa không?

Đây là dạng câu hỏi bạn nên tự hỏi khi đọc mọi codebase: **"nhánh này có bao giờ chạy
không?"** — và nếu không, đó là code chết cần xoá (dự án này đã từng xoá hai mã lỗi
chết như vậy — xem `docs/edge-cases.md`).

### Bài 7 — Chạy trên thiết bị thật

Đây là bài tập quan trọng nhất, và cũng là bài **chưa ai trong dự án này làm được**
(vì máy dev không có Android SDK và không có Xcode).

```bash
npx expo prebuild --clean
npx expo run:android --device
```

Rồi làm theo `docs/release-checklist.md` mục B.

**Câu hỏi:** dòng nào trong checklist bạn đoán sẽ là chỗ đầu tiên thất bại? Vì sao?

---

## Phụ lục — Những chỗ dễ hiểu sai

Tổng hợp lại những điểm mà người đọc code lần đầu hay hiểu nhầm:

| Chỗ | Hiểu nhầm thường gặp | Sự thật |
|---|---|---|
| `addRoute(ip, 32)` | "Định tuyến cả dải mạng" | `/32` = **một địa chỉ duy nhất**. Đây là split tunnel |
| `and 0xFF` | "Code thừa" | Bắt buộc: Kotlin `Byte` có dấu, dữ liệu mạng không dấu |
| `?: return` khắp nơi | "Phòng thủ quá mức" | Dữ liệu từ mạng là **không tin cậy**; một gói hỏng không được giết tunnel |
| `ByteArray(n)` không ghi gì | "Thiếu code" | `ByteArray` **luôn** khởi tạo bằng 0 — với sinkhole, đó chính là `0.0.0.0` |
| `out[0] = query[0]` | "Sao chép vô nghĩa" | DNS ghép câu hỏi/trả lời bằng ID. Đổi ID = client bỏ qua câu trả lời |
| `@Volatile` | "Chỉ là tối ưu" | Là **tính đúng đắn**: không có nó, luồng DNS có thể đọc dữ liệu dở dang |
| `get() = published` | "Tương đương gán biến" | Là computed property — mỗi lần đọc lấy bản mới nhất |
| Ghi đĩa trước, công bố sau | "Thứ tự tuỳ ý" | Nếu kill ở giữa, đĩa phải là bản mới nhất |
| `object` trong Kotlin | "Giống class" | Là **singleton**, không tạo instance được |
| iOS trễ 2 giây | "Bug" | Extension là tiến trình riêng, không gọi được `sendEvent`. Là **giới hạn nền tảng** |

---

## Đọc tiếp

| Muốn hiểu | Đọc |
|---|---|
| Cách build, kiến trúc tổng quan | `README.md` |
| Hành vi ở các trường hợp biên | `docs/edge-cases.md` |
| Quy trình thêm extension iOS bằng Xcode | `docs/ios-extension-setup.md` |
| Checklist trước khi phát hành | `docs/release-checklist.md` |
| Cách kiểm chứng ba bản sao logic | `tools/kotlin-parity/ParityHarness.kt` |
| Hợp đồng JS ↔ native | `modules/domain-blocker/src/types.ts` |
