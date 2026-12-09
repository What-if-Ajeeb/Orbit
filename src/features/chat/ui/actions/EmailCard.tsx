import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import type { AgentActionRecord } from '@/engine/agent-actions/types';
import { radius, spacing } from '@/shared/theme/theme';

import { ApprovalCardNote } from './ApprovalCardNote';

type Props = {
  action: AgentActionRecord;
  busy: string | null;
  error: string | null;
  onSend: () => void;
  onOpenDetails: () => void;
};

function text(value: unknown, max = 10_000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function emailBodySummary(body: string): string {
  const firstLine = body
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);

  return firstLine ? firstLine.slice(0, 120) : 'No message body';
}

export function EmailCard({ action, busy, error, onSend, onOpenDetails }: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const [viewVisible, setViewVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const [postponed, setPostponed] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    []
  );
  const to = text(action.payload.to, 320);
  const cc = text(action.payload.cc, 320);
  const bcc = text(action.payload.bcc, 320);
  const subject = text(action.payload.subject, 200);
  const body = text(action.payload.body, 10_000);
  const completed = action.status === 'completed';
  const executing = action.status === 'executing' || busy === 'sending';
  const recipient = to || 'the recipient';
  const canSend =
    action.status === 'draft' ||
    action.status === 'approved' ||
    action.status === 'awaiting_approval';

  async function copyEmail() {
    try {
      await Clipboard.setStringAsync(`To: ${to}\nSubject: ${subject}\n\n${body}`);
    } catch (error) {
      console.warn('Could not copy the email.', error);
      return;
    }

    setCopied(true);

    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => {
      copyTimer.current = null;
      setCopied(false);
    }, 2_000);
  }

  return (
    <View
      accessibilityLabel={`Email draft: ${subject || 'no subject'}`}
      accessibilityRole="summary"
      style={styles.card}
    >
      <View style={styles.header}>
        <View style={styles.icon}>
          <Ionicons name="mail-outline" size={18} color={colors.accent} />
        </View>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>Email</Text>
          <Text numberOfLines={2} style={styles.headerTitle}>
            {subject || 'No subject'}
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Copy email"
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => void copyEmail()}
          style={styles.moreButton}
        >
          <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={17} color={colors.textFaint} />
        </Pressable>
        <Pressable
          accessibilityLabel="Open full action details"
          accessibilityRole="button"
          hitSlop={8}
          onPress={onOpenDetails}
          style={styles.moreButton}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={colors.textFaint} />
        </Pressable>
      </View>

      <View style={styles.details}>
        <DetailRow label="To" value={to || '—'} />
        {cc ? <DetailRow label="Cc" value={cc} /> : null}
        {bcc ? <DetailRow label="Bcc" value={bcc} /> : null}
        <DetailRow label="Subject" value={subject || '—'} />
        <DetailRow label="Message" value={emailBodySummary(body)} />
      </View>

      {completed ? (
        <View style={styles.successBox}>
          <View style={styles.successTitleRow}>
            <Ionicons name="checkmark-circle" size={18} color={colors.success} />
            <Text style={styles.successTitle}>Email sent!</Text>
          </View>
          <Text style={styles.successCopy}>Email sent to {recipient}.</Text>
          <View style={styles.successActions}>
            <Pressable
              accessibilityLabel="View sent email"
              accessibilityRole="button"
              onPress={() => setViewVisible(true)}
              style={({ pressed }) => [styles.pillButton, pressed && styles.pressed]}
            >
              <Ionicons name="mail-open-outline" size={15} color={colors.text} />
              <Text style={styles.pillText}>View Email</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Copy sent email"
              accessibilityRole="button"
              onPress={() => void copyEmail()}
              style={({ pressed }) => [styles.pillButton, pressed && styles.pressed]}
            >
              <Ionicons name="copy-outline" size={15} color={colors.text} />
              <Text style={styles.pillText}>{copied ? 'Copied' : 'Copy Email'}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {!completed && (action.status === 'rejected' || action.status === 'cancelled') ? (
        <View style={styles.noteBox}>
          <Ionicons name="information-circle-outline" size={15} color={colors.textMuted} />
          <Text style={styles.noteText}>Nothing was sent.</Text>
        </View>
      ) : null}

      {!completed && action.status === 'failed' ? (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
          <Text style={styles.errorText}>{action.error || 'The email could not be sent.'}</Text>
        </View>
      ) : null}

      {!completed && error ? (
        <View style={styles.errorBox}>
          <Ionicons name="warning-outline" size={15} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
          {canSend ? (
            <Pressable
              accessibilityLabel="Retry sending email"
              accessibilityRole="button"
              hitSlop={4}
              onPress={onSend}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {!completed && canSend && !postponed ? (
        <Text style={styles.consequence}>Will be sent to {recipient} from your account.</Text>
      ) : null}

      {!completed && canSend && postponed ? (
        <View style={styles.noteBox}>
          <Ionicons name="pause-circle-outline" size={15} color={colors.textMuted} />
          <Text style={styles.noteText}>Postponed. Nothing was sent.</Text>
          <Pressable
            accessibilityLabel="Review email again"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setPostponed(false)}
          >
            <Text style={styles.noteAction}>Review</Text>
          </Pressable>
        </View>
      ) : null}

      {!completed && canSend && !postponed ? (
        <View style={styles.actions}>
          <Pressable
            accessibilityLabel="Not now"
            accessibilityRole="button"
            onPress={() => setPostponed(true)}
            style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryText}>Not now</Text>
          </Pressable>
          <Pressable
            accessibilityLabel="Preview email"
            accessibilityRole="button"
            onPress={() => setViewVisible(true)}
            style={({ pressed }) => [styles.iconAction, pressed && styles.pressed]}
          >
            <Ionicons name="mail-open-outline" size={16} color={colors.text} />
          </Pressable>
          <Pressable
            accessibilityLabel={`Send email to ${recipient}`}
            accessibilityRole="button"
            disabled={busy !== null || executing}
            onPress={onSend}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.pressed,
              (busy !== null || executing) && styles.disabled,
            ]}
          >
            {executing ? (
              <ActivityIndicator color={colors.onInverse} size="small" />
            ) : (
              <>
                <Ionicons name="send" size={15} color={colors.onInverse} />
                <Text numberOfLines={1} style={styles.primaryText}>
                  Send to {recipient}
                </Text>
              </>
            )}
          </Pressable>
        </View>
      ) : null}

      {!completed && !canSend && action.status !== 'failed' ? (
        <View style={styles.noteBox}>
          <Ionicons name="time-outline" size={15} color={colors.textMuted} />
          <Text style={styles.noteText}>
            {action.status === 'executing'
              ? 'Sending this email…'
              : 'This email card is no longer active.'}
          </Text>
        </View>
      ) : null}

      <ApprovalCardNote />

      <Modal
        animationType="slide"
        onRequestClose={() => setViewVisible(false)}
        transparent
        visible={viewVisible}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text accessibilityRole="header" style={styles.modalTitle}>
                Email preview
              </Text>
              <Pressable
                accessibilityLabel="Close email preview"
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => setViewVisible(false)}
              >
                <Ionicons name="close" size={20} color={colors.textMuted} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.preview} style={styles.previewScroll}>
              <PreviewRow label="To" value={to || '—'} />
              {cc ? <PreviewRow label="Cc" value={cc} /> : null}
              {bcc ? <PreviewRow label="Bcc" value={bcc} /> : null}
              <PreviewRow label="Subject" value={subject || '—'} />
              <View style={styles.bodyBox}>
                <Text selectable style={styles.bodyText}>
                  {body || 'No message body'}
                </Text>
              </View>
            </ScrollView>
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void copyEmail()}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Ionicons name="copy-outline" size={15} color={colors.text} />
                <Text style={styles.secondaryText}>{copied ? 'Copied' : 'Copy'}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setViewVisible(false)}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.primaryText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text numberOfLines={2} style={styles.detailValue}>
        {value}
      </Text>
    </View>
  );
}

