import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { MAX_DOMAINS, STORAGE_KEYS } from '@/lib/config';
import {
  NORMALIZE_MESSAGES,
  findShadowingRule,
  normalizeDomain,
  type NormalizeErrorCode,
} from '@/lib/domain';
import { zustandStorage } from '@/lib/storage/kv';

/**
 * stores/useDomainStore.ts — danh sách domain cần chặn.
 *
 * QUYẾT ĐỊNH:
 *  - State chỉ giữ `string[]` (đúng như thiết kế v1). Thứ tự = thứ tự thêm vào;
 *    việc sắp xếp để cho UI quyết định (useMemo), nhờ vậy đổi cách hiển thị
 *    không cần migrate dữ liệu đã lưu.
 *  - Mọi thao tác ghi đều đi qua `normalizeDomain`. Store là chốt chặn cuối:
 *    kể cả khi UI quên validate, store vẫn không cho dữ liệu bẩn vào.
 *  - Store KHÔNG tự gọi native. Việc đồng bộ do `lib/sync` lo, tách biệt hoàn toàn
 *    => test store không cần native, và không có vòng lặp phụ thuộc.
 */

/** Lý do `addDomain` từ chối. `duplicate`/`tooMany` KHÔNG phải lỗi chuẩn hoá. */
export type AddDomainFailureReason = NormalizeErrorCode | 'duplicate' | 'tooMany';

/**
 * Dịch lý do từ chối sang câu tiếng Việt cho UI.
 *
 * ⚠️ CỐ Ý KHÔNG dùng `Record<AddDomainFailureReason, string>`: làm vậy buộc phải
 * CHÉP LẠI toàn bộ `NORMALIZE_MESSAGES` — hai bản sao của cùng một nội dung, và
 * bản ở đây sẽ âm thầm lạc hậu mỗi khi sửa thông điệp bên `normalize.ts`.
 * Hàm này chỉ bổ sung hai lý do thuộc về STORE rồi uỷ thác phần còn lại.
 *
 * `duplicate` và `tooMany` thuộc về store vì chúng không tồn tại ở tầng chuẩn hoá:
 * tầng đó chỉ biết một chuỗi đầu vào, không biết gì về danh sách hiện có.
 */
export function addDomainFailureMessage(reason: AddDomainFailureReason): string {
  if (reason === 'duplicate') return 'Domain này đã có trong danh sách.';
  if (reason === 'tooMany') {
    return `Danh sách đã đạt giới hạn ${MAX_DOMAINS} domain. Xoá bớt trước khi thêm.`;
  }
  return NORMALIZE_MESSAGES[reason];
}

export type AddDomainResult =
  | {
      ok: true;
      /** Domain sau chuẩn hoá, đã lưu vào state. */
      domain: string;
      /** true nếu input khác output — UI hiện "đã chuẩn hoá thành …". */
      normalized: boolean;
      /** Rule đã có sẵn khiến rule mới là dư thừa (ví dụ đã chặn `example.com`). */
      shadowedBy: string | null;
    }
  | { ok: false; reason: AddDomainFailureReason };

interface DomainStoreState {
  domains: string[];

  addDomain(input: string): AddDomainResult;
  removeDomain(domain: string): boolean;
  replaceAll(domains: string[]): { added: number; dropped: number };
  clearAll(): void;
}

export const useDomainStore = create<DomainStoreState>()(
  persist(
    (set, get) => ({
      domains: [],

      addDomain(input: string): AddDomainResult {
        const result = normalizeDomain(input);
        if (!result.ok) return { ok: false, reason: result.reason };

        const current = get().domains;
        const already = current.some((d) => d.toLowerCase() === result.domain);
        if (already) return { ok: false, reason: 'duplicate' };

        // ── Trần danh sách. Kiểm tra Ở ĐÂY (không chỉ ở form) vì store là API công
        //    khai: import file, deep link, khôi phục sao lưu đều đi qua đường này.
        //    Từ chối ồn ào, KHÔNG âm thầm bỏ qua — bỏ im lặng nghĩa là người dùng tin
        //    domain đã được chặn trong khi nó không có trong danh sách.
        if (current.length >= MAX_DOMAINS) {
          return { ok: false, reason: 'tooMany' };
        }

        // Cảnh báo dư thừa nhưng VẪN thêm: người dùng có thể cố ý (ví dụ muốn
        // giữ rule riêng để dễ tìm). Chỉ thông báo, không chặn.
        const shadowedBy = findShadowingRule(current, result.domain);

        set({ domains: [...current, result.domain] });

        return {
          ok: true,
          domain: result.domain,
          normalized: result.changed,
          shadowedBy,
        };
      },

      removeDomain(domain: string): boolean {
        const current = get().domains;
        const next = current.filter((d) => d.toLowerCase() !== domain.toLowerCase());
        if (next.length === current.length) return false;
        set({ domains: next });
        return true;
      },

      /**
       * Dùng khi import từ file / khôi phục sao lưu. Lọc sạch trước khi ghi.
       *
       * ⚠️ ĐÂY LÀ CHỖ DUY NHẤT ÂM THẦM CẮT BỚT, và là có chủ ý: hàm này nhận dữ liệu
       * từ BÊN NGOÀI (file người dùng chọn) nên không thể hỏi lại từng dòng. Cắt ở
       * trần an toàn để không làm hỏng native, nhưng trả về số lượng đã bỏ để UI nói
       * rõ với người dùng — im lặng hoàn toàn ở đây là điều không được phép.
       */
      replaceAll(domains: string[]): { added: number; dropped: number } {
        const seen = new Set<string>();
        const clean: string[] = [];
        let dropped = 0;

        for (const raw of domains) {
          const result = normalizeDomain(raw);
          if (!result.ok) {
            dropped += 1;
            continue;
          }
          if (seen.has(result.domain)) continue; // trùng trong chính file -> không tính là "bỏ"
          if (clean.length >= MAX_DOMAINS) {
            dropped += 1;
            continue;
          }
          seen.add(result.domain);
          clean.push(result.domain);
        }

        set({ domains: clean });
        return { added: clean.length, dropped };
      },

      clearAll(): void {
        set({ domains: [] });
      },
    }),
    {
      name: STORAGE_KEYS.domainStore,
      storage: createJSONStorage(() => zustandStorage),
      // Chỉ persist `domains`. Nếu persist cả hàm, dữ liệu lưu sẽ phình và
      // có thể hỏng khi đổi chữ ký hàm.
      partialize: (state) => ({ domains: state.domains }),
      version: 1,
    },
  ),
);

// ------------------------------------------------------------------ selectors

/** Danh sách đã sắp xếp A→Z để hiển thị. */
export function selectSortedDomains(state: DomainStoreState): string[] {
  return [...state.domains].sort((a, b) => a.localeCompare(b));
}

export function selectDomainCount(state: DomainStoreState): number {
  return state.domains.length;
}

export function selectWildcardCount(state: DomainStoreState): number {
  return state.domains.filter((d) => d.startsWith('*.')).length;
}
