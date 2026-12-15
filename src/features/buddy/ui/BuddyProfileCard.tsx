import Ionicons from '@expo/vector-icons/Ionicons';
import { type ElementRef, useCallback, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { BuddyAvatar } from '@/features/buddy/ui/BuddyAvatar';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import {
  BUDDY_IDENTITY_STAT_KEYS,
  BUDDY_IDENTITY_STAT_LABEL_BY_KEY,
  getBuddyBones,
  getBuddyQuirkLine,
} from '@/engine/buddy/bones';
import { getBuddyCharacterProfile } from '@/engine/buddy/characters/profiles';
import { shareBuddyCard } from '@/engine/buddy/share';
import { normalizeBuddySoulText, type BuddySoul } from '@/engine/buddy/soul';
import { getForm, getSpecies } from '@/engine/buddy/species';
import type { UserBuddy } from '@/engine/buddy/types';
import { layout, radius, spacing } from '@/shared/theme/theme';

export type BuddyProfileCardProps = {
  visible: boolean;
  buddy: UserBuddy | null;
  onClose: () => void;
  /** Increment to replay local petting hearts on the card avatar. */
  petPulse?: number;
  /** In-memory Soul result; the local template quirk is used when absent. */
  soul?: BuddySoul | null;
  soulPending?: boolean;
  onGenerateSoul?: () => void;
  onNotice?: (notice: string) => void;
};

/** Lightweight Buddy card opened by `/buddy`; only Soul is an explicit AI action. */
export function BuddyProfileCard({
  visible,
  buddy,
  onClose,
  petPulse = 0,
  soul = null,
  soulPending = false,
  onGenerateSoul,
  onNotice,
}: BuddyProfileCardProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const shareRef = useRef<ElementRef<typeof View>>(null);
  const [sharing, setSharing] = useState(false);

  const handleShare = useCallback(async () => {
    const target = shareRef.current;
    if (!buddy || !target || sharing) return;
    setSharing(true);
    try {
      // Loaded only on press so a missing native module cannot break startup.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const viewShot = require('react-native-view-shot') as typeof import('react-native-view-shot');
      const uri = await viewShot.captureRef(target, {
        fileName: 'buddy-card',
        format: 'png',
      });
      await shareBuddyCard(uri, buddy);
      onNotice?.('Buddy card shared.');
    } catch {
      onNotice?.('Could not share the Buddy card.');
    } finally {
      setSharing(false);
    }
  }, [buddy, onNotice, sharing]);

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
  const soulText = soul ? normalizeBuddySoulText(soul.text) : '';
  const quirk = soulText || getBuddyQuirkLine(bones);
  const soulIsAi = soul?.source === 'ai' && soulText.length > 0;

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
            <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.title}>
              Buddy profile
            </AppText>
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
            <View
              collapsable={false}
              ref={shareRef}
              style={styles.shareCard}
              testID="buddy-share-card-preview"
            >
              <AppText
                allowFontScaling
                maxFontSizeMultiplier={1.5}
                style={styles.brand}
              >
                ORBIT BUDDY
              </AppText>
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
                  <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.name}>
                    {displayName}
                  </AppText>
                  {isShiny ? (
                    <AppText
                      allowFontScaling
                      accessibilityLabel="Shiny form"
                      maxFontSizeMultiplier={1.5}
                      style={styles.shiny}
                      testID="buddy-shiny-mark"
                    >
                      ✦ Shiny form
                    </AppText>
                  ) : null}
                  {soulIsAi ? (
                    <AppText
                      allowFontScaling
                      accessibilityLabel="AI-generated soul"
                      maxFontSizeMultiplier={1.5}
                      style={styles.aiBadge}
                      testID="buddy-soul-ai-badge"
                    >
                      AI soul
                    </AppText>
                  ) : null}
                  <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.meta}>
                    {profile.mbti} · {profile.personalityGroup} · {profile.species}
                  </AppText>
                </View>
              </View>

              <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.section}>
                Identity
              </AppText>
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
                      <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.statLabel}>
                        {label}
                      </AppText>
                      {isPeak ? (
                        <AppText
                          accessibilityLabel="Peak stat"
                          style={styles.peak}
                          testID={`buddy-stat-peak-${key}`}
                        >
                          ★
                        </AppText>
                      ) : null}
                      <View style={styles.track}>
                        <View
                          style={[styles.fill, { backgroundColor: colors.accent, width: `${value}%` }]}
                        />
                      </View>
                      <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.statValue}>
                        {value}
                      </AppText>
                    </View>
                  );
                })}
              </View>

              <AppText
                allowFontScaling
                maxFontSizeMultiplier={1.5}
                style={styles.quirk}
                testID="buddy-quirk"
              >
                {quirk}
              </AppText>
              <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.shareNote}>
                Identity only · no XP, bond or chat data
              </AppText>
            </View>

            <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.progression}>
              Level {buddy.level} · Bond {buddy.bond}%
            </AppText>

            <View style={styles.actions}>
              {onGenerateSoul ? (
                <Pressable
                  accessibilityLabel={soulPending ? 'Generating Buddy soul' : 'Generate Buddy soul with AI'}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: soulPending }}
                  disabled={soulPending}
                  onPress={onGenerateSoul}
                  style={({ pressed }) => [
                    styles.actionButton,
                    pressed && styles.pressed,
                    soulPending && styles.disabled,
                  ]}
                  testID="buddy-generate-soul"
                >
                  <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.actionLabel}>
                    {soulPending ? 'Asking Buddy…' : 'Invite a soul'}
                  </AppText>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityLabel={sharing ? 'Preparing Buddy card' : 'Share Buddy card'}
                accessibilityRole="button"
                accessibilityState={{ disabled: sharing }}
                disabled={sharing}
                onPress={() => void handleShare()}
                style={({ pressed }) => [
                  styles.actionButton,
                  pressed && styles.pressed,
                  sharing && styles.disabled,
                ]}
                testID="buddy-share-card"
              >
                <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.actionLabel}>
                  {sharing ? 'Preparing…' : 'Share card'}
                </AppText>
              </Pressable>
            </View>

            <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.note}>
              {'Stats and template quirks stay on this device. Soul uses AI only when you ask. Sharing sends only the card above.'}
            </AppText>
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
    disabled: { opacity: 0.55 },
    scroll: { maxHeight: 420 },
    shareCard: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.md,
      borderWidth: 1,
      padding: spacing.sm,
    },
    brand: {
      color: colors.accent,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1.2,
      marginBottom: spacing.sm,
    },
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
    aiBadge: {
      alignSelf: 'flex-start',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.pill,
      color: colors.accentStrong,
      fontSize: 11,
      fontWeight: '700',
      marginTop: 4,
      overflow: 'hidden',
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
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
    shareNote: {
      color: colors.textFaint,
      fontSize: 10,
      marginTop: spacing.sm,
    },
    progression: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: spacing.sm,
    },
    actions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    actionButton: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.md,
      flex: 1,
      height: layout.touchTarget,
      justifyContent: 'center',
    },
    actionLabel: {
      color: colors.accentStrong,
      fontSize: 12,
      fontWeight: '700',
    },
    note: {
      color: colors.textFaint,
      fontSize: 12,
      lineHeight: 17,
      marginTop: spacing.md,
    },
  });
