import { Alert, Pressable, Text, View } from 'react-native';

import { Badge } from '@/components/ui/Badge';
import { useDomainStore } from '@/stores/useDomainStore';

/**
 * components/DomainListItem.tsx — một dòng trong danh sách chặn.
 *
 * Quyết định UX: xoá domain là hành động KHÔNG hoàn tác được (không có undo ở v1),
 * nên phải hỏi lại. Dùng `Alert.alert` của hệ điều hành thay vì modal tự vẽ:
 *  - rẻ, đã đúng chuẩn accessibility của từng nền tảng
 *  - người dùng quen với nó
 */

export function DomainListItem({ domain }: { domain: string }) {
  const removeDomain = useDomainStore((s) => s.removeDomain);

  const isWildcard = domain.startsWith('*.');

  const confirmRemove = (): void => {
    Alert.alert(
      'Xoá domain',
      `Ngừng chặn "${domain}"?`,
      [
        { text: 'Huỷ', style: 'cancel' },
        {
          text: 'Xoá',
          style: 'destructive',
          onPress: () => {
            removeDomain(domain);
          },
        },
      ],
      { cancelable: true },
    );
  };

  return (
    <View className="flex-row items-center gap-3 border-b border-surface-border py-3">
      <View className="flex-1">
        <Text className="text-base text-white" numberOfLines={1} ellipsizeMode="middle">
          {domain}
        </Text>
        <View className="mt-1 flex-row items-center gap-2">
          <Badge
            label={isWildcard ? 'Chỉ subdomain' : 'Cả subdomain'}
            tone={isWildcard ? 'info' : 'neutral'}
          />
        </View>
      </View>

      <Pressable
        onPress={confirmRemove}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={`Xoá ${domain}`}
        className="rounded-lg border border-surface-border px-3 py-2 active:bg-danger-soft"
      >
        <Text className="text-sm font-medium text-danger">Xoá</Text>
      </Pressable>
    </View>
  );
}
