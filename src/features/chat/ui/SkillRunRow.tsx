import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, View } from 'react-native';

import type { ToolExecutionEvent, ToolExecutionStatus } from '@/engine/chat/chat-store';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

type StatusMeta = {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone: 'accent' | 'success' | 'danger' | 'warning';
};

const STATUS_META: Record<ToolExecutionStatus, StatusMeta> = {
  running: { label: 'Running', icon: 'sync-outline', tone: 'accent' },
  success: { label: 'Completed', icon: 'checkmark-circle-outline', tone: 'success' },
  error: { label: 'Failed', icon: 'alert-circle-outline', tone: 'danger' },
  denied: { label: 'Denied', icon: 'shield-outline', tone: 'danger' },
};

function statusFor(event: ToolExecutionEvent): StatusMeta {
  if (event.status === 'running' && event.policyDecision === 'ask') {
    return { label: 'Waiting for approval', icon: 'time-outline', tone: 'warning' };
  }

  return STATUS_META[event.status];
}

/**
 * One skill run, told in the person's terms: the skill name, what it does, its
 * live status and only the result or error text. Internal ids never render.
 */
export function SkillRunRow({ event }: { event: ToolExecutionEvent }) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const skill = event.skill;

  if (!skill) {
    return null;
  }

  const status = statusFor(event);
  const color =
    status.tone === 'success'
      ? colors.success
      : status.tone === 'danger'
        ? colors.danger
        : status.tone === 'warning'
          ? colors.warning
          : colors.accent;
  const duration =
    typeof event.durationMs === 'number' && event.durationMs > 0
      ? `${(event.durationMs / 1000).toFixed(1)}s`
      : null;

  return (
    <View
      accessibilityLabel={`Skill ${skill.name}: ${status.label}`}
      style={styles.row}
    >
      <View style={styles.icon}>
        <Ionicons name="sparkles-outline" size={15} color={colors.accent} />
      </View>

      <View style={styles.copy}>
        <View style={styles.titleRow}>
          <AppText numberOfLines={1} style={styles.name}>
            {skill.name}
          </AppText>
          <View style={styles.typePill}>
            <AppText style={styles.typeText}>Skill</AppText>
          </View>
        </View>

        <AppText numberOfLines={2} style={styles.description}>
          {skill.description}
        </AppText>

        <View style={styles.statusRow}>
          <Ionicons name={status.icon} size={13} color={color} />
          <AppText style={[styles.statusText, { color }]}>{status.label}</AppText>
          {duration ? <AppText style={styles.duration}>· {duration}</AppText> : null}
        </View>

        {event.detail && event.status !== 'running' ? (
          <AppText
            numberOfLines={3}
            style={[styles.detail, event.status === 'error' && styles.detailError]}
          >
            {event.detail}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      alignItems: 'flex-start',
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.sm,
      flexDirection: 'row',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    icon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.sm - 2,
      height: 26,
      justifyContent: 'center',
      marginTop: 1,
      width: 26,
    },
    copy: {
      flex: 1,
      gap: 2,
      minWidth: 0,
    },
    titleRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
    },
    name: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 13,
      fontWeight: '700',
    },
    typePill: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: 6,
      paddingVertical: 1,
    },
    typeText: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '600',
    },
    description: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 16,
    },
    statusRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 4,
      paddingTop: 1,
    },
    statusText: {
      fontSize: 11,
      fontWeight: '600',
    },
    duration: {
      color: colors.textFaint,
      fontSize: 11,
    },
    detail: {
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 15,
      paddingTop: 2,
    },
    detailError: {
      color: colors.danger,
    },
  });
