/**
 * Tailwind config cho NativeWind v4.
 * `content` phải trỏ tới mọi file chứa className, nếu thiếu thì class sẽ bị purge
 * và giao diện mất style (lỗi rất hay gặp khi thêm thư mục mới).
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './app/**/*.{js,jsx,ts,tsx}',
    './components/**/*.{js,jsx,ts,tsx}',
    './features/**/*.{js,jsx,ts,tsx}',
    './lib/**/*.{js,jsx,ts,tsx}',
    './modules/**/src/**/*.{js,jsx,ts,tsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        // Bảng màu tối giản cho app: nền tối, nhấn xanh/đỏ.
        surface: {
          DEFAULT: '#0F1115',
          raised: '#171A21',
          border: '#252A34',
        },
        accent: {
          DEFAULT: '#3B82F6',
          soft: '#1D4ED8',
        },
        danger: {
          DEFAULT: '#EF4444',
          soft: '#7F1D1D',
        },
        ok: {
          DEFAULT: '#22C55E',
          soft: '#14532D',
        },
        muted: '#8B93A7',
      },
    },
  },
  plugins: [],
};
