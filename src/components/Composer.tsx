import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useStyles, type AppTheme } from '@/context/theme';
import { BUDDY_COMMAND_HINTS } from '@/lib/buddy/commands';
import type { PickedAttachment } from '@/lib/chat-attachments';
import { CHAT_DRAFT_MAX_CHARS } from '@/hooks/useChatDraft';
import type { VoiceInput } from '@/lib/voice-input';
import { layout, radius, spacing } from '@/theme';

const NEAR_LIMIT_CHARS = 18_000;
const MIN_INPUT_HEIGHT = 44;
const LINE_HEIGHT = 22;

export type ComposerProps = {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  canSend: boolean;
  isSending: boolean;
  onStop: () => void;
  agentName: string;
  placeholder: string;
  attachments: PickedAttachment[];
  onRemoveAttachment: (id: string) => void;
  showAddMenu: boolean;
  onAdd: () => void;
  voice: VoiceInput;
  aiReady: boolean | null;
  aiLabel: string;
  onOpenSettings: () => void;
  /** Display name used by the local Buddy footer hints. */
  buddyName?: string | null;
  /** Renders the small `/buddy` hint list and fills the tapped command. */
  onBuddyCommandHint?: (command: string) => void;
  showFooterHints?: boolean;
  /** Landscape screens use a shorter input so controls stay above the keyboard. */
  compact?: boolean;
};

