import { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { Activity, Radar, RefreshCw, TriangleAlert } from 'lucide-react-native';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, Divider, KeyValueRow, SectionTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ElevationStack, ElevationWell } from '@/components/ui/ElevationStack';
import { palette, radius, type, withAlpha } from '@/lib/design/tokens';
import { DomainMatcher } from '@/lib/domain/matcher';
import { useBlockedStats, useDiagnostics } from '@/lib/query/hooks';
import { getDomainBlocker, getMockInstance } from '@/modules/domain-blocker/src';
import { useDomainStore } from '@/stores/useDomainStore';
import { useVpnStore } from '@/stores/useVpnStore';

/** Màn hình chẩn đoán: logic giữ nguyên, chỉ đổi lớp bề mặt. */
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
    <View style={{ flex: 1, backgroundColor: palette.canvasBottom }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 132, paddingTop: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: withAlpha(palette.blue, 0.12) }}>
            <Radar size={22} strokeWidth={1.7} color={palette.blue} />
          </View>
          <View>
            <Text style={[type.caption, { color: palette.inkSoft }]}>Nhìn vào bên trong</Text>
            <Text style={[type.title, { color: palette.ink }]}>Chẩn đoán</Text>
          </View>
        </View>

        {isMock ? (
          <ElevationWell rounded={radius.sm} style={{ marginBottom: 14, padding: 12, flexDirection: 'row', gap: 9, backgroundColor: palette.warnPale }}>
            <TriangleAlert size={16} color={palette.warn} />
            <Text style={[type.caption, { color: palette.inkSoft, flex: 1 }]}>
              Chế độ mô phỏng — chỉ số do lớp JS tạo ra, không phải trạng thái hệ điều hành thật.
            </Text>
          </ElevationWell>
        ) : null}

        <SectionTitle>Trạng thái</SectionTitle>
        <Card>
          <KeyValueRow label="Nền tảng" value={diag?.platform ?? Platform.OS} />
          <KeyValueRow label="Máy trạng thái (JS)" value={machine.status} tone={machine.status === 'running' ? 'ok' : machine.status === 'error' ? 'danger' : 'default'} />
          <KeyValueRow label="Native báo" value={diag?.status ?? '—'} tone={diag?.status === 'running' ? 'ok' : 'default'} />
          <KeyValueRow label="Quyền VPN" value={diag ? (diag.permissionGranted ? 'Đã cấp' : 'Chưa cấp') : '—'} tone={diag?.permissionGranted ? 'ok' : 'danger'} />
          <KeyValueRow label="Service đang chạy" value={diag ? yesNo(diag.serviceRunning) : '—'} tone={diag?.serviceRunning ? 'ok' : 'warn'} />
          <KeyValueRow label="Extension đang chạy" value={diag ? yesNo(diag.extensionActive) : '—'} tone={diag?.extensionActive ? 'ok' : 'warn'} />
          <KeyValueRow label="Cấu hình tunnel đã cài" value={diag ? yesNo(diag.tunnelInstalled) : '—'} />
          <KeyValueRow label="Miễn tối ưu pin" value={diag ? yesNo(diag.ignoringBatteryOptimizations) : '—'} tone={diag?.ignoringBatteryOptimizations ? 'ok' : 'warn'} />
          <KeyValueRow label="Thời gian chạy" value={diag?.uptimeMs !== undefined ? formatDuration(diag.uptimeMs) : '—'} />
        </Card>

        <Divider label="Đồng bộ blocklist" />
        <Card>
          <KeyValueRow label="Rule trong JS" value={String(domains.length)} />
          <KeyValueRow label="Rule native đang giữ" value={diag ? String(diag.ruleCount) : '—'} tone={ruleCountMatches ? 'ok' : 'danger'} />
          <KeyValueRow label="Số rule đã đẩy" value={String(syncedRuleCount)} />
          <KeyValueRow label="Nguồn blocklist" value={diag?.blocklistSource ?? '—'} />
          <KeyValueRow label="DNS thượng nguồn" value={diag?.dnsUpstreams.join(', ') ?? '—'} />
          <KeyValueRow label="Tổng lần chặn" value={diag ? String(diag.blockedCount) : '—'} />

          {!ruleCountMatches ? (
            <ElevationWell rounded={radius.sm} style={{ marginTop: 12, padding: 12, backgroundColor: palette.dangerPale }}>
              <Text style={[type.caption, { color: palette.danger }]}>
                Số rule hai bên KHÁC NHAU. Bấm "Đồng bộ lại"; nếu vẫn lệch, hãy tắt rồi bật lại VPN.
              </Text>
            </ElevationWell>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
            <Button
              label="Đồng bộ lại"
              variant="secondary"
              icon={<RefreshCw size={15} strokeWidth={2} color={palette.blue} />}
              onPress={() => {
                void useVpnStore.getState().syncBlocklist();
                void diagnostics.refetch();
              }}
            />
            <Button label="Làm mới" variant="ghost" onPress={() => { void diagnostics.refetch(); void blockedStats.refetch(); }} />
          </View>
        </Card>

        <Divider label="Thử truy vấn DNS" />
        <Card>
          <Text style={[type.body, { color: palette.inkSoft, marginBottom: 12 }]}>
            Nhập hostname để kiểm tra nó có nằm trong danh sách chặn hay không.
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
            <ElevationWell rounded={radius.sm} style={{ marginTop: 12, padding: 12 }}>
              <Text style={[type.caption, { color: palette.ink }]}>{probeResult}</Text>
            </ElevationWell>
          ) : null}
        </Card>

        <Divider label="Sự kiện chặn gần đây" />
        <Card>
          {recentBlocked.length === 0 ? (
            <Text style={[type.body, { color: palette.inkSoft }]}>
              Chưa có sự kiện nào trong phiên này. Mở trình duyệt và truy cập một domain đã chặn để thấy log.
            </Text>
          ) : (
            recentBlocked.slice(0, 15).map((event, index) => (
              <View key={`${event.at}-${event.domain}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: palette.hairline }}>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[type.body, { color: palette.ink }]}>{event.domain}</Text>
                  <Text style={[type.caption, { color: palette.inkSoft, marginTop: 2 }]}>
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
                .map(([domain, count]) => <KeyValueRow key={domain} label={domain} value={`${count} lần`} />)}
            </Card>
          </>
        ) : null}

        <Divider label="Khắc phục sự cố" />
        <ElevationStack level="card" rounded={radius.card}>
          <View style={{ padding: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
              <Activity size={18} strokeWidth={1.8} color={palette.blue} />
              <Text style={[type.headline, { color: palette.ink }]}>Bật rồi mà vẫn vào được website?</Text>
            </View>
            <Text style={[type.caption, { color: palette.inkSoft, marginTop: 8 }]}>
              Nguyên nhân phổ biến nhất là trình duyệt đang bật DNS-over-HTTPS (DoH). Tắt "Secure DNS"
              trong Chrome (Cài đặt → Quyền riêng tư → Dùng DNS bảo mật), hoặc dùng DNS hệ thống.
            </Text>
          </View>
        </ElevationStack>
      </ScrollView>
    </View>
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
