/**
 * jest.setup.ui.js — chuẩn bị môi trường cho test render component.
 *
 * Khác với test logic: ở đây component thật được render, nên cần mock các thứ
 * không tồn tại ngoài môi trường native.
 */

global.__DEV__ = true;

// NativeWind biến `className` thành style ở bước Babel. Trong jest, transform đó
// vẫn chạy, nhưng một số component của React Native (Switch, Alert) cần được
// xử lý riêng. Không mock gì thêm để giữ test sát thực tế nhất có thể.
jest.mock('react-native-mmkv', () => {
  throw new Error('react-native-mmkv không có trong môi trường test');
});

// `Alert.alert` của RN không làm gì trong môi trường test -> thay bằng jest.fn
// để test có thể kiểm tra nút xác nhận đã được mở với đúng nội dung.
jest.spyOn(require('react-native').Alert, 'alert');
