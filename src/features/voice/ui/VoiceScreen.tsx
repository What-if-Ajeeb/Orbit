import { useRouter } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddToChatSheet } from '@/features/chat';
import { useChannels } from '@/features/channels';
import {
  pickCamera,
  pickDocuments,
  pickImages,
  type PickedAttachment,
} from '@/engine/chat/chat-attachments';
import { WORKSPACE_PROJECT_SCOPE } from '@/engine/chat/project-scopes';
import { getAgentIdentity, MASTER_AGENT } from '@/engine/permissions/agents';
import { useVoiceLanguage } from '@/features/voice/hooks/useVoiceLanguage';
import { voiceLog } from '@/platform/voice/voice-log';
import { useVoiceMode } from '@/features/voice/hooks/useVoiceMode';
import { VOICE_LANGUAGES, isVoiceLanguage, voiceLanguageLabel } from '@/features/voice/model/languages';
import { VoiceControls } from '@/features/voice/ui/VoiceControls';
import { VoiceDiagnosticsSheet } from '@/features/voice/ui/VoiceDiagnosticsSheet';
import { VoiceOrb } from '@/features/voice/ui/VoiceOrb';
import { VoiceStatusLine } from '@/features/voice/ui/VoiceStatusLine';
import { VoiceTranscript } from '@/features/voice/ui/VoiceTranscript';
import { VoiceWaveform } from '@/features/voice/ui/VoiceWaveform';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';
import { Brand } from '@/shared/ui/Brand';
import { ChoiceSheet } from '@/shared/ui/ChoiceSheet';

const KEEP_AWAKE_TAG = 'orbit-voice-mode';

type VoiceScreenProps = {
  conversationId: number | null;
  agentId?: string;
  channelId?: string | null;
};

