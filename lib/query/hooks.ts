import { useQuery } from '@tanstack/react-query';

import { getDomainBlocker } from '@/modules/domain-blocker/src';
import type { VpnDiagnostics, VpnStatusPayload } from '@/modules/domain-blocker/src/types';

import { queryKeys } from './client';

/**
 * lib/query/hooks.ts — các hook đọc dữ liệu bất đồng bộ từ native.
 *
 * Vì sao không dùng Zustand cho những thứ này:
 *   `diagnostics` và `blockedStats` là dữ liệu CHỈ ĐỌC, có thể lấy lại bất cứ lúc nào
 *   và không cần chia sẻ giữa các màn hình. Đưa vào store toàn cục chỉ làm state
 *   phình ra mà không được lợi gì. Query cache đúng vai hơn.
 *
 *   Ngược lại, `vpnStatus` PHẢI nằm trong store, vì nó được cập nhật từ sự kiện đẩy
 *   (push) của native, không phải theo yêu cầu (pull).
 */

export function useDiagnostics(options?: { enabled?: boolean }) {
  return useQuery<VpnDiagnostics>({
    queryKey: queryKeys.diagnostics,
    queryFn: () => getDomainBlocker().getDiagnostics(),
    enabled: options?.enabled ?? true,
  });
}

export function useBlockedStats(options?: { enabled?: boolean }) {
  return useQuery<Record<string, number>>({
    queryKey: queryKeys.blockedStats,
    queryFn: () => getDomainBlocker().getBlockedStats(),
    enabled: options?.enabled ?? true,
  });
}

/** Đọc trạng thái trực tiếp từ native (khác với trạng thái trong store). */
export function useNativeVpnStatus(options?: { enabled?: boolean }) {
  return useQuery<VpnStatusPayload>({
    queryKey: queryKeys.vpnStatus,
    queryFn: () => getDomainBlocker().getStatus(),
    enabled: options?.enabled ?? true,
  });
}
