import { ScrollView, View } from 'react-native';

import { BUDDY_IDENTITY_STAT_KEYS, BUDDY_IDENTITY_STAT_LABEL_BY_KEY, getBuddyBones } from '@/engine/buddy/bones';
import { getBuddyCharacterProfile } from '@/engine/buddy/characters/profiles';
import { getForm, getSpecies } from '@/engine/buddy/species';
import { buddyAttributeLabel, buddyEventLabel, buddyMoodLabel } from '@/engine/buddy/labels';
import { xpForLevel } from '@/engine/buddy/types';
import { AppText } from '@/shared/ui/AppText';
import { BuddyAvatar } from '@/features/buddy/ui/BuddyAvatar';
import { useAppTheme, useStyles } from '@/shared/theme/context';

import { makeBuddyChatStyles } from './buddyChatStyles';
import type { BuddyChatPanelProps } from './buddyChatTypes';

export function BuddyChatProfilePanel({ buddy }: BuddyChatPanelProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeBuddyChatStyles);
  const profile = getBuddyCharacterProfile(buddy.speciesId);
  const species = getSpecies(buddy.speciesId);
  const form = getForm(buddy.currentFormId);
  const bones = getBuddyBones(buddy.id, buddy.speciesId, form?.rarity ?? 'common');
  const displayName = buddy.nickname?.trim() || form?.name || species?.name || profile.name || 'Buddy';

  return (
    <ScrollView
      contentContainerStyle={styles.panelScroll}
      showsVerticalScrollIndicator={false}
      style={styles.panelBody}
      testID="buddy-chat-panel-profile"
    >
      <View style={styles.card}>
        <View style={styles.heroRow}>
          <BuddyAvatar
            formId={buddy.currentFormId}
            interactive={false}
            size={72}
            speciesId={buddy.speciesId}
          />
          <View style={styles.flexOne}>
            <AppText style={styles.heroName}>{displayName}</AppText>
            <AppText style={styles.heroMeta}>
              {profile.mbti} · {profile.personalityGroup} · {profile.species}
            </AppText>
            <AppText style={styles.body}>
              Level {buddy.level} · Bond {buddy.bond}% · {buddyMoodLabel(buddy.mood)}
            </AppText>
            <AppText style={styles.note}>
              {profile.characterId} · {xpForLevel(buddy.level)} XP level threshold
            </AppText>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>About</AppText>
        <AppText style={styles.body}>{profile.description}</AppText>
        <AppText style={styles.body}>Communication: {profile.communicationStyle}</AppText>
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Identity stats</AppText>
        {BUDDY_IDENTITY_STAT_KEYS.map((key) => (
          <View key={key} style={styles.statRow}>
            <AppText style={[styles.statLabel, { width: 64 }]}>
              {BUDDY_IDENTITY_STAT_LABEL_BY_KEY[key]}
              {key === bones.peakStat ? ' ★' : ''}
            </AppText>
            <View style={styles.track}>
              <View
                style={[
                  styles.fill,
                  { width: `${bones.stats[key]}%`, backgroundColor: colors.accent },
                ]}
              />
            </View>
            <AppText style={styles.statValue}>{bones.stats[key]}</AppText>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Attribute profile</AppText>
        {Object.entries(profile.attributes).map(([key, value]) => (
          <View key={key} style={styles.row}>
            <AppText style={styles.rowLabel}>{buddyAttributeLabel(key)}</AppText>
            <AppText style={styles.rowValue}>{value}/10</AppText>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Reaction language</AppText>
        <AppText style={styles.body}>
          Task done: {profile.reactionTemplates.task_completed[0]}
        </AppText>
        <AppText style={styles.body}>
          Setback: {profile.reactionTemplates.task_failed[0]}
        </AppText>
        <AppText style={styles.body}>
          Approval: {profile.reactionTemplates.approval_required[0]}
        </AppText>
        <AppText style={styles.note}>
          Stored reactions appear in the Reactions panel.
        </AppText>
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Expression & animation map</AppText>
        {Object.entries(profile.animationMap).map(([event, animation]) => (
          <View key={event} style={styles.row}>
            <AppText style={styles.rowLabel}>{buddyEventLabel(event)}</AppText>
            <AppText style={styles.rowValue}>{animation}</AppText>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
