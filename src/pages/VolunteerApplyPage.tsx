import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Globe,
  Leaf,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { getStatusLabel } from '../constants/i18n';
import { useAuth } from '../context/AuthContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { isValidEmail, sanitizeMultilineText, sanitizeText } from '../schemas/validation';
import {
  initializeUserProfileIfMissing,
  loginWithGoogle,
  logoutUser,
  registerVolunteerWithEmail,
  resendVerification,
  translateAuthError,
} from '../services/auth/authService';
import {
  applyAsVolunteer,
  subscribeMyVolunteerApplication,
} from '../services/firestore/operationsService';
import { VolunteerProfile } from '../types/models';
import { cleanDisplayText } from '../utils/display';
import { timestampToMillis } from '../utils/workflow';
import { InlineFeedback, StatusLabel } from '../components/common/DataStates';
import { SearchableSelect } from '../components/common/SearchableSelect';

interface VolunteerApplyPageProps {
  onBackHome: () => void;
  onSwitchAuth: (mode: 'login' | 'register') => void;
  onSuccess: () => void;
}

export const VolunteerApplyPage: React.FC<VolunteerApplyPageProps> = ({
  onBackHome,
  onSwitchAuth,
  onSuccess,
}) => {
  const {
    user,
    profile,
    emailVerified,
    refreshVerification,
    universities,
    stations,
    campusZones,
    hasRole,
  } = useAuth();
  const { language, setLanguage, t } = useThemeLanguage();

  const [busy, setBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [myApplication, setMyApplication] = useState<VolunteerProfile | null>(null);
  const [appLoaded, setAppLoaded] = useState(!user);
  const [reapplyMode, setReapplyMode] = useState(false);

  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [universityId, setUniversityId] = useState(profile?.university_id || 'baust');
  const [department, setDepartment] = useState(profile?.department || 'CSE');
  const [studentId, setStudentId] = useState(profile?.student_id || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [preferredStationId, setPreferredStationId] = useState('');
  const [availability, setAvailability] = useState(() => t('availabilityDefault'));
  const [motivation, setMotivation] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);

  // Subscribe to signed-in user's volunteer application document
  useEffect(() => {
    if (!user) {
      setMyApplication(null);
      setAppLoaded(true);
      return;
    }
    setAppLoaded(false);
    return subscribeMyVolunteerApplication(user.uid, (app) => {
      setMyApplication(app);
      setAppLoaded(true);
    });
  }, [user]);

  // Pre-fill editable profile & Google user details when signed in
  useEffect(() => {
    if (user || profile) {
      setFullName((prev) => prev || profile?.full_name || user?.displayName || '');
      setEmail(user?.email || profile?.email || '');
      if (profile?.university_id) setUniversityId(profile.university_id);
      setDepartment((prev) => prev || profile?.department || 'CSE');
      setStudentId((prev) => prev || profile?.student_id || '');
      setPhone((prev) => prev || profile?.phone || '');
    }
  }, [profile, user]);

  useEffect(() => {
    if (myApplication && myApplication.volunteer_status === 'rejected') {
      setFullName(myApplication.display_name || profile?.full_name || user?.displayName || '');
      setUniversityId(myApplication.university_id || profile?.university_id || 'baust');
      setDepartment(myApplication.department || profile?.department || 'CSE');
      setStudentId(myApplication.student_id || profile?.student_id || '');
      setPhone(myApplication.phone || profile?.phone || '');
      setPreferredStationId(myApplication.preferred_station_id || '');
      setAvailability(myApplication.availability || t('availabilityDefault'));
      setMotivation(myApplication.motivation || '');
    }
  }, [myApplication, profile, user, t]);

  const universityOptions = useMemo(() => {
    if (universities.length === 0) {
      return [{ value: 'baust', label: 'BAUST', keywords: 'BAUST Saidpur' }];
    }
    return universities.map((u) => ({
      value: u.id,
      label: cleanDisplayText(u.short_name),
      sublabel: cleanDisplayText(u.name),
      keywords: `${u.short_name} ${u.name} ${u.campus}`,
    }));
  }, [universities]);

  const stationOptions = useMemo(() => {
    const zoneEntries = campusZones.map((z) => ({
      value: z.id,
      label: `${z.zone_code} — ${cleanDisplayText(language === 'bn' && z.name_bn ? z.name_bn : z.name)}`,
      sublabel: `${cleanDisplayText(language === 'bn' && z.description_bn ? z.description_bn : z.description)}`,
      keywords: `${z.zone_code} ${z.name} ${z.name_bn || ''}`,
    }));
    const legacyStations =
      zoneEntries.length === 0
        ? stations.map((st) => ({
            value: st.id,
            label: `${st.code} — ${cleanDisplayText(st.name)}`,
            sublabel: `${cleanDisplayText(st.location_name)} · ${getStatusLabel(language, st.operating_status)}`,
            keywords: `${st.code} ${st.name} ${st.location_name}`,
          }))
        : [];
    return [
      { value: '', label: t('anyCampusStation'), sublabel: t('anyCampusStationSub') },
      ...zoneEntries,
      ...legacyStations,
    ];
  }, [campusZones, stations, t, language]);

  const handleGoogleContinue = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await loginWithGoogle({
        fullName: fullName.trim() || undefined,
        universityId: universityId || 'baust',
        department: department.trim() || 'CSE',
        studentId: studentId.trim() || undefined,
        phone: phone.trim() || undefined,
        assignParticipantRole: false,
      });
      setInfo(t('volunteerSignedInGoogle'));
    } catch (err) {
      setError(translateAuthError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (!consentAccepted) {
      setError(t('errVolunteerTerms'));
      return;
    }

    if (sanitizeMultilineText(motivation, 500).length < 10) {
      setError(t('errMotivationLength'));
      return;
    }

    if (sanitizeText(fullName, 100).length < 2) {
      setError(t('errFullNameLength'));
      return;
    }

    if (sanitizeText(studentId, 40).length < 3) {
      setError(t('errStudentIdRequired'));
      return;
    }

    if (sanitizeText(phone, 32).length < 6) {
      setError(t('errPhoneRequired'));
      return;
    }

    setBusy(true);
    try {
      if (user) {
        const activeProfile =
          profile ??
          (await initializeUserProfileIfMissing(user, {
            fullName,
            universityId: universityId || 'baust',
            department: department || 'CSE',
            studentId,
            phone,
            assignParticipantRole: false,
          }));

        const outcome = await applyAsVolunteer(activeProfile, availability, {
          full_name: fullName,
          university_id: universityId || 'baust',
          department: department || 'CSE',
          student_id: studentId,
          phone,
          motivation,
          preferred_station_id: preferredStationId || undefined,
        });
        setReapplyMode(false);
        setInfo(
          outcome === 'resubmitted'
            ? t('infoVolunteerResubmitted')
            : t('infoVolunteerSubmitted')
        );
      } else {
        if (!isValidEmail(email)) {
          setError(t('errInvalidEmail'));
          setBusy(false);
          return;
        }
        if (password.length < 6) {
          setError(t('errPasswordLength'));
          setBusy(false);
          return;
        }
        if (password !== confirmPassword) {
          setError(t('errPasswordMismatch'));
          setBusy(false);
          return;
        }

        await registerVolunteerWithEmail({
          email,
          password,
          fullName,
          universityId: universityId || 'baust',
          department: department || 'CSE',
          studentId,
          phone,
          motivation,
          preferredStationId: preferredStationId || undefined,
          availability,
        });
        setInfo(t('infoVolunteerEmailSubmitted'));
      }
    } catch (err) {
      setError(translateAuthError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const isAlreadyApproved =
    Boolean(user) && (hasRole('cleaner') || myApplication?.volunteer_status === 'approved');
  const isPending = Boolean(user) && myApplication?.volunteer_status === 'pending';
  const isSuspended = Boolean(user) && myApplication?.volunteer_status === 'suspended';
  const isRejectedNotice =
    Boolean(user) && myApplication?.volunteer_status === 'rejected' && !reapplyMode;

  const activeStep = isAlreadyApproved || isPending || isSuspended || isRejectedNotice
    ? 3
    : user
    ? 2
    : 1;

  const preferredStationName = myApplication?.preferred_station_id
    ? cleanDisplayText(
        campusZones.find((z) => z.id === myApplication.preferred_station_id)?.name ||
          stations.find((s) => s.id === myApplication.preferred_station_id)?.name ||
          myApplication.preferred_station_id
      )
    : '';

  return (
    <div className="min-h-screen flex flex-col justify-center py-10 px-4 text-slate-900 dark:text-slate-100">
      <div className="max-w-xl w-full mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 text-lg font-bold font-display tracking-tight text-slate-900 dark:text-slate-100"
          >
            <span className="w-8 h-8 rounded-xl bg-emerald-800 text-white inline-flex items-center justify-center shadow-sm">
              <Leaf className="w-4 h-4" />
            </span>
            {t('brand')}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-xl neo-btn-secondary text-slate-700 dark:text-slate-300"
            >
              <Globe className="w-3.5 h-3.5" />
              {language === 'en' ? 'বাংলা' : 'EN'}
            </button>
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary text-slate-700 dark:text-slate-300"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('backToHome')}
            </button>
          </div>
        </div>

        <div className="neo-surface rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-100">
              {t('volunteerAppTitle')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {t('volunteerAppSub')}
            </p>
          </div>

          {/* 3-Step Onboarding Progress Indicator */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              { step: 1, label: t('volunteerStep1') },
              { step: 2, label: t('volunteerStep2') },
              { step: 3, label: t('volunteerStep3') },
            ].map((item) => (
              <div
                key={item.step}
                className={`rounded-xl px-3 py-2 text-xs font-medium border ${
                  activeStep >= item.step
                    ? 'border-emerald-700/30 bg-emerald-50/70 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-300'
                    : 'border-emerald-900/10 dark:border-emerald-400/10 text-slate-500 dark:text-slate-400'
                }`}
              >
                {item.label}
              </div>
            ))}
          </div>

          <InlineFeedback type="error" message={error} onDismiss={() => setError(null)} />
          <InlineFeedback type="success" message={info} onDismiss={() => setInfo(null)} />

          {user && !emailVerified && (
            <div className="neo-card rounded-2xl p-4 border border-amber-300/80 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 space-y-3">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                    {t('emailVerifyRequiredTitle')}
                  </p>
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    {t('verifyEmailBanner')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={async () => {
                    setVerifyBusy(true);
                    setError(null);
                    setInfo(null);
                    try {
                      const ok = await refreshVerification();
                      if (ok) setInfo(t('verifySuccessMsg'));
                      else setError(t('verifyNotYetErr'));
                    } catch (err) {
                      setError(translateAuthError(err, language));
                    } finally {
                      setVerifyBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-amber-700 text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('refreshVerification')}
                </button>
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={async () => {
                    setVerifyBusy(true);
                    setError(null);
                    setInfo(null);
                    try {
                      await resendVerification();
                      setInfo(t('verifyResentMsg'));
                    } catch (err) {
                      setError(translateAuthError(err, language));
                    } finally {
                      setVerifyBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {t('resendVerification')}
                </button>
              </div>
            </div>
          )}

          {user && !appLoaded ? (
            <div className="neo-card rounded-2xl p-6 flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
              <div className="w-5 h-5 border-2 border-emerald-700 border-t-transparent rounded-full animate-spin shrink-0" />
              <span>{t('checkingVolunteerStatus')}</span>
            </div>
          ) : (
            <>
              {/* Approved State */}
              {isAlreadyApproved && (
                <div className="neo-card rounded-2xl p-6 space-y-4 border border-emerald-500/20">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-6 h-6 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-bold">{t('volunteerAccessApproved')}</h2>
                        <StatusLabel status="approved" />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {t('volunteerAlreadyApprovedDesc')}
                        {myApplication?.assigned_station_ids?.length
                          ? ` ${t('assignedStationsPrefix')}: ${myApplication.assigned_station_ids.join(', ')}.`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onSuccess}
                    className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 transition-colors"
                  >
                    {t('openPortalDashboard')}
                  </button>
                </div>
              )}

              {/* Pending State */}
              {!isAlreadyApproved && isPending && myApplication && (
                <div className="neo-card rounded-2xl p-6 space-y-4">
                  <div className="flex items-start gap-3">
                    <Clock className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-bold">{t('appUnderReview')}</h2>
                        <StatusLabel status="pending" />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {t('appUnderReviewDesc')}
                      </p>
                    </div>
                  </div>
                  <div className="neo-inset rounded-xl p-4 text-xs space-y-1.5 text-slate-700 dark:text-slate-300">
                    <p>
                      <span className="text-slate-500">{t('applicantLabel')}:</span>{' '}
                      {cleanDisplayText(myApplication.display_name)} (
                      {myApplication.university_id.toUpperCase()} ·{' '}
                      {myApplication.department || 'CSE'})
                    </p>
                    <p>
                      <span className="text-slate-500">{t('availabilityShort')}:</span>{' '}
                      {myApplication.availability || t('availabilityDefault')}
                    </p>
                    {preferredStationName && (
                      <p>
                        <span className="text-slate-500">{t('preferredStationShort')}:</span>{' '}
                        {preferredStationName}
                      </p>
                    )}
                  </div>
                  {hasRole('participant') ? (
                    <button
                      type="button"
                      onClick={onSuccess}
                      className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl neo-btn-secondary text-slate-800 dark:text-slate-100"
                    >
                      {t('continueParticipantWhileWaiting')}
                    </button>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={onBackHome}
                        className="flex-1 py-2.5 px-4 text-sm font-semibold rounded-xl neo-btn-secondary text-slate-800 dark:text-slate-100"
                      >
                        {t('backToHome')}
                      </button>
                      <button
                        type="button"
                        onClick={() => logoutUser()}
                        className="py-2.5 px-4 text-sm font-semibold rounded-xl neo-btn-secondary text-slate-700 dark:text-slate-300"
                      >
                        {t('signOut')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Suspended State */}
              {!isAlreadyApproved && isSuspended && myApplication && (
                <div className="neo-card rounded-2xl p-6 space-y-3 border border-rose-500/20">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <h2 className="text-base font-bold">{t('volunteerSuspendedTitle')}</h2>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {t('volunteerSuspendedDesc')}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Rejected State (with Edit & Reapply action) */}
              {!isAlreadyApproved && isRejectedNotice && myApplication && (
                <div className="neo-card rounded-2xl p-6 space-y-4 border border-rose-500/20">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-bold">{t('prevAppNotApproved')}</h2>
                        <StatusLabel status="rejected" />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {myApplication.rejection_reason
                          ? `${t('reasonLabel')}: ${cleanDisplayText(myApplication.rejection_reason)}`
                          : t('prevAppDeclinedFallback')}
                      </p>
                      {myApplication.reviewed_at && (
                        <p className="text-[11px] text-slate-500">
                          {t('reviewedLabel')}{' '}
                          {new Date(timestampToMillis(myApplication.reviewed_at)).toLocaleDateString()}
                          {myApplication.reviewed_by_name
                            ? ` ${t('reviewedByNameSuffix', {
                                name: cleanDisplayText(myApplication.reviewed_by_name),
                              })}`
                            : ''}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReapplyMode(true)}
                    className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4" />
                    {t('updateAndReapply')}
                  </button>
                </div>
              )}

              {/* Application Form (for new applicants or rejected applicants in reapplyMode) */}
              {!isAlreadyApproved && !isPending && !isSuspended && !isRejectedNotice && (
                <>
                  {!user && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleGoogleContinue}
                        className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl neo-btn-secondary flex items-center justify-center gap-2 text-slate-800 dark:text-slate-100"
                      >
                        {t('continueGoogleVolunteer')}
                      </button>

                      <div className="relative">
                        <div className="absolute inset-0 flex items-center">
                          <div className="w-full border-t border-emerald-900/10 dark:border-emerald-400/10" />
                        </div>
                        <div className="relative flex justify-center text-xs">
                          <span className="px-3 bg-[#f7faf7] dark:bg-[#13211a] text-slate-500 rounded-full">
                            {t('orApplyEmail')}
                          </span>
                        </div>
                      </div>
                    </>
                  )}

                  {user && (
                    <div className="neo-inset rounded-xl px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                      <span>
                        {t('applyingAs')}{' '}
                        <strong className="text-slate-900 dark:text-white">{user.email}</strong>
                      </span>
                      {reapplyMode && (
                        <button
                          type="button"
                          onClick={() => setReapplyMode(false)}
                          className="text-emerald-800 dark:text-emerald-400 font-semibold hover:underline"
                        >
                          {t('cancelEdit')}
                        </button>
                      )}
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {t('fullNameLabel')}
                        </label>
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Nadia Karim"
                          className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {t('emailLabel')}
                        </label>
                        <input
                          type="email"
                          required
                          readOnly={Boolean(user)}
                          value={user ? user.email || email : email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@baust.edu.bd"
                          className={`w-full px-3 py-2 text-sm rounded-xl neo-inset ${
                            user ? 'opacity-75 cursor-not-allowed' : ''
                          }`}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <SearchableSelect
                          label={t('universityLabel')}
                          value={universityId}
                          onChange={setUniversityId}
                          options={universityOptions}
                          placeholder={t('selectCampusPlaceholder')}
                          searchPlaceholder={t('searchUniversity')}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {t('departmentLabel')}
                        </label>
                        <input
                          type="text"
                          required
                          value={department}
                          onChange={(e) => setDepartment(e.target.value)}
                          placeholder="CSE"
                          className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {t('studentIdLabel')}
                        </label>
                        <input
                          type="text"
                          required
                          value={studentId}
                          onChange={(e) => setStudentId(e.target.value)}
                          placeholder="20240101042"
                          className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {t('phoneLabel')}
                        </label>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+8801..."
                          className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <SearchableSelect
                          label={t('preferredStationLabel')}
                          value={preferredStationId}
                          onChange={setPreferredStationId}
                          options={stationOptions}
                          placeholder={t('anyCampusStation')}
                          searchPlaceholder={t('searchStationCode')}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {t('availabilityLabel')}
                        </label>
                        <input
                          type="text"
                          required
                          value={availability}
                          onChange={(e) => setAvailability(e.target.value)}
                          placeholder={t('availabilityPlaceholder')}
                          className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {t('motivationLabel')}
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={motivation}
                        onChange={(e) => setMotivation(e.target.value)}
                        placeholder={t('motivationPlaceholder')}
                        className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    {!user && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            {t('passwordLabel')}
                          </label>
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder={t('passwordMinChars')}
                            className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                            {t('confirmPasswordLabel')}
                          </label>
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder={t('reenterPassword')}
                            className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    )}

                    <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={consentAccepted}
                        onChange={(e) => setConsentAccepted(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                      />
                      <span>{t('volunteerTerms')}</span>
                    </label>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 transition-colors disabled:opacity-50 shadow-sm"
                    >
                      {busy
                        ? t('submittingApp')
                        : reapplyMode
                        ? t('resubmitVolApp')
                        : t('submitVolApp')}
                    </button>
                  </form>
                </>
              )}
            </>
          )}

          <div className="pt-3 border-t border-emerald-900/10 dark:border-emerald-400/10 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
            <button
              type="button"
              onClick={() => onSwitchAuth('register')}
              className="text-emerald-800 dark:text-emerald-400 font-semibold hover:underline"
            >
              {t('registerParticipantInstead')}
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => onSwitchAuth('login')}
                className="hover:underline"
              >
                {t('alreadyRegisteredSignIn')}
              </button>
            )}
          </div>

          <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
            <span>{t('volunteerIsolationNote')}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
