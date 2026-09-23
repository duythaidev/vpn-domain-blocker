/**
 * lib/storage/mmkv.ts — điểm vào duy nhất cho lưu trữ cục bộ của app.
 *
 * Tách khỏi `kv.ts` để code ứng dụng chỉ cần import từ đây; nếu sau này đổi backend
 * (MMKV -> SQLite -> op-sqlite) thì chỉ sửa 1 file.
 */

import { STORAGE_KEYS } from '@/lib/config';
import { getKV, MemoryKVStore, type KVStore } from './kv';

export { getKV, MemoryKVStore, zustandStorage } from './kv';
export type { KVStore } from './kv';

/** Đọc/ghi nhanh danh sách domain mà không cần đi qua store Zustand. */
export const domainCache = {
  read(): string[] {
    const raw = getKV().getString(STORAGE_KEYS.domainStore);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
      return [];
    } catch {
      return [];
    }
  },
  write(domains: string[]): void {
    getKV().set(STORAGE_KEYS.domainStore, JSON.stringify(domains));
  },
};

/** Xoá sạch dữ liệu cục bộ — dùng cho nút "Xoá toàn bộ dữ liệu" ở Settings. */
export function wipeLocalData(): void {
  const kv: KVStore = getKV();
  kv.delete(STORAGE_KEYS.domainStore);
  kv.delete(STORAGE_KEYS.settingsStore);
}
