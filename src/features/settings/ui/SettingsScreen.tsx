import type { Href } from 'expo-router';
import type { PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useBottomContentInset } from '@/features/navigation';
import { layout, spacing, typography } from '@/shared/theme/theme';

import { SettingsHeader } from '@/features/settings/ui/SettingsHeader';

type SettingsScreenProps = PropsWithChildren<{
  title: string;
  subtitle?: string;
  headerRight?: ReactNode;
  fallback?: Href;
  loading?: boolean;
}>;

/** Shared scaffold for settings detail screens. */
export function SettingsScreen({
  title,
  subtitle,
  headerRight,
  fallback,
  loading = false,
  children,
}: SettingsScreenProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const bottomInset = useBottomContentInset();

  return (
    <View style={styles.root}>
      <SettingsHeader title={title} right={headerRight} fallback={fallback} />

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accent} />
        </View>
      ) : (
        <KeyboardAvoidingView
          behavior="padding"
          style={styles.flex}
        >
          <ScrollView
            contentContainerStyle={[
              styles.content,
              { paddingBottom: bottomInset },
            ]}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {subtitle ? <AppText style={styles.subtitle}>{subtitle}</AppText> : null}
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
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
    loading: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    content: {
      width: '100%',
      maxWidth: layout.contentMaxWidth,
      alignSelf: 'center',
      paddingHorizontal: layout.gutter,
      paddingTop: spacing.sm,
      gap: spacing.lg,
    },
    subtitle: {
      color: colors.textMuted,
      ...typography.bodySmall,
      paddingHorizontal: spacing.xs,
    },
  });
