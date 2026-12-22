import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Sparkles, TriangleAlert } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { Button } from '@/shared/ui/Button';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import {
  listRecentAgentSkillLifecycleEvents,
  type SkillLifecycleEvent,
  type SkillLifecycleEventKind,
} from '@/engine/skills/history';
import {
  approveSkillProposal,
  listAgentAuthoredSkills,
  rejectSkillProposal,
  rollbackAgentSkill,
  setAgentSkillEnabled,
  type AgentSkillSummary,
} from '@/engine/skills/proposals';
import { radius, spacing, typography } from '@/shared/theme/theme';
import { SettingsFeedback } from './SettingsFeedback';
import { SettingsGroup } from './SettingsGroup';
import { SettingsScreen } from './SettingsScreen';

const EVENT_LABEL: Record<SkillLifecycleEventKind, string> = {
  proposed: 'Proposed',
  approved: 'Approved',
  rejected: 'Rejected',
  enabled: 'Enabled',
  disabled: 'Disabled',
  rolled_back: 'Rolled back',
};

function historyLabel(event: SkillLifecycleEvent): string {
  const version = event.version ? ` · v${event.version}` : '';
  return `${EVENT_LABEL[event.event]} · ${event.skillId}${version}`;
}

function formatWhen(value: number): string {
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ProposalCard({
  proposal,
  busy,
  onApprove,
  onReject,
  onDisable,
  onEnable,
  onRollback,
}: {
  proposal: AgentSkillSummary;
  busy: boolean;
  onApprove?: (proposal: AgentSkillSummary) => void;
  onReject?: (proposal: AgentSkillSummary) => void;
  onDisable?: (proposal: AgentSkillSummary) => void;
  onEnable?: (proposal: AgentSkillSummary) => void;
  onRollback?: (proposal: AgentSkillSummary) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const pending = proposal.status === 'pending';
  const active = proposal.status === 'active';

  return (
    <View style={styles.card} testID={`skill-proposal-${proposal.skillId}`}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleWrap}>
          <AppText style={styles.cardTitle}>{proposal.name}</AppText>
          <AppText style={styles.cardMeta}>Version {proposal.version}</AppText>
        </View>
        <View
          style={[
            styles.badge,
            pending
              ? styles.badgePending
              : active
                ? styles.badgeActive
                : styles.badgeDisabled,
          ]}
        >
          <AppText
            style={[
              styles.badgeText,
              pending
                ? styles.badgeTextPending
                : active
                  ? styles.badgeTextActive
                  : styles.badgeTextDisabled,
            ]}
          >
            {pending ? 'Needs approval' : active ? 'Active' : 'Paused'}
          </AppText>
        </View>
      </View>

      <AppText style={styles.cardDescription}>{proposal.description}</AppText>

      {pending && proposal.manifest.capabilities.length > 0 ? (
        <View style={styles.capabilities}>
          <AppText style={styles.capabilityHeading}>When ORBIT uses it</AppText>
          {proposal.manifest.capabilities.slice(0, 3).map((capability) => (
            <AppText key={capability.name} style={styles.capabilityText}>
              · {capability.description}
            </AppText>
          ))}
        </View>
      ) : null}

      {proposal.warnings.length > 0 ? (
        <View style={styles.warnings}>
          <View style={styles.warningTitleRow}>
            <TriangleAlert size={14} color={colors.warning} strokeWidth={2} />
            <AppText style={styles.warningTitle}>Review notes</AppText>
          </View>
          {proposal.warnings.map((warning, index) => (
            <AppText key={`${warning.code}-${index}`} style={styles.warningText}>
              {warning.message}
            </AppText>
          ))}
        </View>
      ) : null}

      {pending && onApprove && onReject ? (
        <View style={styles.actions}>
          <Button
            label="Reject"
            variant="secondary"
            disabled={busy}
            onPress={() => onReject(proposal)}
            style={styles.action}
          />
          <Button
            label="Approve"
            loading={busy}
            disabled={busy}
            onPress={() => onApprove(proposal)}
            style={styles.action}
          />
        </View>
      ) : null}

      {active && onDisable ? (
        <View style={styles.actions}>
          <Button
            label="Pause"
            variant="secondary"
            disabled={busy}
            onPress={() => onDisable(proposal)}
            style={styles.action}
          />
          {proposal.canRollback && onRollback ? (
            <Button
              label="Roll back"
              variant="secondary"
              disabled={busy}
              onPress={() => onRollback(proposal)}
              style={styles.action}
            />
          ) : null}
        </View>
      ) : null}

      {proposal.status === 'disabled' && onEnable ? (
        <View style={styles.actions}>
          <Button
            label="Enable"
            loading={busy}
            disabled={busy}
            onPress={() => onEnable(proposal)}
            style={styles.action}
          />
        </View>
      ) : null}
    </View>
  );
}

export default function SkillsSettingsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const [skills, setSkills] = useState<AgentSkillSummary[]>([]);
  const [history, setHistory] = useState<SkillLifecycleEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextSkills, nextHistory] = await Promise.all([
        listAgentAuthoredSkills(db),
        listRecentAgentSkillLifecycleEvents(db, 20),
      ]);
      setSkills(nextSkills);
      setHistory(nextHistory);
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Skill proposals could not be loaded.'
      );
    } finally {
      setLoading(false);
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const approve = async (proposal: AgentSkillSummary) => {
    setBusyId(proposal.skillId);
    setError(null);
    setNotice(null);

    try {
      await approveSkillProposal(db, proposal.skillId);
      setNotice(`${proposal.name} is active. The agent can use it on the next turn.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The skill could not be approved.');
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (proposal: AgentSkillSummary) => {
    setBusyId(proposal.skillId);
    setError(null);
    setNotice(null);

    try {
      const removed = await rejectSkillProposal(db, proposal.skillId);
      if (!removed) throw new Error('This proposal is no longer pending.');
      setNotice(`${proposal.name} was rejected. The decision stays in the history.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The skill could not be rejected.');
    } finally {
      setBusyId(null);
    }
  };

  const setEnabled = async (proposal: AgentSkillSummary, enabled: boolean) => {
    setBusyId(proposal.skillId);
    setError(null);
    setNotice(null);

    try {
      const changed = await setAgentSkillEnabled(db, proposal.skillId, enabled);
      if (!changed) throw new Error('This skill is already in that state.');
      setNotice(
        enabled
          ? `${proposal.name} is active again.`
          : `${proposal.name} is paused. The agent will not use it.`
      );
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The skill could not be updated.');
    } finally {
      setBusyId(null);
    }
  };

  const rollback = async (proposal: AgentSkillSummary) => {
    setBusyId(proposal.skillId);
    setError(null);
    setNotice(null);

    try {
      const transition = await rollbackAgentSkill(db, proposal.skillId);
      setNotice(`${proposal.name} rolled back to v${transition.version}.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The skill could not be rolled back.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmReject = (proposal: AgentSkillSummary) => {
    Alert.alert(
      'Reject proposal?',
      `${proposal.name} will be removed. You can ask the agent to propose it again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reject',
          style: 'destructive',
          onPress: () => {
            void reject(proposal);
          },
        },
      ]
    );
  };

  const confirmRollback = (proposal: AgentSkillSummary) => {
    Alert.alert(
      'Roll back skill?',
      `${proposal.name} will switch to its previous approved version.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Roll back',
          style: 'destructive',
          onPress: () => {
            void rollback(proposal);
          },
        },
      ]
    );
  };

  if (loading) {
    return <SettingsScreen title="Skills" loading />;
  }

  const pending = skills.filter((skill) => skill.status === 'pending');
  const active = skills.filter((skill) => skill.status === 'active');
  const disabled = skills.filter((skill) => skill.status === 'disabled');

  return (
    <SettingsScreen
      title="Skills"
      subtitle="Skills are saved workflows ORBIT can reuse. You approve each one before it runs, and you can pause it any time."
      fallback="/settings"
    >
      <SettingsFeedback error={error} notice={notice} onDismissError={() => setError(null)} />

      {skills.length === 0 && history.length === 0 && !error ? (
        <SettingsGroup title="Agent skills">
          <View style={styles.empty}>
            <Sparkles size={20} color={colors.accent} strokeWidth={2} />
            <AppText style={styles.emptyTitle}>No proposals yet</AppText>
            <AppText style={styles.emptyText}>
              When ORBIT finds a workflow worth repeating, it proposes a skill here. Nothing runs
              until you approve it.
            </AppText>
          </View>
        </SettingsGroup>
      ) : null}

      {pending.length > 0 ? (
        <SettingsGroup
          title={`Pending approval (${pending.length})`}
          description="Approve only workflows you understand and want the agent to reuse."
          footer="Approval activates the exact immutable version shown above. A rejected proposal is removed, but its decision stays in the history."
        >
          {pending.map((proposal) => (
            <ProposalCard
              key={proposal.skillId}
              proposal={proposal}
              busy={busyId === proposal.skillId}
              onApprove={(entry) => void approve(entry)}
              onReject={confirmReject}
            />
          ))}
        </SettingsGroup>
      ) : null}

      {active.length > 0 ? (
        <SettingsGroup
          title={`Active agent skills (${active.length})`}
          description="These were approved by you and are available to the agent."
        >
          {active.map((proposal) => (
            <ProposalCard
              key={proposal.skillId}
              proposal={proposal}
              busy={busyId === proposal.skillId}
              onDisable={(entry) => void setEnabled(entry, false)}
              onRollback={confirmRollback}
            />
          ))}
        </SettingsGroup>
      ) : null}

      {disabled.length > 0 ? (
        <SettingsGroup
          title={`Paused agent skills (${disabled.length})`}
          description="Paused skills keep their approved version and history, but the agent cannot use them."
        >
          {disabled.map((proposal) => (
            <ProposalCard
              key={proposal.skillId}
              proposal={proposal}
              busy={busyId === proposal.skillId}
              onEnable={(entry) => void setEnabled(entry, true)}
            />
          ))}
        </SettingsGroup>
      ) : null}

      {history.length > 0 ? (
        <SettingsGroup
          title="Recent decisions"
          description="Every proposal, approval, pause, and rollback is stored locally."
        >
          {history.map((event) => (
            <View key={event.id} style={styles.historyRow}>
              <AppText style={styles.historyTitle}>{historyLabel(event)}</AppText>
              <AppText style={styles.historyMeta}>{formatWhen(event.createdAt)}</AppText>
            </View>
          ))}
        </SettingsGroup>
      ) : null}
    </SettingsScreen>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    card: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      gap: spacing.sm,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    cardTitleWrap: {
      flex: 1,
      gap: 2,
    },
    cardTitle: {
      color: colors.text,
      ...typography.body,
      fontWeight: '600',
    },
    cardMeta: {
      color: colors.textFaint,
      ...typography.caption,
    },
    cardDescription: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    capabilities: {
      gap: 2,
    },
    capabilityHeading: {
      color: colors.textFaint,
      ...typography.caption,
      fontWeight: '700',
    },
    capabilityText: {
      color: colors.textMuted,
      ...typography.caption,
    },
    badge: {
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      borderWidth: 1,
    },
    badgePending: {
      backgroundColor: colors.warningSoft,
      borderColor: `${colors.warning}47`,
    },
    badgeActive: {
      backgroundColor: colors.successSoft,
      borderColor: `${colors.success}47`,
    },
    badgeDisabled: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
    },
    badgeText: {
      ...typography.caption,
      fontWeight: '700',
    },
    badgeTextPending: {
      color: colors.warning,
    },
    badgeTextActive: {
      color: colors.success,
    },
    badgeTextDisabled: {
      color: colors.textMuted,
    },
    warnings: {
      gap: 4,
      backgroundColor: colors.warningSoft,
      borderRadius: radius.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
    },
    warningTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    warningTitle: {
      color: colors.warning,
      ...typography.caption,
      fontWeight: '700',
    },
    warningText: {
      color: colors.textMuted,
      ...typography.caption,
    },
    actions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: 2,
    },
    action: {
      flex: 1,
    },
    historyRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    historyTitle: {
      flex: 1,
      color: colors.text,
      ...typography.bodySmall,
    },
    historyMeta: {
      color: colors.textFaint,
      ...typography.caption,
    },
    empty: {
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.xl,
    },
    emptyTitle: {
      color: colors.text,
      ...typography.body,
      fontWeight: '600',
    },
    emptyText: {
      color: colors.textMuted,
      ...typography.bodySmall,
      textAlign: 'center',
    },
  });
