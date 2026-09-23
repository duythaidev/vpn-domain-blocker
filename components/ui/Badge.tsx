import { Text, View } from 'react-native';

/**
 * components/ui/Badge.tsx — nhãn trạng thái nhỏ.
 *
 * `tone` ánh xạ tới màu ngữ nghĩa, không phải màu cụ thể, để đổi theme
 * chỉ cần sửa tailwind.config.js.
 */
export type BadgeTone = 'neutral' | 'ok' | 'warn' | 'danger' | 'info';

const TONE_CLASS: Record<BadgeTone, string> = {
  neutral: 'bg-surface-border',
  ok: 'bg-ok-soft',
  warn: 'bg-yellow-900',
  danger: 'bg-danger-soft',
  info: 'bg-accent-soft',
};

const TONE_TEXT_CLASS: Record<BadgeTone, string> = {
  neutral: 'text-muted',
  ok: 'text-ok',
  warn: 'text-yellow-300',
  danger: 'text-red-300',
  info: 'text-blue-200',
};

/** Chấm tròn nhỏ — dùng kèm badge để tăng khả năng nhận biết trạng thái. */
const TONE_DOT_CLASS: Record<BadgeTone, string> = {
  neutral: 'bg-muted',
  ok: 'bg-ok',
  warn: 'bg-yellow-400',
  danger: 'bg-danger',
  info: 'bg-accent',
};

export function Badge({
  label,
  tone = 'neutral',
  withDot = false,
  className = '',
}: {
  label: string;
  tone?: BadgeTone;
  withDot?: boolean;
  className?: string;
}) {
  return (
    <View
      className={`flex-row items-center gap-1.5 self-start rounded-full px-2.5 py-1 ${TONE_CLASS[tone]} ${className}`}
    >
      {withDot ? <View className={`h-1.5 w-1.5 rounded-full ${TONE_DOT_CLASS[tone]}`} /> : null}
      <Text className={`text-xs font-semibold ${TONE_TEXT_CLASS[tone]}`}>{label}</Text>
    </View>
  );
}
