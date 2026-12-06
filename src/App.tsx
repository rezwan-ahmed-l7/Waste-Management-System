import { useCallback, useEffect, useState } from 'react';
import { CompleteRegistrationView } from './components/auth/CompleteRegistrationView';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { DashboardLayout, PortalId } from './components/layout/DashboardLayout';
import { PublicNavTarget } from './components/layout/PublicLayout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeLanguageProvider, useThemeLanguage } from './context/ThemeLanguageContext';
import { ADMIN_UNIFIED_TABS, UnifiedAdminPortal } from './features/admin/UnifiedAdminPortal';
import { CLEANER_TABS, CleanerPortal } from './features/cleaner/CleanerPortal';
import { PARTICIPANT_TABS, ParticipantPortal } from './features/participant/ParticipantPortal';
import { AnnouncementsPage } from './pages/AnnouncementsPage';
import { AuthPage } from './pages/AuthPage';
import { GuidePage } from './pages/GuidePage';
import { LandingPage } from './pages/LandingPage';
import { PublicIssueReportPage } from './pages/PublicIssueReportPage';
import { StationsPage } from './pages/StationsPage';
import { VolunteerApplyPage } from './pages/VolunteerApplyPage';
import { logoutUser } from './services/auth/authService';

type RouteView =
  | PublicNavTarget
  | 'login'
  | 'register_participant'
  | 'register_volunteer'
  | 'portal';

const VIEW_TO_PATH: Record<RouteView, string> = {
  landing: '/',
  zones: '/zones',
  guide: '/guide',
  announcements: '/announcements',
  report_issue: '/report-issue',
  login: '/login',
  register_participant: '/register',
  register_volunteer: '/cleaner-apply',
  portal: '/portal',
};

function pathToView(pathname: string): RouteView {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/zones' || clean === '/stations' || clean === '/leaderboard') return 'zones';
  if (clean === '/guide') return 'guide';
  if (clean === '/announcements') return 'announcements';
  if (clean === '/report-issue') return 'report_issue';
  if (clean === '/login') return 'login';
  if (clean === '/register') return 'register_participant';
  if (clean === '/cleaner-apply' || clean === '/volunteer-apply') return 'register_volunteer';
  if (clean === '/portal') return 'portal';
  return 'landing';
}

