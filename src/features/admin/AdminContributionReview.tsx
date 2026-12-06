import React, { useMemo, useState } from 'react';
import {
  calculateContributionPoints,
  DEFAULT_POINTS_PER_KG,
  WASTE_CATEGORIES,
} from '../../constants/points';
import { getCategoryLabel, getStatusLabel } from '../../constants/i18n';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  recoverContribution,
  reviewContributionBySuperAdmin,
  softDeleteContribution,
} from '../../services/firestore/contributionsService';
import { Contribution, WasteCategory } from '../../types/models';
import { cleanDisplayText } from '../../utils/display';
import { downloadCsv } from '../../utils/exportCsv';
import {
  getClaimedWeight,
  getVerifiedCategory,
  isApprovedContribution,
  isPendingAdminReview,
  isPendingVolunteerQueue,
  isRejectedContribution,
  normalizeContributionStatus,
  timestampToMillis,
} from '../../utils/workflow';
import { ConfirmActionModal } from '../../components/common/ConfirmActionModal';
import { ContributionDetailModal } from '../../components/common/ContributionDetailModal';
import {
  EmptyState,
  InlineFeedback,
  StatusLabel,
} from '../../components/common/DataStates';
import { SearchableSelect } from '../../components/common/SearchableSelect';

interface AdminContributionReviewProps {
  contributions: Contribution[];
  includeDeleted: boolean;
  onToggleIncludeDeleted: (next: boolean) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminContributionReview: React.FC<AdminContributionReviewProps> = ({
  contributions,
  includeDeleted,
  onToggleIncludeDeleted,
  onSuccess,
  onError,
}) => {
  const { profile, stations, universities, systemConfig } = useAuth();
  const { language } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [statusFilter, setStatusFilter] = useState<string>('pending_admin_review');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [detailTarget, setDetailTarget] = useState<Contribution | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Contribution | null>(null);

  // Review modal state
  const [reviewTarget, setReviewTarget] = useState<Contribution | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject' | 'return'>('approve');
  const [overrideWeight, setOverrideWeight] = useState('');
  const [overrideCat, setOverrideCat] = useState<WasteCategory>('Plastic');
  const [reviewNotes, setReviewNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const queueCounts = useMemo(() => {
    const active = contributions.filter((c) => !c.is_deleted);
    return {
      pendingAdmin: active.filter((c) => isPendingAdminReview(c)).length,
      returned: active.filter((c) => normalizeContributionStatus(c) === 'returned_for_reverification')
        .length,
      pendingVolunteer: active.filter((c) => isPendingVolunteerQueue(c)).length,
      approved: active.filter((c) => isApprovedContribution(c)).length,
      rejected: active.filter((c) => isRejectedContribution(c)).length,
    };
  }, [contributions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contributions.filter((c) => {
      const st = normalizeContributionStatus(c);
      if (statusFilter === 'rejected') {
        if (!isRejectedContribution(c)) return false;
      } else if (statusFilter !== 'all' && st !== statusFilter) {
        return false;
      }
      if (catFilter !== 'all' && getVerifiedCategory(c) !== catFilter) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        cleanDisplayText(c.participant_name_snapshot).toLowerCase().includes(q) ||
        c.station_id.toLowerCase().includes(q) ||
        cleanDisplayText(c.verified_by_name || '').toLowerCase().includes(q)
      );
    });
  }, [contributions, statusFilter, catFilter, search]);

  const statusOptions = useMemo(
    () => [
      { value: 'pending_admin_review', label: getStatusLabel(language, 'pending_admin_review') },
      {
        value: 'returned_for_reverification',
        label: getStatusLabel(language, 'returned_for_reverification'),
      },
      {
        value: 'pending_volunteer_verification',
        label: getStatusLabel(language, 'pending_volunteer_verification'),
      },
      { value: 'approved', label: getStatusLabel(language, 'approved') },
      {
        value: 'rejected',
        label: tr('Rejected (Volunteer / Admin)', 'প্রত্যাখ্যাত (স্বেচ্ছাসেবক / অ্যাডমিন)'),
      },
      { value: 'all', label: tr('All Statuses', 'সব অবস্থা') },
    ],
    [language]
  );

  const categoryOptions = useMemo(
    () => [
      { value: 'all', label: tr('All Categories', 'সব ধরন') },
      ...WASTE_CATEGORIES.map((c) => ({ value: c, label: getCategoryLabel(language, c) })),
    ],
    [language]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const openReviewModal = (c: Contribution, initialDecision: 'approve' | 'reject' | 'return') => {
    setReviewTarget(c);
    setDecision(initialDecision);
    const baseWeight = c.verified_weight > 0 ? c.verified_weight : getClaimedWeight(c);
    setOverrideWeight(String(baseWeight));
    setOverrideCat(getVerifiedCategory(c));
    setReviewNotes('');
    setModalError(null);
  };

  const previewPoints = useMemo(() => {
    if (!reviewTarget || decision !== 'approve') return 0;
    const weight = parseFloat(overrideWeight);
    if (!Number.isFinite(weight) || weight <= 0) return 0;
    return calculateContributionPoints(
      weight,
      overrideCat,
      systemConfig?.points_per_kg ?? DEFAULT_POINTS_PER_KG,
      systemConfig?.rounding_mode ?? 'round'
    );
  }, [reviewTarget, decision, overrideWeight, overrideCat, systemConfig]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget || busy) return;
    setModalError(null);

    if ((decision === 'reject' || decision === 'return') && reviewNotes.trim().length < 3) {
      setModalError(
        decision === 'reject'
          ? tr(
              'Please enter a rejection reason (at least 3 characters).',
              'অনুগ্রহ করে প্রত্যাখ্যানের কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
            )
          : tr(
              'Please enter a return reason (at least 3 characters).',
              'অনুগ্রহ করে ফেরত পাঠানোর কারণ লিখুন (কমপক্ষে ৩ অক্ষর)।'
            )
      );
      return;
    }

    const parsedWeight = parseFloat(overrideWeight);
    if (decision === 'approve' && (!Number.isFinite(parsedWeight) || parsedWeight <= 0)) {
      setModalError(
        tr(
          'Verified weight must be greater than 0 kg for final approval.',
          'চূড়ান্ত অনুমোদনের জন্য যাচাইকৃত ওজন ০ কেজির বেশি হতে হবে।'
        )
      );
      return;
    }

    setBusy(true);
    try {
      const res = await reviewContributionBySuperAdmin({
        contributionId: reviewTarget.id,
        decision,
        notes: reviewNotes.trim() || undefined,
        reviewerName: cleanDisplayText(profile?.full_name) || tr('Admin', 'অ্যাডমিন'),
        verifiedWeightOverrideKg: decision === 'approve' ? parsedWeight : undefined,
        verifiedCategoryOverride: decision === 'approve' ? overrideCat : undefined,
      });
      onSuccess(
        decision === 'approve'
          ? tr(
              `Contribution ${reviewTarget.id} approved (+${res.pointsAwarded} pts credited to ledger & leaderboard).`,
              `জমাদান ${reviewTarget.id} অনুমোদিত হয়েছে (+${res.pointsAwarded} পয়েন্ট লেজার ও লিডারবোর্ডে যুক্ত হয়েছে)।`
            )
          : tr(
              `Contribution ${reviewTarget.id} updated to ${getStatusLabel(language, res.statusAfter || decision)}.`,
              `জমাদান ${reviewTarget.id} আপডেট হয়েছে: ${getStatusLabel(language, res.statusAfter || decision)}।`
            )
      );
      setReviewTarget(null);
    } catch (err) {
      const msg = formatFriendlyFirestoreError(err, language);
      setModalError(msg);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSoftDelete = async () => {
    if (!deleteTarget || busy) return;
    setBusy(true);
    try {
      await softDeleteContribution(deleteTarget.id, 'Soft-deleted by Admin');
      onSuccess(
        tr(
          `Moved contribution ${deleteTarget.id} to Recycle Bin.`,
          `জমাদান ${deleteTarget.id} রিসাইকেল বিনে সরানো হয়েছে।`
        )
      );
      setDeleteTarget(null);
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Queue KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => {
            setStatusFilter('pending_admin_review');
            setPage(1);
          }}
          className="text-left neo-card rounded-2xl p-4 hover:-translate-y-0.5 transition-transform"
        >
          <p className="text-xs text-slate-500">
            {tr('Pending Admin Review', 'অ্যাডমিন পর্যালোচনার অপেক্ষায়')}
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {queueCounts.pendingAdmin}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setStatusFilter('returned_for_reverification');
            setPage(1);
          }}
          className="text-left neo-card rounded-2xl p-4 hover:-translate-y-0.5 transition-transform"
        >
          <p className="text-xs text-slate-500">{tr('Returned', 'ফেরত পাঠানো')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">{queueCounts.returned}</p>
        </button>
        <button
          type="button"
          onClick={() => {
            setStatusFilter('pending_volunteer_verification');
            setPage(1);
          }}
          className="text-left neo-card rounded-2xl p-4 hover:-translate-y-0.5 transition-transform"
        >
          <p className="text-xs text-slate-500">
            {tr('At Volunteer Stage', 'স্বেচ্ছাসেবক ধাপে')}
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">
            {queueCounts.pendingVolunteer}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setStatusFilter('approved');
            setPage(1);
          }}
          className="text-left neo-card rounded-2xl p-4 hover:-translate-y-0.5 transition-transform"
        >
          <p className="text-xs text-slate-500">{tr('Approved', 'অনুমোদিত')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {queueCounts.approved}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setStatusFilter('rejected');
            setPage(1);
          }}
          className="text-left neo-card rounded-2xl p-4 hover:-translate-y-0.5 transition-transform"
        >
          <p className="text-xs text-slate-500">{tr('Rejected', 'প্রত্যাখ্যাত')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 mt-1">
            {queueCounts.rejected}
          </p>
        </button>
      </div>

      {/* Filters Bar */}
      <div className="neo-surface rounded-2xl p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3 flex-1">
          <div className="min-w-[210px] flex-1">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {tr('Search Contributions', 'জমাদান খুঁজুন')}
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={tr(
                'ID, participant, volunteer, station...',
                'আইডি, অংশগ্রহণকারী, স্বেচ্ছাসেবক, স্টেশন...'
              )}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="w-56">
            <SearchableSelect
              label={tr('Status', 'অবস্থা')}
              value={statusFilter}
              onChange={(v) => {
                setStatusFilter(v);
                setPage(1);
              }}
              options={statusOptions}
            />
          </div>
          <div className="w-44">
            <SearchableSelect
              label={tr('Category', 'ধরন')}
              value={catFilter}
              onChange={(v) => {
                setCatFilter(v);
                setPage(1);
              }}
              options={categoryOptions}
            />
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 pb-2">
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => onToggleIncludeDeleted(e.target.checked)}
            />
            {tr('Show Soft-Deleted', 'আর্কাইভকৃত দেখান')}
          </label>
        </div>

