import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { STORAGE_KEYS } from '@/lib/config';
import { zustandStorage } from '@/lib/storage/kv';
import {
  DEFAULT_NATIVE_SETTINGS,
  type BlockResponseMode,
  type NativeSettings,
} from '@/modules/domain-blocker/src/types';

/**
 * stores/useSettingsStore.ts — cấu hình người dùng, có persist.
 *
 * Tách khỏi useVpnStore vì vòng đời khác nhau: settings sống lâu, ổn định;
 * trạng thái VPN thì đổi liên tục và KHÔNG được persist (xem useVpnStore).
 */

/** Kiểm tra chuỗi có phải IPv4 hợp lệ — dùng cho ô nhập DNS thượng nguồn. */
export function isValidIpv4(value: string): boolean {
  const parts = value.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const n = Number(part);
    return n >= 0 && n <= 255;
  });
}

interface SettingsStoreState {
  upstreamDns: string[];
  blockResponseMode: BlockResponseMode;
  autoStartOnBoot: boolean;
  logBlockedEvents: boolean;
  maxLogEntries: number;

  setUpstreamDns(list: string[]): void;
  setBlockResponseMode(mode: BlockResponseMode): void;
  setAutoStartOnBoot(value: boolean): void;
  setLogBlockedEvents(value: boolean): void;
  setMaxLogEntries(value: number): void;
  /** Ghi đè toàn bộ từ dữ liệu native (nguồn sự thật khi khởi động). */
  hydrateFromNative(settings: NativeSettings): void;
  resetToDefaults(): void;
}

export const useSettingsStore = create<SettingsStoreState>()(
  persist(
    (set) => ({
      upstreamDns: [...DEFAULT_NATIVE_SETTINGS.upstreamDns],
      blockResponseMode: DEFAULT_NATIVE_SETTINGS.blockResponseMode,
      autoStartOnBoot: DEFAULT_NATIVE_SETTINGS.autoStartOnBoot,
      logBlockedEvents: DEFAULT_NATIVE_SETTINGS.logBlockedEvents,
      maxLogEntries: DEFAULT_NATIVE_SETTINGS.maxLogEntries,

      setUpstreamDns(list) {
        // Bỏ chuỗi rỗng, giữ tối đa 3 DNS để tránh timeout dây chuyền khi cả 3 đều chết.
        const clean = list.map((s) => s.trim()).filter(isValidIpv4).slice(0, 3);
        set({
          upstreamDns:
            clean.length > 0 ? clean : [...DEFAULT_NATIVE_SETTINGS.upstreamDns],
        });
      },
      setBlockResponseMode(mode) {
        set({ blockResponseMode: mode });
      },
      setAutoStartOnBoot(value) {
        set({ autoStartOnBoot: value });
      },
      setLogBlockedEvents(value) {
        set({ logBlockedEvents: value });
      },
      setMaxLogEntries(value) {
        set({ maxLogEntries: Math.min(5000, Math.max(0, Math.floor(value))) });
      },
      hydrateFromNative(settings) {
        set({
          upstreamDns: [...settings.upstreamDns],
          blockResponseMode: settings.blockResponseMode,
          autoStartOnBoot: settings.autoStartOnBoot,
          logBlockedEvents: settings.logBlockedEvents,
          maxLogEntries: settings.maxLogEntries,
        });
      },
      resetToDefaults() {
        set({ ...DEFAULT_NATIVE_SETTINGS, upstreamDns: [...DEFAULT_NATIVE_SETTINGS.upstreamDns] });
      },
    }),
    {
      name: STORAGE_KEYS.settingsStore,
      storage: createJSONStorage(() => zustandStorage),
      version: 1,
    },
  ),
);

/** Chuyển state của store thành payload gửi native. */
export function toNativeSettings(state: SettingsStoreState): NativeSettings {
  return {
    upstreamDns: state.upstreamDns,
    blockResponseMode: state.blockResponseMode,
    autoStartOnBoot: state.autoStartOnBoot,
    logBlockedEvents: state.logBlockedEvents,
    maxLogEntries: state.maxLogEntries,
  };
}
