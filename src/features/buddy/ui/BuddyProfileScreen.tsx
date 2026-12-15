import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { GlassView } from '@/shared/ui/GlassView';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { getBuddyCharacterProfile, getForm, getSpecies, xpForLevel } from '@/engine/buddy/index';
import { spacing } from '@/shared/theme/theme';
import { BuddyAvatar } from './BuddyAvatar';
import { BuddyDetailHeader } from './BuddyDetailHeader';
import { useRouteBuddy } from '../hooks/useRouteBuddy';

export default function BuddyProfileScreen() {
  const styles = useStyles(makeStyles);
  const { buddy, loading } = useRouteBuddy();

  const profile = buddy ? getBuddyCharacterProfile(buddy.speciesId) : null;
  const species = buddy ? getSpecies(buddy.speciesId) : null;
  const form = buddy ? getForm(buddy.currentFormId) : null;

  return (
    <View style={styles.root}>
      <GlassBackdrop />
      <BuddyDetailHeader title="Buddy Profile" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {loading || !buddy || !profile || !species || !form ? (
          <AppText style={styles.empty}>Loading profile…</AppText>
        ) : (
          <>
            <GlassView style={styles.hero}>
              <BuddyAvatar speciesId={buddy.speciesId} formId={buddy.currentFormId} size={112} interactive={false} />
              <View style={styles.heroCopy}>
                <AppText style={styles.name}>{buddy.nickname || form.name}</AppText>
                <AppText style={styles.meta}>Character ID · {profile.characterId}</AppText>
                <AppText style={styles.meta}>{profile.mbti} · {profile.personalityGroup} · {profile.species}</AppText>
                <AppText style={styles.meta}>Level {buddy.level} · Bond {buddy.bond}% · {xpForLevel(buddy.level)} XP threshold</AppText>
              </View>
            </GlassView>

            <GlassView style={styles.card}>
              <AppText style={styles.section}>About</AppText>
              <AppText style={styles.body}>{profile.description}</AppText>
              <AppText style={styles.body}>Communication: {profile.communicationStyle}</AppText>
            </GlassView>

            <GlassView style={styles.card}>
              <AppText style={styles.section}>Attribute profile</AppText>
              <AppText style={styles.body}>
                {Object.entries(profile.attributes).map(([key, value]) => `${key}: ${value}/10`).join('\n')}
              </AppText>
            </GlassView>

            <GlassView style={styles.card}>
              <AppText style={styles.section}>Reaction language</AppText>
              <AppText style={styles.body}>Task done: {profile.reactionTemplates.task_completed[0]}</AppText>
              <AppText style={styles.body}>Setback: {profile.reactionTemplates.task_failed[0]}</AppText>
              <AppText style={styles.body}>Approval: {profile.reactionTemplates.approval_required[0]}</AppText>
            </GlassView>

            <GlassView style={styles.card}>
              <AppText style={styles.section}>Expression & animation map</AppText>
              <AppText style={styles.body}>
                {Object.entries(profile.animationMap).map(([event, animation]) => `${event} → ${animation}`).join('\n')}
              </AppText>
            </GlassView>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    content: { padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
    empty: { color: colors.textMuted, fontSize: 14 },
    hero: { padding: spacing.md, flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    heroCopy: { flex: 1 },
    name: { color: colors.text, fontSize: 22, fontWeight: '700' },
    meta: { color: colors.textMuted, fontSize: 12, marginTop: 4 },
    card: { padding: spacing.md, gap: 8 },
    section: { color: colors.text, fontSize: 16, fontWeight: '700' },
    body: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  });
