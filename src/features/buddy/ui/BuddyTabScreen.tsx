import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Speech from 'expo-speech';

import { EmptyState } from '@/shared/ui/EmptyState';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { GlassView } from '@/shared/ui/GlassView';
import { SidebarButton , useBottomContentInset } from '@/features/navigation';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance } from '@/shared/hooks/useMotion';
import { announce } from '@/platform/observability/announcements';
import { haptic } from '@/platform/haptics/haptics';
import {
  ensureStarterBuddy, evaluateBuddyProgress, getBuddyCustomization, getForm,
  getPersonality, getSpecies, publishUserInteraction, rewardDailyLogin, setBuddyMood,
  type BuddyAccessory, type BuddyAnimationState, type UserBuddy, xpForLevel,
} from '@/engine/buddy/index';
import { layout, radius, spacing } from '@/shared/theme/theme';
import { BuddyAvatar } from './BuddyAvatar';

function StatBar({ label, value, max = 100, color }: { label: string; value: number; max?: number; color: string }) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const pct = Math.max(0, Math.min(1, value / max));
  return (
    <View style={styles.statRow}>
      <AppText style={styles.statLabel}>{label}</AppText>
      <View style={[styles.statTrack, { backgroundColor: colors.surfaceAlt }]}>
        <View style={[styles.statFill, { width: `${pct * 100}%`, backgroundColor: color }]} />
      </View>
      <AppText style={styles.statValue}>{value}</AppText>
    </View>
  );
}

