import Ionicons from '@expo/vector-icons/Ionicons';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';

import { useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { pluginIcon } from '@/features/channels';
import { usePressScale, usePulse } from '@/shared/hooks/useMotion';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { BUDDY_COMMAND_HINTS } from '@/engine/buddy/commands';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import { CHAT_DRAFT_MAX_CHARS } from '@/features/chat/hooks/useChatDraft';
import { haptic } from '@/platform/haptics/haptics';
import { composerButtonState } from '@/features/chat/ui/composerButtonState';
import { WaveformIcon } from '@/features/chat/ui/WaveformIcon';
import { capComposerInputHeight } from '@/features/chat/ui/composerSpacing';
import {
  activePluginMentionQuery,
  insertPluginMentionToken,
  type PluginMentionCandidate,
  type ResolvedPluginMention,
} from '@/engine/plugins/mentions';
import type { VoiceInput } from '@/platform/voice/voice-input';
import { layout, radius, spacing } from '@/shared/theme/theme';

const NEAR_LIMIT_CHARS = 18_000;
const VOICE_HINT_KEY = 'orbit.voiceHintSeen.v1';
const MIN_INPUT_HEIGHT = layout.touchTarget;
const LINE_HEIGHT = 22;
const INPUT_VERTICAL_PADDING = 12;

export type ComposerProps = {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  canSend: boolean;
  isSending: boolean;
  onStop: () => void;
  placeholder: string;
  attachments: PickedAttachment[];
  onRemoveAttachment: (id: string) => void;
  showAddMenu: boolean;
  onAdd: () => void;
  /** Opens the full-screen voice conversation. */
  onOpenVoiceMode?: () => void;
  voice: VoiceInput;
  /** Renders the small `/buddy` hint list and fills the tapped command. */
  onBuddyCommandHint?: (command: string) => void;
  /** Plugins offered by the `@` picker; only running plugins are selectable. */
  mentionOptions?: PluginMentionCandidate[];
  /** Resolved mentions currently present in the draft. */
  mentions?: ResolvedPluginMention[];
  /** Inline warning for disabled, missing or ambiguous mentions. */
  mentionNotice?: string | null;
  onRemoveMention?: (pluginId: string) => void;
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
  placeholder,
  attachments,
  onRemoveAttachment,
  showAddMenu,
  onAdd,
  onOpenVoiceMode,
  voice,
  onBuddyCommandHint,
  mentionOptions = [],
  mentions = [],
  mentionNotice,
  onRemoveMention,
  compact = false,
}: ComposerProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const { layout: windowLayout } = useTabletLayout();
  const maxInputHeight = capComposerInputHeight({
    baseMax: LINE_HEIGHT * (compact ? 3 : 5) + INPUT_VERTICAL_PADDING * 2,
    windowHeight: windowLayout.height,
    keyboardVisible: windowLayout.keyboardVisible,
    minHeight: MIN_INPUT_HEIGHT,
    reservedChrome: spacing.xs * 2,
  });
  const [inputHeight, setInputHeight] = useState<number>(MIN_INPUT_HEIGHT);
  const [focused, setFocused] = useState(false);
  const [showVoiceHint, setShowVoiceHint] = useState(false);
  const [selection, setSelection] = useState({ start: value.length, end: value.length });
  // One-shot caret placement after a programmatic mention insertion. Passing
  // `selection` continuously would fight the native selection while typing.
  const [pendingSelection, setPendingSelection] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const softReturnRef = useRef(false);
  const actionPress = usePressScale(0.9);
  const micPress = usePressScale(0.9);
  const listeningPulse = usePulse(voice.listening, 0.18, 0.55, 900);
  const reducedMotion = useReducedMotion();
  const [buttonMorph] = useState(() => new Animated.Value(1));
  const hasContent = value.trim().length > 0 || attachments.length > 0;
  const voiceAvailable = voice.available !== false;
  const { primary, showMic } = composerButtonState({
    hasText: hasContent,
    listening: voice.listening,
    responding: isSending,
    voiceAvailable,
  });
  const actionDisabled =
    primary === 'hidden' ||
    (primary === 'send' && !canSend) ||
    (primary === 'voice' && voice.listening);
  const actionLabel =
    primary === 'voice'
      ? 'Voice mode'
      : primary === 'send'
        ? 'Send message'
        : primary === 'stop'
          ? 'Stop Orbit'
          : '';
  const actionIcon: keyof typeof Ionicons.glyphMap =
    primary === 'send' ? 'arrow-up' : 'square';
  const actionColor =
    primary === 'send'
      ? canSend
        ? styles.iconOnInverse.color
        : styles.iconFaint.color
      : primary === 'stop'
        ? colors.text
        : styles.iconOnInverse.color;
  const nearLimit = value.length >= NEAR_LIMIT_CHARS;
  const showCommandHints = value.trimStart().startsWith('/') && Boolean(onBuddyCommandHint);
  const mentionQuery = activePluginMentionQuery(value, selection.start);
  const visibleMentionOptions = mentionQuery
    ? mentionOptions
        .filter(
          (option) =>
            option.available &&
            (!mentionQuery.query ||
              option.name.toLowerCase().includes(mentionQuery.query.toLowerCase()))
        )
        .slice(0, 8)
    : [];
  const showMentionPicker = Boolean(mentionQuery) && visibleMentionOptions.length > 0;

  useEffect(() => {
    void SecureStore.getItemAsync(VOICE_HINT_KEY)
      .then((seen) => {
        if (!seen) setShowVoiceHint(true);
      })
      .catch(() => undefined);
  }, []);

  function markVoiceHintSeen() {
    if (!showVoiceHint) return;
    setShowVoiceHint(false);
    void SecureStore.setItemAsync(VOICE_HINT_KEY, '1').catch(() => undefined);
  }

  useEffect(() => {
    if (reducedMotion) {
      buttonMorph.setValue(1);
      return;
    }

    buttonMorph.setValue(0.82);
    Animated.spring(buttonMorph, {
      toValue: 1,
      speed: 20,
      bounciness: 8,
      useNativeDriver: true,
    }).start();
  }, [buttonMorph, primary, reducedMotion]);

  function submit() {
    if (canSend) {
      haptic('light');
      onSend();
      setInputHeight(MIN_INPUT_HEIGHT);
    }
  }

  function pressAction() {
    if (primary === 'voice') {
      if (voice.listening) {
        return;
      }

      haptic('selection');
      markVoiceHintSeen();
      onOpenVoiceMode?.();
      return;
    }

    if (primary === 'send') {
      submit();
      return;
    }

    if (primary === 'stop') {
      haptic('light');
      onStop();
    }
  }

  function pressMic() {
    haptic('selection');

    if (voice.listening) {
      voice.stop();
    } else {
      void voice.start(value);
    }
  }

  function handleChangeText(next: string) {
    onChangeText(next);
    setPendingSelection(null);
    if (next.length === 0) {
      setInputHeight(MIN_INPUT_HEIGHT);
    }
  }

  function selectMention(option: PluginMentionCandidate) {
    const inserted = insertPluginMentionToken(value, selection, option);
    haptic('selection');
    onChangeText(inserted.text);
    const cursor = { start: inserted.cursor, end: inserted.cursor };
    setSelection(cursor);
    setPendingSelection(cursor);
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
    <View
      style={[styles.container, focused && styles.containerFocused]}
      testID="composer-container"
    >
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
              <AppText
                allowFontScaling
                maxFontSizeMultiplier={1.5}
                numberOfLines={1}
                style={styles.attachmentChipText}
              >
                {attachment.name}
              </AppText>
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

      {mentions.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.mentionStrip}
        >
          {mentions.map((mention) => (
            <View key={mention.id} style={styles.mentionChip}>
              <Ionicons
                name={pluginIcon(mention.icon)}
                size={14}
                color={styles.iconAccent.color}
              />
              <AppText
                allowFontScaling
                maxFontSizeMultiplier={1.5}
                numberOfLines={1}
                style={styles.mentionChipText}
              >
                {mention.name}
              </AppText>
              {onRemoveMention ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${mention.name} mention`}
                  hitSlop={6}
                  onPress={() => onRemoveMention(mention.id)}
                  style={({ pressed }) => [
                    styles.mentionRemove,
                    pressed && styles.pressed,
                  ]}
                >
                  <Ionicons name="close" size={14} color={styles.iconMuted.color} />
                </Pressable>
              ) : null}
            </View>
          ))}
        </ScrollView>
      ) : null}

      {showMentionPicker ? (
        <ScrollView
          horizontal
          accessibilityLabel="Plugins to mention"
          showsHorizontalScrollIndicator={false}
          style={styles.mentionPicker}
        >
          {visibleMentionOptions.map((option) => (
            <Pressable
              accessibilityLabel={`Use ${option.name}`}
              accessibilityRole="button"
              key={option.id}
              onPress={() => selectMention(option)}
              style={({ pressed }) => [styles.mentionOption, pressed && styles.pressed]}
            >
              <Ionicons
                name={pluginIcon(option.icon)}
                size={16}
                color={styles.iconAccent.color}
              />
              <AppText
                allowFontScaling
                maxFontSizeMultiplier={1.5}
                numberOfLines={1}
                style={styles.mentionOptionText}
              >
                {option.name}
              </AppText>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {mentionNotice ? (
        <AppText
          accessibilityLiveRegion="polite"
          allowFontScaling
          maxFontSizeMultiplier={1.5}
          style={styles.mentionNotice}
        >
          {mentionNotice}
        </AppText>
      ) : null}

      {voice.error ? (
        <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.voiceError}>
          {voice.error}
        </AppText>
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
              <AppText allowFontScaling maxFontSizeMultiplier={1.5} style={styles.commandText}>
                {hint.command}
              </AppText>
              <AppText
                allowFontScaling
                maxFontSizeMultiplier={1.5}
                style={styles.commandDescription}
              >
                {hint.description}
              </AppText>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {showVoiceHint ? (
        <View style={styles.voiceHintRow}>
          <AppText style={styles.voiceHint} tone="faint" variant="caption">
            Tap the waveform for Voice mode
          </AppText>
          <Pressable
            accessibilityLabel="Dismiss voice hint"
            accessibilityRole="button"
            hitSlop={8}
            onPress={markVoiceHintSeen}
          >
            <Ionicons name="close" size={14} color={colors.textFaint} />
          </Pressable>
        </View>
      ) : null}

      <View style={styles.inputRow}>
        {showAddMenu ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add"
            onPress={onAdd}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Ionicons name="add" size={24} color={styles.iconMuted.color} />
          </Pressable>
        ) : null}

        <AppTextInput
          testID="composer-input"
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
          textAlignVertical={inputHeight <= MIN_INPUT_HEIGHT ? 'center' : 'top'}
          underlineColorAndroid="transparent"
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setPendingSelection(null);
          }}
          selection={pendingSelection ?? undefined}
          onSelectionChange={(event) => {
            const next = event.nativeEvent.selection;
            setSelection(next);
            if (
              pendingSelection &&
              next.start === pendingSelection.start &&
              next.end === pendingSelection.end
            ) {
              setPendingSelection(null);
            }
          }}
          onKeyPress={handleKeyPress}
          onSubmitEditing={handleSubmit}
          onContentSizeChange={(event) => {
            const height =
              event.nativeEvent.contentSize.height + INPUT_VERTICAL_PADDING * 2;
            setInputHeight(Math.min(Math.max(height, MIN_INPUT_HEIGHT), maxInputHeight));
          }}
        />

        {showMic ? (
          <Animated.View style={micPress.animatedStyle}>
            <Pressable
              accessibilityLabel="Dictate"
              accessibilityRole="button"
              accessibilityState={{ selected: voice.listening }}
              onPress={pressMic}
              onPressIn={micPress.onPressIn}
              onPressOut={micPress.onPressOut}
              style={[styles.iconButton, voice.listening && styles.listeningButton]}
              testID="composer-mic"
            >
              {voice.listening ? (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    styles.listeningHalo,
                    {
                      opacity: listeningPulse,
                      transform: [
                        {
                          scale: listeningPulse.interpolate({
                            inputRange: [0.18, 0.55],
                            outputRange: [1, 1.35],
                          }),
                        },
                      ],
                    },
                  ]}
                />
              ) : null}
              <Ionicons
                name={voice.listening ? 'stop' : 'mic-outline'}
                size={20}
                color={voice.listening ? colors.accent : colors.textMuted}
              />
            </Pressable>
          </Animated.View>
        ) : null}

        {primary !== 'hidden' ? (
          <Animated.View style={actionPress.animatedStyle}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={actionLabel}
              accessibilityState={{ disabled: actionDisabled }}
              disabled={actionDisabled}
              onPress={pressAction}
              onPressIn={actionPress.onPressIn}
              onPressOut={actionPress.onPressOut}
              style={[
                styles.iconButton,
                primary === 'send'
                  ? canSend
                    ? styles.sendEnabled
                    : styles.sendDisabled
                  : primary === 'stop'
                    ? styles.stopButton
                    : styles.voiceModeButton,
                actionDisabled && styles.disabled,
              ]}
              testID="composer-primary"
            >
              <Animated.View
                style={{
                  opacity: buttonMorph.interpolate({
                    inputRange: [0.82, 1],
                    outputRange: [0.7, 1],
                  }),
                  transform: [{ scale: buttonMorph }],
                }}
              >
                {primary === 'voice' ? (
                  <WaveformIcon color={actionColor} />
                ) : (
                  <Ionicons
                    name={actionIcon}
                    size={primary === 'stop' ? 14 : 20}
                    color={actionColor}
                  />
                )}
              </Animated.View>
            </Pressable>
          </Animated.View>
        ) : null}
      </View>

      {nearLimit ? (
        <AppText
          allowFontScaling
          maxFontSizeMultiplier={1.5}
          accessibilityLabel={`${value.length.toLocaleString()} of ${CHAT_DRAFT_MAX_CHARS.toLocaleString()} characters`}
          style={[styles.counter, value.length >= CHAT_DRAFT_MAX_CHARS - 1 && styles.counterFull]}
        >
          {value.length.toLocaleString()} / {CHAT_DRAFT_MAX_CHARS.toLocaleString()}
        </AppText>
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
      borderWidth: 1.5,
      paddingHorizontal: spacing.xs,
      paddingVertical: spacing.xs,
    },
    containerFocused: {
      borderColor: colors.accent,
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
    mentionStrip: {
      maxHeight: layout.iconButton,
      marginBottom: spacing.xs,
      maxWidth: '100%',
      minWidth: 0,
    },
    mentionChip: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.pill,
      flexDirection: 'row',
      gap: spacing.xs,
      marginRight: spacing.xs,
      maxWidth: '100%',
      minWidth: 0,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    mentionChipText: {
      color: colors.accent,
      flexShrink: 1,
      fontSize: 12,
      fontWeight: '600',
      maxWidth: '100%',
      minWidth: 0,
    },
    mentionRemove: {
      alignItems: 'center',
      height: 32,
      justifyContent: 'center',
      width: 32,
    },
    mentionPicker: {
      flexGrow: 0,
      marginBottom: spacing.xs,
      maxHeight: layout.touchTarget,
      minHeight: layout.touchTarget,
    },
    mentionOption: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: 1,
      flexDirection: 'row',
      gap: spacing.xs,
      height: layout.touchTarget,
      marginRight: spacing.xs,
      paddingHorizontal: spacing.sm,
    },
    mentionOptionText: {
      color: colors.text,
      flexShrink: 1,
      fontSize: 13,
      fontWeight: '600',
    },
    mentionNotice: {
      color: colors.warning,
      fontSize: 12,
      paddingHorizontal: spacing.xs,
      paddingBottom: spacing.xs,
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
      gap: 4,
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
      paddingVertical: INPUT_VERTICAL_PADDING,
    },
    voiceHintRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
      justifyContent: 'space-between',
      paddingHorizontal: spacing.xs,
      paddingBottom: 2,
    },
    voiceHint: {
      flexShrink: 1,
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
      height: 44,
      justifyContent: 'center',
      width: 44,
    },
    listeningButton: {
      backgroundColor: colors.accentSoft,
    },
    listeningHalo: {
      position: 'absolute',
      top: 4,
      right: 4,
      bottom: 4,
      left: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.accentSoft,
    },
    stopButton: {
      backgroundColor: colors.surfaceAlt,
    },
    voiceModeButton: {
      backgroundColor: colors.inverse,
    },
    sendEnabled: {
      backgroundColor: colors.accent,
    },
    sendDisabled: {
      backgroundColor: colors.surfaceAlt,
    },
    disabled: {
      opacity: 0.5,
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
