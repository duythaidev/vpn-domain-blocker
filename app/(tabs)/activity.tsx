import { useMemo, useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Activity, Clock3, Globe, Layers, Power, SlidersHorizontal } from 'lucide-react-native';

import { ActivityFeed } from '@/components/ActivityFeed';
import { PagePeelSheet } from '@/components/ui/PagePeelSheet';
import { StatTile } from '@/components/ui/StatTile';
import { palette, tabular, type } from '@/lib/design/tokens';
import { describeStatus } from '@/lib/vpn/stateMachine';
import { useDomainStore } from '@/stores/useDomainStore';
import { useVpnStore } from '@/stores/useVpnStore';

/** Khoảng cách tối thiểu giữa hai lần cập nhật nhãn "vừa xong / 2p". */
function relative(at: number | undefined, now: number): string {
  if (!at) return '—';
  const sec = Math.max(0, Math.round((now - at) / 1000));
  if (sec < 5) return 'vừa xong';
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}p`;
  return `${Math.floor(min / 60)}h`;
}

/**
 * app/(tabs)/activity.tsx — màn Hoạt động.
 * Nửa trên sáng gồm 6 số liệu CÓ THẬT; nửa dưới là tấm tối cong chứa feed.
 */
export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const tileSize = Math.min(88, Math.floor((width - 48 - 44) / 3));
  const blockedCount = useVpnStore((s) => s.blockedCount);
  const recent = useVpnStore((s) => s.recentBlocked);
  const synced = useVpnStore((s) => s.syncedRuleCount);
  const machine = useVpnStore((s) => s.machine);
  const domainCount = useDomainStore((s) => s.domains.length);
  const [now] = useState(() => Date.now());

  const distinct = useMemo(() => new Set(recent.map((e) => e.domain)).size, [recent]);
  const status = describeStatus(machine);

  return (
    <View style={{ flex: 1, backgroundColor: '#F5F2FC' }}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={{ flexGrow: 1 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ paddingTop: insets.top + 20, paddingHorizontal: 24 }}>
          <Text style={[type.screenTitle, { color: palette.ink }]}>Hoạt động</Text>
          <Text style={[type.caption, { color: palette.inkSoft, marginTop: 4, ...tabular }]}>
            Trong phiên này · {blockedCount} lượt chặn
          </Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 22, justifyContent: 'space-between', marginTop: 22 }}>
            <StatTile size={tileSize} material="pink" icon={<Activity size={26} strokeWidth={1.8} color="#FFFFFF" />} label="Đã chặn" value={String(blockedCount)} />
            <StatTile size={tileSize} material="teal" icon={<Globe size={26} strokeWidth={1.8} color="#FFFFFF" />} label="Domain lạ" value={String(distinct)} />
            <StatTile size={tileSize} material="blue" icon={<Layers size={26} strokeWidth={1.8} color="#FFFFFF" />} label="Rule nạp" value={String(synced)} />
            <StatTile size={tileSize} material="indigo" icon={<SlidersHorizontal size={26} strokeWidth={1.8} color="#FFFFFF" />} label="Trong luật" value={String(domainCount)} />
            <StatTile size={tileSize} material="amber" icon={<Clock3 size={26} strokeWidth={1.8} color="#FFFFFF" />} label="Chặn cuối" value={relative(recent[0]?.at, now)} />
            <StatTile size={tileSize} material="cyan" icon={<Power size={26} strokeWidth={1.8} color="#FFFFFF" />} label="Tunnel" value={status.label} />
          </View>
        </View>

        <PagePeelSheet
          direction="down"
          curveHeight={70}
          rounded={0}
          background={palette.navyInk}
          style={{ marginTop: 34, flex: 1, minHeight: 330 }}
          contentStyle={{ flex: 1 }}
        >
          <ActivityFeed />
        </PagePeelSheet>
      </ScrollView>
    </View>
  );
}
