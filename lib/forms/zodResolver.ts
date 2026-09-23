import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form';
import type { ZodType } from 'zod';

/**
 * lib/forms/zodResolver.ts — cầu nối Zod -> React Hook Form.
 *
 * VÌ SAO KHÔNG DÙNG `@hookform/resolvers`:
 *   1. Thêm một dependency chỉ để làm việc đã có trong 30 dòng.
 *   2. Điểm quan trọng hơn: `zodResolver(schema)` NHẬN SCHEMA CỐ ĐỊNH. Nhưng form
 *      thêm domain cần schema biết danh sách hiện có để phát hiện trùng. Nếu truyền
 *      schema trực tiếp, mỗi lần danh sách đổi ta phải tạo schema mới và hy vọng
 *      RHF kịp cập nhật — dễ sinh bug "thêm trùng vẫn lọt".
 *   3. Ở đây ta truyền một HÀM `getSchema()`. Hàm này được gọi lại ở MỖI lần validate,
 *      nên dữ liệu luôn tươi. Không còn phụ thuộc thứ tự render.
 */

/** Chuyển danh sách issue của Zod thành cấu trúc FieldErrors mà RHF hiểu. */
function zodIssuesToFieldErrors<TValues extends FieldValues>(
  issues: readonly { path: readonly PropertyKey[]; message: string; code?: string }[],
): FieldErrors<TValues> {
  const errors: Record<string, { type: string; message: string }> = {};

  for (const issue of issues) {
    const first = issue.path[0];
    const key = first === undefined ? 'root' : String(first);
    // Chỉ giữ lỗi ĐẦU TIÊN cho mỗi field — UI chỉ hiển thị 1 dòng lỗi.
    if (errors[key]) continue;
    errors[key] = { type: issue.code ?? 'validation', message: issue.message };
  }

  return errors as FieldErrors<TValues>;
}

/**
 * Resolver nhận một hàm sinh schema, gọi lại ở mỗi lần validate.
 * `TValues` là kiểu OUTPUT của schema (tức sau transform).
 *
 * Lưu ý về kiểu trả về: gán vào biến có kiểu `Resolver<TValues, TValues>` (thay vì
 * để TypeScript tự suy luận) là CÓ CHỦ Ý — nhờ vậy object literal ở nhánh lỗi được
 * kiểm tra theo ngữ cảnh và khớp đúng `ResolverError` (`values: {}`).
 */
export function lazyZodResolver<TValues extends FieldValues>(
  getSchema: () => ZodType<TValues, unknown>,
): Resolver<TValues, TValues> {
  const resolver: Resolver<TValues, TValues> = async (values) => {
    const parsed = await getSchema().safeParseAsync(values);

    if (parsed.success) {
      return { values: parsed.data, errors: {} };
    }

    return {
      values: {},
      errors: zodIssuesToFieldErrors<TValues>(parsed.error.issues),
    };
  };

  return resolver;
}
