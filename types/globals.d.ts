/**
 * types/globals.d.ts — khai báo ambient, KHÔNG import/export gì.
 *
 * Vì sao phải là file riêng: khi một file `.d.ts` có `import`/`export` ở cấp cao nhất,
 * nó trở thành "module". Trong module, `declare module '*.css'` bị hiểu là việc
 * MỞ RỘNG một module đã tồn tại (module augmentation) chứ không phải khai báo mới
 * -> TypeScript vẫn báo "Cannot find module". File này không có import/export nên
 * giữ được vai trò "script" và khai báo được module mới.
 */

declare module '*.css';
