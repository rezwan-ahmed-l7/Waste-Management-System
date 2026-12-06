import React, { useState } from 'react';
import { Globe, Leaf, Menu, Moon, Sun, UserCheck, X } from 'lucide-react';
import { getRoleLabel } from '../../constants/i18n';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';

export type PublicNavTarget =
  | 'landing'
  | 'zones'
  | 'guide'
  | 'announcements'
  | 'report_issue';

interface PublicLayoutProps {
  activeRoute: PublicNavTarget;
  onNavigateRoute: (route: PublicNavTarget) => void;
  onNavigateAuth: (mode: 'login' | 'register') => void;
  onNavigateVolunteerApply: () => void;
  onEnterPortal: () => void;
  children: React.ReactNode;
}

export const PublicLayout: React.FC<PublicLayoutProps> = ({
  activeRoute,
  onNavigateRoute,
  onNavigateAuth,
  onNavigateVolunteerApply,
  onEnterPortal,
  children,
}) => {
  const { user, primaryRole, effectiveRoles, volunteerApp, connectionStatus, campusSettings } =
    useAuth();
  const { theme, toggleTheme, language, setLanguage, t } = useThemeLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const allowAnonymousReports = Boolean(campusSettings?.allow_anonymous_issue_reports);

  const navItems: Array<{ id: PublicNavTarget; label: string }> = [
    { id: 'landing', label: t('home') },
    { id: 'zones', label: t('campusZonesNav') },
    { id: 'guide', label: t('guide') },
    { id: 'announcements', label: t('announcements') },
    ...(allowAnonymousReports ? [{ id: 'report_issue' as const, label: t('reportIssueNav') }] : []),
  ];

  const handleNav = (id: PublicNavTarget) => {
    setMobileMenuOpen(false);
    onNavigateRoute(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-emerald-900/10 dark:border-emerald-400/10 bg-[#f7faf7]/90 dark:bg-[#0e1813]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => handleNav('landing')}
            className="inline-flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 font-display"
          >
            <span className="w-8 h-8 rounded-xl bg-emerald-800 text-white inline-flex items-center justify-center shadow-sm">
              <Leaf className="w-4 h-4" />
            </span>
            {t('brand')}
          </button>

          <nav className="hidden lg:flex items-center gap-1 p-1 rounded-xl neo-inset">
            {navItems.map((item) => {
              const isActive = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`px-3.5 py-1.5 text-sm font-medium rounded-lg transition-all whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-white dark:bg-[#17281f] text-emerald-800 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
              aria-label={language === 'bn' ? 'ভাষা পরিবর্তন করুন' : 'Toggle language'}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-xl neo-btn-secondary text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
            >
              <Globe className="w-3.5 h-3.5" />
              {language === 'en' ? 'বাংলা' : 'EN'}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={language === 'bn' ? 'রঙের থিম পরিবর্তন করুন' : 'Toggle color theme'}
              className="p-2 rounded-xl neo-btn-secondary text-slate-700 dark:text-slate-300 shrink-0"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {user ? (
              <button
                type="button"
                onClick={onEnterPortal}
                className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 transition-colors whitespace-nowrap shrink-0 shadow-sm"
              >
                {effectiveRoles.length > 0
                  ? `${t('getStarted')} (${getRoleLabel(language, primaryRole)})`
                  : volunteerApp
                  ? t('volunteerStatusCta')
                  : t('completeRegistrationCta')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onNavigateVolunteerApply}
                  className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl neo-btn-secondary text-emerald-800 dark:text-emerald-300 whitespace-nowrap shrink-0"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  {t('applyVolunteer')}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateAuth('login')}
                  className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 transition-colors whitespace-nowrap shrink-0 shadow-sm"
                >
                  {t('signIn')}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={language === 'bn' ? 'পাবলিক মেনু খুলুন/বন্ধ করুন' : 'Toggle public menu'}
              className="lg:hidden p-2 rounded-xl neo-btn-secondary"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-emerald-900/10 dark:border-emerald-400/10 bg-[#f7faf7] dark:bg-[#0e1813] px-5 py-4 space-y-3 text-sm">
            <div className="flex flex-col space-y-1 font-medium">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  className={`text-left px-3 py-2 rounded-xl ${
                    activeRoute === item.id
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-emerald-900/5'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-emerald-900/10 dark:border-emerald-400/10 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl neo-btn-secondary"
              >
                <Globe className="w-3.5 h-3.5" />
                {language === 'en' ? 'বাংলা' : 'English'}
              </button>
            </div>

            {!user && (
              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigateAuth('register');
                  }}
                  className="w-full py-2.5 text-center rounded-xl bg-emerald-800 text-white font-semibold"
                >
                  {t('registerAsParticipant')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigateVolunteerApply();
                  }}
                  className="w-full py-2.5 text-center rounded-xl neo-btn-secondary font-semibold"
                >
                  {t('applyVolunteer')}
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {children}
      </main>

      <footer className="border-t border-emerald-900/10 dark:border-emerald-400/10 bg-[#f7faf7] dark:bg-[#0e1813] mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div className="space-y-1">
            <p className="font-semibold text-slate-800 dark:text-slate-200">{t('footerTitle')}</p>
            <p>
              {t('footerCampus')} ·{' '}
              {connectionStatus === 'connected'
                ? t('statusConnected')
                : connectionStatus === 'checking'
                ? t('statusConnecting')
                : t('statusOffline')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-medium">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className="hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors"
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={onNavigateVolunteerApply}
              className="hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors"
            >
              {t('volunteerOnboarding')}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
