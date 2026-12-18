import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BackHandler } from 'react-native';

import { recordEarlyStartupError } from '@/platform/observability/early-startup-errors';
import { reportDiagnostic } from '@/platform/observability/diagnostics';
import { describeThrown, redactCrashText } from '@/platform/observability/ui/errorPalette';
import { FatalErrorScreen } from '@/platform/observability/ui/FatalErrorScreen';
import { nextRetryState, type RetryState } from '@/platform/observability/ui/fatalErrorRetry';

type Props = { children: ReactNode };
type State = {
  failed: boolean;
  canRetry: boolean;
  error: unknown;
  componentStack?: string;
};

/**
 * Last line of defence. Its fallback must stay provider-free: this boundary
 * sits above ThemeProvider, so the fallback may not use AppText or app hooks.
 */
export class FatalErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, canRetry: true, error: null };
  private retryState: RetryState = { key: null, at: 0, attempts: 0, canRetry: true };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    // Keep the error in state so the fallback can render it on its FIRST render.
    return { failed: true, error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    const described = describeThrown(error);
    const safeMessage = redactCrashText(described.message);
    const safeStack = described.stack ? redactCrashText(described.stack) : undefined;
    const componentStack = info.componentStack
      ? redactCrashText(info.componentStack)
      : undefined;
    const safeError = new Error(safeMessage);
    if (safeStack) safeError.stack = safeStack;

    // Log before any state/UI work so logcat always has the real error.
    console.error('FatalErrorBoundary caught a render error.', safeError, componentStack);

    // The error screen is already the user-facing alert; do not raise a second one.
    recordEarlyStartupError(safeError, false, componentStack);
    reportDiagnostic('Render error', safeError, componentStack);

    this.retryState = nextRetryState(this.retryState, described, Date.now());
    this.setState({ canRetry: this.retryState.canRetry, componentStack });
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <FatalErrorScreen
          hasError
          error={this.state.error}
          componentStack={this.state.componentStack}
          onRetry={
            this.state.canRetry
              ? () =>
                  this.setState({
                    failed: false,
                    error: null,
                    componentStack: undefined,
                  })
              : undefined
          }
          onClose={
            this.state.canRetry
              ? undefined
              : () => {
                  try {
                    BackHandler.exitApp();
                  } catch {
                    // iOS has no programmatic exit; the button is still the only action.
                  }
                }
          }
        />
      );
    }

    return this.props.children;
  }
}
