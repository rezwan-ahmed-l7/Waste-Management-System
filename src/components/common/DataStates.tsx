import React from 'react';
import { AlertCircle, CheckCircle2, Database, Info } from 'lucide-react';
import { getStatusLabel } from '../../constants/i18n';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { ContributionStatus } from '../../types/models';

export const StatusLabel: React.FC<{
  status: string;
}> = ({ status }) => {
  const { language } = useThemeLanguage();
  const s = status.toLowerCase() as ContributionStatus | string;
  const tone =
    s === 'verified' ||
    s === 'approved' ||
    s === 'fulfilled' ||
    s === 'completed' ||
    s === 'active' ||
    s === 'resolved' ||
    s === 'closed' ||
    s === 'present' ||
    s === 'published' ||
    s === 'operational' ||
    s === 'checked_in'
      ? 'text-emerald-700 dark:text-emerald-400'
      : s === 'pending' ||
        s === 'pending_volunteer_verification' ||
        s === 'pending_admin_review' ||
        s === 'returned_for_reverification' ||
        s === 'assigned' ||
        s === 'open' ||
        s === 'reopened' ||
        s === 'late' ||
        s === 'busy' ||
        s === 'in_progress' ||
        s === 'investigating' ||
        s === 'scheduled' ||
        s === 'maintenance' ||
        s === 'under_maintenance' ||
        s === 'flagged' ||
        s === 'submitted' ||
        s === 'verified_by_cleaner' ||
        s === 'deferred' ||
        s === 'pending_verification'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-rose-700 dark:text-rose-400';

  const displayLabel = getStatusLabel(language, s);

  return <span className={`text-xs font-semibold ${tone}`}>{displayLabel}</span>;
};

/**
 * Preserved export signature for internal backwards compatibility;
 * renders nothing so internal dataset classifications remain invisible in UI.
 */
export const DemoIndicator: React.FC<{
  isDemo?: boolean;
  label?: string;
}> = () => null;

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="space-y-2.5 animate-pulse">
    {Array.from({ length: rows }).map((_, i) => (
      <div
        key={i}
        className="h-10 rounded-xl bg-emerald-900/10 dark:bg-emerald-400/10 w-full"
      />
    ))}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="neo-card rounded-2xl p-8 text-center space-y-3">
    <Database className="w-7 h-7 mx-auto text-emerald-700/60 dark:text-emerald-400/60" />
    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h4>
    <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-2 inline-flex items-center px-4 py-2 text-sm font-medium rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 transition-colors"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const InlineFeedback: React.FC<{
  type: 'error' | 'success' | 'info';
  message: string | null;
  onDismiss?: () => void;
}> = ({ type, message, onDismiss }) => {
  const { t } = useThemeLanguage();
  if (!message) return null;
  const styles =
    type === 'error'
      ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300'
      : type === 'success'
      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
      : 'border-emerald-900/15 dark:border-emerald-400/15 bg-white dark:bg-[#122018] text-slate-800 dark:text-slate-200';

  const Icon = type === 'error' ? AlertCircle : type === 'success' ? CheckCircle2 : Info;

  return (
    <div
      className={`flex items-start justify-between gap-3 border rounded-xl px-4 py-3 text-sm ${styles}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-medium underline shrink-0"
        >
          {t('dismiss')}
        </button>
      )}
    </div>
  );
};
