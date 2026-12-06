import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Globe,
  Leaf,
  LogOut,
  RefreshCw,
  Send,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { sanitizeText } from '../../schemas/validation';
import {
  completeParticipantRegistration,
  logoutUser,
  resendVerification,
  translateAuthError,
} from '../../services/auth/authService';
import { cleanDisplayText } from '../../utils/display';
import { InlineFeedback } from '../common/DataStates';
import { SearchableSelect } from '../common/SearchableSelect';

interface CompleteRegistrationViewProps {
  onBackHome: () => void;
  onApplyVolunteer: () => void;
  onParticipantComplete: () => void;
}

export const CompleteRegistrationView: React.FC<CompleteRegistrationViewProps> = ({
  onBackHome,
  onApplyVolunteer,
  onParticipantComplete,
}) => {
  const { user, profile, universities, emailVerified, refreshVerification } = useAuth();
  const { language, setLanguage, t } = useThemeLanguage();

  const [fullName, setFullName] = useState(profile?.full_name || user?.displayName || '');
  const [universityId, setUniversityId] = useState(profile?.university_id || 'baust');
  const [department, setDepartment] = useState(profile?.department || 'CSE');
  const [studentId, setStudentId] = useState(profile?.student_id || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [consentAccepted, setConsentAccepted] = useState(false);

  const [busy, setBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (profile || user) {
      setFullName((prev) => prev || profile?.full_name || user?.displayName || '');
      if (profile?.university_id) setUniversityId(profile.university_id);
      setDepartment((prev) => prev || profile?.department || 'CSE');
      setStudentId((prev) => prev || profile?.student_id || '');
      setPhone((prev) => prev || profile?.phone || '');
    }
  }, [profile, user]);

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

  const handleCompleteParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || busy) return;
    setError(null);
    setInfo(null);

    if (sanitizeText(fullName, 100).length < 2) {
      setError(t('errFullNameLength'));
      return;
    }
    if (!consentAccepted) {
      setError(t('errParticipantTerms'));
      return;
    }

    setBusy(true);
    try {
      await completeParticipantRegistration(user, {
        fullName,
        universityId: universityId || 'baust',
        department: department || 'CSE',
        studentId,
        phone,
      });
      setInfo(t('completeRegSuccess'));
      onParticipantComplete();
    } catch (err) {
      setError(translateAuthError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshVerify = async () => {
    setVerifyBusy(true);
    setError(null);
    setInfo(null);
    try {
      const ok = await refreshVerification();
      if (ok) {
        setInfo(t('verifySuccessMsg'));
      } else {
        setError(t('verifyNotYetErr'));
      }
    } catch (err) {
      setError(translateAuthError(err, language));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleResendVerify = async () => {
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
  };

  return (
    <div className="min-h-screen flex flex-col justify-center py-10 px-4 text-slate-900 dark:text-slate-100">
      <div className="max-w-4xl w-full mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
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

          <div className="flex flex-wrap items-center gap-2">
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
            <button
              type="button"
              onClick={() => logoutUser()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary text-slate-700 dark:text-slate-300"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t('signOut')}
            </button>
          </div>
        </div>

        <div className="neo-surface rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold font-display">{t('choosePathTitle')}</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">{t('choosePathSub')}</p>
            {user?.email && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {user.email} · {t('roleUnassigned')}
              </p>
            )}
          </div>

          {!emailVerified && (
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
                  onClick={handleRefreshVerify}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-amber-700 text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('refreshVerification')}
                </button>
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={handleResendVerify}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {t('resendVerification')}
                </button>
              </div>
            </div>
          )}

          <InlineFeedback type="error" message={error} onDismiss={() => setError(null)} />
          <InlineFeedback type="success" message={info} onDismiss={() => setInfo(null)} />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleCompleteParticipant}
              className="lg:col-span-7 neo-card rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-start gap-3">
                <span className="w-9 h-9 rounded-xl bg-emerald-800 text-white inline-flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-base font-bold">{t('chooseParticipantTitle')}</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {t('chooseParticipantDesc')}
                  </p>
                </div>
              </div>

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
                    className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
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
                    className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <SearchableSelect
                label={t('universityLabel')}
                value={universityId}
                onChange={setUniversityId}
                options={universityOptions}
                placeholder={t('selectCampusPlaceholder')}
                searchPlaceholder={t('searchUniversity')}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('studentIdOptional')}
                  </label>
                  <input
                    type="text"
                    value={studentId}
                    onChange={(e) => setStudentId(e.target.value)}
                    placeholder="20240101001"
                    className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('phoneOptional')}
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+8801..."
                    className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>{t('participantTerms')}</span>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 transition-colors disabled:opacity-50"
              >
                {busy ? t('pleaseWait') : t('chooseParticipantBtn')}
              </button>
            </form>

            <div className="lg:col-span-5 neo-card rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <span className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 inline-flex items-center justify-center">
                  <UserCheck className="w-4 h-4" />
                </span>
                <h2 className="text-base font-bold">{t('chooseVolunteerTitle')}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t('chooseVolunteerDesc')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('volunteerIsolationNote')}
                </p>
              </div>
              <button
                type="button"
                onClick={onApplyVolunteer}
                className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl neo-btn-secondary text-emerald-800 dark:text-emerald-300"
              >
                {t('chooseVolunteerBtn')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
