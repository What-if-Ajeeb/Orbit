import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';

import { useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

type ChatRenameDialogProps = {
  visible: boolean;
  title: string;
  onCancel: () => void;
  onSave: (title: string) => void;
};

/** Native modal used on both platforms because Alert.prompt is Android-only. */
export function ChatRenameDialog({ visible, title, onCancel, onSave }: ChatRenameDialogProps) {
  const styles = useStyles(makeStyles);
  const [value, setValue] = useState(title);

  function save() {
    const clean = value.replace(/\s+/g, ' ').trim();

    if (clean) {
      onSave(clean);
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close rename dialog"
          onPress={onCancel}
          style={styles.backdropPress}
        />

        <View style={styles.card} accessibilityViewIsModal>
          <AppText accessibilityRole="header" style={styles.title}>
            Rename chat
          </AppText>
          <AppText style={styles.description}>Give this conversation a short, clear name.</AppText>

          <AppTextInput
            accessibilityLabel="Chat title"
            autoFocus
            maxLength={80}
            onChangeText={setValue}
            onSubmitEditing={save}
            returnKeyType="done"
            style={styles.input}
            value={value}
          />

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel rename"
              onPress={onCancel}
              style={({ pressed }) => [styles.button, styles.secondary, pressed && styles.pressed]}
            >
              <AppText style={styles.secondaryText}>Cancel</AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Save chat title"
              onPress={save}
              style={({ pressed }) => [styles.button, styles.primary, pressed && styles.pressed]}
            >
              <AppText style={styles.primaryText}>Save</AppText>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      alignItems: 'center',
      backgroundColor: 'rgba(3, 6, 12, 0.55)',
      flex: 1,
      justifyContent: 'center',
      padding: spacing.lg,
    },
    backdropPress: {
      bottom: 0,
      left: 0,
      position: 'absolute',
      right: 0,
      top: 0,
    },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: 1,
      gap: spacing.sm,
      maxWidth: 420,
      padding: spacing.lg,
      width: '100%',
      zIndex: 1,
    },
    title: {
      color: colors.text,
      ...typography.body,
    },
    description: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    input: {
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.sm,
      borderWidth: 1,
      color: colors.text,
      fontSize: 16,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    actions: {
      flexDirection: 'row',
      gap: spacing.sm,
      justifyContent: 'flex-end',
      marginTop: spacing.xs,
    },
    button: {
      alignItems: 'center',
      borderRadius: radius.pill,
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      minWidth: 88,
      paddingHorizontal: spacing.md,
    },
    secondary: {
      backgroundColor: colors.surfaceAlt,
    },
    primary: {
      backgroundColor: colors.accent,
    },
    secondaryText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    primaryText: {
      color: colors.white,
      fontSize: 14,
      fontWeight: '700',
    },
    pressed: {
      opacity: 0.8,
    },
  });