export function Composer({
  value,
  onChangeText,
  onSend,
  canSend,
  isSending,
  onStop,
  agentName,
  placeholder,
  attachments,
  onRemoveAttachment,
  showAddMenu,
  onAdd,
  voice,
  aiReady,
  aiLabel,
  onOpenSettings,
  buddyName = null,
  onBuddyCommandHint,
  showFooterHints = true,
  compact = false,
}: ComposerProps) {
  const styles = useStyles(makeStyles);
  const maxInputHeight = LINE_HEIGHT * (compact ? 3 : 6) + spacing.xs * 2;
  const [inputHeight, setInputHeight] = useState(MIN_INPUT_HEIGHT);
  const softReturnRef = useRef(false);
  const nearLimit = value.length >= NEAR_LIMIT_CHARS;
  const showCommandHints = value.trimStart().startsWith('/') && Boolean(onBuddyCommandHint);
  const footerHints = buddyName
    ? [
        `${buddyName} is here. It chimes in as you work.`,
        'Reactions use no AI.',
        `Say ${buddyName}'s name to get its take.`,
      ]
    : [];

  function handleChangeText(next: string) {
    onChangeText(next);
    if (next.length === 0) {
      setInputHeight(MIN_INPUT_HEIGHT);
    }
  }

  function handleSend() {
    onSend();
    setInputHeight(MIN_INPUT_HEIGHT);
  }

  function handleKeyPress(event: { nativeEvent: { key: string } }) {
    // Soft keyboards report Enter here before the native newline is inserted.
    // Keeping this flag prevents the same tap from also triggering a send.
    if (event.nativeEvent.key === 'Enter') {
      softReturnRef.current = true;
    }
  }

  function handleSubmit() {
    if (softReturnRef.current) {
      softReturnRef.current = false;
      return;
    }

    if (canSend) {
      onSend();
    }
  }

  return (
    <View style={styles.container}>
      {attachments.length > 0 ? (
        <ScrollView
          horizontal
          style={styles.attachmentStrip}
          showsHorizontalScrollIndicator={false}
        >
          {attachments.map((attachment) => (
            <View key={attachment.id} style={styles.attachmentChip}>
              {attachment.kind === 'image' ? (
                <Image source={{ uri: attachment.uri }} style={styles.attachmentThumb} />
              ) : (
                <Ionicons name="document-text-outline" size={15} color={styles.icon.color} />
              )}
              <Text numberOfLines={1} style={styles.attachmentChipText}>
                {attachment.name}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${attachment.name}`}
                hitSlop={8}
                onPress={() => onRemoveAttachment(attachment.id)}
                style={({ pressed }) => pressed && styles.pressed}
              >
                <Ionicons name="close" size={14} color={styles.iconMuted.color} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}

      {voice.error ? <Text style={styles.voiceError}>{voice.error}</Text> : null}

      {showCommandHints ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.commandHints}
        >
          {BUDDY_COMMAND_HINTS.map((hint) => (
            <Pressable
              accessibilityLabel={`${hint.command}: ${hint.description}`}
              accessibilityRole="button"
              key={hint.command}
              onPress={() => onBuddyCommandHint?.(hint.command)}
              style={({ pressed }) => [styles.commandHint, pressed && styles.pressed]}
            >
              <Text style={styles.commandText}>{hint.command}</Text>
              <Text style={styles.commandDescription}>{hint.description}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <TextInput
        value={value}
        onChangeText={handleChangeText}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        placeholderTextColor={styles.placeholder.color}
        selectionColor={styles.selection.color}
        style={[styles.input, { height: inputHeight, maxHeight: maxInputHeight }]}
        multiline
        maxLength={CHAT_DRAFT_MAX_CHARS}
        editable
        enterKeyHint="enter"
        submitBehavior="newline"
        textAlignVertical="top"
        onKeyPress={handleKeyPress}
        onSubmitEditing={() => {
          handleSubmit();
          setInputHeight(MIN_INPUT_HEIGHT);
        }}
        onContentSizeChange={(event) => {
          const height = event.nativeEvent.contentSize.height + spacing.xs * 2;
          setInputHeight(Math.min(Math.max(height, MIN_INPUT_HEIGHT), maxInputHeight));
        }}
      />

      {nearLimit ? (
        <Text
          accessibilityLabel={`${value.length.toLocaleString()} of ${CHAT_DRAFT_MAX_CHARS.toLocaleString()} characters`}
          style={[styles.counter, value.length >= CHAT_DRAFT_MAX_CHARS - 1 && styles.counterFull]}
        >
          {value.length.toLocaleString()} / {CHAT_DRAFT_MAX_CHARS.toLocaleString()}
        </Text>
      ) : null}

      <View style={styles.toolsRow}>
        <View style={styles.tools}>
          {showAddMenu ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add to chat"
              onPress={onAdd}
              style={({ pressed }) => [styles.toolButton, pressed && styles.pressed]}
            >
              <Ionicons name="add-circle-outline" size={20} color={styles.iconAccent.color} />
            </Pressable>
          ) : null}

          {voice.available !== false ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={voice.listening ? 'Stop voice input' : 'Voice input'}
              onPress={() => {
                if (voice.listening) {
                  voice.stop();
                } else {
                  void voice.start(value);
                }
              }}
              style={({ pressed }) => [
                styles.toolButton,
                voice.listening && styles.listeningButton,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name={voice.listening ? 'mic' : 'mic-outline'}
                size={18}
                color={voice.listening ? styles.iconAccent.color : styles.iconMuted.color}
              />
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${aiLabel}. Open settings`}
            onPress={onOpenSettings}
            style={({ pressed }) => [styles.modelPill, pressed && styles.pressed]}
          >
            <View
              accessibilityRole="text"
              style={[styles.statusDot, aiReady === true ? styles.statusReady : styles.statusLocal]}
            />
            <Text numberOfLines={1} style={styles.modelText}>
              {aiLabel}
            </Text>
          </Pressable>
        </View>

        {isSending ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Stop ${agentName}`}
            onPress={onStop}
            style={({ pressed }) => [styles.roundButton, styles.stopButton, pressed && styles.pressed]}
          >
            <Ionicons name="square" size={14} color={styles.iconMuted.color} />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            disabled={!canSend}
            onPress={handleSend}
            style={({ pressed }) => [
              styles.roundButton,
              canSend ? styles.sendEnabled : styles.sendDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name="arrow-up"
              size={20}
              color={canSend ? styles.iconOnInverse.color : styles.iconFaint.color}
            />
          </Pressable>
        )}
      </View>

      {showFooterHints && footerHints.length > 0 ? (
        <View accessibilityRole="text" style={styles.footerHints} testID="buddy-footer-hints">
          {footerHints.map((hint) => (
            <Text
              allowFontScaling
              key={hint}
              maxFontSizeMultiplier={1.5}
              style={styles.footerHint}
            >
              {hint}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      paddingBottom: spacing.xs,
      paddingHorizontal: spacing.sm + 2,
      paddingTop: spacing.xs,
    },
    attachmentStrip: {
      maxHeight: layout.iconButton,
      marginBottom: spacing.xs,
      maxWidth: '100%',
      minWidth: 0,
    },
    attachmentChip: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: 1,
      flexDirection: 'row',
      gap: spacing.xs,
      marginRight: spacing.sm,
      maxWidth: '100%',
      minWidth: 0,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    attachmentThumb: {
      backgroundColor: colors.surface,
      borderRadius: radius.sm,
      flexShrink: 0,
      height: spacing.lg + spacing.xs,
      width: spacing.lg + spacing.xs,
    },
    attachmentChipText: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 13,
      maxWidth: '100%',
      minWidth: 0,
    },
    voiceError: {
      color: colors.danger,
      fontSize: 12,
      paddingBottom: spacing.xs,
      paddingHorizontal: spacing.xs,
    },
    commandHints: {
      flexGrow: 0,
      marginBottom: spacing.xs,
      minHeight: layout.touchTarget,
    },
    commandHint: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.pill,
      height: layout.touchTarget,
      justifyContent: 'center',
      marginRight: spacing.xs,
      paddingHorizontal: spacing.sm,
    },
    commandText: {
      color: colors.accent,
      fontSize: 12,
      fontWeight: '700',
    },
    commandDescription: {
      color: colors.textFaint,
      fontSize: 10,
    },
    footerHints: {
      gap: 1,
      paddingHorizontal: spacing.xs,
      paddingTop: spacing.xs,
    },
    footerHint: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 15,
    },
    input: {
      color: colors.text,
      fontSize: 16,
      lineHeight: LINE_HEIGHT,
      minHeight: MIN_INPUT_HEIGHT,
      paddingBottom: spacing.xs,
      paddingHorizontal: spacing.xs,
      paddingTop: spacing.xs,
    },
    counter: {
      color: colors.textMuted,
      fontSize: 11,
      paddingBottom: spacing.xs,
      paddingHorizontal: spacing.xs,
      textAlign: 'right',
    },
    counterFull: {
      color: colors.danger,
    },
    toolsRow: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.xs,
    },
    tools: {
      alignItems: 'center',
      flexDirection: 'row',
      flexShrink: 1,
      gap: 2,
    },
    toolButton: {
      alignItems: 'center',
      borderRadius: radius.pill,
      height: layout.touchTarget,
      justifyContent: 'center',
      width: layout.touchTarget,
    },
    listeningButton: {
      backgroundColor: colors.accentSoft,
    },
    modelPill: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.pill,
      flexDirection: 'row',
      gap: 6,
      height: layout.touchTarget,
      maxWidth: '45%',
      minWidth: 0,
      paddingHorizontal: spacing.sm,
    },
    modelText: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 12,
      fontWeight: '600',
    },
    statusDot: {
      borderRadius: 4,
      height: 8,
      width: 8,
    },
    statusReady: {
      backgroundColor: colors.success,
    },
    statusLocal: {
      backgroundColor: colors.warning,
    },
    roundButton: {
      alignItems: 'center',
      borderRadius: layout.touchTarget / 2,
      height: layout.touchTarget,
      justifyContent: 'center',
      width: layout.touchTarget,
    },
    stopButton: {
      backgroundColor: colors.surfaceAlt,
    },
    sendEnabled: {
      backgroundColor: colors.accent,
    },
    sendDisabled: {
      backgroundColor: colors.surfaceAlt,
    },
    pressed: {
      opacity: 0.8,
    },
    placeholder: {
      color: colors.textFaint,
    },
    selection: {
      color: colors.accent,
    },
    icon: {
      color: colors.accent,
    },
    iconMuted: {
      color: colors.textMuted,
    },
    iconAccent: {
      color: colors.accent,
    },
    iconOnInverse: {
      color: colors.onInverse,
    },
    iconFaint: {
      color: colors.textFaint,
    },
  });
