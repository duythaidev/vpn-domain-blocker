#!/usr/bin/env bash
#
# run.sh — compile và chạy ParityHarness bằng kotlinc + java.
#
# ══════════════════════════════════════════════════════════════════════════════
# VÌ SAO CẦN SCRIPT NÀY
# ══════════════════════════════════════════════════════════════════════════════
# Bốn file Kotlin thuần (DomainNormalizer, DomainMatcher, DnsMessage, IpUdpPacket)
# là bản mirror của code TypeScript. Chúng KHÔNG phụ thuộc Android, nên có thể
# compile và chạy trên JVM thường. Script này biến việc đó thành một lệnh duy nhất
# để có thể chạy sau mỗi lần sửa logic — không cần Android SDK, không cần thiết bị.
#
# YÊU CẦU:
#   - JDK 17+ (biến JAVA_HOME hoặc `java` trên PATH)
#   - Kotlin compiler (biến KOTLINC, hoặc kotlinc trên PATH, hoặc ../.tools/kotlinc)
#
# CÁCH DÙNG:
#   bash tools/kotlin-parity/run.sh
#   KOTLINC=/duong/dan/kotlinc bash tools/kotlin-parity/run.sh
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
KOTLIN_SRC="$PROJECT_ROOT/modules/domain-blocker/android/src/main/java/expo/modules/domainblocker"

# ───────────────────────────────────────────────────── tìm kotlinc
#
# ⚠️ VÌ SAO GỌI THẲNG `java` THAY VÌ DÙNG `kotlinc.bat`
# ──────────────────────────────────────────────────────────────────────────────
# `kotlinc.bat` tự dò thư mục cài đặt bằng đoạn:
#     for %%i in (%~sf0) do set _BIN_DIR=%_BIN_DIR%%%~dpsi
# tức là dựa vào TÊN FILE 8.3 (short name) của chính nó. Trên ổ đĩa có 8.3 bị tắt
# (thường gặp với ổ dữ liệu/phân vùng lớn), `%~sf0` trả về chuỗi rỗng hoặc không
# đúng, `_KOTLIN_HOME` biến thành `..`, classpath rỗng, và lỗi nhận được là:
#     Could not find or load main class org.jetbrains.kotlin.preloading.Preloader
# Lỗi này KHÔNG nói gì về nguyên nhân thật, và nó phụ thuộc vào ổ đĩa đang chứa
# kotlinc — nên cùng một script có thể chạy được trên máy này và hỏng trên máy khác.
#
# Gọi thẳng `java -cp "<kotlin>/lib/*" K2JVMCompiler` bỏ qua hoàn toàn lớp batch đó:
#   - không phụ thuộc tên file 8.3
#   - không qua Preloader (khởi động nhanh hơn đáng kể)
#   - thông báo lỗi rõ ràng khi thiếu jar
#
# `KOTLINC` (biến môi trường) vẫn được ưu tiên nếu người dùng muốn dùng bản khác.
if [[ -n "${KOTLINC:-}" ]]; then
  KOTLINC_HOME="$(cd "$(dirname "$KOTLINC")/.." && pwd)"
elif [[ -f "$PROJECT_ROOT/../.tools/kotlinc/lib/kotlin-compiler.jar" ]]; then
  KOTLINC_HOME="$PROJECT_ROOT/../.tools/kotlinc"
elif command -v kotlinc >/dev/null 2>&1; then
  KOTLINC_HOME="$(cd "$(dirname "$(command -v kotlinc)")/.." && pwd)"
else
  echo "✗ Không tìm thấy Kotlin compiler." >&2
  echo "  Cài Kotlin compiler rồi đặt biến KOTLINC, ví dụ:" >&2
  echo "    KOTLINC=/duong/dan/kotlinc/bin/kotlinc bash tools/kotlin-parity/run.sh" >&2
  echo "  Tải tại: https://github.com/JetBrains/kotlin/releases (kotlin-compiler-*.zip)" >&2
  exit 1
fi

if [[ ! -f "$KOTLINC_HOME/lib/kotlin-compiler.jar" ]]; then
  echo "✗ Không thấy $KOTLINC_HOME/lib/kotlin-compiler.jar" >&2
  echo "  KOTLINC_HOME đang trỏ tới: $KOTLINC_HOME" >&2
  exit 1
fi

# ───────────────────────────────────────────────────── tìm java
if [[ -n "${JAVA_HOME:-}" && -x "$JAVA_HOME/bin/java.exe" ]]; then
  JAVA_BIN="$JAVA_HOME/bin/java.exe"
elif [[ -n "${JAVA_HOME:-}" && -x "$JAVA_HOME/bin/java" ]]; then
  JAVA_BIN="$JAVA_HOME/bin/java"
elif command -v java >/dev/null 2>&1; then
  JAVA_BIN="java"
else
  echo "✗ Không tìm thấy java. Cần JDK 17+." >&2
  exit 1
fi

echo "kotlin  : $KOTLINC_HOME"
echo "java    : $JAVA_BIN"
echo

