import { useCallback, useMemo, useState, type RefObject } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useForm } from 'react-hook-form';

import { Button } from '@/components/ui/Button';
import { FormInput } from '@/components/ui/FormInput';
import { ElevationWell } from '@/components/ui/ElevationStack';
import { palette, radius, type } from '@/lib/design/tokens';
import { lazyZodResolver } from '@/lib/forms/zodResolver';
import { createAddDomainSchema } from '@/lib/schema/domain.schema';
import { addDomainFailureMessage, useDomainStore } from '@/stores/useDomainStore';

/**
 * components/AddDomainForm.tsx — form thêm domain.
 * Logic validate 2 tầng giữ nguyên; chỉ đổi lớp thị giác.
 */
interface FormValues {
  input: string;
}

type Feedback = { tone: 'ok' | 'warn'; message: string } | null;

export function AddDomainForm({ inputRef }: { inputRef?: RefObject<TextInput | null> }) {
  const addDomain = useDomainStore((s) => s.addDomain);
  const [feedback, setFeedback] = useState<Feedback>(null);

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

  return (
    <View>
      <FormInput
        control={control}
        name="input"
        inputRef={inputRef}
        label="Thêm domain cần chặn"
        placeholder="facebook.com"
        hint='Tên miền, "*.example.com" hoặc dán cả URL.'
        error={formState.errors.input?.message ?? null}
        onSubmitEditing={handleSubmit(onSubmit)}
        returnKeyType="done"
        rightSlot={
          <Button label="Thêm" size="sm" onPress={handleSubmit(onSubmit)} loading={formState.isSubmitting} />
        }
      />

      {feedback ? (
        <ElevationWell
          rounded={radius.sm}
          style={{
            marginTop: 10,
            padding: 11,
            backgroundColor: feedback.tone === 'ok' ? palette.okPale : palette.warnPale,
          }}
        >
          <Text style={[type.caption, { color: feedback.tone === 'ok' ? palette.ok : palette.warn }]}>
            {feedback.message}
          </Text>
        </ElevationWell>
      ) : null}
    </View>
  );
}
