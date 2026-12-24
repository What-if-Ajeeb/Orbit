import Ionicons from '@expo/vector-icons/Ionicons';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import {
  ALL_SPECIES_IDS,
  claimUnlockedCharacter,
  evaluateBuddyProgress,
  getForm,
  getSpecies,
  listCharacterUnlocks,
  listUserBuddies,
  setActiveBuddy as setActiveBuddyInStore,
  type BuddyCharacterUnlockRecord,
  type UserBuddy,
} from '@/engine/buddy/index';
import { useSession } from '@/platform/auth/context';
import { AppText } from '@/shared/ui/AppText';
import { BuddyAvatar } from '@/features/buddy/ui/BuddyAvatar';
import { useAppTheme, useStyles } from '@/shared/theme/context';

import { makeBuddyChatStyles } from './buddyChatStyles';
import type { BuddyChatPanelProps } from './buddyChatTypes';

type Filter = 'all' | 'owned' | 'unlocked' | 'shiny' | 'mythical';

export function BuddyChatCollectionPanel({
  buddy,
  onBuddyChanged,
  onNotice,
  onSelectPanel,
}: BuddyChatPanelProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeBuddyChatStyles);
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const [owned, setOwned] = useState<UserBuddy[]>([]);
  const [unlocks, setUnlocks] = useState<BuddyCharacterUnlockRecord[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (userId == null) return;
    try {
      setLoading(true);
      await evaluateBuddyProgress(db, userId, buddy);
      const [list, unlockRecords] = await Promise.all([
        listUserBuddies(db, userId),
        listCharacterUnlocks(db, userId),
      ]);
      setOwned(list);
      setUnlocks(unlockRecords);
    } catch (error) {
      console.warn('Could not load Buddy collection.', error);
      onNotice('Could not load Buddy collection.');
    } finally {
      setLoading(false);
    }
  }, [buddy, db, onNotice, userId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await load();
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const ownedMap = useMemo(() => new Map(owned.map((entry) => [entry.speciesId, entry])), [owned]);
  const unlockMap = useMemo(
    () => new Map(unlocks.map((unlock) => [unlock.speciesId, unlock])),
    [unlocks]
  );
  const items = ALL_SPECIES_IDS.filter((speciesId) => {
    const entry = ownedMap.get(speciesId);
    const unlock = unlockMap.get(speciesId);
    const unlocked = unlock?.unlockedAt != null;
    if (filter === 'owned') return Boolean(entry);
    if (filter === 'unlocked') return unlocked;
    if (filter === 'shiny') {
      return Boolean(entry?.unlockedForms.some((formId) => getForm(formId)?.rarity === 'shiny'));
    }
    if (filter === 'mythical') {
      return Boolean(entry?.unlockedForms.some((formId) => getForm(formId)?.rarity === 'mythical'));
    }
    return true;
  });

  async function claim(speciesId: string) {
    if (!user || claiming) return;
    setClaiming(speciesId);
    try {
      const created = await claimUnlockedCharacter(db, user.id, speciesId);
      if (created) {
        await setActiveBuddyInStore(db, user.id, created.id);
        onBuddyChanged({ ...created, isActive: true });
        onNotice(`${created.nickname || getSpecies(speciesId)?.name || 'Buddy'} claimed.`);
        await load();
      }
    } catch (error) {
      console.warn('Buddy unlock could not be claimed.', error);
      onNotice('Could not claim this Buddy.');
    } finally {
      setClaiming(null);
    }
  }

  async function selectBuddy(entry: UserBuddy) {
    if (!user) return;
    try {
      await setActiveBuddyInStore(db, user.id, entry.id);
      onBuddyChanged({ ...entry, isActive: true });
      onSelectPanel('profile');
    } catch (error) {
      console.warn('Could not switch active Buddy.', error);
      onNotice('Could not switch active Buddy.');
    }
  }

  if (loading) {
    return (
      <View style={styles.loading} testID="buddy-chat-panel-collection">
        <ActivityIndicator color={colors.accent} />
        <AppText style={styles.loadingText}>Loading collection…</AppText>
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.panelScroll}
      showsVerticalScrollIndicator={false}
      style={styles.panelBody}
      testID="buddy-chat-panel-collection"
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.chipRow}>
          {(['all', 'owned', 'unlocked', 'shiny', 'mythical'] as Filter[]).map((item) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: filter === item }}
              key={item}
              onPress={() => setFilter(item)}
              style={[styles.chip, filter === item && styles.chipActive]}
            >
              <AppText style={[styles.chipText, filter === item && styles.chipTextActive]}>
                {item === 'all'
                  ? `All (${ALL_SPECIES_IDS.length})`
                  : item.charAt(0).toUpperCase() + item.slice(1)}
              </AppText>
            </Pressable>
          ))}
        </View>
      </ScrollView>

      <View style={styles.cardGrid}>
        {items.map((speciesId) => {
          const species = getSpecies(speciesId);
          if (!species) return null;
          const entry = ownedMap.get(speciesId);
          const unlock = unlockMap.get(speciesId);
          const unlocked = unlock?.unlockedAt != null;
          const defaultForm = species.forms.find((form) => form.isDefault) ?? species.forms[0];
          const form = entry ? getForm(entry.currentFormId) ?? defaultForm : defaultForm;
          const active = entry?.id === buddy.id;

          return (
            <View
              key={speciesId}
              style={[styles.collectionCard, active && styles.collectionCardActive]}
            >
              <Pressable
                accessibilityLabel={`Select ${species.name}`}
                accessibilityRole="button"
                disabled={!entry}
                onPress={() => (entry ? void selectBuddy(entry) : undefined)}
                style={({ pressed }) => [styles.centered, pressed && styles.pressed]}
              >
                <View style={[styles.collectionAvatar, !entry && styles.collectionLocked]}>
                  <BuddyAvatar
                    formId={form?.id}
                    interactive={false}
                    size={64}
                    speciesId={speciesId}
                  />
                  {!entry ? (
                    <View style={styles.collectionLock}>
                      <Ionicons name="lock-closed" size={11} color="#fff" />
                    </View>
                  ) : null}
                </View>
                <AppText numberOfLines={1} style={styles.collectionName}>
                  {form?.name ?? species.name}
                </AppText>
                <AppText numberOfLines={1} style={styles.collectionMeta}>
                  {species.mbti} · {species.group}
                </AppText>
              </Pressable>

              {entry ? (
                <>
                  <AppText style={styles.collectionMeta}>
                    Lv.{entry.level} · Bond {entry.bond}%
                  </AppText>
                  <View style={styles.collectionActions}>
                    <Pressable
                      accessibilityLabel={`Open ${species.name} profile`}
                      accessibilityRole="button"
                      onPress={() => void selectBuddy(entry)}
                      style={styles.secondaryButton}
                    >
                      <AppText style={styles.secondaryText}>{active ? 'Active' : 'Use'}</AppText>
                    </Pressable>
                  </View>
                </>
              ) : unlocked ? (
                <>
                  <AppText style={styles.successText}>Unlocked</AppText>
                  <Pressable
                    accessibilityLabel={`Claim ${species.name}`}
                    accessibilityRole="button"
                    disabled={claiming !== null}
                    onPress={() => void claim(speciesId)}
                    style={styles.secondaryButton}
                  >
                    <AppText style={styles.secondaryText}>
                      {claiming === speciesId ? 'Claiming…' : 'Claim'}
                    </AppText>
                  </Pressable>
                </>
              ) : (
                <AppText numberOfLines={2} style={styles.collectionMeta}>
                  {unlock?.reason ?? 'Progression unlock'}
                </AppText>
              )}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}
