/**
 * components/FeedRow.tsx — một truy vấn DNS bị chặn, hiển thị từ native event.
 * Nhãn "khớp chính xác / suy diễn" lấy từ `payload.kind` — dữ liệu thật.
 */
import { Text, View } from 'react-native';
import { CircleX } from 'lucide-react-native';

import { palette, tabular, type } from '@/lib/design/tokens';
import type { BlockedEventPayload } from '@/modules/domain-blocker/src/types';

function relativeTime(at: number, now: number): string {
  const sec = Math.max(0, Math.round((now - at) / 1000));
  if (sec < 5) return 'vừa xong';
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}p`;
  const hour = Math.floor(min / 60);
  return `${hour}h`;
}

export function FeedRow({ event, now }: { event: BlockedEventPayload; now: number }) {
  const wildcard = event.kind === 'wildcard';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 8 }}>
      <View
        style={{
          width: 27,
          height: 27,
          borderRadius: 9,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'rgba(255,255,255,0.08)',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.12)',
        }}
      >
        <CircleX size={14} strokeWidth={2} color={wildcard ? palette.pink : palette.amber} />
      </View>
      <Text numberOfLines={1} ellipsizeMode="middle" style={[type.body, { flex: 1, color: 'rgba(255,255,255,0.86)' }]}>
        {event.domain}
      </Text>
      <View style={{ paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, backgroundColor: wildcard ? 'rgba(255,92,138,0.16)' : 'rgba(255,176,32,0.14)' }}>
        <Text style={[type.micro, { fontSize: 10, color: wildcard ? '#FFA9C1' : '#FFC86B' }]}>
          {wildcard ? 'suy diễn' : 'chính xác'}
        </Text>
      </View>
      <Text style={[type.micro, { fontSize: 10, color: 'rgba(255,255,255,0.42)', minWidth: 44, textAlign: 'right', ...tabular }]}>
        {relativeTime(event.at, now)}
      </Text>
    </View>
  );
}
