import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { FormError } from '@/shared/ui/FormError';
import { ScopeControl } from '@/features/scope/ui/ScopeControl';
import { useSession } from '@/platform/auth/context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { ArtifactStore, artifactTypeLabel } from '@/engine/artifacts/index';
import { MAKE_TEMPLATES, type MakeTemplate } from '@/features/make/state/templates';
import { fonts, radius, spacing } from '@/shared/theme/theme';

/**
 * Starter deliverables and the entry point to repeatable automations. Template
 * creation is a local write only: it does not call a model, grant a tool, or
 * send anything to a provider.
 */
export function MakeStarters() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const router = useRouter();
  const { user } = useSession();
  const store = useMemo(() => new ArtifactStore(db), [db]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function createFromTemplate(template: MakeTemplate) {
    if (!user || busyId) {
      return;
    }

    setBusyId(template.id);
    setError(null);

    try {
      const now = new Date();
      const artifact = await store.create(user.id, {
        title: template.buildTitle(now),
        type: template.type,
        language: template.language ?? null,
        content: template.buildContent(now),
      });

      router.push({ pathname: '/artifact', params: { id: artifact.id } });
    } catch (createError) {
      console.warn('Could not create an artifact from a template.', createError);
      setError('Could not create this deliverable. Please try again.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={styles.section}>
      <ScopeControl />
      <View style={styles.headingRow}>
        <View style={styles.headingText}>
          <AppText accessibilityRole="header" style={styles.heading}>
            Start from a template
          </AppText>
          <AppText style={styles.subheading}>
            Every template becomes a normal editable deliverable with version history.
          </AppText>
        </View>
        <AppText style={styles.count}>{MAKE_TEMPLATES.length}</AppText>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.cards}
      >
        {MAKE_TEMPLATES.map((template) => {
          const busy = busyId === template.id;

          return (
            <Pressable
              key={template.id}
              accessibilityRole="button"
              accessibilityLabel={`Create ${template.title}`}
              accessibilityHint={template.description}
              accessibilityState={{ busy }}
              disabled={busyId !== null}
              onPress={() => {
                void createFromTemplate(template);
              }}
              style={({ pressed }) => [
                styles.card,
                pressed && styles.pressed,
                busyId !== null && !busy && styles.cardDimmed,
              ]}
            >
              <View style={styles.cardTop}>
                <View style={styles.iconWrap}>
                  {busy ? (
                    <ActivityIndicator size="small" color={colors.textMuted} />
                  ) : (
                    <Ionicons
                      name={template.icon as keyof typeof Ionicons.glyphMap}
                      size={20}
                      color={colors.textMuted}
                    />
                  )}
                </View>
                <AppText style={styles.type}>{artifactTypeLabel(template.type)}</AppText>
              </View>
              <AppText numberOfLines={1} style={styles.cardTitle}>
                {template.title}
              </AppText>
              <AppText numberOfLines={3} style={styles.cardDescription}>
                {template.description}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      {error ? <FormError message={error} onDismiss={() => setError(null)} /> : null}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open automations"
        accessibilityHint="Run multi-step workflows on demand or on a schedule."
        onPress={() => router.navigate('/workflows')}
        style={({ pressed }) => [styles.automationRow, pressed && styles.pressed]}
      >
        <View style={styles.automationIcon}>
          <Ionicons name="repeat-outline" size={19} color={colors.accent} />
        </View>
        <View style={styles.automationText}>
          <AppText style={styles.automationTitle}>Automations</AppText>
          <AppText style={styles.automationBody}>
            Run multi-step workflows on demand or on a schedule.
          </AppText>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
      </Pressable>
    </View>
  );
}

const makeStyles = ({ colors, glass }: AppTheme) =>
  StyleSheet.create({
    section: {
      gap: spacing.sm,
    },
    headingRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    headingText: {
      flex: 1,
      gap: 2,
    },
    heading: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 17,
      fontWeight: '600',
    },
    subheading: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    count: {
      color: colors.textFaint,
      fontSize: 12,
      fontWeight: '700',
      paddingTop: 3,
    },
    cards: {
      gap: spacing.sm,
      paddingVertical: spacing.xs,
      paddingRight: spacing.md,
    },
    card: {
      width: 190,
      minHeight: 146,
      gap: spacing.xs,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glass.border,
      backgroundColor: colors.surface,
      padding: spacing.md,
    },
    cardDimmed: {
      opacity: 0.55,
    },
    cardTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.xs,
    },
    iconWrap: {
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
    },
    type: {
      color: colors.textFaint,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.5,
      textTransform: 'uppercase',
    },
    cardTitle: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 15,
      fontWeight: '600',
    },
    cardDescription: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    automationRow: {
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    automationIcon: {
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      backgroundColor: colors.surface,
    },
    automationText: {
      flex: 1,
      gap: 2,
    },
    automationTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    automationBody: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 16,
    },
    pressed: {
      opacity: 0.75,
    },
  });
