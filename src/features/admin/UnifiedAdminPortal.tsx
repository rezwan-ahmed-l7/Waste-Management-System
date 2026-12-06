import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import { subscribeCleanerAssignments } from '../../services/firestore/assignmentsService';
import {
  subscribeAllAttendanceRecords,
  subscribeAttendanceWindows,
} from '../../services/firestore/attendanceService';
import { initializeBaustCampusConfig } from '../../services/firestore/campusLocationService';
import {
  subscribeAllWasteCollectionRecords,
  subscribeCollectionPointTransfers,
} from '../../services/firestore/collectionPointService';
import { subscribeAllIssueReports } from '../../services/firestore/issuesService';
import { subscribeAllMaintenanceTasks } from '../../services/firestore/maintenanceService';
import {
  saveSystemConfig,
  subscribeAllUserRoles,
  subscribeAllUsers,
  subscribeAnnouncements,
  subscribeAuditLogs,
  subscribeVolunteers,
} from '../../services/firestore/operationsService';
import {
  subscribeAllCleaningTasks,
  subscribeCleaningSchedules,
} from '../../services/firestore/schedulesAndTasksService';
import {
  Announcement,
  AttendanceWindow,
  AuditLogEntry,
  CampusAttendanceRecord,
  CleanerAssignment,
  CleaningSchedule,
  CleaningTask,
  CollectionPointTransfer,
  IssueReport,
  MaintenanceTask,
  UserProfile,
  UserRoleDoc,
  VolunteerProfile,
  WasteCollectionRecord,
} from '../../types/models';
import {
  BAUST_PROPOSED_ASSIGNMENT_SLOTS,
  formatLocalDateYmd,
  isCleaningTaskOverdue,
  isIssueReportOverdue,
  isMaintenanceTaskOverdue,
} from '../../utils/campusOps';
import { EmptyState, InlineFeedback, StatusLabel } from '../../components/common/DataStates';
import { AdminAnalyticsAuditSettingsSection } from './AdminAnalyticsAuditSettingsSection';
import { AdminAttendanceSection } from './AdminAttendanceSection';
import { AdminCleanersAssignmentsSection } from './AdminCleanersAssignmentsSection';
import { AdminIssuesMaintenanceSection } from './AdminIssuesMaintenanceSection';
import { AdminLocationsSection } from './AdminLocationsSection';
import { AdminSchedulesTasksSection } from './AdminSchedulesTasksSection';
import { AdminWasteCollectionSection } from './AdminWasteCollectionSection';

export const ADMIN_UNIFIED_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'zones_buildings', label: 'Zones & Buildings' },
  { id: 'floors_areas', label: 'Floors & Areas' },
  { id: 'dustbins', label: 'Dustbins' },
  { id: 'cleaners', label: 'Cleaners' },
  { id: 'assignments', label: 'Assignments' },
  { id: 'schedules', label: 'Schedules' },
  { id: 'tasks', label: 'Cleaning Tasks' },
  { id: 'attendance', label: 'Attendance Windows' },
  { id: 'issues', label: 'Issue Reports' },
  { id: 'maintenance', label: 'Maintenance & Grounds' },
  { id: 'waste_collection', label: 'Waste Collection Logs' },
  { id: 'collection_point', label: 'Collection Point Transfers' },
  { id: 'analytics', label: 'Reports & Analytics' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'audit_logs', label: 'Audit Logs' },
  { id: 'settings', label: 'System Settings' },
];

