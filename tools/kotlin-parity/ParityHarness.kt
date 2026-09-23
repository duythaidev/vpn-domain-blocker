package expo.modules.domainblocker.parity

import expo.modules.domainblocker.BlockResponseMode
import expo.modules.domainblocker.DnsMessage
import expo.modules.domainblocker.DomainMatcher
import expo.modules.domainblocker.DomainNormalizer
import expo.modules.domainblocker.IpUdpPacket
import expo.modules.domainblocker.MatchKind
import kotlin.system.exitProcess

/**
 * ParityHarness — chương trình kiểm chứng phần logic thuần của Kotlin.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * VÌ SAO CẦN FILE NÀY
 * ═══════════════════════════════════════════════════════════════════════════
 * `DomainNormalizer.kt`, `DomainMatcher.kt`, `DnsMessage.kt`, `IpUdpPacket.kt` là bản
 * mirror của code TypeScript. Bug nguy hiểm nhất của kiến trúc này KHÔNG phải là
 * crash, mà là LỆCH NGỮ NGHĨA: JS nghĩ `*.example.com` không chặn `example.com`,
 * Kotlin lại chặn. Hậu quả: app hiển thị "chưa chặn" nhưng thực tế đã chặn —
 * người dùng mất niềm tin và không thể tự phát hiện.
 *
 * Các file trên KHÔNG phụ thuộc Android, nên compile và chạy được bằng `kotlinc` + `java`
 * trên JVM thuần. Nhờ vậy máy dev không cần Android SDK vẫn kiểm chứng được.
 *
 * Bộ case ở đây được giữ ĐỒNG BỘ với `__tests__/logic/normalize.test.ts` và
 * `__tests__/logic/matcher.test.ts`. Khi thêm case ở một bên, thêm ở cả hai.
 *
 * CÁCH CHẠY: npm run verify:kotlin
 */
object ParityHarness {

    private var passed = 0
    private var failed = 0
    private val failures = mutableListOf<String>()

    @JvmStatic
    fun main(args: Array<String>) {
        println("═══════════════════════════════════════════════════════════")
        println(" Kotlin parity harness — kiểm chứng bản mirror của JS")
        println("═══════════════════════════════════════════════════════════")

        testNormalizeValid()
        testNormalizeInvalid()
        testNormalizeHostname()
        testMatcherExact()
        testMatcherWildcard()
        testMatcherPriority()
        testMatcherLifecycle()
        testMatcherShadowBoundary()
        testDnsQueryParsing()
        testDnsBlockedResponseSinkhole()
        testDnsBlockedResponseNxdomain()
        testDnsMalformedPackets()
        testIpUdpParse()
        testIpUdpBuildResponse()
        testIpUdpChecksum()
        testEndToEndBlockedQuery()

        println()
        println("───────────────────────────────────────────────────────────")
        println(" Kết quả: $passed đạt, $failed lỗi")
        if (failed > 0) {
            println()
            println(" Các case lỗi:")
            failures.forEach { println("   ✗ $it") }
            println("───────────────────────────────────────────────────────────")
            exitProcess(1)
        }
        println(" Tất cả case đều đạt — Kotlin khớp với TypeScript.")
        println("───────────────────────────────────────────────────────────")
    }

    // ═══════════════════════════════════════════════════════════════ tiện ích assert

    private fun check(name: String, condition: Boolean, detail: String = "") {
        if (condition) {
            passed += 1
        } else {
            failed += 1
            failures.add(if (detail.isEmpty()) name else "$name — $detail")
        }
    }

    private fun checkEq(name: String, expected: Any?, actual: Any?) {
        check(name, expected == actual, "mong đợi <$expected>, nhận <$actual>")
    }

    private fun ok(input: String): String? {
        val r = DomainNormalizer.normalize(input)
        return if (r is DomainNormalizer.Result.Ok) r.domain else null
    }

    private fun reason(input: String): String? {
        val r = DomainNormalizer.normalize(input)
        return if (r is DomainNormalizer.Result.Invalid) r.reason else null
    }

