import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Platform, Pressable, ScrollView, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { AppTextInput } from '@/shared/ui/AppTextInput';

import { useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { useAppTheme, useStyles } from '@/shared/theme/context';
import { pluginIcon } from '@/features/channels';
import { usePressScale, usePulse } from '@/shared/hooks/useMotion';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { buddyCommandHintsFor } from '@/features/chat/ui/buddyCommandHints';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import { CHAT_DRAFT_MAX_CHARS } from '@/features/chat/hooks/useChatDraft';
import { haptic } from '@/platform/haptics/haptics';
import { composerButtonState } from '@/features/chat/ui/composerButtonState';
import { WaveformIcon } from '@/features/chat/ui/WaveformIcon';
import {
  capComposerInputHeight,
  composerInputHeight,
} from '@/features/chat/ui/composerSpacing';
import {
  activePluginMentionQuery,
  insertPluginMentionToken,
  type PluginMentionCandidate,
  type ResolvedPluginMention,
} from '@/engine/plugins/mentions';
import type { VoiceInput } from '@/platform/voice/voice-input';
import { spacing } from '@/shared/theme/theme';

import {
  COMPOSER_INPUT_VERTICAL_PADDING,
  COMPOSER_LINE_HEIGHT,
  COMPOSER_MIN_INPUT_HEIGHT,
  makeStyles,
} from './Composer.styles';

const NEAR_LIMIT_CHARS = 18_000;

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
  /** Renders the small `#buddy-*` hint list and fills the tapped command. */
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
    baseMax:
      COMPOSER_LINE_HEIGHT * (compact ? 3 : 5) + COMPOSER_INPUT_VERTICAL_PADDING * 2,
    windowHeight: windowLayout.height,
    keyboardVisible: windowLayout.keyboardVisible,
    minHeight: COMPOSER_MIN_INPUT_HEIGHT,
    reservedChrome: spacing.xs * 2,
  });
  const [inputHeight, setInputHeight] = useState<number>(COMPOSER_MIN_INPUT_HEIGHT);
  const [focused, setFocused] = useState(false);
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
  const { show: showCommandHints, hints: visibleCommandHints } = buddyCommandHintsFor(value, Boolean(onBuddyCommandHint));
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
      setInputHeight(COMPOSER_MIN_INPUT_HEIGHT);
    }
  }

  function pressAction() {
    if (primary === 'voice') {
      if (voice.listening) {
        return;
      }

      haptic('selection');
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
      setInputHeight(COMPOSER_MIN_INPUT_HEIGHT);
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
          {visibleCommandHints.map((hint) => (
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

      <View style={styles.inputRow}>
        {showAddMenu ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add"
            hitSlop={8}
            onPress={onAdd}
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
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
          textAlignVertical="center"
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
            setInputHeight(
              composerInputHeight({
                contentHeight: event.nativeEvent.contentSize.height,
                platform: Platform.OS,
                verticalPadding: COMPOSER_INPUT_VERTICAL_PADDING,
                minHeight: COMPOSER_MIN_INPUT_HEIGHT,
                maxHeight: maxInputHeight,
              })
            );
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
              style={[styles.iconButton, actionDisabled && styles.disabled]}
              testID="composer-primary"
            >
              <View
                style={[
                  styles.actionFace,
                  primary === 'send'
                    ? canSend
                      ? styles.sendEnabled
                      : styles.sendDisabled
                    : primary === 'stop'
                      ? styles.stopButton
                      : styles.voiceModeButton,
                ]}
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
              </View>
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

