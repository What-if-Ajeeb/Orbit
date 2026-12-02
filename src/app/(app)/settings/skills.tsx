import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Sparkles, TriangleAlert } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { SettingsFeedback } from '@/components/settings/SettingsFeedback';
import { SettingsGroup } from '@/components/settings/SettingsGroup';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import {
  approveSkillProposal,
  listAgentAuthoredSkills,
  rejectSkillProposal,
  type AgentSkillSummary,
} from '@/lib/skills/proposals';
import { radius, spacing, typography } from '@/theme';

function ProposalCard({
  proposal,
  busy,
  onApprove,
  onReject,
}: {
  proposal: AgentSkillSummary;
  busy: boolean;
  onApprove?: (proposal: AgentSkillSummary) => void;
  onReject?: (proposal: AgentSkillSummary) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const pending = proposal.status === 'pending';

  return (
    <View style={styles.card} testID={`skill-proposal-${proposal.skillId}`}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleWrap}>
          <Text style={styles.cardTitle}>{proposal.name}</Text>
          <Text style={styles.cardMeta}>
            {proposal.skillId} · v{proposal.version}
          </Text>
        </View>
        <View style={[styles.badge, pending ? styles.badgePending : styles.badgeActive]}>
          <Text style={[styles.badgeText, pending ? styles.badgeTextPending : styles.badgeTextActive]}>
            {pending ? 'Pending' : 'Active'}
          </Text>
        </View>
      </View>

      <Text style={styles.cardDescription}>{proposal.description}</Text>

      {proposal.warnings.length > 0 ? (
        <View style={styles.warnings}>
          <View style={styles.warningTitleRow}>
            <TriangleAlert size={14} color={colors.warning} strokeWidth={2} />
            <Text style={styles.warningTitle}>Review notes</Text>
          </View>
          {proposal.warnings.map((warning, index) => (
            <Text key={`${warning.code}-${index}`} style={styles.warningText}>
              {warning.message}
            </Text>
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
    </View>
  );
}

export default function SkillsSettingsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const [skills, setSkills] = useState<AgentSkillSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSkills(await listAgentAuthoredSkills(db));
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
      setNotice(`${proposal.name} was rejected and removed.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The skill could not be rejected.');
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

  if (loading) {
    return <SettingsScreen title="Skills" loading />;
  }

  const pending = skills.filter((skill) => skill.status === 'pending');
  const active = skills.filter((skill) => skill.status === 'active');

  return (
    <SettingsScreen
      title="Skills"
      subtitle="The agent can propose a skill from work that succeeded. A proposal stays disabled until you approve it here."
      fallback="/settings"
    >
      <SettingsFeedback error={error} notice={notice} onDismissError={() => setError(null)} />

      {skills.length === 0 && !error ? (
        <SettingsGroup title="Agent skills">
          <View style={styles.empty}>
            <Sparkles size={20} color={colors.accent} strokeWidth={2} />
            <Text style={styles.emptyTitle}>No proposals yet</Text>
            <Text style={styles.emptyText}>
              When the agent notices a repeatable workflow, it can stage a data-only skill here.
              Proposals never contain code and never run before approval.
            </Text>
          </View>
        </SettingsGroup>
      ) : null}

      {pending.length > 0 ? (
        <SettingsGroup
          title={`Pending approval (${pending.length})`}
          description="Approve only workflows you understand and want the agent to reuse."
          footer="Approval activates the exact immutable version shown above. A rejected proposal is deleted."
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
            <ProposalCard key={proposal.skillId} proposal={proposal} busy={false} />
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
