import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SystemUI from 'expo-system-ui';
import * as Haptics from 'expo-haptics';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';

import { queryClient } from '@/lib/query/client';
import { palette } from '@/lib/design/tokens';
import { startBlocklistSync, type SyncHandle } from '@/lib/sync';
import { useVpnStore } from '@/stores/useVpnStore';

import '../global.css';

/**
 * app/_layout.tsx — gốc của app.
 * Vòng đời native giữ nguyên; chỉ đổi "vỏ": font Inter, nền sáng, chrome trắng.
 */
export default function RootLayout() {
  const syncHandleRef = useRef<SyncHandle | null>(null);

  const [fontsLoaded] = useFonts({
    Inter: Inter_400Regular,
    'Inter Medium': Inter_500Medium,
    'Inter SemiBold': Inter_600SemiBold,
    'Inter Bold': Inter_700Bold,
  });

  const status = useVpnStore((s) => s.machine.status);
  const previousStatus = useRef(status);

  useEffect(() => {
    const before = previousStatus.current;
    previousStatus.current = status;
    // Chỉ báo khi tunnel VỪA xong (starting -> running), không báo lúc reconcile lúc mở app.
    if (before === 'starting' && status === 'running') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }, [status]);

  useEffect(() => {
    void useVpnStore.getState().init();
    void SystemUI.setBackgroundColorAsync(palette.canvasTop);

    syncHandleRef.current = startBlocklistSync();

    const handleAppStateChange = (next: AppStateStatus): void => {
      if (next === 'active') {
        void useVpnStore.getState().refreshStatus();
      } else if (next === 'background') {
        void syncHandleRef.current?.flush();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
      syncHandleRef.current?.dispose();
      syncHandleRef.current = null;
    };
  }, []);

  // Không render cây gốc cho tới khi font xong: nếu không, lần mở đầu tiên
  // chữ sẽ nhảy từ fallback sang Inter ngay trước mắt người dùng.
  if (!fontsLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="dark" />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: '#FFFFFF' },
              headerTintColor: palette.ink,
              headerShadowVisible: false,
              contentStyle: { backgroundColor: palette.canvasTop },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="+not-found" options={{ title: 'Không tìm thấy' }} />
          </Stack>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
