import Ionicons from '@expo/vector-icons/Ionicons';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';

import {
  listBuddyAchievements,
  listCharacterUnlocks,
  listDailyCounters,
  xpProgress,
  type BuddyAchievementRecord,
  type BuddyCharacterUnlockRecord,
} from '@/engine/buddy/index';
import { buddyRewardActionLabel, buddySpeciesLabel } from '@/engine/buddy/labels';
import { DAILY_REWARD_CAPS, REWARDS } from '@/engine/buddy/reward-policy';
import { useSession } from '@/platform/auth/context';
import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles } from '@/shared/theme/context';

import { makeBuddyChatStyles } from './buddyChatStyles';
import type { BuddyChatPanelProps } from './buddyChatTypes';

export function BuddyChatProgressPanel({ buddy }: BuddyChatPanelProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeBuddyChatStyles);
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const [achievements, setAchievements] = useState<BuddyAchievementRecord[]>([]);
  const [unlocks, setUnlocks] = useState<BuddyCharacterUnlockRecord[]>([]);
  const [counters, setCounters] = useState<{ action: string; count: number }[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (userId == null) return;
    let cancelled = false;
    void Promise.all([
      listBuddyAchievements(db, userId, buddy.id),
      listCharacterUnlocks(db, userId),
      listDailyCounters(db, userId, buddy.id),
    ])
      .then(([nextAchievements, nextUnlocks, nextCounters]) => {
        if (cancelled) return;
        setAchievements(nextAchievements);
        setUnlocks(nextUnlocks);
        setCounters(nextCounters);
      })
      .catch((error) => console.warn('Buddy progress could not load.', error))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [buddy.id, db, userId]);

  if (loading) {
    return (
      <View style={styles.loading} testID="buddy-chat-panel-progress">
        <ActivityIndicator color={colors.accent} />
        <AppText style={styles.loadingText}>Loading progress…</AppText>
      </View>
    );
  }

  const progress = xpProgress(buddy.xp, buddy.level);
  const unlockedCount = unlocks.filter((entry) => entry.unlockedAt !== null).length;

  return (
    <ScrollView
      contentContainerStyle={styles.panelScroll}
      showsVerticalScrollIndicator={false}
      style={styles.panelBody}
      testID="buddy-chat-panel-progress"
    >
      <View style={styles.card}>
        <AppText style={styles.section}>Level {buddy.level}</AppText>
        <AppText style={styles.body}>
          {progress.current} / {progress.needed} XP toward the next level
        </AppText>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.min(100, Math.max(0, progress.pct * 100))}%` }]} />
        </View>
        <AppText style={styles.note}>
          Level, XP and Bond are identity/progression flavor. They do not grant permissions or
          improve Agent performance.
        </AppText>
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Today</AppText>
        {Object.entries(REWARDS).map(([reason, amount]) => {
          const action = reason as keyof typeof REWARDS;
          const count = counters.find((entry) => entry.action === action)?.count ?? 0;
          const cap = DAILY_REWARD_CAPS[action];
          return (
            <View key={reason} style={styles.row}>
              <AppText style={styles.rowLabel}>{buddyRewardActionLabel(reason)}</AppText>
              <AppText style={styles.rowValue}>
                {count}/{cap} · +{amount.xp} XP
              </AppText>
            </View>
          );
        })}
        <AppText style={styles.note}>
          Rewards are unique per source event and capped per local day.
        </AppText>
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Achievements</AppText>
        {achievements.map((achievement) => {
          const earned = achievement.unlockedAt !== null;
          return (
            <View key={achievement.id} style={styles.row}>
              <View style={styles.rowCopy}>
                <AppText style={[styles.rowLabel, !earned && styles.muted]}>
                  {achievement.title}
                </AppText>
                <AppText style={[styles.note, !earned && styles.muted]}>
                  {achievement.description}
                </AppText>
              </View>
              <Ionicons
                name={earned ? 'checkmark-circle' : 'ellipse-outline'}
                size={18}
                color={earned ? colors.success : colors.textFaint}
              />
            </View>
          );
        })}
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>
          Characters · {unlockedCount}/{unlocks.length}
        </AppText>
        {unlocks.map((unlock) => {
          const earned = unlock.unlockedAt !== null;
          return (
            <View key={unlock.speciesId} style={styles.row}>
              <AppText style={[styles.rowLabel, !earned && styles.muted]}>
                {buddySpeciesLabel(unlock.speciesId)}
              </AppText>
              <AppText style={[styles.rowValue, !earned && styles.muted]}>
                {earned ? 'Unlocked' : unlock.reason}
              </AppText>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}
