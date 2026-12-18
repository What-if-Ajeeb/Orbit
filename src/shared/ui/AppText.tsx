import { useEffect, useRef } from 'react';
import { Text, useColorScheme, type TextProps } from 'react-native';

import { useAppTheme } from '@/shared/theme/context';
import { darkColors, lightColors, typography } from '@/shared/theme/theme';

export type AppTextVariant = keyof typeof typography;

export type AppTextTone =
  | 'default'
  | 'muted'
  | 'faint'
  | 'accent'
  | 'danger'
  | 'success'
  | 'warning'
  | 'inverse';

type AppTextProps = TextProps & {
  /** Typography token; every variant carries its own font family. */
  variant?: AppTextVariant;
  /** Semantic theme color. */
  tone?: AppTextTone;
};

/**
 * One text primitive for the app: it always applies a typography token and a
 * theme color. If a crash surface renders above ThemeProvider, it falls back
 * to static palette colors instead of throwing and hiding the real error.
 */
function useThemeOrFallback() {
  try {
    return useAppTheme();
  } catch {
    return null;
  }
}

export function AppText({ variant = 'body', tone = 'default', style, ...rest }: AppTextProps) {
  const theme = useThemeOrFallback();
  const scheme = useColorScheme();
  const colors = theme?.colors ?? (scheme === 'light' ? lightColors : darkColors);
  const warned = useRef(false);

  useEffect(() => {
    if (!theme && __DEV__ && !warned.current) {
      warned.current = true;
      console.warn('AppText rendered without ThemeProvider; using static palette colors.');
    }
  }, [theme]);

  const toneColor: Record<AppTextTone, string> = {
    default: colors.text,
    muted: colors.textMuted,
    faint: colors.textFaint,
    accent: colors.accent,
    danger: colors.danger,
    success: colors.success,
    warning: colors.warning,
    inverse: colors.onInverse,
  };

  return <Text {...rest} style={[typography[variant], { color: toneColor[tone] }, style]} />;
}
