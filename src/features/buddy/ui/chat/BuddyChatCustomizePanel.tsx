import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import {
  BUDDY_ACCESSORIES,
  getBuddyCustomization,
  setBuddyCustomization,
  setBuddyNickname,
  type BuddyAccessory,
} from '@/engine/buddy/index';
import { useSession } from '@/platform/auth/context';
import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';
import { BuddyAvatar } from '@/features/buddy/ui/BuddyAvatar';
import { useStyles } from '@/shared/theme/context';

import { makeBuddyChatStyles } from './buddyChatStyles';
import type { BuddyChatPanelProps } from './buddyChatTypes';

export function BuddyChatCustomizePanel({
  buddy,
  onBuddyChanged,
  onNotice,
}: BuddyChatPanelProps) {
  const styles = useStyles(makeBuddyChatStyles);
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;
  const [nickname, setNickname] = useState(buddy.nickname ?? '');
  const [accessory, setAccessory] = useState<BuddyAccessory>('none');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (userId == null) return;
    let cancelled = false;
    void (async () => {
      try {
        const values = await getBuddyCustomization(db, userId, buddy.id);
        if (cancelled) return;
        setNickname(buddy.nickname ?? '');
        const value = values.accessory as BuddyAccessory | undefined;
        setAccessory(BUDDY_ACCESSORIES.some((item) => item.id === value) ? value! : 'none');
      } catch (error) {
        console.warn('Buddy customization could not load.', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [buddy.id, buddy.nickname, db, userId]);

  async function save() {
    if (!user || saving) return;
    setSaving(true);
    setStatus('');
    try {
      await setBuddyNickname(db, user.id, buddy.id, nickname);
      await setBuddyCustomization(db, user.id, buddy.id, 'accessory', accessory);
      const nextNickname = nickname.trim() || null;
      onBuddyChanged({ ...buddy, nickname: nextNickname });
      setStatus('Saved locally.');
      onNotice('Buddy customization saved.');
    } catch (error) {
      console.warn('Buddy customization could not be saved.', error);
      setStatus('Could not save preferences.');
      onNotice('Could not save Buddy customization.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={styles.panelScroll}
      showsVerticalScrollIndicator={false}
      style={styles.panelBody}
      testID="buddy-chat-panel-customize"
    >
      <View style={[styles.card, styles.centered]}>
        <BuddyAvatar
          accessory={accessory}
          formId={buddy.currentFormId}
          interactive={false}
          size={96}
          speciesId={buddy.speciesId}
          state="happy"
        />
        <AppText style={styles.largeName}>{nickname.trim() || 'Buddy'}</AppText>
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Nickname</AppText>
        <AppTextInput
          accessibilityLabel="Buddy nickname"
          maxLength={40}
          onChangeText={setNickname}
          placeholder="Give your buddy a name"
          style={styles.input}
          value={nickname}
        />
      </View>

      <View style={styles.card}>
        <AppText style={styles.section}>Accessory</AppText>
        <AppText style={styles.note}>
          Cosmetic only. Accessories never change stats, tools, permissions or Agent behavior.
        </AppText>
        <View style={styles.chipRow}>
          {BUDDY_ACCESSORIES.map((item) => (
            <Pressable
              accessibilityLabel={`Use ${item.label} accessory`}
              accessibilityRole="button"
              accessibilityState={{ selected: accessory === item.id }}
              key={item.id}
              onPress={() => setAccessory(item.id)}
              style={({ pressed }) => [
                styles.chip,
                accessory === item.id && styles.chipActive,
                pressed && styles.pressed,
              ]}
            >
              <AppText style={[styles.chipText, accessory === item.id && styles.chipTextActive]}>
                {item.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      </View>

      <Pressable
        accessibilityLabel="Save Buddy customization"
        accessibilityRole="button"
        accessibilityState={{ disabled: saving }}
        disabled={saving}
        onPress={() => void save()}
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
      >
        <AppText style={styles.primaryText}>{saving ? 'Saving…' : 'Save'}</AppText>
      </Pressable>
      {status ? <AppText style={styles.notice}>{status}</AppText> : null}
    </ScrollView>
  );
}
