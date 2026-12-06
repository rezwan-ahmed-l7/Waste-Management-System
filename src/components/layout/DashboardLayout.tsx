import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  Globe,
  Home,
  Leaf,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { getRoleLabel } from '../../constants/i18n';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { logoutUser, resendVerification } from '../../services/auth/authService';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import { AppNotification, NotificationCategory } from '../../types/models';
import { cleanDisplayText } from '../../utils/display';
import { CanonicalRole, timestampToMillis } from '../../utils/workflow';
import { InlineFeedback } from '../common/DataStates';

export type PortalId = CanonicalRole;

interface DashboardLayoutProps {
  activePortal: PortalId;
  onChangePortal: (portal: PortalId) => void;
  activeTab: string;
  onChangeTab: (tab: string) => void;
  tabs: Array<{ id: string; label: string }>;
  onSelectNotification?: (notification: AppNotification) => void;
  onGoHome: () => void;
  children: React.ReactNode;
}

function getTabTranslationKey(portal: PortalId, tabId: string): string | undefined {
  if (tabId === 'overview') {
    return portal === 'admin' ? 'tabOverviewAnalytics' : 'tabOverview';
  }
  const map: Record<string, string> = {
    // Participant BAUST tabs
    report_issue: 'tabReportIssue',
    track_reports: 'tabTrackReports',
    campus_zones: 'tabCampusZones',
    waste_guide: 'tabWasteGuide',
    announcements: 'tabAnnouncements',
    profile: 'tabProfileAccount',

    // Cleaner 9 mobile-first tabs
    attendance: 'tabCleanerAttendance',
    tasks: 'tabCleaningTasks',
    zones: 'tabAssignedZonesBins',
    issues: 'tabAssignedIssues',
    maintenance: 'tabMaintenanceTasks',
    collection: 'tabWasteCollection',
    notices: 'tabCleanerNotices',
    history: 'tabCleanerHistory',

    // Admin 17 tabs
    zones_buildings: 'tabAdminZonesBuildings',
    floors_areas: 'tabAdminFloorsAreas',
    dustbins: 'tabAdminDustbins',
    cleaners: 'tabAdminCleaners',
    assignments: 'tabAdminAssignments',
    schedules: 'tabAdminSchedules',
    waste_collection: 'tabAdminWasteCollection',
    collection_point: 'tabAdminCollectionPoint',
    analytics: 'tabAdminAnalytics',
    notifications: 'tabAdminNotifications',
    audit_logs: 'tabAuditLogs',
    settings: 'tabAdminSettings',
  };
  return map[tabId];
}

