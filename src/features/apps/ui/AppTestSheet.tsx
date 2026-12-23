import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type {
  AppActionInput,
  AppActionKind,
  AppRouteResult,
  RegisteredApp,
} from '@/engine/app-connector/types';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';
import { Button } from '@/shared/ui/Button';
import { TextField } from '@/shared/ui/TextField';

import { APP_ACTION_UI } from './appActionMeta';

const ERROR_LABELS: Record<string, string> = {
  app_not_connected: 'App not connected',
  app_ambiguous: 'More than one app matches',
  app_unavailable: 'App unavailable',
  action_not_supported: 'Action not supported',
  action_not_granted: 'Action not allowed yet',
  no_receiver: 'No app can open this',
  accessibility_disabled: 'Accessibility fallback is off',
  accessibility_requires_manual_step: 'You finish it in the app',
  confirmation_required: 'Confirmation required',
  native_unavailable: 'Not available in this build',
  invalid_request: 'Check the fields',
  launch_failed: 'Could not open the app',
  blocked_by_android: 'Android blocked it',
};

type AppTestSheetProps = {
  app: RegisteredApp | null;
  onClose: () => void;
  onDryRun: (input: AppActionInput) => Promise<AppRouteResult>;
};

/**
 * Dry-run only: it asks Android whether the action can be routed and shows
 * what would be prefilled. It never opens the app or sends anything.
 */