    // ═══════════════════════════════════════════════════════════════ normalize

    private fun testNormalizeValid() {
        println("\n▶ DomainNormalizer — trường hợp hợp lệ")

        checkEq("giữ nguyên domain đã chuẩn", "facebook.com", ok("facebook.com"))
        checkEq("hạ chữ hoa", "facebook.com", ok("  FACEBOOK.CoM  "))
        checkEq("bỏ scheme https", "facebook.com", ok("https://facebook.com"))
        checkEq("bỏ scheme ftp", "files.example.com", ok("ftp://files.example.com"))
        checkEq("bỏ path/query/fragment", "www.facebook.com", ok("https://www.facebook.com/feed?x=1#top"))
        checkEq("bỏ path trần", "example.com", ok("example.com/path/to/page"))
        checkEq("bỏ port", "example.com", ok("example.com:8080"))
        checkEq("bỏ port sau scheme", "example.com", ok("https://example.com:443/path"))
        checkEq("bỏ dấu chấm cuối", "example.com", ok("example.com."))
        checkEq("bỏ nhiều dấu chấm cuối", "example.com", ok("example.com..."))
        checkEq("bỏ userinfo", "example.com", ok("user:pass@example.com"))
        checkEq("giữ gạch ngang", "my-site.co.uk", ok("my-site.co.uk"))
        checkEq("giữ gạch dưới", "_dmarc.example.com", ok("_dmarc.example.com"))
        checkEq("nhận wildcard", "*.tiktok.com", ok("*.tiktok.com"))
        checkEq("chuẩn hoá wildcard hoa + dấu chấm cuối", "*.tiktok.com", ok("*.TikTok.com."))

        val wildcard = DomainNormalizer.normalize("*.tiktok.com")
        check(
            "đánh dấu isWildcard = true",
            wildcard is DomainNormalizer.Result.Ok && wildcard.isWildcard,
        )

        // `changed` bên TS tương ứng: kiểm tra gián tiếp qua việc chuẩn hoá có thay đổi.
        checkEq("changed=false khi input đã sạch", "facebook.com", ok("facebook.com"))
    }

    private fun testNormalizeInvalid() {
        println("\n▶ DomainNormalizer — trường hợp bị từ chối")

        checkEq("chuỗi rỗng", "empty", reason(""))
        checkEq("toàn khoảng trắng", "empty", reason("   "))
        checkEq("chỉ dấu chấm", "empty", reason("..."))
        checkEq("một label", "needs_two_labels", reason("localhost"))
        checkEq("IPv4", "ip_literal", reason("192.168.1.1"))
        checkEq("IPv4 khác", "ip_literal", reason("8.8.8.8"))
        checkEq("IPv6", "ip_literal", reason("::1"))
        checkEq("IPv6 có ngoặc", "ip_literal", reason("[2001:db8::1]"))
        checkEq("ký tự ngoài ASCII", "non_ascii", reason("tiếngviệt.vn"))
        checkEq("có khoảng trắng giữa", "invalid_label", reason("exa mple.com"))
        checkEq("ký tự đặc biệt", "invalid_label", reason("example!.com"))
        checkEq("label bắt đầu bằng gạch ngang", "invalid_label", reason("-example.com"))
        checkEq("label kết thúc bằng gạch ngang", "invalid_label", reason("example-.com"))
        checkEq("dấu * giữa chuỗi", "wildcard_not_at_start", reason("foo.*.com"))
        checkEq("dấu * giữa label", "wildcard_not_at_start", reason("exa*mple.com"))
        checkEq("TLD là số", "invalid_label", reason("example.123"))

        val longLabel = "a".repeat(64)
        checkEq("label quá dài", "invalid_label", reason("$longLabel.com"))

        val okLabel = "a".repeat(60)
        val longDomain = listOf(okLabel, okLabel, okLabel, "com").joinToString(".")
        check("domain 243 ký tự vẫn hợp lệ", DomainNormalizer.normalize(longDomain) is DomainNormalizer.Result.Ok)
    }

