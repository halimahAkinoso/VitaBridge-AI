/**
 * VitaBridge design tokens.
 *
 * Every colour pair used for text meets WCAG AA (4.5:1) on the surface it is
 * documented for. Status colours are always paired with an icon and a word,
 * never used alone.
 */

export const palette = {
  // Brand
  primary: '#0F5E57', // deep teal: text and fills on white, 7.4:1
  primaryPressed: '#0A4540',
  primarySoft: '#E3F2EE', // soft mint: selected states, tinted panels
  mint: '#CFEBE3',
  accent: '#C98A2E', // warm amber: decorative only, never for text

  // Neutrals
  background: '#FAF8F4', // warm off-white page background
  surface: '#FFFFFF',
  surfaceMuted: '#F3F1EC',
  border: '#E2DED6',
  borderStrong: '#C9C3B8',
  text: '#1F2A2E', // charcoal: 14.6:1 on background
  textMuted: '#55636A', // 5.9:1 on background
  textOnPrimary: '#FFFFFF',

  // Status (foreground on matching soft background, all AA)
  success: '#1E6B47',
  successSoft: '#E2F3EA',
  warning: '#8A5100',
  warningSoft: '#FFF2D9',
  danger: '#B3261E',
  dangerSoft: '#FCE8E6',
  info: '#1F5C8A',
  infoSoft: '#E6F0F8',

  focus: '#2F80ED',
  overlay: 'rgba(17, 28, 31, 0.45)',
} as const;

/**
 * Soft backgrounds for home-screen tiles, each with an icon colour that
 * reaches 3:1 on it (icons are never the only label: every tile has text).
 */
export const tints = {
  mint: { bg: '#E3F2EE', fg: '#0F5E57' },
  peach: { bg: '#FBEBDF', fg: '#9A4A1C' },
  sky: { bg: '#E6F0F8', fg: '#1F5C8A' },
  sand: { bg: '#F6EEDB', fg: '#7A5A12' },
  rose: { bg: '#F9E6E8', fg: '#9B2C3C' },
  sage: { bg: '#E8EFE3', fg: '#3D6B2E' },
} as const;

export type Tint = keyof typeof tints;

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

/**
 * Type scale. Sizes are the base at text-size "standard"; AppText multiplies
 * them by the user's chosen scale. Body text never goes below 16.
 */
export const typography = {
  display: { fontSize: 30, lineHeight: 38, fontWeight: '800' as const },
  title: { fontSize: 24, lineHeight: 32, fontWeight: '800' as const },
  heading: { fontSize: 19, lineHeight: 26, fontWeight: '700' as const },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' as const },
  bodyStrong: { fontSize: 16, lineHeight: 24, fontWeight: '700' as const },
  label: { fontSize: 15, lineHeight: 21, fontWeight: '600' as const },
  caption: { fontSize: 14, lineHeight: 20, fontWeight: '500' as const },
  overline: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800' as const,
    letterSpacing: 1.1,
  },
} as const;

export type TypeVariant = keyof typeof typography;

export const shadow = {
  card: {
    shadowColor: '#1F2A2E',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  raised: {
    shadowColor: '#1F2A2E',
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
} as const;

/** Minimum touch target, above the 44pt iOS / 48dp Android guidance. */
export const TOUCH_TARGET = 52;

/** Content is centred and capped on tablets and the web. */
export const CONTENT_MAX_WIDTH = 640;
