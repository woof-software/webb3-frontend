import { Component, ReactNode } from 'react';

import { ErrorBoundaryIcon } from '@components/Icons/ErrorBoundary';
import { useThemeManager } from '@hooks/useThemeManager';

type Props = {
  children: ReactNode;
};

type State = {
  hasError: boolean;
};

const ErrorFallback = () => {
  const { theme } = useThemeManager();

  return (
    <main className={`theme theme--${theme.toLowerCase()} error-boundary`} role="alert">
      <div className="error-boundary-content">
        <ErrorBoundaryIcon className="error-boundary-icon" />
        <h4>Something went wrong</h4>
        <p>Please reload the page or try again later.</p>
        <button className={'button'} onClick={() => window.location.reload()}>
          Reload page
        </button>
      </div>
    </main>
  );
};

/**
 * Replaces the whole app with a fallback when a render throws. Reporting is not done here: React passes every
 * caught error to `onCaughtError`, which `sentryRootOptions` sends to Sentry and which logs to the console.
 */
class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return <ErrorFallback />;
  }
}

export default ErrorBoundary;
