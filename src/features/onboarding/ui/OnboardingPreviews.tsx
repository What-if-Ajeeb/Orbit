import {
  Bell,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  FileText,
  Flag,
  KeyRound,
  ListChecks,
  Lock,
  MessageSquare,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  type LucideIcon,
} from 'lucide-react-native';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import Svg, { Circle, Line } from 'react-native-svg';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { elevation, fonts, radius, spacing } from '@/shared/theme/theme';

import { FeaturePreviewCard } from '@/features/onboarding/ui/FeaturePreviewCard';

const INSIGHTS: { label: string; icon: LucideIcon }[] = [
  { label: 'Your goals', icon: Target },
  { label: 'Your work', icon: Briefcase },
  { label: 'Your schedule', icon: CalendarDays },
  { label: 'Your priorities', icon: Flag },
];

const CARD_POSITIONS: ViewStyle[] = [
  { left: 0, top: 0, transform: [{ rotate: '-4deg' }] },
  { right: 0, top: 52, transform: [{ rotate: '3deg' }] },
  { left: 10, top: 116, transform: [{ rotate: '-2deg' }] },
  { right: 6, top: 176, transform: [{ rotate: '1deg' }] },
];

/** Four softly layered cards that suggest context without inventing data. */
export function InsightCards() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.stack}
    >
      {INSIGHTS.map((item, index) => {
        const Icon = item.icon;
        const alternate = index % 2 === 1;

        return (
          <View key={item.label} style={[styles.insightCard, CARD_POSITIONS[index]]}>
            <View style={[styles.insightIcon, alternate && styles.insightIconAlt]}>
              <Icon
                size={17}
                color={alternate ? colors.textMuted : colors.accent}
                strokeWidth={2}
              />
            </View>
            <AppText style={styles.insightLabel}>{item.label}</AppText>
            <View style={styles.insightDot} />
          </View>
        );
      })}
    </View>
  );
}

/** Clock + notification preview. The caption keeps the capability honest. */
export function ProactivePreview() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.proactive}
    >
      <View style={styles.clockWrap}>
        <View style={styles.clockGlow} />
        <Svg height={196} viewBox="0 0 220 220" width={196}>
          <Circle
            cx="110"
            cy="110"
            fill={colors.surface}
            r="88"
            stroke={colors.border}
            strokeWidth={1.2}
          />
          <Circle
            cx="110"
            cy="110"
            fill="none"
            r="72"
            stroke={colors.border}
            strokeDasharray="2 7"
            strokeWidth={1}
          />

          {Array.from({ length: 12 }, (_, index) => {
            const angle = ((index * 30 - 90) * Math.PI) / 180;
            const major = index % 3 === 0;
            const inner = major ? 74 : 77;
            const outer = 82;

            return (
              <Line
                key={index}
                stroke={major ? colors.textFaint : colors.border}
                strokeWidth={major ? 1.6 : 1}
                x1={110 + Math.cos(angle) * inner}
                x2={110 + Math.cos(angle) * outer}
                y1={110 + Math.sin(angle) * inner}
                y2={110 + Math.sin(angle) * outer}
              />
            );
          })}

          <Line
            stroke={colors.text}
            strokeLinecap="round"
            strokeWidth={5}
            x1="110"
            x2="110"
            y1="110"
            y2="62"
          />
          <Line
            stroke={colors.accent}
            strokeLinecap="round"
            strokeWidth={4}
            x1="110"
            x2="148"
            y1="110"
            y2="97"
          />
          <Circle cx="110" cy="110" fill={colors.text} r="5.5" />
          <Circle cx="186" cy="66" fill={colors.accent} r="7" />
          <Circle cx="186" cy="66" fill={colors.surface} r="2.5" />
        </Svg>

        <View style={styles.clockBadge}>
          <Sparkles size={14} color={colors.accent} strokeWidth={2} />
        </View>
      </View>

      <View style={styles.notification}>
        <View style={styles.notificationIcon}>
          <Bell size={16} color={colors.accent} strokeWidth={2} />
        </View>
        <View style={styles.notificationCopy}>
          <AppText style={styles.notificationEyebrow}>ORBIT · JUST NOW</AppText>
          <AppText style={styles.notificationTitle}>Prepped your 2 PM</AppText>
          <AppText style={styles.notificationBody}>Your meeting brief is ready to review.</AppText>
        </View>
        <View style={styles.notificationDot} />
      </View>

      <View style={styles.captionRow}>
        <Lock size={12} color={colors.textFaint} strokeWidth={2} />
        <AppText style={styles.caption}>Uses only the apps and permissions you connect.</AppText>
      </View>
    </View>
  );
}

