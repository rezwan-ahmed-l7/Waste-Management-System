import React from 'react';
import { Clock, ExternalLink, X } from 'lucide-react';
import { getCategoryLabel, getRoleLabel } from '../../constants/i18n';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { Contribution, LanguageCode, Station, University } from '../../types/models';
import { cleanDisplayText } from '../../utils/display';
import {
  getClaimedWeight,
  getVerifiedCategory,
  normalizeContributionStatus,
  timestampToMillis,
} from '../../utils/workflow';
import { StatusLabel } from './DataStates';

interface ContributionDetailModalProps {
  contribution: Contribution | null;
  stations: Station[];
  universities?: University[];
  onClose: () => void;
}

function formatTs(ts?: { toDate?: () => Date; seconds?: number } | null): string {
  const ms = timestampToMillis(ts);
  if (!ms) return '—';
  return new Date(ms).toLocaleString();
}

function displayTimelineRole(lang: LanguageCode, actorRole: string): string {
  const normalized = actorRole.trim().toLowerCase().replace(/\s+/g, '_');
  if (normalized === 'super_admin' || normalized === 'admin') return getRoleLabel(lang, 'admin');
  if (normalized === 'volunteer' || normalized === 'waste_manager') {
    return getRoleLabel(lang, 'volunteer');
  }
  if (normalized === 'participant') return getRoleLabel(lang, 'participant');
  return actorRole;
}

