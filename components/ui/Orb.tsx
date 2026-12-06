/**
 * components/ui/Orb.tsx — trung tâm thị giác và là công tắc VPN.
 *
 * Chuyển động ở đây KHÔNG trang trí:
 *   - nhịp thở  = tunnel còn sống
 *   - vành xoay = luồng DNS đang được xử lý
 *   - một gợn   = một truy vấn vừa bị chặn (đếm từ blockedCount thật)
 * Khi bật reduced-motion, tất cả dừng nhưng trạng thái vẫn đọc được qua màu + chữ.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { AppState, Pressable, View, type AppStateStatus } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { LinearGradient as ExpoLinearGradient } from 'expo-linear-gradient';

import { motion, palette, withAlpha } from '@/lib/design/tokens';

const SIZE = 88;
const CORE = 70;
const RING_RADIUS = 42;

export interface OrbProps {
  active: boolean;
  busy?: boolean;
  icon?: ReactNode;
  onPress?: () => void;
  label: string;
  /** blockedCount — mỗi lần tăng là một gợn sóng. */
  pulseKey?: number;
  /** Tắt tương tác (màn Hoạt động chỉ dùng để nhìn). */
  interactive?: boolean;
}

export function Orb({ active, busy = false, icon, onPress, label, pulseKey = 0, interactive = true }: OrbProps) {
  const reduced = useReducedMotion();
  const [appActive, setAppActive] = useState(true);

  useEffect(() => {
    const onChange = (next: AppStateStatus) => setAppActive(next === 'active');
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, []);

  const rawId = useId();
  const gradId = `orb-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;

  const breath = useSharedValue(1);
  const spin = useSharedValue(0);
  const halo = useSharedValue(0.5);
  const ripple = useSharedValue(0);
  const press = useSharedValue(1);

  useEffect(() => {
    if (active && !reduced && appActive) {
      const ease = Easing.inOut(Easing.quad);
      breath.value = withRepeat(
        withSequence(
          withTiming(1.045, { duration: motion.breath, easing: ease }),
          withTiming(1, { duration: motion.breath, easing: ease }),
        ),
        -1,
      );
      spin.value = withRepeat(withTiming(360, { duration: motion.spin, easing: Easing.linear }), -1);
      halo.value = withRepeat(
        withSequence(
          withTiming(0.95, { duration: motion.breath, easing: ease }),
          withTiming(0.5, { duration: motion.breath, easing: ease }),
        ),
        -1,
      );
    } else {
      cancelAnimation(breath);
      cancelAnimation(spin);
      cancelAnimation(halo);
      breath.value = 1;
      spin.value = 0;
      halo.value = active ? 0.5 : 0.18;
    }
    return () => {
      cancelAnimation(breath);
      cancelAnimation(spin);
      cancelAnimation(halo);
    };
  }, [active, reduced, appActive, breath, spin, halo]);

  useEffect(() => {
    if (pulseKey === 0 || reduced || !active) return;
    ripple.value = withSequence(
      withTiming(1, { duration: 140 }),
      withTiming(0, { duration: 560 }),
    );
  }, [pulseKey, reduced, active, ripple]);

  const wrapStyle = useAnimatedStyle(() => ({ transform: [{ scale: breath.value * press.value }] }));
  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  const haloStyle = useAnimatedStyle(() => ({
    opacity: halo.value,
    transform: [{ scale: interpolate(halo.value, [0.18, 0.95], [0.96, 1.09]) }],
  }));
  const rippleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(ripple.value, [0, 1], [0, active ? 0.5 : 0]),
    transform: [{ scale: interpolate(ripple.value, [0, 1], [1, 1.55]) }],
  }));

  const body = (
    <Animated.View style={[{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }, wrapStyle]}>
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            width: SIZE + 34,
            height: SIZE + 34,
            borderRadius: (SIZE + 34) / 2,
            backgroundColor: withAlpha(palette.blue, 0.3),
          },
          haloStyle,
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[{ position: 'absolute', width: SIZE + 26, height: SIZE + 26, borderRadius: (SIZE + 26) / 2 }, rippleStyle]}
      >
        <View
          style={{
            position: 'absolute',
            inset: 13,
            borderRadius: SIZE / 2,
            borderWidth: 2,
            borderColor: palette.teal,
          }}
        />
      </Animated.View>
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', width: SIZE, height: SIZE }, spinStyle]}>
        <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
          <Defs>
            <LinearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor="#5B6CFF" />
              <Stop offset="0.5" stopColor="#8B5CF6" />
              <Stop offset="1" stopColor="#3BE3B4" />
            </LinearGradient>
          </Defs>
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={RING_RADIUS} stroke="rgba(255,255,255,0.18)" strokeWidth={2.5} fill="none" />
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RING_RADIUS}
            stroke={`url(#${gradId})`}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray="66 198"
            fill="none"
            opacity={active ? 1 : 0.35}
          />
        </Svg>
      </Animated.View>
      <View
        style={{
          width: CORE,
          height: CORE,
          borderRadius: CORE / 2,
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: '#1E1442',
          shadowOpacity: 0.32,
          shadowOffset: { width: 0, height: 16 },
          shadowRadius: 30,
          elevation: 16,
        }}
      >
        <ExpoLinearGradient
          colors={active ? ['#FFFFFF', '#F1EEFC', '#DAD4EE', '#C3BCDC'] : ['#F7F6FA', '#EDEAF3', '#D3CEE1']}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.85, y: 1 }}
          style={{ position: 'absolute', inset: 0 }}
        />
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 10,
            top: 8,
            width: 26,
            height: 20,
            borderRadius: 13,
            backgroundColor: 'rgba(255,255,255,0.8)',
          }}
        />
        <View style={{ zIndex: 1 }}>{icon ?? null}</View>
      </View>
    </Animated.View>
  );

  if (!interactive || !onPress) {
    return (
      <View accessibilityRole="image" accessibilityLabel={label}>
        {body}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      onPressIn={() => {
        if (!reduced) press.value = withSpring(0.94, motion.spring);
      }}
      onPressOut={() => {
        if (!reduced) press.value = withSpring(1, motion.spring);
      }}
    >
      {body}
    </Pressable>
  );
}