function PreviewRow({ label, value }: { label: string; value: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.previewRow}>
      <Text style={styles.previewLabel}>{label}</Text>
      <Text selectable style={styles.previewValue}>
        {value}
      </Text>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    card: {
      alignSelf: 'stretch',
      maxWidth: 440,
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      padding: spacing.md,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    icon: {
      width: 34,
      height: 34,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      backgroundColor: colors.accentSoft,
    },
    headerCopy: {
      flex: 1,
      gap: 1,
    },
    eyebrow: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1.2,
    },
    headerTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      lineHeight: 20,
    },
    moreButton: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    details: {
      gap: 7,
      paddingVertical: 2,
    },
    detailRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    detailLabel: {
      width: 62,
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 18,
    },
    detailValue: {
      flex: 1,
      color: colors.text,
      fontSize: 13,
      lineHeight: 18,
    },
    actions: {
      flexDirection: 'row',
      gap: spacing.xs,
      paddingTop: 2,
    },
    secondaryButton: {
      minHeight: 48,
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.sm,
    },
    secondaryText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    primaryButton: {
      minHeight: 48,
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderRadius: radius.sm,
      backgroundColor: colors.inverse,
      paddingHorizontal: spacing.sm,
    },
    primaryText: {
      color: colors.onInverse,
      fontSize: 13,
      fontWeight: '700',
    },
    disabled: {
      opacity: 0.6,
    },
    pressed: {
      opacity: 0.78,
    },
    successBox: {
      gap: spacing.xs,
      borderRadius: radius.sm,
      backgroundColor: colors.successSoft,
      padding: spacing.sm,
    },
    successTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    successTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
    },
    successCopy: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    successActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      paddingTop: 2,
    },
    pillButton: {
      minHeight: 34,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm,
    },
    pillText: {
      color: colors.text,
      fontSize: 11,
      fontWeight: '600',
    },
    noteBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.sm,
    },
    noteText: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    noteAction: {
      color: colors.accent,
      fontSize: 12,
      fontWeight: '700',
    },
    consequence: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    retryText: {
      color: colors.danger,
      fontSize: 12,
      fontWeight: '700',
    },
    retryButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconAction: {
      width: 42,
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
    },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      borderRadius: radius.sm,
      backgroundColor: colors.dangerSoft,
      padding: spacing.sm,
    },
    errorText: {
      flex: 1,
      color: colors.danger,
      fontSize: 12,
      lineHeight: 17,
    },
    modalBackdrop: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0, 0, 0, 0.45)',
    },
    modalCard: {
      maxHeight: '90%',
      gap: spacing.sm,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      backgroundColor: colors.surface,
      padding: spacing.md,
      paddingBottom: spacing.lg,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    modalTitle: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
    },
    previewScroll: {
      flexShrink: 1,
    },
    preview: {
      gap: spacing.xs,
      paddingVertical: spacing.xs,
    },
    previewRow: {
      gap: 2,
    },
    previewLabel: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1,
      textTransform: 'uppercase',
    },
    previewValue: {
      color: colors.text,
      fontSize: 13,
      lineHeight: 19,
    },
    bodyBox: {
      marginTop: spacing.xs,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.sm,
    },
    bodyText: {
      color: colors.text,
      fontSize: 13,
      lineHeight: 20,
    },
    modalActions: {
      flexDirection: 'row',
      gap: spacing.xs,
    },
  });
