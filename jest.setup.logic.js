/**
 * jest.setup.logic.js — chuẩn bị môi trường cho test logic thuần.
 *
 * Chỉ làm những việc tối thiểu:
 *  - Bật `__DEV__` vì code có đọc biến này để quyết định log.
 *  - Nạp `jest.setup.js` mặc định của jest-expo (mock các module native của Expo).
 */

// `__DEV__` do React Native định nghĩa ở runtime; trong test phải tự gán.
global.__DEV__ = true;

// jest-expo đã mock sẵn phần lớn module native của Expo. Ở đây ta chặn thêm
// react-native-mmkv để `lib/storage/kv.ts` luôn rơi vào nhánh MemoryKVStore
// => test không phụ thuộc native và chạy được ở mọi máy.
jest.mock('react-native-mmkv', () => {
  throw new Error('react-native-mmkv không có trong môi trường test');
});
