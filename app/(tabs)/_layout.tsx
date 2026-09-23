import { Text } from 'react-native';
import { Tabs } from 'expo-router';

import { VpnStatusPill } from '@/components/VpnToggleButton';

/**
 * app/(tabs)/_layout.tsx — thanh điều hướng dưới.
 *
 * 3 tab thay vì 2 như kế hoạch ban đầu: thêm "Chẩn đoán".
 * Lý do: với app VPN, khi việc chặn không hoạt động thì người dùng (và cả lập trình viên)
 * cần thấy ngay quyền đã cấp chưa, native có đang chạy không, blocklist đã đồng bộ chưa.
 * Giấu nó trong Settings sẽ khiến việc gỡ lỗi chậm hơn nhiều.
 *
 * Icon: dùng emoji để không phải thêm thư viện icon (đánh đổi: trông kém "native" hơn
 * so với bộ icon vector; có thể thay bằng @expo/vector-icons ở v2).
 */

function TabIcon({ emoji, focused }: { emoji: string; focused: boolean }) {
  return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{emoji}</Text>;
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: '#0F1115' },
        headerTintColor: '#FFFFFF',
        tabBarStyle: {
          backgroundColor: '#171A21',
          borderTopColor: '#252A34',
        },
        tabBarActiveTintColor: '#3B82F6',
        tabBarInactiveTintColor: '#8B93A7',
        sceneStyle: { backgroundColor: '#0F1115' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Chặn',
          tabBarIcon: ({ focused }) => <TabIcon emoji="🛡️" focused={focused} />,
          headerRight: () => <VpnStatusPill />,
        }}
      />
      <Tabs.Screen
        name="diagnostics"
        options={{
          title: 'Chẩn đoán',
          tabBarIcon: ({ focused }) => <TabIcon emoji="🩺" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Cài đặt',
          tabBarIcon: ({ focused }) => <TabIcon emoji="⚙️" focused={focused} />,
        }}
      />
    </Tabs>
  );
}
