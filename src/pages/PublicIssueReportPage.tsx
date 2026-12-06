import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Lock } from 'lucide-react';
import { getIssueTypeLabel } from '../constants/i18n';
import { useAuth } from '../context/AuthContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../services/firebase/client';
import { submitIssueReport } from '../services/firestore/issuesService';
import { IssueReportType } from '../types/models';
import { cleanDisplayText } from '../utils/display';
import { InlineFeedback } from '../components/common/DataStates';
import { PublicLayout, PublicNavTarget } from '../components/layout/PublicLayout';

interface PublicIssueReportPageProps {
  onNavigateRoute: (route: PublicNavTarget) => void;
  onNavigateAuth: (mode: 'login' | 'register') => void;
  onNavigateVolunteerApply: () => void;
  onEnterPortal: () => void;
}

const ISSUE_TYPES: IssueReportType[] = [
  'overflowing_bin',
  'litter',
  'damaged_bin',
  'missing_bin',
  'cleanliness_issue',
  'spill',
  'garden_lawn_issue',
  'other',
];

export const PublicIssueReportPage: React.FC<PublicIssueReportPageProps> = ({
  onNavigateRoute,
  onNavigateAuth,
  onNavigateVolunteerApply,
  onEnterPortal,
}) => {
  const {
    user,
    campusZones,
    campusBuildings,
    campusFloors,
    campusAreas,
    dustbins,
    campusSettings,
  } = useAuth();
  const { language, t } = useThemeLanguage();

  const allowAnonymous = Boolean(campusSettings?.allow_anonymous_issue_reports);

  const [zoneId, setZoneId] = useState('');
  const [floorId, setFloorId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [binId, setBinId] = useState('');
  const [issueType, setIssueType] = useState<IssueReportType>('overflowing_bin');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const effectiveZoneId = zoneId || campusZones[0]?.id || '';
  const selectedZone = useMemo(
    () => campusZones.find((z) => z.id === effectiveZoneId) || null,
    [campusZones, effectiveZoneId]
  );

  const zoneFloors = useMemo(
    () =>
      campusFloors
        .filter((f) => f.zone_id === effectiveZoneId && f.active)
        .sort((a, b) => a.floor_number - b.floor_number),
    [campusFloors, effectiveZoneId]
  );

  const zoneAreas = useMemo(
    () => campusAreas.filter((a) => a.zone_id === effectiveZoneId && a.active),
    [campusAreas, effectiveZoneId]
  );

  const filteredBins = useMemo(() => {
    return dustbins.filter((b) => {
      if (b.zone_id !== effectiveZoneId) return false;
      if (floorId && b.floor_id !== floorId) return false;
      if (areaId && b.area_id !== areaId) return false;
      return true;
    });
  }, [dustbins, effectiveZoneId, floorId, areaId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmittedId(null);

    if (!effectiveZoneId) {
      setError(
        language === 'bn'
          ? 'ক্যাম্পাস জোন নির্বাচন করুন।'
          : 'Please select a campus zone first.'
      );
      return;
    }

    setBusy(true);
    try {
      const building = campusBuildings.find((b) => b.zone_id === effectiveZoneId);
      const selectedBin = dustbins.find((d) => d.id === binId);
      const reportId = await submitIssueReport({
        zone_id: effectiveZoneId,
        zone_name: selectedZone?.name || effectiveZoneId,
        building_id: building?.id || null,
        floor_id: floorId || null,
        area_id: areaId || null,
        bin_id: binId || null,
        bin_code: selectedBin?.bin_code || null,
        issue_type: issueType,
        description,
        is_anonymous: !user,
        zones: campusZones,
        floors: campusFloors,
      });
      setSubmittedId(reportId);
      setDescription('');
      setBinId('');
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PublicLayout
      activeRoute="report_issue"
      onNavigateRoute={onNavigateRoute}
      onNavigateAuth={onNavigateAuth}
      onNavigateVolunteerApply={onNavigateVolunteerApply}
      onEnterPortal={onEnterPortal}
    >
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="neo-surface rounded-3xl p-6 sm:p-8 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
            {t('baustSystemEyebrow')}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t('issueReportTitle')}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{t('issueReportSub')}</p>
        </div>

        {!user && !allowAnonymous ? (
          <div className="neo-card rounded-2xl p-6 space-y-4 border border-amber-300/60 dark:border-amber-800/60">
            <div className="flex items-start gap-3">
              <Lock className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-base font-bold">{t('anonymousDisabledTitle')}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t('anonymousDisabledDesc')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigateAuth('login')}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900"
              >
                {t('signIn')}
              </button>
              <button
                type="button"
                onClick={() => onNavigateAuth('register')}
                className="px-4 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {t('registerAsParticipant')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="neo-card rounded-2xl p-6 space-y-4">
            <InlineFeedback type="error" message={error} onDismiss={() => setError(null)} />
            {submittedId && (
              <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">{t('issueSubmittedSuccess')}</p>
                  <p className="font-mono mt-0.5">Report ID: {submittedId}</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('zoneLabel')} *
                </label>
                <select
                  required
                  value={effectiveZoneId}
                  onChange={(e) => {
                    setZoneId(e.target.value);
                    setFloorId('');
                    setAreaId('');
                    setBinId('');
                  }}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                >
                  {campusZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.zone_code} — {cleanDisplayText(language === 'bn' && z.name_bn ? z.name_bn : z.name)}
                    </option>
                  ))}
                </select>
              </div>

              {selectedZone?.has_floors && zoneFloors.length > 0 ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('floorLabel')}
                  </label>
                  <select
                    value={floorId}
                    onChange={(e) => {
                      setFloorId(e.target.value);
                      setBinId('');
                    }}
                    className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                  >
                    <option value="">
                      {language === 'bn' ? 'সকল তলা / নির্দিষ্ট নয়' : 'All / Unspecified Floor'}
                    </option>
                    {zoneFloors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.floor_code} — {language === 'bn' && f.name_bn ? f.name_bn : f.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('areaLabel')}
                  </label>
                  <select
                    value={areaId}
                    onChange={(e) => {
                      setAreaId(e.target.value);
                      setBinId('');
                    }}
                    className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                  >
                    <option value="">
                      {language === 'bn' ? 'সাধারণ এলাকা' : 'General Zone Area'}
                    </option>
                    {zoneAreas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.area_code} — {language === 'bn' && a.name_bn ? a.name_bn : a.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('dustbinLabel')}
                </label>
                <select
                  value={binId}
                  onChange={(e) => setBinId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                >
                  <option value="">
                    {language === 'bn' ? 'নির্দিষ্ট ডাস্টবিন নেই' : 'No specific dustbin'}
                  </option>
                  {filteredBins.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bin_code} — {cleanDisplayText(b.location_description)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('issueTypeLabel')} *
                </label>
                <select
                  value={issueType}
                  onChange={(e) => setIssueType(e.target.value as IssueReportType)}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                >
                  {ISSUE_TYPES.map((it) => (
                    <option key={it} value={it}>
                      {getIssueTypeLabel(language, it)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('issueDescLabel')}
              </label>
              <textarea
                rows={4}
                required
                minLength={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  language === 'bn'
                    ? 'করিডোর, তলা বা ডাস্টবিনের অবস্থা সংক্ষেপে লিখুন...'
                    : 'Describe the cleanliness or dustbin issue, exact room/corridor, and urgency...'
                }
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {user && (
                <button
                  type="button"
                  onClick={onEnterPortal}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-400 hover:underline"
                >
                  {t('getStarted')}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="submit"
                disabled={busy || campusZones.length === 0}
                className="ml-auto inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                <AlertTriangle className="w-4 h-4" />
                {busy ? t('processing') : t('submitIssueBtn')}
              </button>
            </div>
          </form>
        )}
      </div>
    </PublicLayout>
  );
};