const ACTIONS: { title: string; description: string; icon: LucideIcon }[] = [
  {
    title: 'Provide an instruction',
    description: 'Explain the task or desired outcome.',
    icon: MessageSquare,
  },
  {
    title: 'Plan the work',
    description: 'Identify the steps required.',
    icon: ListChecks,
  },
  {
    title: 'Gather information',
    description: 'Access relevant data through connected tools and plugins.',
    icon: Search,
  },
  {
    title: 'Prepare the result',
    description: 'Create a summary, report or other requested output.',
    icon: FileText,
  },
  {
    title: 'Review the outcome',
    description: 'Verify the information and approve consequential actions when required.',
    icon: CheckCircle2,
  },
];

/** A quiet five-step timeline that explains the agent loop. */
export function ActionPlanPreview() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.actionPreview}>
      <View style={styles.planCard}>
        <View style={styles.planLine} />
        {ACTIONS.map((action, index) => (
          <View
            key={action.title}
            style={[
              styles.planRow,
              index < ACTIONS.length - 1 && styles.planRowDivider,
            ]}
          >
            <FeaturePreviewCard
              accent
              description={action.description}
              icon={action.icon}
              title={action.title}
            />
          </View>
        ))}
      </View>

      <View style={styles.captionRow}>
        <Lock size={12} color={colors.textFaint} strokeWidth={2} />
        <AppText style={styles.caption}>
          ORBIT operates in a local-based environment, allowing delegated tasks to continue in the background.
        </AppText>
      </View>
    </View>
  );
}

const PRINCIPLES: { title: string; description: string; icon: LucideIcon }[] = [
  {
    title: 'Secure & Private',
    description: 'Your data stays on this device.',
    icon: ShieldCheck,
  },
  {
    title: 'Permission Aware',
    description: 'ORBIT asks before it acts.',
    icon: KeyRound,
  },
  {
    title: 'Fully Controllable',
    description: 'Review, approve or stop anytime.',
    icon: SlidersHorizontal,
  },
];

/**
 * A realistic approval card, deliberately inert. It explains the control model
 * without pretending an action is waiting.
 */
