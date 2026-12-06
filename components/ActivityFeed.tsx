/**
 * components/ActivityFeed.tsx — feed sự kiện DNS bị chặn + bộ lọc thời gian thật.
 *
 * Bản mock có rail "15 AUG / 14 THU…" nhưng app chỉ giữ 50 sự kiện gần nhất trong
 * phiên. Thay vì bịa lịch sử nhiều ngày, rail ở đây là 5 cửa sổ thời gian tính
 * được từ `payload.at` — dữ liệu có thật.
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { FeedRow } from './FeedRow';
import { palette, type } from '@/lib/design/tokens';
import { useVpnStore } from '@/stores/useVpnStore';

type WindowKey = 'all' | '1m' | '5m' | '1h' | 'today';

const WINDOWS: { key: WindowKey; label: string; ms: number }[] = [
  { key: 'all', label: 'Tất cả', ms: Number.POSITIVE_INFINITY },
  { key: '1m', label: '1′', ms: 60_000 },
  { key: '5m', label: '5′', ms: 300_000 },
  { key: '1h', label: '1h', ms: 3_600_000 },
  { key: 'today', label: 'Hôm nay', ms: -1 },
];

export function ActivityFeed() {
  const events = useVpnStore((s) => s.recentBlocked);
  const [windowKey, setWindowKey] = useState<WindowKey>('all');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const startOfToday = useMemo(() => {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }, [now]);

  const filtered = useMemo(() => {
    const win = WINDOWS.find((w) => w.key === windowKey) ?? WINDOWS[0] ?? { key: 'all' as const, label: 'Tất cả', ms: Number.POSITIVE_INFINITY };
    const since = win.ms === -1 ? startOfToday : now - win.ms;
    return events.filter((e) => e.at >= since);
  }, [events, windowKey, now, startOfToday]);

  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {WINDOWS.map((w) => {
          const selected = w.key === windowKey;
          return (
            <Pressable
              key={w.key}
              accessibilityRole="button"
              accessibilityLabel={`Lọc ${w.label}`}
              accessibilityState={{ selected }}
              onPress={() => setWindowKey(w.key)}
              style={{
                height: 60,
                minWidth: 68,
                paddingHorizontal: 12,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: selected ? '#6C7BFF' : 'rgba(255,255,255,0.055)',
                borderWidth: 1,
                borderColor: selected ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.09)',
              }}
            >
              <Text style={[type.chip, { color: '#FFFFFF', opacity: selected ? 1 : 0.72 }]}>
                {w.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={{ marginTop: 14 }}>
        {filtered.length === 0 ? (
          <View style={{ paddingVertical: 34, alignItems: 'center' }}>
            <Text style={[type.headline, { color: 'rgba(255,255,255,0.82)', textAlign: 'center' }]}>Chưa có truy vấn bị chặn</Text>
            <Text style={[type.caption, { color: 'rgba(255,255,255,0.42)', textAlign: 'center', marginTop: 8, lineHeight: 19 }]}>
              Khi tunnel chạy và có domain trong blocklist, sự kiện sẽ hiện ở đây ngay lập tức.
            </Text>
          </View>
        ) : (
          filtered.slice(0, 30).map((event) => <FeedRow key={`${event.domain}-${event.at}`} event={event} now={now} />)
        )}
      </View>
    </View>
  );
}

export const ACTIVITY_EMPTY_TINT = palette.navyInk;
