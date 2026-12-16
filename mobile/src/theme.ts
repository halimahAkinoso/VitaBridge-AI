import { palette, shadow } from './ui/tokens';

/**
 * Legacy colour names, kept so existing screens keep compiling. They now map
 * onto the design tokens in `src/ui/tokens.ts`; new code should import
 * `palette` from there instead.
 */
export const COLORS = {
  teal: palette.primary,
  blue: palette.info,
  background: palette.background,
  accent: palette.accent,
  text: palette.text,
  muted: palette.textMuted,
  surface: palette.surface,
  border: palette.border,
  danger: palette.danger,
  success: palette.success,
};

export const SHADOW = shadow.card;

export const API_URL =
  (
    process.env as typeof process.env & {
      EXPO_PUBLIC_API_URL?: string;
    }
  ).EXPO_PUBLIC_API_URL ??
  (process.env.NODE_ENV === 'development' ? 'http://localhost:8000' : '');
