import { useFocusEffect } from 'expo-router';
import { MessagesSquare } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Switch, View } from 'react-native';

import { SettingsFeedback } from '@/components/settings/SettingsFeedback';
import { SettingsGroup } from '@/components/settings/SettingsGroup';
import { SettingsRow } from '@/components/settings/SettingsRow';
import { SettingsScreen } from '@/components/settings/SettingsScreen';
import { useAppTheme } from '@/shared/theme/context';
import { loadBuddyChatContextEnabled, saveBuddyChatContextEnabled } from '@/lib/buddy/chat-settings';

/** Opt-in for the only Buddy path that may see any current-chat information. */
export default function BuddyChatSettingsScreen() {
  const { colors } = useAppTheme();
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void loadBuddyChatContextEnabled()
        .then((value) => {
          if (active) setEnabled(value);
        })
        .catch(() => {
          if (active) setError('Could not load Buddy chat settings. The default is on.');
        });
      return () => {
        active = false;
      };
    }, [])
  );

  const toggle = useCallback(() => {
    if (saving) return;
    const next = !enabled;
    setEnabled(next);
    setSaving(true);
    setError(null);
    setNotice(null);

    void (async () => {
      try {
        await saveBuddyChatContextEnabled(next);
        setNotice(next ? 'Buddy can use a redacted chat excerpt when you ask.' : 'Buddy will answer without chat context.');
      } catch {
        setEnabled(!next);
        setError('Could not save this setting. Please try again.');
      } finally {
        setSaving(false);
      }
    })();
  }, [enabled, saving]);

  return (
    <SettingsScreen
      title="Buddy Chat Context"
      subtitle="Control what Buddy may see when you call it by name in chat."
    >
      <SettingsFeedback error={error} notice={notice} onDismissError={() => setError(null)} />
      <SettingsGroup
        title="When you ask Buddy"
        footer="Buddy only reads this when you address it by name. The excerpt is redacted and capped, and it never reaches the Agent or any tool. Turning this off does not change local reactions or Buddy care."
      >
        <SettingsRow
          icon={MessagesSquare}
          title="Let Buddy read the current chat when I ask"
          description="Shares a small, redacted excerpt of recent activity and the last assistant reply."
          value={enabled ? 'On' : 'Off'}
          role="switch"
          checked={enabled}
          disabled={saving}
          showChevron={false}
          onPress={toggle}
          right={
            <View pointerEvents="none">
              <Switch
                value={enabled}
                trackColor={{ false: colors.surfaceAlt, true: colors.accentSoft }}
                thumbColor={enabled ? colors.accent : colors.textFaint}
                ios_backgroundColor={colors.surfaceAlt}
                accessibilityLabel="Let Buddy read the current chat when I ask"
              />
            </View>
          }
        />
      </SettingsGroup>
    </SettingsScreen>
  );
}
