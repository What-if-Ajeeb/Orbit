// Keep this first: it installs a global error handler before the heavy native
// modules below are evaluated, so import-time crashes are visible on the phone.
import { getEarlyStartupErrors } from '@/platform/observability/early-startup-errors';

import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { useFonts } from 'expo-font';
import { Stack, SplashScreen, type ErrorBoundaryProps } from 'expo-router';
import { SQLiteProvider, useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { FatalErrorBoundary } from '@/platform/observability/ui/FatalErrorBoundary';
import { FatalErrorScreen } from '@/platform/observability/ui/FatalErrorScreen';
import { SessionProvider, useSession } from '@/platform/auth/context';
import { OnboardingProvider, useOnboarding } from '@/features/onboarding';
import { ThemeProvider, useAppTheme } from '@/shared/theme/context';
import { PaperThemeBridge } from '@/shared/ui/PaperThemeBridge';
import { DATABASE_NAME, migrateDbIfNeeded } from '@/platform/database/db';
import {
  prepareDatabaseEncryption,
  unlockEncryptedDatabase,
} from '@/platform/database/encryption';
import {
  clearDiagnosticReport,
  clearLaunchMarker,
  getStartupStage,
  installGlobalDiagnostics,
  isUiReady,
  markLaunchStarted,
  markStartupStage,
  markUiReady,
  reportDiagnostic,
  subscribeUiReady,
} from '@/platform/observability/diagnostics';
import { HarnessProvider } from '@/engine/harness/spine/boot';
import { configureNotifications } from '@/lib/notifications';
import { scheduleAfterPaint } from '@/shared/utils/afterPaint';

void SplashScreen.preventAutoHideAsync();
installGlobalDiagnostics();
markStartupStage('Runtime diagnostics installed');
void markLaunchStarted();

const BOOT_WATCHDOG_MS = 12000;

/**
 * Lives outside SQLiteProvider so it still runs if database initialization hangs
 * and the provider never renders its children.
 */
function BootWatchdog() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      timer = null;

      // Check again in case readiness landed between scheduling and firing.
      if (isUiReady()) {
        return;
      }

      const early = getEarlyStartupErrors();
      const earlyDetail = early.length > 0 ? ` Early error: ${early[0]!.message}` : '';

      reportDiagnostic(
        'Boot watchdog',
        new Error(
          `UI did not appear within ${BOOT_WATCHDOG_MS / 1000}s. ` +
            `Last stage: ${getStartupStage()}.${earlyDetail}`
        )
      );
      void SplashScreen.hide();
    }, BOOT_WATCHDOG_MS);

    const disarm = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    // The navigator normally mounts well before the deadline. Once it does,
    // this guard must not report a boot failure on top of a working UI.
    const unsubscribe = subscribeUiReady(disarm);

    return () => {
      unsubscribe();
      disarm();
    };
  }, []);

  return null;
}

async function initializeDatabase(db: SQLiteDatabase): Promise<void> {
  try {
    markStartupStage('Database initialization started');
    await unlockEncryptedDatabase(db);
    await migrateDbIfNeeded(db);
    markStartupStage('Database ready');
    // Retired Google Calendar tokens and monitor cache are removed in the
    // background; calendar data is now local-only and must not block boot.
    scheduleAfterPaint(() => {
      void import('@/platform/connections/legacy-calendar-cleanup')
        .then(({ cleanupLegacyGoogleCalendar }) => cleanupLegacyGoogleCalendar(db))
        .catch((error: unknown) => {
          reportDiagnostic('Legacy calendar cleanup', error);
        });
    }, 900);
    scheduleAfterPaint(() => {
      void import('@/platform/database/maintenance')
        .then(({ runStartupMaintenance }) => runStartupMaintenance(db))
        .catch((error: unknown) => {
          reportDiagnostic('Database maintenance', error);
        });
    }, 1200);
  } catch (error) {
    reportDiagnostic('Database initialization', error);
    throw error;
  }
}

/** Expo Router's route-level boundary uses the same provider-free screen. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <FatalErrorScreen
      hasError
      error={error}
      onRetry={() => {
        void retry();
      }}
      phase="Route render error"
    />
  );
}

function DatabaseBootstrap({ children }: PropsWithChildren) {
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let active = true;

    void prepareDatabaseEncryption()
      .then((result) => {
        markStartupStage(`Database encryption: ${result}`);
        if (active) {
          setPhase('ready');
        }
      })
      .catch((cause: unknown) => {
        if (!active) {
          return;
        }

        const nextError = cause instanceof Error ? cause : new Error(String(cause));
        reportDiagnostic('Database encryption bootstrap', nextError);
        setError(nextError);
        setPhase('error');
      });

    return () => {
      active = false;
    };
  }, []);

  if (phase === 'loading') {
    return null;
  }

  if (phase === 'error') {
    throw error ?? new Error('Database encryption could not be prepared.');
  }

  return (
    <SQLiteProvider
      databaseName={DATABASE_NAME}
      onInit={initializeDatabase}
      onError={(providerError: Error) => {
        reportDiagnostic('Database provider', providerError);
      }}
    >
      {children}
    </SQLiteProvider>
  );
}

export default function RootLayout() {
  return (
    <FatalErrorBoundary>
      <BootWatchdog />
      <DatabaseBootstrap>
        <OnboardingProvider>
          <ThemeProvider>
            <PaperThemeBridge>
              <SessionProvider>
                <NotificationSetup />
                <CalendarReminderRecovery />
                <AgentRuntimeRecovery />
                <SandboxLifecycle />
                <SplashController />
                <HarnessProvider>
                  <RootNavigator />
                </HarnessProvider>
                <StatusBarController />
              </SessionProvider>
            </PaperThemeBridge>
          </ThemeProvider>
        </OnboardingProvider>
      </DatabaseBootstrap>
      <FatalErrorScreen />
    </FatalErrorBoundary>
  );
}

function StatusBarController() {
  const { isLight } = useAppTheme();

  return <StatusBar style={isLight ? 'dark' : 'light'} />;
}

function NotificationSetup() {
  useEffect(() => {
    return scheduleAfterPaint(() => {
      void configureNotifications().catch((error: unknown) => {
        reportDiagnostic('Notification setup', error);
      });
    });
  }, []);

  return null;
}

/**
 * Rebuilds calendar reminder notifications the OS may have dropped while the
 * app was closed. Runs on launch and whenever the app returns to the
 * foreground, without ever prompting for permission.
 */
