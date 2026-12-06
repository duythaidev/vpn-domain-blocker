/**
 * components/ui/GlassCard.tsx — thẻ kính trên nền navy của hero.
 *
 * expo-blur bị bỏ ở đây có chủ đích: thẻ nằm trên nền tối đặc, không có gì phía
 * sau để làm mờ. Dùng nền trắng 13% + viền sáng + bóng đen sâu cho cùng cảm giác
 * mà không tốn một lượt render offscreen.
 */
import { useEffect, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';

import { motion, palette, radius } from '@/lib/design/tokens';

export function GlassCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const sweep = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      cancelAnimation(sweep);
      sweep.value = 0;
      return () => cancelAnimation(sweep);
    }
    sweep.value = withRepeat(
      withTiming(1, { duration: motion.shimmer, easing: Easing.inOut(Easing.sin) }),
      -1,
      false,
    );
    return () => cancelAnimation(sweep);
  }, [reduced, sweep]);

  const shineStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(sweep.value, [0, 1], [-90, 400]) }],
  }));

  return (
    <View
      style={[
        {
          borderRadius: radius.card,
          overflow: 'hidden',
          backgroundColor: 'rgba(255,255,255,0.13)',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.18)',
          shadowColor: '#000000',
          shadowOpacity: 0.5,
          shadowOffset: { width: 0, height: 20 },
          shadowRadius: 36,
          elevation: 12,
        },
        style,
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            top: -20,
            bottom: -20,
            left: 0,
            width: 64,
            zIndex: 3,
          },
          shineStyle,
        ]}
      >
        <LinearGradient
          colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.30)', 'rgba(255,255,255,0)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ flex: 1 }}
        />
      </Animated.View>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: 14,
          right: 14,
          height: 1,
          backgroundColor: 'rgba(255,255,255,0.32)',
          zIndex: 2,
        }}
      />
      {children}
    </View>
  );
}

/**
 * Thanh phủ rule: `value` = syncedRuleCount / domains.length.
 * Khi lệch (native có ít rule hơn JS), thanh chuyển hổ phách — đây là một bất biến
 * thật của hệ thống, không phải thanh tiến trình trang trí.
 */
export function CoverageBar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const off = pct < 1 && pct > 0;
  const reduced = useReducedMotion();
  const travel = useSharedValue(0);

  useEffect(() => {
    if (reduced || pct === 0) {
      cancelAnimation(travel);
      travel.value = 0;
      return () => cancelAnimation(travel);
    }
    travel.value = withRepeat(withTiming(1, { duration: motion.travel, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => cancelAnimation(travel);
  }, [reduced, pct, travel]);

  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(travel.value, [0, 1], [0, 300]) }],
    opacity: interpolate(travel.value, [0, 0.15, 0.85, 1], [0, 1, 1, 0]),
  }));

  return (
    <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.14)', overflow: 'hidden' }}>
      <View
        style={{
          width: `${Math.round(pct * 100)}%`,
          height: '100%',
          borderRadius: 2,
          backgroundColor: off ? palette.amber : palette.teal,
        }}
      />
      {pct > 0 && !reduced ? (
        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', top: -3, left: 0, width: 10, height: 10, borderRadius: 5, backgroundColor: '#FFFFFF', shadowColor: palette.teal, shadowOpacity: 0.9, shadowRadius: 8, elevation: 4 }, dotStyle]}
        />
      ) : null}
    </View>
  );
}
