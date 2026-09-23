import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';

import { Input, type InputProps } from './Input';

/**
 * components/ui/FormInput.tsx — nối `Input` với React Hook Form.
 *
 * VÌ SAO KHÔNG ĐỂ SCREEN TỰ BỌC Controller:
 *   `Controller` cần `control` + `name` và trả về `field.onChange/onBlur/value`.
 *   Nếu mỗi form tự làm, chỉ cần một chỗ quên `onBlur` là validate-on-blur hỏng
 *   mà không ai phát hiện. Gom vào một component thì không thể quên.
 */

export interface FormInputProps<T extends FieldValues> extends Omit<InputProps, 'value' | 'onChangeText' | 'onBlur'> {
  control: Control<T>;
  name: Path<T>;
}

export function FormInput<T extends FieldValues>({
  control,
  name,
  error,
  ...inputProps
}: FormInputProps<T>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Input
          {...inputProps}
          value={field.value ?? ''}
          onChangeText={field.onChange}
          onBlur={field.onBlur}
          error={error ?? fieldState.error?.message ?? null}
        />
      )}
    />
  );
}
