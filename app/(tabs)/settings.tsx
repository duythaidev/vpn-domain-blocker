import { useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Server, Settings2, ShieldCheck } from 'lucide-react-native';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, Divider, KeyValueRow, SectionTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ElevationWell } from '@/components/ui/ElevationStack';
import { RadioGroup, SwitchRow } from '@/components/ui/SwitchRow';
import { palette, radius, type, withAlpha } from '@/lib/design/tokens';
import { wipeLocalData } from '@/lib/storage/mmkv';
import { getDomainBlocker } from '@/modules/domain-blocker/src';
import type { BlockResponseMode } from '@/modules/domain-blocker/src/types';
import { useDomainStore } from '@/stores/useDomainStore';
import { useSettingsStore, isValidIpv4 } from '@/stores/useSettingsStore';
import { useVpnStore } from '@/stores/useVpnStore';

/** Màn hình cài đặt — logic không đổi, bề mặt được làm lại hoàn toàn. */
export default function SettingsScreen() {
  const settings = useSettingsStore();
  const domains = useDomainStore((s) => s.domains);
  const clearAll = useDomainStore((s) => s.clearAll);
  const isMock = useVpnStore((s) => s.isMock);
  const status = useVpnStore((s) => s.machine.status);
  const resetBlockedCount = useVpnStore((s) => s.resetBlockedCount);

  const [dnsDraft, setDnsDraft] = useState('');
  const [dnsError, setDnsError] = useState<string | null>(null);

  const addDns = (): void => {
    const value = dnsDraft.trim();
    if (!isValidIpv4(value)) {
      setDnsError('Địa chỉ IPv4 không hợp lệ, ví dụ 1.1.1.1');
      return;
    }
    if (settings.upstreamDns.includes(value)) {
      setDnsError('DNS này đã có trong danh sách.');
      return;
    }
    if (settings.upstreamDns.length >= 3) {
      setDnsError('Chỉ nên dùng tối đa 3 DNS để tránh chậm khi mạng lỗi.');
      return;
    }
    setDnsError(null);
    settings.setUpstreamDns([...settings.upstreamDns, value]);
    setDnsDraft('');
  };

  const confirmClearDomains = (): void => {
    Alert.alert(
      'Xoá toàn bộ danh sách',
      `Sẽ xoá ${domains.length} domain. VPN vẫn bật nhưng không chặn gì cho tới khi bạn thêm lại.`,
      [
        { text: 'Huỷ', style: 'cancel' },
        { text: 'Xoá hết', style: 'destructive', onPress: () => clearAll() },
      ],
    );
  };

  const confirmWipe = (): void => {
    Alert.alert('Xoá toàn bộ dữ liệu cục bộ', 'Xoá danh sách chặn và mọi cài đặt. Không thể hoàn tác.', [
      { text: 'Huỷ', style: 'cancel' },
      {
        text: 'Xoá tất cả',
        style: 'destructive',
        onPress: () => {
          wipeLocalData();
          clearAll();
          settings.resetToDefaults();
        },
      },
    ]);
  };

  const openSystemVpnSettings = (): void => {
    const url = Platform.OS === 'android' ? 'android.settings.VPN_SETTINGS' : 'app-settings:';
    void Linking.openURL(url).catch(() => {
      Alert.alert('Không mở được', 'Hãy vào Cài đặt hệ thống để kiểm tra quyền VPN.');
    });
  };

  const requestBatteryExemption = async (): Promise<void> => {
    const client = getDomainBlocker();
    const already = await client.isIgnoringBatteryOptimizations();
    if (already) {
      Alert.alert('Đã tối ưu', 'Ứng dụng đã được miễn tối ưu pin.');
      return;
    }
    await client.requestIgnoreBatteryOptimizations();
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvasBottom }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 132, paddingTop: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(palette.blue, 0.12) }}>
            <Settings2 size={22} strokeWidth={1.7} color={palette.blue} />
          </View>
          <View>
            <Text style={[type.caption, { color: palette.inkSoft }]}>Điều chỉnh cách bảo vệ</Text>
            <Text style={[type.title, { color: palette.ink }]}>Cài đặt</Text>
          </View>
        </View>

        <SectionTitle>Cách chặn</SectionTitle>
        <Card>
          <RadioGroup<BlockResponseMode>
            value={settings.blockResponseMode}
            onChange={settings.setBlockResponseMode}
            options={[
              {
                value: 'sinkhole',
                label: 'Trả về địa chỉ rỗng (khuyến nghị)',
                description: 'DNS trả A = 0.0.0.0. Trình duyệt báo lỗi ngay lập tức, dễ nhận biết.',
              },
              {
                value: 'nxdomain',
                label: 'Trả về NXDOMAIN',
                description: 'Giống như domain không tồn tại. Sạch hơn nhưng một số hệ thống cache lâu.',
              },
            ]}
          />
        </Card>

        <Divider label="DNS thượng nguồn" />
        <Card>
          <Text style={[type.body, { color: palette.inkSoft, marginBottom: 12 }]}>
            Truy vấn không bị chặn sẽ chuyển tiếp tới các DNS này. Đổi sang DNS nội bộ nếu bạn dùng mạng công ty.
          </Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {settings.upstreamDns.map((dns) => (
              <ElevationWell key={dns} rounded={radius.sm} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, paddingVertical: 8 }}>
                <Server size={14} strokeWidth={1.8} color={palette.blue} />
                <Text style={[type.body, { color: palette.ink }]}>{dns}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Xoá DNS ${dns}`}
                  onPress={() => settings.setUpstreamDns(settings.upstreamDns.filter((d) => d !== dns))}
                  hitSlop={8}
                >
                  <Text style={[type.headline, { color: palette.danger }]}>×</Text>
                </Pressable>
              </ElevationWell>
            ))}
          </View>

          <Input
            placeholder="1.1.1.1"
            value={dnsDraft}
            onChangeText={(text) => { setDnsDraft(text); if (dnsError) setDnsError(null); }}
            onSubmitEditing={addDns}
            error={dnsError}
            keyboardType="numbers-and-punctuation"
            rightSlot={<Button label="Thêm" size="sm" onPress={addDns} />}
          />
        </Card>

        <Divider label="Hệ thống" />
        <Card>
          <SwitchRow
            label="Tự bật lại sau khi khởi động máy"
            description="Cần RECEIVE_BOOT_COMPLETED. Chỉ hoạt động khi VPN đang bật lúc tắt máy."
            value={settings.autoStartOnBoot}
            onValueChange={settings.setAutoStartOnBoot}
            disabled={Platform.OS !== 'android'}
          />
          <Divider />
          <SwitchRow
            label="Lưu log domain đã chặn"
            description="Tắt để tăng riêng tư: app sẽ không giữ lịch sử domain bạn truy cập."
            value={settings.logBlockedEvents}
            onValueChange={settings.setLogBlockedEvents}
          />
          <Divider />
          <View style={{ gap: 8 }}>
            <Button label="Mở cài đặt VPN hệ thống" variant="secondary" onPress={openSystemVpnSettings} />
            {Platform.OS === 'android' ? (
              <Button label="Xin miễn tối ưu pin" variant="secondary" onPress={() => { void requestBatteryExemption(); }} />
            ) : null}
          </View>
        </Card>

        <Divider label="Dữ liệu" />
        <Card>
          <View style={{ gap: 8 }}>
            <Button label={`Xoá danh sách chặn (${domains.length})`} variant="danger" onPress={confirmClearDomains} disabled={domains.length === 0} />
            <Button label="Đặt lại bộ đếm chặn" variant="secondary" onPress={() => { void resetBlockedCount(); }} />
            <Button label="Xoá toàn bộ dữ liệu cục bộ" variant="danger" onPress={confirmWipe} />
          </View>
        </Card>

        <Divider label="Về ứng dụng" />
        <Card>
          <KeyValueRow label="Phiên bản" value="1.0.0" />
          <KeyValueRow label="Chế độ" value={isMock ? 'Mô phỏng' : 'Native'} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 7 }}>
            <Text style={[type.body, { color: palette.inkSoft }]}>Trạng thái VPN</Text>
            <Badge label={status} tone={status === 'running' ? 'ok' : 'neutral'} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 12 }}>
            <ShieldCheck size={16} strokeWidth={1.8} color={palette.ok} />
            <Text style={[type.caption, { color: palette.inkSoft, flex: 1 }]}>
              VPN cục bộ lọc DNS. Dữ liệu không rời khỏi thiết bị và không có máy chủ nào ở giữa.
            </Text>
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}
