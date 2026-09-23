import { ActivityIndicator, Text, View } from "react-native";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { describeStatus, isBusy } from "@/lib/vpn/stateMachine";
import { useDomainStore } from "@/stores/useDomainStore";
import { useVpnStore } from "@/stores/useVpnStore";

/**
 * components/VpnToggleButton.tsx — điều khiển trung tâm của app.
 *
 * VÌ SAO TÁCH KHỎI SCREEN:
 *   Đây là nơi duy nhất gọi `toggle()`. Tách ra giúp:
 *     - screen chỉ lo bố cục
 *     - test được hành vi nút mà không cần dựng cả màn hình
 *     - sau này nhúng vào widget / màn hình khác vẫn dùng lại được
 */

export function VpnToggleButton() {
  const machine = useVpnStore((s) => s.machine);
  const permissionGranted = useVpnStore((s) => s.permissionGranted);
  const isMock = useVpnStore((s) => s.isMock);
  const blockedCount = useVpnStore((s) => s.blockedCount);
  const toggle = useVpnStore((s) => s.toggle);
  const domainCount = useDomainStore((s) => s.domains.length);

  const description = describeStatus(machine);
  const busy = isBusy(machine.status);
  const active = machine.status === "running";

  const tone: BadgeTone = description.tone;

  return (
    <View className="rounded-3xl border border-surface-border bg-surface-raised p-5">
      <View className="mb-4 flex-row items-center justify-between">
        <View className="flex-1">
          <Text className="text-xs uppercase tracking-widest text-muted">
            Trạng thái
          </Text>
          <Text className="mt-1 text-2xl font-bold text-white">
            {description.label}
          </Text>
        </View>
        <Badge label={active ? "BẬT" : "TẮT"} tone={tone} withDot />
      </View>

      <Text className="mb-4 text-sm text-muted">{description.detail}</Text>

      {/* Số liệu nhanh: người dùng thấy ngay hiệu quả mà không cần mở màn khác. */}
      <View className="mb-4 flex-row gap-3">
        <StatBox label="Domain" value={String(domainCount)} />
        <StatBox label="Lần chặn" value={String(blockedCount)} />
        <StatBox
          label="Quyền VPN"
          value={permissionGranted ? "Đã cấp" : "Chưa"}
        />
      </View>

      <Button
        label={
          busy
            ? machine.status === "starting"
              ? "Đang bật…"
              : "Đang tắt…"
            : active
              ? "Tắt chặn"
              : "Bật chặn"
        }
        variant={active ? "danger" : "primary"}
        size="lg"
        loading={busy}
        disabled={domainCount === 0 && !active}
        onPress={() => {
          void toggle();
        }}
        accessibilityLabel={
          active ? "Tắt VPN chặn domain" : "Bật VPN chặn domain"
        }
      />

      {domainCount === 0 && !active ? (
        <Text className="mt-3 text-center text-xs text-muted">
          Thêm ít nhất một domain trước khi bật chặn.
        </Text>
      ) : null}

      {isMock ? (
        <View className="mt-4 rounded-xl bg-yellow-900/40 p-3">
          <Text className="text-xs text-yellow-300">
            Đang chạy ở chế độ mô phỏng (không có native module). VPN sẽ không
            chặn thật — dùng để thử luồng giao diện.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function StatBox({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1 rounded-xl bg-surface p-3">
      <Text className="text-lg font-bold text-white">{value}</Text>
      <Text className="text-xs text-muted">{label}</Text>
    </View>
  );
}

/** Phiên bản nhỏ, dùng ở header của các tab khác. */
export function VpnStatusPill() {
  const machine = useVpnStore((s) => s.machine);
  const description = describeStatus(machine);
  if (isBusy(machine.status)) {
    return <ActivityIndicator size="small" color="#8B93A7" />;
  }
  return <Badge label={description.label} tone={description.tone} withDot />;
}
