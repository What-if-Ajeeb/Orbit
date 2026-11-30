import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { BuddyAvatar } from './BuddyAvatar';
import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import {
  BUDDY_IDENTITY_STAT_KEYS,
  BUDDY_IDENTITY_STAT_LABEL_BY_KEY,
  getBuddyBones,
  getBuddyQuirkLine,
} from '@/lib/buddy/bones';
import { getBuddyCharacterProfile } from '@/lib/buddy/characters/profiles';
import { getForm, getSpecies } from '@/lib/buddy/species';
import type { UserBuddy } from '@/lib/buddy/types';
import { layout, radius, spacing } from '@/theme';

export type BuddyProfileCardProps = {
  visible: boolean;
  buddy: UserBuddy | null;
  onClose: () => void;
  /** Increment to replay local petting hearts on the card avatar. */
  petPulse?: number;
};

/** Lightweight, local-only card opened by the `/buddy` composer command. */
export function BuddyProfileCard({ visible, buddy, onClose, petPulse = 0 }: BuddyProfileCardProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  if (!visible || !buddy) {
    return null;
  }

  const profile = getBuddyCharacterProfile(buddy.speciesId);
  const species = getSpecies(buddy.speciesId);
  const form = getForm(buddy.currentFormId);
  const displayName =
    buddy.nickname?.trim() || form?.name || species?.name || profile.name || 'Buddy';
  const rarity = form?.rarity ?? 'common';
  const isShiny = rarity === 'shiny';
  const bones = getBuddyBones(buddy.id, buddy.speciesId, rarity);

  return (
    <Modal
      accessibilityViewIsModal
      animationType="fade"
      onRequestClose={onClose}
      transparent
      visible={visible}
    >
      <View style={styles.overlay}>
        <Pressable
          accessibilityLabel="Close Buddy profile"
          accessibilityRole="button"
          onPress={onClose}
          style={styles.backdrop}
        />
        <View style={styles.card} testID="buddy-profile-card">
          <View style={styles.header}>
            <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.title}>
              Buddy profile
            </Text>
            <Pressable
              accessibilityLabel="Close Buddy profile"
              accessibilityRole="button"
              hitSlop={8}
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={20} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} style={styles.scroll}>
            <View style={styles.hero}>
              <BuddyAvatar
                formId={buddy.currentFormId}
                heartPulse={petPulse}
                interactive={false}
                size={72}
                speciesId={buddy.speciesId}
                state="idle"
              />
              <View style={styles.heroCopy}>
                <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.name}>
                  {displayName}
                </Text>
                {isShiny ? (
                  <Text
                    allowFontScaling
                    accessibilityLabel="Shiny form"
                    maxFontSizeMultiplier={1.5}
                    style={styles.shiny}
                    testID="buddy-shiny-mark"
                  >
                    ✦ Shiny form
                  </Text>
                ) : null}
                <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.meta}>
                  {profile.mbti} · {profile.personalityGroup} · {profile.species}
                </Text>
                <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.meta}>
                  Level {buddy.level} · Bond {buddy.bond}%
                </Text>
              </View>
            </View>

            <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.section}>
              Identity
            </Text>
            <View style={styles.stats}>
              {BUDDY_IDENTITY_STAT_KEYS.map((key) => {
                const value = bones.stats[key];
                const label = BUDDY_IDENTITY_STAT_LABEL_BY_KEY[key];
                const isPeak = key === bones.peakStat;
                return (
                  <View
                    accessibilityLabel={`${label}: ${value} out of 100${isPeak ? ', peak stat' : ''}`}
                    accessibilityRole="text"
                    key={key}
                    style={styles.statRow}
                    testID={`buddy-stat-${key}`}
                  >
                    <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.statLabel}>
                      {label}
                    </Text>
                    {isPeak ? (
                      <Text
                        accessibilityLabel="Peak stat"
                        style={styles.peak}
                        testID={`buddy-stat-peak-${key}`}
                      >
                        ★
                      </Text>
                    ) : null}
                    <View style={styles.track}>
                      <View
                        style={[styles.fill, { backgroundColor: colors.accent, width: `${value}%` }]}
                      />
                    </View>
                    <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.statValue}>
                      {value}
                    </Text>
                  </View>
                );
              })}
            </View>

            <Text
              allowFontScaling
              maxFontSizeMultiplier={1.5}
              style={styles.quirk}
              testID="buddy-quirk"
            >
              {getBuddyQuirkLine(bones)}
            </Text>
            <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.note}>
              {'Reactions run on your phone and use no AI. Buddy only uses your AI provider when you ask it something.'}
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    overlay: {
      alignItems: 'center',
      flex: 1,
      justifyContent: 'center',
      padding: spacing.lg,
    },
    backdrop: {
      backgroundColor: 'rgba(20, 20, 19, 0.52)',
      bottom: 0,
      left: 0,
      position: 'absolute',
      right: 0,
      top: 0,
    },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: 1,
      maxHeight: '80%',
      maxWidth: 420,
      padding: spacing.md,
      width: '100%',
    },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    title: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
    },
    closeButton: {
      alignItems: 'center',
      height: layout.touchTarget,
      justifyContent: 'center',
      width: layout.touchTarget,
    },
    pressed: { opacity: 0.7 },
    scroll: { maxHeight: 420 },
    hero: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.md,
      flexDirection: 'row',
      gap: spacing.md,
      marginBottom: spacing.md,
      padding: spacing.sm,
    },
    heroCopy: { flex: 1, minWidth: 0 },
    name: { color: colors.text, fontSize: 20, fontWeight: '700' },
    meta: { color: colors.textMuted, fontSize: 12, marginTop: 3 },
    shiny: { color: colors.accent, fontSize: 12, fontWeight: '700', marginTop: 3 },
    section: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 1,
      marginBottom: spacing.sm,
      textTransform: 'uppercase',
    },
    stats: { gap: spacing.sm },
    statRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
    statLabel: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
      width: 78,
    },
    track: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.pill,
      flex: 1,
      height: 8,
      overflow: 'hidden',
    },
    fill: { borderRadius: radius.pill, height: '100%' },
    peak: { color: colors.accent, fontSize: 12 },
    statValue: { color: colors.text, fontSize: 12, minWidth: 26, textAlign: 'right' },
    quirk: {
      color: colors.text,
      fontSize: 13,
      fontStyle: 'italic',
      marginTop: spacing.md,
    },
    note: {
      color: colors.textFaint,
      fontSize: 12,
      lineHeight: 17,
      marginTop: spacing.md,
    },
  });
