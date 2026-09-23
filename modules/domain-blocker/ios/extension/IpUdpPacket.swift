import Foundation

/// IpUdpPacket — đọc và dựng gói IPv4/UDP.
///
/// ⚠️ ĐÂY LÀ BẢN MIRROR của `IpUdpPacket.kt` (Android).
/// Mọi thay đổi ngữ nghĩa ở đây PHẢI được áp dụng ở đó, nếu không hai nền tảng sẽ
/// cho ra gói tin khác nhau — và lỗi loại này chỉ lộ ra trên thiết bị thật.
///
/// ═══════════════════════════════════════════════════════════════════════════
/// VÌ SAO PHẢI TỰ DỰNG GÓI
/// ═══════════════════════════════════════════════════════════════════════════
/// Extension nhận được ở `packetFlow` những gói IP thô. Muốn trả lời một truy vấn DNS,
/// ta phải tự tạo gói IP/UDP hoàn chỉnh (đảo chiều nguồn/đích, tính lại checksum)
/// rồi ghi lại vào flow. Không có thư viện nào làm việc này thay.
///
/// ⚠️ LOGIC THUẦN: file này không import NetworkExtension. Nhờ vậy nó có thể được
/// đưa vào một test target chạy trên macOS mà không cần quyền Network Extension.
/// Đây cũng là lý do các hàm chỉ nhận `[UInt8]` chứ không nhận `Data`/`NEPacketTunnelFlow`.
///
/// GIỚI HẠN ĐÃ BIẾT (v1):
///   - Chỉ hỗ trợ IPv4. Gói IPv6 bị bỏ qua. Vì tunnel chỉ định tuyến tới DNS server
///     IPv4 (10.111.222.2), hệ điều hành sẽ gửi truy vấn qua IPv4.
///   - Bỏ qua mảnh phân đoạn (fragment) không phải mảnh đầu. Truy vấn DNS luôn nhỏ
///     (< 512 byte mặc định) nên gần như không bao giờ bị phân đoạn.
public enum IpUdpPacket {

    public static let ipv4MinHeader = 20
    public static let udpHeaderSize = 8
    public static let protocolUdp: UInt8 = 17

    /// Kết quả đọc header. `payloadOffset`/`payloadLength` trỏ tới phần DNS bên trong.
    /// `srcIp`/`dstIp` là mảng 4 byte.
    public struct View {
        public let headerLength: Int
        public let srcIp: [UInt8]
        public let dstIp: [UInt8]
        public let srcPort: UInt16
        public let dstPort: UInt16
        public let payloadOffset: Int
        public let payloadLength: Int
        public let totalLength: Int
        public let identification: UInt16
        public let dscp: UInt8
    }

