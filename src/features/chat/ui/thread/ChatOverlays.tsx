import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import type { ComponentProps } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import type { Conversation } from '@/engine/chat/chat';
import { fitChannelName } from '@/engine/channels/index';
import { BuddyProfileCard } from '@/features/buddy';
import { ChannelEditorSheet } from '@/features/channels';
import { ChatHistoryPanel } from '@/features/chat/ui/ChatHistoryPanel';
import { ChatOptionsMenu } from '@/features/chat/ui/ChatOptionsMenu';
import { ChatRenameDialog } from '@/features/chat/ui/ChatRenameDialog';
import { useAppTheme, useStyles } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';

import { makeStyles } from '../AgentChatView.styles';
import type { BuddySoulState, TaskDetailHeaderInfo } from '../AgentChatView.types';

type ChannelInput = Parameters<ComponentProps<typeof ChannelEditorSheet>['onSubmit']>[0];
type ActiveBuddy = ComponentProps<typeof BuddyProfileCard>['buddy'];

type ChatOverlaysProps = {
  activeBuddy: ActiveBuddy;
  activeConversation: Conversation | null;
  activeId: number | null;
  activeTitle: string;
  allowCreatorMode: boolean;
  buddyCardVisible: boolean;
  buddyPetPulse: number;
  buddySoul: BuddySoulState | null;
  buddySoulPending: boolean;
  canSaveAsChannel: boolean;
  chatMenuVisible: boolean;
  closeChatMenu: () => void;
  /** Bound plugin/MCP name shown in the options menu. */
  bindingLabel?: string | null;
  onOpenBinding?: () => void;closeHistoryPanel: () => void;
  confirmDeleteConversation: (conversation: Conversation) => void;
  conversations: Conversation[];
  creatorMode: boolean;
  detail: TaskDetailHeaderInfo | null;
  detailMenuVisible: boolean;
  handleBuddyCardNotice: (notice: string) => void;
  handleGenerateBuddySoul: () => void;
  historyOpen: boolean;
  isChannelChat: boolean;
  isSending: boolean;
  lockedConversationId: number | null;
  openAgentTools: () => void;
  openHistory: () => void;
  openRenameDialog: () => void;
  openSaveAsChannel: () => void;
  renameVisible: boolean;
  saveChannelVisible: boolean;
  saveConversationAsChannel: (
    conversationId: number,
    input: ChannelInput
  ) => Promise<{ id: string }>;
  saveRename: (title: string) => Promise<void>;
  selectConversation: (conversation: Conversation) => Promise<void>;
  setBuddyCardVisible: (visible: boolean) => void;
  setCreatorMode: (updater: (current: boolean) => boolean) => void;
  setDetailMenuVisible: (visible: boolean) => void;
  setError: (error: string | null) => void;
  setRenameVisible: (visible: boolean) => void;
  setSaveChannelVisible: (visible: boolean) => void;
  startNewChat: () => Promise<void>;
  storageLabel?: string;
};

