import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { t } from '../../constants/i18n';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import { LanguageCode } from '../../types/models';

interface ErrorBoundaryState {
  hasError: boolean;
  error: unknown;
}

function getStoredLanguage(): LanguageCode {
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem('greenfest_language') === 'bn') {
      return 'bn';
    }
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { hasError: true, error };
  }

  override componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const lang = getStoredLanguage();
    const friendlyMessage = formatFriendlyFirestoreError(this.state.error, lang);

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {t(lang, 'errorBoundaryTitle')}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {friendlyMessage}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, error: null })}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              {t(lang, 'errorBoundaryRecover')}
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {t(lang, 'errorBoundaryReload')}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
