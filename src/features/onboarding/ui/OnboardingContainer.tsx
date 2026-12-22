import { X } from 'lucide-react-native';
import { useEffect, useRef, type PropsWithChildren } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Brand } from '@/shared/ui/Brand';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { fonts, layout, radius, spacing, typography } from '@/shared/theme/theme';

import { OnboardingBackdrop } from '@/features/onboarding/ui/OnboardingBackdrop';
import { OnboardingNavigation } from '@/features/onboarding/ui/OnboardingNavigation';
import { OnboardingProgress } from '@/features/onboarding/ui/OnboardingProgress';

type OnboardingContainerProps = PropsWithChildren<{
  step: number;
  total: number;
  primaryLabel: string;
  showBack: boolean;
  busy?: boolean;
  replay?: boolean;
  onBack: () => void;
  onPrimary: () => void;
  onClose?: () => void;
  /** Jumps to the last page. Hidden on the last page and in replay mode. */
  onSkip?: () => void;
}>;

/**
 * Owns the fixed chrome around every onboarding page: brand header, progress,
 * scrollable content and the bottom navigation.
 */
export function OnboardingContainer({
  step,
  total,
  primaryLabel,
  showBack,
  busy = false,
  replay = false,
  onBack,
  onPrimary,
  onClose,
  onSkip,
  children,
}: OnboardingContainerProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step]);

  return (
    <View style={styles.root}>
      <OnboardingBackdrop />

      <View
        style={[
          styles.safe,
          {
            paddingBottom: Math.max(insets.bottom, spacing.md),
            paddingTop: insets.top + spacing.sm,
          },
        ]}
      >
        <View style={styles.header}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.brand}
          >
            <Brand size={30} />
            <AppText style={styles.wordmark}>ORBIT</AppText>
          </View>

          <View style={styles.headerRight}>
            <AppText style={styles.stepLabel}>
              {step} of {total}
            </AppText>
            {onSkip ? (
              <Pressable
                accessibilityLabel="Skip to the last step"
                accessibilityRole="button"
                hitSlop={8}
                onPress={onSkip}
                style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
              >
                <AppText style={styles.skipText}>Skip</AppText>
              </Pressable>
            ) : null}
            {replay && onClose ? (
              <Pressable
                accessibilityLabel="Close product tour"
                accessibilityRole="button"
                hitSlop={8}
                onPress={onClose}
                style={({ pressed }) => [styles.close, pressed && styles.pressed]}
              >
                <X size={19} color={colors.text} strokeWidth={2} />
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.progress}>
          <OnboardingProgress current={step} total={total} />
        </View>

        <ScrollView
          bounces={false}
          contentContainerStyle={styles.scrollContent}
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          style={styles.scroll}
        >
          <View style={styles.content}>{children}</View>
        </ScrollView>

        <View style={styles.footer}>
          <OnboardingNavigation
            busy={busy}
            onBack={onBack}
            onPrimary={onPrimary}
            primaryLabel={primaryLabel}
            showBack={showBack}
          />
        </View>
      </View>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      backgroundColor: colors.background,
      flex: 1,
    },
    safe: {
      flex: 1,
    },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: layout.gutter,
    },
    brand: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs + 2,
    },
    wordmark: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 18,
      fontWeight: '600',
      letterSpacing: 2.2,
      lineHeight: 22,
    },
    headerRight: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
    },
    stepLabel: {
      color: colors.textFaint,
      ...typography.overline,
      letterSpacing: 0.4,
      textTransform: 'none',
    },
    skip: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      paddingHorizontal: spacing.xs,
    },
    skipText: {
      color: colors.accent,
      fontSize: 13,
      fontWeight: '600',
    },
    close: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      height: 34,
      justifyContent: 'center',
      width: 34,
    },
    pressed: {
      opacity: 0.65,
    },
    progress: {
      paddingHorizontal: layout.gutter,
      paddingTop: spacing.md,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      flexGrow: 1,
      paddingHorizontal: layout.gutter,
      paddingVertical: spacing.lg,
    },
    content: {
      alignSelf: 'center',
      maxWidth: layout.contentMaxWidth,
      width: '100%',
    },
    footer: {
      paddingHorizontal: layout.gutter,
      paddingTop: spacing.md,
    },
  });
