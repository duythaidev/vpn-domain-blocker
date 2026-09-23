import { forwardRef, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View, type PressableProps } from 'react-native';

/**
 * components/ui/Button.tsx — nút bấm.
 *
 * VÌ SAO TỰ VIẾT THAY VÌ gluestack-ui:
 *   Kế hoạch ban đầu ghi gluestack-ui / RN Reusables. Nhưng cả hai đều cần chạy CLI
 *   sinh code vào repo và kéo theo cả một hệ component + token riêng. Với 5 loại
 *   control cần dùng, tự viết cho:
 *     - ít phụ thuộc hơn (dễ nâng cấp Expo, không bị lệch version)
 *     - kiểm soát hoàn toàn hành vi accessibility (quan trọng với nút bật VPN)
 *     - style bằng NativeWind nên vẫn đổi theme được từ tailwind.config.js
 *   Đánh đổi: không có sẵn hàng trăm component. Nếu v2 cần nhiều màn hình phức tạp,
 *   lúc đó thêm gluestack-ui vẫn được — vì mọi thứ đều đi qua lớp `components/ui`.
 */

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
type Size = 'sm' | 'md' | 'lg';

const VARIANT_CLASS: Record<Variant, string> = {
  primary: 'bg-accent active:bg-accent-soft',
  secondary: 'bg-surface-raised border border-surface-border active:bg-surface-border',
  danger: 'bg-danger active:bg-danger-soft',
  ghost: 'bg-transparent active:bg-surface-raised',
};

const VARIANT_TEXT_CLASS: Record<Variant, string> = {
  primary: 'text-white',
  secondary: 'text-white',
  danger: 'text-white',
  ghost: 'text-muted',
};

const SIZE_CLASS: Record<Size, string> = {
  sm: 'px-3 py-2 rounded-lg',
  md: 'px-4 py-3 rounded-xl',
  lg: 'px-6 py-4 rounded-2xl',
};

const SIZE_TEXT_CLASS: Record<Size, string> = {
  sm: 'text-sm',
  md: 'text-base',
  lg: 'text-lg',
};

export interface ButtonProps extends Omit<PressableProps, 'children'> {
  label: string;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  /** Icon hiển thị bên trái nhãn. */
  icon?: ReactNode;
  /** Nhãn cho trình đọc màn hình, mặc định lấy theo `label`. */
  accessibilityLabel?: string;
  className?: string;
}

export const Button = forwardRef<View, ButtonProps>(function Button(
  {
    label,
    variant = 'primary',
    size = 'md',
    loading = false,
    icon,
    disabled,
    className = '',
    accessibilityLabel,
    ...rest
  },
  ref,
) {
  // Nút bị disable khi `disabled` hoặc đang loading — tránh double-tap bật/tắt VPN.
  const isDisabled = Boolean(disabled) || loading;

  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={isDisabled}
      className={`flex-row items-center justify-center gap-2 ${VARIANT_CLASS[variant]} ${SIZE_CLASS[size]} ${
        isDisabled ? 'opacity-40' : ''
      } ${className}`}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        icon ?? null
      )}
      <Text className={`font-semibold ${VARIANT_TEXT_CLASS[variant]} ${SIZE_TEXT_CLASS[size]}`}>
        {label}
      </Text>
    </Pressable>
  );
});
