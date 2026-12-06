/**
 * components/ui/PagePeelSheet.tsx — tấm giấy lật cong ở ranh giới hero / nội dung.
 *
 * Bản HTML dùng `filter: drop-shadow(0 -16px ...)`. react-native-svg không có filter
 * tương đương ổn định, nên dựng bóng bằng BA bản sao của cùng một path, dịch lên
 * 4/8/12px và giảm dần opacity. Mắt đọc đó là một cạnh mờ — và không tốn blur.
 *
 * Toạ độ path được chuẩn hoá từ bản mô phỏng (282×90) sang 0..1 nên chạy đúng ở
 * mọi bề rộng màn hình.
 */
import type { ReactNode } from 'react';
import { View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { palette, radius } from '@/lib/design/tokens';

/** Tấm sáng đè lên hero tối: đường cong áp lên từ phía trên. */
const CURVE_UP = (w: number, h: number): string =>
  `M0,${h} L0,${0.778 * h} ` +
  `C${0.135 * w},${0.778 * h} ${0.17 * w},${0.156 * h} ${0.397 * w},${0.1 * h} ` +
  `C${0.596 * w},${0.044 * h} ${0.73 * w},0 ${w},0 L${w},${h} Z`;

/** Tấm tối trồi lên từ đáy (màn Hoạt động): cong xuống ở giữa. */
const CURVE_DOWN = (w: number, h: number): string =>
  `M0,${0.286 * h} ` +
  `C${0.156 * w},${0.286 * h} ${0.234 * w},${0.714 * h} ${0.468 * w},${0.786 * h} ` +
  `C${0.674 * w},${0.843 * h} ${0.83 * w},${0.571 * h} ${w},${0.486 * h} ` +
  `L${w},${h} L0,${h} Z`;

/**
 * Chỉ phần đường cong — dùng khi hero cố định và danh sách cuộn bên dưới.
 * Đặt overlay này ở `top = heroHeight - curveHeight`, trỏ vào hero.
 */
export function PagePeelCurve({
  direction = 'up',
  curveHeight = 90,
  background,
  shadow = true,
  width,
}: Pick<PagePeelSheetProps, 'direction' | 'curveHeight' | 'background' | 'shadow' | 'width'>) {
  const { width: screenWidth } = useWindowDimensions();
  const w = width ?? screenWidth;
  const h = curveHeight;
  const fill = background ?? (direction === 'up' ? palette.paper : palette.navyInk);
  const path = direction === 'up' ? CURVE_UP(w, h) : CURVE_DOWN(w, h);
  const shadowColor = direction === 'up' ? '#0B0720' : '#120C2E';

  return (
    <View pointerEvents="none" style={{ width: w, height: h }}>
      <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        {shadow
          ? [0.26, 0.17, 0.09].map((opacity, i) => (
              <Path key={i} d={path} fill={shadowColor} opacity={opacity} transform={`translate(0, ${-(i + 1) * 4})`} />
            ))
          : null}
        <Path d={path} fill={fill} />
      </Svg>
    </View>
  );
}

export interface PagePeelSheetProps {
  children?: ReactNode;
  direction?: 'up' | 'down';
  curveHeight?: number;
  rounded?: number;
  background?: string;
  shadow?: boolean;
  /** Ghi đè bề rộng khi tấm không tràn màn hình. */
  width?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}

export function PagePeelSheet({
  children,
  direction = 'up',
  curveHeight = 90,
  rounded = radius.sheet,
  background,
  shadow = true,
  width,
  style,
  contentStyle,
}: PagePeelSheetProps) {
  const { width: screenWidth } = useWindowDimensions();
  const w = width ?? screenWidth;
  const h = curveHeight;
  const fill = background ?? (direction === 'up' ? palette.paper : palette.navyInk);
  const path = direction === 'up' ? CURVE_UP(w, h) : CURVE_DOWN(w, h);
  const shadowColor = direction === 'up' ? '#0B0720' : '#120C2E';

  return (
    <View
      style={[
        {
          backgroundColor: fill,
          borderBottomLeftRadius: rounded,
          borderBottomRightRadius: rounded,
        },
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={{ height: h, marginTop: -h, alignSelf: 'stretch' }}
      >
        <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: 'absolute', top: 0, left: 0 }}>
          {shadow
            ? [0.26, 0.17, 0.09].map((opacity, i) => (
                <Path
                  key={i}
                  d={path}
                  fill={shadowColor}
                  opacity={opacity}
                  transform={`translate(0, ${-(i + 1) * 4})`}
                />
              ))
            : null}
          <Path d={path} fill={fill} />
        </Svg>
      </View>
      <View style={contentStyle}>{children}</View>
    </View>
  );
}
