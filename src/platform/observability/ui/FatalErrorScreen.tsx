import Constants from 'expo-constants';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import { getEarlyStartupErrors } from '@/platform/observability/early-startup-errors';
import {
  getDiagnosticReport,
  getStartupStage,
  subscribeDiagnosticReport,
  type DiagnosticReport,
} from '@/platform/observability/diagnostics';

import { ERROR_PALETTE, describeThrown, redactCrashText, type ErrorPalette } from './errorPalette';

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
  /** The value thrown by the boundary, including non-Error values. */
  error?: unknown;
  /** True when the boundary is rendering because something was thrown. */
  hasError?: boolean;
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
  hasError = false,
  componentStack,
  phase = 'Render error',
}: FatalErrorScreenProps) {
  const scheme = useColorScheme();
  const palette = ERROR_PALETTE[scheme === 'light' ? 'light' : 'dark'];
  const styles = makeStyles(palette);
  const stored = useSyncExternalStore(
    subscribeDiagnosticReport,
    getDiagnosticReport,
    getDiagnosticReport
  );
  const described = useMemo(
    () => (hasError ? describeThrown(error) : null),
    [error, hasError]
  );
  const shown = useMemo<DiagnosticReport | null>(() => {
    if (described) {
      return {
        phase,
        message: described.message,
        stack: described.stack,
        componentStack,
        at: new Date().toISOString(),
      };
    }

    return stored;
  }, [componentStack, described, phase, stored]);
  const appVersion = Constants.expoConfig?.version ?? 'unknown';
  const earlyErrors = getEarlyStartupErrors();
  const startupStage = getStartupStage();
  const time = shown?.at ?? new Date().toISOString();
  const shouldRender = hasError || shown !== null || earlyErrors.length > 0;

  const copyDetails = useCallback(() => {
    const details = [
      `App version: ${appVersion}`,
      `Platform: ${Platform.OS} ${Platform.Version}`,
      `Last startup stage: ${safe(startupStage)}`,
      `Time: ${time}`,
      shown ? `Phase: ${safe(shown.phase)}` : 'Phase: no report',
      shown ? `Message: ${safe(shown.message)}` : '',
      shown?.stack ? `Stack:\n${safe(firstLines(shown.stack, 8))}` : '',
      shown?.componentStack
        ? `Component stack:\n${safe(firstLines(shown.componentStack, 8))}`
        : '',
      earlyErrors.length > 0
        ? `Early startup errors:\n${earlyErrors
            .slice(-5)
            .map((entry) => `- ${entry.at} ${safe(entry.message)}`)
            .join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    void Clipboard.setStringAsync(details);
  }, [appVersion, earlyErrors, shown, startupStage, time]);

  if (!shouldRender) {
    return null;
  }

  return (
    <View style={styles.root} accessibilityRole="alert">
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>Orbit could not finish starting</Text>

        {shown ? (
          <>
            <Text style={styles.phase}>{safe(shown.phase)}</Text>
            <Text style={styles.message}>{safe(shown.message)}</Text>
            {shown.stack ? (
              <Text style={styles.stack}>{safe(firstLines(shown.stack, 8))}</Text>
            ) : null}
            {shown.componentStack ? (
              <>
                <Text style={styles.label}>Component stack</Text>
                <Text style={styles.stack}>
                  {safe(firstLines(shown.componentStack, 8))}
                </Text>
              </>
            ) : null}
          </>
        ) : (
          <Text style={styles.message}>No error details were recorded.</Text>
        )}

        <View style={styles.facts}>
          <Text style={styles.fact}>Last startup stage: {safe(startupStage)}</Text>
          <Text style={styles.fact}>
            Orbit {appVersion} · {Platform.OS} {Platform.Version}
          </Text>
          <Text style={styles.fact}>Time: {time}</Text>
          <Text style={styles.fact}>Captured early errors: {earlyErrors.length}</Text>
          {earlyErrors.slice(-5).map((entry, index) => (
            <Text key={`${entry.at}-${index}`} style={styles.stack}>
              {safe(entry.message)}
            </Text>
          ))}
        </View>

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
          {onClose ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close the app"
              onPress={onClose}
              style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
            >
              <Text style={styles.buttonLabel}>Close the app</Text>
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
    facts: {
      borderColor: palette.border,
      borderRadius: 12,
      borderWidth: 1,
      gap: 4,
      padding: 12,
    },
    fact: {
      color: palette.muted,
      fontSize: 12,
      lineHeight: 17,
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
