import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import {
  getDiagnosticReport,
  subscribeDiagnosticReport,
  type DiagnosticReport,
} from '@/platform/observability/diagnostics';

import { ERROR_PALETTE, redactCrashText, type ErrorPalette } from './errorPalette';

function firstLines(value: string | undefined, count: number): string {
  if (!value) return '';
  return value.split('\n').slice(0, count).join('\n');
}

function safe(value: string | undefined): string {
  return value ? redactCrashText(value) : '';
}

type FatalErrorScreenProps = {
  /** Resets the boundary after the user has copied the report. */
  onRetry?: () => void;
  /** Last action after repeated resets; closes the app. */
  onClose?: () => void;
  /** Route-level errors arrive before a diagnostic report exists. */
  error?: Error;
  componentStack?: string;
  phase?: string;
};

/**
 * Full-screen crash report. It deliberately uses plain React Native views,
 * static palette colors and no app providers, so it still renders when a
 * provider is the thing that failed.
 */
export function FatalErrorScreen({
  onRetry,
  onClose,
  error,
  componentStack,
  phase = 'Route render error',
}: FatalErrorScreenProps) {
  const scheme = useColorScheme();
  const palette = ERROR_PALETTE[scheme === 'light' ? 'light' : 'dark'];
  const styles = makeStyles(palette);
  const [report, setReport] = useState<DiagnosticReport | null>(() => getDiagnosticReport());
  const appVersion = Constants.expoConfig?.version ?? 'unknown';
  const shown = useMemo<DiagnosticReport | null>(
    () =>
      error
        ? {
            phase,
            message: error.message,
            stack: error.stack,
            componentStack,
            at: new Date().toISOString(),
          }
        : report,
    [componentStack, error, phase, report]
  );

  useEffect(
    () =>
      subscribeDiagnosticReport(() => {
        setReport(getDiagnosticReport());
      }),
    []
  );

  const copyDetails = useCallback(() => {
    const details = [
      `App version: ${appVersion}`,
      shown ? `Phase: ${safe(shown.phase)}` : 'Phase: unknown',
      shown ? `Time: ${shown.at}` : '',
      shown ? `Message: ${safe(shown.message)}` : '',
      shown?.stack ? `Stack:\n${safe(firstLines(shown.stack, 8))}` : '',
      shown?.componentStack
        ? `Component stack:\n${safe(firstLines(shown.componentStack, 8))}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    void Clipboard.setStringAsync(details);
  }, [appVersion, shown]);

  return (
    <View style={styles.root} accessibilityRole="alert">
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>Orbit could not finish starting</Text>
        <Text style={styles.phase}>{shown ? safe(shown.phase) : 'Unknown error'}</Text>
        <Text style={styles.message}>
          {shown
            ? safe(shown.message)
            : 'No error details were recorded. Try again, then copy the details if it repeats.'}
        </Text>
        {shown?.stack ? (
          <Text style={styles.stack}>{safe(firstLines(shown.stack, 8))}</Text>
        ) : null}
        {shown?.componentStack ? (
          <>
            <Text style={styles.label}>Component stack</Text>
            <Text style={styles.stack}>{safe(firstLines(shown.componentStack, 8))}</Text>
          </>
        ) : null}
        <Text style={styles.meta}>Orbit {appVersion}</Text>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy crash details"
            onPress={copyDetails}
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
          >
            <Text style={styles.buttonLabel}>Copy details</Text>
          </Pressable>
          {onRetry ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Try again"
              onPress={onRetry}
              style={({ pressed }) => [
                styles.button,
                styles.primary,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={[styles.buttonLabel, styles.primaryLabel]}>Try again</Text>
            </Pressable>
          ) : onClose ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close the app"
              onPress={onClose}
              style={({ pressed }) => [
                styles.button,
                styles.primary,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={[styles.buttonLabel, styles.primaryLabel]}>Close the app</Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

const makeStyles = (palette: ErrorPalette) =>
  StyleSheet.create({
    root: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: palette.background,
      zIndex: 100,
    },
    content: {
      gap: 16,
      padding: 24,
      paddingTop: 48,
    },
    heading: {
      color: palette.text,
      fontSize: 22,
      fontWeight: '700',
    },
    phase: {
      color: palette.danger,
      fontSize: 15,
      fontWeight: '600',
    },
    message: {
      color: palette.text,
      fontSize: 14,
      lineHeight: 20,
    },
    label: {
      color: palette.muted,
      fontSize: 12,
      fontWeight: '700',
    },
    stack: {
      color: palette.muted,
      fontSize: 11,
      lineHeight: 16,
    },
    meta: {
      color: palette.faint,
      fontSize: 11,
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    button: {
      borderColor: palette.border,
      borderRadius: 999,
      borderWidth: 1,
      justifyContent: 'center',
      minHeight: 48,
      paddingHorizontal: 24,
    },
    primary: {
      backgroundColor: palette.accent,
      borderColor: palette.accent,
    },
    buttonPressed: {
      opacity: 0.7,
    },
    buttonLabel: {
      color: palette.text,
      fontSize: 14,
      fontWeight: '600',
    },
    primaryLabel: {
      color: '#FFFFFF',
    },
  });
