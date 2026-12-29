import { Component, type ErrorInfo, type ReactNode } from 'react';
import { splashReady } from '@/lib/splash';
import RouteErrorFallback from '@/components/RouteErrorFallback';
import { applyWebAppUpdate } from '@/lib/pwaUpdates';
import { reportError } from '@/lib/analytics';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Catches runtime errors in lazy-loaded routes and shows a recoverable screen
 * instead of a blank white page (common on mobile when a chunk throws).
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    splashReady(); // the message must not stay behind the launch screen
    reportError(error, (errorInfo.componentStack || '').trim().split('\n')[0]?.trim().slice(0, 120));
    console.error('[ErrorBoundary] Caught runtime error:', {
      message: error.message,
      stack: error.stack?.split('\n').slice(0, 5).join('\n'),
      componentStack: errorInfo.componentStack?.split('\n').slice(0, 5).join('\n'),
    });
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <RouteErrorFallback
          error={this.state.error}
          onRetry={() => {
            applyWebAppUpdate();
          }}
        />
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
