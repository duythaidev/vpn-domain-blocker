import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { queryClient } from '@/lib/query/client';
import { startBlocklistSync, type SyncHandle } from '@/lib/sync';
import { useVpnStore } from '@/stores/useVpnStore';

import '../global.css';

/**
 * app/_layout.tsx — gốc của app.
 *
 * TRÁCH NHIỆM (và giới hạn của nó):
 *  1. Bọc các Provider toàn cục (SafeArea, Gesture, Query).
 *  2. Chạy các tác vụ khởi động đúng MỘT lần: đăng ký listener native,
 *     reconcile trạng thái, bật đồng bộ blocklist.
 *  3. Đồng bộ lại khi app quay lại foreground — vì trong lúc ở background,
 *     hệ điều hành có thể đã kill VPN service mà JS không hề biết.
 *
 * KHÔNG đặt logic nghiệp vụ ở đây. Layout chỉ lo vòng đời.
 */

export default function RootLayout() {
  const syncHandleRef = useRef<SyncHandle | null>(null);

  useEffect(() => {
    // Khởi tạo store: đăng ký listener + hỏi native trạng thái thật.
    void useVpnStore.getState().init();

    // Bắt đầu đồng bộ JS -> native (debounce bên trong).
    syncHandleRef.current = startBlocklistSync();

    const handleAppStateChange = (next: AppStateStatus): void => {
      if (next === 'active') {
        // Quay lại app: hỏi lại native thay vì tin vào state cũ.
        void useVpnStore.getState().refreshStatus();
      } else if (next === 'background') {
        // Sắp bị đẩy xuống nền: đẩy nốt thay đổi đang chờ, tránh mất dữ liệu
        // nếu tiến trình bị kill ngay sau đó.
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

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: '#0F1115' },
              headerTintColor: '#FFFFFF',
              contentStyle: { backgroundColor: '#0F1115' },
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
