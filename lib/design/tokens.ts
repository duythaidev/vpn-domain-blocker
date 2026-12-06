/**
 * lib/design/tokens.ts — nguồn sự thật của ngôn ngữ thị giác "Tide" (bản glass / 3D).
 *
 * Mọi màu, bán kính, độ nổi, vật liệu icon và nhịp chuyển động đều đi qua đây.
 * File này chứa **dữ liệu thuần**, không import React Native — dễ test, dễ đối chiếu
 * với bản mô phỏng docs/ui-mock/tide-glass.html.
 *
 * QUY ƯỚC:
 *  - `inkFaint` chỉ dùng cho đường kẻ / icon trang trí, KHÔNG dùng cho chữ
 *    (tương phản thấp, không đạt WCAG AA).
 *  - Màu ngữ nghĩa (violet/teal/amber/pink/cyan) chỉ xuất hiện khi có nghĩa.
 */

export const palette = {
  /** Môi trường lavender xám. */
  canvasTop: '#F3F1F8',
  canvasBottom: '#DFDAEC',
  glow: '#B9A9E8',

  /** Chữ. inkSoft đã chỉnh từ #6C6689 (4.1:1) lên #5F597C (6.4:1). */
  ink: '#1C1833',
  inkSoft: '#5F597C',
  inkFaint: '#8B85A4',

  /** Bề mặt sáng. */
  surface: '#FFFFFF',
  surfaceSoft: '#F7F6FB',
  surfaceWell: '#EDEAF5',
  rim: 'rgba(255,255,255,0.92)',
  hairline: '#E6E2F0',
  paper: '#FCFBFF',

  /** Hero tối. */
  navyTop: '#37306B',
  navyMid: '#241F4A',
  navyDeep: '#171233',
  navyInk: '#100C26',

  /** Xanh chủ đạo: tech / ocean. */
  blue: '#5B6CFF',
  blueDeep: '#3F2FC4',
  bluePale: '#E7EAFF',
  blueGlow: '#7FA0FF',

  /** Màu phụ — CÓ NGHĨA. */
  violet: '#8B5CF6',
  teal: '#3BE3B4',
  amber: '#FFB020',
  pink: '#FF5C8A',
  cyan: '#38BDF8',

  /** Ngữ nghĩa (giữ lại cho component cũ). */
  ok: '#0F9E8B',
  okPale: '#DCF4EF',
  warn: '#D98A18',
  warnPale: '#FCEFD8',
  danger: '#E0526B',
  dangerPale: '#FBE4E9',

  /** Chữ trên nền tối. */
  onDark: '#FFFFFF',
  onDarkSoft: 'rgba(255,255,255,0.62)',
  onDarkFaint: 'rgba(255,255,255,0.40)',

  /** Alias cũ để không phá component chưa kịp đổi. */
  blueInk: '#1B1836',
} as const;

export const radius = {
  xs: 10,
  sm: 14,
  md: 20,
  lg: 28,
  xl: 36,
  tile: 34,
  card: 30,
  sheet: 44,
  shell: 44,
  pill: 999,
} as const;

/** Gradient 3 stop của mỗi icon 3D: sáng → bão hoà → tối. */
export const material = {
  blue: { stops: ['#9AA6FF', '#5B6CFF', '#3F2FC4'], shadow: '#5B6CFF' },
  amber: { stops: ['#FFD979', '#FFB020', '#E27C00'], shadow: '#E27C00' },
  teal: { stops: ['#5CF0D6', '#22C7A9', '#0B8577'], shadow: '#0B8577' },
  pink: { stops: ['#FF9BBC', '#FF5C8A', '#C92A57'], shadow: '#C92A57' },
  indigo: { stops: ['#9AA6FF', '#6C7BFF', '#4338CA'], shadow: '#4338CA' },
  cyan: { stops: ['#8CE6FF', '#38BDF8', '#0A84D8'], shadow: '#0A84D8' },
  violet: { stops: ['#C4B0FF', '#8B5CF6', '#6D28D9'], shadow: '#6D28D9' },
} as const;
export type MaterialName = keyof typeof material;

export interface ElevationToken {
  readonly color: string;
  readonly opacity: number;
  readonly offsetY: number;
  readonly blur: number;
  readonly elevation: number;
  readonly rim: number;
  readonly spread: number;
}

/**
 * RN chỉ có MỘT bóng mềm trên mỗi View. Mỗi bậc ở đây là một cấu hình;
 * `ElevationStack` tự thêm viền sáng + gradient đáy để đạt hiệu ứng 3 lớp.
 */