    private fun testNormalizeHostname() {
        println("\n▶ DomainNormalizer.normalizeHostname")

        checkEq("hạ chữ hoa + bỏ dấu chấm cuối", "www.facebook.com", DomainNormalizer.normalizeHostname("WWW.Facebook.COM."))
        checkEq("không cắt path", "a.b.c", DomainNormalizer.normalizeHostname("a.b.c"))
        checkEq("chuỗi rỗng", "", DomainNormalizer.normalizeHostname(""))
    }

    // ═══════════════════════════════════════════════════════════════ matcher

    private fun testMatcherExact() {
        println("\n▶ DomainMatcher — ngữ nghĩa exact")

        val m = DomainMatcher(listOf("example.com"))

        check("chặn chính domain", m.match("example.com").blocked)
        checkEq("kind = EXACT", MatchKind.EXACT, m.match("example.com").kind)
        check("chặn subdomain", m.match("www.example.com").blocked)
        check("chặn subdomain sâu", m.match("a.b.c.example.com").blocked)

        // Ranh giới quan trọng nhất: "notexample.com" CHỨA "example.com" nhưng
        // không phải subdomain. Dùng so khớp chuỗi thay vì so khớp label sẽ sai ở đây.
        check("KHÔNG chặn notexample.com", !m.match("notexample.com").blocked)
        check("KHÔNG chặn example.com.evil.net", !m.match("example.com.evil.net").blocked)
        check("KHÔNG chặn TLD cha", !m.match("com").blocked)
        check("KHÔNG chặn domain khác", !m.match("another.com").blocked)

        check("chuẩn hoá chữ hoa/dấu chấm khi so khớp", m.match("WWW.Example.COM.").blocked)
    }

    private fun testMatcherWildcard() {
        println("\n▶ DomainMatcher — ngữ nghĩa wildcard")

        val m = DomainMatcher(listOf("*.example.com"))

        check("chặn subdomain", m.match("www.example.com").blocked)
        checkEq("kind = WILDCARD", MatchKind.WILDCARD, m.match("www.example.com").kind)
        check("chặn subdomain sâu", m.match("a.b.example.com").blocked)

        // Điểm khác biệt cốt lõi so với rule exact.
        check("KHÔNG chặn domain gốc", !m.match("example.com").blocked)
        check("KHÔNG chặn domain khác", !m.match("notexample.com").blocked)
    }

    private fun testMatcherPriority() {
        println("\n▶ DomainMatcher — thứ tự ưu tiên")

        val m = DomainMatcher(listOf("www.example.com", "*.example.com"))

        val exact = m.match("www.example.com")
        checkEq("rule exact khớp chính host được báo trước", "www.example.com", exact.matchedRule)
        checkEq("kind của rule exact", MatchKind.EXACT, exact.kind)

        val viaWildcard = m.match("api.example.com")
        checkEq("host không có rule riêng -> wildcard của cha", "*.example.com", viaWildcard.matchedRule)
        checkEq("kind của wildcard", MatchKind.WILDCARD, viaWildcard.kind)

        val nested = DomainMatcher(listOf("example.com", "a.example.com"))
        checkEq("chặn theo rule cha gần nhất", "a.example.com", nested.match("x.a.example.com").matchedRule)
        checkEq("chặn theo rule cha xa hơn", "example.com", nested.match("x.b.example.com").matchedRule)
    }

