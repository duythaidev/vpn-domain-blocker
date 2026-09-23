import { Switch, Text, View } from 'react-native';

/** Một dòng cài đặt dạng bật/tắt. */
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
    <View className="flex-row items-center justify-between gap-4 py-3">
      <View className="flex-1">
        <Text className={`text-base ${disabled ? 'text-muted' : 'text-white'}`}>{label}</Text>
        {description ? <Text className="mt-0.5 text-xs text-muted">{description}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={label}
        trackColor={{ false: '#252A34', true: '#1D4ED8' }}
        thumbColor={value ? '#3B82F6' : '#8B93A7'}
      />
    </View>
  );
}

/** Nhóm lựa chọn loại trừ nhau (radio). */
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
    <View className="gap-2">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Text
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            className={`rounded-xl border px-3 py-3 ${
              selected ? 'border-accent bg-accent-soft/30' : 'border-surface-border bg-surface'
            }`}
          >
            <Text className="text-sm font-medium text-white">
              {selected ? '● ' : '○ '}
              {option.label}
            </Text>
            {option.description ? (
              <Text className="mt-1 text-xs text-muted">{option.description}</Text>
            ) : null}
          </Text>
        );
      })}
    </View>
  );
}