export const UnifiedAdminPortal: React.FC<{
  activeTab: string;
  onChangeTab?: (tab: string) => void;
}> = ({ activeTab, onChangeTab }) => {
  const {
    isSuperAdmin,
    campusZones,
    campusBuildings,
    campusFloors,
    campusAreas,
    dustbins,
    campusWasteCategories,
    campusSettings,
    systemConfig,
    notifications,
    connectionStatus,
  } = useAuth();
  const { language, t } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [roleDocs, setRoleDocs] = useState<UserRoleDoc[]>([]);
  const [volunteers, setVolunteers] = useState<VolunteerProfile[]>([]);
  const [assignments, setAssignments] = useState<CleanerAssignment[]>([]);
  const [schedules, setSchedules] = useState<CleaningSchedule[]>([]);
  const [tasks, setTasks] = useState<CleaningTask[]>([]);
  const [windows, setWindows] = useState<AttendanceWindow[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<CampusAttendanceRecord[]>([]);
  const [issues, setIssues] = useState<IssueReport[]>([]);
  const [maintenanceTasks, setMaintenanceTasks] = useState<MaintenanceTask[]>([]);
  const [collectionRecords, setCollectionRecords] = useState<WasteCollectionRecord[]>([]);
  const [transfers, setTransfers] = useState<CollectionPointTransfer[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const unsubs = [
      subscribeAllUsers(setUsers),
      subscribeAllUserRoles(setRoleDocs),
      subscribeVolunteers(setVolunteers),
      subscribeCleanerAssignments(setAssignments),
      subscribeCleaningSchedules(setSchedules),
      subscribeAllCleaningTasks(setTasks),
      subscribeAttendanceWindows(setWindows),
      subscribeAllAttendanceRecords(setAttendanceRecords),
      subscribeAllIssueReports(setIssues),
      subscribeAllMaintenanceTasks(setMaintenanceTasks),
      subscribeAllWasteCollectionRecords(setCollectionRecords),
      subscribeCollectionPointTransfers(setTransfers),
      subscribeAnnouncements(false, setAnnouncements),
      subscribeAuditLogs(setAuditLogs),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  const todayYmd = formatLocalDateYmd();
  const overviewMetrics = useMemo(() => {
    const todayTasks = tasks.filter((tk) => tk.task_date === todayYmd && tk.status !== 'cancelled');
    const todayDone = todayTasks.filter(
      (tk) => tk.status === 'completed' || tk.status === 'verified'
    ).length;
    const overdueTasks = tasks.filter((tk) => isCleaningTaskOverdue(tk)).length;
    const overdueIssues = issues.filter((i) => isIssueReportOverdue(i)).length;
    const overdueMaint = maintenanceTasks.filter((m) => isMaintenanceTaskOverdue(m)).length;
    const openIssues = issues.filter(
      (i) => !i.is_deleted && ['open', 'assigned', 'in_progress', 'reopened'].includes(i.status)
    ).length;
    const activeBins = dustbins.filter((b) => b.active && b.status === 'active').length;
    const problemBins = dustbins.filter((b) =>
      ['full', 'damaged', 'missing', 'under_maintenance'].includes(b.status)
    ).length;
    const unassignedSlots = BAUST_PROPOSED_ASSIGNMENT_SLOTS.filter((slot) => {
      const m = assignments.find((a) => a.id === slot.id);
      return !m || !m.cleaner_uid;
    }).length;
    const approvedCleaners = volunteers.filter(
      (v) => v.volunteer_status === 'approved' && !v.is_deleted
    ).length;
    const pendingApps = volunteers.filter(
      (v) => v.volunteer_status === 'pending' && !v.is_deleted
    ).length;
    const openWindows = windows.filter((w) => w.status === 'open').length;

    return {
      todayTasks: todayTasks.length,
      todayDone,
      overdueTasks,
      overdueIssues,
      overdueMaint,
      openIssues,
      activeBins,
      problemBins,
      unassignedSlots,
      approvedCleaners,
      pendingApps,
      openWindows,
    };
  }, [tasks, issues, maintenanceTasks, dustbins, assignments, volunteers, windows, todayYmd]);

  const handleQuickInit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await initializeBaustCampusConfig();
      setSuccess(
        tr(
          `BAUST Campus Initialization complete (${res.totalCreated} created, ${res.totalSkipped} existing skipped).`,
          `BAUST ক্যাম্পাস কনফিগারেশন সম্পন্ন (${res.totalCreated}টি তৈরি, ${res.totalSkipped}টি স্কিপ)।`
        )
      );
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePlatformMaintenance = async () => {
    if (!systemConfig) return;
    setBusy(true);
    setError(null);
    try {
      const nextStatus =
        systemConfig.platform_status === 'operational' ? 'maintenance' : 'operational';
      await saveSystemConfig({
        platform_status: nextStatus,
        points_per_kg: systemConfig.points_per_kg,
        rounding_mode: systemConfig.rounding_mode,
      });
      setSuccess(
        tr(`Platform mode set to ${nextStatus}.`, `প্ল্যাটফর্ম মোড ${nextStatus}-এ নির্ধারিত হয়েছে।`)
      );
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const navigate = (tab: string) => {
    onChangeTab?.(tab);
  };

  return (
    <div className="space-y-6">
      <InlineFeedback type="error" message={error} onDismiss={() => setError(null)} />
      <InlineFeedback type="success" message={success} onDismiss={() => setSuccess(null)} />

      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Campus Setup Warning / Quick Initialize */}
          {campusZones.length === 0 && (
            <div className="neo-surface rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border border-amber-300/60 dark:border-amber-800/60">
              <div className="space-y-1">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-amber-600" />
                  {tr('BAUST Campus Operations Setup Pending', 'BAUST ক্যাম্পাস সেটআপ অপেক্ষমাণ')}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {tr(
                    'Initialize the 5 zones, 4 buildings, 6 Academic Building floors (GF–F5), 11 areas, 40 dustbins, 3 waste categories, and 3 daily rounds.',
                    '৫টি জোন, ৪টি ভবন, ৬টি তলা (GF–F5), ১১টি এলাকা, ৪০টি ডাস্টবিন এবং ৩টি দৈনিক রাউন্ড সেটআপ করুন।'
                  )}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleQuickInit()}
                className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50 shrink-0 min-h-[44px]"
              >
                {busy ? t('processing') : t('initBaustBtn')}
              </button>
            </div>
          )}

          {/* Primary KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="neo-card rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{tr('Zones / Floors', 'জোন / তলা')}</span>
                <Building2 className="w-4 h-4 text-emerald-700" />
              </div>
              <p className="text-2xl font-bold font-mono">
                {campusZones.length} / {campusFloors.length}
              </p>
              <p className="text-[11px] text-slate-500">
                {campusBuildings.length} {tr('buildings', 'ভবন')} · {campusAreas.length} {tr('areas', 'এলাকা')}
              </p>
            </div>

            <div className="neo-card rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{tr('Campus Dustbins', 'ডাস্টবিন অবস্থা')}</span>
                <Trash2 className="w-4 h-4 text-emerald-700" />
              </div>
              <p className="text-2xl font-bold font-mono">
                {overviewMetrics.activeBins}/{dustbins.length}
              </p>
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                {overviewMetrics.problemBins} {tr('full/damaged/missing', 'সমস্যাযুক্ত ডাস্টবিন')}
              </p>
            </div>

            <div className="neo-card rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{tr("Today's Cleaning Rounds", 'আজকের পরিচ্ছন্নতা')}</span>
                <ClipboardCheck className="w-4 h-4 text-emerald-700" />
              </div>
              <p className="text-2xl font-bold font-mono">
                {overviewMetrics.todayDone}/{overviewMetrics.todayTasks}
              </p>
              <p className="text-[11px] text-rose-700 dark:text-rose-400">
                {overviewMetrics.overdueTasks} {tr('overdue tasks', 'বিলম্বিত কাজ')}
              </p>
            </div>

            <div className="neo-card rounded-2xl p-4 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{tr('Open Campus Issues', 'খোলা সমস্যা রিপোর্ট')}</span>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold font-mono">{overviewMetrics.openIssues}</p>
              <p className="text-[11px] text-slate-500">
                {overviewMetrics.overdueIssues} {tr('overdue', 'বিলম্বিত')} · {overviewMetrics.overdueMaint}{' '}
                {tr('maint overdue', 'রক্ষণাবেক্ষণ বিলম্বিত')}
              </p>
            </div>
          </div>

          {/* Operational Action Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="neo-card rounded-2xl p-5 space-y-3 text-xs">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600" />
                {tr('Staffing & Onboarding Alerts', 'ক্লিনার ও দায়িত্ব সতর্কতা')}
              </h3>
              <p>
                {tr('Approved Cleaners:', 'অনুমোদিত ক্লিনার:')} <strong className="font-mono">{overviewMetrics.approvedCleaners}</strong>
              </p>
              <p>
                {tr('Pending Applications:', 'অপেক্ষমাণ আবেদন:')} <strong className="font-mono">{overviewMetrics.pendingApps}</strong>
              </p>
              <p className={overviewMetrics.unassignedSlots > 0 ? 'text-amber-700 dark:text-amber-400 font-semibold' : ''}>
                {tr('Unassigned BAUST Plan Slots:', 'অনির্ধারিত ৭-স্লট:')} <strong className="font-mono">{overviewMetrics.unassignedSlots}/7</strong>
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" onClick={() => navigate('cleaners')} className="px-3 py-1.5 rounded-xl neo-btn-secondary font-semibold">
                  {tr('Open Cleaners', 'ক্লিনার দেখুন')}
                </button>
                <button type="button" onClick={() => navigate('assignments')} className="px-3 py-1.5 rounded-xl bg-emerald-800 text-white font-semibold">
                  {tr('Assign Slots', 'স্লট নির্ধারণ')}
                </button>
              </div>
            </div>

            <div className="neo-card rounded-2xl p-5 space-y-3 text-xs">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-emerald-700" />
                {tr('Attendance & Daily Operations', 'উপস্থিতি ও দৈনিক কার্যক্রম')}
              </h3>
              <p>
                {tr('Currently Open Attendance Windows:', 'চালু উপস্থিতি উইন্ডো:')} <strong className="font-mono">{overviewMetrics.openWindows}</strong>
              </p>
              <p>
                {tr('Stage 1 Waste Logs / Stage 2 Transfers:', 'ধাপ ১ সংগ্রহ / ধাপ ২ স্থানান্তর:')}{' '}
                <strong className="font-mono">{collectionRecords.length} / {transfers.length}</strong>
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" onClick={() => navigate('attendance')} className="px-3 py-1.5 rounded-xl neo-btn-secondary font-semibold">
                  {tr('Attendance Windows', 'উপস্থিতি')}
                </button>
                <button type="button" onClick={() => navigate('tasks')} className="px-3 py-1.5 rounded-xl bg-emerald-800 text-white font-semibold">
                  {tr('Cleaning Tasks', 'দৈনিক কাজ')}
                </button>
              </div>
            </div>

            <div className="neo-card rounded-2xl p-5 space-y-3 text-xs">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                {tr('Super Admin Governance', 'সুপার অ্যাডমিন নিয়ন্ত্রণ')}
              </h3>
              <div className="flex items-center justify-between">
                <span>{tr('Firestore Connection:', 'সংযোগ অবস্থা:')}</span>
                <StatusLabel status={connectionStatus === 'connected' ? 'active' : 'pending'} />
              </div>
              <div className="flex items-center justify-between">
                <span>{tr('Platform Mode:', 'প্ল্যাটফর্ম মোড:')}</span>
                <span className="font-mono font-semibold uppercase">
                  {systemConfig?.platform_status || 'operational'}
                </span>
              </div>
              <button
                type="button"
                disabled={busy || !isSuperAdmin}
                onClick={() => void handleTogglePlatformMaintenance()}
                className="w-full px-3 py-2 rounded-xl neo-btn-secondary font-semibold disabled:opacity-50"
              >
                {systemConfig?.platform_status === 'maintenance'
                  ? tr('Switch to Operational Mode', 'সচল মোডে নিন')
                  : tr('Switch to Maintenance Mode', 'রক্ষণাবেক্ষণ মোডে নিন')}
              </button>
            </div>
          </div>

          {tasks.length === 0 && issues.length === 0 && (
            <EmptyState
              title={tr('Operational Workspace Ready', 'অপারেশনাল ওয়ার্কস্পেস প্রস্তুত')}
              description={tr(
                'Once BAUST zones/cleaners are initialized, generate today’s Morning/Midday/Afternoon tasks from the Cleaning Tasks tab.',
                'জোন ও ক্লিনার নির্ধারিত হলে পরিচ্ছন্নতা কাজ ট্যাব থেকে আজকের দৈনিক কাজ তৈরি করুন।'
              )}
            />
          )}
        </div>
      )}

      {(activeTab === 'zones_buildings' ||
        activeTab === 'floors_areas' ||
        activeTab === 'dustbins') && (
        <AdminLocationsSection
          activeTab={activeTab}
          zones={campusZones}
          buildings={campusBuildings}
          floors={campusFloors}
          areas={campusAreas}
          dustbins={dustbins}
          onSuccess={(m) => {
            setError(null);
            setSuccess(m);
          }}
          onError={(m) => {
            setSuccess(null);
            setError(m);
          }}
        />
      )}

      {(activeTab === 'cleaners' || activeTab === 'assignments') && (
        <AdminCleanersAssignmentsSection
          activeTab={activeTab}
          volunteers={volunteers}
          roleDocs={roleDocs}
          assignments={assignments}
          zones={campusZones}
          buildings={campusBuildings}
          floors={campusFloors}
          areas={campusAreas}
          onSuccess={(m) => {
            setError(null);
            setSuccess(m);
          }}
          onError={(m) => {
            setSuccess(null);
            setError(m);
          }}
        />
      )}

      {(activeTab === 'schedules' || activeTab === 'tasks') && (
        <AdminSchedulesTasksSection
          activeTab={activeTab}
          schedules={schedules}
          tasks={tasks}
          zones={campusZones}
          volunteers={volunteers}
          campusSettings={campusSettings}
          onSuccess={(m) => {
            setError(null);
            setSuccess(m);
          }}
          onError={(m) => {
            setSuccess(null);
            setError(m);
          }}
        />
      )}

      {activeTab === 'attendance' && (
        <AdminAttendanceSection
          windows={windows}
          records={attendanceRecords}
          volunteers={volunteers}
          onSuccess={(m) => {
            setError(null);
            setSuccess(m);
          }}
          onError={(m) => {
            setSuccess(null);
            setError(m);
          }}
        />
      )}

      {(activeTab === 'issues' || activeTab === 'maintenance') && (
        <AdminIssuesMaintenanceSection
          activeTab={activeTab}
          issues={issues}
          maintenanceTasks={maintenanceTasks}
          zones={campusZones}
          floors={campusFloors}
          areas={campusAreas}
          dustbins={dustbins}
          volunteers={volunteers}
          campusSettings={campusSettings}
          onSuccess={(m) => {
            setError(null);
            setSuccess(m);
          }}
          onError={(m) => {
            setSuccess(null);
            setError(m);
          }}
        />
      )}

      {(activeTab === 'waste_collection' || activeTab === 'collection_point') && (
        <AdminWasteCollectionSection
          activeTab={activeTab}
          collectionRecords={collectionRecords}
          transfers={transfers}
          zones={campusZones}
          campusSettings={campusSettings}
          onSuccess={(m) => {
            setError(null);
            setSuccess(m);
          }}
          onError={(m) => {
            setSuccess(null);
            setError(m);
          }}
        />
      )}

      {(activeTab === 'analytics' ||
        activeTab === 'notifications' ||
        activeTab === 'audit_logs' ||
        activeTab === 'settings') && (
        <AdminAnalyticsAuditSettingsSection
          activeTab={activeTab}
          zones={campusZones}
          tasks={tasks}
          attendanceRecords={attendanceRecords}
          issues={issues}
          maintenanceTasks={maintenanceTasks}
          collectionRecords={collectionRecords}
          transfers={transfers}
          wasteCategories={campusWasteCategories}
          campusSettings={campusSettings}
          announcements={announcements}
          notifications={notifications}
          auditLogs={auditLogs}
          users={users}
          roleDocs={roleDocs}
          onNavigateTab={navigate}
          onSuccess={(m) => {
            setError(null);
            setSuccess(m);
          }}
          onError={(m) => {
            setSuccess(null);
            setError(m);
          }}
        />
      )}
    </div>
  );
};
