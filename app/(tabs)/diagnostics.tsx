import { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, Divider, KeyValueRow, SectionTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { DomainMatcher } from '@/lib/domain/matcher';
import { useBlockedStats, useDiagnostics } from '@/lib/query/hooks';
import { getDomainBlocker, getMockInstance } from '@/modules/domain-blocker/src';
import { useDomainStore } from '@/stores/useDomainStore';
import { useVpnStore } from '@/stores/useVpnStore';

/**
 * app/(tabs)/diagnostics.tsx — màn hình gỡ lỗi.
 *
 * VÌ SAO CẦN MỘT MÀN HÌNH RIÊNG CHO VIỆC NÀY:
 *   Với app VPN, "không chặn được" có ít nhất 5 nguyên nhân khác nhau:
 *     chưa cấp quyền / service bị kill / blocklist chưa đồng bộ / tunnel không lên /
 *     trình duyệt dùng DoH nên bỏ qua DNS của hệ thống.
 *   Nếu chỉ có màn hình chính với một nút bật/tắt, người dùng chỉ biết "không chạy"
 *   và không thể tự xử lý. Màn hình này phơi ra đủ dữ kiện để khoanh vùng nguyên nhân.
 *
 * Dữ liệu đọc qua TanStack Query (không qua store) vì đây là dữ liệu chỉ đọc,
 * lấy theo yêu cầu, không cần chia sẻ toàn cục.
 */

export default function DiagnosticsScreen() {
  const diagnostics = useDiagnostics();
  const blockedStats = useBlockedStats();
  const domains = useDomainStore((s) => s.domains);
  const recentBlocked = useVpnStore((s) => s.recentBlocked);
  const machine = useVpnStore((s) => s.machine);
  const syncedRuleCount = useVpnStore((s) => s.syncedRuleCount);
  const isMock = useVpnStore((s) => s.isMock);

  const [probeInput, setProbeInput] = useState('');
  const [probeResult, setProbeResult] = useState<string | null>(null);

  const diag = diagnostics.data;

  /** Chỉ chạy được ở chế độ mock — dùng để thử logic match mà không cần VPN. */
  const runProbe = (): void => {
    const host = probeInput.trim();
    if (host.length === 0) return;

    const mock = getMockInstance();
    if (mock) {
      const result = mock.simulateDnsQuery(host);
      setProbeResult(
        result.blocked
          ? `BỊ CHẶN — khớp rule "${result.matchedRule}"`
          : 'KHÔNG bị chặn — sẽ được chuyển tiếp tới DNS thượng nguồn',
      );
      return;
    }
    // Trên native, bộ lọc nằm trong tiến trình khác nên không gọi trực tiếp được.
    // Ta mô phỏng bằng chính DomainMatcher của JS để kiểm tra tính đúng của rule.
    const local = new DomainMatcher(domains);
    const result = local.match(host);
    setProbeResult(
      result.blocked
        ? `Theo rule ở JS: BỊ CHẶN (khớp "${result.matchedRule}"). Native cũng sẽ chặn nếu đã đồng bộ.`
        : 'Theo rule ở JS: không bị chặn.',
    );
  };

  const ruleCountMatches = diag ? diag.ruleCount === syncedRuleCount : true;

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-4 pb-12 pt-4">
      {isMock ? (
        <View className="mb-4 rounded-xl bg-yellow-900/40 p-3">
          <Text className="text-xs text-yellow-300">
            Đang chạy chế độ mô phỏng. Các chỉ số dưới đây do lớp JS tạo ra, không phải
            trạng thái hệ điều hành thật.
          </Text>
        </View>
      ) : null}

      {/* ------------------------------------------------------- trạng thái */}
      <SectionTitle>Trạng thái</SectionTitle>
      <Card>
        <KeyValueRow label="Nền tảng" value={diag?.platform ?? Platform.OS} />
        <KeyValueRow
          label="Máy trạng thái (JS)"
          value={machine.status}
          tone={machine.status === 'running' ? 'ok' : machine.status === 'error' ? 'danger' : 'default'}
        />
        <KeyValueRow
          label="Native báo"
          value={diag?.status ?? '—'}
          tone={diag?.status === 'running' ? 'ok' : 'default'}
        />
        <KeyValueRow
          label="Quyền VPN"
          value={diag ? (diag.permissionGranted ? 'Đã cấp' : 'Chưa cấp') : '—'}
          tone={diag?.permissionGranted ? 'ok' : 'danger'}
        />
        <KeyValueRow
          label="Service đang chạy"
          value={diag ? yesNo(diag.serviceRunning) : '—'}
          tone={diag?.serviceRunning ? 'ok' : 'warn'}
        />
        <KeyValueRow
          label="Extension đang chạy"
          value={diag ? yesNo(diag.extensionActive) : '—'}
          tone={diag?.extensionActive ? 'ok' : 'warn'}
        />
        <KeyValueRow
          label="Cấu hình tunnel đã cài"
          value={diag ? yesNo(diag.tunnelInstalled) : '—'}
        />
        <KeyValueRow
          label="Miễn tối ưu pin"
          value={diag ? yesNo(diag.ignoringBatteryOptimizations) : '—'}
          tone={diag?.ignoringBatteryOptimizations ? 'ok' : 'warn'}
        />
        <KeyValueRow
          label="Thời gian chạy"
          value={diag?.uptimeMs !== undefined ? formatDuration(diag.uptimeMs) : '—'}
        />
      </Card>

      <Divider label="Đồng bộ blocklist" />

      {/* ------------------------------------------------------- đồng bộ */}
      <Card>
        <KeyValueRow label="Rule trong JS" value={String(domains.length)} />
        <KeyValueRow
          label="Rule native đang giữ"
          value={diag ? String(diag.ruleCount) : '—'}
          tone={ruleCountMatches ? 'ok' : 'danger'}
        />
        <KeyValueRow label="Số rule đã đẩy" value={String(syncedRuleCount)} />
        <KeyValueRow label="Nguồn blocklist" value={diag?.blocklistSource ?? '—'} />
        <KeyValueRow label="DNS thượng nguồn" value={diag?.dnsUpstreams.join(', ') ?? '—'} />
        <KeyValueRow label="Tổng lần chặn" value={diag ? String(diag.blockedCount) : '—'} />

        {!ruleCountMatches ? (
          <View className="mt-3 rounded-xl bg-danger-soft p-3">
            <Text className="text-xs text-red-300">
              Số rule hai bên KHÁC NHAU. Bấm "Đồng bộ lại" bên dưới; nếu vẫn lệch, hãy tắt
              rồi bật lại VPN.
            </Text>
          </View>
        ) : null}

        <View className="mt-3 flex-row gap-2">
          <Button
            label="Đồng bộ lại"
            variant="secondary"
            onPress={() => {
              void useVpnStore.getState().syncBlocklist();
              void diagnostics.refetch();
            }}
          />
          <Button
            label="Làm mới"
            variant="ghost"
            onPress={() => {
              void diagnostics.refetch();
              void blockedStats.refetch();
            }}
          />
        </View>
      </Card>

      <Divider label="Thử truy vấn DNS" />

      {/* -------------------------------------------------------- probe */}
      <Card>
        <Text className="mb-3 text-sm text-muted">
          Nhập một hostname để kiểm tra nó có nằm trong danh sách chặn hay không.
        </Text>
        <Input
          placeholder="www.facebook.com"
          value={probeInput}
          onChangeText={setProbeInput}
          onSubmitEditing={runProbe}
          autoCapitalize="none"
          rightSlot={<Button label="Thử" size="sm" onPress={runProbe} />}
        />
        {probeResult ? (
          <View className="mt-3 rounded-xl bg-surface p-3">
            <Text className="text-xs text-white">{probeResult}</Text>
          </View>
        ) : null}
      </Card>

      <Divider label="Sự kiện chặn gần đây" />

      {/* ---------------------------------------------------- recent feed */}
      <Card>
        {recentBlocked.length === 0 ? (
          <Text className="text-sm text-muted">
            Chưa có sự kiện nào trong phiên này. Mở trình duyệt và truy cập một domain đã
            chặn để thấy log.
          </Text>
        ) : (
          recentBlocked.slice(0, 15).map((event, index) => (
            <View
              key={`${event.at}-${event.domain}-${index}`}
              className="flex-row items-center justify-between border-b border-surface-border py-2"
            >
              <View className="flex-1">
                <Text className="text-sm text-white" numberOfLines={1}>
                  {event.domain}
                </Text>
                <Text className="text-xs text-muted">
                  {new Date(event.at).toLocaleTimeString()} · khớp {event.matchedRule}
                </Text>
              </View>
              <Badge label={event.kind === 'wildcard' ? 'wildcard' : 'exact'} tone="info" />
            </View>
          ))
        )}
      </Card>

      {blockedStats.data && Object.keys(blockedStats.data).length > 0 ? (
        <>
          <Divider label="Top domain bị chặn" />
          <Card>
            {Object.entries(blockedStats.data)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 10)
              .map(([domain, count]) => (
                <KeyValueRow key={domain} label={domain} value={`${count} lần`} />
              ))}
          </Card>
        </>
      ) : null}

      <Divider label="Khắc phục sự cố" />

      <Card>
        <Text className="text-sm text-white">Bật rồi mà vẫn vào được website?</Text>
        <Text className="mt-2 text-xs text-muted">
          Nguyên nhân phổ biến nhất là trình duyệt đang bật DNS-over-HTTPS (DoH). Khi đó
          truy vấn DNS không đi qua hệ điều hành nên VPN cục bộ không thấy được. Cách xử lý:
          tắt "Secure DNS" trong Chrome (Cài đặt → Quyền riêng tư → Dùng DNS bảo mật), hoặc
          chuyển sang chặn ở tầng IP/SNI (nằm ngoài phạm vi v1).
        </Text>
      </Card>
    </ScrollView>
  );
}

function yesNo(value: boolean): string {
  return value ? 'Có' : 'Không';
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}