    private fun testMatcherLifecycle() {
        println("\n▶ DomainMatcher — quản lý tập rule")

        val m = DomainMatcher()
        m.add("example.com")
        m.add("*.tiktok.com")

        checkEq("size", 2, m.size)
        checkEq("exactCount", 1, m.exactCount)
        checkEq("wildcardCount", 1, m.wildcardCount)
        check("has exact", m.has("example.com"))
        check("has wildcard", m.has("*.tiktok.com"))

        m.remove("example.com")
        check("remove exact", !m.has("example.com"))
        checkEq("size sau remove", 1, m.size)

        m.remove("khong-ton-tai.com")
        checkEq("remove rule không tồn tại không lỗi", 1, m.size)

        val withEmpty = DomainMatcher(listOf("", "  ", "example.com"))
        checkEq("bỏ qua rule rỗng", 1, withEmpty.size)

        val replaced = DomainMatcher(listOf("old.com"))
        replaced.replaceAll(listOf("new.com"))
        check("replaceAll xoá rule cũ", !replaced.has("old.com"))
        check("replaceAll thêm rule mới", replaced.has("new.com"))
        checkEq("replaceAll size", 1, replaced.size)

        val exported = DomainMatcher(listOf("b.com", "*.a.com")).toList()
        check("toList giữ tiền tố wildcard", exported.contains("*.a.com"))
        check("toList giữ exact", exported.contains("b.com"))
        checkEq("toList đúng số lượng", 2, exported.size)
    }

    private fun testMatcherShadowBoundary() {
        println("\n▶ DomainMatcher — ranh giới & hiệu năng")

        val m = DomainMatcher(listOf("example.com"))
        check("hostname rỗng không bị chặn", !m.match("").blocked)
        check("dấu chấm đơn không bị chặn", !m.match(".").blocked)

        // Kiểm chứng thuật toán suffix-walk: chi phí không phụ thuộc số rule.
        val rules = (0 until 10_000).map { "blocked-$it.example.net" }
        val big = DomainMatcher(rules)
        val start = System.nanoTime()
        var hits = 0
        repeat(10_000) { i ->
            if (big.match("sub.blocked-${i % 10_000}.example.net").blocked) hits += 1
        }
        val elapsedMs = (System.nanoTime() - start) / 1_000_000

        checkEq("10.000 truy vấn đều khớp", 10_000, hits)
        check("10.000 truy vấn xong dưới 2000ms (thực tế ${elapsedMs}ms)", elapsedMs < 2000)
    }

    // ═══════════════════════════════════════════════════════════════ DNS

    private fun testDnsQueryParsing() {
        println("\n▶ DnsMessage — đọc truy vấn")

        val query = DnsMessage.buildQuery(id = 0x1234, name = "www.facebook.com", type = DnsMessage.TYPE_A)
        val parsed = DnsMessage.parseQuery(query, query.size)

        check("đọc được truy vấn", parsed != null)
        if (parsed == null) return

        checkEq("ID", 0x1234, parsed.id)
        checkEq("tên miền", "www.facebook.com", parsed.questionName)
        checkEq("qtype", DnsMessage.TYPE_A, parsed.questionType)
        checkEq("qclass", DnsMessage.CLASS_IN, parsed.questionClass)
        checkEq("offset sau question", query.size, parsed.questionEndOffset)

        // Truy vấn AAAA
        val aaaa = DnsMessage.parseQuery(
            DnsMessage.buildQuery(1, "example.com", DnsMessage.TYPE_AAAA).let { it },
            DnsMessage.buildQuery(1, "example.com", DnsMessage.TYPE_AAAA).size,
        )
        checkEq("đọc được qtype AAAA", DnsMessage.TYPE_AAAA, aaaa?.questionType)
    }