export function ChatOverlays({
  activeBuddy,
  activeConversation,
  activeId,
  activeTitle,
  allowCreatorMode,
  buddyCardVisible,
  buddyPetPulse,
  buddySoul,
  buddySoulPending,
  canSaveAsChannel,
  chatMenuVisible,
  closeChatMenu,
  bindingLabel,
  onOpenBinding,
  closeHistoryPanel,
  confirmDeleteConversation,
  conversations,
  creatorMode,
  detail,
  detailMenuVisible,
  handleBuddyCardNotice,
  handleGenerateBuddySoul,
  historyOpen,
  isChannelChat,
  isSending,
  lockedConversationId,
  openAgentTools,
  openHistory,
  openRenameDialog,
  openSaveAsChannel,
  renameVisible,
  saveChannelVisible,
  saveConversationAsChannel,
  saveRename,
  selectConversation,
  setBuddyCardVisible,
  setCreatorMode,
  setDetailMenuVisible,
  setError,
  setRenameVisible,
  setSaveChannelVisible,
  startNewChat,
  storageLabel,
}: ChatOverlaysProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const router = useRouter();

  return (
    <>
      <ChatHistoryPanel
        visible={historyOpen}
        conversations={conversations}
        activeId={activeId}
        busy={isSending}
        onClose={closeHistoryPanel}
        onSelect={(conversation) => {
          void selectConversation(conversation);
        }}
        onNew={() => {
          void startNewChat();
        }}
        onDelete={confirmDeleteConversation}
      />

      {detail ? null : (
        <ChatOptionsMenu
          visible={chatMenuVisible}
          canManageConversation={activeConversation !== null && !isSending && !isChannelChat}
          allowConversationSwitching={!isChannelChat}
          allowCreatorMode={allowCreatorMode}
          creatorMode={creatorMode}
          onClose={closeChatMenu}
          storageLabel={storageLabel}
          onRename={openRenameDialog}
          onSaveAsChannel={isChannelChat ? undefined : openSaveAsChannel}
          saveAsChannelDisabled={!canSaveAsChannel}
          onDelete={() => {
            closeChatMenu();

            if (activeConversation) {
              confirmDeleteConversation(activeConversation);
            }
          }}
          onNew={() => {
            closeChatMenu();
            void startNewChat();
          }}
          onHistory={() => {
            closeChatMenu();
            openHistory();
          }}
          onModelSettings={() => {
            closeChatMenu();
            router.navigate('/settings/models');
          }}
          onTools={openAgentTools}
          onToggleCreatorMode={() => setCreatorMode((current) => !current)}
          bindingLabel={bindingLabel}
          onOpenBinding={
            onOpenBinding
              ? () => {
                  closeChatMenu();
                  onOpenBinding();
                }
              : undefined
          }
        />
      )}

      {detail || !renameVisible ? null : (
        <ChatRenameDialog
          visible
          title={activeTitle}
          onCancel={() => setRenameVisible(false)}
          onSave={(title) => {
            void saveRename(title);
          }}
        />
      )}

      {detail || isChannelChat || !saveChannelVisible || !activeConversation ? null : (
        <ChannelEditorSheet
          key={`save-as-channel:${activeConversation.id}`}
          visible
          mode="create"
          initialName={fitChannelName(activeTitle)}
          onClose={() => setSaveChannelVisible(false)}
          onSubmit={async (input) => {
            const created = await saveConversationAsChannel(activeConversation.id, input);
            setSaveChannelVisible(false);
            setError(null);
            router.navigate(`/channels/${encodeURIComponent(created.id)}` as Href);
          }}
        />
      )}

      {detail ? (
        <Modal
          visible={detailMenuVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setDetailMenuVisible(false)}
        >
          <View style={styles.menuBackdrop}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close task options"
              style={StyleSheet.absoluteFill}
              onPress={() => setDetailMenuVisible(false)}
            />
            <View style={styles.menuCard}>
              {detail.actions?.map((action) => {
                const tone = action.tone ?? 'default';
                const color =
                  tone === 'success'
                    ? colors.success
                    : tone === 'danger'
                      ? colors.danger
                      : colors.text;

                return (
                  <Pressable
                    key={action.id}
                    accessibilityRole="button"
                    accessibilityLabel={action.label}
                    accessibilityState={{ disabled: action.disabled }}
                    disabled={action.disabled}
                    onPress={() => {
                      setDetailMenuVisible(false);
                      action.onPress();
                    }}
                    style={({ pressed }) => [
                      styles.menuItem,
                      pressed && styles.pressed,
                      action.disabled && styles.menuItemDisabled,
                    ]}
                  >
                    <Ionicons name={action.icon} size={18} color={color} />
                    <AppText
                      style={[
                        styles.menuText,
                        tone === 'success' && { color: colors.success },
                        tone === 'danger' && { color: colors.danger },
                      ]}
                    >
                      {action.label}
                    </AppText>
                  </Pressable>
                );
              })}
              {lockedConversationId !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open full conversation"
                  onPress={() => {
                    setDetailMenuVisible(false);
                    router.push({
                      pathname: '/chat',
                      params: { c: String(lockedConversationId) },
                    } as Href);
                  }}
                  style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}
                >
                  <Ionicons name="chatbubble-outline" size={18} color={colors.text} />
                  <AppText style={styles.menuText}>Open full conversation</AppText>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close options"
                onPress={() => setDetailMenuVisible(false)}
                style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}
              >
                <Ionicons name="close-outline" size={18} color={colors.text} />
                <AppText style={styles.menuText}>Close</AppText>
              </Pressable>
            </View>
          </View>
        </Modal>
      ) : null}

      <BuddyProfileCard
        buddy={activeBuddy}
        onClose={() => setBuddyCardVisible(false)}
        onGenerateSoul={activeBuddy ? handleGenerateBuddySoul : undefined}
        onNotice={handleBuddyCardNotice}
        petPulse={buddyPetPulse}
        soul={activeBuddy && buddySoul?.buddyId === activeBuddy.id ? buddySoul : null}
        soulPending={buddySoulPending}
        visible={buddyCardVisible}
      />
    </>
  );
}
