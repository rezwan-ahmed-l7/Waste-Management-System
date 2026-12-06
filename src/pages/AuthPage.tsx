import React, { useMemo, useState } from 'react';
import { ArrowLeft, Globe, Leaf, MailCheck, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useThemeLanguage } from '../context/ThemeLanguageContext';
import { isValidEmail, sanitizeText } from '../schemas/validation';
import {
  loginWithEmail,
  loginWithGoogle,
  logoutUser,
  registerWithEmail,
  resetPassword,
  translateAuthError,
} from '../services/auth/authService';
import { cleanDisplayText } from '../utils/display';
import { InlineFeedback } from '../components/common/DataStates';
import { SearchableSelect } from '../components/common/SearchableSelect';

interface AuthPageProps {
  initialMode?: 'login' | 'register';
  onBackHome: () => void;
  onSwitchVolunteerApply: () => void;
  onSuccess: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode = 'login',
  onBackHome,
  onSwitchVolunteerApply,
  onSuccess,
}) => {
  const { user, universities, effectiveRoles } = useAuth();
  const { language, setLanguage, t } = useThemeLanguage();
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [universityId, setUniversityId] = useState('baust');
  const [department, setDepartment] = useState('CSE');
  const [studentId, setStudentId] = useState('');
  const [phone, setPhone] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (!isValidEmail(email)) {
      setError(t('errInvalidEmail'));
      return;
    }

    setBusy(true);
    try {
      if (mode === 'reset') {
        await resetPassword(email);
        setInfo(t('infoResetSent'));
      } else if (mode === 'login') {
        if (password.length < 6) {
          setError(t('errPasswordLength'));
          setBusy(false);
          return;
        }
        await loginWithEmail(email, password);
        onSuccess();
      } else {
        if (sanitizeText(fullName, 100).length < 2) {
          setError(t('errFullNameLength'));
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
        if (!consentAccepted) {
          setError(t('errParticipantTerms'));
          setBusy(false);
          return;
        }
        await registerWithEmail({
          email,
          password,
          fullName,
          universityId: universityId || 'baust',
          department: department || 'CSE',
          studentId,
          phone,
        });
        setInfo(t('infoParticipantCreated'));
        onSuccess();
      }
    } catch (err) {
      setError(translateAuthError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await loginWithGoogle({
        assignParticipantRole: mode === 'register',
        ...(mode === 'register'
          ? {
              universityId: universityId || 'baust',
              department: department.trim() || 'CSE',
              studentId: studentId.trim() || undefined,
              phone: phone.trim() || undefined,
            }
          : {}),
      });
      onSuccess();
    } catch (err) {
      setError(translateAuthError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center py-10 px-4 text-slate-900 dark:text-slate-100">
      <div className="max-w-md w-full mx-auto space-y-6">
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
              {mode === 'login'
                ? t('signInTitle')
                : mode === 'register'
                ? t('registerTitle')
                : t('resetTitle')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {mode === 'login'
                ? t('signInSub')
                : mode === 'register'
                ? t('registerSub')
                : t('resetSub')}
            </p>
          </div>

          <InlineFeedback type="error" message={error} onDismiss={() => setError(null)} />
          <InlineFeedback type="success" message={info} onDismiss={() => setInfo(null)} />

          {user && !busy && (
            <div className="neo-card rounded-2xl p-4 space-y-3 border border-emerald-500/20">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t('alreadySignedInTitle')}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {user.email} · {t('alreadySignedInDesc')}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onSuccess}
                  className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900"
                >
                  {effectiveRoles.length > 0
                    ? t('openPortalDashboard')
                    : t('completeRegistrationCta')}
                </button>
                <button
                  type="button"
                  onClick={() => logoutUser()}
                  className="px-3.5 py-2 text-xs font-semibold rounded-xl neo-btn-secondary text-slate-700 dark:text-slate-300"
                >
                  {t('signOut')}
                </button>
              </div>
            </div>
          )}

          {mode !== 'reset' && (
            <>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={busy}
                className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl neo-btn-secondary flex items-center justify-center gap-2 text-slate-800 dark:text-slate-100"
              >
                {t('continueWithGoogle')}
              </button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-emerald-900/10 dark:border-emerald-400/10" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="px-3 bg-[#f7faf7] dark:bg-[#13211a] text-slate-500 rounded-full">
                    {t('orContinueEmail')}
                  </span>
                </div>
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('fullNameLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Tanvir Ahmed"
                    className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
                  />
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
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('emailLabel')}
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@baust.edu.bd"
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
              />
            </div>

            {mode !== 'reset' && (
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
            )}

            {mode === 'register' && (
              <>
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

                <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  <span>{t('participantTerms')}</span>
                </label>
              </>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 transition-colors disabled:opacity-50 shadow-sm"
            >
              {busy
                ? t('pleaseWait')
                : mode === 'login'
                ? t('signIn')
                : mode === 'register'
                ? t('registerAsParticipant')
                : t('sendResetEmail')}
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 text-xs text-slate-600 dark:text-slate-400 border-t border-emerald-900/10 dark:border-emerald-400/10">
            {mode === 'login' ? (
              <>
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className="text-emerald-800 dark:text-emerald-400 font-semibold hover:underline"
                >
                  {t('registerTitle')}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('reset')}
                  className="hover:underline"
                >
                  {t('forgotPassword')}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setMode('login')}
                className="text-emerald-800 dark:text-emerald-400 font-semibold hover:underline"
              >
                {t('alreadyHaveAccount')}
              </button>
            )}
          </div>

          <div className="pt-2 border-t border-emerald-900/10 dark:border-emerald-400/10 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">{t('wantVerifyWeights')}</span>
            <button
              type="button"
              onClick={onSwitchVolunteerApply}
              className="inline-flex items-center gap-1 font-semibold text-emerald-800 dark:text-emerald-400 hover:underline"
            >
              <UserCheck className="w-3.5 h-3.5" />
              {t('applyVolunteer')}
            </button>
          </div>

          <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
            <MailCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
            <span>{t('emailVerifyNotice')}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
