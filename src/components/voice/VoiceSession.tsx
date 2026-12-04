import Ionicons from '@expo/vector-icons/Ionicons';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { VoiceOrb, type VoiceOrbPhase } from '@/components/voice/VoiceOrb';
import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import { isAiConfigured, loadAiSettings } from '@/lib/ai/settings';
import { requestCompletion } from '@/lib/ai/providers';
import {
  buildVoiceMessages,
  phaseLabel,
  type VoicePhase,
} from '@/lib/voice/session';
import { speakText, stopSpeaking, takeSentences } from '@/lib/voice/speak';
import { fonts, spacing } from '@/theme';

type Turn = { role: 'user' | 'assistant'; content: string };

/**
 * Full-screen voice session: listen → short AI turn (stream) → speak sentences early.
 * Tools stay off; context stays small for latency.
 */
export function VoiceSession() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [statusExtra, setStatusExtra] = useState<string | null>(null);
  const [transcript, setTranscript] = useState('');
  const [replyPreview, setReplyPreview] = useState('');
  const [elapsed, setElapsed] = useState(0);

  const historyRef = useRef<Turn[]>([]);
  const transcriptRef = useRef('');
  const phaseRef = useRef<VoicePhase>('idle');
  const abortRef = useRef<AbortController | null>(null);
  const speakQueueRef = useRef<string[]>([]);
  const speakingRef = useRef(false);
  const bufferRef = useRef('');
  const spokenLenRef = useRef(0);
  const closedRef = useRef(false);
  const startedAtRef = useRef(Date.now());

  const setPhaseSafe = useCallback((next: VoicePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    return () => {
      closedRef.current = true;
      abortRef.current?.abort();
      stopSpeaking();
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // ignore
      }
    };
  }, []);

  const pumpSpeakQueue = useCallback(() => {
    if (speakingRef.current || closedRef.current) {
      return;
    }
    const next = speakQueueRef.current.shift();
    if (!next) {
      if (phaseRef.current === 'speaking' || phaseRef.current === 'processing') {
        setPhaseSafe('idle');
        setReplyPreview('');
      }
      return;
    }
    speakingRef.current = true;
    setPhaseSafe('speaking');
    speakText(next, {
      onDone: () => {
        speakingRef.current = false;
        pumpSpeakQueue();
      },
      onError: () => {
        speakingRef.current = false;
        pumpSpeakQueue();
      },
    });
  }, [setPhaseSafe]);

  const enqueueSpeech = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      speakQueueRef.current.push(clean);
      pumpSpeakQueue();
    },
    [pumpSpeakQueue]
  );

  const startListening = useCallback(async () => {
    if (closedRef.current) return;
    setStatusExtra(null);
    setTranscript('');
    transcriptRef.current = '';
    stopSpeaking();
    speakQueueRef.current = [];
    speakingRef.current = false;

    try {
      const available = ExpoSpeechRecognitionModule.isRecognitionAvailable();
      if (!available) {
        setPhaseSafe('error');
        setStatusExtra('Speech recognition is not available on this device.');
        return;
      }

      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        setPhaseSafe('error');
        setStatusExtra('Microphone permission is required.');
        return;
      }

      setPhaseSafe('listening');
      ExpoSpeechRecognitionModule.start({
        lang: 'en-US',
        interimResults: true,
        continuous: false,
        maxAlternatives: 1,
        androidIntentOptions: { EXTRA_LANGUAGE_MODEL: 'web_search' },
      });
    } catch {
      setPhaseSafe('error');
      setStatusExtra('Could not start the microphone.');
    }
  }, [setPhaseSafe]);

  const runTurn = useCallback(
    async (userText: string) => {
      const clean = userText.trim();
      if (!clean || closedRef.current) {
        setPhaseSafe('idle');
        return;
      }

      setPhaseSafe('processing');
      setStatusExtra(null);
      setReplyPreview('');
      bufferRef.current = '';
      spokenLenRef.current = 0;
      speakQueueRef.current = [];
      stopSpeaking();

      historyRef.current = [...historyRef.current, { role: 'user', content: clean }];

      try {
        const settings = await loadAiSettings();
        if (!isAiConfigured(settings)) {
          setPhaseSafe('error');
          setStatusExtra('Connect AI in Settings → AI Connection (Ollama or API key).');
          return;
        }

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        const messages = buildVoiceMessages(historyRef.current.slice(0, -1), clean);

        const turn = await requestCompletion(settings, messages, [], {
          signal: controller.signal,
          maxTokens: 220,
          onTextDelta: (delta) => {
            if (closedRef.current || controller.signal.aborted) return;
            bufferRef.current += delta;
            setReplyPreview(bufferRef.current);
            const { sentences, rest } = takeSentences(bufferRef.current);
            if (sentences.length > 0) {
              bufferRef.current = rest;
              for (const sentence of sentences) {
                spokenLenRef.current += sentence.length;
                enqueueSpeech(sentence);
              }
            }
          },
        });

        if (closedRef.current) return;

        const full = (turn.text || '').trim() || bufferRef.current.trim();
        const remainder = bufferRef.current.trim();
        bufferRef.current = '';
        if (full) {
          historyRef.current = [
            ...historyRef.current,
            { role: 'assistant', content: full },
          ];
          setReplyPreview(full);

          if (remainder) {
            enqueueSpeech(remainder);
          } else if (spokenLenRef.current === 0) {
            enqueueSpeech(full);
          } else if (!speakingRef.current && speakQueueRef.current.length === 0) {
            setPhaseSafe('idle');
          }
        } else {
          setPhaseSafe('error');
          setStatusExtra('No reply from the model.');
        }
      } catch (error) {
        if (closedRef.current) return;
        if ((error as { name?: string })?.name === 'AbortError') {
          setPhaseSafe('idle');
          return;
        }
        setPhaseSafe('error');
        setStatusExtra(
          error instanceof Error ? error.message : 'Voice turn failed.'
        );
      }
    },
    [enqueueSpeech, setPhaseSafe]
  );

  useSpeechRecognitionEvent('result', (event) => {
    const spoken = (event.results ?? [])
      .map((result) => result.transcript)
      .join(' ')
      .trim();
    if (!spoken) return;
    transcriptRef.current = spoken;
    setTranscript(spoken);
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (event.error === 'aborted') return;
    if (phaseRef.current !== 'listening') return;
    setPhaseSafe('error');
    setStatusExtra(event.message || 'Speech recognition failed.');
  });

  useSpeechRecognitionEvent('end', () => {
    if (closedRef.current) return;
    if (phaseRef.current !== 'listening') return;
    const text = transcriptRef.current.trim();
    if (text) {
      void runTurn(text);
    } else {
      setPhaseSafe('idle');
    }
  });

  const handleOrbPress = () => {
    if (phase === 'listening') {
      try {
        ExpoSpeechRecognitionModule.stop();
      } catch {
        setPhaseSafe('idle');
      }
      return;
    }
    if (phase === 'processing' || phase === 'speaking') {
      abortRef.current?.abort();
      stopSpeaking();
      speakQueueRef.current = [];
      speakingRef.current = false;
      setPhaseSafe('idle');
      return;
    }
    void startListening();
  };

  const handleClose = () => {
    closedRef.current = true;
    abortRef.current?.abort();
    stopSpeaking();
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {
      // ignore
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(app)/(tabs)/chat');
    }
  };

  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;
  const timer = `${minutes}:${seconds.toString().padStart(2, '0')}`;

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: insets.top + spacing.sm,
          paddingBottom: insets.bottom + spacing.md,
        },
      ]}
    >
      <View style={styles.topBar}>
        <View style={styles.timerPill}>
          <View style={styles.timerDot} />
          <Text style={styles.timerText}>{timer}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="End voice mode"
          hitSlop={12}
          onPress={handleClose}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
        >
          <Ionicons name="close" size={22} color={colors.text} />
        </Pressable>
      </View>

      <View style={styles.center}>
        <Text style={styles.title}>Talk it through</Text>
        <Text style={styles.subtitle}>when you'd rather not type</Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            phase === 'listening' ? 'Stop listening' : 'Start talking'
          }
          onPress={handleOrbPress}
          style={styles.orbPress}
        >
          <VoiceOrb phase={phase as VoiceOrbPhase} />
        </Pressable>

        <Text style={styles.status}>{statusExtra ?? phaseLabel(phase)}</Text>

        {transcript && phase === 'listening' ? (
          <Text style={styles.preview} numberOfLines={3}>
            {transcript}
          </Text>
          ) : null}

        {replyPreview && (phase === 'processing' || phase === 'speaking') ? (
          <Text style={styles.preview} numberOfLines={4}>
            {replyPreview}
          </Text>
        ) : null}

        {phase === 'processing' ? (
          <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.sm }} />
        ) : null}
      </View>

      <Text style={styles.hint}>
        {phase === 'idle'
          ? 'Tap the orb, speak, then pause — Orbit replies out loud.'
          : phase === 'listening'
            ? 'Tap the orb again when you finish speaking.'
            : phase === 'speaking' || phase === 'processing'
              ? 'Tap the orb to interrupt.'
              : 'Tap the orb to try again.'}
      </Text>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
      paddingHorizontal: spacing.lg,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    timerPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
    },
    timerDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: colors.danger,
    },
    timerText: {
      color: colors.text,
      fontSize: 13,
      fontVariant: ['tabular-nums'],
    },
    closeBtn: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 20,
    },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    title: {
      color: colors.text,
      fontSize: 22,
      fontFamily: fonts.serif,
      fontWeight: '600',
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 14,
      marginBottom: spacing.lg,
    },
    orbPress: {
      padding: spacing.md,
    },
    status: {
      color: colors.textMuted,
      fontSize: 15,
      marginTop: spacing.md,
      textAlign: 'center',
    },
    preview: {
      color: colors.text,
      fontSize: 15,
      lineHeight: 22,
      textAlign: 'center',
      marginTop: spacing.sm,
      paddingHorizontal: spacing.md,
      maxWidth: 360,
    },
    hint: {
      color: colors.textFaint,
      fontSize: 13,
      textAlign: 'center',
      paddingHorizontal: spacing.md,
    },
    pressed: {
      opacity: 0.7,
    },
  });
