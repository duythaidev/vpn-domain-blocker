import { Link, Stack } from 'expo-router';
import { Text, View } from 'react-native';

/** Màn hình dự phòng khi deep link trỏ tới route không tồn tại. */
export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Không tìm thấy' }} />
      <View className="flex-1 items-center justify-center bg-surface px-6">
        <Text className="text-lg font-semibold text-white">Màn hình này không tồn tại</Text>
        <Link href="/" className="mt-4 rounded-xl bg-accent px-4 py-3">
          <Text className="font-semibold text-white">Về màn hình chính</Text>
        </Link>
      </View>
    </>
  );
}