export function VoiceScreen({ conversationId, agentId, channelId }: VoiceScreenProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { channels } = useChannels();
  const agent = (agentId ? getAgentIdentity(agentId) : null) ?? MASTER_AGENT;
  const channel = channelId ? (channels.find((item) => item.id === channelId) ?? null) : null;
  const [addOpen, setAddOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const { language, setLanguage } = useVoiceLanguage();
  const {
    activeId,
    attachments,
    close,
    eventLog,
    interim,
    level,
    messages,
    pendingApproval,
    ready,
    session,
    setAttachments,
    setSpokenReplies,
    spokenReplies,
    streamedText,
    tapMic,
    voiceError,
    latestToolName,
  } = useVoiceMode({
    conversationId,
    agent,
    channelId: channel?.id ?? null,
    channelPurpose: channel?.purpose ?? null,
    channelPluginId: channel?.pluginId ?? null,
    onlyBoundPluginTools: channel?.onlyBoundPluginTools === true,
    language,
  });

  useEffect(() => {
    voiceLog('Voice screen mounted', { conversationId, agentId, channelId });

    return () => voiceLog('Voice screen unmounted');
  }, [agentId, channelId, conversationId]);

  useEffect(() => {
    const active =
      session.status === 'listening' ||
      session.status === 'thinking' ||
      session.status === 'speaking';

    if (!active) {
      return;
    }

    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);

    return () => {
      void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [session.status]);

  const started =
    messages.length > 0 ||
    interim.length > 0 ||
    streamedText.length > 0 ||
    (session.status !== 'idle' && session.status !== 'onboarding');
  const phase =
    session.status === 'thinking'
      ? 'thinking'
      : session.status === 'speaking'
        ? 'speaking'
        : session.status === 'paused'
          ? 'paused'
          : 'listening';
  function openChat(prompt?: string) {
    router.replace({
      pathname: '/chat',
      params: {
        ...(activeId !== null ? { c: String(activeId) } : {}),
        ...(prompt ? { prompt, t: String(Date.now()) } : {}),
      },
    });
  }

  function endVoice() {
    voiceLog('Voice mode closing');
    close();
    openChat();
  }

  async function attach(picker: () => Promise<PickedAttachment[]>) {
    try {
      const picked = await picker();
      if (picked.length > 0) {
        setAttachments((current) => [...current, ...picked]);
      }
    } finally {
      setAddOpen(false);
    }
  }

  return (
    <View
      style={[
        styles.root,
        { paddingTop: insets.top + spacing.sm, paddingBottom: Math.max(insets.bottom, spacing.sm) },
      ]}
      testID="voice-screen"
    >
      <View style={styles.main}>
        {started ? (
          <Pressable
            accessibilityHint="Long press for voice diagnostics"
            accessibilityLabel="Orbit mark"
            accessibilityRole="button"
            delayLongPress={3_000}
            onLongPress={() => setDiagnosticsOpen(true)}
            style={styles.topMark}
          >
            <Brand size={24} />
          </Pressable>
        ) : null}
        {started ? (
          <VoiceTranscript
            interim={interim}
            messages={messages}
            speaking={session.status === 'speaking'}
            streamedText={streamedText}
          />
        ) : (
          <View style={styles.start}>
            <Pressable
              accessibilityHint="Long press for voice diagnostics"
              accessibilityLabel="Orbit mark"
              accessibilityRole="button"
              delayLongPress={3_000}
              onLongPress={() => setDiagnosticsOpen(true)}
            >
              <VoiceOrb active level={level} />
            </Pressable>
            <AppText style={styles.startText} variant="title">
              Start chatting anytime
            </AppText>
          </View>
        )}

        {started && session.status !== 'error' ? (
          <VoiceStatusLine phase={phase} toolName={latestToolName} />
        ) : null}

        {started ? (
          <VoiceWaveform active={session.status === 'listening'} level={level} />
        ) : null}

        {pendingApproval ? (
          <View style={styles.approval}>
            <AppText style={styles.approvalText} variant="bodySmall">
              I need your approval
            </AppText>
            <Pressable
              accessibilityLabel="Open approval in chat"
              accessibilityRole="button"
              onPress={() => openChat()}
              style={({ pressed }) => [styles.approvalButton, pressed && styles.pressed]}
            >
              <AppText style={styles.approvalButtonText} variant="caption">
                Open approval
              </AppText>
            </Pressable>
          </View>
        ) : null}

        {voiceError || session.status === 'error' ? (
          <View accessibilityLiveRegion="polite" style={styles.error}>
            <AppText style={styles.errorText} variant="bodySmall">
              {voiceError ?? 'Voice mode hit a problem.'}
            </AppText>
            <View style={styles.errorActions}>
              {session.errorCode === 'permission-blocked' ||
              session.errorCode === 'service-not-allowed' ? (
                <Pressable
                  accessibilityLabel="Open settings"
                  accessibilityRole="button"
                  onPress={() => void Linking.openSettings()}
                  style={({ pressed }) => [styles.errorButton, pressed && styles.pressed]}
                >
                  <AppText variant="caption">Open settings</AppText>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityLabel="Try again"
                  accessibilityRole="button"
                  onPress={tapMic}
                  style={({ pressed }) => [styles.errorButton, pressed && styles.pressed]}
                >
                  <AppText variant="caption">Try again</AppText>
                </Pressable>
              )}
              {session.errorCode === 'service-not-allowed' ? (
                <Pressable
                  accessibilityLabel="Install Speech Services by Google"
                  accessibilityRole="button"
                  onPress={() =>
                    void Linking.openURL(
                      'https://play.google.com/store/apps/details?id=com.google.android.tts'
                    )
                  }
                  style={({ pressed }) => [styles.errorButton, pressed && styles.pressed]}
                >
                  <AppText variant="caption">Install Speech Services</AppText>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityLabel="Type instead"
                accessibilityRole="button"
                onPress={() => openChat(interim)}
                style={({ pressed }) => [styles.errorButton, pressed && styles.pressed]}
              >
                <AppText variant="caption">Type instead</AppText>
              </Pressable>
            </View>
          </View>
        ) : null}

        {session.status === 'speaking' ? (
          <AppText style={styles.interruptHint} tone="faint" variant="caption">
            Tap to interrupt
          </AppText>
        ) : null}
      </View>

      <VoiceControls
        modelLabel={agent.name}
        micDisabled={!ready}
        languageLabel={voiceLanguageLabel(language)}
        onLanguage={() => setLanguageOpen(true)}
        onAdd={() => setAddOpen(true)}
        onClose={endVoice}
        onMic={() => {
          voiceLog('Mic tapped', { status: session.status });
          tapMic();
        }}
        onModel={() => router.push('/settings/models')}
        onSpeaker={() => setSpokenReplies(!spokenReplies)}
        spokenReplies={spokenReplies}
        status={session.status}
      />

      {languageOpen ? (
        <ChoiceSheet
          visible
          title="Voice language"
          options={VOICE_LANGUAGES.map((entry) => ({
            id: entry.id,
            label: entry.label,
            detail: entry.id,
            selected: entry.id === language,
          }))}
          onSelect={(id) => {
            if (isVoiceLanguage(id)) {
              setLanguage(id);
            }
            setLanguageOpen(false);
          }}
          onClose={() => setLanguageOpen(false)}
        />
      ) : null}

      <AddToChatSheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        onCamera={() => void attach(pickCamera)}
        onPhotos={() => void attach(pickImages)}
        onFiles={() => void attach(pickDocuments)}
        projectScopes={[WORKSPACE_PROJECT_SCOPE]}
        selectedProject={null}
        onSelectProject={() => undefined}
        webSearchEnabled={false}
        onToggleWebSearch={() => undefined}
        onOpenConnectors={() => undefined}
        attachmentCount={attachments.length}
      />

      <VoiceDiagnosticsSheet
        visible={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        state={session.status}
        events={eventLog}
      />

      {attachments.length > 0 ? (
        <AppText style={styles.attachmentHint} tone="faint" variant="caption">
          {attachments.length} attachment{attachments.length === 1 ? '' : 's'} ready for the next
          turn
        </AppText>
      ) : (
        <View style={styles.bottomSpace} />
      )}

      <View pointerEvents="none" style={styles.glowWrap}>
        <View
          style={[
            styles.glow,
            {
              backgroundColor: colors.accentSoft,
              opacity: 0.18 + Math.min(level, 1) * 0.4,
              transform: [{ scaleX: 1 + Math.min(level, 1) * 0.4 }],
            },
          ]}
        />
      </View>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      backgroundColor: colors.background,
      flex: 1,
    },
    main: {
      flex: 1,
      minHeight: 0,
      width: '100%',
    },
    start: {
      alignItems: 'center',
      flex: 1,
      gap: spacing.md,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    topMark: {
      alignItems: 'center',
      minHeight: 44,
      justifyContent: 'center',
    },
    startText: {
      color: colors.text,
      textAlign: 'center',
    },
    approval: {
      alignItems: 'center',
      backgroundColor: colors.warningSoft,
      borderRadius: radius.md,
      gap: spacing.xs,
      marginHorizontal: spacing.lg,
      padding: spacing.sm,
    },
    approvalText: {
      color: colors.text,
      textAlign: 'center',
    },
    approvalButton: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
    },
    approvalButtonText: {
      color: colors.accent,
      fontWeight: '700',
    },
    error: {
      alignItems: 'center',
      backgroundColor: colors.dangerSoft,
      borderRadius: radius.md,
      gap: spacing.xs,
      marginHorizontal: spacing.lg,
      padding: spacing.sm,
    },
    errorText: {
      color: colors.danger,
      textAlign: 'center',
    },
    errorActions: {
      flexDirection: 'row',
      gap: spacing.xs,
    },
    errorButton: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      justifyContent: 'center',
      minHeight: 44,
      paddingHorizontal: spacing.md,
    },
    interruptHint: {
      textAlign: 'center',
    },
    attachmentHint: {
      paddingHorizontal: spacing.lg,
      textAlign: 'center',
    },
    bottomSpace: {
      height: 20,
    },
    glowWrap: {
      alignItems: 'center',
      bottom: 0,
      height: 180,
      justifyContent: 'flex-end',
      left: 0,
      overflow: 'hidden',
      position: 'absolute',
      right: 0,
    },
    glow: {
      borderRadius: radius.pill,
      height: 140,
      width: '110%',
    },
    pressed: {
      opacity: 0.75,
    },
  });
