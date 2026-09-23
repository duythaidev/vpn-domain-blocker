import { getDomainBlocker } from '@/modules/domain-blocker/src';
import { useDomainStore } from '@/stores/useDomainStore';
import { toNativeSettings, useSettingsStore } from '@/stores/useSettingsStore';
import { useVpnStore } from '@/stores/useVpnStore';

/**
 * lib/sync/index.ts — cầu nối một chiều: JS state -> native.
 *
 * VÌ SAO CẦN LỚP NÀY:
 *   Nếu mỗi lần người dùng thêm domain ta gọi native ngay trong component, ta sẽ có:
 *     - Gọi trùng: gõ "facebook.com" rồi xoá rồi gõ lại => 3 lệnh native cho 1 kết quả.
 *     - Đua dữ liệu (race): lệnh của lần gõ trước có thể về sau lần gõ cuối.
 *     - Component phải biết về native => khó test.
 *   Giải pháp: một subscriber duy nhất theo dõi store, gộp thay đổi trong 250ms,
 *   và chỉ đẩy khi "chữ ký" dữ liệu thực sự đổi.
 *
 * Hướng ngược lại (native -> JS) do listener trong useVpnStore lo.
 * Hai chiều KHÔNG gọi nhau, nên không có vòng lặp vô hạn.
 */

/** Gộp nhiều thay đổi liên tiếp thành 1 lần đẩy. */
const DEBOUNCE_MS = 250;

export interface SyncHandle {
  /** Gọi để ngừng đồng bộ (khi unmount / hot reload). */
  dispose(): void;
  /** Đẩy ngay, bỏ qua debounce. Dùng khi app chuyển sang background. */
  flush(): Promise<void>;
}

export function startBlocklistSync(): SyncHandle {
  let domainTimer: ReturnType<typeof setTimeout> | null = null;
  let settingsTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  /** Chữ ký lần đẩy cuối — tránh gửi lại dữ liệu y hệt. */
  let lastDomainSignature: string | null = null;
  let lastSettingsSignature: string | null = null;

  const pushDomains = async (): Promise<void> => {
    if (disposed) return;
    const domains = useDomainStore.getState().domains;
    const signature = JSON.stringify(domains);
    if (signature === lastDomainSignature) return;
    lastDomainSignature = signature;
    await useVpnStore.getState().syncBlocklist();
  };

  const pushSettings = async (): Promise<void> => {
    if (disposed) return;
    const settings = toNativeSettings(useSettingsStore.getState());
    const signature = JSON.stringify(settings);
    if (signature === lastSettingsSignature) return;
    lastSettingsSignature = signature;
    try {
      await getDomainBlocker().applySettings(settings);
    } catch (error) {
      console.warn('[sync] applySettings lỗi:', error);
    }
  };

  const scheduleDomains = (): void => {
    if (domainTimer) clearTimeout(domainTimer);
    domainTimer = setTimeout(() => {
      domainTimer = null;
      void pushDomains();
    }, DEBOUNCE_MS);
  };

  const scheduleSettings = (): void => {
    if (settingsTimer) clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      settingsTimer = null;
      void pushSettings();
    }, DEBOUNCE_MS);
  };

  const unsubscribeDomains = useDomainStore.subscribe(scheduleDomains);
  const unsubscribeSettings = useSettingsStore.subscribe(scheduleSettings);

  // Đẩy trạng thái hiện tại ngay khi khởi động, không chờ người dùng thao tác.
  void pushDomains();
  void pushSettings();

  return {
    dispose(): void {
      disposed = true;
      if (domainTimer) clearTimeout(domainTimer);
      if (settingsTimer) clearTimeout(settingsTimer);
      unsubscribeDomains();
      unsubscribeSettings();
    },
    async flush(): Promise<void> {
      if (domainTimer) {
        clearTimeout(domainTimer);
        domainTimer = null;
      }
      if (settingsTimer) {
        clearTimeout(settingsTimer);
        settingsTimer = null;
      }
      await Promise.all([pushDomains(), pushSettings()]);
    },
  };
}
