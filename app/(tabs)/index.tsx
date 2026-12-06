import { useMemo, useRef, useState } from 'react';
import { FlatList, Text, View, type TextInput } from 'react-native';
import { StatusBar } from 'expo-status-bar';

import { AddDomainForm } from '@/components/AddDomainForm';
import { DomainListItem } from '@/components/DomainListItem';
import { Card, Divider, SectionTitle } from '@/components/ui/Card';
import { HeroHeader, CURVE_HEIGHT, HERO_HEIGHT } from '@/components/HeroHeader';
import { MenuSheet } from '@/components/MenuSheet';
import { ProtectionCard } from '@/components/ProtectionCard';
import { QuickActions } from '@/components/QuickActions';
import { PagePeelCurve } from '@/components/ui/PagePeelSheet';
import { palette, tabular, type } from '@/lib/design/tokens';
import { describeStatus } from '@/lib/vpn/stateMachine';
import { useDomainStore } from '@/stores/useDomainStore';
import { useVpnStore } from '@/stores/useVpnStore';

/**
 * app/(tabs)/index.tsx — màn Chặn theo ngôn ngữ Tide.
 *
 * Hero cố định (không cuộn) để thanh status bar sáng luôn nằm trên nền tối.
 * PagePeelCurve là overlay tĩnh nối hero với tấm sáng của danh sách.
 * FlatList bắt đầu ngay dưới hero — virtualization của danh sách domain không đổi.
 */
export default function HomeScreen() {
  const domains = useDomainStore((s) => s.domains);
  const machine = useVpnStore((s) => s.machine);
  const [menuVisible, setMenuVisible] = useState(false);
  const inputRef = useRef<TextInput>(null);

  const sorted = useMemo(
    () => [...domains].sort((a, b) => a.localeCompare(b, 'en')),
    [domains],
  );

  const status = describeStatus(machine);

  return (
    <View style={{ flex: 1, backgroundColor: palette.navyDeep }}>
      <StatusBar style="light" />

      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: HERO_HEIGHT }}>
        <HeroHeader statusLabel={`DNS cục bộ · ${status.label}`} onMenu={() => setMenuVisible(true)}>
          <ProtectionCard />
        </HeroHeader>
      </View>

      <View style={{ position: 'absolute', top: HERO_HEIGHT - CURVE_HEIGHT, left: 0, right: 0 }}>
        <PagePeelCurve curveHeight={CURVE_HEIGHT} />
      </View>

      <FlatList
        data={sorted}
        keyExtractor={(item) => item}
        style={{ marginTop: HERO_HEIGHT }}
        contentContainerStyle={{ backgroundColor: palette.paper, paddingBottom: 132, flexGrow: 1 }}
        renderItem={({ item }) => (
          <View style={{ marginHorizontal: 20, marginBottom: 8 }}>
            <DomainListItem domain={item} />
          </View>
        )}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View>
            <QuickActions inputRef={inputRef} onMenu={() => setMenuVisible(true)} />
            <Divider />
            <View style={{ paddingHorizontal: 22 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
                <SectionTitle>Danh sách chặn</SectionTitle>
                <Text style={[type.micro, { color: palette.inkSoft, ...tabular }]}>{sorted.length} rule</Text>
              </View>
              <Card>
                <AddDomainForm inputRef={inputRef} />
              </Card>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={{ marginHorizontal: 24, marginTop: 12, padding: 24, alignItems: 'center', borderRadius: 20, backgroundColor: palette.surface }}>
            <Text style={[type.headline, { color: palette.ink, textAlign: 'center' }]}>Chưa chặn domain nào</Text>
            <Text style={[type.caption, { color: palette.inkSoft, textAlign: 'center', marginTop: 8, lineHeight: 19 }]}>
              Thêm domain ở ô phía trên, rồi bật chặn. Mọi truy vấn DNS tới domain đó sẽ bị trả về địa chỉ rỗng.
            </Text>
          </View>
        }
        initialNumToRender={20}
        windowSize={7}
      />

      <MenuSheet visible={menuVisible} onClose={() => setMenuVisible(false)} />
    </View>
  );
}
