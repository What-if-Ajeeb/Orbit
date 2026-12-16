import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AgentIdentity } from '@/engine/permissions/index';
import { useAppTheme, useStyles } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';
import { SidebarButton } from '@/features/navigation';
import { ChannelBindingChip } from '@/features/channels';
import type { ChannelBinding } from '@/features/channels/ui/channelBinding';
import { spacing } from '@/shared/theme/theme';

import { makeStyles } from '../AgentChatView.styles';
import type { ChannelChatHeader, TaskDetailHeaderInfo } from '../AgentChatView.types';

type AgentChatHeaderProps = {
  agent: AgentIdentity;
  aiLabel: string;
  aiReady: boolean | null;
  activeTitle: string;
  channel: ChannelChatHeader | null;
  channelBinding: ChannelBinding | null;
  channelBindingHref: Href | null;
  creatorMode: boolean;
  detail: TaskDetailHeaderInfo | null;
  headerAccessory: ReactNode;
  isGenerating: boolean;
  isLandscape: boolean;
  isSending: boolean;
  isTablet: boolean;
  onChatMenu: () => void;
  onDetailMenu: () => void;
  onHistory: () => void;
  onNewChat: () => void;
  onOpenSidebar: () => void;
  onSelectModel: () => void;
  onToggleCreatorMode: (next: boolean) => void;
  startNewChat: () => Promise<void>;
};

export function AgentChatHeader({
  agent,
  aiLabel,
  aiReady,
  activeTitle,
  channel,
  channelBinding,
  channelBindingHref,
  creatorMode,
  detail,
  headerAccessory,
  isGenerating,
  isLandscape,
  isSending,
  isTablet,
  onChatMenu,
  onDetailMenu,
  onHistory,
  onNewChat,
  onOpenSidebar,
  onSelectModel,
  onToggleCreatorMode,
  startNewChat,
}: AgentChatHeaderProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.header,
        isTablet && styles.contentWide,
        isLandscape && styles.landscapeHeader,
        { paddingTop: insets.top + spacing.sm },
      ]}
    >
      <View style={styles.headerRow}>
        {detail ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to tasks"
              hitSlop={8}
              onPress={detail.onBack ?? (() => router.back())}
              style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
            >
              <Ionicons name="arrow-back" size={20} color={colors.text} />
            </Pressable>

            <View style={styles.detailTitleWrap}>
              <View style={styles.headerTitleWrap}>
                <AppText
                  accessibilityRole="header"
                  ellipsizeMode="tail"
                  numberOfLines={1}
                  style={styles.headerTitle}
                >
                  {detail.title}
                </AppText>
                <AppText ellipsizeMode="tail" numberOfLines={1} style={styles.headerSubtitle}>
                  <AppText style={{ color: colors.accent }}>● </AppText>
                  {detail.status}
                </AppText>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Task options"
              hitSlop={8}
              onPress={detail.onMenu ?? (() => onDetailMenu())}
              style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
            >
              <Ionicons name="ellipsis-vertical" size={19} color={colors.text} />
            </Pressable>
          </>
        ) : channel ? (
          <>
            <SidebarButton onPress={onOpenSidebar} />

            <View style={styles.headerTitleWrap}>
              <AppText
                accessibilityRole="header"
                ellipsizeMode="tail"
                numberOfLines={1}
                style={styles.headerTitle}
              >
                <AppText style={styles.channelHash}># </AppText>
                {channel.name}
              </AppText>
              {channelBinding ? (
                <View style={styles.headerSubtitleRow}>
                  <ChannelBindingChip
                    binding={channelBinding}
                    size="header"
                    onPress={
                      channelBindingHref
                        ? () => router.push(channelBindingHref)
                        : undefined
                    }
                    pressHint={
                      channelBindingHref
                        ? 'Opens the plugin bound to this channel'
                        : undefined
                    }
                  />
                  <AppText style={styles.headerSubtitle}>channel</AppText>
                </View>
              ) : (
                <AppText ellipsizeMode="tail" numberOfLines={1} style={styles.headerSubtitle}>
                  Channel
                </AppText>
              )}
            </View>
          </>
        ) : (
          <>
            <SidebarButton onPress={onOpenSidebar} />

            <View style={styles.headerTitleWrap}>
              <AppText
                accessibilityRole="header"
                ellipsizeMode="tail"
                numberOfLines={1}
                style={styles.headerTitle}
              >
                {activeTitle}
              </AppText>
              <Pressable
                accessibilityHint="Opens AI model settings"
                accessibilityLabel="Open AI model settings"
                accessibilityRole="button"
                hitSlop={6}
                onPress={() => router.navigate('/settings/models')}
                style={({ pressed }) => [styles.headerSubtitleButton, pressed && styles.pressed]}
              >
                <AppText ellipsizeMode="tail" numberOfLines={1} style={styles.headerSubtitle}>
                  {agent.name} · {aiLabel}
                </AppText>
                <Ionicons name="chevron-down" size={11} color={colors.textFaint} />
              </Pressable>
            </View>

            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="New chat"
                hitSlop={8}
                onPress={() => {
                  void startNewChat();
                }}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
              >
                <Ionicons name="create-outline" size={19} color={colors.text} />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open chat history"
                hitSlop={8}
                onPress={onHistory}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
              >
                <Ionicons name="time-outline" size={20} color={colors.text} />
                {isGenerating || isSending ? <View style={styles.runningDot} /> : null}
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Chat options"
                hitSlop={8}
                onPress={onChatMenu}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
              >
                <Ionicons name="ellipsis-vertical" size={20} color={colors.text} />
              </Pressable>
            </View>
          </>
        )}
      </View>

      {headerAccessory ? (
        <View style={styles.headerAccessory}>{headerAccessory}</View>
      ) : null}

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
          onPress={() => onToggleCreatorMode(false)}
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
