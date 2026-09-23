package expo.modules.domainblocker

/**
 * IpUdpPacket — đọc và dựng gói IPv4/UDP.
 *
 * VÌ SAO PHẢI TỰ DỰNG GÓI:
 *   VPN service nhận được ở `tun` những gói IP thô. Muốn trả lời một truy vấn DNS,
 *   ta phải tự tạo gói IP/UDP hoàn chỉnh (đảo chiều nguồn/đích, tính lại checksum)
 *   rồi ghi lại vào `tun`. Không có thư viện nào làm việc này thay.
 *
 * ⚠️ FILE NÀY LÀ LOGIC THUẦN: không phụ thuộc Android, nên compile và test được
 * trên JVM bằng kotlinc. Đây là lý do các hàm ở đây chỉ nhận `ByteArray` chứ không
 * nhận `ByteBuffer` hay `ParcelFileDescriptor`.
 *
 * GIỚI HẠN ĐÃ BIẾT (v1):
 *   - Chỉ hỗ trợ IPv4. Gói IPv6 bị bỏ qua. Vì tunnel chỉ định tuyến tới DNS server
 *     IPv4 (10.111.222.2), hệ điều hành sẽ gửi truy vấn qua IPv4.
 *   - Bỏ qua mảnh phân đoạn (fragment) không phải mảnh đầu. Truy vấn DNS luôn nhỏ
 *     (< 512 byte mặc định) nên gần như không bao giờ bị phân đoạn.
 */
object IpUdpPacket {

    const val IPV4_MIN_HEADER = 20
    const val UDP_HEADER_SIZE = 8
    const val PROTOCOL_UDP = 17

    /**
     * Kết quả đọc header. `payloadOffset/payloadLength` trỏ tới phần DNS bên trong.
     * `srcIp`/`dstIp` là mảng 4 byte.
     */
    class View(
        val headerLength: Int,
        val srcIp: ByteArray,
        val dstIp: ByteArray,
        val srcPort: Int,
        val dstPort: Int,
        val payloadOffset: Int,
        val payloadLength: Int,
        val totalLength: Int,
        val identification: Int,
        val dscp: Int,
    )

    /**
     * Đọc một gói từ buffer. Trả về null nếu gói không phải IPv4/UDP hợp lệ
     * hoặc bị cắt cụt.
     *
     * Hàm này KHÔNG ném ngoại lệ: dữ liệu đến từ mạng nên phải coi là không tin cậy.
     * Một gói dị dạng không được phép làm chết luồng đọc của VPN.
     */
    fun parse(buffer: ByteArray, length: Int): View? {
        if (length < IPV4_MIN_HEADER + UDP_HEADER_SIZE) return null

        val versionAndIhl = buffer[0].toInt() and 0xFF
        if ((versionAndIhl ushr 4) != 4) return null // không phải IPv4

        val headerLength = (versionAndIhl and 0x0F) * 4
        if (headerLength < IPV4_MIN_HEADER) return null
        if (length < headerLength + UDP_HEADER_SIZE) return null

        val totalLength = readU16(buffer, 2)
        if (totalLength < headerLength + UDP_HEADER_SIZE) return null
        // `totalLength > length` nghĩa là gói bị cắt -> không xử lý.
        if (totalLength > length) return null

        val protocol = buffer[9].toInt() and 0xFF
        if (protocol != PROTOCOL_UDP) return null

        // Bỏ qua mảnh phân đoạn (offset != 0). Mảnh đầu (offset == 0) vẫn xử lý được
        // nếu MF=1, nhưng truy vấn DNS không bao giờ bị phân đoạn nên ta bỏ luôn cho chắc.
        val flagsAndFragmentOffset = readU16(buffer, 6)
        if ((flagsAndFragmentOffset and 0x1FFF) != 0) return null

        val udpOffset = headerLength
        val srcPort = readU16(buffer, udpOffset)
        val dstPort = readU16(buffer, udpOffset + 2)
        val udpLength = readU16(buffer, udpOffset + 4)
        if (udpLength < UDP_HEADER_SIZE) return null

        val payloadOffset = udpOffset + UDP_HEADER_SIZE
        val payloadLength = udpLength - UDP_HEADER_SIZE
        if (payloadOffset + payloadLength > totalLength) return null

        return View(
            headerLength = headerLength,
            srcIp = buffer.copyOfRange(12, 16),
            dstIp = buffer.copyOfRange(16, 20),
            srcPort = srcPort,
            dstPort = dstPort,
            payloadOffset = payloadOffset,
            payloadLength = payloadLength,
            totalLength = totalLength,
            identification = readU16(buffer, 4),
            dscp = buffer[1].toInt() and 0xFF,
        )
    }

