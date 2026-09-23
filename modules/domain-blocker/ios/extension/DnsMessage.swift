import Foundation

/// Chế độ trả lời khi một domain bị chặn.
///
/// - `sinkhole`: NOERROR kèm answer trỏ về địa chỉ rỗng (0.0.0.0 / ::).
/// - `nxdomain`: RCODE=3, không answer — trông giống "domain không tồn tại".
///
/// Đánh đổi: `sinkhole` làm trình duyệt thất bại NGAY (kết nối tới 0.0.0.0 bị từ chối),
/// nhanh hơn nhiều so với để nó chờ timeout. `nxdomain` "sạch" hơn về mặt giao thức
/// nhưng một số trình duyệt coi NXDOMAIN là sự cố mạng và tự thử lại nhiều lần.
public enum BlockResponseMode: String {
    case sinkhole
    case nxdomain

    /// Đọc từ cấu hình; giá trị lạ -> về mặc định `sinkhole` (an toàn hơn).
    public static func from(_ raw: Any?) -> BlockResponseMode {
        guard let string = raw as? String, let mode = BlockResponseMode(rawValue: string) else {
            return .sinkhole
        }
        return mode
    }
}

/// DnsMessage — đọc truy vấn DNS và dựng câu trả lời.
///
/// ⚠️ ĐÂY LÀ BẢN MIRROR của `DnsMessage.kt` (Android).
///
/// ⚠️ LOGIC THUẦN: không import NetworkExtension -> test được ngoài extension target.
///
/// CẤU TRÚC MỘT GÓI DNS (RFC 1035):
///   ┌─────────────────────────────────────────────┐
///   │ Header (12 byte)                            │
///   │   ID(2) FLAGS(2) QDCOUNT(2) ANCOUNT(2)      │
///   │   NSCOUNT(2) ARCOUNT(2)                     │
///   ├─────────────────────────────────────────────┤
///   │ Question: QNAME (chuỗi label) QTYPE(2) QCLASS(2) │
///   ├─────────────────────────────────────────────┤
///   │ Answer / Authority / Additional (tùy)       │
///   └─────────────────────────────────────────────┘
///
/// QNAME được mã hoá dạng: [độ dài 1 byte][label] ... [0x00]
///   "www.facebook.com" -> 03 'w' 'w' 'w' 08 'f'... 03 'c' 'o' 'm' 00
public enum DnsMessage {

    public static let headerSize = 12

    public static let typeA: UInt16 = 1
    public static let typeAAAA: UInt16 = 28
    public static let classIn: UInt16 = 1

    public static let rcodeNoError: UInt16 = 0
    public static let rcodeNxDomain: UInt16 = 3

    /// Bit cờ trong trường FLAGS (byte 2-3 của header).
    private static let flagQr: UInt16 = 0x8000
    private static let flagOpcodeMask: UInt16 = 0x7800
    private static let flagRd: UInt16 = 0x0100
    private static let flagRa: UInt16 = 0x0080

    /// Giới hạn số lần nhảy con trỏ nén — chống vòng lặp vô hạn từ gói độc hại.
    private static let maxPointerJumps = 16

    public struct Query {
        public let id: UInt16
        public let flags: UInt16
        /// Tên miền ở dạng chuỗi, đã bỏ dấu chấm cuối. Rỗng nếu không đọc được.
        public let questionName: String
        public let questionType: UInt16
        public let questionClass: UInt16
        /// Offset NGAY SAU phần question — nơi bắt đầu answer.
        public let questionEndOffset: Int
    }

    /// Đọc truy vấn DNS. Trả về nil nếu gói không hợp lệ.
    /// Chỉ xử lý truy vấn có đúng 1 question — đây là trường hợp của mọi resolver thực tế.
    public static func parseQuery(_ payload: [UInt8], _ length: Int) -> Query? {
        guard length >= headerSize, payload.count >= length else { return nil }

        let qdCount = readU16(payload, 4)
        guard qdCount == 1 else { return nil }

        // QR = 0 nghĩa là truy vấn. Nếu QR = 1 thì đây là response -> bỏ qua.
        let flags = readU16(payload, 2)
        guard (flags & flagQr) == 0 else { return nil }

        guard let nameResult = readName(payload, length, headerSize) else { return nil }
        let (name, afterName) = nameResult

        guard afterName + 4 <= length else { return nil }
        let qType = readU16(payload, afterName)
        let qClass = readU16(payload, afterName + 2)

        return Query(
            id: readU16(payload, 0),
            flags: flags,
            questionName: name,
            questionType: qType,
            questionClass: qClass,
            questionEndOffset: afterName + 4
        )
    }

