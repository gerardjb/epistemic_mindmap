import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Copy, RotateCcw } from 'lucide-react';

export type ErrorBoundaryProps = {
  children: ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
  message: string;
  copied: boolean;
};

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    copied: false,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
      copied: false,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Epistemic Atlas] Uncaught UI error:', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '', copied: false });
  };

  private handleCopyDetails = () => {
    const payload = JSON.stringify(
      {
        app: 'Epistemic Atlas',
        error: this.state.message,
        origin: typeof window !== 'undefined' ? window.location.origin : 'unknown',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
        timestamp: new Date().toISOString(),
      },
      null,
      2,
    );
    void navigator.clipboard?.writeText(payload).then(() => {
      this.setState({ copied: true });
    });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-200 bg-white p-6 shadow-lg dark:border-rose-500/30 dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold">Epistemic Atlas encountered an error</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Your local IndexedDB profiles and progress remain intact.
              </p>
            </div>
          </div>

          <pre className="max-h-32 overflow-auto rounded-lg bg-slate-100 p-3 font-mono text-xs text-rose-700 dark:bg-slate-950 dark:text-rose-300">
            {this.state.message}
          </pre>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={this.handleCopyDetails}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <Copy className="h-3.5 w-3.5" />
              {this.state.copied ? 'Copied' : 'Copy Error Info'}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Try Recovering
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-400"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reload App
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
