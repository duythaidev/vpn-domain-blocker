/**
 * Tailwind config cho NativeWind v4.
 * `content` phải trỏ tới mọi file chứa className, nếu thiếu thì class sẽ bị purge.
 *
 * Bảng màu "Tide": nền lavender sáng, chữ xanh đậm, nhấn xanh ocean.
 * Bóng/kính do components/ui/Physical.tsx + lib/design/tokens.ts đảm nhiệm;
 * Tailwind giữ token màu và bố cục cơ bản.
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
        canvas: '#F3F1F8',
        ink: '#1C1833',
        'ink-soft': '#6C6689',
        surface: {
          DEFAULT: '#F3F1F8',
          raised: '#FFFFFF',
          soft: '#F7F6FB',
          well: '#EDEAF5',
          border: '#E6E2F0',
        },
        accent: {
          DEFAULT: '#2F5BE8',
          soft: '#DEE7FF',
          deep: '#17265F',
        },
        danger: {
          DEFAULT: '#E0526B',
          soft: '#FBE4E9',
        },
        ok: {
          DEFAULT: '#0F9E8B',
          soft: '#DCF4EF',
        },
        warn: {
          DEFAULT: '#D98A18',
          soft: '#FCEFD8',
        },
        muted: '#6C6689',
      },
    },
  },
  plugins: [],
};
