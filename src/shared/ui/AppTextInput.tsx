import type { Ref } from 'react';
import { TextInput, type TextInputInstance, type TextInputProps } from 'react-native';

import { useAppTheme } from '@/shared/theme/context';
import { typography } from '@/shared/theme/theme';

type AppTextInputProps = TextInputProps & {
  /** Typography token; every variant carries its own font family. */
  variant?: keyof typeof typography;
  ref?: Ref<TextInputInstance>;
};

/**
 * Text input counterpart of AppText: always applies a typography token (so the
 * field never falls back to the phone's system font) and a theme text color.
 */
export function AppTextInput({
  variant = 'body',
  style,
  placeholderTextColor,
  ref,
  ...rest
}: AppTextInputProps) {
  const { colors } = useAppTheme();

  return (
    <TextInput
      {...rest}
      ref={ref}
      placeholderTextColor={placeholderTextColor ?? colors.textFaint}
      style={[typography[variant], { color: colors.text }, style]}
    />
  );
}
