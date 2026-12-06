/**
 * components/HeroHeader.tsx — vùng tối cố định ở đỉnh màn Chặn.
 *
 * Hero KHÔNG cuộn cùng danh sách: nếu cuộn, thanh status bar sáng trên nền tối
 * sẽ trượt ra khỏi vùng tối và biến mất. Giữ hero cố định cũng giữ đúng tỉ lệ 44%
 * đã chốt trong bản mô phỏng.
 */
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Menu } from 'lucide-react-native';

import { palette, type } from '@/lib/design/tokens';

export const HERO_HEIGHT = 372;
export const CURVE_HEIGHT = 90;

export function HeroHeader({
  children,
  statusLabel,
  onMenu,
}: {
  children?: ReactNode;
  statusLabel: string;
  onMenu?: () => void;
}) {
  const insets = useSafeAreaInsets();

  return (
    <View style={{ height: HERO_HEIGHT, backgroundColor: palette.navyDeep, overflow: 'hidden' }}>
      <LinearGradient
        colors={[palette.navyTop, palette.navyMid, palette.navyDeep]}
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.9, y: 1 }}
        style={{ position: 'absolute', inset: 0 }}
      />
      {/* Ba vầng sáng cố định — thay cho radial-gradient của bản HTML. */}
      <View pointerEvents="none" style={{ position: 'absolute', left: -70, top: -120, width: 300, height: 260, borderRadius: 150, backgroundColor: 'rgba(108,123,255,0.22)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', right: -90, top: -80, width: 260, height: 220, borderRadius: 130, backgroundColor: 'rgba(150,92,246,0.16)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 100, bottom: -110, width: 240, height: 200, borderRadius: 120, backgroundColor: 'rgba(59,227,180,0.07)' }} />

      <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 18, position: 'relative', zIndex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={type.hero}>TIDE</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mở menu"
            onPress={onMenu}
            hitSlop={10}
            style={{
              width: 34,
              height: 34,
              borderRadius: 12,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(255,255,255,0.10)',
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.16)',
            }}
          >
            <Menu size={17} strokeWidth={1.7} color="#FFFFFF" />
          </Pressable>
        </View>

        <View style={{ marginTop: 20, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: palette.teal }} />
          <Text style={[type.chip, { color: 'rgba(255,255,255,0.78)' }]}>{statusLabel}</Text>
        </View>

        <View style={{ marginTop: 16 }}>{children}</View>
      </View>
    </View>
  );
}
