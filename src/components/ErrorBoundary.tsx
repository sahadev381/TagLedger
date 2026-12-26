import React from 'react';
import {AlertTriangle, RefreshCw} from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<{children: React.ReactNode}, State> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: '', isQuota: false};
  }

  static getDerivedStateFromError(error: Error): State {
    const raw = error?.message || 'Unexpected error occurred.';
    const isQuota = raw.toLowerCase().includes('quota exceeded');
    let readable = raw;
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.error) {
        readable = `${parsed.operationType || 'operation'} on ${parsed.path || 'database'}: ${parsed.error}`;
      }
    } catch {
      // keep raw message
    }
    return {hasError: true, message: readable, isQuota};
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-surface border border-line rounded-xl p-8">
          <div className="flex items-center gap-3 text-alert mb-3">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h1 className="text-lg font-semibold text-ink">Workspace Error</h1>
          </div>
          <p className="text-sm text-ink-muted leading-relaxed mb-4">
            {this.state.message}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-ink text-white rounded-lg hover:bg-ink/90 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Reload App
            </button>
          </div>
        </div>
      </div>
    );
  }
}