export const ContributionDetailModal: React.FC<ContributionDetailModalProps> = ({
  contribution,
  stations,
  universities = [],
  onClose,
}) => {
  const { language, t } = useThemeLanguage();
  if (!contribution) return null;

  const status = normalizeContributionStatus(contribution);
  const rawStationName =
    stations.find((s) => s.id === contribution.station_id)?.name || contribution.station_id;
  const stationName = cleanDisplayText(rawStationName);
  const uniName = cleanDisplayText(
    universities.find((u) => u.id === contribution.university_id)?.short_name ||
      contribution.university_id.toUpperCase()
  );
  const claimedWeight = getClaimedWeight(contribution);
  const verifiedCat = getVerifiedCategory(contribution);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contrib-detail-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl neo-card shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-6 py-4 border-b border-emerald-900/10 dark:border-emerald-400/10 bg-white/95 dark:bg-[#15231b]/95 backdrop-blur-xs">
          <div className="min-w-0">
            <h3
              id="contrib-detail-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
            >
              {t('contribDetailTitle', { id: contribution.id })}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('submittedAtLabel', { ts: formatTs(contribution.submitted_at) })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="neo-inset rounded-xl p-3.5 space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('currentWorkflowStatus')}
              </p>
              <div>
                <StatusLabel status={status} />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
                {t('pointsAwardedLabel')}:{' '}
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {contribution.points_awarded || 0} {t('ptsUnit')}
                </span>
              </p>
            </div>

            <div className="neo-inset rounded-xl p-3.5 space-y-1">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('participantCampusLabel')}
              </p>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {cleanDisplayText(contribution.participant_name_snapshot)}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {uniName}
                {contribution.department ? ` · ${contribution.department}` : ''}
                {contribution.team_id ? ` · ${contribution.team_id}` : ''}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="neo-surface rounded-xl p-3">
              <p className="text-slate-500 dark:text-slate-400">{t('claimedCategory')}</p>
              <p className="font-semibold mt-0.5">
                {getCategoryLabel(language, contribution.waste_category)}
              </p>
            </div>
            <div className="neo-surface rounded-xl p-3">
              <p className="text-slate-500 dark:text-slate-400">{t('verifiedCategory')}</p>
              <p className="font-semibold mt-0.5">{getCategoryLabel(language, verifiedCat)}</p>
            </div>
            <div className="neo-surface rounded-xl p-3">
              <p className="text-slate-500 dark:text-slate-400">{t('claimedWeight')}</p>
              <p className="font-mono font-semibold mt-0.5">
                {claimedWeight.toFixed(2)} {t('kgUnit')}
              </p>
            </div>
            <div className="neo-surface rounded-xl p-3">
              <p className="text-slate-500 dark:text-slate-400">{t('verifiedWeight')}</p>
              <p className="font-mono font-semibold mt-0.5">
                {contribution.verified_weight
                  ? `${contribution.verified_weight.toFixed(2)} ${t('kgUnit')}`
                  : '—'}
              </p>
            </div>
          </div>

          <div className="neo-surface rounded-xl p-4 space-y-2 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400">{t('stationLabel')}: </span>
              <span className="font-medium text-slate-900 dark:text-slate-100">{stationName}</span>
            </div>
            {contribution.description && (
              <div>
                <span className="text-slate-500 dark:text-slate-400">
                  {t('participantNotesLabel')}:{' '}
                </span>
                <span className="text-slate-700 dark:text-slate-300">
                  {cleanDisplayText(contribution.description)}
                </span>
              </div>
            )}
            {contribution.evidence_url && (
              <div>
                <a
                  href={contribution.evidence_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium hover:underline"
                >
                  {t('viewEvidence')}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="neo-surface rounded-xl p-3.5 space-y-1">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {t('stage1VolunteerTitle')}
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                {t('verifierLabel')}:{' '}
                {cleanDisplayText(
                  contribution.verified_by_name || contribution.verified_by || ''
                ) || t('pendingAssignment')}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                {t('timestampLabel')}: {formatTs(contribution.verified_at)}
              </p>
              {contribution.verification_notes && (
                <p className="text-slate-700 dark:text-slate-300 pt-1">
                  {t('notesLabel')}: {cleanDisplayText(contribution.verification_notes)}
                </p>
              )}
            </div>

            <div className="neo-surface rounded-xl p-3.5 space-y-1">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                {t('stage2AdminTitle')}
              </p>
              {contribution.approved_by ? (
                <>
                  <p className="text-emerald-700 dark:text-emerald-400">
                    {t('approvedByLabel', {
                      name: cleanDisplayText(
                        contribution.approved_by_name || contribution.approved_by
                      ),
                    })}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    {t('timestampLabel')}: {formatTs(contribution.approved_at)}
                  </p>
                </>
              ) : contribution.rejected_by ? (
                <>
                  <p className="text-rose-700 dark:text-rose-400">
                    {t('rejectedByLabel', {
                      name: cleanDisplayText(
                        contribution.rejected_by_name || contribution.rejected_by
                      ),
                    })}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    {t('timestampLabel')}: {formatTs(contribution.rejected_at)}
                  </p>
                </>
              ) : contribution.returned_by ? (
                <>
                  <p className="text-amber-700 dark:text-amber-400">
                    {t('returnedByLabel', {
                      name: cleanDisplayText(
                        contribution.returned_by_name || contribution.returned_by
                      ),
                    })}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    {t('timestampLabel')}: {formatTs(contribution.returned_at)}
                  </p>
                </>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">{t('awaitingAdminDecision')}</p>
              )}
              {(contribution.rejection_reason || contribution.return_reason) && (
                <p className="text-rose-700 dark:text-rose-300 pt-1">
                  {t('reasonLabel')}:{' '}
                  {cleanDisplayText(contribution.rejection_reason || contribution.return_reason)}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('completeActionHistory')}
            </h4>
            {!contribution.action_history || contribution.action_history.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('noTimelineEvents')}</p>
            ) : (
              <ol className="space-y-2">
                {contribution.action_history.map((ev, idx) => (
                  <li
                    key={`${ev.timestamp_iso}_${idx}`}
                    className="neo-inset rounded-xl p-3 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {displayTimelineRole(language, ev.actor_role)}:{' '}
                        {cleanDisplayText(ev.actor_name)}
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-500 font-mono">
                        <Clock className="w-3 h-3" />
                        {new Date(ev.timestamp_iso).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
                      <span>
                        {t('actionLabel')}: {ev.action.replace(/_/g, ' ')}
                      </span>
                      {typeof ev.verified_weight === 'number' && ev.verified_weight > 0 && (
                        <span className="font-mono">
                          {ev.verified_weight} {t('kgUnit')}
                        </span>
                      )}
                      {ev.waste_category && (
                        <span>{getCategoryLabel(language, ev.waste_category)}</span>
                      )}
                      {typeof ev.points_awarded === 'number' && ev.points_awarded > 0 && (
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                          +{ev.points_awarded} {t('ptsUnit')}
                        </span>
                      )}
                    </div>
                    {ev.note && (
                      <p className="text-slate-600 dark:text-slate-400 italic">
                        &ldquo;{cleanDisplayText(ev.note)}&rdquo;
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
