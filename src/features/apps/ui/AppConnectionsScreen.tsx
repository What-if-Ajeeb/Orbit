import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { normalizeAppQuery } from '@/engine/app-connector/matching';
import { openAccessibilitySettings } from '@/engine/app-connector/service';
import type { RegisteredApp } from '@/engine/app-connector/types';
import { SidebarButton } from '@/features/navigation';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';
import { EmptyState } from '@/shared/ui/EmptyState';
import { FormError } from '@/shared/ui/FormError';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { TextField } from '@/shared/ui/TextField';
import { formatRelative } from '@/shared/utils/dates';

import { useAppRegistry } from '../hooks/useAppRegistry';
import { AppAliasDialog } from './AppAliasDialog';
import { AppRow } from './AppRow';
import { AppTestSheet } from './AppTestSheet';

/**
 * Installed-app connections. The list comes from Android's launcher query,
 * every app starts disconnected, and sensitive capabilities are granted one
 * badge at a time. A "test" is always a dry run.
 */
export function AppConnectionsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { open: openSidebar } = useSidebar();
  const registry = useAppRegistry();
  const [query, setQuery] = useState('');
  const [testApp, setTestApp] = useState<RegisteredApp | null>(null);
  const [aliasApp, setAliasApp] = useState<RegisteredApp | null>(null);

  const filtered = useMemo(() => {
    const normalized = normalizeAppQuery(query);

    if (!normalized) {
      return registry.apps;
    }

    return registry.apps.filter((app) =>
      normalizeAppQuery([app.appName, app.packageName, ...app.aliases].join(' ')).includes(
        normalized
      )
    );
  }, [query, registry.apps]);

  const connected = registry.apps.filter((app) => app.enabled && app.available).length;

  return (
    <View style={styles.root}>
      <GlassBackdrop />
      <FlatList
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.md,
            paddingBottom: insets.bottom + spacing.xl,
            paddingLeft: Math.max(insets.left, 0) + spacing.lg,
            paddingRight: Math.max(insets.right, 0) + spacing.lg,
          },
        ]}
        data={filtered}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.packageName}
        ListEmptyComponent={
          registry.loading ? undefined : registry.apps.length === 0 ? (
            <EmptyState
              actionLabel={registry.syncing ? undefined : 'Scan this phone'}
              icon="phone-portrait-outline"
              message="Scan this phone to see which installed apps ORBIT can hand work to. Nothing is connected automatically."
              onAction={() => void registry.sync()}
              title="No apps yet"
            />
          ) : (
            <EmptyState
              icon="search-outline"
              message="Try the app name, its package, or one of your nicknames."
              title="No match"
            />
          )
        }
        ListFooterComponent={
          <View style={styles.footer}>
            <View style={styles.accessCard}>
              <View style={styles.accessRow}>
                <View style={styles.accessCopy}>
                  <AppText style={styles.accessTitle}>Accessibility fallback</AppText>
                  <AppText style={styles.accessText}>
                    Off by default. If no normal action works, ORBIT may open the app so you can
                    finish it. It never types or taps for you.
                  </AppText>
                </View>
                <Switch
                  accessibilityLabel="Enable accessibility fallback"
                  onValueChange={(next) => void registry.setAccessibilityFallback(next)}
                  thumbColor={
                    registry.accessibilityFallback ? colors.accent : colors.textFaint
                  }
                  trackColor={{ false: colors.surfaceAlt, true: colors.accentSoft }}
                  value={registry.accessibilityFallback}
                />
              </View>
              {registry.accessibilityFallback ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void openAccessibilitySettings()}
                  style={({ pressed }) => [styles.settingsLink, pressed && styles.pressed]}
                >
                  <Ionicons name="settings-outline" size={14} color={colors.accent} />
                  <AppText style={styles.settingsLinkText}>
                    Open Android accessibility settings
                  </AppText>
                </Pressable>
              ) : null}
            </View>

            <AppText style={styles.privacyNote}>
              App names and icons stay on this phone. ORBIT records an action only when you
              approve one.
            </AppText>
          </View>
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <ScreenHeader
              left={<SidebarButton onPress={openSidebar} />}
              right={
                <Pressable
                  accessibilityLabel="Refresh installed apps"
                  accessibilityRole="button"
                  disabled={registry.syncing}
                  onPress={() => void registry.sync()}
                  style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}
                >
                  {registry.syncing ? (
                    <ActivityIndicator color={colors.accent} size="small" />
                  ) : (
                    <Ionicons name="refresh" size={19} color={colors.accent} />
                  )}
                </Pressable>
              }
              subtitle="Let ORBIT hand work to apps on this phone. Nothing is sent without your approval."
              title="Apps on this phone"
            />

            <View style={styles.infoRow}>
              <Ionicons name="shield-checkmark-outline" size={15} color={colors.textMuted} />
              <AppText style={styles.infoText}>
                ORBIT can only see apps Android lets it launch. Every app starts disconnected, and
                every sensitive action starts blocked.
              </AppText>
            </View>

            <TextField
              autoCapitalize="none"
              autoCorrect={false}
              label="Search apps"
              onChangeText={setQuery}
              placeholder="WhatsApp, Gmail, aabb…"
              value={query}
            />

            {registry.apps.length > 0 ? (
              <View style={styles.countRow}>
                <AppText style={styles.countText}>
                  {connected} connected · {registry.apps.length} found
                </AppText>
                {registry.lastSync ? (
                  <AppText style={styles.syncText}>
                    Checked {formatRelative(registry.lastSync)}
                  </AppText>
                ) : null}
              </View>
            ) : null}

            {registry.error ? (
              <FormError
                action={
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void registry.reload()}
                    style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
                  >
                    <AppText style={styles.retryText}>Retry</AppText>
                  </Pressable>
                }
                message={registry.error}
              />
            ) : null}

            {registry.loading ? (
              <View style={styles.loading}>
                <ActivityIndicator color={colors.accent} />
                <AppText style={styles.loadingText}>Loading connected apps…</AppText>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <AppRow
            app={item}
            onEditAliases={() => setAliasApp(item)}
            onGrant={(action, granted) => void registry.grant(item, action, granted)}
            onTest={() => setTestApp(item)}
            onToggle={(enabled) => void registry.toggle(item, enabled)}
          />
        )}
        showsVerticalScrollIndicator={false}
      />

      <AppTestSheet
        app={testApp}
        key={testApp?.packageName ?? 'test-none'}
        onClose={() => setTestApp(null)}
        onDryRun={registry.dryRun}
      />
      <AppAliasDialog
        app={aliasApp}
        key={aliasApp?.packageName ?? 'alias-none'}
        onClose={() => setAliasApp(null)}
        onSave={(aliases) => {
          if (aliasApp) {
            void registry.rename(aliasApp, aliases);
          }
        }}
      />
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      backgroundColor: colors.background,
      flex: 1,
    },
    content: {
      flexGrow: 1,
      width: '100%',
    },
    header: {
      gap: spacing.sm + 2,
      marginBottom: spacing.md,
    },
    refresh: {
      alignItems: 'center',
      height: layout.iconButton,
      justifyContent: 'center',
      width: layout.iconButton,
    },
    infoRow: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.xs + 1,
    },
    infoText: {
      color: colors.textMuted,
      flex: 1,
      fontSize: 12,
      lineHeight: 17,
    },
    countRow: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    countText: {
      color: colors.textFaint,
      fontSize: 11,
    },
    syncText: {
      color: colors.textFaint,
      fontSize: 11,
    },
    loading: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
      paddingVertical: spacing.sm,
    },
    loadingText: {
      color: colors.textMuted,
      fontSize: 12,
    },
    separator: {
      height: spacing.sm,
    },
    footer: {
      gap: spacing.md,
      paddingTop: spacing.lg,
    },
    accessCard: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      gap: spacing.xs,
      padding: spacing.md,
    },
    accessRow: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.sm,
    },
    accessCopy: {
      flex: 1,
      gap: 2,
    },
    accessTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    accessText: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    settingsLink: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 4,
      minHeight: layout.touchTarget,
    },
    settingsLinkText: {
      color: colors.accent,
      fontSize: 12,
      fontWeight: '600',
    },
    privacyNote: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 16,
      textAlign: 'center',
    },
    retry: {
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm,
    },
    retryText: {
      color: colors.danger,
      fontSize: 13,
      fontWeight: '700',
    },
    pressed: {
      opacity: 0.7,
    },
  });
