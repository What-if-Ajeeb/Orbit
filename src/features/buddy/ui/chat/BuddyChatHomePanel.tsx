import Ionicons from '@expo/vector-icons/Ionicons';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import {
  BUDDY_ACCESSORIES,
  getBuddyCustomization,
  type BuddyAccessory,
} from '@/engine/buddy/index';
import { getBuddyBones } from '@/engine/buddy/bones';
import { getBuddyCharacterProfile } from '@/engine/buddy/characters/profiles';
import { xpForLevel } from '@/engine/buddy/types';
import { getPersonality } from '@/engine/buddy/personality';
import { getForm, getSpecies } from '@/engine/buddy/species';
import { localBuddySoul } from '@/engine/buddy/soul';
import { buddyMoodLabel } from '@/engine/buddy/labels';
import { useSession } from '@/platform/auth/context';
import { AppText } from '@/shared/ui/AppText';
import { BuddyAvatar } from '@/features/buddy/ui/BuddyAvatar';
import { useAppTheme, useStyles } from '@/shared/theme/context';

import { makeBuddyChatStyles } from './buddyChatStyles';
import type { BuddyChatPanelProps, BuddyChatSoul } from './buddyChatTypes';

type Props = BuddyChatPanelProps & {
  soul: BuddyChatSoul;
  soulPending: boolean;
  petPulse: number;
  onGenerateSoul: () => void;
};

function StatBar({ label, value }: { label: string; value: number }) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeBuddyChatStyles);
  const pct = Math.max(0, Math.min(1, value / 100));
  return (
    <View style={styles.statRow}>
      <AppText style={styles.statLabel}>{label}</AppText>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: colors.accent }]} />
      </View>
      <AppText style={styles.statValue}>{value}</AppText>
    </View>
  );
}

const INTERACTIONS: {
  kind: 'voice' | 'pet' | 'feed' | 'play' | 'train' | 'card';
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { kind: 'voice', label: 'Voice', icon: 'mic-outline' },
  { kind: 'pet', label: 'Pet', icon: 'hand-left-outline' },
  { kind: 'feed', label: 'Feed', icon: 'restaurant-outline' },
  { kind: 'play', label: 'Play', icon: 'game-controller-outline' },
  { kind: 'train', label: 'Train', icon: 'barbell-outline' },
  { kind: 'card', label: 'Card', icon: 'id-card-outline' },
];

