import React from 'react';
import { AlertTriangle, Copy, Home, RefreshCw, ShieldAlert } from 'lucide-react';
import { AppError, normalizeUnknownError } from '../../lib/errors/appError';

interface BoundaryProps {
  children: React.ReactNode;
  featureName?: string;
  onReset?: () => void;
  onGoHome?: () => void;
}

interface BoundaryState {
  error: AppError | null;
}

/**
 * Application-wide React Error Boundary preventing unhandled UI exceptions from leaving a blank page.
 */
export class RootErrorBoundary extends React.Component<BoundaryProps, BoundaryState> {
  constructor(props: BoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(rawError: unknown): BoundaryState {
    return { error: normalizeUnknownError(rawError, 'An unexpected interface error occurred.') };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[RootErrorBoundary] Uncaught UI exception:', error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.error) {
      return this.props.children;
    }
    const err = this.state.error;
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="min-h-screen bg-[#EDF1F5] text-[#0A1128] flex items-center justify-center p-4"
      >
        <div className="max-w-lg w-full bg-[#FFFFFF] border border-[#DCE3EC] rounded-xl shadow-sm p-8 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-lg bg-[#E0E8FF] border border-[#0145F2]/20 text-[#0145F2] flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-extrabold tracking-tight">Something went wrong</h1>
            <p className="text-sm text-[#5A657D] leading-relaxed">
              {err.message || 'Flipverse encountered an unexpected rendering error. Your saved work remains safe.'}
            </p>
            {err.requestId && (
              <p className="text-xs font-mono text-[#5A657D] pt-1">Reference ID: {err.requestId}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-white text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0145F2] focus:ring-offset-2"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload Application
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = '/';
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] hover:bg-[#EDF1F5] text-[#0A1128] text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0145F2]"
            >
              <Home className="w-3.5 h-3.5" />
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}

/**
 * Isolated Feature Error Boundary so failures in one workspace view preserve outer navigation and allow retry.
 */
export class FeatureErrorBoundary extends React.Component<BoundaryProps, BoundaryState> {
  constructor(props: BoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(rawError: unknown): BoundaryState {
    return { error: normalizeUnknownError(rawError, 'Failed to render this section.') };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error(`[FeatureErrorBoundary:${this.props.featureName || 'panel'}]`, error, info.componentStack);
  }

  handleRetry = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  handleCopyRef = async () => {
    const refText = this.state.error?.requestId || this.state.error?.code || 'ERR_PANEL';
    try {
      await navigator.clipboard.writeText(refText);
    } catch {
      // Ignore clipboard denials in non-secure test contexts
    }
  };

  render() {
    if (!this.state.error) {
      return this.props.children;
    }
    const err = this.state.error;
    return (
      <div role="alert" aria-live="polite" className="max-w-2xl mx-auto my-10 px-4">
        <div className="bg-[#FFFFFF] border border-[#DCE3EC] rounded-xl p-6 sm:p-8 space-y-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1 flex-1">
              <h2 className="text-base font-bold text-[#0A1128]">
                {this.props.featureName ? `${this.props.featureName} could not be displayed` : 'Section unavailable'}
              </h2>
              <p className="text-sm text-[#5A657D]">{err.message}</p>
              {err.requestId && (
                <button
                  type="button"
                  onClick={this.handleCopyRef}
                  className="inline-flex items-center gap-1 text-xs font-mono text-[#0145F2] hover:underline pt-1"
                >
                  <Copy className="w-3 h-3" />
                  Copy reference ID ({err.requestId})
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-white text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#0145F2]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try Again
            </button>
            {this.props.onGoHome && (
              <button
                type="button"
                onClick={this.props.onGoHome}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] hover:bg-[#EDF1F5] text-[#0A1128] text-xs font-semibold transition"
              >
                Return to Library
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
