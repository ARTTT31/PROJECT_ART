'use client';

import React, { Component, ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';
import Link from 'next/link';
import { translateText } from '@/lib/i18n/translate';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Optional fallback UI; receives the error and a reset function */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  /** Called when an error is caught (for logging) */
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Global Error Boundary — catches render-time errors in child components
 * and displays a friendly fallback UI instead of a blank white screen.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Preserve console output for debugging
    console.error('[ErrorBoundary] Caught error:', error, errorInfo);
    this.props.onError?.(error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError && this.state.error) {
      // Custom fallback provided
      if (this.props.fallback) {
        return this.props.fallback(this.state.error, this.handleReset);
      }

      // Default fallback UI
      return (
        <div
          className="flex min-h-[400px] items-center justify-center p-6"
          style={{ background: 'var(--art-page-bg)' }}
          role="alert"
          aria-live="assertive"
        >
          <div className="w-full max-w-md overflow-hidden rounded-[var(--art-radius-lg)] border border-white/30 bg-[var(--glass-80)] backdrop-blur-[24px] shadow-glass-lg">
            {/* Header */}
            <div className="flex items-center gap-3 border-b border-[var(--hairline)] bg-[var(--danger-soft)] px-6 py-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-apple-widget bg-[color-mix(in_srgb,var(--danger)_18%,transparent)] text-[var(--danger-ink)]">
                <AlertTriangle size={20} aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[var(--ink)]">{translateText('เกิดข้อผิดพลาด', 'Something went wrong')}</h2>
                <p className="text-sm text-[var(--ink-muted)]">{translateText('ระบบไม่สามารถแสดงส่วนนี้ได้', 'This section could not be displayed')}</p>
              </div>
            </div>

            {/* Body */}
            <div className="px-6 py-5">
              <p className="text-sm text-[var(--ink-secondary)]">
                {translateText('เกิดข้อผิดพลาดที่ไม่คาดคิด คุณสามารถลองโหลดใหม่ หรือกลับไปยังหน้าหลัก', 'An unexpected error occurred. Try reloading or return to the dashboard.')}
              </p>
              {process.env.NODE_ENV === 'development' && this.state.error && (
                <pre className="mt-3 max-h-32 overflow-auto rounded-apple-md bg-[var(--surface-chip)] p-3 text-xs text-[var(--danger-ink)]">
                  {this.state.error.message}
                </pre>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center gap-3 border-t border-[var(--hairline)] px-6 py-4">
              <button
                onClick={this.handleReset}
                className="art-primary-button inline-flex items-center gap-2 !rounded-apple-widget text-sm"
              >
                <RotateCcw size={16} aria-hidden="true" />
                {translateText('ลองใหม่', 'Try again')}
              </button>
              <Link
                href="/dashboard"
                className="art-soft-button inline-flex items-center gap-2 !rounded-apple-widget text-sm"
              >
                <Home size={16} aria-hidden="true" />
                {translateText('กลับหน้าหลัก', 'Back to dashboard')}
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
