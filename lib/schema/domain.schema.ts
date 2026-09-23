import { z } from 'zod';

import { MAX_DOMAINS } from '@/lib/config';
import { NORMALIZE_MESSAGES, normalizeDomain, type NormalizeErrorCode } from '@/lib/domain/normalize';

/**
 * lib/schema/domain.schema.ts — validate form "thêm domain".
 *
 * Nguyên tắc: schema KHÔNG tự viết lại luật validate. Nó gọi `normalizeDomain`
 * (nguồn sự thật duy nhất) rồi dịch mã lỗi sang thông điệp cho người dùng.
 * Nếu tự viết lại regex ở đây, sớm muộn UI và native sẽ lệch nhau.
 */

/** Zod schema cho một domain đơn lẻ, kèm bước transform sang dạng đã chuẩn hoá. */
export const domainRuleSchema = z
  .string({ error: 'Chưa nhập domain.' })
  .transform((value, ctx) => {
    const result = normalizeDomain(value);
    if (!result.ok) {
      ctx.addIssue({
        code: 'custom',
        message: NORMALIZE_MESSAGES[result.reason],
      });
      // Trả về nguyên giá trị gốc để zod giữ được kiểu string.
      return z.NEVER;
    }
    return result.domain;
  });

export type DomainRule = z.infer<typeof domainRuleSchema>;

/**
 * Schema đầy đủ cho form. Là factory vì cần biết danh sách hiện có để phát hiện trùng.
 *
 * Kiểm tra ba thứ, theo thứ tự:
 *   1. Domain có chuẩn hoá được không (uỷ thác `normalizeDomain` — nguồn sự thật).
 *   2. Có bị trùng với danh sách hiện có không.
 *   3. Danh sách đã đạt trần chưa.
 *
 * Trần được kiểm tra ở CẢ form lẫn store. Ở form để người dùng biết NGAY khi gõ,
 * ở store vì store là API công khai (import file, deep link, khôi phục sao lưu).
 * Chỉ kiểm ở một nơi là đủ về mặt logic, nhưng thông báo sớm ở form là khác biệt
 * giữa "gõ xong mới biết không thêm được" và "biết trước khi gõ".
 */
export function createAddDomainSchema(existingDomains: readonly string[]) {
  const existing = new Set(existingDomains.map((d) => d.toLowerCase()));
  const atCapacity = existingDomains.length >= MAX_DOMAINS;

  return z.object({
    input: z
      .string()
      .min(1, 'Chưa nhập domain.')
      .superRefine((value, ctx) => {
        if (atCapacity) {
          ctx.addIssue({
            code: 'custom',
            message: `Danh sách đã đạt giới hạn ${MAX_DOMAINS} domain. Xoá bớt trước khi thêm.`,
          });
          return;
        }

        const result = normalizeDomain(value);
        if (!result.ok) {
          ctx.addIssue({ code: 'custom', message: NORMALIZE_MESSAGES[result.reason] });
          return;
        }
        if (existing.has(result.domain)) {
          ctx.addIssue({ code: 'custom', message: `"${result.domain}" đã có trong danh sách.` });
        }
      }),
  });
}

export type AddDomainFormValues = z.infer<ReturnType<typeof createAddDomainSchema>>;

/** Thông điệp lỗi thân thiện, tra theo mã lỗi chuẩn hoá. */
export function messageForNormalizeError(code: NormalizeErrorCode): string {
  return NORMALIZE_MESSAGES[code];
}