    /// Đọc một gói từ buffer. Trả về nil nếu gói không phải IPv4/UDP hợp lệ
    /// hoặc bị cắt cụt.
    ///
    /// Hàm này KHÔNG ném ngoại lệ và KHÔNG `fatalError`: dữ liệu đến từ mạng nên phải
    /// coi là không tin cậy. Một gói dị dạng không được phép làm chết luồng đọc của VPN
    /// (trên iOS, crash của extension khiến iOS TẮT VPN và hiện cảnh báo hệ thống).
    ///
    /// - Parameters:
    ///   - buffer: mảng byte thô.
    ///   - length: số byte hợp lệ trong `buffer`.
    public static func parse(_ buffer: [UInt8], _ length: Int) -> View? {
        // Kiểm tra `buffer.count >= length` là bổ sung so với bản Kotlin: bên Kotlin,
        // `length > buffer.size` sẽ ném ArrayIndexOutOfBounds. Ở đây ta chủ động trả nil
        // để giữ đúng tính chất "không bao giờ ném" của hàm.
        guard length >= ipv4MinHeader + udpHeaderSize, buffer.count >= length else { return nil }

        let versionAndIhl = Int(buffer[0])
        guard (versionAndIhl >> 4) == 4 else { return nil } // không phải IPv4

        let headerLength = (versionAndIhl & 0x0F) * 4
        guard headerLength >= ipv4MinHeader else { return nil }
        guard length >= headerLength + udpHeaderSize else { return nil }

        let totalLength = Int(readU16(buffer, 2))
        guard totalLength >= headerLength + udpHeaderSize else { return nil }
        // `totalLength > length` nghĩa là gói bị cắt -> không xử lý.
        guard totalLength <= length else { return nil }

        guard buffer[9] == protocolUdp else { return nil }

        // Bỏ qua mảnh phân đoạn (offset != 0). Mảnh đầu (offset == 0) vẫn xử lý được
        // nếu MF=1, nhưng truy vấn DNS không bao giờ bị phân đoạn nên ta bỏ luôn cho chắc.
        let flagsAndFragmentOffset = readU16(buffer, 6)
        guard (flagsAndFragmentOffset & 0x1FFF) == 0 else { return nil }

        let udpOffset = headerLength
        let srcPort = readU16(buffer, udpOffset)
        let dstPort = readU16(buffer, udpOffset + 2)
        let udpLength = Int(readU16(buffer, udpOffset + 4))
        guard udpLength >= udpHeaderSize else { return nil }

        let payloadOffset = udpOffset + udpHeaderSize
        let payloadLength = udpLength - udpHeaderSize
        guard payloadOffset + payloadLength <= totalLength else { return nil }

        return View(
            headerLength: headerLength,
            srcIp: Array(buffer[12..<16]),
            dstIp: Array(buffer[16..<20]),
            srcPort: srcPort,
            dstPort: dstPort,
            payloadOffset: payloadOffset,
            payloadLength: payloadLength,
            totalLength: totalLength,
            identification: readU16(buffer, 4),
            dscp: buffer[1]
        )
    }

    /// Dựng gói trả lời: đảo chiều nguồn/đích, gắn payload, tính lại checksum.
    ///
    /// Ghi thẳng vào `out` và trả về tổng độ dài — tránh cấp phát mảng mới ở đường nóng
    /// (hàm này được gọi cho mỗi truy vấn DNS).
    ///
    /// - Returns: tổng độ dài gói đã ghi vào `out`.
    @discardableResult
    public static func buildResponse(
        original: View,
        payload: [UInt8],
        payloadLength: Int,
        out: inout [UInt8]
    ) -> Int {
        let ipHeaderLength = ipv4MinHeader
        let udpLength = udpHeaderSize + payloadLength
        let totalLength = ipHeaderLength + udpLength

        // `precondition` chứ không phải `guard`: buffer nhỏ là lỗi LẬP TRÌNH của caller
        // (hằng số tính sai), không phải dữ liệu xấu từ mạng. Giữ đúng hành vi `require`
        // của bản Kotlin. Ở bản release, `precondition` bị lược bỏ nên không tốn gì.
        precondition(out.count >= totalLength, "buffer quá nhỏ: cần \(totalLength), có \(out.count)")
        precondition(payload.count >= payloadLength, "payload ngắn hơn payloadLength")

        // ---------------- IPv4 header ----------------
        out[0] = 0x45 // version 4, IHL 5 (không có option)
        out[1] = original.dscp
        writeU16(&out, 2, UInt16(totalLength))
        writeU16(&out, 4, original.identification)
        writeU16(&out, 6, 0x4000) // Don't Fragment
        out[8] = 64 // TTL
        out[9] = protocolUdp
        writeU16(&out, 10, 0) // checksum để trống, tính sau
        // Đảo chiều: nguồn mới = đích cũ, đích mới = nguồn cũ.
        out.replaceSubrange(12..<16, with: original.dstIp)
        out.replaceSubrange(16..<20, with: original.srcIp)

        let ipChecksum = checksum(out, 0, ipHeaderLength)
        writeU16(&out, 10, ipChecksum)

        // ---------------- UDP header ----------------
        let udpOffset = ipHeaderLength
        writeU16(&out, udpOffset, original.dstPort)
        writeU16(&out, udpOffset + 2, original.srcPort)
        writeU16(&out, udpOffset + 4, UInt16(udpLength))
        writeU16(&out, udpOffset + 6, 0) // checksum để trống, tính sau
        out.replaceSubrange(
            (udpOffset + udpHeaderSize)..<(udpOffset + udpHeaderSize + payloadLength),
            with: payload[0..<payloadLength]
        )

        let udpSum = udpChecksum(out, udpOffset, udpLength)
        writeU16(&out, udpOffset + 6, udpSum)

        return totalLength
    }

