// Metro config: bọc config mặc định của Expo bằng `withNativeWind`
// để Metro biết biên dịch `global.css` (Tailwind) thành style cho RN.
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

module.exports = withNativeWind(config, {
  input: './global.css',
  // NativeWind v4 cần biết file css này là entry duy nhất.
  inlineRem: 16,
});
