import { Component, type ErrorInfo, type ReactNode } from 'react';

import { recordEarlyStartupError } from '@/platform/observability/early-startup-errors';
import { reportDiagnostic } from '@/platform/observability/diagnostics';

import { FatalErrorScreen } from '@/platform/observability/ui/FatalErrorScreen';

type Props = { children: ReactNode };
type State = { failed: boolean };

/**
 * Last line of defence. Its fallback must stay provider-free: this boundary
 * sits above ThemeProvider, so the fallback may not use AppText or app hooks.
 */
export class FatalErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('FatalErrorBoundary caught a render error.', error, info.componentStack);
    // The error screen is already the user-facing alert; do not raise a second one.
    recordEarlyStartupError(error, false, info.componentStack ?? undefined);
    reportDiagnostic('Render error', error, info.componentStack ?? undefined);
  }

  render(): ReactNode {
    if (this.state.failed) {
      return <FatalErrorScreen onRetry={() => this.setState({ failed: false })} />;
    }

    return this.props.children;
  }
}
