import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import type { RegisteredApp } from '@/engine/app-connector/types';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/TextField';

type AppAliasDialogProps = {
  app: RegisteredApp | null;
  onClose: () => void;
  onSave: (aliases: string[]) => void;
};

/** Nicknames ORBIT matches when the person says an app name. */
export function AppAliasDialog({ app, onClose, onSave }: AppAliasDialogProps) {
  const styles = useStyles(makeStyles);
  const [value, setValue] = useState(() => app?.aliases.join(', ') ?? '');

  if (!app) {
    return null;
  }

  const save = () => {
    const aliases = value
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    onSave(aliases);
    onClose();
  };

  return (
    <Modal visible animationType="fade" transparent onRequestClose={onClose} accessibilityViewIsModal>
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close nickname editor"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.card}>
          <AppText style={styles.title}>Nicknames for {app.appName}</AppText>
          <AppText style={styles.subtitle}>
            Separate them with commas. ORBIT tries these before fuzzy matching the app name.
          </AppText>
          <TextField
            autoCapitalize="none"
            autoCorrect={false}
            label="Nicknames"
            onChangeText={setValue}
            placeholder="for example: chat, aabb"
            value={value}
          />
          <View style={styles.actions}>
            <Button label="Cancel" variant="secondary" onPress={onClose} style={styles.action} />
            <Button label="Save" onPress={save} style={styles.action} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    overlay: {
      alignItems: 'center',
      backgroundColor: 'rgba(3, 6, 12, 0.58)',
      flex: 1,
      justifyContent: 'center',
      padding: spacing.lg,
    },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: 1,
      gap: spacing.sm,
      maxWidth: 420,
      padding: spacing.md,
      width: '100%',
    },
    title: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
      lineHeight: 22,
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    actions: {
      flexDirection: 'row',
      gap: spacing.sm,
      paddingTop: spacing.xs,
    },
    action: {
      flex: 1,
    },
  });