function CalendarReminderRecovery() {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;

  useEffect(() => {
    if (userId === undefined) {
      return;
    }

    let cancelled = false;
    let running = false;

    const rebuild = async () => {
      if (running) {
        return;
      }

      running = true;

      try {
        const { rebuildCalendarReminders } = await import('@/engine/calendar/calendar-reminders');

        if (cancelled) return;
        await rebuildCalendarReminders(db, userId);
      } catch (error: unknown) {
        if (!cancelled) {
          reportDiagnostic('Calendar reminder rebuild', error);
        }
      } finally {
        running = false;
      }
    };

    const cancelScheduledRebuild = scheduleAfterPaint(() => {
      void rebuild();
    }, 300);

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void rebuild();
      }
    });

    return () => {
      cancelled = true;
      cancelScheduledRebuild();
      subscription.remove();
    };
  }, [db, userId]);

  return null;
}

/**
 * Importing the scheduler registers the Android background task at module scope.
 * That graph is large (orchestrator, hermes, workflows, hybrid recovery). Loading
 * it only after the session path is live keeps a failure there from killing first
 * paint. The effect still recovers interrupted work and keeps the WorkManager
 * worker registered for later app-closed periods.
 */
function AgentRuntimeRecovery() {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id;

  useEffect(() => {
    let cancelled = false;

    const cancelScheduledRecovery = scheduleAfterPaint(() => {
      void (async () => {
        try {
          markStartupStage('Agent recovery import started');
          const { recoverAgentRuntimeOnStartup } = await import(
            '@/engine/agent-runtime/scheduler'
          );
          if (cancelled) return;
          markStartupStage('Agent recovery running');
          await recoverAgentRuntimeOnStartup(db, userId);
          if (!cancelled) {
            markStartupStage('Agent recovery complete');
          }
        } catch (error: unknown) {
          if (!cancelled) {
            reportDiagnostic('Agent recovery', error);
          }
        }
      })();
    }, 600);

    return () => {
      cancelled = true;
      cancelScheduledRecovery();
    };
  }, [db, userId]);

  return null;
}

function SandboxLifecycle() {
  useEffect(() => {
    return () => {
      void (async () => {
        try {
          const { disposePluginPlatform } = await import('@/engine/plugins/platform');
          disposePluginPlatform();
        } catch {
          // The plugin platform may already be gone during shutdown.
        }

        try {
          const { disposeMobileSandboxManager } = await import('@/engine/sandbox/manager');
          await disposeMobileSandboxManager();
        } catch {
          // The service may already be gone during shutdown; cleanup is best effort.
        }
      })();
    };
  }, []);

  return null;
}

function SplashController() {
  const { isLoading } = useSession();
  const { isLoading: onboardingLoading } = useOnboarding();
  const [fontsLoaded, fontsError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (!isLoading && !onboardingLoading && (fontsLoaded || fontsError)) {
      // A stale marker from an older crash is no longer relevant: the app is
      // live now, so remove the report before it hides the real UI.
      clearDiagnosticReport();
      markStartupStage('Session ready');
      SplashScreen.hide();

      // The crash marker is only needed during startup. Removing it from
      // SecureStore can wait until after the first frame is visible.
      return scheduleAfterPaint(() => {
        void clearLaunchMarker();
      }, 500);
    }

    // A provider that never resolves used to leave the native splash up with
    // no explanation. Surface the last completed stage and let the UI render.
    const timeout = setTimeout(() => {
      reportDiagnostic(
        'Startup timed out',
        new Error(`Last completed stage: ${getStartupStage()}`)
      );
      SplashScreen.hide();
    }, 8000);

    return () => clearTimeout(timeout);
  }, [fontsError, fontsLoaded, isLoading, onboardingLoading]);

  return null;
}

function RootNavigator() {
  const { user } = useSession();
  const { completed, isLoading: onboardingLoading } = useOnboarding();
  const { colors } = useAppTheme();

  useEffect(() => {
    markStartupStage('Navigator rendered');
    markUiReady();
  }, []);

  // Keep the native splash up until the persisted flag is known, so an
  // existing user never sees onboarding flash on launch.
  if (onboardingLoading) {
    return null;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Protected guard={completed && Boolean(user)}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>

      <Stack.Protected guard={completed && !user}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-up" />
      </Stack.Protected>

      <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
    </Stack>
  );
}
