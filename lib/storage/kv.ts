/**
 * lib/storage/kv.ts — lớp trừu tượng lưu trữ khoá/giá trị.
 *
 * Tại sao cần lớp này thay vì gọi MMKV trực tiếp:
 *  1. MMKV là native module (Nitro). Trong Expo Go / môi trường test / web nó không tồn tại
 *     -> `require` sẽ throw và làm chết app ngay khi import. Ở đây ta bắt lỗi và hạ cấp.
 *  2. Zustand `persist` chỉ cần một object có getItem/setItem/removeItem. Không cần
 *     biết bên dưới là MMKV hay cái gì khác.
 *  3. Khi test, ta bơm vào một store in-memory để test thuần logic, không cần native.
 *
 * MMKV nhanh hơn AsyncStorage rất nhiều (đọc/ghi đồng bộ, memory-mapped) nên vẫn là
 * lựa chọn chính khi chạy trên máy thật.
 */

export interface KVStore {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  delete(key: string): void;
  clearAll(): void;
  /** Cho biết đang chạy trên backend nào — hiển thị ở màn Diagnostics. */
  readonly backend: 'mmkv' | 'memory';
}

/** Bản dự phòng thuần JS: chỉ sống trong RAM, mất khi app tắt. */
export class MemoryKVStore implements KVStore {
  private readonly map = new Map<string, string>();
  readonly backend = 'memory' as const;

  getString(key: string): string | undefined {
    return this.map.get(key);
  }
  set(key: string, value: string): void {
    this.map.set(key, value);
  }
  delete(key: string): void {
    this.map.delete(key);
  }
  clearAll(): void {
    this.map.clear();
  }
}

/** Hình dạng tối thiểu của MMKV mà ta cần — tránh import type từ package native. */
interface MMKVLike {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  delete(key: string): void;
  clearAll(): void;
}

class MMKVAdapter implements KVStore {
  readonly backend = 'mmkv' as const;
  constructor(private readonly mmkv: MMKVLike) {}

  getString(key: string): string | undefined {
    try {
      return this.mmkv.getString(key);
    } catch {
      return undefined;
    }
  }
  set(key: string, value: string): void {
    try {
      this.mmkv.set(key, value);
    } catch {
      // Ghi lỗi ở đây không nên làm sập app: dữ liệu chỉ là danh sách chặn.
    }
  }
  delete(key: string): void {
    try {
      this.mmkv.delete(key);
    } catch {
      /* noop */
    }
  }
  clearAll(): void {
    try {
      this.mmkv.clearAll();
    } catch {
      /* noop */
    }
  }
}

let cached: KVStore | null = null;

/**
 * Trả về store đang dùng, khởi tạo lười ở lần gọi đầu.
 * `createMMKV` là API của react-native-mmkv v3/v4.
 */
export function getKV(): KVStore {
  if (cached) return cached;
  cached = createStore();
  return cached;
}

function createStore(): KVStore {
  try {
    // require động: nếu package chưa được build vào binary, dòng này ném lỗi
    // và ta rơi xuống MemoryKVStore thay vì crash.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mmkvModule = require('react-native-mmkv') as {
      createMMKV?: (config?: { id?: string }) => MMKVLike;
      MMKV?: new (config?: { id?: string }) => MMKVLike;
    };

    const instance =
      typeof mmkvModule.createMMKV === 'function'
        ? mmkvModule.createMMKV({ id: 'domain-blocker' })
        : mmkvModule.MMKV
          ? new mmkvModule.MMKV({ id: 'domain-blocker' })
          : null;

    if (instance) return new MMKVAdapter(instance);
  } catch {
    // Native module không có sẵn (Expo Go, jest, web) -> dùng RAM.
  }
  return new MemoryKVStore();
}

/** Cho phép test bơm store giả. */
export function __setKVForTesting(store: KVStore | null): void {
  cached = store;
}

/**
 * Adapter cho Zustand `persist` (stateStorage).
 * `persist` gọi getItem/setItem/removeItem với giá trị string.
 */
export const zustandStorage = {
  getItem: (name: string): string | null => getKV().getString(name) ?? null,
  setItem: (name: string, value: string): void => getKV().set(name, value),
  removeItem: (name: string): void => getKV().delete(name),
};