export function BuddyChatHomePanel({
  buddy,
  soul,
  soulPending,
  petPulse,
  onCommand,
  onGenerateSoul,
}: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeBuddyChatStyles);
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const [accessory, setAccessory] = useState<BuddyAccessory>('none');
  const species = getSpecies(buddy.speciesId);
  const form = getForm(buddy.currentFormId);
  const personality = getPersonality(buddy.speciesId);
  const profile = getBuddyCharacterProfile(buddy.speciesId);
  const bones = getBuddyBones(buddy.id, buddy.speciesId, form?.rarity ?? 'common');
  const nextLevelXp = xpForLevel(buddy.level);
  const prevLevelXp = buddy.level > 1 ? xpForLevel(buddy.level - 1) : 0;
  const xpPct = Math.max(
    0,
    Math.min(1, (buddy.xp - prevLevelXp) / Math.max(1, nextLevelXp - prevLevelXp))
  );
  const displayName = buddy.nickname?.trim() || form?.name || species?.name || profile.name || 'Buddy';
  const activeSoul = soul && soul.buddyId === buddy.id ? soul : null;
  const soulIsAi = activeSoul?.source === 'ai' && activeSoul.text.length > 0;
  const quirk = activeSoul?.text || localBuddySoul(buddy).text;

  useEffect(() => {
    if (userId == null) return;
    let cancelled = false;
    void (async () => {
      try {
        const values = await getBuddyCustomization(db, userId, buddy.id);
        if (cancelled) return;
        const value = values.accessory as BuddyAccessory | undefined;
        setAccessory(
          BUDDY_ACCESSORIES.some((item) => item.id === value) ? value! : 'none'
        );
      } catch (error) {
        console.warn('Buddy customization could not load.', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [buddy.id, db, userId]);

  return (
    <ScrollView
      contentContainerStyle={styles.panelScroll}
      showsVerticalScrollIndicator={false}
      style={styles.panelBody}
      testID="buddy-chat-panel-home"
    >
      <View style={styles.card}>
        <View style={styles.heroRow}>
          <BuddyAvatar
            accessory={accessory}
            formId={buddy.currentFormId}
            heartPulse={petPulse}
            interactive={false}
            size={88}
            speciesId={buddy.speciesId}
            state="idle"
          />
          <View style={styles.flexOne}>
            <AppText style={styles.heroName}>{displayName}</AppText>
            <AppText style={styles.heroMeta}>
              {species?.mbti} · {species?.group} · {form?.element}
            </AppText>
            <AppText numberOfLines={2} style={styles.body}>
              {form?.description}
            </AppText>
            <View style={[styles.chipRow, { marginTop: 4 }]}>
              <View style={styles.chip}>
                <AppText style={styles.chipText}>Lv {buddy.level}</AppText>
              </View>
              <View style={styles.chip}>
                <AppText style={styles.chipText}>{buddyMoodLabel(buddy.mood)}</AppText>
              </View>
              <View style={styles.chip}>
                <AppText style={styles.chipText}>Bond {buddy.bond}%</AppText>
              </View>
              <View style={styles.chip}>
                <AppText style={styles.chipText}>{form?.rarity}</AppText>
              </View>
            </View>
          </View>
        </View>

        <View>
          <View style={styles.xpRow}>
            <AppText style={styles.xpLabel}>XP Progress</AppText>
            <AppText style={styles.xpValue}>
              {buddy.xp - prevLevelXp} / {nextLevelXp - prevLevelXp}
            </AppText>
          </View>
          <View style={styles.xpTrack}>
            <View style={[styles.xpFill, { width: `${xpPct * 100}%` }]} />
          </View>
        </View>

        <View style={styles.gapXs}>
          <StatBar label="POW" value={form?.stats.power ?? 0} />
          <StatBar label="INT" value={form?.stats.intelligence ?? 0} />
          <StatBar label="SPD" value={form?.stats.speed ?? 0} />
          <StatBar label="AFF" value={form?.stats.affinity ?? 0} />
        </View>
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Interact</AppText>
        <View style={styles.actionGrid}>
          {INTERACTIONS.map((item) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.label}
              key={item.kind}
              onPress={() => void onCommand({ kind: item.kind, raw: `#buddy-${item.kind}` })}
              style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
            >
              <Ionicons name={item.icon} size={18} color={colors.accent} />
              <AppText style={styles.actionLabel}>{item.label}</AppText>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.soulCard}>
        <View style={styles.row}>
          <AppText style={styles.subSection}>Soul</AppText>
          {soulIsAi ? (
            <AppText
              accessibilityLabel="AI-generated soul"
              style={styles.aiBadge}
              testID="buddy-soul-ai-badge"
            >
              AI soul
            </AppText>
          ) : null}
        </View>
        <AppText style={styles.soulText}>{quirk}</AppText>
        <Pressable
          accessibilityLabel={soulPending ? 'Generating Buddy soul' : 'Generate Buddy soul with AI'}
          accessibilityRole="button"
          accessibilityState={{ disabled: soulPending }}
          disabled={soulPending}
          onPress={onGenerateSoul}
          style={({ pressed }) => [
            styles.secondaryButton,
            styles.alignEnd,
            pressed && styles.pressed,
            soulPending && styles.disabled,
          ]}
          testID="buddy-generate-soul"
        >
          <AppText style={styles.secondaryText}>
            {soulPending ? 'Asking Buddy…' : 'Invite a soul'}
          </AppText>
        </Pressable>
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Personality</AppText>
        <AppText style={styles.subSection}>{personality?.conversationStyle}</AppText>
        <AppText style={styles.body}>“{personality?.greeting ?? ''}”</AppText>
        <View style={styles.chipRow}>
          <View style={styles.chip}>
            <AppText style={styles.chipText}>INT {personality?.intelligence}</AppText>
          </View>
          <View style={styles.chip}>
            <AppText style={styles.chipText}>FRI {personality?.friendliness}</AppText>
          </View>
          <View style={styles.chip}>
            <AppText style={styles.chipText}>CUR {personality?.curiosity}</AppText>
          </View>
          <View style={styles.chip}>
            <AppText style={styles.chipText}>PLY {personality?.playfulness}</AppText>
          </View>
        </View>
        <AppText style={styles.note}>
          Identity stats: {BUDDY_STAT_LINE(bones.stats)}. Flavor only — no permissions or agent changes.
        </AppText>
      </View>
    </ScrollView>
  );
}

function BUDDY_STAT_LINE(stats: Record<string, number>): string {
  return Object.entries(stats)
    .map(([key, value]) => `${key} ${value}`)
    .join(' · ');
}