export function ControlPreview() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.control}>
      <View
        accessibilityLabel="Preview of an approval request. Send meeting update? Review or approve. This is not interactive."
        accessible
        style={styles.approvalCard}
      >
        <View style={styles.approvalTop}>
          <View style={styles.approvalIcon}>
            <Send size={16} color={colors.accent} strokeWidth={2} />
          </View>
          <View style={styles.approvalBadge}>
            <AppText style={styles.approvalBadgeText}>PREVIEW</AppText>
          </View>
        </View>

        <AppText style={styles.approvalTitle}>Send meeting update?</AppText>
        <AppText style={styles.approvalMeta}>To: Product team · Today, 4:30 PM</AppText>
        <AppText style={styles.approvalBody}>
          ORBIT wants to send the drafted update to your connected calendar.
        </AppText>

        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
          style={styles.approvalActions}
        >
          <View style={styles.secondaryButton}>
            <AppText style={styles.secondaryButtonText}>Review</AppText>
          </View>
          <View style={styles.primaryButton}>
            <AppText style={styles.primaryButtonText}>Approve</AppText>
          </View>
        </View>

        <AppText style={styles.approvalNote}>Preview only — nothing will be sent.</AppText>
      </View>

      <View style={styles.principles}>
        {PRINCIPLES.map((principle) => (
          <FeaturePreviewCard
            key={principle.title}
            description={principle.description}
            icon={principle.icon}
            title={principle.title}
          />
        ))}
      </View>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    stack: {
      alignSelf: 'center',
      height: 246,
      maxWidth: 360,
      position: 'relative',
      width: '100%',
    },
    insightCard: {
      ...elevation.card,
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: spacing.sm,
      minHeight: 54,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.sm,
      position: 'absolute',
      width: '64%',
    },
    insightIcon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.sm - 2,
      height: 30,
      justifyContent: 'center',
      width: 30,
    },
    insightIconAlt: {
      backgroundColor: colors.surfaceAlt,
    },
    insightLabel: {
      color: colors.text,
      flex: 1,
      fontSize: 14,
      fontWeight: '600',
    },
    insightDot: {
      backgroundColor: colors.accent,
      borderRadius: 3,
      height: 6,
      opacity: 0.7,
      width: 6,
    },
    proactive: {
      alignItems: 'center',
      width: '100%',
    },
    clockWrap: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    clockGlow: {
      backgroundColor: colors.accentSoft,
      borderRadius: 80,
      height: 160,
      position: 'absolute',
      width: 160,
    },
    clockBadge: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 17,
      borderWidth: StyleSheet.hairlineWidth,
      bottom: 18,
      height: 34,
      justifyContent: 'center',
      position: 'absolute',
      right: 18,
      width: 34,
    },
    notification: {
      ...elevation.raised,
      alignItems: 'center',
      alignSelf: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: spacing.sm + 2,
      marginTop: -14,
      maxWidth: 340,
      padding: spacing.md,
      width: '100%',
    },
    notificationIcon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.sm,
      height: 36,
      justifyContent: 'center',
      width: 36,
    },
    notificationCopy: {
      flex: 1,
      gap: 2,
    },
    notificationEyebrow: {
      color: colors.textFaint,
      fontSize: 9,
      fontWeight: '700',
      letterSpacing: 1.2,
    },
    notificationTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '600',
    },
    notificationBody: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    notificationDot: {
      backgroundColor: colors.accent,
      borderRadius: 3.5,
      height: 7,
      width: 7,
    },
    captionRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 6,
      justifyContent: 'center',
      marginTop: spacing.sm,
      paddingHorizontal: spacing.sm,
    },
    caption: {
      color: colors.textFaint,
      flexShrink: 1,
      fontSize: 11,
      lineHeight: 16,
      textAlign: 'center',
    },
    actionPreview: {
      alignSelf: 'center',
      maxWidth: 380,
      width: '100%',
    },
    planCard: {
      ...elevation.card,
      alignSelf: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      maxWidth: 380,
      padding: spacing.md,
      position: 'relative',
      width: '100%',
    },
    planLine: {
      backgroundColor: colors.border,
      bottom: spacing.lg,
      left: 32,
      position: 'absolute',
      top: spacing.lg,
      width: StyleSheet.hairlineWidth,
    },
    planRow: {
      paddingVertical: spacing.sm,
    },
    planRowDivider: {
      borderBottomColor: colors.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    control: {
      alignSelf: 'center',
      maxWidth: 380,
      width: '100%',
    },
    approvalCard: {
      ...elevation.raised,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      padding: spacing.md,
    },
    approvalTop: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    approvalIcon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.sm - 2,
      height: 34,
      justifyContent: 'center',
      width: 34,
    },
    approvalBadge: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
    },
    approvalBadgeText: {
      color: colors.textFaint,
      fontSize: 9,
      fontWeight: '700',
      letterSpacing: 1.2,
    },
    approvalTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 22,
      fontWeight: '600',
      letterSpacing: -0.3,
      lineHeight: 28,
    },
    approvalMeta: {
      color: colors.textFaint,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 3,
    },
    approvalBody: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
      marginTop: spacing.sm,
    },
    approvalActions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    secondaryButton: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      flex: 1,
      justifyContent: 'center',
      minHeight: 44,
    },
    secondaryButtonText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    primaryButton: {
      alignItems: 'center',
      backgroundColor: colors.inverse,
      borderRadius: radius.pill,
      flex: 1,
      justifyContent: 'center',
      minHeight: 44,
    },
    primaryButtonText: {
      color: colors.onInverse,
      fontSize: 14,
      fontWeight: '600',
    },
    approvalNote: {
      color: colors.textFaint,
      fontSize: 10,
      lineHeight: 15,
      marginTop: spacing.sm,
      textAlign: 'center',
    },
    principles: {
      gap: spacing.sm + 2,
      marginTop: spacing.lg,
      paddingHorizontal: 2,
    },
  });
