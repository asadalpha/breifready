import { Component, type ErrorInfo, type ReactNode } from 'react';
import { clearLocalDraft } from '../utils/storage';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('BriefReady UI error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#0a0a0a] p-6 text-zinc-100">
          <div className="w-full max-w-md rounded-xl border border-white/15 bg-zinc-950 p-6">
            <div className="text-xs font-medium uppercase tracking-[0.18em] text-orange-400">
              Workspace Error
            </div>
            <p className="mt-3 text-sm leading-relaxed text-zinc-300">{this.state.message}</p>
            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-950 hover:bg-zinc-200"
              >
                Reload
              </button>
              <button
                type="button"
                onClick={() => {
                  clearLocalDraft();
                  window.location.href = '/';
                }}
                className="rounded-md border border-white/15 px-3.5 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.06]"
              >
                Reset local draft
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
