import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BackHandler } from 'react-native';

import { recordEarlyStartupError } from '@/platform/observability/early-startup-errors';
import { reportDiagnostic } from '@/platform/observability/diagnostics';

import { FatalErrorScreen } from '@/platform/observability/ui/FatalErrorScreen';
import { redactCrashText } from '@/platform/observability/ui/errorPalette';
import { nextRetryState, type RetryState } from '@/platform/observability/ui/fatalErrorRetry';

type Props = { children: ReactNode };
type State = { failed: boolean; canRetry: boolean };

/**
 * Last line of defence. Its fallback must stay provider-free: this boundary
 * sits above ThemeProvider, so the fallback may not use AppText or app hooks.
 */
export class FatalErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, canRetry: true };
  private retryState: RetryState = { key: null, at: 0, attempts: 0, canRetry: true };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const safeError = new Error(redactCrashText(error.message));
    if (error.stack) safeError.stack = redactCrashText(error.stack);
    const componentStack = info.componentStack
      ? redactCrashText(info.componentStack)
      : undefined;

    console.error('FatalErrorBoundary caught a render error.', safeError, componentStack);
    // The error screen is already the user-facing alert; do not raise a second one.
    recordEarlyStartupError(safeError, false, componentStack);
    reportDiagnostic('Render error', safeError, componentStack);

    this.retryState = nextRetryState(this.retryState, error, Date.now());
    this.setState({ canRetry: this.retryState.canRetry });
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <FatalErrorScreen
          onRetry={this.state.canRetry ? () => this.setState({ failed: false }) : undefined}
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
