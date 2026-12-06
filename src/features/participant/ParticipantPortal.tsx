import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  MapPin,
  UserCheck,
} from 'lucide-react';
import {
  getCampusWasteCategoryLabel,
  getIssueTypeLabel,
} from '../../constants/i18n';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { updateOwnProfile } from '../../services/auth/authService';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  submitIssueReport,
  subscribeMyIssueReports,
} from '../../services/firestore/issuesService';
import { markNotificationRead } from '../../services/firestore/notificationsService';
import {
  applyAsVolunteer,
  subscribeAnnouncements,
  subscribeMyVolunteerApplication,
} from '../../services/firestore/operationsService';
import {
  Announcement,
  IssueReport,
  IssueReportType,
  VolunteerProfile,
} from '../../types/models';
import { BAUST_INITIAL_WASTE_CATEGORIES } from '../../utils/campusOps';
import { cleanDisplayText } from '../../utils/display';
import { CampusMap } from '../../components/common/CampusMap';
import { EmptyState, InlineFeedback, StatusLabel } from '../../components/common/DataStates';

export const PARTICIPANT_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'report_issue', label: 'Report Issue' },
  { id: 'track_reports', label: 'My Reports' },
  { id: 'campus_zones', label: 'Campus Zones & Map' },
  { id: 'waste_guide', label: 'Segregation & Rounds' },
  { id: 'announcements', label: 'Notices & Alerts' },
  { id: 'profile', label: 'Profile & Cleaner Onboarding' },
];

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

