import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { GlassView } from '@/shared/ui/GlassView';
import { usePluginPlatform, usePluginSnapshot } from '@/features/plugins/state/context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import {
  DEMAND_CAPABILITY_LABEL,
  emptySmartPluginState,
  type SmartPluginState,
} from '@/engine/plugins/demand';
import { getSmartPluginInstaller } from '@/engine/plugins/demand-runtime';
import { radius, spacing } from '@/shared/theme/theme';

function shortTime(timestamp: number): string {
  const date = new Date(timestamp);

  return Number.isNaN(date.getTime())
    ? 'unknown'
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Read-only view of demand history plus an explicit disable-unused control. */
export function SmartPluginActivity() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const platform = usePluginPlatform();
  const snapshotVersion = usePluginSnapshot().version;
  const [state, setState] = useState<SmartPluginState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const refreshSeqRef = useRef(0);

  const refresh = useCallback(async (): Promise<SmartPluginState> => {
    const installer = getSmartPluginInstaller(platform);
    return installer ? await installer.getState() : emptySmartPluginState();
  }, [platform]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const seq = refreshSeqRef.current + 1;
    refreshSeqRef.current = seq;

    queueMicrotask(() => {
      void refresh()
        .then((next) => {
          if (!active || refreshSeqRef.current !== seq) {
            return;
          }

          setState(next);
          setError(null);
        })
        .catch((loadError: unknown) => {
          if (!active || refreshSeqRef.current !== seq) {
            return;
          }

          setError(
            loadError instanceof Error && loadError.message
              ? loadError.message
              : 'Could not load on-demand plugin activity.'
          );
        });
    });

    return () => {
      active = false;
    };
  }, [refresh, snapshotVersion]);

  const autoCount = state ? Object.keys(state.autoInstalled).length : 0;
  const hasActivity = Boolean(
    state && (autoCount > 0 || state.usage.length > 0)
  );

  if (!hasActivity && !error) {
    return null;
  }

  const activity = state ?? emptySmartPluginState();

  return (
    <GlassView style={styles.card}>
      <View style={styles.header}>
        <View style={styles.iconWrap}>
          <Ionicons name="sparkles-outline" size={18} color={colors.accent} />
        </View>
        <View style={styles.headerCopy}>
          <AppText style={styles.title}>On-demand plugins</AppText>
          <AppText style={styles.subtitle}>
            {autoCount} installed by request · {activity.usage.length} recorded action(s)
          </AppText>
        </View>
      </View>

      <View style={styles.history}>
        {activity.usage
          .slice(-4)
          .reverse()
          .map((record, index) => (
            <AppText key={`${record.createdAt}-${record.pluginId}-${index}`} style={styles.row}>
              · {shortTime(record.createdAt)} {record.status} · {record.pluginId}
              {record.inspection ? ` v${record.inspection.version}` : ''}
              {typeof record.requestId === 'number' ? ` · req#${record.requestId}` : ''} ·{' '}
              {DEMAND_CAPABILITY_LABEL[record.capability]}
            </AppText>
          ))}
      </View>

      <AppText style={styles.note}>
        Auto-installed plugins may be disabled when unused, but ORBIT never uninstalls a plugin
        for you.
      </AppText>

      {error ? (
        <AppText accessibilityRole="alert" style={styles.errorText}>
          {error}
        </AppText>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: busy || autoCount === 0 }}
        disabled={busy || autoCount === 0}
        onPress={() => {
          if (busyRef.current) {
            return;
          }

          busyRef.current = true;
          setBusy(true);
          setError(null);
          void (async () => {
            try {
              const installer = getSmartPluginInstaller(platform);

              if (!installer) {
                throw new Error('The plugin platform is still starting. Try again in a moment.');
              }

              await installer.disableUnused();
              const seq = refreshSeqRef.current + 1;
              refreshSeqRef.current = seq;
              const next = await refresh();

              if (mountedRef.current && refreshSeqRef.current === seq) {
                setState(next);
              }
            } catch (actionError) {
              if (mountedRef.current) {
                setError(
                  actionError instanceof Error && actionError.message
                    ? actionError.message
                    : 'Could not check unused plugins.'
                );
              }
            } finally {
              busyRef.current = false;

              if (mountedRef.current) {
                setBusy(false);
              }
            }
          })();
        }}
        style={({ pressed }) => [
          styles.button,
          (busy || autoCount === 0) && styles.buttonDisabled,
          pressed && styles.pressed,
        ]}
      >
        <AppText style={styles.buttonText}>{busy ? 'Checking…' : 'Disable unused auto plugins'}</AppText>
      </Pressable>
    </GlassView>
  );
}

const makeStyles = ({ colors, glass }: AppTheme) =>
  StyleSheet.create({
    card: {
      padding: spacing.md,
      gap: spacing.sm,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: glass.border,
      backgroundColor: glass.fillSoft,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    iconWrap: {
      width: 32,
      height: 32,
      borderRadius: radius.md,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerCopy: {
      flex: 1,
      gap: 2,
    },
    title: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 11,
    },
    history: {
      gap: 2,
    },
    row: {
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 16,
    },
    note: {
      color: colors.textFaint,
      fontSize: 10,
      lineHeight: 15,
    },
    errorText: {
      color: colors.danger,
      fontSize: 11,
      lineHeight: 16,
    },
    button: {
      alignSelf: 'flex-start',
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: glass.border,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
    },
    buttonDisabled: {
      opacity: 0.5,
    },
    pressed: {
      opacity: 0.7,
    },
    buttonText: {
      color: colors.accent,
      fontSize: 11,
      fontWeight: '700',
    },
  });
