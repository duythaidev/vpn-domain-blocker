import { forwardRef, type ReactNode, type RefObject } from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';

import { ElevationWell } from './ElevationStack';
import { palette, radius, type } from '@/lib/design/tokens';

export interface InputProps extends TextInputProps {
  label?: string;
  error?: string | null;
  hint?: string;
  rightSlot?: ReactNode;
  containerClassName?: string;
  inputRef?: RefObject<TextInput | null>;
}

/** Ô nhập nằm trong "hốc" lõm — cảm giác bấm vào vật thể thật. */
export const Input = forwardRef<TextInput, InputProps>(function Input(
  { label, error, hint, rightSlot, containerClassName = '', className = '', inputRef, ...rest },
  ref,
) {
  const hasError = Boolean(error);

  return (
    <View className={containerClassName}>
      {label ? <Text style={[type.headline, { color: palette.ink, marginBottom: 7 }]}>{label}</Text> : null}

      <ElevationWell
        rounded={radius.sm}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingLeft: 13,
          paddingRight: 5,
          minHeight: 46,
          borderColor: hasError ? palette.danger : undefined,
        }}
      >
        <TextInput
          ref={inputRef ?? ref}
          accessibilityLabel={label ?? rest.placeholder}
          accessibilityHint={error ?? hint}
          placeholderTextColor={palette.inkSoft}
          className={className}
          style={[type.body, { flex: 1, color: palette.ink, paddingVertical: 10 }]}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          keyboardType="url"
          returnKeyType="done"
          {...rest}
        />
        {rightSlot}
      </ElevationWell>

      {hasError ? (
        <Text accessibilityRole="alert" style={[type.caption, { color: palette.danger, marginTop: 6 }]}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={[type.caption, { color: palette.inkSoft, marginTop: 6 }]}>{hint}</Text>
      ) : null}
    </View>
  );
});
