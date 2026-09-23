import { forwardRef } from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';

/**
 * components/ui/Input.tsx — ô nhập liệu có nhãn + thông báo lỗi.
 *
 * Lưu ý accessibility: `accessibilityLabel` phải trỏ tới nhãn hiển thị,
 * còn lỗi được gắn qua `accessibilityHint` để trình đọc màn hình đọc được
 * mà không cần thêm vùng riêng.
 */

export interface InputProps extends TextInputProps {
  label?: string;
  error?: string | null;
  /** Gợi ý hiển thị dưới ô nhập khi không có lỗi. */
  hint?: string;
  /** Nội dung bên phải (ví dụ nút xoá). */
  rightSlot?: React.ReactNode;
  containerClassName?: string;
}

export const Input = forwardRef<TextInput, InputProps>(function Input(
  { label, error, hint, rightSlot, containerClassName = '', className = '', ...rest },
  ref,
) {
  const hasError = Boolean(error);

  return (
    <View className={containerClassName}>
      {label ? <Text className="mb-1.5 text-sm font-medium text-white">{label}</Text> : null}

      <View
        className={`flex-row items-center rounded-xl border bg-surface px-3 ${
          hasError ? 'border-danger' : 'border-surface-border'
        }`}
      >
        <TextInput
          ref={ref}
          accessibilityLabel={label ?? rest.placeholder}
          accessibilityHint={error ?? hint}
          placeholderTextColor="#6B7280"
          className={`flex-1 py-3 text-base text-white ${className}`}
          // Tắt tự viết hoa và tự sửa: domain phải giữ nguyên như người dùng gõ,
          // nếu không "Facebook.com" có thể thành "Facebook.com " hoặc bị sửa từ.
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          keyboardType="url"
          returnKeyType="done"
          {...rest}
        />
        {rightSlot}
      </View>

      {hasError ? (
        <Text accessibilityRole="alert" className="mt-1.5 text-sm text-danger">
          {error}
        </Text>
      ) : hint ? (
        <Text className="mt-1.5 text-xs text-muted">{hint}</Text>
      ) : null}
    </View>
  );
});
