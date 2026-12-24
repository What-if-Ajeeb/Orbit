import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, View } from 'react-native';

import type { AgentIdentity } from '@/engine/permissions/index';
import type { TaskNotice } from '@/engine/chat/chat-turn';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import type { ChatProjectScope } from '@/engine/chat/project-scopes';
import type { PluginMentionCandidate, ResolvedPluginMention } from '@/engine/plugins/mentions';
import { permissionManager } from '@/engine/permissions/index';
import { DockedBuddyCompanion } from '@/features/buddy';
import { AddToChatSheet } from '@/features/chat/ui/AddToChatSheet';
import { Composer } from '@/features/chat/ui/Composer';
import type { VoiceInput } from '@/platform/voice/voice-input';
import { useAppTheme, useStyles } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';
import { FormError } from '@/shared/ui/FormError';

import { makeStyles } from '../AgentChatView.styles';
import { hybridStateLabel, taskStatusLabel } from '../chatViewHelpers';

type ChatComposerAreaProps = {
  agent: AgentIdentity;
  actionableTaskNotice: TaskNotice | null;
  activeUser: { id: number };
  addSheetOpen: boolean;
  agentStopped: boolean;
  attachments: PickedAttachment[];
  buddyModeOn: boolean;
  buddyNotice: string | null;
  canSend: boolean;
  conversationNotice: string | null;
  error: string | null;
  input: string;
  isLandscape: boolean;
  isSending: boolean;
  isTablet: boolean;
  mentionCandidates: PluginMentionCandidate[];
  mentionNotice: string | null;
  mentions: ResolvedPluginMention[];
  onAdd: () => void;
  onCamera: () => void;
  onChangeText: (text: string) => void;
  onCloseAddSheet: () => void;
  onConnectors: () => void;
  onDictate: () => void;
  onDismissNotice: () => void;
  onFiles: () => void;
  onOpenVoiceMode: () => void;
  onPhotos: () => void;
  onRemoveAttachment: (id: string) => void;
  onRemoveMention: (pluginId: string) => void;
  onSend: () => void;
  onStop: () => void;
  onToggleWebSearch: (enabled: boolean) => void;
  paddingBottom: number;
  projectScopes: ChatProjectScope[];
  selectedProject: ChatProjectScope | null;
  setSelectedProject: (scope: ChatProjectScope | null) => void;
  showAddMenu: boolean;
  voice: VoiceInput;
  webSearchEnabled: boolean;
};

export function ChatComposerArea({
  agent,
  actionableTaskNotice,
  activeUser,
  addSheetOpen,
  agentStopped,
  attachments,
  buddyModeOn,
  buddyNotice,
  canSend,
  conversationNotice,
  error,
  input,
  isLandscape,
  isSending,
  isTablet,
  mentionCandidates,
  mentionNotice,
  mentions,
  onAdd,
  onCamera,
  onChangeText,
  onCloseAddSheet,
  onConnectors,
  onDictate,
  onDismissNotice,
  onFiles,
  onOpenVoiceMode,
  onPhotos,
  onRemoveAttachment,
  onRemoveMention,
  onSend,
  onStop,
  onToggleWebSearch,
  paddingBottom,
  projectScopes,
  selectedProject,
  setSelectedProject,
  showAddMenu,
  voice,
  webSearchEnabled,
}: ChatComposerAreaProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <>
      <View
        testID="chat-composer-wrap"
        style={[
          styles.composerWrap,
          isTablet && styles.contentWide,
          isLandscape && styles.landscapeComposer,
          { paddingBottom },
        ]}
      >
        {buddyModeOn ? <DockedBuddyCompanion /> : null}

        {buddyNotice ? (
          <View
            accessibilityLiveRegion="polite"
            style={styles.buddyNotice}
            testID="buddy-command-notice"
          >
            <AppText style={styles.buddyNoticeText}>{buddyNotice}</AppText>
          </View>
        ) : null}

        {error || conversationNotice ? (
          <FormError
            message={(error ?? conversationNotice) as string}
            onDismiss={onDismissNotice}
          />
        ) : null}

        {actionableTaskNotice ? (
          <View style={styles.taskBanner} accessibilityLiveRegion="polite">
            <Ionicons name="alert-circle-outline" size={15} color={colors.accent} />
            <View style={styles.taskCopy}>
              <AppText style={styles.taskTitle}>
                Task ·{' '}
                {hybridStateLabel(actionableTaskNotice.hybridState) ??
                  taskStatusLabel(actionableTaskNotice.status)}
              </AppText>
              <AppText numberOfLines={2} style={styles.taskReason}>
                {actionableTaskNotice.reason}
              </AppText>
            </View>
          </View>
        ) : null}

        {agentStopped ? (
          <View style={styles.stoppedBanner}>
            <Ionicons name="stop-circle-outline" size={16} color={colors.danger} />
            <AppText style={styles.stoppedText}>
              {agent.name} is stopped. New actions are blocked until you resume this agent.
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Resume ${agent.name}`}
              onPress={() => {
                void permissionManager.resumeAgent(activeUser.id, agent.id);
              }}
              style={styles.resumeButton}
            >
              <AppText style={styles.resumeText}>Resume</AppText>
            </Pressable>
          </View>
        ) : null}

        <Composer
          value={input}
          onChangeText={onChangeText}
          onSend={onSend}
          canSend={canSend}
          isSending={isSending}
          onStop={onStop}
          placeholder="Message"
          attachments={attachments}
          onRemoveAttachment={onRemoveAttachment}
          showAddMenu={showAddMenu}
          onAdd={onAdd}
          onOpenVoiceMode={onOpenVoiceMode}
          voice={voice}
          compact={isLandscape}
          onBuddyCommandHint={onChangeText}
          mentionOptions={mentionCandidates}
          mentions={mentions}
          mentionNotice={mentionNotice}
          onRemoveMention={onRemoveMention}
        />
      </View>

      {showAddMenu ? (
        <AddToChatSheet
          visible={addSheetOpen}
          onClose={onCloseAddSheet}
          onCamera={onCamera}
          onPhotos={onPhotos}
          onFiles={onFiles}
          projectScopes={projectScopes}
          selectedProject={selectedProject}
          onSelectProject={setSelectedProject}
          webSearchEnabled={webSearchEnabled}
          onToggleWebSearch={onToggleWebSearch}
          onOpenConnectors={onConnectors}
          attachmentCount={attachments.length}
          onDictate={onDictate}
          dictateAvailable={voice.available !== false}
        />
      ) : null}
    </>
  );
}
