import { Alert, Pressable, Text, View } from 'react-native';
import { Trash2 } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { Badge } from '@/components/ui/Badge';
import { ElevationStack } from '@/components/ui/ElevationStack';
import { material, palette, radius, type, withAlpha } from '@/lib/design/tokens';
import { useDomainStore } from '@/stores/useDomainStore';

/** Một rule trong danh sách — bề mặt nổi theo vật liệu Tide. */
export function DomainListItem({ domain }: { domain: string }) {
  const removeDomain = useDomainStore((s) => s.removeDomain);
  const isWildcard = domain.startsWith('*.');

  const confirmRemove = (): void => {
    Alert.alert('Xoá domain', `Ngừng chặn "${domain}"?`, [
      { text: 'Huỷ', style: 'cancel' },
      { text: 'Xoá', style: 'destructive', onPress: () => removeDomain(domain) },
    ], { cancelable: true });
  };

  return (
    <ElevationStack level="tile" rounded={radius.md} well>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 14,
            overflow: 'hidden',
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: material.blue.shadow,
            shadowOpacity: 0.35,
            shadowOffset: { width: 0, height: 5 },
            shadowRadius: 9,
            elevation: 4,
          }}
        >
          <LinearGradient colors={material.cyan.stops} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 4, right: 4, top: 3, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.5)' }} />
          <View style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 2.5, borderColor: '#FFFFFF' }} />
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} ellipsizeMode="middle" style={[type.headline, { color: palette.ink }]}>
            {domain}
          </Text>
          <View style={{ marginTop: 5 }}>
            <Badge label={isWildcard ? 'Chỉ subdomain' : 'Cả subdomain'} tone={isWildcard ? 'info' : 'neutral'} />
          </View>
        </View>
        <Pressable
          onPress={confirmRemove}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={`Xoá ${domain}`}
          style={({ pressed }) => ({
            width: 38,
            height: 38,
            borderRadius: 13,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? palette.dangerPale : withAlpha(palette.danger, 0.08),
          })}
        >
          <Trash2 size={18} strokeWidth={1.8} color={palette.danger} />
        </Pressable>
      </View>
    </ElevationStack>
  );
}