export function AppTestSheet({ app, onClose, onDryRun }: AppTestSheetProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const [action, setAction] = useState<AppActionKind>(app?.actions[0] ?? 'launch');
  const [recipient, setRecipient] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AppRouteResult | null>(null);

  if (!app) {
    return null;
  }

  const needsRecipient = action === 'send_message' || action === 'compose_email' || action === 'call';
  const needsSubject = action === 'compose_email' || action === 'create_note';
  const needsBody =
    action === 'send_message' ||
    action === 'compose_email' ||
    action === 'share' ||
    action === 'create_note';
  const needsUrl = action === 'open_url' || action === 'share';

  const run = async () => {
    setBusy(true);
    setResult(null);

    try {
      const next = await onDryRun({
        packageName: app.packageName,
        action,
        ...(recipient.trim() ? { recipient: recipient.trim() } : {}),
        ...(subject.trim() ? { subject: subject.trim() } : {}),
        ...(body.trim() ? { body: body.trim() } : {}),
        ...(url.trim() ? { url: url.trim() } : {}),
      });
      setResult(next);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      visible
      animationType="slide"
      transparent
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close test"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <AppText style={styles.title}>Test {app.appName}</AppText>
              <AppText style={styles.subtitle}>
                Checks the route only. Nothing opens and nothing is sent.
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close test"
              onPress={onClose}
              style={styles.close}
            >
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.chips}>
              {app.actions.map((entry) => {
                const meta = APP_ACTION_UI[entry];
                const selected = entry === action;

                return (
                  <Pressable
                    key={entry}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => {
                      setAction(entry);
                      setResult(null);
                    }}
                    style={({ pressed }) => [
                      styles.chip,
                      selected && styles.chipSelected,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name={meta.icon}
                      size={13}
                      color={selected ? colors.accent : colors.textMuted}
                    />
                    <AppText style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {meta.label}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>

            {needsRecipient ? (
              <TextField
                autoCapitalize="none"
                keyboardType={action === 'compose_email' ? 'email-address' : 'default'}
                label={action === 'call' ? 'Phone number' : 'Recipient'}
                onChangeText={setRecipient}
                placeholder={action === 'call' ? '+1 555 010 2000' : 'person@example.com'}
                value={recipient}
              />
            ) : null}

            {needsSubject ? (
              <TextField
                label="Subject"
                onChangeText={setSubject}
                placeholder="Optional subject"
                value={subject}
              />
            ) : null}

            {needsBody ? (
              <TextField
                inputStyle={styles.multiline}
                label="Text"
                multiline
                onChangeText={setBody}
                placeholder="The exact text that would be prefilled"
                value={body}
              />
            ) : null}

            {needsUrl ? (
              <TextField
                autoCapitalize="none"
                keyboardType="url"
                label="Link"
                onChangeText={setUrl}
                placeholder="https://example.com"
                value={url}
              />
            ) : null}

            <Button label="Run dry test" loading={busy} onPress={() => void run()} />

            {busy ? (
              <View style={styles.checking}>
                <ActivityIndicator color={colors.accent} size="small" />
                <AppText style={styles.checkingText}>Asking Android what can handle this…</AppText>
              </View>
            ) : null}

            {result?.ok ? (
              <View style={styles.successBox}>
                <View style={styles.resultTitleRow}>
                  <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                  <AppText style={styles.successTitle}>Ready to route</AppText>
                </View>
                <AppText style={styles.resultLine}>Route: {result.plan.candidate.label}</AppText>
                <AppText style={styles.resultLine}>
                  Opens: {result.plan.resolution.label}
                </AppText>
                <AppText style={styles.resultLine}>
                  Confirmation: {result.plan.requiresConfirmation ? 'required' : 'not required'}
                </AppText>
                {result.plan.userSteps.map((step) => (
                  <AppText key={step} style={styles.resultLine}>
                    · {step}
                  </AppText>
                ))}
              </View>
            ) : null}

            {result && !result.ok ? (
              <View style={styles.errorBox}>
                <View style={styles.resultTitleRow}>
                  <Ionicons name="alert-circle" size={16} color={colors.danger} />
                  <AppText style={styles.errorTitle}>
                    {ERROR_LABELS[result.code] ?? 'Could not route this'}
                  </AppText>
                </View>
                <AppText style={styles.errorText}>{result.message}</AppText>
                {result.candidates?.length ? (
                  <AppText style={styles.errorText}>
                    Matches: {result.candidates.map((entry) => entry.app.appName).join(', ')}
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    overlay: {
      backgroundColor: 'rgba(3, 6, 12, 0.58)',
      flex: 1,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      maxHeight: '88%',
      paddingTop: spacing.sm,
    },
    handle: {
      alignSelf: 'center',
      backgroundColor: colors.border,
      borderRadius: 2,
      height: 4,
      marginBottom: spacing.sm,
      width: 36,
    },
    header: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    headerCopy: {
      flex: 1,
      gap: 2,
    },
    title: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
      lineHeight: 23,
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    close: {
      alignItems: 'center',
      height: 44,
      justifyContent: 'center',
      width: 44,
    },
    content: {
      gap: spacing.sm + 2,
      padding: spacing.md,
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    chip: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: 4,
      minHeight: 44,
      paddingHorizontal: spacing.sm,
    },
    chipSelected: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    chipText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    chipTextSelected: {
      color: colors.accent,
    },
    multiline: {
      minHeight: 96,
      textAlignVertical: 'top',
    },
    checking: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
    },
    checkingText: {
      color: colors.textMuted,
      fontSize: 12,
    },
    successBox: {
      backgroundColor: colors.successSoft,
      borderRadius: radius.sm,
      gap: 3,
      padding: spacing.sm,
    },
    resultTitleRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 5,
    },
    successTitle: {
      color: colors.success,
      fontSize: 13,
      fontWeight: '700',
    },
    resultLine: {
      color: colors.text,
      fontSize: 12,
      lineHeight: 17,
    },
    errorBox: {
      backgroundColor: colors.dangerSoft,
      borderRadius: radius.sm,
      gap: 3,
      padding: spacing.sm,
    },
    errorTitle: {
      color: colors.danger,
      fontSize: 13,
      fontWeight: '700',
    },
    errorText: {
      color: colors.text,
      fontSize: 12,
      lineHeight: 17,
    },
    pressed: {
      opacity: 0.7,
    },
  });
