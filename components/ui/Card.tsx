import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ElevationStack } from './ElevationStack';
import { palette, radius, type } from '@/lib/design/tokens';

/** Khung nền có bóng — đơn vị bố cục cơ bản của app. */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <ElevationStack level="card" rounded={radius.card} className={className} well>
      <View style={{ padding: 18 }}>{children}</View>
    </ElevationStack>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Text style={[type.micro, { color: palette.inkSoft, letterSpacing: 1.1, textTransform: 'uppercase' }]}>
      {children}
    </Text>
  );
}

export function SectionTitle({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <View className={className} style={{ marginBottom: 8 }}>
      <SectionLabel>{children}</SectionLabel>
    </View>
  );
}

const TONE_COLOR = {
  default: palette.ink,
  ok: palette.ok,
  warn: palette.warn,
  danger: palette.danger,
} as const;

export function KeyValueRow({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'ok' | 'warn' | 'danger';
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, paddingVertical: 8 }}>
      <Text style={[type.body, { color: palette.inkSoft, flexShrink: 0 }]}>{label}</Text>
      <Text
        numberOfLines={2}
        style={[type.body, { flex: 1, textAlign: 'right', fontWeight: '600', color: TONE_COLOR[tone] }]}
      >
        {value}
      </Text>
    </View>
  );
}

export function Divider({ label }: { label?: string }) {
  if (!label) {
    return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: palette.hairline, marginVertical: 20, marginHorizontal: 24 }} />;
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 18 }}>
      <View style={{ height: StyleSheet.hairlineWidth, flex: 1, backgroundColor: palette.hairline }} />
      <SectionLabel>{label}</SectionLabel>
      <View style={{ height: StyleSheet.hairlineWidth, flex: 1, backgroundColor: palette.hairline }} />
    </View>
  );
}
