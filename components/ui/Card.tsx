import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

/** Khung nền có viền — đơn vị bố cục cơ bản của app. */
export function Card({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <View className={`rounded-2xl border border-surface-border bg-surface-raised p-4 ${className}`}>
      {children}
    </View>
  );
}

/** Tiêu đề nhóm, chữ nhỏ in hoa — tạo nhịp phân cấp mà không cần font khác. */
export function SectionTitle({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <Text
      className={`mb-2 text-xs font-semibold uppercase tracking-widest text-muted ${className}`}
    >
      {children}
    </Text>
  );
}

/** Nhãn + giá trị xếp hai bên — dùng cho màn Diagnostics. */
export function KeyValueRow({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'ok' | 'warn' | 'danger';
}) {
  const toneClass =
    tone === 'ok'
      ? 'text-ok'
      : tone === 'warn'
        ? 'text-yellow-400'
        : tone === 'danger'
          ? 'text-danger'
          : 'text-white';

  return (
    <View className="flex-row items-start justify-between gap-4 py-1.5">
      <Text className="shrink-0 text-sm text-muted">{label}</Text>
      <Text className={`flex-1 text-right text-sm font-medium ${toneClass}`}>{value}</Text>
    </View>
  );
}

/** Đường kẻ phân cách, có thể kèm nhãn ở giữa. */
export function Divider({ label }: { label?: string }) {
  if (!label) return <View className="my-3 h-px bg-surface-border" />;
  return (
    <View className="my-3 flex-row items-center gap-3">
      <View className="h-px flex-1 bg-surface-border" />
      <Text className="text-xs uppercase tracking-widest text-muted">{label}</Text>
      <View className="h-px flex-1 bg-surface-border" />
    </View>
  );
}
