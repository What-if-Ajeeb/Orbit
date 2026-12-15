import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  collectVoiceDiagnostics,
  diagnosticsReport,
  type VoiceDiagnostics,
} from '@/platform/voice/voice-diagnostics';
import { VoiceSttSession } from '@/platform/voice/voice-stt-session';
import { speakTest } from '@/platform/voice/voice-tts';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

type VoiceDiagnosticsSheetProps = {
  visible: boolean;
  onClose: () => void;
  state: string;
  events: readonly { type: string; at: number; code?: string }[];
};

function shortList(values: string[]): string {
  if (values.length === 0) return 'none';
  return `${values.slice(0, 12).join(', ')}${values.length > 12 ? '…' : ''}`;
}

export function VoiceDiagnosticsSheet({
  visible,
  onClose,
  state,
  events,
}: VoiceDiagnosticsSheetProps) {
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const [diagnostics, setDiagnostics] = useState<VoiceDiagnostics | null>(null);
  const [heard, setHeard] = useState('');
  const testTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible) {
      return;
    }

    let active = true;
    void collectVoiceDiagnostics().then((next) => {
      if (active) setDiagnostics(next);
    });

    return () => {
      active = false;
      if (testTimer.current) {
        clearTimeout(testTimer.current);
        testTimer.current = null;
      }
    };
  }, [visible]);

  function testListening() {
    if (testTimer.current) {
      clearTimeout(testTimer.current);
    }

    const session = new VoiceSttSession();
    setHeard('Listening for 5 seconds…');
    void session.start({
      language: Intl.DateTimeFormat().resolvedOptions().locale || 'en-US',
      preferOnDevice: true,
      onInterim: setHeard,
      onFinal: (text) => {
        setHeard(text);
        session.cancel();
      },
      onError: (message) => {
        setHeard(message);
        session.cancel();
      },
    });

    testTimer.current = setTimeout(() => {
      testTimer.current = null;
      session.stop();
    }, 5_000);
  }

  function copyReport() {
    if (!diagnostics) {
      return;
    }

    void Clipboard.setStringAsync(diagnosticsReport(diagnostics, state, events));
    setHeard('Report copied.');
  }

  const rows: [string, string][] = diagnostics
    ? [
        ['Device', diagnostics.device],
        ['Android', diagnostics.android],
        ['App', diagnostics.appVersion],
        ['Permission', diagnostics.permission],
        ['Recognizer available', String(diagnostics.recognitionAvailable)],
        ['On-device supported', String(diagnostics.onDeviceSupported)],
        ['Services', shortList(diagnostics.services)],
        ['Locales', shortList(diagnostics.locales)],
        ['Installed locales', shortList(diagnostics.installedLocales)],
        ['TTS engine', diagnostics.ttsEngine],
        ['TTS voices', String(diagnostics.ttsVoices)],
      ]
    : [];

  return (
    <Modal animationType="slide" onRequestClose={onClose} transparent visible={visible}>
      <Pressable
        accessibilityLabel="Close voice diagnostics"
        accessibilityRole="button"
        onPress={onClose}
        style={styles.backdrop}
      >
        <Pressable
          accessibilityRole="menu"
          onPress={() => undefined}
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}
          testID="voice-diagnostics"
        >
          <View style={styles.header}>
            <AppText accessibilityRole="header" variant="section">
              Voice diagnostics
            </AppText>
            <Pressable
              accessibilityLabel="Close voice diagnostics"
              accessibilityRole="button"
              hitSlop={8}
              onPress={onClose}
            >
              <AppText tone="muted" variant="caption">
                Close
              </AppText>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content}>
            {rows.map(([label, value]) => (
              <View key={label} style={styles.row}>
                <AppText style={styles.label} tone="muted" variant="caption">
                  {label}
                </AppText>
                <AppText numberOfLines={3} style={styles.value} variant="caption">
                  {value}
                </AppText>
              </View>
            ))}

            <View style={styles.row}>
              <AppText style={styles.label} tone="muted" variant="caption">
                State
              </AppText>
              <AppText style={styles.value} variant="caption">
                {state}
              </AppText>
            </View>

            <AppText style={styles.section} tone="muted" variant="caption">
              Last {events.length} events
            </AppText>
            {events.length === 0 ? (
              <AppText tone="faint" variant="caption">
                No events yet.
              </AppText>
            ) : (
              events.map((event, index) => (
                <AppText key={`${event.at}-${index}`} style={styles.event} variant="caption">
                  {event.at} {event.type}
                  {event.code ? ` ${event.code}` : ''}
                </AppText>
              ))
            )}

            {heard ? (
              <AppText accessibilityLiveRegion="polite" style={styles.heard} variant="caption">
                {heard}
              </AppText>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            <Pressable
              accessibilityLabel="Test listening for 5 seconds"
              accessibilityRole="button"
              onPress={testListening}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}
            >
              <AppText variant="caption">Test listening (5s)</AppText>
            </Pressable>
            <Pressable
              accessibilityLabel="Test speaking"
              accessibilityRole="button"
              onPress={() => {
                speakTest();
                setHeard('Spoke one test sentence.');
              }}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}
            >
              <AppText variant="caption">Test speaking</AppText>
            </Pressable>
            <Pressable
              accessibilityLabel="Copy report"
              accessibilityRole="button"
              onPress={copyReport}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}
            >
              <AppText variant="caption">Copy report</AppText>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    backdrop: {
      backgroundColor: 'rgba(0,0,0,0.45)',
      flex: 1,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      gap: spacing.sm,
      maxHeight: '82%',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
    },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    content: {
      gap: spacing.xs,
      paddingBottom: spacing.sm,
    },
    row: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.sm,
    },
    label: {
      width: 120,
    },
    value: {
      color: colors.text,
      flex: 1,
    },
    section: {
      marginTop: spacing.xs,
    },
    event: {
      color: colors.textFaint,
    },
    heard: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.sm,
      color: colors.text,
      marginTop: spacing.xs,
      padding: spacing.sm,
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      paddingBottom: spacing.xs,
    },
    action: {
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      justifyContent: 'center',
      minHeight: 44,
      paddingHorizontal: spacing.sm,
    },
    pressed: {
      opacity: 0.75,
    },
  });
