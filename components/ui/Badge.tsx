import { StyleSheet, Text, View } from 'react-native';

import { palette, type } from '@/lib/design/tokens';

export type BadgeTone = 'neutral' | 'ok' | 'warn' | 'danger' | 'info';

const TONE = {
  neutral: { bg: palette.surfaceWell, fg: palette.inkSoft, dot: palette.inkFaint },
  ok: { bg: palette.okPale, fg: palette.ok, dot: palette.ok },
  warn: { bg: palette.warnPale, fg: palette.warn, dot: palette.warn },
  danger: { bg: palette.dangerPale, fg: palette.danger, dot: palette.danger },
  info: { bg: palette.bluePale, fg: palette.blue, dot: palette.blue },
} as const;

/** Nhãn trạng thái dạng viên thuốc lõm nhẹ — dùng khắp các màn hình. */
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
  const c = TONE[tone];
  return (
    <View
      className={className}
      style={{
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 5,
        backgroundColor: c.bg,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.8)',
      }}
    >
      {withDot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.dot }} /> : null}
      <Text style={[type.micro, { color: c.fg, letterSpacing: 0.2 }]}>{label}</Text>
    </View>
  );
}