    /**
     * Dựng gói trả lời: đảo chiều nguồn/đích, gắn payload, tính lại checksum.
     *
     * Ghi thẳng vào `out` và trả về tổng độ dài — tránh cấp phát mảng mới ở đường nóng
     * (hàm này được gọi cho mỗi truy vấn DNS).
     */
    fun buildResponse(
        original: View,
        payload: ByteArray,
        payloadLength: Int,
        out: ByteArray,
    ): Int {
        val ipHeaderLength = IPV4_MIN_HEADER
        val udpLength = UDP_HEADER_SIZE + payloadLength
        val totalLength = ipHeaderLength + udpLength
        require(out.size >= totalLength) { "buffer quá nhỏ: cần $totalLength, có ${out.size}" }

        // ---------------- IPv4 header ----------------
        out[0] = 0x45 // version 4, IHL 5 (không có option)
        out[1] = original.dscp.toByte()
        writeU16(out, 2, totalLength)
        writeU16(out, 4, original.identification)
        writeU16(out, 6, 0x4000) // Don't Fragment
        out[8] = 64 // TTL
        out[9] = PROTOCOL_UDP.toByte()
        writeU16(out, 10, 0) // checksum để trống, tính sau
        // Đảo chiều: nguồn mới = đích cũ, đích mới = nguồn cũ.
        System.arraycopy(original.dstIp, 0, out, 12, 4)
        System.arraycopy(original.srcIp, 0, out, 16, 4)

        val ipChecksum = checksum(out, 0, ipHeaderLength)
        writeU16(out, 10, ipChecksum)

        // ---------------- UDP header ----------------
        val udpOffset = ipHeaderLength
        writeU16(out, udpOffset, original.dstPort)
        writeU16(out, udpOffset + 2, original.srcPort)
        writeU16(out, udpOffset + 4, udpLength)
        writeU16(out, udpOffset + 6, 0) // checksum để trống, tính sau
        System.arraycopy(payload, 0, out, udpOffset + UDP_HEADER_SIZE, payloadLength)

        val udpChecksum = udpChecksum(out, udpOffset, udpLength)
        writeU16(out, udpOffset + 6, udpChecksum)

        return totalLength
    }

    /**
     * Checksum Internet chuẩn (RFC 1071): tổng bù một của các word 16 bit.
     *
     * Lưu ý `sum` phải là Long: cộng dồn nhiều word 16 bit có thể tràn Int.
     */
    fun checksum(data: ByteArray, offset: Int, length: Int): Int {
        var sum = 0L
        var i = offset
        val end = offset + length

        while (i + 1 < end) {
            sum += (((data[i].toInt() and 0xFF) shl 8) or (data[i + 1].toInt() and 0xFF)).toLong()
            i += 2
        }
        // Byte lẻ cuối cùng được đệm 0 ở bên phải.
        if (i < end) sum += ((data[i].toInt() and 0xFF) shl 8).toLong()

        // Gấp các bit tràn về 16 bit thấp.
        while ((sum shr 16) != 0L) {
            sum = (sum and 0xFFFF) + (sum shr 16)
        }
        return (sum.inv() and 0xFFFF).toInt()
    }

    /**
     * Checksum UDP có tính pseudo-header (RFC 768).
     * Pseudo-header gồm: IP nguồn, IP đích, 0x00, protocol, độ dài UDP.
     */
    private fun udpChecksum(packet: ByteArray, udpOffset: Int, udpLength: Int): Int {
        var sum = 0L

        // Pseudo-header: 4 byte IP nguồn + 4 byte IP đích (đã ở vị trí 12..19).
        var i = 12
        while (i < 20) {
            sum += (((packet[i].toInt() and 0xFF) shl 8) or (packet[i + 1].toInt() and 0xFF)).toLong()
            i += 2
        }
        sum += PROTOCOL_UDP.toLong()
        sum += udpLength.toLong()

        // UDP header + payload. Trường checksum lúc này đang là 0 nên không cần trừ.
        var j = udpOffset
        val end = udpOffset + udpLength
        while (j + 1 < end) {
            sum += (((packet[j].toInt() and 0xFF) shl 8) or (packet[j + 1].toInt() and 0xFF)).toLong()
            j += 2
        }
        if (j < end) sum += ((packet[j].toInt() and 0xFF) shl 8).toLong()

        while ((sum shr 16) != 0L) {
            sum = (sum and 0xFFFF) + (sum shr 16)
        }

        val result = (sum.inv() and 0xFFFF).toInt()
        // Với UDP, checksum bằng 0 có nghĩa là "không tính checksum".
        // Nếu phép tính ra đúng 0, phải gửi 0xFFFF để phân biệt với "bỏ qua".
        return if (result == 0) 0xFFFF else result
    }

    private fun readU16(buffer: ByteArray, offset: Int): Int =
        ((buffer[offset].toInt() and 0xFF) shl 8) or (buffer[offset + 1].toInt() and 0xFF)

    private fun writeU16(buffer: ByteArray, offset: Int, value: Int) {
        buffer[offset] = ((value ushr 8) and 0xFF).toByte()
        buffer[offset + 1] = (value and 0xFF).toByte()
    }
}
