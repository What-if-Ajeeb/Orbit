import { useStyles, type AppTheme } from '@/shared/theme/context';
import type { PropsWithChildren } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackdrop } from './GlassBackdrop';
import { GlassView } from './GlassView';
import { Brand } from './Brand';
import { fonts, spacing } from '@/shared/theme/theme';


type AuthShellProps = PropsWithChildren<{
  title: string;
  subtitle: string;
}>;

export function AuthShell({ title, subtitle, children }: AuthShellProps) {
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      <GlassBackdrop />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.content}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={styles.lockup}
            >
              <Brand size={52} />
              <View style={styles.wordmarkBlock}>
                <Text style={styles.wordmark}>ORBIT</Text>
                <Text style={styles.wordmarkCaption}>PRIVATE · ON-DEVICE</Text>
              </View>
            </View>

            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>

            <View style={styles.accentRule} />

            <GlassView style={styles.form}>{children}</GlassView>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  content: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  lockup: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm + 2,
    marginBottom: spacing.xl,
  },
  wordmarkBlock: {
    gap: 1,
  },
  wordmark: {
    color: colors.text,
    fontFamily: fonts.serif,
    fontSize: 27,
    fontWeight: '600',
    letterSpacing: 1.4,
    lineHeight: 30,
  },
  wordmarkCaption: {
    color: colors.textFaint,
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 1.7,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.serif,
    fontSize: 38,
    fontWeight: '600',
    letterSpacing: -0.7,
    lineHeight: 44,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 23,
    marginTop: spacing.sm + 2,
    maxWidth: 380,
  },
  accentRule: {
    backgroundColor: colors.accent,
    borderRadius: 1,
    height: 2,
    marginTop: spacing.lg,
    width: 30,
  },
  form: {
    marginTop: spacing.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  });
