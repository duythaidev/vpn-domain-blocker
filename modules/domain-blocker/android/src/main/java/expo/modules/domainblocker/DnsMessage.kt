package expo.modules.domainblocker

/**
 * DnsMessage — đọc truy vấn DNS và dựng câu trả lời.
 *
 * ⚠️ LOGIC THUẦN: không phụ thuộc Android -> compile + test được trên JVM.
 *
 * CẤU TRÚC MỘT GÓI DNS (RFC 1035):
 *   ┌─────────────────────────────────────────────┐
 *   │ Header (12 byte)                            │
 *   │   ID(2) FLAGS(2) QDCOUNT(2) ANCOUNT(2)      │
 *   │   NSCOUNT(2) ARCOUNT(2)                     │
 *   ├─────────────────────────────────────────────┤
 *   │ Question: QNAME (chuỗi label) QTYPE(2) QCLASS(2) │
 *   ├─────────────────────────────────────────────┤
 *   │ Answer / Authority / Additional (tùy)       │
 *   └─────────────────────────────────────────────┘
 *
 * QNAME được mã hoá dạng: [độ dài 1 byte][label] ... [0x00]
 *   "www.facebook.com" -> 03 'w' 'w' 'w' 08 'f'... 03 'c' 'o' 'm' 00
 */
object DnsMessage {

    const val HEADER_SIZE = 12

    const val TYPE_A = 1
    const val TYPE_AAAA = 28
    const val CLASS_IN = 1

    const val RCODE_NOERROR = 0
    const val RCODE_NXDOMAIN = 3

    /** Bit cờ trong trường FLAGS (byte 2-3 của header). */
    private const val FLAG_QR = 0x8000
    private const val FLAG_OPCODE_MASK = 0x7800
    private const val FLAG_RD = 0x0100
    private const val FLAG_RA = 0x0080

    /** Giới hạn số lần nhảy con trỏ nén — chống vòng lặp vô hạn từ gói độc hại. */
    private const val MAX_POINTER_JUMPS = 16

    class Query(
        val id: Int,
        val flags: Int,
        /** Tên miền ở dạng chuỗi, đã bỏ dấu chấm cuối. Rỗng nếu không đọc được. */
        val questionName: String,
        val questionType: Int,
        val questionClass: Int,
        /** Offset NGAY SAU phần question — nơi bắt đầu answer. */
        val questionEndOffset: Int,
    )

    /**
     * Đọc truy vấn DNS. Trả về null nếu gói không hợp lệ.
     * Chỉ xử lý truy vấn có đúng 1 question — đây là trường hợp của mọi resolver thực tế.
     */
    fun parseQuery(payload: ByteArray, length: Int): Query? {
        if (length < HEADER_SIZE) return null

        val qdCount = readU16(payload, 4)
        if (qdCount != 1) return null

        // QR = 0 nghĩa là truy vấn. Nếu QR = 1 thì đây là response -> bỏ qua.
        val flags = readU16(payload, 2)
        if ((flags and FLAG_QR) != 0) return null

        val nameResult = readName(payload, length, HEADER_SIZE) ?: return null
        val (name, afterName) = nameResult

        if (afterName + 4 > length) return null
        val qType = readU16(payload, afterName)
        val qClass = readU16(payload, afterName + 2)

        return Query(
            id = readU16(payload, 0),
            flags = flags,
            questionName = name,
            questionType = qType,
            questionClass = qClass,
            questionEndOffset = afterName + 4,
        )
    }

    /**
     * Dựng câu trả lời cho một truy vấn bị chặn.
     *
     * SINKHOLE: trả NOERROR kèm 1 answer trỏ về địa chỉ rỗng.
     *   - A    -> 0.0.0.0
     *   - AAAA -> ::
     *   - loại khác (HTTPS, CNAME, MX...) -> NOERROR không answer, để trình duyệt
     *     tự hỏi tiếp A/AAAA rồi bị chặn ở đó.
     *   Trả 0.0.0.0 làm trình duyệt thất bại NGAY (kết nối tới 0.0.0.0 bị từ chối),
     *   nhanh hơn nhiều so với để nó chờ timeout.
     *
     * NXDOMAIN: RCODE=3, không answer.
     *
     * Trả về null nếu không dựng được (gói hỏng) — khi đó caller nên bỏ qua.
     */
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
        writeU16(out, 4, 1) // QDCOUNT
        writeU16(out, 6, if (answer != null) 1 else 0) // ANCOUNT
        writeU16(out, 8, 0) // NSCOUNT
        writeU16(out, 10, 0) // ARCOUNT

        // ---- Question: sao chép nguyên văn (đã đúng định dạng).
        System.arraycopy(query, HEADER_SIZE, out, HEADER_SIZE, questionLength)

        // ---- Answer.
        if (answer != null) {
            System.arraycopy(answer, 0, out, HEADER_SIZE + questionLength, answerLength)
        }

