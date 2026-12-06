import { forwardRef, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View, type PressableProps } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { palette, radius } from '@/lib/design/tokens';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
type Size = 'sm' | 'md' | 'lg';

const SIZE: Record<Size, { height: number; paddingH: number; font: number }> = {
  sm: { height: 34, paddingH: 14, font: 12 },
  md: { height: 44, paddingH: 18, font: 14 },
  lg: { height: 52, paddingH: 22, font: 15 },
};

const GRADIENT: Record<Variant, readonly [string, string]> = {
  primary: [palette.blue, palette.blueDeep],
  secondary: ['#FFFFFF', palette.surfaceSoft],
  danger: ['#F06B80', palette.danger],
  ghost: ['rgba(255,255,255,0)', 'rgba(255,255,255,0)'],
};

export interface ButtonProps extends Omit<PressableProps, 'children'> {
  label: string;
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
  accessibilityLabel?: string;
  className?: string;
}

/**
 * components/ui/Button.tsx — nút bấm vật lý.
 * API giữ nguyên để không đụng logic; chỉ đổi lớp biểu cảm.
 */
export const Button = forwardRef<View, ButtonProps>(function Button(
  { label, variant = 'primary', size = 'md', loading = false, icon, disabled, className = '', accessibilityLabel, ...rest },
  ref,
) {
  const isDisabled = Boolean(disabled) || loading;
  const s = SIZE[size];
  const dark = variant === 'primary' || variant === 'danger';

  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={isDisabled}
      className={className}
      style={({ pressed }) => [
        {
          height: s.height,
          borderRadius: radius.pill,
          paddingHorizontal: s.paddingH,
          overflow: 'hidden',
          opacity: isDisabled ? 0.45 : 1,
          transform: [{ scale: pressed && !isDisabled ? 0.975 : 1 }],
          shadowColor: dark ? palette.blueDeep : palette.ink,
          shadowOpacity: dark ? 0.26 : 0.12,
          shadowOffset: { width: 0, height: dark ? 8 : 4 },
          shadowRadius: dark ? 18 : 10,
          elevation: dark ? 10 : 4,
        },
        !dark && variant !== 'ghost' ? { borderWidth: 1, borderColor: 'rgba(255,255,255,0.9)' } : null,
      ]}
      {...rest}
    >
      <LinearGradient
        colors={GRADIENT[variant]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={{ position: 'absolute', inset: 0 }}
      />
      {variant === 'secondary' ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 16, right: 16, height: 1, backgroundColor: 'rgba(255,255,255,0.95)' }} />
      ) : null}
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        {loading ? <ActivityIndicator size="small" color={dark ? '#FFFFFF' : palette.blue} /> : icon ?? null}
        <Text
          numberOfLines={1}
          style={{
            color: dark ? '#FFFFFF' : variant === 'ghost' ? palette.inkSoft : palette.ink,
            fontSize: s.font,
            fontWeight: '600',
            letterSpacing: -0.1,
          }}
        >
          {label}
        </Text>
      </View>
    </Pressable>
  );
});