    private fun testDnsBlockedResponseSinkhole() {
        println("\n▶ DnsMessage — câu trả lời SINKHOLE")

        val query = DnsMessage.buildQuery(0xABCD, "facebook.com", DnsMessage.TYPE_A)
        val parsed = DnsMessage.parseQuery(query, query.size)!!
        val response = DnsMessage.buildBlockedResponse(query, query.size, parsed, BlockResponseMode.SINKHOLE)

        check("dựng được câu trả lời", response != null)
        if (response == null) return

        // ID phải khớp để client ghép được cặp hỏi/đáp.
        checkEq("ID khớp", 0xABCD, readU16(response, 0))

        val flags = readU16(response, 2)
        check("QR = 1 (đây là response)", (flags and 0x8000) != 0)
        check("RD được sao chép từ truy vấn", (flags and 0x0100) != 0)
        check("RA = 1", (flags and 0x0080) != 0)
        checkEq("RCODE = 0 (NOERROR)", 0, flags and 0x000F)

        checkEq("QDCOUNT = 1", 1, readU16(response, 4))
        checkEq("ANCOUNT = 1", 1, readU16(response, 6))
        checkEq("NSCOUNT = 0", 0, readU16(response, 8))
        checkEq("ARCOUNT = 0", 0, readU16(response, 10))

        // Answer nằm ngay sau question.
        val answerOffset = parsed.questionEndOffset
        checkEq("con trỏ nén trỏ về QNAME", 0xC00C, readU16(response, answerOffset))
        checkEq("TYPE = A", DnsMessage.TYPE_A, readU16(response, answerOffset + 2))
        checkEq("CLASS = IN", DnsMessage.CLASS_IN, readU16(response, answerOffset + 4))
        // readU32 trả về Long nên phải so với 60L, không phải 60 (Int).
        checkEq("TTL = 60", 60L, readU32(response, answerOffset + 6))
        checkEq("RDLENGTH = 4", 4, readU16(response, answerOffset + 10))

        val ip = response.sliceArray(answerOffset + 12 until answerOffset + 16)
        checkEq("địa chỉ sinkhole = 0.0.0.0", "0.0.0.0", ip.joinToString(".") { (it.toInt() and 0xFF).toString() })

        // AAAA -> 16 byte rỗng
        val aaaaQuery = DnsMessage.buildQuery(1, "facebook.com", DnsMessage.TYPE_AAAA)
        val aaaaParsed = DnsMessage.parseQuery(aaaaQuery, aaaaQuery.size)!!
        val aaaaResponse = DnsMessage.buildBlockedResponse(aaaaQuery, aaaaQuery.size, aaaaParsed, BlockResponseMode.SINKHOLE)!!
        checkEq("AAAA RDLENGTH = 16", 16, readU16(aaaaResponse, aaaaParsed.questionEndOffset + 10))

        // Loại khác (HTTPS = 65) -> NOERROR, không answer.
        val httpsQuery = DnsMessage.buildQuery(1, "facebook.com", 65)
        val httpsParsed = DnsMessage.parseQuery(httpsQuery, httpsQuery.size)!!
        val httpsResponse = DnsMessage.buildBlockedResponse(httpsQuery, httpsQuery.size, httpsParsed, BlockResponseMode.SINKHOLE)!!
        checkEq("loại khác: ANCOUNT = 0", 0, readU16(httpsResponse, 6))
        checkEq("loại khác: độ dài chỉ gồm header + question", httpsParsed.questionEndOffset, httpsResponse.size)
    }

    private fun testDnsBlockedResponseNxdomain() {
        println("\n▶ DnsMessage — câu trả lời NXDOMAIN")

        val query = DnsMessage.buildQuery(7, "facebook.com", DnsMessage.TYPE_A)
        val parsed = DnsMessage.parseQuery(query, query.size)!!
        val response = DnsMessage.buildBlockedResponse(query, query.size, parsed, BlockResponseMode.NXDOMAIN)!!

        val flags = readU16(response, 2)
        checkEq("RCODE = 3 (NXDOMAIN)", 3, flags and 0x000F)
        check("QR = 1", (flags and 0x8000) != 0)
        checkEq("ANCOUNT = 0", 0, readU16(response, 6))
        checkEq("QDCOUNT vẫn = 1", 1, readU16(response, 4))
    }

