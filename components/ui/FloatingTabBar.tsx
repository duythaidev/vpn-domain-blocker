import { Pressable, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { Activity, Power, ShieldCheck } from 'lucide-react-native';

import { Orb } from './Orb';
import { palette, radius, type, withAlpha } from '@/lib/design/tokens';
import { useDomainStore } from '@/stores/useDomainStore';
import { useVpnStore } from '@/stores/useVpnStore';

type TabState = { index: number; routes: { name: string }[] };
type TabNavigation = { navigate: (name: string) => void };
export interface FloatingTabBarProps {
  state: TabState;
  navigation: TabNavigation;
}

/**
 * Thanh điều hướng nổi: Chặn | orb | Hoạt động.
 * Orb là nơi DUY NHẤT gọi toggle() từ thanh điều hướng.
 */
export function FloatingTabBar({ state, navigation }: FloatingTabBarProps) {
  const activeName = state.routes[state.index]?.name ?? 'index';
  const machine = useVpnStore((s) => s.machine);
  const domainCount = useDomainStore((s) => s.domains.length);
  const blockedCount = useVpnStore((s) => s.blockedCount);
  const toggle = useVpnStore((s) => s.toggle);
  const active = machine.status === 'running';
  const busy = machine.status === 'starting' || machine.status === 'stopping';

  const tab = (name: string, label: string, Icon: typeof ShieldCheck) => {
    const focused = activeName === name;
    return (
      <Pressable
        key={name}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={label}
        onPress={() => {
          void Haptics.selectionAsync();
          navigation.navigate(name);
        }}
        style={{ alignItems: 'center', justifyContent: 'center', width: 78, height: 54, gap: 3 }}
      >
        <Icon size={21} strokeWidth={1.8} color={focused ? palette.blue : palette.inkSoft} />
        <Text style={[type.micro, { color: focused ? palette.blue : palette.inkSoft }]}>{label}</Text>
      </Pressable>
    );
  };

  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 104,
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingBottom: 16,
        pointerEvents: 'box-none',
      }}
    >
      <View
        style={{
          width: 316,
          height: 66,
          borderRadius: radius.pill,
          shadowColor: palette.ink,
          shadowOpacity: 0.16,
          shadowOffset: { width: 0, height: 12 },
          shadowRadius: 30,
          elevation: 18,
        }}
      >
        <BlurView
          intensity={70}
          tint="light"
          style={{
            flex: 1,
            borderRadius: radius.pill,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.9)',
            backgroundColor: withAlpha('#FFFFFF', 0.82),
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
          }}
        >
          {tab('index', 'Chặn', ShieldCheck)}
          <View style={{ width: 78 }} />
          {tab('activity', 'Hoạt động', Activity)}
        </BlurView>
      </View>

      <View style={{ position: 'absolute', bottom: 22 }}>
        <Orb
          active={active}
          busy={busy}
          label={active ? 'Tắt VPN chặn domain' : 'Bật VPN chặn domain'}
          pulseKey={blockedCount}
          icon={<Power size={24} strokeWidth={2} color={active ? '#FFFFFF' : palette.blue} />}
          onPress={() => {
            if (busy || (domainCount === 0 && !active)) return;
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            void toggle();
          }}
        />
      </View>
    </View>
  );
}
