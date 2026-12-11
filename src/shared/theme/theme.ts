import { Platform, type ViewStyle } from 'react-native';

/**
 * ORBIT Design System — flat, warm and calm.
 *
 * - Warm neutral surfaces (no glass, no blur, no glow)
 * - One coral accent for brand moments (send button, selection, marks)
 * - Inverse "pill" primary buttons (light on dark, dark on light)
 * - Serif headings, system sans for everything else
 */
export const palette = {
  // Dark
  background: '#121212',
  surface: '#1E1E1D',
  surfaceAlt: '#262624',
  textPrimary: '#ECECEA',
  textSecondary: '#A19F9A',
  textFaint: '#8E8C87',
  coral: '#D97757',
  coralStrong: '#C6613F',
  blue: '#5B9BFF',
  success: '#5FCB8F',
  warning: '#E8B04A',
  danger: '#F0707F',
  white: '#FFFFFF',

  // Light
  ivory: '#FAF9F5',
  paper: '#FFFFFF',
  sand: '#F0EEE6',
  ink: '#141413',
  inkMuted: '#5E5D59',
  inkFaint: '#6B6A65',
  coralOnLight: '#B5502F',
  blueOnLight: '#2563EB',
  successOnLight: '#177A4C',
  warningOnLight: '#9A6200',
  dangerOnLight: '#B83243',
} as const;

/** Inter for body copy; serif and mono remain platform-native accents. */
export const fonts = {
  sans: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  serif: Platform.select({ ios: 'Georgia', default: 'serif' }) as string,
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }) as string,
} as const;

export const darkColors = {
  background: palette.background,
  backgroundElevated: palette.surface,
  surface: palette.surface,
  surfaceAlt: palette.surfaceAlt,
  border: 'rgba(255, 255, 255, 0.09)',
  borderFocus: palette.coral,
  text: palette.textPrimary,
  textMuted: palette.textSecondary,
  textFaint: palette.textFaint,
  accent: palette.coral,
  accentStrong: palette.coralStrong,
  accentSoft: 'rgba(217, 119, 87, 0.16)',
  success: palette.success,
  successSoft: 'rgba(95, 203, 143, 0.14)',
  warning: palette.warning,
  warningSoft: 'rgba(232, 176, 74, 0.14)',
  danger: palette.danger,
  dangerSoft: 'rgba(240, 112, 127, 0.14)',
  white: palette.white,
  /** Selection / toggles / links */
  blue: palette.blue,
  /** Inverse pill buttons: light on dark. */
  inverse: palette.textPrimary,
  onInverse: palette.background,
  // Legacy tokens still referenced by a few screens
  cyan: palette.blue,
  violet: palette.coral,
} as const;

export const lightColors = {
  background: palette.ivory,
  backgroundElevated: palette.paper,
  surface: palette.paper,
  surfaceAlt: palette.sand,
  border: 'rgba(20, 20, 19, 0.10)',
  borderFocus: palette.coralOnLight,
  text: palette.ink,
  textMuted: palette.inkMuted,
  textFaint: palette.inkFaint,
  accent: palette.coralOnLight,
  accentStrong: palette.coralOnLight,
  accentSoft: 'rgba(181, 80, 47, 0.10)',
  success: palette.successOnLight,
  successSoft: 'rgba(23, 122, 76, 0.12)',
  warning: palette.warningOnLight,
  warningSoft: 'rgba(154, 98, 0, 0.12)',
  danger: palette.dangerOnLight,
  dangerSoft: 'rgba(184, 50, 67, 0.10)',
  white: '#FFFFFF',
  blue: palette.blueOnLight,
  /** Inverse pill buttons: dark on light. */
  inverse: palette.ink,
  onInverse: palette.ivory,
  cyan: palette.blueOnLight,
  violet: palette.coralOnLight,
} as const;

export type AppColors = { [K in keyof typeof darkColors]: string };

/**
 * "Glass" tokens are kept under their old names so existing screens keep
 * working, but every value is now a flat, opaque surface. There is no blur.
 */
export const darkGlass = {
  blurMethod: 'dimezisBlurViewSdk31Plus' as const,
  blurReductionFactor: 5,
  intensity: 0,
  tint: 'dark' as const,
  fill: palette.surface,
  fillStrong: palette.surface,
  fillSoft: palette.surfaceAlt,
  border: 'rgba(255, 255, 255, 0.09)',
  borderBright: 'rgba(255, 255, 255, 0.09)',
  highlight: 'transparent',
  shadow: '#000000',
};

export const lightGlass = {
  ...darkGlass,
  tint: 'light' as const,
  fill: palette.paper,
  fillStrong: palette.paper,
  fillSoft: palette.sand,
  border: 'rgba(20, 20, 19, 0.10)',
  borderBright: 'rgba(20, 20, 19, 0.10)',
  highlight: 'transparent',
  shadow: palette.ink,
};

export type AppGlass = {
  blurMethod: 'dimezisBlurViewSdk31Plus';
  blurReductionFactor: number;
  intensity: number;
  tint: 'dark' | 'light';
  fill: string;
  fillStrong: string;
  fillSoft: string;
  border: string;
  borderBright: string;
  highlight: string;
  shadow: string;
};

/** Flat design: no drop shadows. */
export const darkGlassShadow: ViewStyle = {};
export const lightGlassShadow: ViewStyle = {};

export type AppShadow = ViewStyle;

// Backwards-compatible aliases
export const colors = darkColors;
export const glass = darkGlass;
export const glassShadow = darkGlassShadow;

export const radius = {
  sm: 12,
  md: 16,
  lg: 22,
  xl: 28,
  pill: 999,
} as const;

export const spacing = {
  xs: 6,
  sm: 10,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

/**
 * Typography scale. Headings keep the ORBIT serif in the components that use
 * them; body copy uses bundled Inter so rendering is consistent offline.
 */
export const typography = {
  display: { fontFamily: fonts.serif, fontSize: 34, lineHeight: 40, fontWeight: '600', letterSpacing: -0.8 },
  title: { fontFamily: fonts.serif, fontSize: 27, lineHeight: 33, fontWeight: '600', letterSpacing: -0.4 },
  /** Home greeting: 32/40 keeps descenders and commas inside the line box. */
  greeting: { fontFamily: fonts.serif, fontSize: 32, lineHeight: 40, fontWeight: '600', letterSpacing: -0.4 },
  section: { fontFamily: fonts.serif, fontSize: 18, lineHeight: 24, fontWeight: '600', letterSpacing: -0.2 },
  body: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, fontWeight: '400' },
  bodySmall: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 19, fontWeight: '400' },
  caption: { fontFamily: fonts.sans, fontSize: 12, lineHeight: 17, fontWeight: '400' },
  overline: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 1.4 },
  button: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  code: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 19, fontWeight: '500' },
} as const;

/** Interaction timing. Values are deliberately short and non-decorative. */
export const motion = {
  fast: 120,
  normal: 200,
  slow: 320,
} as const;

/** Layout rules shared by screens, lists and touch targets. */
export const layout = {
  gutter: 20,
  contentMaxWidth: 720,
  touchTarget: 48,
  iconButton: 44,
  cardPadding: 16,
} as const;

/** Restrained elevation tokens. Borders remain the primary separation cue. */
export const elevation = {
  none: {} as ViewStyle,
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  } as ViewStyle,
  raised: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 18,
    elevation: 6,
  } as ViewStyle,
} as const;
