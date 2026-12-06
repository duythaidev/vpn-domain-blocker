/**
 * components/ui/IconTile3D.tsx — ô biểu tượng squircle có bóng vật lý.
 *
 * Bốn lớp (đúng như bản mock):
 *   1. shadow màu cùng tông ở dưới
 *   2. gradient 3 stop sáng → bão hoà → tối
 *   3. vệt specular ellipse mờ trên đỉnh
 *   4. glyph trắng
 *
 * Không dùng blur cho vệt sáng: ở 52dp một ellipse bán trong suốt đọc giống hệt,
 * mà rẻ hơn rất nhiều.
 */
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';

import { material as materials, motion, palette, radius, type, type MaterialName } from '@/lib/design/tokens';

export interface IconTile3DProps {
  material: MaterialName;
  icon: ReactNode;
  label: string;
  sub?: string;
  onPress?: () => void;
  size?: number;
  accessibilityLabel?: string;
}

export function IconTile3D({
  material,
  icon,
  label,
  sub,
  onPress,
  size = 96,
  accessibilityLabel,
}: IconTile3DProps) {
  const m = materials[material];
  const scale = useSharedValue(1);
  const reduced = useReducedMotion();

  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: reduced ? 1 : scale.value }],
  }));

  const iconSize = Math.round(size * 0.54);
  const iconRadius = Math.round(iconSize * 0.33);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      onPressIn={() => {
        if (!reduced) scale.value = withSpring(0.95, motion.spring);
      }}
      onPressOut={() => {
        if (!reduced) scale.value = withSpring(1, motion.spring);
      }}
      style={{ alignItems: 'center', width: size }}
    >
      <Animated.View style={[{ width: size, height: size }, animated]}>
        <View
          style={{
            width: size,
            height: size,
            borderRadius: radius.tile,
            backgroundColor: palette.surface,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.95)',
            shadowColor: '#1A1244',
            shadowOpacity: 0.18,
            shadowOffset: { width: 0, height: 10 },
            shadowRadius: 20,
            elevation: 6,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <LinearGradient
            colors={['#FFFFFF', '#F8F6FE', '#EAE5F5']}
            start={{ x: 0.15, y: 0 }}
            end={{ x: 0.85, y: 1 }}
            style={{ position: 'absolute', inset: 0 }}
          />
          <View
            style={{
              width: iconSize,
              height: iconSize,
              borderRadius: iconRadius,
              overflow: 'hidden',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: m.stops[1],
              shadowColor: m.shadow,
              shadowOpacity: 0.55,
              shadowOffset: { width: 0, height: 8 },
              shadowRadius: 12,
              elevation: 5,
            }}
          >
            <LinearGradient
              colors={m.stops}
              start={{ x: 0.15, y: 0 }}
              end={{ x: 0.85, y: 1 }}
              style={{ position: 'absolute', inset: 0 }}
            />
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: 5,
                right: 5,
                top: 3,
                height: 14,
                borderRadius: 7,
                backgroundColor: 'rgba(255,255,255,0.5)',
                transform: [{ scaleY: 0.7 }],
              }}
            />
            <View style={{ zIndex: 1 }}>{icon}</View>
          </View>
        </View>
      </Animated.View>
      <Text
        numberOfLines={1}
        style={[
          type.tileLabel,
          { color: palette.inkSoft, textAlign: 'center', marginTop: 10, maxWidth: size },
        ]}
      >
        {label}
      </Text>
      {sub ? (
        <Text
          numberOfLines={1}
          style={[type.tileSub, { color: palette.inkSoft, opacity: 0.82, textAlign: 'center', maxWidth: size }]}
        >
          {sub}
        </Text>
      ) : null}
    </Pressable>
  );
}
