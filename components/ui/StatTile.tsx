/**
 * components/ui/StatTile.tsx — ô số liệu trên màn Hoạt động.
 * Dùng chung cơ chế vật liệu với IconTile3D nhưng giá trị là số thật từ store.
 */
import type { ReactNode } from 'react';

import { IconTile3D } from './IconTile3D';
import { tabular, type MaterialName } from '@/lib/design/tokens';

export function StatTile({
  material,
  icon,
  label,
  value,
  size = 88,
}: {
  material: MaterialName;
  icon: ReactNode;
  label: string;
  value: string;
  size?: number;
}) {
  return (
    <IconTile3D
      material={material}
      icon={icon}
      label={label}
      sub={value}
      size={size}
      accessibilityLabel={`${label}: ${value}`}
    />
  );
}

/** Kiểu chữ tabular cho mọi giá trị số — tránh giật khi đổi chữ số. */
export const STAT_VALUE_STYLE = tabular;