function GreenFestApp() {
  const {
    user,
    authReady,
    roleLoading,
    roleLoadError,
    isSuspended,
    effectiveRoles,
    highestPortal,
    volunteerApp,
    retryRoleSync,
    hasRole,
  } = useAuth();
  const { t } = useThemeLanguage();
  const [view, setView] = useState<RouteView>(() =>
    typeof window !== 'undefined' ? pathToView(window.location.pathname) : 'landing'
  );
  const [activePortal, setActivePortal] = useState<PortalId | null>(null);
  const [hasManualPortalSelection, setHasManualPortalSelection] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('overview');

  const navigateView = useCallback((nextView: RouteView) => {
    setView(nextView);
    if (typeof window !== 'undefined') {
      const targetPath = VIEW_TO_PATH[nextView] || '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setView(pathToView(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (authReady && !user && view === 'portal') {
      setHasManualPortalSelection(false);
      setActivePortal(null);
      navigateView('landing');
    }
  }, [authReady, user, view, navigateView]);

  useEffect(() => {
    if (!authReady || roleLoading || !user) return;
    if (!highestPortal) {
      setHasManualPortalSelection(false);
      setActivePortal(null);
      return;
    }
    if (!hasManualPortalSelection || !activePortal || !effectiveRoles.includes(activePortal)) {
      setActivePortal(highestPortal);
    }
  }, [
    authReady,
    roleLoading,
    user,
    highestPortal,
    effectiveRoles,
    activePortal,
    hasManualPortalSelection,
  ]);

  const handlePortalChange = (portal: PortalId) => {
    setHasManualPortalSelection(true);
    setActivePortal(portal);
    setActiveTab('overview');
  };

  const handleAuthSuccess = () => {
    setHasManualPortalSelection(false);
    setActiveTab('overview');
    navigateView('portal');
  };

  const handleEnterPortal = () => {
    setHasManualPortalSelection(false);
    setActiveTab('overview');
    navigateView('portal');
  };

  const handleNavigateAuth = (mode: 'login' | 'register') => {
    navigateView(mode === 'register' ? 'register_participant' : 'login');
  };

  if (view === 'login' || view === 'register_participant') {
    return (
      <AuthPage
        initialMode={view === 'register_participant' ? 'register' : 'login'}
        onBackHome={() => navigateView('landing')}
        onSwitchVolunteerApply={() => navigateView('register_volunteer')}
        onSuccess={handleAuthSuccess}
      />
    );
  }

  if (view === 'register_volunteer') {
    return (
      <VolunteerApplyPage
        onBackHome={() => navigateView('landing')}
        onSwitchAuth={handleNavigateAuth}
        onSuccess={handleAuthSuccess}
      />
    );
  }

  if (view === 'portal') {
    if (!authReady || roleLoading) {
      return (
        <div className="min-h-screen bg-[#f4f7f4] dark:bg-[#0b130f] flex items-center justify-center p-6">
          <div className="neo-card rounded-2xl p-8 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-emerald-700 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              {t('verifyingSession')}
            </p>
          </div>
        </div>
      );
    }

    if (user && roleLoadError) {
      return (
        <div className="min-h-screen bg-[#f4f7f4] dark:bg-[#0b130f] flex items-center justify-center p-6 text-slate-900 dark:text-slate-100">
          <div className="neo-surface rounded-3xl p-8 max-w-md w-full space-y-4">
            <h1 className="text-lg font-bold text-rose-700 dark:text-rose-400">
              {t('roleLoadErrorTitle')}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">{t('roleLoadErrorDesc')}</p>
            <p className="text-xs font-mono text-slate-500 break-words">{roleLoadError}</p>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={retryRoleSync}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900"
              >
                {t('retryRoleCheck')}
              </button>
              <button
                type="button"
                onClick={() => navigateView('landing')}
                className="px-4 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {t('backToHome')}
              </button>
              <button
                type="button"
                onClick={() => logoutUser()}
                className="px-4 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {t('signOut')}
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (user && (effectiveRoles.length === 0 || !highestPortal)) {
      if (volunteerApp) {
        return (
          <VolunteerApplyPage
            onBackHome={() => navigateView('landing')}
            onSwitchAuth={handleNavigateAuth}
            onSuccess={handleAuthSuccess}
          />
        );
      }
      return (
        <CompleteRegistrationView
          onBackHome={() => navigateView('landing')}
          onApplyVolunteer={() => navigateView('register_volunteer')}
          onParticipantComplete={() => setActiveTab('overview')}
        />
      );
    }

    if (user && highestPortal) {
      const safePortal: PortalId =
        activePortal && hasRole(activePortal) ? activePortal : highestPortal;

      const tabs =
        safePortal === 'admin'
          ? ADMIN_UNIFIED_TABS
          : safePortal === 'cleaner'
          ? CLEANER_TABS
          : PARTICIPANT_TABS;

      const currentTab = tabs.some((item) => item.id === activeTab) ? activeTab : tabs[0].id;
      const suspendedLockedWriteTabs = new Set([
        'report_issue',
        'attendance',
        'tasks',
        'issues',
        'maintenance',
        'collection',
      ]);
      const isTabLockedBySuspension =
        isSuspended && safePortal !== 'admin' && suspendedLockedWriteTabs.has(currentTab);

      return (
        <DashboardLayout
          activePortal={safePortal}
          onChangePortal={handlePortalChange}
          activeTab={currentTab}
          onChangeTab={setActiveTab}
          tabs={tabs}
          onGoHome={() => navigateView('landing')}
        >
          {isTabLockedBySuspension ? (
            <div className="neo-card rounded-2xl p-6 space-y-4 border border-rose-200 dark:border-rose-900/60">
              <h2 className="text-base font-semibold text-rose-800 dark:text-rose-300">
                {t('accountSuspendedTitle')}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {t('accountSuspendedDesc')}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className="px-4 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {t('overview')}
              </button>
            </div>
          ) : (
            <>
              {safePortal === 'participant' && (
                <ParticipantPortal activeTab={currentTab} onChangeTab={setActiveTab} />
              )}
              {safePortal === 'cleaner' && (
                <CleanerPortal activeTab={currentTab} onChangeTab={setActiveTab} />
              )}
              {safePortal === 'admin' && (
                <UnifiedAdminPortal activeTab={currentTab} onChangeTab={setActiveTab} />
              )}
            </>
          )}
        </DashboardLayout>
      );
    }
  }

  if (view === 'zones') {
    return (
      <StationsPage
        onNavigateRoute={navigateView}
        onNavigateAuth={handleNavigateAuth}
        onNavigateVolunteerApply={() => navigateView('register_volunteer')}
        onEnterPortal={handleEnterPortal}
      />
    );
  }

  if (view === 'report_issue') {
    return (
      <PublicIssueReportPage
        onNavigateRoute={navigateView}
        onNavigateAuth={handleNavigateAuth}
        onNavigateVolunteerApply={() => navigateView('register_volunteer')}
        onEnterPortal={handleEnterPortal}
      />
    );
  }

  if (view === 'guide') {
    return (
      <GuidePage
        onNavigateRoute={navigateView}
        onNavigateAuth={handleNavigateAuth}
        onNavigateVolunteerApply={() => navigateView('register_volunteer')}
        onEnterPortal={handleEnterPortal}
      />
    );
  }

  if (view === 'announcements') {
    return (
      <AnnouncementsPage
        onNavigateRoute={navigateView}
        onNavigateAuth={handleNavigateAuth}
        onNavigateVolunteerApply={() => navigateView('register_volunteer')}
        onEnterPortal={handleEnterPortal}
      />
    );
  }

  return (
    <LandingPage
      onNavigateRoute={navigateView}
      onNavigateAuth={handleNavigateAuth}
      onNavigateVolunteerApply={() => navigateView('register_volunteer')}
      onEnterPortal={handleEnterPortal}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeLanguageProvider>
        <AuthProvider>
          <GreenFestApp />
        </AuthProvider>
      </ThemeLanguageProvider>
    </ErrorBoundary>
  );
}
