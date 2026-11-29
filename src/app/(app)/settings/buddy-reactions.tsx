import { useFocusEffect } from 'expo-router';
import { SegmentedButtons } from 'react-native-paper';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { SettingsFeedback } from '@/components/settings/SettingsFeedback';
import { SettingsGroup } from '@/components/settings/SettingsGroup';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { useStyles } from '@/context/theme';
import {
  loadBuddyReactionMode,
  saveBuddyReactionMode,
  type BuddyReactionMode,
} from '@/lib/buddy/reaction-settings';
import { spacing } from '@/theme';

const MODES: { value: BuddyReactionMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'full', label: 'Full' },
];

export default function BuddyReactionsSettingsScreen() {
  const styles = useStyles(makeStyles);
  const [mode, setMode] = useState<BuddyReactionMode>('full');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      void loadBuddyReactionMode()
        .then((saved) => {
          if (active) setMode(saved);
        })
        .catch(() => {
          if (active) setError('Could not load Buddy reaction settings. Full is the fallback.');
        });

      return () => {
        active = false;
      };
    }, [])
  );

  const selectMode = useCallback(
    (value: string) => {
      if (saving) return;

      const next = MODES.find((item) => item.value === value)?.value;
      if (!next || next === mode) return;

      setMode(next);
      setSaving(true);
      setError(null);
      setNotice(null);

      void (async () => {
        try {
          await saveBuddyReactionMode(next);
          setNotice(`Buddy reactions set to ${next}.`);
        } catch {
          setMode(mode);
          setError('Could not save this setting. Please try again.');
        } finally {
          setSaving(false);
        }
      })();
    },
    [mode, saving]
  );

  return (
    <SettingsScreen
      title="Buddy Reactions"
      subtitle="Choose how much your Buddy reacts to agent activity on this device."
    >
      <SettingsFeedback
        error={error}
        notice={notice}
        onDismissError={() => setError(null)}
      />

      <SettingsGroup
        title="Reaction level"
        footer="Off hides agent-activity reactions and their bonus rewards. Minimal keeps approvals and failures. Full shows every allowed reaction. Buddy chat, pet care and ordinary chat XP are unaffected."
      >
        <View style={styles.control}>
          <SegmentedButtons
            value={mode}
            onValueChange={selectMode}
            density="medium"
            buttons={MODES.map((item) => ({ value: item.value, label: item.label }))}
          />
        </View>
      </SettingsGroup>
    </SettingsScreen>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    control: {
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.sm,
    },
  });