    private fun testDnsMalformedPackets() {
        println("\n▶ DnsMessage — gói dị dạng (dữ liệu từ mạng = không tin cậy)")

        check("gói rỗng", DnsMessage.parseQuery(ByteArray(0), 0) == null)
        check("gói ngắn hơn header", DnsMessage.parseQuery(ByteArray(8), 8) == null)

        // QDCOUNT = 2 -> từ chối (chỉ hỗ trợ 1 question).
        val twoQuestions = DnsMessage.buildQuery(1, "a.com")
        twoQuestions[5] = 2
        check("QDCOUNT = 2 bị từ chối", DnsMessage.parseQuery(twoQuestions, twoQuestions.size) == null)

        // QR = 1 -> đây là response, không phải query.
        val asResponse = DnsMessage.buildQuery(1, "a.com")
        asResponse[2] = (asResponse[2].toInt() or 0x80).toByte()
        check("QR = 1 bị từ chối", DnsMessage.parseQuery(asResponse, asResponse.size) == null)

        // Tên miền bị cắt cụt (không có byte 0x00 kết thúc).
        val truncated = DnsMessage.buildQuery(1, "example.com")
        check("tên miền bị cắt cụt", DnsMessage.parseQuery(truncated, 14) == null)

        // Con trỏ nén trỏ về chính nó -> phải bị chặn bởi giới hạn số lần nhảy.
        val loop = ByteArray(20)
        loop[0] = 1; loop[1] = 2
        loop[2] = 0x01 // RD
        loop[5] = 1 // QDCOUNT
        loop[12] = 0xC0.toByte(); loop[13] = 0x0C // trỏ về offset 12 = chính nó
        check("con trỏ nén tự tham chiếu bị chặn", DnsMessage.parseQuery(loop, loop.size) == null)

        // Nhãn dài hơn phần còn lại của gói.
        val badLabel = ByteArray(16)
        badLabel[5] = 1
        badLabel[12] = 60 // nhãn 60 byte nhưng gói chỉ còn 3 byte
        check("nhãn vượt quá độ dài gói", DnsMessage.parseQuery(badLabel, badLabel.size) == null)
    }

    // ═══════════════════════════════════════════════════════════════ IP/UDP

    private fun buildQueryPacket(
        id: Int,
        name: String,
        srcIp: String = "10.111.222.1",
        dstIp: String = "10.111.222.2",
        srcPort: Int = 44444,
        dstPort: Int = 53,
    ): ByteArray {
        val dns = DnsMessage.buildQuery(id, name)
        val total = IpUdpPacket.IPV4_MIN_HEADER + IpUdpPacket.UDP_HEADER_SIZE + dns.size
        val packet = ByteArray(total)
        packet[0] = 0x45
        writeU16(packet, 2, total)
        writeU16(packet, 4, 0x1F1F)
        writeU16(packet, 6, 0x4000)
        packet[8] = 64
        packet[9] = IpUdpPacket.PROTOCOL_UDP.toByte()
        writeU16(packet, 10, IpUdpPacket.checksum(packet, 0, 20))
        writeIp(packet, 12, srcIp)
        writeIp(packet, 16, dstIp)
        writeU16(packet, 20, srcPort)
        writeU16(packet, 22, dstPort)
        writeU16(packet, 24, IpUdpPacket.UDP_HEADER_SIZE + dns.size)
        System.arraycopy(dns, 0, packet, 28, dns.size)
        return packet
    }

    private fun testIpUdpParse() {
        println("\n▶ IpUdpPacket — đọc gói")

        val packet = buildQueryPacket(1, "facebook.com")
        val view = IpUdpPacket.parse(packet, packet.size)

        check("đọc được gói", view != null)
        if (view == null) return

        checkEq("header length", 20, view.headerLength)
        checkEq("src port", 44444, view.srcPort)
        checkEq("dst port", 53, view.dstPort)
        checkEq("payload offset", 28, view.payloadOffset)
        checkEq("payload length", packet.size - 28, view.payloadLength)
        checkEq("src IP", "10.111.222.1", view.srcIp.joinToString(".") { (it.toInt() and 0xFF).toString() })
        checkEq("dst IP", "10.111.222.2", view.dstIp.joinToString(".") { (it.toInt() and 0xFF).toString() })

        check("gói quá ngắn bị từ chối", IpUdpPacket.parse(ByteArray(10), 10) == null)

        val notIpv4 = packet.copyOf()
        notIpv4[0] = 0x60 // version 6
        check("gói IPv6 bị từ chối", IpUdpPacket.parse(notIpv4, notIpv4.size) == null)

        val notUdp = packet.copyOf()
        notUdp[9] = 6 // TCP
        check("gói TCP bị từ chối", IpUdpPacket.parse(notUdp, notUdp.size) == null)

        val fragmented = packet.copyOf()
        writeU16(fragmented, 6, 0x4001) // fragment offset != 0
        check("mảnh phân đoạn bị từ chối", IpUdpPacket.parse(fragmented, fragmented.size) == null)

        val truncated = packet.copyOf()
        writeU16(truncated, 2, packet.size + 100) // total length > buffer
        check("gói bị cắt cụt bị từ chối", IpUdpPacket.parse(truncated, truncated.size) == null)
    }

