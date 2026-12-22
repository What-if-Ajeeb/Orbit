import {
  Lock,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Wrench,
  type LucideIcon,
} from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

import { OnboardingPage } from '@/features/onboarding/ui/OnboardingPage';
import { OrbitHero } from '@/features/onboarding/ui/OrbitIllustration';

export type OnboardingPageProps = {
  /** Opens the sign-in path for someone who already has an account. */
  onSignIn: () => void;
  /** Hidden in replay mode, where the flow is a tour, not a setup. */
  showSignIn: boolean;
};

function CapabilityRow({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.row}>
      <View style={styles.rowIcon}>
        <Icon size={18} strokeWidth={2} />
      </View>
      <View style={styles.rowCopy}>
        <AppText style={styles.rowTitle}>{title}</AppText>
        <AppText style={styles.rowDescription}>{description}</AppText>
      </View>
    </View>
  );
}

export function WelcomePage({ onSignIn, showSignIn }: OnboardingPageProps) {
  const styles = useStyles(makeStyles);

  return (
    <OnboardingPage
      centered
      description="Ask anything, get real work done, and decide what ORBIT is allowed to do. Everything runs on this phone."
      title="Your AI partner for the things you actually need to do"
      visual={<OrbitHero />}
    >
      {showSignIn ? (
        <Pressable
          accessibilityRole="button"
          onPress={onSignIn}
          style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
        >
          <AppText style={styles.textButtonLabel}>I already have an account</AppText>
        </Pressable>
      ) : null}
    </OnboardingPage>
  );
}

export function CapabilitiesPage() {
  const styles = useStyles(makeStyles);

  return (
    <OnboardingPage
      description="One assistant for questions and for work that takes more than an answer."
      title="What ORBIT can do"
    >
      <View style={styles.list}>
        <CapabilityRow
          description="Ask a question, think out loud, or start with a rough idea."
          icon={MessageSquare}
          title="Chat"
        />
        <CapabilityRow
          description="ORBIT can search, read files, and act in connected apps on your behalf."
          icon={Wrench}
          title="Tools"
        />
        <CapabilityRow
          description="Repeatable step-by-step workflows ORBIT saves when a job is worth doing again."
          icon={Sparkles}
          title="Skills"
        />
        <CapabilityRow
          description="Helper agents that plan and carry out longer tasks, with you in the loop."
          icon={Target}
          title="Agents"
        />
      </View>

      <AppText style={styles.footnote}>
        ORBIT only uses tools you allow, and sensitive actions always ask first.
      </AppText>
    </OnboardingPage>
  );
}

export function ControlPage() {
  const styles = useStyles(makeStyles);

  return (
    <OnboardingPage
      description="Nothing changes on your phone, or leaves it, without your say-so."
      title="You stay in control"
    >
      <View style={styles.list}>
        <CapabilityRow
          description="Reading and searching run quietly."
          icon={Lock}
          title="Safe work runs without interruptions"
        />
        <CapabilityRow
          description="Sending, deleting, paying, or changing files waits for you."
          icon={ShieldCheck}
          title="Sensitive actions ask every time"
        />
        <CapabilityRow
          description="Review or revoke any permission later in Settings."
          icon={SlidersHorizontal}
          title="Change your mind whenever you want"
        />
      </View>

      <AppText style={styles.footnote}>
        Next: create your account, then start your first chat. ORBIT asks for a permission only when
        a task actually needs it.
      </AppText>
    </OnboardingPage>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    list: {
      gap: spacing.md,
      width: '100%',
    },
    row: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.sm + 2,
    },
    rowIcon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.sm,
      height: 36,
      justifyContent: 'center',
      width: 36,
    },
    rowCopy: {
      flex: 1,
      gap: 2,
      paddingTop: 1,
    },
    rowTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '600',
      lineHeight: 20,
    },
    rowDescription: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    footnote: {
      color: colors.textFaint,
      fontSize: 12,
      lineHeight: 18,
      marginTop: spacing.md,
    },
    textButton: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.md,
    },
    textButtonLabel: {
      color: colors.accent,
      fontSize: 14,
      fontWeight: '600',
    },
    pressed: {
      opacity: 0.7,
    },
  });
