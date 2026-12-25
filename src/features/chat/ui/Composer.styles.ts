import { StyleSheet } from 'react-native';

import type { AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

export const COMPOSER_LINE_HEIGHT = 22;
export const COMPOSER_INPUT_VERTICAL_PADDING = 12;
export const COMPOSER_MIN_INPUT_HEIGHT =
  COMPOSER_LINE_HEIGHT + COMPOSER_INPUT_VERTICAL_PADDING * 2;
const COMPOSER_SIDE_PADDING = 12;

export const makeStyles = ({ colors, isLight }: AppTheme) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.xl,
      borderWidth: 1,
      paddingHorizontal: COMPOSER_SIDE_PADDING,
      paddingVertical: spacing.xs,
      ...(isLight
        ? {
            shadowColor: '#000000',
            shadowOpacity: 0.06,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 3 },
            elevation: 2,
          }
        : {}),
    },
    containerFocused: {
      borderColor: colors.accent,
    },
    attachmentStrip: {
      maxHeight: layout.iconButton,
      marginBottom: spacing.xs,
      maxWidth: '100%',
      minWidth: 0,
    },
    attachmentChip: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: 1,
      flexDirection: 'row',
      gap: spacing.xs,
      marginRight: spacing.xs,
      maxWidth: '100%',
      minWidth: 0,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    attachmentThumb: {
      backgroundColor: colors.surface,
      borderRadius: radius.sm,
      flexShrink: 0,
      height: 28,
      width: 28,
    },
    attachmentChipText: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 13,
      maxWidth: '100%',
      minWidth: 0,
    },
    mentionStrip: {
      maxHeight: layout.iconButton,
      marginBottom: spacing.xs,
      maxWidth: '100%',
      minWidth: 0,
    },
    mentionChip: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.pill,
      flexDirection: 'row',
      gap: spacing.xs,
      marginRight: spacing.xs,
      maxWidth: '100%',
      minWidth: 0,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    mentionChipText: {
      color: colors.accent,
      flexShrink: 1,
      fontSize: 12,
      fontWeight: '600',
      maxWidth: '100%',
      minWidth: 0,
    },
    mentionRemove: {
      alignItems: 'center',
      height: 32,
      justifyContent: 'center',
      width: 32,
    },
    mentionPicker: {
      flexGrow: 0,
      marginBottom: spacing.xs,
      maxHeight: layout.touchTarget,
      minHeight: layout.touchTarget,
    },
    mentionOption: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: 1,
      flexDirection: 'row',
      gap: spacing.xs,
      height: layout.touchTarget,
      marginRight: spacing.xs,
      paddingHorizontal: spacing.sm,
    },
    mentionOptionText: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 13,
      fontWeight: '600',
    },
    mentionNotice: {
      color: colors.warning,
      fontSize: 12,
      paddingHorizontal: spacing.xs,
      paddingBottom: spacing.xs,
    },
    voiceError: {
      color: colors.danger,
      fontSize: 12,
      paddingBottom: spacing.xs,
      paddingHorizontal: spacing.xs,
    },
    commandHints: {
      flexGrow: 0,
      marginBottom: spacing.xs,
      minHeight: layout.touchTarget,
    },
    commandHint: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.pill,
      height: layout.touchTarget,
      justifyContent: 'center',
      marginRight: spacing.xs,
      paddingHorizontal: spacing.sm,
    },
    commandText: {
      color: colors.accent,
      fontSize: 12,
      fontWeight: '700',
    },
    commandDescription: {
      color: colors.textFaint,
      fontSize: 10,
    },
    inputRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
      minHeight: COMPOSER_MIN_INPUT_HEIGHT,
    },
    input: {
      color: colors.text,
      flex: 1,
      fontSize: 16,
      lineHeight: COMPOSER_LINE_HEIGHT,
      minHeight: COMPOSER_MIN_INPUT_HEIGHT,
      minWidth: 0,
      paddingHorizontal: 0,
      paddingVertical: COMPOSER_INPUT_VERTICAL_PADDING,
    },
    counter: {
      color: colors.textMuted,
      fontSize: 11,
      paddingHorizontal: spacing.xs,
      paddingTop: 2,
      textAlign: 'right',
    },
    counterFull: {
      color: colors.danger,
    },
    addButton: {
      alignItems: 'center',
      borderRadius: radius.pill,
      flexShrink: 0,
      height: layout.iconButton,
      justifyContent: 'center',
      width: 32,
    },
    iconButton: {
      alignItems: 'center',
      borderRadius: radius.pill,
      flexShrink: 0,
      height: layout.iconButton,
      justifyContent: 'center',
      width: layout.iconButton,
    },
    actionFace: {
      alignItems: 'center',
      borderRadius: radius.pill,
      height: 38,
      justifyContent: 'center',
      width: 38,
    },
    listeningButton: {
      backgroundColor: colors.accentSoft,
    },
    listeningHalo: {
      position: 'absolute',
      top: 4,
      right: 4,
      bottom: 4,
      left: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.accentSoft,
    },
    stopButton: {
      backgroundColor: colors.inverse,
    },
    voiceModeButton: {
      backgroundColor: colors.inverse,
    },
    sendEnabled: {
      // One dark round primary action, matching voice mode and stop.
      backgroundColor: colors.inverse,
    },
    sendDisabled: {
      backgroundColor: colors.surfaceAlt,
    },
    disabled: {
      opacity: 0.5,
    },
    pressed: {
      opacity: 0.8,
    },
    placeholder: {
      color: colors.textFaint,
    },
    selection: {
      color: colors.accent,
    },
    icon: {
      color: colors.accent,
    },
    iconStrong: {
      color: colors.text,
    },
    iconMuted: {
      color: colors.textMuted,
    },
    iconAccent: {
      color: colors.accent,
    },
    iconOnInverse: {
      color: colors.onInverse,
    },
    iconFaint: {
      color: colors.textFaint,
    },
  });
