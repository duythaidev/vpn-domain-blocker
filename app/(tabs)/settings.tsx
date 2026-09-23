import { useState } from 'react';
import { Alert, Linking, Platform, ScrollView, Text, View } from 'react-native';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, Divider, SectionTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { RadioGroup, SwitchRow } from '@/components/ui/SwitchRow';
import { isValidIpv4, useSettingsStore } from '@/stores/useSettingsStore';
import { useDomainStore } from '@/stores/useDomainStore';
import { useVpnStore } from '@/stores/useVpnStore';
import { wipeLocalData } from '@/lib/storage/mmkv';
import { getDomainBlocker } from '@/modules/domain-blocker/src';
import type { BlockResponseMode } from '@/modules/domain-blocker/src/types';

/**
 * app/(tabs)/settings.tsx — cài đặt.
 *
 * NGUYÊN TẮC: mọi thay đổi ở đây KHÔNG gọi native trực tiếp. Store đổi -> subscriber
 * trong `lib/sync` gộp và đẩy xuống native. Nhờ vậy kéo thanh trượt liên tục
 * không tạo ra hàng chục lệnh native.
 */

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
    Alert.alert(
      'Xoá toàn bộ dữ liệu cục bộ',
      'Xoá danh sách chặn và mọi cài đặt. Không thể hoàn tác.',
      [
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
      ],
    );
  };

  const openSystemVpnSettings = (): void => {
    const url = Platform.OS === 'android' ? 'android.settings.VPN_SETTINGS' : 'app-settings:';
    void Linking.openURL(url).catch(() => {
      Alert.alert('Không mở được', 'Hãy vào Cài đặt của hệ thống để kiểm tra quyền VPN.');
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
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-4 pb-12 pt-4">
      {/* ---------------------------------------------------------- cách chặn */}
      <SectionTitle>Cách chặn</SectionTitle>
      <Card>
        <RadioGroup<BlockResponseMode>
          value={settings.blockResponseMode}
          onChange={settings.setBlockResponseMode}
          options={[
            {
              value: 'sinkhole',
              label: 'Trả về địa chỉ rỗng (khuyến nghị)',
              description:
                'DNS trả A = 0.0.0.0. Trình duyệt báo lỗi kết nối ngay lập tức, dễ nhận biết.',
            },
            {
              value: 'nxdomain',
              label: 'Trả về NXDOMAIN',
              description:
                'Giống như domain không tồn tại. Sạch hơn về mặt DNS nhưng một số hệ thống cache lâu.',
            },
          ]}
        />
      </Card>

      <Divider label="DNS thượng nguồn" />

      {/* ------------------------------------------------------------ DNS */}
      <Card>
        <Text className="mb-2 text-sm text-muted">
          Truy vấn không bị chặn sẽ được chuyển tiếp tới các DNS này. Đổi sang DNS nội bộ
          của mạng nếu bạn dùng mạng công ty.
        </Text>

        <View className="mb-3 flex-row flex-wrap gap-2">
          {settings.upstreamDns.map((dns) => (
            <View
              key={dns}
              className="flex-row items-center gap-2 rounded-lg border border-surface-border bg-surface px-3 py-2"
            >
              <Text className="text-sm text-white">{dns}</Text>
              <Text
                accessibilityRole="button"
                accessibilityLabel={`Xoá DNS ${dns}`}
                onPress={() =>
                  settings.setUpstreamDns(settings.upstreamDns.filter((d) => d !== dns))
                }
                className="text-sm font-bold text-danger"
              >
                ×
              </Text>
            </View>
          ))}
        </View>

        <Input
          placeholder="1.1.1.1"
          value={dnsDraft}
          onChangeText={(text) => {
            setDnsDraft(text);
            if (dnsError) setDnsError(null);
          }}
          onSubmitEditing={addDns}
          error={dnsError}
          keyboardType="numbers-and-punctuation"
          rightSlot={<Button label="Thêm" size="sm" onPress={addDns} />}
        />
      </Card>

      <Divider label="Hệ thống" />

      {/* ------------------------------------------------------- hệ thống */}
      <Card>
        <SwitchRow
          label="Tự bật lại sau khi khởi động máy"
          description="Cần quyền RECEIVE_BOOT_COMPLETED. Chỉ hoạt động khi VPN đang bật lúc tắt máy."
          value={settings.autoStartOnBoot}
          onValueChange={settings.setAutoStartOnBoot}
          disabled={Platform.OS !== 'android'}
        />

        <Divider />

        <SwitchRow
          label="Lưu log domain đã chặn"
          description="Tắt để tăng riêng tư: ứng dụng sẽ không giữ lại lịch sử domain bạn truy cập."
          value={settings.logBlockedEvents}
          onValueChange={settings.setLogBlockedEvents}
        />

        <Divider />

        <View className="gap-2">
          <Button
            label="Mở cài đặt VPN của hệ thống"
            variant="secondary"
            onPress={openSystemVpnSettings}
          />
          {Platform.OS === 'android' ? (
            <Button
              label="Xin miễn tối ưu pin"
              variant="secondary"
              onPress={() => {
                void requestBatteryExemption();
              }}
            />
          ) : null}
        </View>
      </Card>

      <Divider label="Dữ liệu" />

      {/* ---------------------------------------------------------- dữ liệu */}
      <Card>
        <View className="gap-2">
          <Button
            label={`Xoá danh sách chặn (${domains.length})`}
            variant="danger"
            onPress={confirmClearDomains}
            disabled={domains.length === 0}
          />
          <Button
            label="Đặt lại bộ đếm chặn"
            variant="secondary"
            onPress={() => {
              void resetBlockedCount();
            }}
          />
          <Button label="Xoá toàn bộ dữ liệu cục bộ" variant="danger" onPress={confirmWipe} />
        </View>
      </Card>

      <Divider label="Về ứng dụng" />

      <Card>
        <View className="flex-row items-center justify-between">
          <Text className="text-sm text-muted">Phiên bản</Text>
          <Text className="text-sm text-white">1.0.0</Text>
        </View>
        <View className="mt-2 flex-row items-center justify-between">
          <Text className="text-sm text-muted">Chế độ</Text>
          {isMock ? (
            <Badge label="Mô phỏng" tone="warn" />
          ) : (
            <Badge label="Native" tone="ok" />
          )}
        </View>
        <View className="mt-2 flex-row items-center justify-between">
          <Text className="text-sm text-muted">Trạng thái VPN</Text>
          <Text className="text-sm text-white">{status}</Text>
        </View>
        <Text className="mt-4 text-xs text-muted">
          Ứng dụng chạy VPN cục bộ (local VPN) để lọc DNS. Dữ liệu không rời khỏi thiết bị
          và không có máy chủ nào ở giữa.
        </Text>
      </Card>
    </ScrollView>
  );
}
