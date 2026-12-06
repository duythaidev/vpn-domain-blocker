import { Tabs } from 'expo-router';

import { FloatingTabBar } from '@/components/ui/FloatingTabBar';
import { palette, type } from '@/lib/design/tokens';

/**
 * app/(tabs)/_layout.tsx — thanh điều hướng nổi.
 *
 * Hai tab thật: Chặn / Hoạt động. Orb giữa điều khiển VPN.
 * Cài đặt và Chẩn đoán vẫn là màn hình thật nhưng mở từ MenuSheet, không chiếm tab.
 */
export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar state={props.state} navigation={props.navigation} />}
      screenOptions={{
        headerStyle: { backgroundColor: palette.surface },
        headerTintColor: palette.ink,
        headerTitleStyle: type.headline,
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: palette.canvasTop },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Domain Blocker', headerShown: false }}
      />
      <Tabs.Screen
        name="activity"
        options={{ title: 'Hoạt động', headerShown: false }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: 'Cài đặt', href: null }}
      />
      <Tabs.Screen
        name="diagnostics"
        options={{ title: 'Chẩn đoán', href: null }}
      />
    </Tabs>
  );
}
