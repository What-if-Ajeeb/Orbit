import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Switch, View } from 'react-native';

import {
  SENSITIVE_APP_ACTIONS,
  type AppActionKind,
  type RegisteredApp,
} from '@/engine/app-connector/types';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

import { APP_ACTION_UI, categoryLabel } from './appActionMeta';

type AppRowProps = {
  app: RegisteredApp;
  busy?: boolean;
  onToggle: (enabled: boolean) => void;
  onGrant: (action: AppActionKind, granted: boolean) => void;
  onEditAliases: () => void;
  onTest: () => void;
};

/**
 * One installed app: enable switch, capability badges and the two entry points
 * that matter (nicknames and a dry-run). Nothing here sends anything.
 */
export function AppRow({ app, busy = false, onToggle, onGrant, onEditAliases, onTest }: AppRowProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const [iconFailed, setIconFailed] = useState(false);
  const hasSensitive = app.actions.some((action) => SENSITIVE_APP_ACTIONS.has(action));
  const aliasLabel = app.aliases.length > 0 ? app.aliases.join(', ') : null;

  return (
    <View style={[styles.card, !app.available && styles.cardUnavailable]}>
      <View style={styles.topRow}>
        <View style={styles.iconWrap}>
          {app.iconUri && !iconFailed ? (
            <Image
              accessibilityIgnoresInvertColors
              onError={() => setIconFailed(true)}
              source={{ uri: app.iconUri }}
              style={styles.icon}
            />
          ) : (
            <Ionicons name="apps-outline" size={20} color={colors.accent} />
          )}
        </View>

        <View style={styles.copy}>
          <AppText numberOfLines={1} style={styles.name}>
            {app.appName}
          </AppText>
          <AppText numberOfLines={1} style={styles.meta}>
            {categoryLabel(app.category)} · {app.packageName}
          </AppText>
          {!app.available ? (
            <AppText style={styles.unavailable}>Not installed on this phone any more</AppText>
          ) : null}
        </View>

        <Switch
          accessibilityLabel={`Connect ${app.appName}`}
          disabled={busy || !app.available}
          onValueChange={onToggle}
          thumbColor={app.enabled ? colors.accent : colors.textFaint}
          trackColor={{ false: colors.surfaceAlt, true: colors.accentSoft }}
          value={app.enabled}
        />
      </View>

      {app.enabled ? (
        <>
          <View style={styles.badges}>
            {app.actions.map((action) => {
              const meta = APP_ACTION_UI[action];
              const sensitive = SENSITIVE_APP_ACTIONS.has(action);
              const granted = !sensitive || app.grantedActions.includes(action);

              return (
                <Pressable
                  key={action}
                  accessibilityLabel={
                    sensitive
                      ? `${granted ? 'Block' : 'Allow'} ${meta.verb} in ${app.appName}`
                      : `${meta.label} is available in ${app.appName}`
                  }
                  accessibilityRole={sensitive ? 'switch' : 'text'}
                  accessibilityState={sensitive ? { checked: granted } : undefined}
                  disabled={!sensitive || busy}
                  onPress={() => onGrant(action, !granted)}
                  style={({ pressed }) => [
                    styles.badge,
                    granted && styles.badgeGranted,
                    sensitive && !granted && styles.badgeLocked,
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons
                    name={meta.icon}
                    size={12}
                    color={granted ? colors.accent : colors.textMuted}
                  />
                  <AppText
                    style={[styles.badgeText, granted && styles.badgeTextGranted]}
                  >
                    {meta.label}
                  </AppText>
                  {sensitive ? (
                    <Ionicons
                      name={granted ? 'checkmark-circle' : 'lock-closed'}
                      size={11}
                      color={granted ? colors.accent : colors.textFaint}
                    />
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          {hasSensitive ? (
            <AppText style={styles.badgeHint}>
              Tap a locked action to allow it. Everything starts blocked.
            </AppText>
          ) : null}

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              onPress={onEditAliases}
              style={({ pressed }) => [styles.actionLink, pressed && styles.pressed]}
            >
              <Ionicons name="pricetag-outline" size={14} color={colors.textMuted} />
              <AppText numberOfLines={1} style={styles.actionLinkText}>
                {aliasLabel ? aliasLabel : 'Add a nickname'}
              </AppText>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={onTest}
              style={({ pressed }) => [styles.actionLink, pressed && styles.pressed]}
            >
              <Ionicons name="flask-outline" size={14} color={colors.accent} />
              <AppText style={[styles.actionLinkText, styles.testText]}>Test action</AppText>
            </Pressable>
          </View>
        </>
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      gap: spacing.sm,
      padding: spacing.md,
    },
    cardUnavailable: {
      opacity: 0.7,
    },
    topRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
    },
    iconWrap: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.sm,
      height: 40,
      justifyContent: 'center',
      overflow: 'hidden',
      width: 40,
    },
    icon: {
      height: 40,
      width: 40,
    },
    copy: {
      flex: 1,
      gap: 1,
      minWidth: 0,
    },
    name: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '600',
      lineHeight: 20,
    },
    meta: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 15,
    },
    unavailable: {
      color: colors.warning,
      fontSize: 11,
      lineHeight: 15,
    },
    badges: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    badge: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: 4,
      minHeight: 44,
      paddingHorizontal: spacing.sm,
    },
    badgeGranted: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    badgeLocked: {
      borderStyle: 'dashed',
    },
    badgeText: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    badgeTextGranted: {
      color: colors.accent,
    },
    badgeHint: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 15,
    },
    actions: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.md,
    },
    actionLink: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 4,
      minHeight: layout.touchTarget,
      minWidth: 0,
    },
    actionLinkText: {
      color: colors.textMuted,
      flexShrink: 1,
      fontSize: 12,
      fontWeight: '600',
    },
    testText: {
      color: colors.accent,
    },
    pressed: {
      opacity: 0.7,
    },
  });
