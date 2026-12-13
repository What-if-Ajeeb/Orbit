import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

import { ApprovalCardNote } from './ApprovalCardNote';

export type ApprovalCardRow = {
  label: string;
  value: string;
  hint?: string;
  mono?: boolean;
};

export type ApprovalCardAttachment = {
  name: string;
  size?: number;
};

type ApprovalCardFrameProps = {
  accessibilityLabel: string;
  typeLabel: string;
  typeIcon: keyof typeof Ionicons.glyphMap;
  title: string;
  headerActions?: ReactNode;
  rows?: ApprovalCardRow[];
  body?: string;
  attachment?: ApprovalCardAttachment | null;
  effectLine?: string;
  children?: ReactNode;
  footer?: ReactNode;
};

function formatBytes(size?: number): string {
  if (size === undefined || !Number.isFinite(size) || size <= 0) {
    return '';
  }

  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function Body({ body }: { body: string }) {
  const styles = useStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);
  const canExpand = body.length > 180 || body.split('\n').length > 4;

  return (
    <View style={styles.bodyBlock}>
      <AppText numberOfLines={expanded ? undefined : 4} style={styles.bodyText} variant="bodySmall">
        {body}
      </AppText>
      {canExpand ? (
        <Pressable
          accessibilityLabel={expanded ? 'Show less message' : 'Show more message'}
          accessibilityRole="button"
          hitSlop={6}
          onPress={() => setExpanded((value) => !value)}
          style={styles.bodyToggle}
        >
          <AppText style={styles.bodyToggleText} variant="caption">
            {expanded ? 'Show less' : 'Show more'}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ApprovalCardFrame({
  accessibilityLabel,
  typeLabel,
  typeIcon,
  title,
  headerActions,
  rows = [],
  body,
  attachment,
  effectLine,
  children,
  footer,
}: ApprovalCardFrameProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const size = formatBytes(attachment?.size);

  return (
    <View accessibilityLabel={accessibilityLabel} accessibilityRole="summary" style={styles.card}>
      <View style={styles.header}>
        <View style={styles.typeIcon}>
          <Ionicons name={typeIcon} size={18} color={colors.accent} />
        </View>
        <View style={styles.headerCopy}>
          <AppText style={styles.eyebrow} variant="caption">
            {typeLabel}
          </AppText>
          <AppText numberOfLines={2} style={styles.title} variant="bodySmall">
            {title}
          </AppText>
        </View>
        {headerActions ? <View style={styles.headerActions}>{headerActions}</View> : null}
      </View>

      {rows.length > 0 ? (
        <View style={styles.rows}>
          {rows.map((row) => (
            <View key={`${row.label}-${row.value}`} style={styles.row}>
              <AppText style={styles.rowLabel} tone="muted" variant="caption">
                {row.label}
              </AppText>
              <AppText style={[styles.rowValue, row.mono && styles.mono]} variant="bodySmall">
                {row.value}
                {row.hint ? <AppText style={styles.rowHint}> ({row.hint})</AppText> : null}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}

      {body ? <Body body={body} /> : null}

      {attachment ? (
        <View style={styles.attachment} testID="approval-attachment">
          <Ionicons name="document-text-outline" size={15} color={colors.textMuted} />
          <AppText numberOfLines={1} style={styles.attachmentName} variant="caption">
            {attachment.name}
          </AppText>
          {size ? (
            <AppText style={styles.attachmentSize} tone="faint" variant="caption">
              {size}
            </AppText>
          ) : null}
        </View>
      ) : null}

      {effectLine ? (
        <View style={styles.effectRow}>
          <Ionicons name="arrow-forward-circle-outline" size={15} color={colors.textMuted} />
          <AppText style={styles.effect} tone="muted" variant="caption">
            {effectLine}
          </AppText>
        </View>
      ) : null}

      {children}

      {footer ? <View style={styles.footer}>{footer}</View> : null}

      <ApprovalCardNote />
    </View>
  );
}

type ApprovalErrorProps = {
  message: string;
  canRetry: boolean;
  onRetry?: () => void;
  retryLabel?: string;
  retryDisabled?: boolean;
  checkWhere?: string;
};

/** Retry only when nothing external could have happened. */
export function ApprovalError({
  message,
  canRetry,
  onRetry,
  retryLabel = 'Retry',
  retryDisabled = false,
  checkWhere = 'the destination',
}: ApprovalErrorProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.errorBox}>
      <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
      <View style={styles.errorCopy}>
        <AppText style={styles.errorText} variant="caption">
          {canRetry ? message : `Could not confirm. Check ${checkWhere} before trying again.`}
        </AppText>
        {canRetry && onRetry ? (
          <Pressable
            accessibilityLabel={retryLabel}
            accessibilityRole="button"
            disabled={retryDisabled}
            hitSlop={4}
            onPress={onRetry}
            style={[styles.retryButton, retryDisabled && styles.disabled]}
          >
            <AppText style={styles.retryText} variant="caption">
              Retry
            </AppText>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    card: {
      alignSelf: 'stretch',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: 1,
      gap: spacing.sm,
      maxWidth: 440,
      padding: spacing.md,
    },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
    },
    typeIcon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.sm,
      height: 34,
      justifyContent: 'center',
      width: 34,
    },
    headerCopy: {
      flex: 1,
      gap: 1,
      minWidth: 0,
    },
    eyebrow: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 1.2,
      textTransform: 'uppercase',
    },
    title: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      lineHeight: 20,
    },
    headerActions: {
      alignItems: 'center',
      flexDirection: 'row',
    },
    rows: {
      gap: 7,
      paddingVertical: 2,
    },
    row: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.sm,
    },
    rowLabel: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 18,
      width: 62,
    },
    rowValue: {
      color: colors.text,
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
    },
    rowHint: {
      color: colors.textMuted,
    },
    mono: {
      fontFamily: 'monospace',
    },
    bodyBlock: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.sm,
      gap: 4,
      padding: spacing.sm,
    },
    bodyText: {
      color: colors.text,
      lineHeight: 20,
    },
    bodyToggle: {
      alignSelf: 'flex-start',
      minHeight: 32,
      justifyContent: 'center',
    },
    bodyToggleText: {
      color: colors.accent,
      fontWeight: '700',
    },
    attachment: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.sm,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: spacing.xs,
      minHeight: 36,
      paddingHorizontal: spacing.sm,
    },
    attachmentName: {
      color: colors.text,
      flex: 1,
      minWidth: 0,
    },
    attachmentSize: {
      color: colors.textFaint,
    },
    effectRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 6,
      paddingHorizontal: 1,
    },
    effect: {
      flex: 1,
      color: colors.textMuted,
    },
    footer: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      paddingTop: 2,
    },
    errorBox: {
      alignItems: 'flex-start',
      backgroundColor: colors.dangerSoft,
      borderRadius: radius.sm,
      flexDirection: 'row',
      gap: 6,
      padding: spacing.sm,
    },
    errorCopy: {
      flex: 1,
      gap: 2,
    },
    errorText: {
      color: colors.danger,
      lineHeight: 17,
    },
    retryButton: {
      alignSelf: 'flex-start',
      justifyContent: 'center',
      minHeight: 32,
    },
    retryText: {
      color: colors.danger,
      fontWeight: '700',
    },
    disabled: {
      opacity: 0.5,
    },
  });
