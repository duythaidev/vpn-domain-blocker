// Cấu hình Babel cho Expo SDK 57 + NativeWind v4.
// - `jsxImportSource: 'nativewind'` khiến JSX tự động lấy `styled` từ nativewind
//   => cho phép dùng prop `className` trên mọi component React Native.
// - `nativewind/babel` là preset xử lý `className` -> style object.
// - `react-native-worklets/plugin` phải đứng CUỐI danh sách plugin (yêu cầu của Reanimated 4).
module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    plugins: [
      // Đặt cuối cùng. Nếu thiếu, NativeWind/Reanimated sẽ báo lỗi runtime.
      'react-native-worklets/plugin',
    ],
  };
};