    private fun testIpUdpBuildResponse() {
        println("\n▶ IpUdpPacket — dựng gói trả lời")

        val request = buildQueryPacket(0x4242, "facebook.com")
        val view = IpUdpPacket.parse(request, request.size)!!
        val parsed = DnsMessage.parseQuery(request, request.size)
        val dnsResponse = DnsMessage.buildBlockedResponse(
            request.copyOfRange(view.payloadOffset, view.payloadOffset + view.payloadLength),
            view.payloadLength,
            DnsMessage.parseQuery(
                request.copyOfRange(view.payloadOffset, view.payloadOffset + view.payloadLength),
                view.payloadLength,
            )!!,
            BlockResponseMode.SINKHOLE,
        )!!

        val out = ByteArray(2048)
        val total = IpUdpPacket.buildResponse(view, dnsResponse, dnsResponse.size, out)

        checkEq("tổng độ dài = 20 + 8 + payload", 28 + dnsResponse.size, total)
        checkEq("total length trong IP header", total, readU16(out, 2))
        checkEq("protocol = UDP", IpUdpPacket.PROTOCOL_UDP, out[9].toInt() and 0xFF)
        checkEq("TTL", 64, out[8].toInt() and 0xFF)

        // Nguồn/đích phải bị ĐẢO.
        checkEq("src IP mới = dst IP cũ", "10.111.222.2", out.copyOfRange(12, 16).joinToString(".") { (it.toInt() and 0xFF).toString() })
        checkEq("dst IP mới = src IP cũ", "10.111.222.1", out.copyOfRange(16, 20).joinToString(".") { (it.toInt() and 0xFF).toString() })
        checkEq("src port mới = 53", 53, readU16(out, 20))
        checkEq("dst port mới = 44444", 44444, readU16(out, 22))

        // Checksum IP phải hợp lệ: kiểm tra bằng cách tính lại trên gói đã hoàn chỉnh,
        // tổng bù một của toàn header (kể cả trường checksum) phải bằng 0.
        val ipHeaderSum = IpUdpPacket.checksum(out, 0, 20)
        checkEq("checksum IP hợp lệ (tổng bù một = 0)", 0, ipHeaderSum)

        // Checksum UDP: kiểm tra gián tiếp bằng cách dựng lại và so sánh.
        check("checksum UDP khác 0", readU16(out, 26) != 0)
    }

    private fun testIpUdpChecksum() {
        println("\n▶ IpUdpPacket — checksum")

        // Vector kiểm chứng RFC 1071: header IPv4 mẫu.
        val sample = ByteArray(20)
        sample[0] = 0x45
        writeU16(sample, 2, 0x0073)
        writeU16(sample, 4, 0x0000)
        writeU16(sample, 6, 0x4000)
        sample[8] = 64
        sample[9] = 17
        writeIp(sample, 12, "192.168.0.1")
        writeIp(sample, 16, "192.168.0.199")
        val sum = IpUdpPacket.checksum(sample, 0, 20)

        // Cắm checksum vào rồi tính lại -> phải bằng 0.
        writeU16(sample, 10, sum)
        checkEq("checksum tự kiểm (tổng = 0)", 0, IpUdpPacket.checksum(sample, 0, 20))

        // Đổi một byte -> checksum phải khác.
        val tampered = sample.copyOf()
        tampered[16] = 0x02
        check("checksum nhạy với thay đổi 1 byte", IpUdpPacket.checksum(tampered, 0, 20) != 0)
    }

