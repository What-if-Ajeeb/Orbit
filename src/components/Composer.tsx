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
const MIN_INPUT_HEIGHT = layout.touchTarget;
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
  /** Renders the small `/buddy` hint list and fills the tapped command. */
  onBuddyCommandHint?: (command: string) => void;
  /** Landscape screens use a shorter input so controls stay above the keyboard. */
  compact?: boolean;
};

/** Compact chat input: one quiet pill, one coral action, no permanent helper rows. */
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
  onBuddyCommandHint,
  compact = false,
}: ComposerProps) {
  const styles = useStyles(makeStyles);
  const maxInputHeight = LINE_HEIGHT * (compact ? 3 : 5) + spacing.xs * 2;
  const [inputHeight, setInputHeight] = useState<number>(MIN_INPUT_HEIGHT);
  const softReturnRef = useRef(false);
  const nearLimit = value.length >= NEAR_LIMIT_CHARS;
  const showCommandHints = value.trimStart().startsWith('/') && Boolean(onBuddyCommandHint);

  function submit() {
    if (canSend) {
      onSend();
      setInputHeight(MIN_INPUT_HEIGHT);
    }
  }

  function handleChangeText(next: string) {
    onChangeText(next);
    if (next.length === 0) {
      setInputHeight(MIN_INPUT_HEIGHT);
    }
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

    submit();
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
              <Text
                allowFontScaling
                maxFontSizeMultiplier={1.5}
                numberOfLines={1}
                style={styles.attachmentChipText}
              >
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

      {voice.error ? (
        <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.voiceError}>
          {voice.error}
        </Text>
      ) : null}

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
              <Text allowFontScaling maxFontSizeMultiplier={1.5} style={styles.commandText}>
                {hint.command}
              </Text>
              <Text
                allowFontScaling
                maxFontSizeMultiplier={1.5}
                style={styles.commandDescription}
              >
                {hint.description}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <View style={styles.inputRow}>
        {showAddMenu ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add to chat"
            onPress={onAdd}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Ionicons name="add" size={22} color={styles.iconAccent.color} />
          </Pressable>
        ) : null}

        <TextInput
          value={value}
          onChangeText={handleChangeText}
          placeholder={placeholder}
          accessibilityLabel={placeholder}
          allowFontScaling
          maxFontSizeMultiplier={1.5}
          placeholderTextColor={styles.placeholder.color}
          selectionColor={styles.selection.color}
          style={[styles.input, { height: inputHeight, maxHeight: maxInputHeight }]}
          multiline
          maxLength={CHAT_DRAFT_MAX_CHARS}
          editable
          enterKeyHint="enter"
          submitBehavior="newline"
          scrollEnabled={inputHeight >= maxInputHeight}
          textAlignVertical="top"
          onKeyPress={handleKeyPress}
          onSubmitEditing={handleSubmit}
          onContentSizeChange={(event) => {
            const height = event.nativeEvent.contentSize.height + spacing.sm * 2;
            setInputHeight(Math.min(Math.max(height, MIN_INPUT_HEIGHT), maxInputHeight));
          }}
        />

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
              styles.iconButton,
              voice.listening && styles.listeningButton,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons
              name={voice.listening ? 'mic' : 'mic-outline'}
              size={20}
              color={voice.listening ? styles.iconAccent.color : styles.iconMuted.color}
            />
          </Pressable>
        ) : null}

        {isSending ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Stop ${agentName}`}
            onPress={onStop}
            style={({ pressed }) => [styles.iconButton, styles.stopButton, pressed && styles.pressed]}
          >
            <Ionicons name="square" size={14} color={styles.iconMuted.color} />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            accessibilityState={{ disabled: !canSend }}
            disabled={!canSend}
            onPress={submit}
            style={({ pressed }) => [
              styles.iconButton,
              canSend ? styles.sendEnabled : styles.sendDisabled,
              pressed && canSend && styles.pressed,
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

      {nearLimit ? (
        <Text
          allowFontScaling
          maxFontSizeMultiplier={1.5}
          accessibilityLabel={`${value.length.toLocaleString()} of ${CHAT_DRAFT_MAX_CHARS.toLocaleString()} characters`}
          style={[styles.counter, value.length >= CHAT_DRAFT_MAX_CHARS - 1 && styles.counterFull]}
        >
          {value.length.toLocaleString()} / {CHAT_DRAFT_MAX_CHARS.toLocaleString()}
        </Text>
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
      borderWidth: 1,
      paddingHorizontal: spacing.xs,
      paddingVertical: spacing.xs,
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
      marginRight: spacing.xs,
      maxWidth: '100%',
      minWidth: 0,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    attachmentThumb: {
      backgroundColor: colors.surface,
      borderRadius: radius.sm,
      flexShrink: 0,
      height: 28,
      width: 28,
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
    inputRow: {
      alignItems: 'flex-end',
      flexDirection: 'row',
      gap: 2,
      minHeight: layout.touchTarget,
    },
    input: {
      color: colors.text,
      flex: 1,
      fontSize: 16,
      lineHeight: LINE_HEIGHT,
      minHeight: MIN_INPUT_HEIGHT,
      minWidth: 0,
      paddingHorizontal: spacing.xs,
      paddingVertical: 12,
    },
    counter: {
      color: colors.textMuted,
      fontSize: 11,
      paddingHorizontal: spacing.xs,
      paddingTop: 2,
      textAlign: 'right',
    },
    counterFull: {
      color: colors.danger,
    },
    iconButton: {
      alignItems: 'center',
      borderRadius: radius.pill,
      flexShrink: 0,
      height: layout.touchTarget,
      justifyContent: 'center',
      width: layout.touchTarget,
    },
    listeningButton: {
      backgroundColor: colors.accentSoft,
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
