import { useSQLiteContext } from 'expo-sqlite';
import { HardDrive, LockKeyhole } from 'lucide-react-native';
import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/TextField';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing, typography } from '@/shared/theme/theme';

import {
  decryptBackupFile,
  encryptBackupPayload,
  validateBackupPassword,
} from '@/platform/backup/backup-crypto';
import { serializeEncryptedBackup } from '@/platform/backup/backup-format';
import { BackupError } from '@/platform/backup/backup-errors';
import type { BackupPayload, BackupSummary } from '@/platform/backup/backup-payload';
import {
  createEncryptedBackup,
  decodeImportedBackup,
  formatBackupSummary,
  pickBackupFile,
  restoreBackupPayload,
  shareBackupFile,
  writeBackupFile,
} from '@/platform/backup/backup-service';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

type BackupMode = 'export' | 'import';

type Props = {
  userId: number;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onFinished: (notice: string) => void;
  onError: (message: string | null) => void;
};

function backupErrorMessage(error: unknown): string {
  if (error instanceof BackupError) {
    return error.message;
  }

  return 'Could not complete the backup operation. Please try again.';
}

/** Export/import rows with a password prompt and destructive restore confirmation. */
export function EncryptedBackupGroup({
  userId,
  disabled,
  onBusyChange,
  onFinished,
  onError,
}: Props) {
  const db = useSQLiteContext();
  const styles = useStyles(makeStyles);
  const [mode, setMode] = useState<BackupMode | null>(null);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function open(nextMode: BackupMode) {
    if (disabled || busy) {
      return;
    }
    setPassword('');
    setConfirmation('');
    setModalError(null);
    setMode(nextMode);
  }

  function close() {
    if (busy) {
      return;
    }
    setMode(null);
    setPassword('');
    setConfirmation('');
    setModalError(null);
  }

  function releaseBusy() {
    setBusy(false);
    onBusyChange(false);
  }

  async function finishRestore(payload: BackupPayload) {
    try {
      const restored = await restoreBackupPayload(db, userId, payload);
      onFinished(`Backup restored: ${formatBackupSummary(restored)}.`);
    } catch (error) {
      onError(backupErrorMessage(error));
    } finally {
      releaseBusy();
    }
  }

  function confirmRestore(payload: BackupPayload, summary: BackupSummary) {
    Alert.alert(
      'Replace current account data?',
      `This replaces your current chats, tasks, memories and calendar with this backup (${formatBackupSummary(summary)}). Other accounts are not affected.`,
      [
        { text: 'Cancel', style: 'cancel', onPress: releaseBusy },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: () => {
            void finishRestore(payload);
          },
        },
      ],
      { cancelable: true, onDismiss: releaseBusy }
    );
  }

  async function handleSubmit() {
    if (!mode || busy) {
      return;
    }

    setModalError(null);

    if (mode === 'export') {
      const passwordError = validateBackupPassword(password);

      if (passwordError) {
        setModalError(passwordError);
        return;
      }

      if (password !== confirmation) {
        setModalError('Passwords do not match.');
        return;
      }
    } else if (password.length === 0) {
      setModalError('Enter the backup password.');
      return;
    }

    const activeMode = mode;
    let restoreStarted = false;
    setBusy(true);
    onBusyChange(true);
    onError(null);

    try {
      if (activeMode === 'export') {
        const prepared = await createEncryptedBackup(
          db,
          userId,
          password,
          async (plaintext, rawPassword, now) =>
            serializeEncryptedBackup(
              await encryptBackupPayload(plaintext, rawPassword, now)
            )
        );
        const file = await writeBackupFile(prepared);
        await shareBackupFile(file);
        setMode(null);
        setPassword('');
        setConfirmation('');
        onFinished(
          `Encrypted backup created: ${formatBackupSummary(prepared.summary)}.`
        );
      } else {
        const text = await pickBackupFile();

        if (text === null) {
          return;
        }

        const decoded = await decodeImportedBackup(
          text,
          password,
          decryptBackupFile
        );
        restoreStarted = true;
        setMode(null);
        setPassword('');
        setConfirmation('');
        confirmRestore(decoded.payload, decoded.summary);
      }
    } catch (error) {
      setModalError(backupErrorMessage(error));
    } finally {
      if (!restoreStarted) {
        releaseBusy();
      }
    }
  }

  const isExport = mode === 'export';

  return (
    <>
      <SettingsGroup
        title="Encrypted backup"
        footer="Backups cover chats, tasks, memories and calendar events. They are encrypted on-device with AES-256-GCM using your password; Orbit never sees the password."
      >
        <SettingsRow
          icon={LockKeyhole}
          title="Export encrypted backup"
          description="Create a password-protected .orbitbackup file and share it."
          value={busy && isExport ? 'Encrypting…' : 'Export'}
          showChevron={false}
          disabled={disabled || busy}
          onPress={() => open('export')}
        />
        <SettingsRow
          icon={HardDrive}
          title="Import encrypted backup"
          description="Restore a backup into this account, replacing current chats, tasks, memories and calendar."
          value={busy && mode === 'import' ? 'Restoring…' : 'Import'}
          showChevron={false}
          disabled={disabled || busy}
          onPress={() => open('import')}
        />
      </SettingsGroup>

      <Modal
        animationType="slide"
        transparent
        visible={mode !== null}
        onRequestClose={close}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.flex}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close backup dialog"
            onPress={close}
            style={styles.backdrop}
          >
            <Pressable style={styles.card} onPress={() => undefined}>
            <AppText accessibilityRole="header" style={styles.title}>
              {isExport ? 'Export encrypted backup' : 'Import encrypted backup'}
            </AppText>
            <AppText style={styles.description}>
              {isExport
                ? 'Choose a password (at least 8 characters). You will need it to restore this backup.'
                : 'Enter the password used when this backup was created.'}
            </AppText>

            <TextField
              label="Backup password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              editable={!busy}
              hint={
                isExport
                  ? 'Use a password you can remember; it cannot be recovered.'
                  : 'Only the correct password can decrypt this backup.'
              }
            />
            {isExport ? (
              <TextField
                label="Confirm password"
                value={confirmation}
                onChangeText={setConfirmation}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                editable={!busy}
              />
            ) : null}

            {modalError ? (
              <AppText accessibilityRole="alert" style={styles.error}>
                {modalError}
              </AppText>
            ) : null}

            <View style={styles.actions}>
              <Button
                label="Cancel"
                variant="secondary"
                disabled={busy}
                onPress={close}
              />
              <Button
                label={isExport ? 'Encrypt & share' : 'Choose backup file'}
                loading={busy}
                onPress={() => {
                  void handleSubmit();
                }}
              />
            </View>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    flex: {
      flex: 1,
    },
    backdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    card: {
      gap: spacing.md,
      backgroundColor: colors.background,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xl,
    },
    title: {
      color: colors.text,
      ...typography.title,
    },
    description: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    error: {
      color: colors.danger,
      ...typography.bodySmall,
    },
    actions: {
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
  });
