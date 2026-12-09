import { Text, type TextProps } from 'react-native';

import { useAppTheme } from '@/shared/theme/context';
import { typography } from '@/shared/theme/theme';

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
 * One text primitive for the app: it always applies a typography token (so no
 * text falls back to the phone's system font) and a theme color (so no screen
 * hard-codes a hex value). Screens can migrate incrementally.
 */
export function AppText({ variant = 'body', tone = 'default', style, ...rest }: AppTextProps) {
  const { colors } = useAppTheme();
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
