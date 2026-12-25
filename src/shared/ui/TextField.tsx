import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type Ref } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type TextStyle,
} from 'react-native';

import { layout, radius, spacing, typography } from '@/shared/theme/theme';


type TextFieldProps = Omit<TextInputProps, 'style'> & {
  label: string;
  hint?: string;
  inputRef?: Ref<TextInputInstance | null>;
  /** Extra style for the inner TextInput (for example a multiline height). */
  inputStyle?: StyleProp<TextStyle>;
};

export function TextField({
  label,
  hint,
  secureTextEntry,
  onFocus,
  onBlur,
  inputRef,
  inputStyle,
  ...props
}: TextFieldProps) {
  const { colors, isLight } = useAppTheme();
  const styles = useStyles(makeStyles);
  const [isFocused, setIsFocused] = useState(false);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const isPassword = Boolean(secureTextEntry);

  return (
    <View style={styles.field}>
      <Text style={[styles.label, isFocused && styles.labelFocused]}>{label}</Text>
      <View style={[styles.inputWrap, isFocused && styles.inputWrapFocused]}>
        <TextInput
          keyboardAppearance={isLight ? 'light' : 'dark'}
          {...props}
          ref={inputRef}
          accessibilityLabel={props.accessibilityLabel ?? label}
          secureTextEntry={isPassword && !isPasswordVisible}
          placeholderTextColor={colors.textFaint}
          selectionColor={colors.accent}
          style={[styles.input, inputStyle]}
          onFocus={(event) => {
            setIsFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setIsFocused(false);
            onBlur?.(event);
          }}
        />
        {isPassword ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isPasswordVisible ? 'Hide password' : 'Show password'}
            hitSlop={4}
            onPress={() => setIsPasswordVisible((visible) => !visible)}
            style={({ pressed }) => [styles.toggleButton, pressed && styles.togglePressed]}
          >
            <Ionicons
              name={isPasswordVisible ? 'eye-off-outline' : 'eye-outline'}
              size={19}
              color={colors.textMuted}
            />
          </Pressable>
        ) : null}
      </View>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
  field: {
    gap: spacing.xs + 2,
  },
  label: {
    color: colors.textMuted,
    ...typography.bodySmall,
    fontWeight: '600',
  },
  labelFocused: {
    color: colors.accent,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: layout.touchTarget + 6,
  },
  inputWrapFocused: {
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    color: colors.text,
    ...typography.body,
    paddingVertical: spacing.sm + 4,
  },
  toggleButton: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  togglePressed: {
    opacity: 0.6,
  },
  hint: {
    color: colors.textFaint,
    ...typography.caption,
  },
  });