export default function BuddyScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomInset = useBottomContentInset();
  const { width } = useWindowDimensions();
  const { user } = useSession();
  const { open } = useSidebar();
  const heroEntrance = useEntrance({ offsetY: 8, duration: 240 });
  const cardEntrance = useEntrance({ delay: 90, offsetY: 8, duration: 240 });

  const [buddy, setBuddy] = useState<UserBuddy | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [anim, setAnim] = useState<BuddyAnimationState>('idle');
  const [accessory, setAccessory] = useState<BuddyAccessory>('none');
  const [speakingToken, setSpeakingToken] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const speaking = speakingToken !== null;
  const loadedRef = useRef(false);

  // Keep transient reactions self-clearing and cancel their timers on unmount.
  useEffect(() => {
    if (anim !== 'celebrating') return;

    const timer = setTimeout(() => setAnim('idle'), 1400);
    return () => clearTimeout(timer);
  }, [anim]);

  useEffect(() => {
    if (!feedback) return;

    const timer = setTimeout(() => setFeedback(null), 3600);
    return () => clearTimeout(timer);
  }, [feedback]);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setLoadError(null);
      const active = await ensureStarterBuddy(db, user.id);
      setBuddy(active);
      setAnim(active.mood === 'happy' ? 'happy' : active.mood === 'sleepy' ? 'sleeping' : 'idle');
      const [customization, daily] = await Promise.all([
        getBuddyCustomization(db, user.id, active.id),
        rewardDailyLogin(db, user.id),
      ]);
      setAccessory((customization.accessory as BuddyAccessory) ?? 'none');
      const current = daily.buddy ?? active;
      await evaluateBuddyProgress(db, user.id, current);
    } catch (err) {
      console.warn('Failed to load buddy', err);
      setLoadError('Could not load your buddy. Check your storage and try again.');
    }
    finally { setLoading(false); loadedRef.current = true; }
  }, [db, user]);

  useFocusEffect(useCallback(() => { if (!loadedRef.current) setLoading(true); void load(); }, [load]));

  const species = buddy ? getSpecies(buddy.speciesId) : undefined;
  const form = buddy ? getForm(buddy.currentFormId) : undefined;
  const personality = buddy ? getPersonality(buddy.speciesId) : undefined;
  const nextLevelXp = buddy ? xpForLevel(buddy.level) : 100;
  const prevLevelXp = buddy && buddy.level > 1 ? xpForLevel(buddy.level - 1) : 0;
  const xpPct = buddy ? Math.max(0, Math.min(1, (buddy.xp - prevLevelXp) / Math.max(1, nextLevelXp - prevLevelXp))) : 0;

  const runActivity = async (
    label: string,
    nextAnim: BuddyAnimationState,
    mood: UserBuddy['mood'],
    interaction: 'play' | 'feed' | 'pet' | 'train',
    message: string
  ) => {
    if (!user || !buddy || busy) return;
    haptic('selection');
    setBusy(true);
    setBusyAction(label);
    setAnim(nextAnim);
    try {
      publishUserInteraction({
        userId: user.id,
        interaction,
        surface: 'buddy_home',
        occurrenceId: `${buddy.id}:${Date.now()}:${interaction}`,
      });
      await setBuddyMood(db, user.id, buddy.id, mood);
      setAnim('celebrating');
      haptic('success');
      setFeedback(message);
      announce(`${label} complete. ${message}`);
    } catch (activityError) {
      console.warn('Could not update buddy.', activityError);
      setAnim('idle');
      setFeedback('That did not work. Please try again.');
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  const onVoice = () => {
    if (!buddy || !personality) return;
    haptic('selection');
    const text = `${personality.greeting} I am feeling ${buddy.mood} today.`;
    const token = `${Date.now()}:${Math.random()}`;
    const finish = () => setSpeakingToken((current) => (current === token ? null : current));
    setSpeakingToken(null);
    Speech.stop();
    Speech.speak(text, {
      rate: 0.95,
      pitch: 1.0,
      // Only animate the mouth once the platform confirms speech actually started.
      onStart: () => {
        setSpeakingToken((current) => (current === null || current === token ? token : current));
        setAnim('speaking');
      },
      onDone: finish,
      onStopped: finish,
      onError: finish,
    });
  };

  if (loading) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <GlassBackdrop />
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
          <AppText accessibilityLiveRegion="polite" style={styles.loadingText}>
            Waking up your buddy…
          </AppText>
        </View>
      </View>
    );
  }
  if (!buddy || !species || !form) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <GlassBackdrop />
        <View style={styles.centerFill}>
          <EmptyState
            icon="paw-outline"
            title={loadError ? 'Buddy unavailable' : 'No buddy found'}
            message={loadError ?? 'Your starter buddy could not be created yet.'}
            actionLabel="Try again"
            onAction={() => {
              setLoading(true);
              void load();
            }}
          />
        </View>
      </View>
    );
  }

  const displayName = buddy.nickname || form.name;

  return (
    <View style={styles.screen}>
      <GlassBackdrop />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingBottom: bottomInset, paddingHorizontal: spacing.lg }} showsVerticalScrollIndicator={false}>
        <View style={styles.headerRow}>
          <SidebarButton onPress={open} />
          <AppText accessibilityRole="header" style={styles.title}>Orbit Buddy</AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open buddy collection"
            hitSlop={4}
            onPress={() => router.navigate('/(app)/buddy/collection' as never)}
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            <Ionicons name="grid-outline" size={20} color={colors.text} />
          </Pressable>
        </View>

        <Animated.View style={heroEntrance}>
        <GlassView style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={{ flex: 1 }}>
              <AppText style={styles.buddyName}>{displayName}</AppText>
              <AppText style={styles.buddyMeta}>{species.mbti} · {species.group} · {form.element}</AppText>
              <AppText style={styles.buddyDesc}>{form.description}</AppText>
            </View>
            <View style={styles.levelBadge}><AppText style={styles.levelText}>Lv {buddy.level}</AppText></View>
          </View>

          <View style={styles.avatarWrap}>
            <BuddyAvatar speciesId={buddy.speciesId} formId={buddy.currentFormId} size={Math.min(280, Math.max(190, Math.floor(width - 96)))} state={anim} speaking={speaking} accessory={accessory} onStateChange={setAnim} />
          </View>

          <View style={styles.moodRow}>
            <View style={styles.moodChip}><AppText style={styles.moodChipText}>Mood: {buddy.mood}</AppText></View>
            <View style={styles.moodChip}><AppText style={styles.moodChipText}>Bond: {buddy.bond}%</AppText></View>
            <View style={styles.moodChip}><AppText style={styles.moodChipText}>{form.rarity}</AppText></View>
          </View>

          <View style={styles.xpBlock}>
            <View style={styles.xpRow}><AppText style={styles.xpLabel}>XP Progress</AppText><AppText style={styles.xpValue}>{buddy.xp - prevLevelXp} / {nextLevelXp - prevLevelXp}</AppText></View>
            <View style={styles.xpTrack}><View style={[styles.xpFill, { width: `${xpPct * 100}%` }]} /></View>
          </View>

          <View style={styles.statsGrid}>
            <StatBar label="POW" value={form.stats.power} color={colors.accent} />
            <StatBar label="INT" value={form.stats.intelligence} color={colors.blue} />
            <StatBar label="SPD" value={form.stats.speed} color={colors.success} />
            <StatBar label="AFF" value={form.stats.affinity} color={colors.warning} />
          </View>
        </GlassView>
        </Animated.View>

        <Animated.View style={cardEntrance}>
        <GlassView style={styles.card}>
          <AppText style={styles.sectionTitle}>Interact</AppText>
          <View style={styles.actionsGrid}>
            {[
              { icon: 'mic-outline', label: 'Voice', onPress: onVoice },
              { icon: 'game-controller-outline', label: 'Play', onPress: () => void runActivity('Play', 'playing', 'happy', 'play', personality?.encouragement ?? 'That was fun!') },
              { icon: 'restaurant-outline', label: 'Feed', onPress: () => void runActivity('Feed', 'feeding', 'happy', 'feed', 'Yum! Your buddy feels cared for.') },
              { icon: 'hand-left-outline', label: 'Pet', onPress: () => void runActivity('Pet', 'petting', 'calm', 'pet', personality?.comfort ?? 'Your buddy feels close to you.') },
              { icon: 'barbell-outline', label: 'Train', onPress: () => void runActivity('Train', 'thinking', 'focused', 'train', 'Training complete. Progress recorded.') },
              { icon: 'sparkles-outline', label: 'Evolve', onPress: () => router.navigate(`/(app)/buddy/evolve?id=${buddy.id}` as never) },
              { icon: 'person-outline', label: 'Profile', onPress: () => router.navigate(`/(app)/buddy/profile?id=${buddy.id}` as never) },
              { icon: 'git-branch-outline', label: 'Species', onPress: () => router.navigate(`/(app)/buddy/tree?speciesId=${buddy.speciesId}` as never) },
              { icon: 'stats-chart-outline', label: 'Progress', onPress: () => router.navigate(`/(app)/buddy/progress?id=${buddy.id}` as never) },
              { icon: 'time-outline', label: 'Reactions', onPress: () => router.navigate(`/(app)/buddy/reactions?id=${buddy.id}` as never) },
              { icon: 'color-palette-outline', label: 'Customize', onPress: () => router.navigate(`/(app)/buddy/customize?id=${buddy.id}` as never) },
            ].map((a) => (
              <Pressable
                key={a.label}
                accessibilityRole="button"
                accessibilityLabel={a.label}
                accessibilityState={{ disabled: busy, busy: busyAction === a.label }}
                disabled={busy}
                onPress={a.onPress}
                style={({ pressed }) => [
                  styles.actionBtn,
                  (busy && busyAction !== a.label) && styles.actionDisabled,
                  pressed && styles.pressed,
                ]}
              >
                {busyAction === a.label ? (
                  <ActivityIndicator size="small" color={colors.accent} />
                ) : (
                  <Ionicons name={a.icon as never} size={20} color={colors.accent} />
                )}
                <AppText style={styles.actionLabel}>{a.label}</AppText>
              </Pressable>
            ))}
          </View>

          {feedback ? (
            <AppText accessibilityLiveRegion="polite" style={styles.feedback}>
              {feedback}
            </AppText>
          ) : null}
        </GlassView>
        </Animated.View>

        <Animated.View style={cardEntrance}>
        <GlassView style={styles.card}>
          <AppText style={styles.sectionTitle}>Personality</AppText>
          <AppText style={styles.personalityLine}>{personality?.conversationStyle}</AppText>
          <AppText style={styles.personalityHint}>{`"${personality?.greeting ?? ""}"`}</AppText>
          <View style={styles.traitRow}>
            {[
              ['INT', personality?.intelligence], ['FRI', personality?.friendliness], ['CUR', personality?.curiosity], ['PLY', personality?.playfulness],
            ].map(([k, v]) => (
              <View key={String(k)} style={styles.traitChip}><AppText style={styles.traitText}>{k} {v}</AppText></View>
            ))}
          </View>
        </GlassView>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  centerFill: { flex: 1, justifyContent: 'center', paddingHorizontal: spacing.lg },
  loadingText: { color: colors.textMuted, fontSize: 13 },
  emptyText: { color: colors.textMuted, fontSize: 15 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg },
  title: { color: colors.text, fontSize: 28, fontWeight: '700' },
  iconBtn: { width: layout.iconButton, height: layout.iconButton, borderRadius: layout.iconButton / 2, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  heroCard: { padding: spacing.lg, marginBottom: spacing.md },
  heroTop: { flexDirection: 'row', gap: spacing.md },
  buddyName: { color: colors.text, fontSize: 30, fontWeight: '700' },
  buddyMeta: { color: colors.accent, fontSize: 13, fontWeight: '600', marginTop: 2, textTransform: 'uppercase' },
  buddyDesc: { color: colors.textMuted, fontSize: 14, marginTop: 8, lineHeight: 20 },
  levelBadge: { backgroundColor: colors.accentSoft, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, alignSelf: 'flex-start' },
  levelText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  avatarWrap: { alignItems: 'center', justifyContent: 'center', marginVertical: spacing.md },
  moodRow: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'center', marginBottom: spacing.md, flexWrap: 'wrap' },
  moodChip: { backgroundColor: colors.surfaceAlt, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill },
  moodChipText: { color: colors.textMuted, fontSize: 12, fontWeight: '600', textTransform: 'capitalize' },
  xpBlock: { marginBottom: spacing.md },
  xpRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  xpLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  xpValue: { color: colors.textMuted, fontSize: 12 },
  xpTrack: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  xpFill: { height: '100%', backgroundColor: colors.accent, borderRadius: 4 },
  statsGrid: { gap: 8 },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statLabel: { width: 36, color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  statTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  statFill: { height: '100%', borderRadius: 4 },
  statValue: { width: 28, textAlign: 'right', color: colors.textMuted, fontSize: 11 },
  card: { padding: spacing.lg, marginBottom: spacing.md },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: spacing.md },
  actionsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  actionBtn: { width: '31%', minHeight: layout.touchTarget, backgroundColor: colors.surfaceAlt, borderRadius: radius.md, paddingVertical: 14, alignItems: 'center', justifyContent: 'center', gap: 6 },
  actionDisabled: { opacity: 0.45 },
  actionLabel: { color: colors.text, fontSize: 12, fontWeight: '600' },
  feedback: { color: colors.accent, fontSize: 13, lineHeight: 19, marginTop: spacing.md },
  pressed: { opacity: 0.72 },
  personalityLine: { color: colors.text, fontSize: 14, fontWeight: '600', marginBottom: 4, textTransform: 'capitalize' },
  personalityHint: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: spacing.md },
  traitRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  traitChip: { backgroundColor: colors.surfaceAlt, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill },
  traitText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
});