# Git Bash trên Windows tạo đường dẫn kiểu POSIX (/e/Web/...) mà các công cụ Windows
# không hiểu. Phải chuyển sang dạng C:\... bằng cygpath.
# Trên Linux/macOS, cygpath không tồn tại nên hàm dưới đây trả về nguyên giá trị.
to_native_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s' "$1"
  fi
}

# ───────────────────────────────────────────────── thư mục build tạm
#
# ⚠️ VÌ SAO DÙNG THƯ MỤC TẠM MỚI MỖI LẦN CHẠY, KHÔNG DÙNG `.build` CỐ ĐỊNH
# ──────────────────────────────────────────────────────────────────────────────
# Cách cũ là `rm -rf tools/kotlin-parity/.build` rồi tạo lại. Cách đó hỏng vì hai lý do:
#
#   1. Một số môi trường chặn `rm -rf` trên thư mục trong repo (hook "safe-delete"
#      chuyển thao tác xoá sang thùng rác, và thao tác đó có thể thất bại). Khi ấy
#      script thoát với exit 1 NGAY TRƯỚC khi compile — và vì `npm run verify`
#      nối bằng `&&`, toàn bộ cổng kiểm tra của dự án đổ theo.
#
#   2. Kể cả khi xoá được, việc dùng một thư mục cố định vẫn có rủi ro: nếu một file
#      nguồn bị đổi tên hoặc xoá, file `.class` cũ còn sót lại sẽ được nạp cùng và
#      gây ra kết quả sai rất khó truy (stale class).
#
# `mktemp -d` giải quyết cả hai: mỗi lần chạy có một thư mục HOÀN TOÀN MỚI, nên không
# bao giờ có class cũ, và không cần `rm -rf` trước khi build.
#
# Dọn dẹp là best-effort (`|| true`): nếu môi trường chặn xoá, ta bỏ qua và để hệ
# điều hành dọn thư mục tạm. Dọn dẹp KHÔNG được phép làm hỏng kết quả kiểm tra.
OUT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/kotlin-parity.XXXXXX")"
cleanup() {
  rm -rf "$OUT_DIR" 2>/dev/null || true
}
trap cleanup EXIT

NATIVE_KOTLIN_SRC="$(to_native_path "$KOTLIN_SRC")"
NATIVE_HARNESS="$(to_native_path "$SCRIPT_DIR/ParityHarness.kt")"
NATIVE_OUT="$(to_native_path "$OUT_DIR")"

# ───────────────────────────────────────────────────── compile
# Chỉ compile 5 file logic thuần + harness. Các file còn lại (VpnService, Module...)
# phụ thuộc Android SDK nên phải để Gradle build.
#
# `lib/*` là wildcard classpath của JVM: nạp mọi jar trong thư mục lib của kotlinc.
# Cách này không cần liệt kê từng jar (kotlin-compiler, kotlin-stdlib, kotlin-reflect,
# annotations...) nên không hỏng khi bản Kotlin mới thêm/bớt jar.
echo "▶ Đang compile..."
"$JAVA_BIN" -cp "$(to_native_path "$KOTLINC_HOME")/lib/*" \
  org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
  -nowarn -d "$NATIVE_OUT" \
  "$NATIVE_KOTLIN_SRC\\Types.kt" \
  "$NATIVE_KOTLIN_SRC\\DomainNormalizer.kt" \
  "$NATIVE_KOTLIN_SRC\\DomainMatcher.kt" \
  "$NATIVE_KOTLIN_SRC\\IpUdpPacket.kt" \
  "$NATIVE_KOTLIN_SRC\\DnsMessage.kt" \
  "$NATIVE_HARNESS"

# kotlin-stdlib phải có trên classpath khi chạy. Tìm trong thư mục lib của kotlinc.
STDLIB=""
for candidate in "$KOTLINC_HOME"/lib/kotlin-stdlib.jar "$KOTLINC_HOME"/lib/kotlin-stdlib-*.jar; do
  if [[ -f "$candidate" ]]; then STDLIB="$candidate"; break; fi
done

echo "▶ Đang chạy harness..."
echo
# Console Windows mặc định không dùng UTF-8, nên tiếng Việt bị vỡ thành "K?t qu?".
# Ép JVM xuất UTF-8 ở cả ba luồng để output đọc được trên mọi máy.
JVM_ENCODING_FLAGS=(
  "-Dfile.encoding=UTF-8"
  "-Dstdout.encoding=UTF-8"
  "-Dstderr.encoding=UTF-8"
)

if [[ -n "$STDLIB" ]]; then
  "$JAVA_BIN" "${JVM_ENCODING_FLAGS[@]}" \
    -cp "$(to_native_path "$OUT_DIR");$(to_native_path "$STDLIB")" \
    expo.modules.domainblocker.parity.ParityHarness
else
  echo "⚠ Không tìm thấy kotlin-stdlib.jar, thử chạy không có classpath phụ." >&2
  "$JAVA_BIN" "${JVM_ENCODING_FLAGS[@]}" \
    -cp "$(to_native_path "$OUT_DIR")" expo.modules.domainblocker.parity.ParityHarness
fi
