/**
 * components/QuickActions.tsx — lưới 6 ô hành động trên tấm sáng.
 * Mỗi ô là một thao tác có thật trong app, không phải icon trang trí.
 */
import type { RefObject } from 'react';
import { View, useWindowDimensions, type TextInput } from 'react-native';
import { useRouter } from 'expo-router';
import { Activity, Plus, Radar, Settings2, ShieldCheck, SlidersHorizontal } from 'lucide-react-native';

import { IconTile3D } from '@/components/ui/IconTile3D';
import { palette } from '@/lib/design/tokens';
import { useDomainStore } from '@/stores/useDomainStore';

export function QuickActions({
  inputRef,
  onMenu,
}: {
  inputRef?: RefObject<TextInput | null>;
  onMenu?: () => void;
}) {
  const router = useRouter();
  const domainCount = useDomainStore((s) => s.domains.length);
  // 360dp (Android nhỏ) vẫn phải đủ 3 cột — coi kích thước ô là hàm của bề rộng.
  const { width } = useWindowDimensions();
  const tileSize = Math.min(96, Math.floor((width - 48 - 44) / 3));

  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 22, justifyContent: 'space-between', paddingHorizontal: 24, paddingTop: 20 }}>
      <IconTile3D
        size={tileSize}
        material="blue"
        icon={<ShieldCheck size={26} strokeWidth={1.8} color="#FFFFFF" />}
        label="Blocklist"
        sub={`${domainCount} rule`}
        onPress={() => inputRef?.current?.focus()}
      />
      <IconTile3D
        size={tileSize}
        material="amber"
        icon={<Plus size={26} strokeWidth={2} color="#FFFFFF" />}
        label="Thêm"
        sub="thủ công"
        onPress={() => inputRef?.current?.focus()}
      />
      <IconTile3D
        size={tileSize}
        material="teal"
        icon={<Radar size={26} strokeWidth={1.8} color="#FFFFFF" />}
        label="Nhật ký"
        sub="trực tiếp"
        onPress={() => router.push('/activity')}
      />
      <IconTile3D
        size={tileSize}
        material="pink"
        icon={<Activity size={26} strokeWidth={1.8} color="#FFFFFF" />}
        label="Chẩn đoán"
        sub="công cụ"
        onPress={() => router.push('/diagnostics')}
      />
      <IconTile3D
        size={tileSize}
        material="indigo"
        icon={<SlidersHorizontal size={26} strokeWidth={1.8} color="#FFFFFF" />}
        label="Quy tắc"
        sub="nâng cao"
        onPress={() => router.push('/settings')}
      />
      <IconTile3D
        size={tileSize}
        material="cyan"
        icon={<Settings2 size={26} strokeWidth={1.8} color="#FFFFFF" />}
        label="Cài đặt"
        sub="tuỳ chọn"
        onPress={onMenu}
      />
    </View>
  );
}

export const QUICK_ACTIONS_TINT = palette.paper;