        return out
    }

    /**
     * Dựng bản ghi answer cho chế độ sinkhole.
     * Trả về null nếu loại truy vấn không nên trả answer (để NOERROR rỗng).
     */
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
        writeU32(answer, 6, 60L) // TTL 60s — đủ ngắn để rule mới có hiệu lực nhanh
        writeU16(answer, 10, rdLength)
        // RDATA đã là 0 sẵn (0.0.0.0 hoặc ::) nhờ ByteArray khởi tạo bằng 0.
        return answer
    }

    /**
     * Đọc một tên miền dạng label, có hỗ trợ con trỏ nén.
     * Trả về (tên, offset ngay sau tên) hoặc null nếu gói hỏng.
     */
    private fun readName(payload: ByteArray, length: Int, startOffset: Int): Pair<String, Int>? {
        val builder = StringBuilder()
        var offset = startOffset
        var afterName = -1
        var jumps = 0

        while (true) {
            if (offset >= length) return null

            val labelLength = payload[offset].toInt() and 0xFF

            // 0x00 = kết thúc tên.
            if (labelLength == 0) {
                offset += 1
                break
            }

            // 0b11xxxxxx = con trỏ nén (14 bit offset).
            if ((labelLength and 0xC0) == 0xC0) {
                if (offset + 1 >= length) return null
                val pointer = ((labelLength and 0x3F) shl 8) or (payload[offset + 1].toInt() and 0xFF)
                // Ghi nhớ vị trí quay lại chỉ ở lần nhảy ĐẦU TIÊN.
                if (afterName == -1) afterName = offset + 2
                // Con trỏ phải trỏ về phía trước gói, nếu không là gói độc hại.
                if (pointer >= offset) return null
                offset = pointer
                jumps += 1
                if (jumps > MAX_POINTER_JUMPS) return null
                continue
            }

            // 0b01xxxxxx và 0b10xxxxxx không được định nghĩa -> gói hỏng.
            if ((labelLength and 0xC0) != 0) return null

            if (offset + 1 + labelLength > length) return null

            if (builder.isNotEmpty()) builder.append('.')
            for (i in 0 until labelLength) {
                val ch = payload[offset + 1 + i].toInt() and 0xFF
                // Ký tự ngoài ASCII in được -> tên không hợp lệ với DNS thông thường.
                if (ch < 0x21 || ch > 0x7E) return null
                builder.append(ch.toChar())
            }
            offset += 1 + labelLength
        }

        val end = if (afterName != -1) afterName else offset
        return builder.toString() to end
    }

    private fun readU16(buffer: ByteArray, offset: Int): Int =
        ((buffer[offset].toInt() and 0xFF) shl 8) or (buffer[offset + 1].toInt() and 0xFF)

    private fun writeU16(buffer: ByteArray, offset: Int, value: Int) {
        buffer[offset] = ((value ushr 8) and 0xFF).toByte()
        buffer[offset + 1] = (value and 0xFF).toByte()
    }

    private fun writeU32(buffer: ByteArray, offset: Int, value: Long) {
        buffer[offset] = ((value ushr 24) and 0xFF).toByte()
        buffer[offset + 1] = ((value ushr 16) and 0xFF).toByte()
        buffer[offset + 2] = ((value ushr 8) and 0xFF).toByte()
        buffer[offset + 3] = (value and 0xFF).toByte()
    }

    // ---------------------------------------------------------------- tiện ích test

    /**
     * Mã hoá một tên miền thành định dạng label của DNS.
     * Dùng trong test để dựng truy vấn giả mà không cần mạng.
     */
    fun encodeName(name: String): ByteArray {
        val parts = name.trimEnd('.').split('.').filter { it.isNotEmpty() }
        val size = parts.sumOf { 1 + it.length } + 1
        val out = ByteArray(size)
        var offset = 0
        for (part in parts) {
            out[offset] = part.length.toByte()
            offset += 1
            for (ch in part) {
                out[offset] = ch.code.toByte()
                offset += 1
            }
        }
        out[offset] = 0
        return out
    }

    /**
     * Dựng một truy vấn DNS hoàn chỉnh (chỉ phần payload, chưa có IP/UDP header).
     * Dùng trong test.
     */
    fun buildQuery(id: Int, name: String, type: Int = TYPE_A): ByteArray {
        val encoded = encodeName(name)
        val out = ByteArray(HEADER_SIZE + encoded.size + 4)
        writeU16(out, 0, id)
        writeU16(out, 2, FLAG_RD) // truy vấn đệ quy, RD=1
        writeU16(out, 4, 1) // QDCOUNT
        System.arraycopy(encoded, 0, out, HEADER_SIZE, encoded.size)
        writeU16(out, HEADER_SIZE + encoded.size, type)
        writeU16(out, HEADER_SIZE + encoded.size + 2, CLASS_IN)
        return out
    }
}
