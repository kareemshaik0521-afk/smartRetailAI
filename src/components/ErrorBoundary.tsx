import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('SmartRetail AI render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-xl border border-red-200 bg-white p-6 shadow-sm space-y-3">
            <h1 className="text-base font-bold text-slate-900">
              SmartRetail AI could not render this view
            </h1>
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 font-mono break-words">
              {this.state.errorMessage}
            </p>
            <p className="text-xs text-slate-600">
              If this site is hosted on GitHub Pages, make sure the repository deploys the built{' '}
              <span className="font-mono">dist/</span> folder via GitHub Actions and points{' '}
              <span className="font-mono">VITE_API_BASE_URL</span> to a running backend server.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