    /// Checksum Internet chuẩn (RFC 1071): tổng bù một của các word 16 bit.
    ///
    /// `Int` trong Swift là 64 bit nên không có nguy cơ tràn như bản Kotlin
    /// (bên đó phải dùng `Long` một cách có chủ ý).
    public static func checksum(_ data: [UInt8], _ offset: Int, _ length: Int) -> UInt16 {
        var sum = 0
        var i = offset
        let end = offset + length

        while i + 1 < end {
            sum += (Int(data[i]) << 8) | Int(data[i + 1])
            i += 2
        }
        // Byte lẻ cuối cùng được đệm 0 ở bên phải.
        if i < end { sum += Int(data[i]) << 8 }

        // Gấp các bit tràn về 16 bit thấp.
        while (sum >> 16) != 0 {
            sum = (sum & 0xFFFF) + (sum >> 16)
        }
        return UInt16((~sum) & 0xFFFF)
    }

    /// Checksum UDP có tính pseudo-header (RFC 768).
    /// Pseudo-header gồm: IP nguồn, IP đích, 0x00, protocol, độ dài UDP.
    private static func udpChecksum(_ packet: [UInt8], _ udpOffset: Int, _ udpLength: Int) -> UInt16 {
        var sum = 0

        // Pseudo-header: 4 byte IP nguồn + 4 byte IP đích (đã ở vị trí 12..19).
        var i = 12
        while i < 20 {
            sum += (Int(packet[i]) << 8) | Int(packet[i + 1])
            i += 2
        }
        sum += Int(protocolUdp)
        sum += udpLength

        // UDP header + payload. Trường checksum lúc này đang là 0 nên không cần trừ.
        var j = udpOffset
        let end = udpOffset + udpLength
        while j + 1 < end {
            sum += (Int(packet[j]) << 8) | Int(packet[j + 1])
            j += 2
        }
        if j < end { sum += Int(packet[j]) << 8 }

        while (sum >> 16) != 0 {
            sum = (sum & 0xFFFF) + (sum >> 16)
        }

        let result = UInt16((~sum) & 0xFFFF)
        // Với UDP, checksum bằng 0 có nghĩa là "không tính checksum".
        // Nếu phép tính ra đúng 0, phải gửi 0xFFFF để phân biệt với "bỏ qua".
        return result == 0 ? 0xFFFF : result
    }

    // ────────────────────────────────────────────────────────── tiện ích byte

    public static func readU16(_ buffer: [UInt8], _ offset: Int) -> UInt16 {
        return (UInt16(buffer[offset]) << 8) | UInt16(buffer[offset + 1])
    }

    public static func writeU16(_ buffer: inout [UInt8], _ offset: Int, _ value: UInt16) {
        buffer[offset] = UInt8((value >> 8) & 0xFF)
        buffer[offset + 1] = UInt8(value & 0xFF)
    }

    /// Tạo mảng byte đã điền 0 với kích thước cho trước.
    /// Dùng thay cho `ByteArray(n)` của Kotlin.
    public static func zeroBuffer(_ size: Int) -> [UInt8] {
        return [UInt8](repeating: 0, count: size)
    }
}
