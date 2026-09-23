import { QueryClient } from '@tanstack/react-query';

/**
 * lib/query/client.ts — cấu hình TanStack Query.
 *
 * Ở v1 chưa có backend, nhưng Query vẫn hữu ích cho việc đọc dữ liệu BẤT ĐỒNG BỘ
 * từ native (diagnostics, thống kê chặn). Nó cho ta:
 *   - cache + staleTime: không gọi native liên tục khi màn hình re-render
 *   - trạng thái loading/error thống nhất
 *   - refetch khi app quay lại foreground
 * Khi thêm backend sync ở v2, chỉ cần thêm query/mutation mới, không phải đổi hạ tầng.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Dữ liệu từ native đổi theo thao tác người dùng, không cần refetch dồn dập.
      staleTime: 5_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

/** Khoá query tập trung — tránh gõ sai chuỗi ở nhiều nơi. */
export const queryKeys = {
  diagnostics: ['diagnostics'] as const,
  blockedStats: ['blockedStats'] as const,
  vpnStatus: ['vpnStatus'] as const,
};
