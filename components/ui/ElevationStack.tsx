/**
 * components/ui/ElevationStack.tsx — vật liệu "nổi" của Tide.
 *
 * RN không cho nhiều box-shadow trên một View. Component này xếp ba lớp:
 *   1. View ngoài       -> shadow/elevation (bóng đổ xuống)
 *   2. View trong       -> nền + hairline, overflow hidden
 *   3. Gradient mỏng    -> viền sáng trên đỉnh + bóng mờ ở đáy (giả inset)
 *
 * Tách riêng View ngoài và View trong là bắt buộc: nếu cùng một View vừa có
 * `elevation` vừa có `overflow:hidden`, Android sẽ cắt mất bóng.
 */
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { elevation as elevations, palette, radius, withAlpha, type ElevationName } from '@/lib/design/tokens';

export interface ElevationStackProps {
  children?: ReactNode;
  level?: ElevationName;
  rounded?: number;
  /** Nền của thân. Truyền rgba để làm kính. */
  background?: string;
  /** Màu viền hairline. */
  border?: string;
  /** Tắt viền sáng đỉnh (dùng cho bề mặt tối). */
  rim?: boolean;
  /** Thêm gradient mờ ở đáy — tạo cảm giác hốc lõm. */
  well?: boolean;
  className?: string;
  style?: StyleProp<ViewStyle>;
  innerStyle?: StyleProp<ViewStyle>;
}

export function ElevationStack({
  children,
  level = 'card',
  rounded = radius.card,
  background = palette.surface,
  border = palette.rim,
  rim,
  well = false,
  className,
  style,
  innerStyle,
}: ElevationStackProps) {
  const e = elevations[level];
  const showRim = rim ?? e.rim > 0;

  return (
    <View
      className={className}
      style={[
        {
          borderRadius: rounded,
          shadowColor: e.color,
          shadowOpacity: e.opacity,
          shadowOffset: { width: 0, height: e.offsetY },
          shadowRadius: e.blur,
          elevation: e.elevation,
        },
        style,
      ]}
    >
      <View
        style={[
          {
            borderRadius: rounded,
            overflow: 'hidden',
            backgroundColor: background,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: border,
          },
          innerStyle,
        ]}
      >
        {showRim ? (
          <LinearGradient
            colors={[withAlpha('#FFFFFF', 0.92), 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            pointerEvents="none"
            style={{ position: 'absolute', top: 0, left: 12, right: 12, height: Math.max(e.rim, 1.5), zIndex: 2 }}
          />
        ) : null}
        {well ? (
          <LinearGradient
            colors={['rgba(44,32,86,0)', 'rgba(44,32,86,0.09)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            pointerEvents="none"
            style={{ position: 'absolute', bottom: 0, left: 8, right: 8, height: 14, zIndex: 1 }}
          />
        ) : null}
        {children}
      </View>
    </View>
  );
}

/** Hốc lõm — dùng cho ô nhập liệu, dải trạng thái, nhóm tuỳ chọn. */
export function ElevationWell({
  children,
  rounded = radius.md,
  background = palette.surfaceWell,
  style,
}: {
  children?: ReactNode;
  rounded?: number;
  background?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        {
          borderRadius: rounded,
          backgroundColor: background,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: 'rgba(28,24,51,0.06)',
          overflow: 'hidden',
        },
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, left: 10, right: 10, height: 2, backgroundColor: 'rgba(28,24,51,0.10)', borderRadius: 1 }}
      />
      <View
        pointerEvents="none"
        style={{ position: 'absolute', bottom: 0, left: 10, right: 10, height: 2, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 1 }}
      />
      {children}
    </View>
  );
}