    /// Dựng câu trả lời cho một truy vấn bị chặn.
    ///
    /// SINKHOLE: trả NOERROR kèm 1 answer trỏ về địa chỉ rỗng.
    ///   - A    -> 0.0.0.0
    ///   - AAAA -> ::
    ///   - loại khác (HTTPS, CNAME, MX...) -> NOERROR không answer, để trình duyệt
    ///     tự hỏi tiếp A/AAAA rồi bị chặn ở đó.
    ///
    /// NXDOMAIN: RCODE=3, không answer.
    ///
    /// Trả về nil nếu không dựng được (gói hỏng) — khi đó caller nên bỏ qua.
    public static func buildBlockedResponse(
        query: [UInt8],
        queryLength: Int,
        parsed: Query,
        mode: BlockResponseMode
    ) -> [UInt8]? {
        guard parsed.questionEndOffset <= queryLength, query.count >= queryLength else { return nil }

        let questionLength = parsed.questionEndOffset - headerSize
        guard questionLength > 0 else { return nil }

        let answer = buildSinkholeAnswer(parsed.questionType, mode)
        let answerLength = answer?.count ?? 0

        var out = zeroBuffer(headerSize + questionLength + answerLength)

        // ---- ID: sao chép nguyên từ truy vấn để client ghép được cặp hỏi/đáp.
        out[0] = query[0]
        out[1] = query[1]

        // ---- FLAGS: QR=1 (đây là response), giữ Opcode và RD từ truy vấn, bật RA.
        let opcode = parsed.flags & flagOpcodeMask
        let rd = parsed.flags & flagRd
        let rcode = mode == .nxdomain ? rcodeNxDomain : rcodeNoError
        let flags = flagQr | opcode | rd | flagRa | rcode
        writeU16(&out, 2, flags)

        // ---- Số lượng bản ghi.
        writeU16(&out, 4, 1) // QDCOUNT
        writeU16(&out, 6, answer != nil ? 1 : 0) // ANCOUNT
        writeU16(&out, 8, 0) // NSCOUNT
        writeU16(&out, 10, 0) // ARCOUNT

        // ---- Question: sao chép nguyên văn (đã đúng định dạng).
        out.replaceSubrange(
            headerSize..<(headerSize + questionLength),
            with: query[headerSize..<(headerSize + questionLength)]
        )

        // ---- Answer.
        if let answer {
            out.replaceSubrange(
                (headerSize + questionLength)..<(headerSize + questionLength + answerLength),
                with: answer
            )
        }

        return out
    }

    /// Dựng bản ghi answer cho chế độ sinkhole.
    /// Trả về nil nếu loại truy vấn không nên trả answer (để NOERROR rỗng).
    private static func buildSinkholeAnswer(_ questionType: UInt16, _ mode: BlockResponseMode) -> [UInt8]? {
        if mode == .nxdomain { return nil }

        let rdLength: Int
        switch questionType {
        case typeA: rdLength = 4
        case typeAAAA: rdLength = 16
        default: return nil
        }

        // NAME(2) TYPE(2) CLASS(2) TTL(4) RDLENGTH(2) RDATA(rdLength)
        var answer = zeroBuffer(12 + rdLength)
        writeU16(&answer, 0, 0xC00C) // con trỏ nén trỏ tới QNAME ở offset 12
        writeU16(&answer, 2, questionType)
        writeU16(&answer, 4, classIn)
        writeU32(&answer, 6, 60) // TTL 60s — đủ ngắn để rule mới có hiệu lực nhanh
        writeU16(&answer, 10, UInt16(rdLength))
        // RDATA đã là 0 sẵn (0.0.0.0 hoặc ::) nhờ zeroBuffer.
        return answer
    }

