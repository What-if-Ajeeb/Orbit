import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';

import { useAppTheme, useStyles } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';

import { makeStyles } from '../AgentChatView.styles';

type ChatModeBannersProps = {
  aiReady: boolean | null;
  creatorMode: boolean;
  onDisableCreatorMode: () => void;
};

/**
 * The two mode notices that sit under the conversation bar: connect-a-provider
 * and creator mode. Both keep their legacy wording and close behaviour.
 */
export function ChatModeBanners({
  aiReady,
  creatorMode,
  onDisableCreatorMode,
}: ChatModeBannersProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const router = useRouter();

  if (aiReady !== false && !creatorMode) {
    return null;
  }

  return (
    <View style={styles.headerBanners}>
      {aiReady === false ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.navigate('/settings')}
          style={({ pressed }) => [styles.modeBanner, pressed && styles.pressed]}
        >
          <Ionicons name="key-outline" size={16} color={colors.accent} />
          <AppText style={styles.modeBannerText}>
            Not connected — basic commands only. Connect an AI provider in Settings.
          </AppText>
          <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
        </Pressable>
      ) : null}
      {creatorMode ? (
        <Pressable
          accessibilityRole="button"
          onPress={onDisableCreatorMode}
          style={({ pressed }) => [styles.modeBanner, pressed && styles.pressed]}
        >
          <Ionicons name="construct" size={16} color={colors.accent} />
          <AppText style={styles.modeBannerText}>Creator mode — cordis tools active</AppText>
          <Ionicons name="close" size={16} color={colors.textFaint} />
        </Pressable>
      ) : null}
    </View>
  );
}
