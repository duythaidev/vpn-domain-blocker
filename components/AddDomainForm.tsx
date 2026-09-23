import { useCallback, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useForm } from 'react-hook-form';

import { Button } from '@/components/ui/Button';
import { FormInput } from '@/components/ui/FormInput';
import { lazyZodResolver } from '@/lib/forms/zodResolver';
import { createAddDomainSchema } from '@/lib/schema/domain.schema';
import { addDomainFailureMessage, useDomainStore } from '@/stores/useDomainStore';

/**
 * components/AddDomainForm.tsx — form thêm domain.
 *
 * LUỒNG VALIDATE (2 tầng, cố ý):
 *   Tầng 1 — Zod qua RHF: chặn trước khi submit, hiển thị lỗi ngay dưới ô nhập.
 *   Tầng 2 — `addDomain` của store: tự chuẩn hoá + kiểm tra trùng lần nữa.
 *   Hai tầng là có chủ ý: store là API công khai, có thể bị gọi từ nơi khác
 *   (import file, deep link, khôi phục sao lưu). Không được tin tầng trên.
 *
 * THÔNG TIN PHẢN HỒI:
 *   Sau khi thêm, ta báo 2 loại thông tin mà validate thường không cho biết:
 *     - "đã chuẩn hoá": người dùng gõ "https://FB.com/feed" -> lưu "fb.com"
 *     - "đã bị chặn bởi rule khác": rule mới dư thừa nhưng vẫn được thêm
 */

interface FormValues {
  input: string;
}

type Feedback =
  | { tone: 'ok' | 'warn'; message: string }
  | null;

export function AddDomainForm() {
  const addDomain = useDomainStore((s) => s.addDomain);
  const [feedback, setFeedback] = useState<Feedback>(null);

  // `getSchema` đọc danh sách hiện tại ở thời điểm validate -> không bao giờ lỗi thời.
  const resolver = useMemo(
    () => lazyZodResolver<FormValues>(() => createAddDomainSchema(useDomainStore.getState().domains)),
    [],
  );

  const { control, handleSubmit, reset, formState } = useForm<FormValues>({
    resolver,
    defaultValues: { input: '' },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const onSubmit = useCallback(
    (values: FormValues) => {
      const result = addDomain(values.input);

      if (!result.ok) {
        // Validate của form đã qua mà store vẫn từ chối — xảy ra ở hai tình huống thật:
        //   - đua dữ liệu: một nguồn khác (import file, deep link) vừa thêm cùng domain
        //   - danh sách vừa chạm trần giữa lúc validate và lúc submit
        // Nói ĐÚNG lý do thay vì một câu chung chung: người dùng cần biết phải xoá bớt
        // domain hay chỉ cần thử lại.
        setFeedback({ tone: 'warn', message: addDomainFailureMessage(result.reason) });
        return;
      }

      const notes: string[] = [];
      if (result.normalized) notes.push(`đã chuẩn hoá thành "${result.domain}"`);
      if (result.shadowedBy) {
        notes.push(`đã được chặn sẵn bởi rule "${result.shadowedBy}" nên rule này là dư thừa`);
      }

      setFeedback(
        notes.length > 0
          ? { tone: 'warn', message: `Đã thêm "${result.domain}" — ${notes.join('; ')}.` }
          : { tone: 'ok', message: `Đã thêm "${result.domain}".` },
      );

      reset({ input: '' });
    },
    [addDomain, reset],
  );

  const errorMessage = formState.errors.input?.message ?? null;

  return (
    <View>
      <FormInput
        control={control}
        name="input"
        label="Thêm domain cần chặn"
        placeholder="facebook.com"
        hint='Nhập tên miền hoặc "*.example.com" để chỉ chặn subdomain. Có thể dán cả URL.'
        error={errorMessage}
        onSubmitEditing={handleSubmit(onSubmit)}
        returnKeyType="done"
        rightSlot={
          <Button
            label="Thêm"
            size="sm"
            onPress={handleSubmit(onSubmit)}
            loading={formState.isSubmitting}
          />
        }
      />

      {feedback ? (
        <View
          className={`mt-3 rounded-xl p-3 ${
            feedback.tone === 'ok' ? 'bg-ok-soft' : 'bg-yellow-900/40'
          }`}
        >
          <Text
            className={`text-xs ${feedback.tone === 'ok' ? 'text-ok' : 'text-yellow-300'}`}
          >
            {feedback.message}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