export const elevation = {
  tile: { color: '#1A1244', opacity: 0.18, offsetY: 10, blur: 20, elevation: 6, rim: 1.5, spread: 0 },
  card: { color: '#1A1244', opacity: 0.20, offsetY: 14, blur: 28, elevation: 10, rim: 1.5, spread: 0 },
  sheet: { color: '#120C2E', opacity: 0.22, offsetY: 18, blur: 36, elevation: 12, rim: 0, spread: 0 },
  orb: { color: '#1E1442', opacity: 0.32, offsetY: 16, blur: 30, elevation: 16, rim: 0, spread: 0 },
  sm: { color: '#1A1244', opacity: 0.10, offsetY: 3, blur: 10, elevation: 3, rim: 1, spread: 3 },
  md: { color: '#1A1244', opacity: 0.16, offsetY: 8, blur: 22, elevation: 8, rim: 1, spread: 8 },
  lg: { color: '#120C2E', opacity: 0.20, offsetY: 16, blur: 34, elevation: 12, rim: 0, spread: 14 },
  float: { color: '#1E1442', opacity: 0.30, offsetY: 14, blur: 28, elevation: 16, rim: 0, spread: 12 },
} as const;
export type ElevationName = keyof typeof elevation;

/** Alias cũ — Physical.tsx vẫn đang import `shadows` / `ShadowToken`. */
export type ShadowToken = ElevationToken;
export const shadows: Record<'sm' | 'md' | 'lg' | 'float' | 'inset', ElevationToken> = {
  sm: elevation.sm,
  md: elevation.md,
  lg: elevation.lg,
  float: elevation.float,
  inset: { color: '#6F6496', opacity: 0.12, offsetY: 2, blur: 6, elevation: 0, rim: 0, spread: 0 },
};

/** Nhịp chuyển động. Mọi giá trị ms, dùng chung cho Reanimated. */
export const motion = {
  press: 140,
  control: 240,
  spatial: 320,
  hero: 600,
  breath: 2400,
  spin: 7000,
  shimmer: 7500,
  travel: 3600,
  spring: { damping: 18, stiffness: 220, mass: 0.9 },
} as const;

const font = 'Inter';
const fontMedium = 'Inter Medium';
const fontSemibold = 'Inter SemiBold';

export const type = {
  /** Chữ brand trong hero, theo dõi rộng. */
  hero: { fontFamily: fontSemibold, fontSize: 13, lineHeight: 18, fontWeight: '600' as const, letterSpacing: 4.2 },
  /** Tiêu đề màn hình sáng. */
  screenTitle: { fontFamily: fontSemibold, fontSize: 22, lineHeight: 28, fontWeight: '600' as const, letterSpacing: -0.5 },
  /** Tiêu đề trong thẻ kính. */
  cardTitle: { fontFamily: fontSemibold, fontSize: 17, lineHeight: 23, fontWeight: '600' as const, letterSpacing: -0.25 },
  /** Nhãn tile lưới 3 cột. */
  tileLabel: { fontFamily: fontSemibold, fontSize: 12.5, lineHeight: 17, fontWeight: '600' as const, letterSpacing: 0.1 },
  /** Phụ nhãn tile — chỉ dùng cho thông tin phụ. */
  tileSub: { fontFamily: fontMedium, fontSize: 10.5, lineHeight: 14, fontWeight: '500' as const, letterSpacing: 0 },
  /** Chữ trong chip / pill. */
  chip: { fontFamily: fontSemibold, fontSize: 11.5, lineHeight: 16, fontWeight: '600' as const, letterSpacing: 0.4 },
  /** Số trong cột pill. */
  pillar: { fontFamily: fontSemibold, fontSize: 15, lineHeight: 20, fontWeight: '600' as const, letterSpacing: 0 },

  /** Alias cũ — giữ để component chưa đổi biên dịch được. */
  display: { fontFamily: fontSemibold, fontSize: 28, lineHeight: 34, fontWeight: '600' as const, letterSpacing: -0.8 },
  title: { fontFamily: fontSemibold, fontSize: 20, lineHeight: 26, fontWeight: '600' as const, letterSpacing: -0.4 },
  headline: { fontFamily: fontSemibold, fontSize: 16, lineHeight: 22, fontWeight: '600' as const, letterSpacing: -0.2 },
  body: { fontFamily: font, fontSize: 14, lineHeight: 20, fontWeight: '400' as const, letterSpacing: 0 },
  caption: { fontFamily: font, fontSize: 12, lineHeight: 17, fontWeight: '400' as const, letterSpacing: 0 },
  micro: { fontFamily: fontMedium, fontSize: 11, lineHeight: 15, fontWeight: '500' as const, letterSpacing: 0.3 },
} as const;

/** Bắt buộc cho mọi số đếm — nếu không, số nhảy từ 9 sang 10 làm layout giật. */
export const tabular: { fontVariant: Array<'tabular-nums'> } = { fontVariant: ['tabular-nums'] };

/** Chuyển hex sang rgba mà không thêm dependency. */
export function withAlpha(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return hex;
  return `rgba(${r},${g},${b},${alpha})`;
}
