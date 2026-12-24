import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import {
  canEvolveTo,
  getForm,
  getInventory,
  tryEvolve,
} from '@/engine/buddy/index';
import { buddyItemLabel } from '@/engine/buddy/labels';
import { useSession } from '@/platform/auth/context';
import { AppText } from '@/shared/ui/AppText';
import { BuddyAvatar } from '@/features/buddy/ui/BuddyAvatar';
import { useStyles } from '@/shared/theme/context';

import { makeBuddyChatStyles } from './buddyChatStyles';
import type { BuddyChatPanelProps } from './buddyChatTypes';

export function BuddyChatEvolvePanel({
  buddy,
  onBuddyChanged,
  onNotice,
}: BuddyChatPanelProps) {
  const styles = useStyles(makeBuddyChatStyles);
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const [inventory, setInventory] = useState<{ itemId: string; quantity: number }[]>([]);
  const [evolving, setEvolving] = useState(false);

  const loadInventory = useCallback(async () => {
    if (userId == null) return;
    try {
      setInventory(await getInventory(db, userId));
    } catch (error) {
      console.warn('Could not load Buddy inventory.', error);
    }
  }, [db, userId]);

  useEffect(() => {
    let cancelled = false;
    if (userId == null) return;
    void (async () => {
      try {
        const next = await getInventory(db, userId);
        if (!cancelled) setInventory(next);
      } catch (error) {
        console.warn('Could not load Buddy inventory.', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db, userId]);

  function handleEvolve(targetFormId: string) {
    if (!user || evolving) return;
    const target = getForm(targetFormId);
    Alert.alert(
      'Confirm Evolution',
      `Evolve ${getForm(buddy.currentFormId)?.name ?? 'Buddy'} into ${
        target?.name ?? 'this form'
      }? This only happens after your confirmation.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Evolve',
          onPress: async () => {
            setEvolving(true);
            try {
              const result = await tryEvolve(db, user.id, buddy.id, targetFormId);
              if (result.ok && result.evolved) {
                onBuddyChanged(result.buddy);
                onNotice(`${result.from.name} evolved into ${result.to.name}!`);
                await loadInventory();
              } else if (result.ok) {
                onNotice(result.reason);
                Alert.alert('Cannot evolve', result.reason);
              } else {
                onNotice(result.error);
                Alert.alert('Cannot evolve', result.error);
              }
            } catch {
              onNotice('Something went wrong.');
              Alert.alert('Error', 'Something went wrong');
            } finally {
              setEvolving(false);
            }
          },
        },
      ]
    );
  }

  const currentForm = getForm(buddy.currentFormId);
  const nextIds = currentForm?.evolvesTo ?? [];

  return (
    <ScrollView
      contentContainerStyle={styles.panelScroll}
      showsVerticalScrollIndicator={false}
      style={styles.panelBody}
      testID="buddy-chat-panel-evolve"
    >
      <View style={styles.card}>
        <AppText style={styles.heroMeta}>CURRENT FORM</AppText>
        <View style={styles.heroRow}>
          <BuddyAvatar
            formId={buddy.currentFormId}
            interactive={false}
            size={64}
            speciesId={buddy.speciesId}
          />
          <View style={styles.flexOne}>
            <AppText style={styles.largeName}>{currentForm?.name ?? 'Unknown'}</AppText>
            <AppText style={styles.body}>
              Lv.{buddy.level} · Bond {buddy.bond}%
            </AppText>
          </View>
        </View>
      </View>

      {nextIds.length === 0 ? (
        <View style={[styles.card, styles.centered]}>
          <AppText style={styles.body}>This form has no further evolutions.</AppText>
        </View>
      ) : (
        nextIds.map((formId) => {
          const target = getForm(formId);
          if (!target) return null;
          const requirements = target.requirements;
          const levelOk = !requirements?.level || buddy.level >= requirements.level;
          const bondOk = !requirements?.bond || buddy.bond >= requirements.bond;
          const check = canEvolveTo(buddy, target, inventory);
          const ready = check.ok;

          return (
            <View key={formId} style={styles.evolveCard}>
              <View style={styles.heroRow}>
                <BuddyAvatar
                  formId={target.id}
                  interactive={false}
                  size={56}
                  speciesId={buddy.speciesId}
                  state={ready ? 'happy' : 'idle'}
                />
                <View style={styles.flexOne}>
                  <AppText style={styles.largeName}>{target.name}</AppText>
                  <AppText style={styles.body}>
                    Stage {target.stage} · {target.rarity}
                  </AppText>
                </View>
              </View>

              {requirements ? (
                <View style={styles.gapXs}>
                  {requirements.level ? (
                    <AppText style={levelOk ? styles.requirementOk : styles.requirementMissing}>
                      Level {requirements.level} {levelOk ? '✓' : `(now ${buddy.level})`}
                    </AppText>
                  ) : null}
                  {requirements.bond ? (
                    <AppText style={bondOk ? styles.requirementOk : styles.requirementMissing}>
                      Bond {requirements.bond}% {bondOk ? '✓' : `(now ${buddy.bond}%)`}
                    </AppText>
                  ) : null}
                  {requirements.items?.map((item) => {
                    const have =
                      inventory.find((entry) => entry.itemId === item.itemId)?.quantity ?? 0;
                    const itemOk = have >= item.quantity;
                    return (
                      <AppText
                        key={item.itemId}
                        style={itemOk ? styles.requirementOk : styles.requirementMissing}
                      >
                        {buddyItemLabel(item.itemId)} ×{item.quantity}{' '}
                        {itemOk ? '✓' : `(have ${have})`}
                      </AppText>
                    );
                  })}
                </View>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={ready ? `Evolve into ${target.name}` : 'Requirements not met'}
                accessibilityState={{ disabled: !ready || evolving }}
                disabled={!ready || evolving}
                onPress={() => handleEvolve(formId)}
                style={({ pressed }) => [
                  styles.evolveButton,
                  (!ready || evolving) && styles.evolveButtonDisabled,
                  pressed && styles.pressed,
                ]}
              >
                <AppText style={styles.evolveButtonText}>
                  {evolving ? 'Evolving…' : ready ? 'Evolve Now' : 'Requirements not met'}
                </AppText>
              </Pressable>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}
