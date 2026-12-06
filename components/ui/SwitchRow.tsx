import { Pressable, Text, View } from 'react-native';

import { ElevationStack, ElevationWell } from './ElevationStack';
import { palette, radius, type } from '@/lib/design/tokens';

/** Một dòng cài đặt dạng bật/tắt, thanh trượt có bóng như công tắc cơ học. */
export function SwitchRow({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
}: {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, paddingVertical: 11 }}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: palette.inkSoft, opacity: disabled ? 0.6 : 1, fontWeight: '500' }]}>{label}</Text>
        {description ? <Text style={[type.caption, { color: palette.inkSoft, marginTop: 3 }]}>{description}</Text> : null}
      </View>
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: value, disabled }}
        accessibilityLabel={label}
        disabled={disabled}
        onPress={() => onValueChange(!value)}
        style={{ opacity: disabled ? 0.5 : 1 }}
      >
        <View
          style={{
            width: 50,
            height: 30,
            borderRadius: 15,
            backgroundColor: value ? palette.blue : palette.surfaceWell,
            borderWidth: 1,
            borderColor: value ? palette.blueDeep : palette.hairline,
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              position: 'absolute',
              top: 3,
              left: value ? 23 : 3,
              width: 22,
              height: 22,
              borderRadius: 11,
              backgroundColor: '#FFFFFF',
              shadowColor: palette.ink,
              shadowOpacity: 0.22,
              shadowOffset: { width: 0, height: 2 },
              shadowRadius: 5,
              elevation: 3,
            }}
          />
        </View>
      </Pressable>
    </View>
  );
}

/** Nhóm lựa chọn loại trừ nhau — mỗi tuỳ chọn là một bề mặt nổi/lõm. */
export function RadioGroup<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; description?: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <View style={{ gap: 10 }}>
      {options.map((option) => {
        const selected = option.value === value;
        const body = (
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
            <View
              style={{
                width: 18,
                height: 18,
                borderRadius: 9,
                marginTop: 2,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: selected ? palette.blue : palette.surface,
                borderWidth: selected ? 0 : 1.5,
                borderColor: palette.inkFaint,
              }}
            >
              {selected ? <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#FFFFFF' }} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { color: palette.ink, fontWeight: '600' }]}>{option.label}</Text>
              {option.description ? (
                <Text style={[type.caption, { color: palette.inkSoft, marginTop: 4 }]}>{option.description}</Text>
              ) : null}
            </View>
          </View>
        );

        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
          >
            {selected ? (
              <ElevationStack level="tile" rounded={radius.sm}>
                <View style={{ padding: 13 }}>{body}</View>
              </ElevationStack>
            ) : (
              <ElevationWell rounded={radius.sm} style={{ padding: 13 }}>
                {body}
              </ElevationWell>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
