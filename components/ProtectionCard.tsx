/**
 * components/ProtectionCard.tsx — thẻ kính trong hero. Chỉ HIỂN THỊ trạng thái.
 *
 * Nút bật/tắt duy nhất là orb ở thanh điều hướng. Tách riêng để tránh hai chỗ
 * cùng gọi toggle() — một lỗi kinh điển với state machine của VPN.
 */
import { Text, View } from 'react-native';
import { ChevronRight, ShieldCheck, ShieldOff, TriangleAlert } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { GlassCard, CoverageBar } from '@/components/ui/GlassCard';
import { material, palette, tabular, type } from '@/lib/design/tokens';
import { useVpnStore } from '@/stores/useVpnStore';
import { useDomainStore } from '@/stores/useDomainStore';

/** IP tunnel của kiến trúc split tunnel — hằng số thật, không phải text trang trí. */
export const TUNNEL_IP = '10.111.222.2';

export function ProtectionCard() {
  const machine = useVpnStore((s) => s.machine);
  const synced = useVpnStore((s) => s.syncedRuleCount);
  const isMock = useVpnStore((s) => s.isMock);
  const domainCount = useDomainStore((s) => s.domains.length);
  const active = machine.status === 'running';

  const coverage = domainCount === 0 ? 0 : synced / domainCount;
  const Icon = active ? ShieldCheck : ShieldOff;

  return (
    <GlassCard>
      <View style={{ padding: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View
            style={{
              width: 47,
              height: 47,
              borderRadius: 16,
              overflow: 'hidden',
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: material.blue.shadow,
              shadowOpacity: 0.6,
              shadowOffset: { width: 0, height: 10 },
              shadowRadius: 16,
              elevation: 8,
            }}
          >
            <LinearGradient colors={material.blue.stops} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ position: 'absolute', inset: 0 }} />
            <View pointerEvents="none" style={{ position: 'absolute', left: 6, right: 6, top: 3, height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.55)' }} />
            <Icon size={23} strokeWidth={1.7} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[type.cardTitle, { color: '#FFFFFF' }]}>Bảo vệ</Text>
            <Text style={[type.caption, { color: palette.onDarkSoft, marginTop: 3 }]}>
              {synced} rule đã nạp xuống tunnel
            </Text>
          </View>
          <ChevronRight size={18} strokeWidth={1.7} color={palette.onDarkFaint} />
        </View>

        <View style={{ marginTop: 15 }}>
          <CoverageBar value={coverage} />
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
          <Text style={[type.micro, { color: palette.onDarkFaint, ...tabular }]}>{TUNNEL_IP}</Text>
          <Text style={[type.micro, { color: palette.onDarkFaint, ...tabular }]}>
            {synced}/{domainCount} rule
          </Text>
        </View>

        {isMock ? (
          <View style={{ marginTop: 14, flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 10, borderRadius: 12, backgroundColor: 'rgba(255,176,32,0.14)' }}>
            <TriangleAlert size={15} color={palette.amber} />
            <Text style={[type.caption, { color: palette.onDarkSoft, flex: 1 }]}>
              Chế độ mô phỏng — giao diện chạy được nhưng VPN chưa chặn thật.
            </Text>
          </View>
        ) : null}

        {machine.status === 'error' ? (
          <Text style={[type.caption, { color: palette.pink, marginTop: 10 }]} numberOfLines={2}>
            {machine.errorMessage ?? 'Cần bạn xử lý thủ công.'}
          </Text>
        ) : null}
      </View>
    </GlassCard>
  );
}