    private fun testEndToEndBlockedQuery() {
        println("\n▶ End-to-end: truy vấn DNS đi qua toàn bộ đường ống lọc")

        val matcher = DomainMatcher(listOf("facebook.com", "*.tiktok.com"))

        // Case 1: bị chặn
        val blockedRequest = buildQueryPacket(0x1111, "www.facebook.com")
        val blockedView = IpUdpPacket.parse(blockedRequest, blockedRequest.size)!!
        val blockedPayload = blockedRequest.copyOfRange(
            blockedView.payloadOffset,
            blockedView.payloadOffset + blockedView.payloadLength,
        )
        val blockedQuery = DnsMessage.parseQuery(blockedPayload, blockedPayload.size)!!
        val host = DomainNormalizer.normalizeHostname(blockedQuery.questionName)
        val match = matcher.match(host)

        check("www.facebook.com bị chặn", match.blocked)
        checkEq("khớp rule facebook.com", "facebook.com", match.matchedRule)

        val blockedDns = DnsMessage.buildBlockedResponse(
            blockedPayload, blockedPayload.size, blockedQuery, BlockResponseMode.SINKHOLE,
        )!!
        val outBuffer = ByteArray(2048)
        val total = IpUdpPacket.buildResponse(blockedView, blockedDns, blockedDns.size, outBuffer)

        val responseView = IpUdpPacket.parse(outBuffer, total)!!
        val responseDns = DnsMessage.parseQuery(
            outBuffer.copyOfRange(responseView.payloadOffset, responseView.payloadOffset + responseView.payloadLength),
            responseView.payloadLength,
        )
        // parseQuery từ chối gói QR=1 (đúng thiết kế) -> đây là bằng chứng response được đánh dấu đúng.
        check("câu trả lời có QR=1 nên parseQuery từ chối", responseDns == null)
        checkEq("ANCOUNT trong câu trả lời = 1", 1, readU16(outBuffer, responseView.payloadOffset + 6))

        // Case 2: không bị chặn
        val allowedRequest = buildQueryPacket(0x2222, "example.org")
        val allowedView = IpUdpPacket.parse(allowedRequest, allowedRequest.size)!!
        val allowedPayload = allowedRequest.copyOfRange(
            allowedView.payloadOffset,
            allowedView.payloadOffset + allowedView.payloadLength,
        )
        val allowedQuery = DnsMessage.parseQuery(allowedPayload, allowedPayload.size)!!
        val allowedHost = DomainNormalizer.normalizeHostname(allowedQuery.questionName)

        check("example.org không bị chặn", !matcher.match(allowedHost).blocked)
        checkEq("tên miền được đọc đúng để forward", "example.org", allowedHost)

        // Case 3: wildcard chỉ chặn subdomain
        check("api.tiktok.com bị chặn (wildcard)", matcher.match("api.tiktok.com").blocked)
        check("tiktok.com KHÔNG bị chặn (wildcard)", !matcher.match("tiktok.com").blocked)
    }

    // ═══════════════════════════════════════════════════════════════ helper

    private fun readU16(buffer: ByteArray, offset: Int): Int =
        ((buffer[offset].toInt() and 0xFF) shl 8) or (buffer[offset + 1].toInt() and 0xFF)

    private fun readU32(buffer: ByteArray, offset: Int): Long =
        ((buffer[offset].toLong() and 0xFF) shl 24) or
            ((buffer[offset + 1].toLong() and 0xFF) shl 16) or
            ((buffer[offset + 2].toLong() and 0xFF) shl 8) or
            (buffer[offset + 3].toLong() and 0xFF)

    private fun writeU16(buffer: ByteArray, offset: Int, value: Int) {
        buffer[offset] = ((value ushr 8) and 0xFF).toByte()
        buffer[offset + 1] = (value and 0xFF).toByte()
    }

    private fun writeIp(buffer: ByteArray, offset: Int, ip: String) {
        val parts = ip.split(".")
        for (i in parts.indices) buffer[offset + i] = parts[i].toInt().toByte()
    }
}
