/**
 * components/MenuSheet.tsx — menu từ nút hamburger trong hero.
 * Dùng Modal + PagePeelSheet thay vì @gorhom/bottom-sheet:
 * bản hiện tại của thư viện đó chỉ hỗ trợ Reanimated v1–3, dự án dùng 4.5.1.
 */
import type { ReactNode } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Activity, CircleHelp, Settings2, X } from 'lucide-react-native';

import { PagePeelSheet } from '@/components/ui/PagePeelSheet';
import { palette, radius, type } from '@/lib/design/tokens';

export function MenuSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();

  const go = (path: string) => {
    onClose();
    router.push(path);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        style={{ flex: 1, backgroundColor: 'rgba(12,10,30,0.5)' }}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Đóng menu"
      >
        <View style={{ flex: 1, justifyContent: 'flex-end' }}>
          <Pressable accessible={false}>
            <PagePeelSheet
              direction="up"
              curveHeight={70}
              rounded={0}
              style={{ paddingBottom: 28 }}
              contentStyle={{ paddingTop: 12 }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingBottom: 12 }}>
                <Text style={[type.screenTitle, { color: palette.ink }]}>Menu</Text>
                <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Đóng">
                  <X size={22} strokeWidth={1.8} color={palette.inkSoft} />
                </Pressable>
              </View>

              <MenuItem icon={<Settings2 size={21} strokeWidth={1.8} color={palette.blue} />} label="Cài đặt" onPress={() => go('/settings')} />
              <MenuItem icon={<Activity size={21} strokeWidth={1.8} color={palette.teal} />} label="Chẩn đoán" onPress={() => go('/diagnostics')} />
              <MenuItem icon={<CircleHelp size={21} strokeWidth={1.8} color={palette.violet} />} label="Giới thiệu" onPress={onClose} />

              <View style={{ height: 4, marginHorizontal: 24, marginTop: 16, borderRadius: 2, backgroundColor: palette.ink }} />
            </PagePeelSheet>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

function MenuItem({ icon, label, onPress }: { icon: ReactNode; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        marginHorizontal: 24,
        paddingVertical: 14,
        paddingHorizontal: 14,
        borderRadius: radius.md,
        backgroundColor: pressed ? palette.surfaceWell : palette.surface,
      })}
    >
      {icon}
      <Text style={[type.headline, { color: palette.ink }]}>{label}</Text>
    </Pressable>
  );
}