    /// Đọc một tên miền dạng label, có hỗ trợ con trỏ nén.
    /// Trả về (tên, offset ngay sau tên) hoặc nil nếu gói hỏng.
    private static func readName(_ payload: [UInt8], _ length: Int, _ startOffset: Int) -> (String, Int)? {
        var builder = ""
        var offset = startOffset
        var afterName = -1
        var jumps = 0

        while true {
            if offset >= length { return nil }

            let labelLength = Int(payload[offset])

            // 0x00 = kết thúc tên.
            if labelLength == 0 {
                offset += 1
                break
            }

            // 0b11xxxxxx = con trỏ nén (14 bit offset).
            if (labelLength & 0xC0) == 0xC0 {
                if offset + 1 >= length { return nil }
                let pointer = ((labelLength & 0x3F) << 8) | Int(payload[offset + 1])
                // Ghi nhớ vị trí quay lại chỉ ở lần nhảy ĐẦU TIÊN.
                if afterName == -1 { afterName = offset + 2 }
                // Con trỏ phải trỏ về phía trước gói, nếu không là gói độc hại.
                if pointer >= offset { return nil }
                offset = pointer
                jumps += 1
                if jumps > maxPointerJumps { return nil }
                continue
            }

            // 0b01xxxxxx và 0b10xxxxxx không được định nghĩa -> gói hỏng.
            if (labelLength & 0xC0) != 0 { return nil }

            if offset + 1 + labelLength > length { return nil }

            if !builder.isEmpty { builder.append(".") }
            for i in 0..<labelLength {
                let ch = Int(payload[offset + 1 + i])
                // Ký tự ngoài ASCII in được -> tên không hợp lệ với DNS thông thường.
                if ch < 0x21 || ch > 0x7E { return nil }
                builder.append(Character(UnicodeScalar(UInt8(ch))))
            }
            offset += 1 + labelLength
        }

        let end = afterName != -1 ? afterName : offset
        return (builder, end)
    }

    // ────────────────────────────────────────────────────────── tiện ích byte

    public static func readU16(_ buffer: [UInt8], _ offset: Int) -> UInt16 {
        return (UInt16(buffer[offset]) << 8) | UInt16(buffer[offset + 1])
    }

    public static func writeU16(_ buffer: inout [UInt8], _ offset: Int, _ value: UInt16) {
        buffer[offset] = UInt8((value >> 8) & 0xFF)
        buffer[offset + 1] = UInt8(value & 0xFF)
    }

    public static func writeU32(_ buffer: inout [UInt8], _ offset: Int, _ value: UInt32) {
        buffer[offset] = UInt8((value >> 24) & 0xFF)
        buffer[offset + 1] = UInt8((value >> 16) & 0xFF)
        buffer[offset + 2] = UInt8((value >> 8) & 0xFF)
        buffer[offset + 3] = UInt8(value & 0xFF)
    }

    private static func zeroBuffer(_ size: Int) -> [UInt8] {
        return [UInt8](repeating: 0, count: size)
    }

    // ──────────────────────────────────────────────────────── tiện ích test

    /// Mã hoá một tên miền thành định dạng label của DNS.
    /// Dùng trong test để dựng truy vấn giả mà không cần mạng.
    public static func encodeName(_ name: String) -> [UInt8] {
        var trimmed = name
        while trimmed.hasSuffix(".") { trimmed.removeLast() }
        let parts = trimmed.split(separator: ".").map(String.init).filter { !$0.isEmpty }

        let size = parts.reduce(0) { $0 + 1 + $1.utf8.count } + 1
        var out = zeroBuffer(size)
        var offset = 0
        for part in parts {
            let bytes = Array(part.utf8)
            out[offset] = UInt8(bytes.count)
            offset += 1
            for byte in bytes {
                out[offset] = byte
                offset += 1
            }
        }
        out[offset] = 0
        return out
    }

    /// Dựng một truy vấn DNS hoàn chỉnh (chỉ phần payload, chưa có IP/UDP header).
    /// Dùng trong test.
    public static func buildQuery(id: UInt16, name: String, type: UInt16 = DnsMessage.typeA) -> [UInt8] {
        let encoded = encodeName(name)
        var out = zeroBuffer(headerSize + encoded.count + 4)
        writeU16(&out, 0, id)
        writeU16(&out, 2, flagRd) // truy vấn đệ quy, RD=1
        writeU16(&out, 4, 1) // QDCOUNT
        out.replaceSubrange(headerSize..<(headerSize + encoded.count), with: encoded)
        writeU16(&out, headerSize + encoded.count, type)
        writeU16(&out, headerSize + encoded.count + 2, classIn)
        return out
    }
}