function getTabNotificationCategories(
  portal: PortalId,
  tabId: string
): NotificationCategory[] {
  if (portal === 'admin') {
    if (tabId === 'cleaners') return ['volunteer_apps'];
    if (tabId === 'tasks' || tabId === 'issues' || tabId === 'maintenance') return ['contributions'];
    if (tabId === 'settings') return ['governance', 'system'];
    if (tabId === 'notifications') return ['announcements', 'governance', 'system'];
  }
  if (portal === 'cleaner') {
    if (tabId === 'tasks' || tabId === 'issues' || tabId === 'maintenance') return ['contributions'];
    if (tabId === 'notices') return ['announcements'];
  }
  if (portal === 'participant') {
    if (tabId === 'track_reports') return ['contributions'];
    if (tabId === 'announcements') return ['announcements'];
  }
  return [];
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  activePortal,
  onChangePortal,
  activeTab,
  onChangeTab,
  tabs,
  onSelectNotification,
  onGoHome,
  children,
}) => {
  const {
    user,
    emailVerified,
    isSuspended,
    isSuperAdmin,
    profile,
    effectiveRoles,
    primaryRole,
    notifications,
    unreadNotificationCount,
    markNotificationAsRead,
    markAllNotificationsRead,
    markCategoryNotificationsRead,
    refreshVerification,
    hasRole,
  } = useAuth();
  const { theme, toggleTheme, language, setLanguage, t } = useThemeLanguage();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifBusy, setNotifBusy] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [verifyErr, setVerifyErr] = useState<string | null>(null);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(event.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notifOpen]);

  const portalOptions: Array<{ id: PortalId; label: string }> = [
    { id: 'participant', label: getRoleLabel(language, 'participant') },
    { id: 'cleaner', label: getRoleLabel(language, 'cleaner') },
    { id: 'admin', label: getRoleLabel(language, isSuperAdmin ? 'super_admin' : 'admin') },
  ];

  const permittedPortals = portalOptions.filter((p) => hasRole(p.id));

  const getTabLabel = (tab: { id: string; label: string }) => {
    const key = getTabTranslationKey(activePortal, tab.id);
    return key ? t(key) : tab.label;
  };

  const unreadCategories = useMemo(() => {
    const set = new Set<NotificationCategory>();
    notifications.forEach((n) => {
      if (!n.is_read) set.add(n.category);
    });
    return set;
  }, [notifications]);

  const tabHasUnreadDot = (tabId: string): boolean => {
    const cats = getTabNotificationCategories(activePortal, tabId);
    return cats.some((cat) => unreadCategories.has(cat));
  };

  const handleTabSelect = (tabId: string) => {
    onChangeTab(tabId);
    const cats = getTabNotificationCategories(activePortal, tabId);
    if (cats.some((cat) => unreadCategories.has(cat))) {
      void markCategoryNotificationsRead(cats).catch((err) => {
        console.warn('Could not mark tab notifications read:', err);
      });
    }
  };

  const handleNotificationClick = async (n: AppNotification) => {
    setNotifOpen(false);
    if (onSelectNotification) {
      onSelectNotification(n);
    } else if (n.target_tab) {
      onChangeTab(n.target_tab);
    }
    if (!n.is_read) {
      try {
        await markNotificationAsRead(n.id);
      } catch (err) {
        console.warn('Could not mark notification read:', err);
      }
    }
  };

  const handleMarkAllRead = async () => {
    if (notifBusy || unreadNotificationCount === 0) return;
    setNotifBusy(true);
    try {
      await markAllNotificationsRead();
    } catch (err) {
      console.warn('Mark all notifications read failed:', err);
    } finally {
      setNotifBusy(false);
    }
  };

  const formatNotifTime = (ts: AppNotification['created_at']) => {
    const ms = timestampToMillis(ts);
    if (!ms) return t('justNow');
    return new Date(ms).toLocaleString();
  };

  const handleRefreshVerify = async () => {
    setVerifyBusy(true);
    setVerifyErr(null);
    setVerifyMsg(null);
    try {
      const ok = await refreshVerification();
      if (ok) {
        setVerifyMsg(t('verifySuccessMsg'));
      } else {
        setVerifyErr(t('verifyNotYetErr'));
      }
    } catch (err) {
      setVerifyErr(formatFriendlyFirestoreError(err, language));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleResendVerify = async () => {
    setVerifyBusy(true);
    setVerifyErr(null);
    setVerifyMsg(null);
    try {
      await resendVerification();
      setVerifyMsg(t('verifyResentMsg'));
    } catch (err) {
      setVerifyErr(formatFriendlyFirestoreError(err, language));
    } finally {
      setVerifyBusy(false);
    }
  };

  const activeTabObj = tabs.find((item) => item.id === activeTab);
  const activeTabLabel = activeTabObj ? getTabLabel(activeTabObj) : activeTab;
  const primaryRoleLabel = getRoleLabel(language, primaryRole);
  const activePortalLabel = getRoleLabel(language, activePortal);
  const displayName = cleanDisplayText(profile?.full_name) || user?.email || '';

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:flex-col lg:w-68 border-r border-emerald-900/10 dark:border-emerald-400/10 bg-[#f7faf7] dark:bg-[#0e1813] shrink-0">
        <div className="px-5 py-4 border-b border-emerald-900/10 dark:border-emerald-400/10 flex items-center justify-between">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-2 text-lg font-bold font-display tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
          >
            <span className="w-7 h-7 rounded-lg bg-emerald-800 text-white inline-flex items-center justify-center">
              <Leaf className="w-4 h-4" />
            </span>
            {t('brand')}
          </button>
          <button
            type="button"
            onClick={onGoHome}
            title={t('publicHome')}
            aria-label={t('publicHome')}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-xl neo-btn-secondary text-slate-700 dark:text-slate-300"
          >
            <Home className="w-3.5 h-3.5" />
            {t('home')}
          </button>
        </div>

        {/* Role Portal Selector */}
        <div className="p-4 border-b border-emerald-900/10 dark:border-emerald-400/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t('authorizedPortals')}
            </p>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
              {primaryRoleLabel}
            </span>
          </div>
          <div className="space-y-1">
            {permittedPortals.map((portal) => (
              <button
                key={portal.id}
                type="button"
                onClick={() => onChangePortal(portal.id)}
                className={`w-full text-left px-3 py-2 text-sm font-medium rounded-xl transition-all ${
                  activePortal === portal.id
                    ? 'bg-emerald-800 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-emerald-900/5 dark:hover:bg-white/5'
                }`}
              >
                {portal.label}
              </button>
            ))}
          </div>
        </div>

        {/* Portal Tabs */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {tabs.map((tab) => {
            const hasDot = tabHasUnreadDot(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabSelect(tab.id)}
                className={`w-full flex items-center justify-between gap-2 text-left px-3 py-2 text-sm rounded-xl transition-colors ${
                  activeTab === tab.id
                    ? 'neo-card font-semibold text-emerald-800 dark:text-emerald-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-emerald-900/5 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="truncate">{getTabLabel(tab)}</span>
                {hasDot && (
                  <span
                    aria-label={t('newLabel')}
                    className="w-2 h-2 rounded-full bg-rose-600 shrink-0 ring-2 ring-rose-600/20"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-emerald-900/10 dark:border-emerald-400/10 space-y-3">
          <div className="text-xs space-y-0.5">
            <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {displayName}
            </p>
            <p className="text-emerald-800 dark:text-emerald-400 font-medium truncate">
              {t('primaryRoleLabel')}: {primaryRoleLabel}
            </p>
            <p className="text-slate-500 dark:text-slate-400 truncate">
              {effectiveRoles.map((r) => getRoleLabel(language, r)).join(' · ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => logoutUser()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl neo-btn-secondary text-slate-700 dark:text-slate-300"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t('signOut')}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative w-72 max-w-full bg-[#f7faf7] dark:bg-[#0e1813] h-full flex flex-col border-r border-emerald-900/10 dark:border-emerald-400/10 z-10">
            <div className="px-4 py-3 border-b border-emerald-900/10 dark:border-emerald-400/10 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  onGoHome();
                  setMobileNavOpen(false);
                }}
                className="font-bold font-display text-slate-900 dark:text-slate-100"
              >
                {t('brand')}
              </button>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label={t('close')}
                className="p-1.5 rounded-xl neo-btn-secondary text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-4 py-2.5 border-b border-emerald-900/10 dark:border-emerald-400/10 flex items-center justify-between text-xs">
              <span className="font-semibold text-emerald-800 dark:text-emerald-400">
                {primaryRoleLabel}
              </span>
              <button
                type="button"
                onClick={() => {
                  onGoHome();
                  setMobileNavOpen(false);
                }}
                className="inline-flex items-center gap-1 font-medium text-slate-600 dark:text-slate-300 hover:underline"
              >
                <Home className="w-3.5 h-3.5" />
                {t('publicHome')}
              </button>
            </div>
            <div className="p-4 border-b border-emerald-900/10 dark:border-emerald-400/10 space-y-1">
              {permittedPortals.map((portal) => (
                <button
                  key={portal.id}
                  type="button"
                  onClick={() => {
                    onChangePortal(portal.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 text-sm font-medium rounded-xl ${
                    activePortal === portal.id
                      ? 'bg-emerald-800 text-white'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {portal.label}
                </button>
              ))}
            </div>
            <nav className="flex-1 overflow-y-auto p-4 space-y-1">
              {tabs.map((tab) => {
                const hasDot = tabHasUnreadDot(tab.id);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      onChangeTab(tab.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 text-left px-3 py-2.5 min-h-[44px] text-sm rounded-xl ${
                      activeTab === tab.id
                        ? 'neo-card font-semibold text-emerald-800 dark:text-emerald-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="truncate">{getTabLabel(tab)}</span>
                    {hasDot && (
                      <span
                        aria-label={t('newLabel')}
                        className="w-2 h-2 rounded-full bg-rose-600 shrink-0"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-emerald-900/10 dark:border-emerald-400/10 space-y-2">
              <p className="text-xs text-slate-600 dark:text-slate-400 truncate">{displayName}</p>
              <button
                type="button"
                onClick={() => logoutUser()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-xl neo-btn-secondary"
              >
                <LogOut className="w-3.5 h-3.5" />
                {t('signOut')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 border-b border-emerald-900/10 dark:border-emerald-400/10 bg-[#f7faf7]/90 dark:bg-[#0e1813]/90 backdrop-blur-md px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label={language === 'bn' ? 'মেনু খুলুন' : 'Open menu'}
              className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-2 rounded-xl neo-btn-secondary"
            >
              <Menu className="w-4 h-4" />
            </button>
            {activeTab !== 'overview' && (
              <button
                type="button"
                onClick={() => onChangeTab('overview')}
                className="hidden sm:inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t('overview')}
              </button>
            )}
            <div className="text-sm truncate flex items-center gap-2">
              <button
                type="button"
                onClick={onGoHome}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hidden md:inline"
              >
                {t('home')}
              </button>
              <span className="text-slate-400 hidden md:inline">/</span>
              <span className="text-slate-500 dark:text-slate-400">{activePortalLabel}</span>
              <span className="text-slate-400">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeTabLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
              <ShieldCheck className="w-3.5 h-3.5" />
              {primaryRoleLabel}
            </span>

            {/* Real-time Notification Bell */}
            <div className="relative" ref={notifContainerRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label={t('notificationsTitle')}
                className="relative p-2 rounded-xl neo-btn-secondary shrink-0"
              >
                <Bell className="w-4 h-4" />
                {unreadNotificationCount > 0 && (
                  <span
                    aria-label={t('unreadLabel', { count: unreadNotificationCount })}
                    className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow-sm"
                  >
                    {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label={t('notificationsTitle')}
                  className="absolute right-0 mt-2 w-80 sm:w-96 max-h-[75vh] flex flex-col neo-surface rounded-2xl border border-emerald-900/15 dark:border-emerald-400/15 shadow-xl overflow-hidden z-40"
                >
                  <div className="px-4 py-3 border-b border-emerald-900/10 dark:border-emerald-400/10 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold">{t('notificationsTitle')}</p>
                      <p className="text-[11px] text-slate-500">
                        {t('unreadLabel', { count: unreadNotificationCount })}
                      </p>
                    </div>
                    {unreadNotificationCount > 0 && (
                      <button
                        type="button"
                        disabled={notifBusy}
                        onClick={handleMarkAllRead}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg neo-btn-secondary disabled:opacity-50"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        {t('markAllRead')}
                      </button>
                    )}
                  </div>

                  <div className="overflow-y-auto divide-y divide-emerald-900/10 dark:divide-white/5">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center space-y-1">
                        <p className="text-sm font-semibold">{t('noNotificationsTitle')}</p>
                        <p className="text-xs text-slate-500">{t('noNotificationsDesc')}</p>
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => void handleNotificationClick(n)}
                          className={`w-full text-left px-4 py-3 transition-colors hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30 flex items-start gap-2.5 ${
                            !n.is_read ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                              !n.is_read ? 'bg-rose-600' : 'bg-transparent'
                            }`}
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {language === 'bn' ? n.title_bn : n.title}
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400 leading-snug">
                              {language === 'bn' ? n.message_bn : n.message}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {formatNotifTime(n.created_at)}
                            </p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onGoHome}
              className="lg:hidden inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-xl neo-btn-secondary whitespace-nowrap"
            >
              <Home className="w-3.5 h-3.5" />
              {t('home')}
            </button>
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl neo-btn-secondary whitespace-nowrap shrink-0"
            >
              <Globe className="w-3.5 h-3.5" />
              {language === 'en' ? 'বাংলা' : 'EN'}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={language === 'bn' ? 'থিম পরিবর্তন করুন' : 'Toggle theme'}
              className="p-2 rounded-xl neo-btn-secondary shrink-0"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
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
              <InlineFeedback
                type="error"
                message={verifyErr}
                onDismiss={() => setVerifyErr(null)}
              />
              <InlineFeedback
                type="success"
                message={verifyMsg}
                onDismiss={() => setVerifyMsg(null)}
              />
            </div>
          )}

          {isSuspended && (
            <div className="neo-card rounded-2xl p-4 border border-rose-300/80 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/50 space-y-1.5">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                    {t('accountSuspendedTitle')}
                  </p>
                  <p className="text-xs text-rose-800 dark:text-rose-300">
                    {t('accountSuspendedDesc')}
                  </p>
                </div>
              </div>
            </div>
          )}

          {children}
        </main>
      </div>
    </div>
  );
};
