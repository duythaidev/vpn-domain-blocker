import { useMemo } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Text, View } from 'react-native';

import { AddDomainForm } from '@/components/AddDomainForm';
import { DomainListItem } from '@/components/DomainListItem';
import { VpnToggleButton } from '@/components/VpnToggleButton';
import { Card, SectionTitle } from '@/components/ui/Card';
import { useDomainStore } from '@/stores/useDomainStore';

/**
 * app/(tabs)/index.tsx — màn hình chính.
 *
 * VÌ SAO DÙNG FlatList + ListHeaderComponent THAY VÌ ScrollView:
 *   Nếu bọc FlatList trong ScrollView, RN sẽ cảnh báo "VirtualizedLists should never be
 *   nested inside plain ScrollViews" và toàn bộ lợi ích của virtualization biến mất
 *   (mọi item đều render dù chưa nhìn thấy). Với danh sách vài trăm domain, điều đó
 *   làm giật cuộn trên máy yếu. `ListHeaderComponent` giữ được 1 vùng cuộn duy nhất.
 *
 * Sắp xếp ở tầng hiển thị (không phải trong store) để đổi cách sắp xếp không cần
 * migrate dữ liệu đã persist.
 */

export default function HomeScreen() {
  const domains = useDomainStore((s) => s.domains);

  const sorted = useMemo(
    () => [...domains].sort((a, b) => a.localeCompare(b, 'en')),
    [domains],
  );

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-surface"
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      <FlatList
        data={sorted}
        keyExtractor={(item) => item}
        renderItem={({ item }) => <DomainListItem domain={item} />}
        contentContainerClassName="px-4 pb-10"
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View className="pt-4">
            <VpnToggleButton />

            <Card className="mt-4">
              <AddDomainForm />
            </Card>

            <View className="mt-6 flex-row items-baseline justify-between">
              <SectionTitle>Danh sách chặn</SectionTitle>
              <Text className="text-xs text-muted">{sorted.length} domain</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View className="items-center rounded-2xl border border-dashed border-surface-border px-6 py-10">
            <Text className="text-center text-base text-white">Chưa chặn domain nào</Text>
            <Text className="mt-2 text-center text-sm text-muted">
              Thêm domain ở ô phía trên, rồi bật chặn. Mọi truy vấn DNS tới domain đó sẽ
              bị trả về địa chỉ rỗng.
            </Text>
          </View>
        }
        // Danh sách chặn thường ngắn (< vài trăm), nhưng vẫn giữ các prop tối ưu
        // để cuộn mượt trên máy yếu.
        initialNumToRender={20}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
      />
    </KeyboardAvoidingView>
  );
}
