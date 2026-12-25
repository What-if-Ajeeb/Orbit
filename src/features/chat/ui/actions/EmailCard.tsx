import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import type { AgentActionRecord } from '@/engine/agent-actions/types';
import { radius, spacing } from '@/shared/theme/theme';

import {
  ApprovalCardFrame,
  ApprovalError,
  type ApprovalCardAttachment,
} from './ApprovalCardFrame';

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

function emailAttachment(payload: Record<string, unknown>): ApprovalCardAttachment | null {
  const raw = payload.attachments ?? payload.attachment;
  const first = Array.isArray(raw) ? raw[0] : raw;

  if (!first || typeof first !== 'object') {
    return null;
  }

  const record = first as Record<string, unknown>;
  const name = text(record.name, 200);

  if (!name) {
    return null;
  }

  const size = Number(record.size);
  return { name, size: Number.isFinite(size) && size > 0 ? size : undefined };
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

  const footer =
    !completed && canSend && !postponed ? (
      <View style={styles.actions}>
        <Pressable
          accessibilityLabel="Not now"
          accessibilityRole="button"
          onPress={() => setPostponed(true)}
          style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        >
          <AppText style={styles.secondaryText}>Not now</AppText>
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
              <AppText numberOfLines={1} style={styles.primaryText}>
                Send to {recipient}
              </AppText>
            </>
          )}
        </Pressable>
      </View>
    ) : null;

  return (
    <>
    <ApprovalCardFrame
      accessibilityLabel={`Email draft: ${subject || 'no subject'}`}
      typeLabel="Email"
      typeIcon="mail-outline"
      title={subject || 'No subject'}
      headerActions={
        <>
          <Pressable
            accessibilityLabel="Copy email"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => void copyEmail()}
            style={styles.moreButton}
          >
            <Ionicons
              name={copied ? 'checkmark' : 'copy-outline'}
              size={17}
              color={colors.textFaint}
            />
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
        </>
      }
      rows={[
        { label: 'To', value: to || '—' },
        ...(cc ? [{ label: 'Cc', value: cc }] : []),
        ...(bcc ? [{ label: 'Bcc', value: bcc }] : []),
        { label: 'Subject', value: subject || '—' },
      ]}
      body={body || 'No message body'}
      attachment={emailAttachment(action.payload)}
      effectLine={canSend ? `Sends from your account to ${recipient}` : undefined}
      footer={footer}
    >

      {completed ? (
        <View style={styles.successBox}>
          <View style={styles.successTitleRow}>
            <Ionicons name="checkmark-circle" size={18} color={colors.success} />
            <AppText style={styles.successTitle}>Email sent!</AppText>
          </View>
          <AppText style={styles.successCopy}>Email sent to {recipient}.</AppText>
          <View style={styles.successActions}>
            <Pressable
              accessibilityLabel="View sent email"
              accessibilityRole="button"
              onPress={() => setViewVisible(true)}
              style={({ pressed }) => [styles.pillButton, pressed && styles.pressed]}
            >
              <Ionicons name="mail-open-outline" size={15} color={colors.text} />
              <AppText style={styles.pillText}>View Email</AppText>
            </Pressable>
            <Pressable
              accessibilityLabel="Copy sent email"
              accessibilityRole="button"
              onPress={() => void copyEmail()}
              style={({ pressed }) => [styles.pillButton, pressed && styles.pressed]}
            >
              <Ionicons name="copy-outline" size={15} color={colors.text} />
              <AppText style={styles.pillText}>{copied ? 'Copied' : 'Copy Email'}</AppText>
            </Pressable>
          </View>
        </View>
      ) : null}

      {!completed && (action.status === 'rejected' || action.status === 'cancelled') ? (
        <View style={styles.noteBox}>
          <Ionicons name="information-circle-outline" size={15} color={colors.textMuted} />
          <AppText style={styles.noteText}>Nothing was sent.</AppText>
        </View>
      ) : null}

      {!completed && (error || action.error || action.status === 'failed') ? (
        <ApprovalError
          message={error || action.error || 'The email could not be sent.'}
          canRetry={
            Boolean(error) &&
            !action.error &&
            canSend &&
            action.status !== 'failed' &&
            action.status !== 'executing'
          }
          onRetry={onSend}
          retryLabel="Retry sending email"
          retryDisabled={busy !== null || executing}
          checkWhere="your sent mail"
        />
      ) : null}

      {!completed && canSend && postponed ? (
        <View style={styles.noteBox}>
          <Ionicons name="pause-circle-outline" size={15} color={colors.textMuted} />
          <AppText style={styles.noteText}>Postponed. Nothing was sent.</AppText>
          <Pressable
            accessibilityLabel="Review email again"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setPostponed(false)}
          >
            <AppText style={styles.noteAction}>Review</AppText>
          </Pressable>
        </View>
      ) : null}

      {!completed && !canSend && action.status !== 'failed' ? (
        <View style={styles.noteBox}>
          <Ionicons name="time-outline" size={15} color={colors.textMuted} />
          <AppText style={styles.noteText}>
            {action.status === 'executing'
              ? 'Sending this email…'
              : 'This email card is no longer active.'}
          </AppText>
        </View>
      ) : null}

    </ApprovalCardFrame>

      <Modal
        animationType="slide"
        onRequestClose={() => setViewVisible(false)}
        transparent
        visible={viewVisible}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <AppText accessibilityRole="header" style={styles.modalTitle}>
                Email preview
              </AppText>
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
                <AppText selectable style={styles.bodyText}>
                  {body || 'No message body'}
                </AppText>
              </View>
            </ScrollView>
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void copyEmail()}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Ionicons name="copy-outline" size={15} color={colors.text} />
                <AppText style={styles.secondaryText}>{copied ? 'Copied' : 'Copy'}</AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setViewVisible(false)}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                <AppText style={styles.primaryText}>Close</AppText>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function PreviewRow({ label, value }: { label: string; value: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.previewRow}>
      <AppText style={styles.previewLabel}>{label}</AppText>
      <AppText selectable style={styles.previewValue}>
        {value}
      </AppText>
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
      flex: 1, minWidth: 0, flexDirection: 'row',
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
