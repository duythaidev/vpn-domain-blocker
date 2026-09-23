/**
 * lib/utils/emitter.ts — event emitter tối giản, đồng bộ, không phụ thuộc Node.
 *
 * Dùng cho lớp mock (khi native module chưa có) để UI vẫn nhận được cùng loại sự kiện
 * như khi chạy native. Nhờ vậy code UI không cần biết mình đang chạy trên mock hay thật.
 *
 * KIỂU DỮ LIỆU:
 *   `TEvents` là map từ TÊN sự kiện -> CHỮ KÝ HÀM listener, ví dụ:
 *     { onVpnStatusChanged: (p: VpnStatusPayload) => void }
 *   Cách này (thay vì map tên -> payload) cho phép `emit` kiểm tra đúng số và kiểu
 *   tham số tại thời điểm biên dịch.
 */

/**
 * Ràng buộc tối thiểu cho một map sự kiện.
 * `never[]` (thay vì `any[]`) vẫn chấp nhận mọi hàm listener nhờ quy tắc
 * contravariance của tham số, mà không cần tới `any`.
 */
export type EventMap = Record<string, (...args: never[]) => void>;

export class Emitter<TEvents extends EventMap> {
  /** Lưu listener dưới dạng hàm trần; kiểu cụ thể được khôi phục khi `emit`. */
  private readonly listeners = new Map<keyof TEvents, Set<(...args: never[]) => void>>();

  /** Đăng ký listener. Trả về hàm huỷ đăng ký. */
  on<K extends keyof TEvents>(event: K, listener: TEvents[K]): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return () => {
      this.listeners.get(event)?.delete(listener);
    };
  }

  off<K extends keyof TEvents>(event: K, listener: TEvents[K]): void {
    this.listeners.get(event)?.delete(listener);
  }

  emit<K extends keyof TEvents>(event: K, ...args: Parameters<TEvents[K]>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    // Sao chép ra mảng trước khi gọi: listener có thể tự huỷ đăng ký trong lúc chạy.
    for (const listener of Array.from(set)) {
      try {
        (listener as TEvents[K])(...args);
      } catch (error) {
        // Một listener lỗi không được làm chết những listener còn lại.
        console.warn(`[emitter] listener lỗi ở sự kiện "${String(event)}"`, error);
      }
    }
  }

  removeAll(): void {
    this.listeners.clear();
  }

  listenerCount(event: keyof TEvents): number {
    return this.listeners.get(event)?.size ?? 0;
  }
}