export const ParticipantPortal: React.FC<{
  activeTab: string;
  onChangeTab: (tab: string) => void;
}> = ({ activeTab, onChangeTab }) => {
  const {
    user,
    emailVerified,
    profile,
    campusZones,
    campusBuildings,
    campusFloors,
    campusAreas,
    dustbins,
    campusWasteCategories,
    notifications,
  } = useAuth();
  const { language, t } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [myIssues, setMyIssues] = useState<IssueReport[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [volApplication, setVolApplication] = useState<VolunteerProfile | null>(null);
  const [selectedTimelineReport, setSelectedTimelineReport] = useState<IssueReport | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Report Issue Form
  const [zoneId, setZoneId] = useState('');
  const [floorId, setFloorId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [binId, setBinId] = useState('');
  const [issueType, setIssueType] = useState<IssueReportType>('overflowing_bin');
  const [description, setDescription] = useState('');

  // Profile & Cleaner Application
  const [editName, setEditName] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editStudentId, setEditStudentId] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [applyAvailability, setApplyAvailability] = useState('Morning & Afternoon Shifts');
  const [applyMotivation, setApplyMotivation] = useState('');
  const [applyZoneId, setApplyZoneId] = useState('');

  useEffect(() => {
    if (!user) return;
    const u1 = subscribeMyIssueReports(user.uid, setMyIssues);
    const u2 = subscribeAnnouncements(true, setAnnouncements);
    const u3 = subscribeMyVolunteerApplication(user.uid, setVolApplication);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [user]);

  useEffect(() => {
    if (profile) {
      setEditName(profile.full_name || '');
      setEditDept(profile.department || '');
      setEditStudentId(profile.student_id || '');
      setEditPhone(profile.phone || '');
    }
  }, [profile]);

  const effectiveZoneId = zoneId || campusZones[0]?.id || '';
  const selectedZone = useMemo(
    () => campusZones.find((z) => z.id === effectiveZoneId) || null,
    [campusZones, effectiveZoneId]
  );
  const zoneFloors = useMemo(
    () => campusFloors.filter((f) => f.zone_id === effectiveZoneId && f.active),
    [campusFloors, effectiveZoneId]
  );
  const zoneAreas = useMemo(
    () => campusAreas.filter((a) => a.zone_id === effectiveZoneId && a.active),
    [campusAreas, effectiveZoneId]
  );
  const filteredBins = useMemo(
    () =>
      dustbins.filter((b) => {
        if (b.zone_id !== effectiveZoneId) return false;
        if (floorId && b.floor_id !== floorId) return false;
        if (areaId && b.area_id !== areaId) return false;
        return true;
      }),
    [dustbins, effectiveZoneId, floorId, areaId]
  );

  const zoneMap = useMemo(() => new Map(campusZones.map((z) => [z.id, z])), [campusZones]);
  const categories = useMemo(
    () =>
      campusWasteCategories.length > 0
        ? campusWasteCategories
        : BAUST_INITIAL_WASTE_CATEGORIES.map((c) => ({ ...c, id: `cat_${c.code}` })),
    [campusWasteCategories]
  );

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveZoneId) {
      setError(tr('Select a campus zone.', 'একটি ক্যাম্পাস জোন নির্বাচন করুন।'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const building = campusBuildings.find((b) => b.zone_id === effectiveZoneId);
      const bin = dustbins.find((d) => d.id === binId);
      const reportId = await submitIssueReport({
        zone_id: effectiveZoneId,
        zone_name: selectedZone?.name || effectiveZoneId,
        building_id: building?.id || null,
        floor_id: floorId || null,
        area_id: areaId || null,
        bin_id: binId || null,
        bin_code: bin?.bin_code || null,
        issue_type: issueType,
        description,
        reporter_name: profile?.full_name || user?.displayName || 'Campus Reporter',
        is_anonymous: false,
        zones: campusZones,
        floors: campusFloors,
      });
      setSuccess(tr(`Issue report submitted (${reportId}).`, `সমস্যা রিপোর্ট জমা হয়েছে (${reportId})।`));
      setDescription('');
      setBinId('');
      onChangeTab('track_reports');
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;
    setBusy(true);
    setError(null);
    try {
      await updateOwnProfile(user.uid, {
        full_name: editName,
        department: editDept,
        student_id: editStudentId,
        phone: editPhone,
        university_id: profile.university_id || 'baust',
      });
      setSuccess(tr('Profile updated.', 'প্রোফাইল হালনাগাদ হয়েছে।'));
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCleaner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    setError(null);
    try {
      await applyAsVolunteer(profile, applyAvailability, {
        full_name: profile.full_name || user?.displayName || 'Cleaner Applicant',
        university_id: profile.university_id || 'baust',
        department: profile.department || 'Operations',
        phone: editPhone || profile.phone,
        preferred_station_id: applyZoneId || campusZones[0]?.id || '',
        motivation: applyMotivation,
      });
      setSuccess(tr('Cleaner onboarding application submitted for Admin review.', 'ক্লিনার আবেদন অ্যাডমিন পর্যালোচনার জন্য জমা হয়েছে।'));
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <InlineFeedback type="error" message={error} onDismiss={() => setError(null)} />
      <InlineFeedback type="success" message={success} onDismiss={() => setSuccess(null)} />

      {/* 1. OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          <div className="neo-surface rounded-2xl p-6 space-y-2">
            <p className="text-xs text-slate-500">{t('participantPortalTitle')}</p>
            <h2 className="text-xl font-bold">
              {cleanDisplayText(profile?.full_name || user?.displayName || 'Campus Member')}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {tr(
                'Report overflowing or damaged dustbins, litter, or cleanliness issues anywhere on BAUST Saidpur campus and track their resolution in real time.',
                'BAUST সৈয়দপুর ক্যাম্পাসের যেকোনো স্থানে উপচে পড়া বা ক্ষতিগ্রস্ত ডাস্টবিন বা পরিচ্ছন্নতার সমস্যা রিপোর্ট করুন ও লাইভ ট্র্যাক করুন।'
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => onChangeTab('report_issue')}
              className="neo-card rounded-2xl p-4 text-left space-y-1 min-h-[44px]"
            >
              <AlertTriangle className="w-5 h-5 text-amber-600" />
              <p className="font-bold text-sm">{t('issueReportTitle')}</p>
              <p className="text-xs text-slate-500">{tr('Submit zone/floor/bin issue', 'জোন/তলা/ডাস্টবিন সমস্যা দিন')}</p>
            </button>

            <button
              type="button"
              onClick={() => onChangeTab('track_reports')}
              className="neo-card rounded-2xl p-4 text-left space-y-1 min-h-[44px]"
            >
              <ClipboardList className="w-5 h-5 text-emerald-700" />
              <p className="font-bold text-sm">{tr('My Tracked Reports', 'আমার রিপোর্টসমূহ')}</p>
              <p className="text-2xl font-bold font-mono">{myIssues.length}</p>
            </button>

            <button
              type="button"
              onClick={() => onChangeTab('campus_zones')}
              className="neo-card rounded-2xl p-4 text-left space-y-1 min-h-[44px]"
            >
              <MapPin className="w-5 h-5 text-emerald-700" />
              <p className="font-bold text-sm">{tr('Campus Zones & Bins', 'ক্যাম্পাস জোন ও বিন')}</p>
              <p className="text-2xl font-bold font-mono">{campusZones.length} / {dustbins.length}</p>
            </button>
          </div>
        </div>
      )}

      {/* 2. REPORT ISSUE */}
      {activeTab === 'report_issue' && (
        <form onSubmit={handleReportSubmit} className="neo-card rounded-2xl p-6 space-y-4">
          <h3 className="text-base font-bold">{t('issueReportTitle')}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">{t('zoneLabel')} *</label>
              <select
                required
                value={effectiveZoneId}
                onChange={(e) => {
                  setZoneId(e.target.value);
                  setFloorId('');
                  setAreaId('');
                  setBinId('');
                }}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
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
                <label className="block text-xs font-medium mb-1">{t('floorLabel')}</label>
                <select
                  value={floorId}
                  onChange={(e) => {
                    setFloorId(e.target.value);
                    setBinId('');
                  }}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
                >
                  <option value="">{tr('All / Unspecified Floor', 'সকল তলা / নির্দিষ্ট নয়')}</option>
                  {zoneFloors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.floor_code} — {language === 'bn' && f.name_bn ? f.name_bn : f.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium mb-1">{t('areaLabel')}</label>
                <select
                  value={areaId}
                  onChange={(e) => {
                    setAreaId(e.target.value);
                    setBinId('');
                  }}
                  className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
                >
                  <option value="">{tr('General Zone Area', 'সাধারণ এলাকা')}</option>
                  {zoneAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.area_code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">{t('dustbinLabel')}</label>
              <select
                value={binId}
                onChange={(e) => setBinId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
              >
                <option value="">{tr('No specific dustbin', 'নির্দিষ্ট ডাস্টবিন নেই')}</option>
                {filteredBins.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bin_code} — {cleanDisplayText(b.location_description)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{t('issueTypeLabel')} *</label>
              <select
                value={issueType}
                onChange={(e) => setIssueType(e.target.value as IssueReportType)}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
              >
                {ISSUE_TYPES.map((it) => (
                  <option key={it} value={it}>
                    {getIssueTypeLabel(language, it)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <textarea
            rows={4}
            required
            minLength={5}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={tr('Describe the exact corridor, classroom, lawn, or bin issue...', 'করিডোর, তলা বা ডাস্টবিনের অবস্থা লিখুন...')}
            className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
          />

          <button
            type="submit"
            disabled={busy || !emailVerified || campusZones.length === 0}
            className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50 min-h-[44px]"
          >
            {busy ? t('processing') : t('submitIssueBtn')}
          </button>
        </form>
      )}

      {/* 3. TRACK MY REPORTS */}
      {activeTab === 'track_reports' && (
        <div className="neo-card rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-bold">{tr('My Submitted Issue Reports', 'আমার জমাকৃত সমস্যা রিপোর্ট')} ({myIssues.length})</h3>
          {myIssues.length === 0 ? (
            <EmptyState
              title={tr('No reports submitted yet', 'এখনো কোনো রিপোর্ট জমা দেওয়া হয়নি')}
              description={tr('Use the Report Issue tab to flag overflowing bins or cleanliness issues.', 'রিপোর্ট ট্যাব থেকে ক্যাম্পাসের যেকোনো সমস্যা জানান।')}
            />
          ) : (
            <div className="space-y-3 text-xs">
              {myIssues.map((iss) => (
                <div key={iss.id} className="neo-inset rounded-2xl p-4 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold">{iss.id}</span> ·{' '}
                      <strong>{getIssueTypeLabel(language, iss.issue_type)}</strong>
                      <p className="text-slate-600 dark:text-slate-300 mt-1">{iss.description}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {zoneMap.get(iss.zone_id)?.name || iss.zone_id}
                        {iss.bin_code ? ` · Bin ${iss.bin_code}` : ''}
                      </p>
                    </div>
                    <StatusLabel status={iss.status} />
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTimelineReport(iss)}
                    className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                  >
                    {tr('View Action Timeline', 'অ্যাকশন টাইমলাইন দেখুন')} ({iss.action_history?.length || 0})
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. CAMPUS ZONES & MAP */}
      {activeTab === 'campus_zones' && (
        <CampusMap
          campusZones={campusZones}
          campusBuildings={campusBuildings}
          campusFloors={campusFloors}
          dustbins={dustbins}
        />
      )}

      {/* 5. SEGREGATION & ROUNDS */}
      {activeTab === 'waste_guide' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {categories.map((cat) => (
              <div key={cat.code} className="neo-card rounded-2xl p-5 space-y-2 text-xs">
                <h4 className="text-sm font-bold text-emerald-800 dark:text-emerald-400">
                  {getCampusWasteCategoryLabel(language, cat.code)}
                </h4>
                <p className="text-slate-600 dark:text-slate-300">
                  {language === 'bn' && cat.description_bn ? cat.description_bn : cat.description}
                </p>
                <p>
                  <strong>{tr('Examples:', 'উদাহরণ:')}</strong>{' '}
                  {language === 'bn' && cat.examples_bn ? cat.examples_bn : cat.examples}
                </p>
              </div>
            ))}
          </div>

          <div className="neo-surface rounded-2xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-emerald-700" />
              {t('dailyRoundsTitle')}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="neo-inset rounded-xl p-3 space-y-1">
                <p className="font-mono font-bold text-emerald-700">07:00</p>
                <p className="font-bold">{t('morningRoundTitle')}</p>
                <p className="text-slate-500">{t('morningRoundDesc')}</p>
              </div>
              <div className="neo-inset rounded-xl p-3 space-y-1">
                <p className="font-mono font-bold text-sky-700">12:00</p>
                <p className="font-bold">{t('middayRoundTitle')}</p>
                <p className="text-slate-500">{t('middayRoundDesc')}</p>
              </div>
              <div className="neo-inset rounded-xl p-3 space-y-1">
                <p className="font-mono font-bold text-sky-700">16:00</p>
                <p className="font-bold">{t('afternoonRoundTitle')}</p>
                <p className="text-slate-500">{t('afternoonRoundDesc')}</p>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">{t('saidpurRecyclingDisclaimer')}</p>
          </div>
        </div>
      )}

      {/* 6. NOTICES & ALERTS */}
      {activeTab === 'announcements' && (
        <div className="space-y-5">
          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-bold flex items-center gap-2">
              <Bell className="w-4 h-4 text-emerald-700" />
              {tr('Notifications', 'বিজ্ঞপ্তিসমূহ')} ({notifications.length})
            </h3>
            <div className="divide-y divide-emerald-900/10 dark:divide-white/10 text-xs">
              {notifications.map((n) => (
                <div key={n.id} className="py-2.5 flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{language === 'bn' && n.title_bn ? n.title_bn : n.title}</p>
                    <p className="text-slate-500">{language === 'bn' && n.message_bn ? n.message_bn : n.message}</p>
                  </div>
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => void markNotificationRead(n.id)}
                      className="px-2.5 py-1 rounded-lg neo-btn-secondary font-semibold"
                    >
                      {tr('Read', 'পঠিত')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">{tr('Campus Announcements', 'ক্যাম্পাস ঘোষণা')}</h3>
            {announcements
              .filter((a) => ['all', 'participants'].includes(a.audience))
              .map((a) => (
                <div key={a.id} className="neo-inset rounded-xl p-3 text-xs space-y-1">
                  <p className="font-bold">{cleanDisplayText(a.title)}</p>
                  <p className="text-slate-600 dark:text-slate-300">{cleanDisplayText(a.content)}</p>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* 7. PROFILE & CLEANER ONBOARDING */}
      {activeTab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveProfile} className="neo-surface rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">{tr('My Profile', 'আমার প্রোফাইল')}</h3>
            <input
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Full Name"
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <input
              required
              value={editDept}
              onChange={(e) => setEditDept(e.target.value)}
              placeholder="Department / Office"
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <input
              value={editStudentId}
              onChange={(e) => setEditStudentId(e.target.value)}
              placeholder="Student / Staff ID (optional)"
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <input
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              placeholder="Phone (optional)"
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
            >
              {tr('Update Profile', 'প্রোফাইল সংরক্ষণ')}
            </button>
          </form>

          <div className="neo-card rounded-2xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-emerald-700" />
              {tr('Cleaner / Staff Onboarding', 'ক্লিনার / স্টাফ আবেদন')}
            </h3>
            {volApplication ? (
              <div className="space-y-2">
                <p>
                  {tr('Application Status:', 'আবেদনের অবস্থা:')} <StatusLabel status={volApplication.volunteer_status} />
                </p>
                {volApplication.rejection_reason && (
                  <p className="text-amber-700 dark:text-amber-300">{volApplication.rejection_reason}</p>
                )}
              </div>
            ) : (
              <form onSubmit={handleApplyCleaner} className="space-y-3">
                <select
                  value={applyZoneId || campusZones[0]?.id || ''}
                  onChange={(e) => setApplyZoneId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl neo-inset"
                >
                  {campusZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.zone_code} — {z.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={applyAvailability}
                  onChange={(e) => setApplyAvailability(e.target.value)}
                  placeholder="Shift Availability"
                  className="w-full px-3 py-2 rounded-xl neo-inset"
                />
                <textarea
                  rows={2}
                  required
                  minLength={10}
                  value={applyMotivation}
                  onChange={(e) => setApplyMotivation(e.target.value)}
                  placeholder={tr('Experience / Campus cleaning motivation (min 10 chars)...', 'আবেদনের কারণ লিখুন (কমপক্ষে ১০ অক্ষর)...')}
                  className="w-full px-3 py-2 rounded-xl neo-inset"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 font-semibold rounded-xl bg-emerald-800 text-white"
                >
                  {t('submitCleanerApplication')}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {selectedTimelineReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md neo-surface rounded-2xl p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                {tr('Issue Action Timeline', 'সমস্যা অ্যাকশন টাইমলাইন')}
              </h3>
              <StatusLabel status={selectedTimelineReport.status} />
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(selectedTimelineReport.action_history || []).map((ev, idx) => (
                <div key={idx} className="neo-inset rounded-xl p-2.5">
                  <p className="font-semibold">
                    {ev.actor_name} → {ev.status_after}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {ev.timestamp_iso.slice(0, 16).replace('T', ' ')}
                  </p>
                  {ev.note && <p className="mt-1">{ev.note}</p>}
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSelectedTimelineReport(null)}
              className="w-full px-4 py-2 rounded-xl neo-btn-secondary font-semibold"
            >
              {tr('Close', 'বন্ধ করুন')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
