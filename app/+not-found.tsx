import { Link, Stack } from 'expo-router';
import { Text, View } from 'react-native';

import { ElevationStack } from '@/components/ui/ElevationStack';
import { palette, radius, type } from '@/lib/design/tokens';

/** Màn hình dự phòng khi deep link trỏ tới route không tồn tại. */
export default function NotFoundScreen() {
  return (
    <View style={{ flex: 1, backgroundColor: palette.canvasBottom }}>
      <Stack.Screen options={{ title: 'Không tìm thấy' }} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
        <ElevationStack level="lg" rounded={radius.lg}>
          <View style={{ padding: 28, alignItems: 'center' }}>
            <Text style={[type.title, { color: palette.ink, textAlign: 'center' }]}>Màn hình này không tồn tại</Text>
            <Link href="/" style={{ marginTop: 18, borderRadius: radius.pill, backgroundColor: palette.blue, paddingHorizontal: 20, paddingVertical: 12 }}>
              <Text style={[type.body, { color: '#FFFFFF', fontWeight: '600' }]}>Về màn hình chính</Text>
            </Link>
          </View>
        </ElevationStack>
      </View>
    </View>
  );
}