        <button
          type="button"
          onClick={() =>
            downloadCsv(
              'greenfest_contributions',
              [
                'ID',
                'Participant',
                'University',
                'Station',
                'Category',
                'Claimed Kg',
                'Verified Kg',
                'Volunteer Verifier',
                'Points',
                'Status',
              ],
              filtered.map((c) => [
                c.id,
                cleanDisplayText(c.participant_name_snapshot),
                c.university_id,
                c.station_id,
                getVerifiedCategory(c),
                getClaimedWeight(c),
                c.verified_weight,
                cleanDisplayText(c.verified_by_name || c.verified_by || ''),
                c.points_awarded,
                normalizeContributionStatus(c),
              ])
            )
          }
          className="px-3.5 py-2 text-xs font-semibold rounded-xl neo-btn-secondary whitespace-nowrap"
        >
          {tr('Export CSV', 'CSV ডাউনলোড')} ({filtered.length})
        </button>
      </div>

      {/* Table */}
      {pageItems.length === 0 ? (
        <EmptyState
          title={tr('No Contributions Match Filters', 'ফিল্টারের সাথে কোনো জমাদান মেলেনি')}
          description={tr(
            'Try switching the status filter to All Statuses or adjusting your search query.',
            'অবস্থার ফিল্টার পরিবর্তন করুন বা অনুসন্ধানের শব্দ পরিবর্তন করে দেখুন।'
          )}
        />
      ) : (
        <div className="neo-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-emerald-900/10 dark:border-emerald-400/10 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">
                    {tr('Submission & Participant', 'জমাদান ও অংশগ্রহণকারী')}
                  </th>
                  <th className="py-3 px-4 font-medium">
                    {tr('Station & Category', 'স্টেশন ও ধরন')}
                  </th>
                  <th className="py-3 px-4 font-medium text-right">
                    {tr('Claimed / Verified', 'দাবিকৃত / যাচাইকৃত')}
                  </th>
                  <th className="py-3 px-4 font-medium">
                    {tr('Stage 1 Volunteer', 'ধাপ ১ স্বেচ্ছাসেবক')}
                  </th>
                  <th className="py-3 px-4 font-medium">{tr('Status', 'অবস্থা')}</th>
                  <th className="py-3 px-4 font-medium text-right">{tr('Points', 'পয়েন্ট')}</th>
                  <th className="py-3 px-4 font-medium text-right">{tr('Actions', 'কার্যক্রম')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                {pageItems.map((c) => {
                  const st = normalizeContributionStatus(c);
                  const canReview =
                    !c.is_deleted &&
                    st !== 'approved' &&
                    (st === 'pending_admin_review' ||
                      st === 'returned_for_reverification' ||
                      st === 'pending_volunteer_verification');
                  const stationName = cleanDisplayText(
                    stations.find((s) => s.id === c.station_id)?.code || c.station_id
                  );
                  const verifiedAtMs = timestampToMillis(c.verified_at);

                  return (
                    <tr key={c.id} className={c.is_deleted ? 'opacity-50' : ''}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">
                          {cleanDisplayText(c.participant_name_snapshot)}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {c.id} · {c.university_id.toUpperCase()}
                          {c.department ? ` · ${cleanDisplayText(c.department)}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">
                          {getCategoryLabel(language, getVerifiedCategory(c))}
                        </div>
                        <div className="text-xs text-slate-500">{stationName}</div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                        {getClaimedWeight(c).toFixed(2)} /{' '}
                        {c.verified_weight > 0
                          ? `${c.verified_weight.toFixed(2)} ${tr('kg', 'কেজি')}`
                          : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        {c.verified_by ? (
                          <div>
                            <p className="font-medium text-slate-800 dark:text-slate-200">
                              {cleanDisplayText(c.verified_by_name || c.verified_by)}
                            </p>
                            {verifiedAtMs > 0 && (
                              <p className="text-[11px] text-slate-400">
                                {new Date(verifiedAtMs).toLocaleDateString()}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            {tr('Awaiting Volunteer', 'স্বেচ্ছাসেবকের অপেক্ষায়')}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusLabel status={c.is_deleted ? 'deleted' : st} />
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {c.points_awarded || 0}
                      </td>
                      <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                        {canReview && (
                          <button
                            type="button"
                            onClick={() =>
                              openReviewModal(
                                c,
                                st === 'pending_volunteer_verification' ? 'reject' : 'approve'
                              )
                            }
                            className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-800 text-white hover:bg-emerald-900"
                          >
                            {tr('Review', 'পর্যালোচনা')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailTarget(c)}
                          className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:underline"
                        >
                          {tr('Details', 'বিস্তারিত')}
                        </button>
                        {c.is_deleted ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await recoverContribution(c.id);
                                onSuccess(
                                  tr(
                                    `Recovered contribution ${c.id}.`,
                                    `জমাদান ${c.id} পুনরুদ্ধার করা হয়েছে।`
                                  )
                                );
                              } catch (err) {
                                onError(formatFriendlyFirestoreError(err, language));
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="text-xs font-medium text-emerald-700 hover:underline"
                          >
                            {tr('Recover', 'পুনরুদ্ধার')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            className="text-xs font-medium text-rose-600 hover:underline"
                          >
                            {tr('Delete', 'মুছুন')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-emerald-900/10 dark:border-emerald-400/10 flex items-center justify-between text-xs text-slate-500">
              <span>
                {tr(
                  `Page ${safePage} of ${totalPages} (${filtered.length} records)`,
                  `পৃষ্ঠা ${safePage} / ${totalPages} (${filtered.length}টি রেকর্ড)`
                )}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-lg neo-btn-secondary disabled:opacity-40"
                >
                  {tr('Previous', 'পূর্ববর্তী')}
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded-lg neo-btn-secondary disabled:opacity-40"
                >
                  {tr('Next', 'পরবর্তী')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stage 2 Admin Decision Modal */}
      {reviewTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitReview}
            className="w-full max-w-lg max-h-[92vh] overflow-y-auto neo-surface rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">
                  {tr('Final Admin Review', 'চূড়ান্ত অ্যাডমিন পর্যালোচনা')} · {reviewTarget.id}
                </h3>
                <p className="text-xs text-slate-500">
                  {tr('Participant', 'অংশগ্রহণকারী')}:{' '}
                  {cleanDisplayText(reviewTarget.participant_name_snapshot)} ·{' '}
                  {tr('Claimed', 'দাবিকৃত')} {getClaimedWeight(reviewTarget).toFixed(2)}{' '}
                  {tr('kg', 'কেজি')} {getCategoryLabel(language, reviewTarget.waste_category)}
                </p>
              </div>
              <StatusLabel status={normalizeContributionStatus(reviewTarget)} />
            </div>

            <div className="neo-inset rounded-xl p-3 text-xs space-y-1">
              <p>
                <span className="text-slate-500">
                  {tr('Volunteer Verifier:', 'যাচাইকারী স্বেচ্ছাসেবক:')}
                </span>{' '}
                {cleanDisplayText(reviewTarget.verified_by_name || reviewTarget.verified_by || '') ||
                  tr('Not verified yet', 'এখনো যাচাই হয়নি')}
              </p>
              <p>
                <span className="text-slate-500">
                  {tr('Volunteer Verified Weight:', 'স্বেচ্ছাসেবক যাচাইকৃত ওজন:')}
                </span>{' '}
                <span className="font-mono font-semibold">
                  {reviewTarget.verified_weight > 0
                    ? `${reviewTarget.verified_weight} ${tr('kg', 'কেজি')}`
                    : '—'}
                </span>
              </p>
              {reviewTarget.verification_notes && (
                <p>
                  <span className="text-slate-500">
                    {tr('Volunteer Notes:', 'স্বেচ্ছাসেবকের নোট:')}
                  </span>{' '}
                  {cleanDisplayText(reviewTarget.verification_notes)}
                </p>
              )}
              {reviewTarget.evidence_url && (
                <p>
                  <a
                    href={reviewTarget.evidence_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-800 dark:text-emerald-400 underline font-medium"
                  >
                    {tr('Open Submitted Evidence Link', 'জমাকৃত প্রমাণ লিংক খুলুন')}
                  </a>
                </p>
              )}
            </div>

            <InlineFeedback type="error" message={modalError} onDismiss={() => setModalError(null)} />

            <div className="space-y-1.5">
              <label className="block text-xs font-medium">
                {tr('Final Decision', 'চূড়ান্ত সিদ্ধান্ত')}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {
                      id: 'approve',
                      label: tr('Final Approve', 'চূড়ান্ত অনুমোদন'),
                      disabled:
                        normalizeContributionStatus(reviewTarget) ===
                        'pending_volunteer_verification',
                    },
                    {
                      id: 'return',
                      label: tr('Return to Volunteer', 'স্বেচ্ছাসেবকের কাছে ফেরত'),
                      disabled: false,
                    },
                    {
                      id: 'reject',
                      label: tr('Reject (0 pts)', 'প্রত্যাখ্যান (০ পয়েন্ট)'),
                      disabled: false,
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => setDecision(opt.id)}
                    className={`px-3 py-2 text-xs font-semibold rounded-xl border transition-colors disabled:opacity-40 ${
                      decision === opt.id
                        ? opt.id === 'approve'
                          ? 'border-emerald-800 bg-emerald-800 text-white'
                          : opt.id === 'return'
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : 'border-rose-700 bg-rose-700 text-white'
                        : 'border-emerald-900/15 dark:border-white/15 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {normalizeContributionStatus(reviewTarget) === 'pending_volunteer_verification' && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  {tr(
                    'Final approval requires Stage 1 Volunteer verification first. You may reject invalid submissions directly.',
                    'চূড়ান্ত অনুমোদনের আগে ধাপ ১ স্বেচ্ছাসেবক যাচাই প্রয়োজন। অবৈধ জমাদান সরাসরি প্রত্যাখ্যান করা যাবে।'
                  )}
                </p>
              )}
            </div>

            {decision === 'approve' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <SearchableSelect
                    label={tr('Final Category', 'চূড়ান্ত ধরন')}
                    value={overrideCat}
                    onChange={(v) => setOverrideCat(v as WasteCategory)}
                    options={WASTE_CATEGORIES.map((c) => ({
                      value: c,
                      label: getCategoryLabel(language, c),
                    }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {tr('Verified Weight (kg)', 'যাচাইকৃত ওজন (কেজি)')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.05"
                    max="5000"
                    required
                    value={overrideWeight}
                    onChange={(e) => setOverrideWeight(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="col-span-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-xs flex items-center justify-between">
                  <span className="text-emerald-900 dark:text-emerald-200">
                    {tr(
                      'Points to be credited once to ledger & leaderboard:',
                      'লেজার ও লিডারবোর্ডে যুক্তব্য পয়েন্ট:'
                    )}
                  </span>
                  <span className="font-mono font-bold text-sm text-emerald-800 dark:text-emerald-300">
                    +{previewPoints} {tr('pts', 'পয়েন্ট')}
                  </span>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">
                {decision === 'approve'
                  ? tr('Review Notes (optional)', 'পর্যালোচনা নোট (ঐচ্ছিক)')
                  : decision === 'return'
                  ? tr(
                      'Return Instructions for Volunteer (required)',
                      'স্বেচ্ছাসেবকের জন্য নির্দেশনা (বাধ্যতামূলক)'
                    )
                  : tr('Rejection Reason (required)', 'প্রত্যাখ্যানের কারণ (বাধ্যতামূলক)')}
              </label>
              <textarea
                rows={3}
                required={decision !== 'approve'}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder={
                  decision === 'approve'
                    ? tr('Optional approval note...', 'ঐচ্ছিক অনুমোদন নোট...')
                    : tr(
                        'Explain the issue clearly for the participant/volunteer...',
                        'অংশগ্রহণকারী বা স্বেচ্ছাসেবকের জন্য সমস্যাটি স্পষ্টভাবে লিখুন...'
                      )
                }
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setReviewTarget(null)}
                className="px-4 py-2 text-sm rounded-xl neo-btn-secondary"
              >
                {tr('Cancel', 'বাতিল')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                {busy
                  ? tr('Processing...', 'প্রক্রিয়াকরণ চলছে...')
                  : tr('Confirm Decision', 'সিদ্ধান্ত নিশ্চিত করুন')}
              </button>
            </div>
          </form>
        </div>
      )}

      <ContributionDetailModal
        contribution={detailTarget}
        stations={stations}
        universities={universities}
        onClose={() => setDetailTarget(null)}
      />

      <ConfirmActionModal
        open={Boolean(deleteTarget)}
        title={tr('Soft-Delete Contribution', 'জমাদান আর্কাইভ করুন')}
        recordLabel={cleanDisplayText(deleteTarget?.participant_name_snapshot || '')}
        recordId={deleteTarget?.id}
        consequence={tr(
          'Moves this contribution into the Recycle Bin without removing audit logs. You can recover it later.',
          'অডিট লগ না মুছেই এই জমাদানটি রিসাইকেল বিনে সরানো হবে। পরে পুনরুদ্ধার করা যাবে।'
        )}
        confirmLabel={tr('Soft Delete', 'আর্কাইভ করুন')}
        busy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleSoftDelete}
      />
    </div>
  );
};

