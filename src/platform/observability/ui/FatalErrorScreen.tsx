import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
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
};

/**
 * Full-screen crash report. It deliberately uses plain React Native views,
 * static palette colors and no app providers, so it still renders when a
 * provider is the thing that failed.
 */
export function FatalErrorScreen({ onRetry }: FatalErrorScreenProps) {
  const scheme = useColorScheme();
  const palette = ERROR_PALETTE[scheme === 'light' ? 'light' : 'dark'];
  const styles = makeStyles(palette);
  const [report, setReport] = useState<DiagnosticReport | null>(() => getDiagnosticReport());
  const appVersion = Constants.expoConfig?.version ?? 'unknown';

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
      report ? `Phase: ${safe(report.phase)}` : 'Phase: unknown',
      report ? `Time: ${report.at}` : '',
      report ? `Message: ${safe(report.message)}` : '',
      report?.stack ? `Stack:\n${safe(firstLines(report.stack, 8))}` : '',
      report?.componentStack
        ? `Component stack:\n${safe(firstLines(report.componentStack, 8))}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    void Clipboard.setStringAsync(details);
  }, [appVersion, report]);

  return (
    <View style={styles.root} accessibilityRole="alert">
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>Orbit could not finish starting</Text>
        <Text style={styles.phase}>{report ? safe(report.phase) : 'Unknown error'}</Text>
        <Text style={styles.message}>
          {report
            ? safe(report.message)
            : 'No error details were recorded. Try again, then copy the details if it repeats.'}
        </Text>
        {report?.stack ? (
          <Text style={styles.stack}>{safe(firstLines(report.stack, 8))}</Text>
        ) : null}
        {report?.componentStack ? (
          <>
            <Text style={styles.label}>Component stack</Text>
            <Text style={styles.stack}>{safe(firstLines(report.componentStack, 8))}</Text>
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
