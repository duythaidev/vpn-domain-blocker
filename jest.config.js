/**
 * jest.config.js — hai "project" tách biệt.
 *
 * VÌ SAO TÁCH:
 *   - `logic`: chỉ test hàm thuần (chuẩn hoá, matcher, state machine, store, hợp đồng
 *     native). Không render React Native. Chạy nhanh, và là thứ chạy được trên máy dev
 *     không có Android SDK / Xcode.
 *   - `ui`: test render component với React Native Testing Library. Chậm hơn và phụ
 *     thuộc nhiều hơn, nên tách để có thể chạy riêng khi cần.
 *
 * `moduleNameMapper` dịch alias `@/...` (khai báo trong tsconfig) sang đường dẫn thật,
 * vì Jest không đọc `paths` của tsconfig.
 */

/** Dùng chung cho cả hai project. */
const shared = {
  preset: 'jest-expo',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
  },
  // Bỏ qua thư mục native đã prebuild — không có gì để test ở đó.
  testPathIgnorePatterns: ['/node_modules/', '/android/', '/ios/'],
};

module.exports = {
  projects: [
    {
      ...shared,
      displayName: 'logic',
      testMatch: ['<rootDir>/__tests__/logic/**/*.test.ts'],
      setupFilesAfterEnv: ['<rootDir>/jest.setup.logic.js'],
    },
    {
      ...shared,
      displayName: 'ui',
      testMatch: ['<rootDir>/__tests__/ui/**/*.test.tsx'],
      setupFilesAfterEnv: ['<rootDir>/jest.setup.ui.js'],
    },
  ],
};
