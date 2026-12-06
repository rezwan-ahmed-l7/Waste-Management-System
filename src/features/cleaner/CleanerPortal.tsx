import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Play,
  Recycle,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import {
  getCampusWasteCategoryLabel,
  getDustbinStatusLabel,
  getIssueTypeLabel,
  getMaintenanceTaskTypeLabel,
} from '../../constants/i18n';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import { subscribeMyCleanerAssignments } from '../../services/firestore/assignmentsService';
import {
  subscribeAttendanceWindows,
  subscribeMyAttendanceRecords,
  submitCleanerAttendance,
} from '../../services/firestore/attendanceService';
import {
  subscribeAllWasteCollectionRecords,
  subscribeMyWasteCollectionRecords,
  submitWasteCollectionRecord,
  verifyWasteCollectionRecord,
} from '../../services/firestore/collectionPointService';
import {
  subscribeAssignedIssueReports,
  updateIssueByCleaner,
} from '../../services/firestore/issuesService';
import {
  subscribeMyMaintenanceTasks,
  updateMaintenanceTaskByCleaner,
} from '../../services/firestore/maintenanceService';
import { markNotificationRead } from '../../services/firestore/notificationsService';
import { subscribeAnnouncements } from '../../services/firestore/operationsService';
import {
  completeCleaningTask,
  startCleaningTask,
  subscribeMyCleaningTasks,
  updateCleaningTaskChecklist,
} from '../../services/firestore/schedulesAndTasksService';
import {
  Announcement,
  AttendanceWindow,
  CampusAttendanceRecord,
  CleanerAssignment,
  CleaningTask,
  IssueReport,
  MaintenanceTask,
  ScheduleRoundType,
  TaskChecklistItem,
  WasteCategoryCode,
  WasteCollectionRecord,
  WasteQuantityUnit,
} from '../../types/models';
import {
  computeAttendanceSubmissionStatus,
  computeWindowCleanerState,
  formatLocalDateYmd,
  formatLocalTimeHm,
  isAssignmentActiveOnDate,
  isCleaningTaskOverdue,
  isIssueReportOverdue,
  isMaintenanceTaskOverdue,
} from '../../utils/campusOps';
import { cleanDisplayText } from '../../utils/display';
import { EmptyState, InlineFeedback, StatusLabel } from '../../components/common/DataStates';

export const CLEANER_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'tasks', label: 'Cleaning Tasks' },
  { id: 'zones', label: 'My Zones & Floors' },
  { id: 'issues', label: 'Assigned Issues' },
  { id: 'maintenance', label: 'Maintenance Tasks' },
  { id: 'collection', label: 'Waste Collection' },
  { id: 'notices', label: 'Notices & Alerts' },
  { id: 'history', label: 'Work History' },
];

export const CleanerPortal: React.FC<{
  activeTab: string;
  onChangeTab: (tab: string) => void;
}> = ({ activeTab, onChangeTab }) => {
  const {
    user,
    emailVerified,
    profile,
    campusZones,
    campusFloors,
    campusAreas,
    dustbins,
    campusSettings,
    notifications,
  } = useAuth();
  const { language, t } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [assignments, setAssignments] = useState<CleanerAssignment[]>([]);
  const [windows, setWindows] = useState<AttendanceWindow[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<CampusAttendanceRecord[]>([]);
  const [tasks, setTasks] = useState<CleaningTask[]>([]);
  const [issues, setIssues] = useState<IssueReport[]>([]);
  const [maintenanceTasks, setMaintenanceTasks] = useState<MaintenanceTask[]>([]);
  const [myCollections, setMyCollections] = useState<WasteCollectionRecord[]>([]);
  const [allCollections, setAllCollections] = useState<WasteCollectionRecord[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Task completion notes
  const [taskNotesMap, setTaskNotesMap] = useState<Record<string, string>>({});
  // Issue / Maintenance notes
  const [issueNotesMap, setIssueNotesMap] = useState<Record<string, string>>({});
  const [maintNotesMap, setMaintNotesMap] = useState<Record<string, string>>({});

  // Stage 1 Waste Collection Form
  const [colZoneId, setColZoneId] = useState('');
  const [colDate, setColDate] = useState(formatLocalDateYmd());
  const [colRound, setColRound] = useState<ScheduleRoundType>('morning');
  const [colTime, setColTime] = useState(formatLocalTimeHm());
  const [colCategory, setColCategory] = useState<WasteCategoryCode>('organic_compostable');
  const [colQty, setColQty] = useState('');
  const [colUnit, setColUnit] = useState<WasteQuantityUnit>('bags');
  const [colNotes, setColNotes] = useState('');
  const [colChecklist, setColChecklist] = useState({
    assigned_bins_checked: true,
    waste_collected: true,
    category_recorded: true,
    transferred_to_collection_point: true,
    entry_submitted: true,
  });

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      subscribeMyCleanerAssignments(user.uid, setAssignments),
      subscribeAttendanceWindows(setWindows),
      subscribeMyAttendanceRecords(user.uid, setAttendanceRecords),
      subscribeMyCleaningTasks(user.uid, setTasks),
      subscribeAssignedIssueReports(user.uid, setIssues),
      subscribeMyMaintenanceTasks(user.uid, setMaintenanceTasks),
      subscribeMyWasteCollectionRecords(user.uid, setMyCollections),
      subscribeAnnouncements(true, setAnnouncements),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  const todayYmd = formatLocalDateYmd();
  const activeAssignments = useMemo(
    () => assignments.filter((a) => isAssignmentActiveOnDate(a, todayYmd)),
    [assignments, todayYmd]
  );

  const verificationDutyAssignment = useMemo(
    () => activeAssignments.find((a) => a.collection_verification_duty) || null,
    [activeAssignments]
  );

  useEffect(() => {
    if (!verificationDutyAssignment) {
      setAllCollections([]);
      return;
    }
    return subscribeAllWasteCollectionRecords(setAllCollections);
  }, [verificationDutyAssignment]);

  const zoneMap = useMemo(() => new Map(campusZones.map((z) => [z.id, z])), [campusZones]);
  const floorMap = useMemo(() => new Map(campusFloors.map((f) => [f.id, f])), [campusFloors]);

  const assignedZones = useMemo(() => {
    const ids = new Set(activeAssignments.map((a) => a.zone_id));
    return campusZones.filter((z) => ids.has(z.id));
  }, [activeAssignments, campusZones]);

  const assignedFloorIds = useMemo(
    () => new Set(activeAssignments.flatMap((a) => a.floor_ids || [])),
    [activeAssignments]
  );

  const myScopedDustbins = useMemo(() => {
    const zIds = new Set(activeAssignments.map((a) => a.zone_id));
    return dustbins.filter((b) => {
      if (!zIds.has(b.zone_id)) return false;
      if (assignedFloorIds.size > 0 && b.floor_id) {
        return assignedFloorIds.has(b.floor_id);
      }
      return true;
    });
  }, [dustbins, activeAssignments, assignedFloorIds]);

  const myRecordByWindow = useMemo(
    () => new Map(attendanceRecords.map((r) => [r.window_id, r])),
    [attendanceRecords]
  );

  const todayWindows = useMemo(
    () =>
      windows.filter((w) => {
        if (w.applicable_cleaner_uids.length > 0 && user && !w.applicable_cleaner_uids.includes(user.uid)) {
          return false;
        }
        return w.date >= todayYmd || w.status === 'open';
      }),
    [windows, user, todayYmd]
  );

  const activeTasks = useMemo(
    () => tasks.filter((tk) => !['verified', 'cancelled'].includes(tk.status)),
    [tasks]
  );
  const completedTasks = useMemo(
    () => tasks.filter((tk) => ['completed', 'verified'].includes(tk.status)),
    [tasks]
  );

  const openIssues = useMemo(
    () => issues.filter((i) => ['open', 'assigned', 'in_progress', 'reopened'].includes(i.status)),
    [issues]
  );

  const cleanerName = cleanDisplayText(profile?.full_name || user?.displayName || 'Cleaner');

  const handleSubmitAttendance = async (win: AttendanceWindow) => {
    setBusy(true);
    setError(null);
    try {
      const res = await submitCleanerAttendance({
        windowItem: win,
        cleanerName,
        zoneId: assignedZones[0]?.id,
      });
      setSuccess(
        tr(
          `Attendance recorded (${res.status}) for ${win.title}.`,
          `${win.title}-এর জন্য উপস্থিতি (${res.status}) সংরক্ষিত হয়েছে।`
        )
      );
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleChecklist = async (task: CleaningTask, itemId: string) => {
    const nextChecklist: TaskChecklistItem[] = (task.checklist || []).map((c) =>
      c.id === itemId ? { ...c, completed: !c.completed } : c
    );
    setBusy(true);
    setError(null);
    try {
      await updateCleaningTaskChecklist(
        task.id,
        nextChecklist,
        task.status === 'assigned' || task.status === 'scheduled' ? 'in_progress' : undefined
      );
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteTask = async (task: CleaningTask) => {
    setBusy(true);
    setError(null);
    try {
      const notes = taskNotesMap[task.id] || '';
      await completeCleaningTask({
        taskId: task.id,
        checklist: task.checklist || [],
        completion_notes: notes || undefined,
      });
      setSuccess(tr(`Marked "${task.title}" completed.`, `"${task.title}" সম্পন্ন হয়েছে।`));
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleLogCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const zId = colZoneId || assignedZones[0]?.id || campusZones[0]?.id;
    if (!zId) {
      setError(tr('Select a zone.', 'একটি জোন নির্বাচন করুন।'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await submitWasteCollectionRecord({
        cleaner_name: cleanerName,
        zone_id: zId,
        date: colDate,
        round: colRound,
        collection_time: colTime,
        waste_category_code: colCategory,
        quantity: colQty.trim() ? Number(colQty) : null,
        unit: colUnit,
        destination_collection_point:
          campusSettings?.default_collection_point || 'Central Campus Waste Collection Point',
        notes: colNotes || undefined,
        checklist: colChecklist,
      });
      setSuccess(tr('Stage 1 waste collection record submitted.', 'বর্জ্য সংগ্রহ রেকর্ড জমা হয়েছে।'));
      setColQty('');
      setColNotes('');
    } catch (err) {
      setError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const pendingPeerCollections = useMemo(() => {
    if (!user || !verificationDutyAssignment) return [];
    return allCollections.filter(
      (r) => r.cleaner_uid !== user.uid && r.verification_status === 'pending'
    );
  }, [allCollections, user, verificationDutyAssignment]);

  return (
    <div className="space-y-6">
      {!emailVerified && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200">
          {t('verifyEmailRequired')}
        </div>
      )}

      <InlineFeedback type="error" message={error} onDismiss={() => setError(null)} />
      <InlineFeedback type="success" message={success} onDismiss={() => setSuccess(null)} />

      {/* 1. OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          <div className="neo-surface rounded-2xl p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs text-slate-500">{t('cleanerPortalTitle')}</p>
                <h2 className="text-xl font-bold">{cleanerName}</h2>
              </div>
              {verificationDutyAssignment && (
                <span className="px-3 py-1 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-xs font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5 inline mr-1" />
                  {tr('Collection Verification Duty Active', 'সংগ্রহ যাচাই দায়িত্ব সক্রিয়')}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {activeAssignments.length > 0
                ? activeAssignments
                    .map(
                      (a) =>
                        `${zoneMap.get(a.zone_id)?.zone_code || a.zone_id}${
                          a.floor_ids.length > 0
                            ? ` (${a.floor_ids.map((fid) => floorMap.get(fid)?.floor_code || fid).join('+')})`
                            : ''
                        }`
                    )
                    .join(' · ')
                : tr('No active zone assignments linked yet — contact Admin.', 'এখনো কোনো জোন নির্ধারিত হয়নি — অ্যাডমিনের সাথে যোগাযোগ করুন।')}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => onChangeTab('attendance')}
              className="neo-card rounded-2xl p-4 text-left space-y-1 min-h-[44px]"
            >
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{tr('Open Attendance Windows', 'চালু উপস্থিতি উইন্ডো')}</span>
                <CalendarCheck className="w-4 h-4 text-emerald-700" />
              </div>
              <p className="text-2xl font-bold font-mono">
                {todayWindows.filter((w) => w.status === 'open').length}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onChangeTab('tasks')}
              className="neo-card rounded-2xl p-4 text-left space-y-1 min-h-[44px]"
            >
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{tr('Active Cleaning Tasks', 'চলমান পরিচ্ছন্নতা কাজ')}</span>
                <Clock className="w-4 h-4 text-emerald-700" />
              </div>
              <p className="text-2xl font-bold font-mono">{activeTasks.length}</p>
            </button>

            <button
              type="button"
              onClick={() => onChangeTab('issues')}
              className="neo-card rounded-2xl p-4 text-left space-y-1 min-h-[44px]"
            >
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{tr('Assigned Open Issues', 'নির্ধারিত সমস্যা')}</span>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold font-mono">{openIssues.length}</p>
            </button>
          </div>
        </div>
      )}

      {/* 2. ATTENDANCE */}
      {activeTab === 'attendance' && (
        <div className="space-y-5">
          <div className="neo-card rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-bold">{tr("Today's Attendance Windows", 'আজকের উপস্থিতি উইন্ডো')}</h3>
            {todayWindows.length === 0 ? (
              <EmptyState
                title={tr('No attendance windows scheduled', 'কোনো উপস্থিতি উইন্ডো নেই')}
                description={tr('Admin opens morning/afternoon roll call windows here.', 'অ্যাডমিন উপস্থিতি উইন্ডো চালু করলে এখানে দেখা যাবে।')}
              />
            ) : (
              <div className="space-y-3">
                {todayWindows.map((win) => {
                  const existing = myRecordByWindow.get(win.id) || null;
                  const state = computeWindowCleanerState(win, existing);
                  const liveEval = computeAttendanceSubmissionStatus(win, new Date());
                  const canSubmit = !existing && (liveEval === 'present' || liveEval === 'late');
                  return (
                    <div key={win.id} className="neo-inset rounded-2xl p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono text-[11px] text-slate-500">
                            {win.date} · {win.opening_time}–{win.closing_time} (Late after {win.late_threshold})
                          </p>
                          <h4 className="font-bold text-sm">{cleanDisplayText(win.title)}</h4>
                        </div>
                        <StatusLabel status={state} />
                      </div>
                      {existing ? (
                        <p className="text-emerald-800 dark:text-emerald-300 font-medium">
                          {tr('Attendance recorded:', 'উপস্থিতি নথিভুক্ত:')} <strong>{existing.status}</strong>
                          {existing.correction_reason ? ` (${existing.correction_reason})` : ''}
                        </p>
                      ) : canSubmit ? (
                        <button
                          type="button"
                          disabled={busy || !emailVerified}
                          onClick={() => void handleSubmitAttendance(win)}
                          className="w-full sm:w-auto px-5 py-3 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50 min-h-[44px]"
                        >
                          {t('submitAttendanceBtn')} ({liveEval})
                        </button>
                      ) : (
                        <p className="text-slate-500">
                          {liveEval === 'before_open'
                            ? tr(`Opens at ${win.opening_time}`, `${win.opening_time}-এ খুলবে`)
                            : tr('Window closed', 'উইন্ডো বন্ধ হয়েছে')}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. CLEANING TASKS */}
      {activeTab === 'tasks' && (
        <div className="space-y-4">
          <h3 className="text-base font-bold">{tr('My Assigned Cleaning Tasks', 'আমার পরিচ্ছন্নতা কাজসমূহ')}</h3>
          {activeTasks.length === 0 ? (
            <EmptyState
              title={tr('No active cleaning tasks', 'কোনো চলমান পরিচ্ছন্নতা কাজ নেই')}
              description={tr('Assigned Morning (07:00), Midday (12:00), and Afternoon (16:00) round tasks appear here.', 'নির্ধারিত দৈনিক পরিচ্ছন্নতা কাজ এখানে দেখা যাবে।')}
            />
          ) : (
            activeTasks.map((tk) => {
              const overdue = isCleaningTaskOverdue(tk);
              return (
                <div key={tk.id} className="neo-card rounded-2xl p-5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {tk.task_date} · {tk.start_time}–{tk.due_time}
                        </span>
                        {overdue && (
                          <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 font-semibold">
                            {tr('Overdue', 'বিলম্বিত')}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            tk.includes_floor_sweeping
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                              : 'bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300'
                          }`}
                        >
                          {tk.includes_floor_sweeping ? t('includesFloorSweeping') : t('noRoutineFloorSweeping')}
                        </span>
                      </div>
                      <h4 className="font-bold text-sm mt-1">{cleanDisplayText(tk.title)}</h4>
                      <p className="text-slate-500">{zoneMap.get(tk.zone_id)?.name || tk.zone_id}</p>
                    </div>
                    <StatusLabel status={tk.status} />
                  </div>

                  {tk.verification_notes && (
                    <p className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300/60 dark:border-amber-800/60 px-3 py-2 text-amber-800 dark:text-amber-300">
                      {tr('Admin Note:', 'অ্যাডমিন নোট:')} {tk.verification_notes}
                    </p>
                  )}

                  {tk.checklist?.length > 0 && (
                    <div className="space-y-2">
                      {tk.checklist.map((item) => (
                        <label
                          key={item.id}
                          className="flex items-center gap-3 neo-inset rounded-xl px-3 py-2.5 cursor-pointer min-h-[44px]"
                        >
                          <input
                            type="checkbox"
                            disabled={busy || tk.status === 'completed'}
                            checked={item.completed}
                            onChange={() => void handleToggleChecklist(tk, item.id)}
                          />
                          <span className={item.completed ? 'line-through text-slate-400' : ''}>
                            {language === 'bn' && item.label_bn ? item.label_bn : item.label}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}

                  {tk.status !== 'completed' && (
                    <div className="space-y-2 pt-1">
                      <input
                        value={taskNotesMap[tk.id] || ''}
                        onChange={(e) =>
                          setTaskNotesMap((prev) => ({ ...prev, [tk.id]: e.target.value }))
                        }
                        placeholder={tr('Optional completion notes...', 'সম্পন্ন নোট (ঐচ্ছিক)...')}
                        className="w-full px-3 py-2.5 text-xs rounded-xl neo-inset"
                      />
                      <div className="flex flex-wrap gap-2">
                        {(tk.status === 'assigned' || tk.status === 'scheduled') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void startCleaningTask(tk.id)}
                            className="px-4 py-2.5 rounded-xl neo-btn-secondary font-semibold min-h-[44px]"
                          >
                            <Play className="w-3.5 h-3.5 inline mr-1" />
                            {tr('Start Task', 'কাজ শুরু করুন')}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCompleteTask(tk)}
                          className="px-4 py-2.5 rounded-xl bg-emerald-800 text-white font-semibold min-h-[44px]"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 inline mr-1" />
                          {tr('Mark Completed', 'সম্পন্ন করুন')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 4. MY ZONES & FLOORS */}
      {activeTab === 'zones' && (
        <div className="space-y-5">
          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-bold flex items-center gap-2">
              <Building2 className="w-4 h-4 text-emerald-700" />
              {tr('My Assigned Zones, Floors & Dustbins', 'আমার নির্ধারিত জোন, তলা ও ডাস্টবিন')}
            </h3>
            {assignedZones.length === 0 ? (
              <EmptyState
                title={tr('No assigned zones yet', 'কোনো জোন নির্ধারিত নেই')}
                description={tr('Admin assigns BAUST zones and floors in Cleaner Assignments.', 'অ্যাডমিন আপনার জোন নির্ধারণ করলে এখানে দেখা যাবে।')}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {assignedZones.map((z) => {
                  const zAreas = campusAreas.filter((a) => a.zone_id === z.id);
                  return (
                    <div key={z.id} className="neo-inset rounded-2xl p-4 space-y-2">
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {z.zone_code}
                      </span>
                      <h4 className="font-bold text-sm">
                        {cleanDisplayText(language === 'bn' && z.name_bn ? z.name_bn : z.name)}
                      </h4>
                      <p className="text-slate-500">{cleanDisplayText(z.description)}</p>
                      {zAreas.length > 0 && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          Areas: {zAreas.map((a) => a.name).join(', ')}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">
              {tr('Dustbins in My Scope', 'আমার আওতাধীন ডাস্টবিন')} ({myScopedDustbins.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {myScopedDustbins.map((b) => (
                <div key={b.id} className="neo-inset rounded-xl p-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-mono font-bold">{b.bin_code}</p>
                    <p className="text-slate-500">{cleanDisplayText(b.location_description)}</p>
                  </div>
                  <StatusLabel status={getDustbinStatusLabel('en', b.status).toLowerCase()} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. ASSIGNED ISSUES */}
      {activeTab === 'issues' && (
        <div className="space-y-4">
          <h3 className="text-base font-bold">{tr('Assigned Issue Reports', 'নির্ধারিত সমস্যা রিপোর্ট')}</h3>
          {issues.length === 0 ? (
            <EmptyState
              title={tr('No assigned issues', 'কোনো নির্ধারিত সমস্যা নেই')}
              description={tr('Issues routed to your zone or floors appear here.', 'আপনার জোনে আসা সমস্যাগুলো এখানে দেখা যাবে।')}
            />
          ) : (
            issues.map((iss) => {
              const overdue = isIssueReportOverdue(iss);
              const isActionable = ['open', 'assigned', 'in_progress', 'reopened'].includes(iss.status);
              return (
                <div key={iss.id} className="neo-card rounded-2xl p-5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold">{iss.id}</span> ·{' '}
                      <strong>{getIssueTypeLabel(language, iss.issue_type)}</strong>
                      {overdue && (
                        <span className="ml-2 px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">
                          Overdue
                        </span>
                      )}
                      <p className="text-slate-600 dark:text-slate-300 mt-1">{iss.description}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {zoneMap.get(iss.zone_id)?.name || iss.zone_id}
                        {iss.bin_code ? ` · Bin ${iss.bin_code}` : ''}
                      </p>
                    </div>
                    <StatusLabel status={iss.status} />
                  </div>
                  {isActionable && (
                    <div className="space-y-2">
                      <input
                        value={issueNotesMap[iss.id] || ''}
                        onChange={(e) =>
                          setIssueNotesMap((prev) => ({ ...prev, [iss.id]: e.target.value }))
                        }
                        placeholder={tr('Resolution notes (required to resolve)...', 'সমাধানের নোট (সমাধানের জন্য আবশ্যক)...')}
                        className="w-full px-3 py-2.5 text-xs rounded-xl neo-inset"
                      />
                      <div className="flex flex-wrap gap-2">
                        {iss.status !== 'in_progress' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void updateIssueByCleaner({
                                report: iss,
                                nextStatus: 'in_progress',
                                cleanerName,
                              })
                            }
                            className="px-4 py-2 rounded-xl neo-btn-secondary font-semibold min-h-[44px]"
                          >
                            {tr('Start Work', 'কাজ শুরু')}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await updateIssueByCleaner({
                                report: iss,
                                nextStatus: 'resolved',
                                resolutionNotes: issueNotesMap[iss.id] || '',
                                cleanerName,
                              });
                              setSuccess(tr('Issue marked resolved for Admin check.', 'সমস্যা সমাধান হিসেবে জমা হয়েছে।'));
                            } catch (err) {
                              setError(formatFriendlyFirestoreError(err, language));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="px-4 py-2 rounded-xl bg-emerald-800 text-white font-semibold min-h-[44px]"
                        >
                          {tr('Mark Resolved', 'সমাধান সম্পন্ন')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 6. MAINTENANCE TASKS */}
      {activeTab === 'maintenance' && (
        <div className="space-y-4">
          <h3 className="text-base font-bold flex items-center gap-2">
            <Wrench className="w-4 h-4 text-emerald-700" />
            {tr('Assigned Grounds & Bin Maintenance', 'নির্ধারিত রক্ষণাবেক্ষণ কাজ')}
          </h3>
          {maintenanceTasks.length === 0 ? (
            <EmptyState
              title={tr('No maintenance tasks assigned', 'কোনো রক্ষণাবেক্ষণ কাজ নেই')}
              description={tr('Garden care, lawn mowing, or bin repair tasks assigned to you appear here.', 'বাগান বা ডাস্টবিন মেরামতের কাজ এখানে দেখা যাবে।')}
            />
          ) : (
            maintenanceTasks.map((m) => {
              const canEdit = ['scheduled', 'assigned', 'in_progress', 'rejected_for_correction'].includes(m.status);
              return (
                <div key={m.id} className="neo-card rounded-2xl p-5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-emerald-700">Due {m.due_date}</span> ·{' '}
                      {getMaintenanceTaskTypeLabel(language, m.task_type)}
                      {isMaintenanceTaskOverdue(m) && (
                        <span className="ml-2 px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-semibold">
                          Overdue
                        </span>
                      )}
                      <h4 className="font-bold text-sm mt-1">{cleanDisplayText(m.title)}</h4>
                      <p className="text-slate-600 dark:text-slate-300 mt-1">{m.instructions}</p>
                    </div>
                    <StatusLabel status={m.status} />
                  </div>
                  {canEdit && (
                    <div className="space-y-2">
                      <input
                        value={maintNotesMap[m.id] || ''}
                        onChange={(e) =>
                          setMaintNotesMap((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                        placeholder={tr('Completion notes (at least 3 chars to complete)', 'কাজের নোট লিখুন...')}
                        className="w-full px-3 py-2.5 text-xs rounded-xl neo-inset"
                      />
                      <div className="flex flex-wrap gap-2">
                        {m.status !== 'in_progress' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void updateMaintenanceTaskByCleaner({
                                task: m,
                                nextStatus: 'in_progress',
                                cleanerName,
                              })
                            }
                            className="px-4 py-2 rounded-xl neo-btn-secondary font-semibold min-h-[44px]"
                          >
                            {tr('Start', 'শুরু করুন')}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await updateMaintenanceTaskByCleaner({
                                task: m,
                                nextStatus: 'completed',
                                completion_notes: maintNotesMap[m.id] || '',
                                cleanerName,
                              });
                              setSuccess(tr('Maintenance task submitted.', 'রক্ষণাবেক্ষণ কাজ জমা হয়েছে।'));
                            } catch (err) {
                              setError(formatFriendlyFirestoreError(err, language));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="px-4 py-2 rounded-xl bg-emerald-800 text-white font-semibold min-h-[44px]"
                        >
                          {tr('Complete Task', 'সম্পন্ন করুন')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 7. WASTE COLLECTION & VERIFICATION DUTY */}
      {activeTab === 'collection' && (
        <div className="space-y-6">
          <form onSubmit={handleLogCollection} className="neo-surface rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-bold flex items-center gap-2">
              <Recycle className="w-4 h-4 text-emerald-700" />
              {tr('Log Zone Waste Collection (Stage 1)', 'জোন বর্জ্য সংগ্রহ লগ (ধাপ ১)')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={colZoneId || assignedZones[0]?.id || campusZones[0]?.id || ''}
                onChange={(e) => setColZoneId(e.target.value)}
                className="px-3 py-2.5 text-xs rounded-xl neo-inset"
              >
                {campusZones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.zone_code} — {z.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={colDate}
                onChange={(e) => setColDate(e.target.value)}
                className="px-3 py-2.5 text-xs rounded-xl neo-inset"
              />
              <select
                value={colRound}
                onChange={(e) => setColRound(e.target.value as ScheduleRoundType)}
                className="px-3 py-2.5 text-xs rounded-xl neo-inset"
              >
                <option value="morning">Morning (07:00)</option>
                <option value="midday">Midday (12:00)</option>
                <option value="afternoon">Afternoon (16:00)</option>
                <option value="custom">Custom</option>
              </select>
              <select
                value={colCategory}
                onChange={(e) => setColCategory(e.target.value as WasteCategoryCode)}
                className="px-3 py-2.5 text-xs rounded-xl neo-inset"
              >
                <option value="organic_compostable">
                  {getCampusWasteCategoryLabel(language, 'organic_compostable')}
                </option>
                <option value="recyclable">
                  {getCampusWasteCategoryLabel(language, 'recyclable')}
                </option>
                <option value="non_recyclable">
                  {getCampusWasteCategoryLabel(language, 'non_recyclable')}
                </option>
              </select>
              <input
                type="number"
                step="0.1"
                min="0"
                value={colQty}
                onChange={(e) => setColQty(e.target.value)}
                placeholder={tr('Quantity (optional)', 'পরিমাণ (ঐচ্ছিক)')}
                className="px-3 py-2.5 text-xs font-mono rounded-xl neo-inset"
              />
              <select
                value={colUnit}
                onChange={(e) => setColUnit(e.target.value as WasteQuantityUnit)}
                className="px-3 py-2.5 text-xs rounded-xl neo-inset"
              >
                <option value="bags">Bags</option>
                <option value="bins">Bins</option>
                <option value="kg">kg</option>
                <option value="estimated_load">Estimated Load</option>
                <option value="not_measured">Not Measured</option>
              </select>
            </div>
            <input
              type="time"
              value={colTime}
              onChange={(e) => setColTime(e.target.value)}
              className="px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {(
                [
                  ['assigned_bins_checked', tr('Assigned dustbins checked & cleared', 'নির্ধারিত ডাস্টবিন পরীক্ষা ও খালি')],
                  ['waste_collected', tr('Waste collected cleanly into bags', 'বর্জ্য নিরাপদে সংগ্রহ করা হয়েছে')],
                  ['category_recorded', tr('3-stream waste category recorded', 'বর্জ্যের ধারা নথিভুক্ত হয়েছে')],
                  ['transferred_to_collection_point', tr('Carried to Central Collection Point', 'কেন্দ্রীয় পয়েন্টে জমা হয়েছে')],
                  ['entry_submitted', tr('Ready for Stage 1 log submission', 'ধাপ ১ লগ জমার জন্য প্রস্তুত')],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 neo-inset rounded-xl px-3 py-2 min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={colChecklist[key]}
                    onChange={(e) =>
                      setColChecklist((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <textarea
              rows={2}
              value={colNotes}
              onChange={(e) => setColNotes(e.target.value)}
              placeholder={tr('Optional notes...', 'নোট (ঐচ্ছিক)...')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <button
              type="submit"
              disabled={busy || !emailVerified}
              className="w-full sm:w-auto px-5 py-3 text-xs font-semibold rounded-xl bg-emerald-800 text-white min-h-[44px]"
            >
              {tr('Submit Stage 1 Waste Collection', 'ধাপ ১ বর্জ্য সংগ্রহ জমা দিন')}
            </button>
          </form>

          {/* Collection Verification Duty Panel (Strict Non-Self Verification) */}
          {verificationDutyAssignment && (
            <div className="neo-card rounded-2xl p-5 space-y-3 border border-emerald-300/60 dark:border-emerald-800/60">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                {tr('Collection Verification Duty (Peer Logs Only)', 'বর্জ্য সংগ্রহ যাচাই দায়িত্ব (অন্য ক্লিনারদের লগ)')} ({pendingPeerCollections.length})
              </h3>
              {pendingPeerCollections.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {tr('No pending peer collection logs to verify.', 'যাচাইয়ের অপেক্ষায় কোনো রেকর্ড নেই।')}
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {pendingPeerCollections.map((rec) => (
                    <div key={rec.id} className="neo-inset rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold">
                          {rec.cleaner_name} · {zoneMap.get(rec.zone_id)?.name || rec.zone_id}
                        </p>
                        <p className="text-slate-500">
                          {rec.date} ({rec.round}) · {getCampusWasteCategoryLabel(language, rec.waste_category_code)} ·{' '}
                          {rec.quantity !== null && rec.quantity !== undefined ? `${rec.quantity} ${rec.unit}` : 'Unweighed'}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await verifyWasteCollectionRecord({
                                record: rec,
                                verification_status: 'verified',
                                verifier_assignment_id: verificationDutyAssignment.id,
                                verifier_name: cleanerName,
                              });
                              setSuccess(tr('Peer collection verified.', 'সংগ্রহ যাচাই সম্পন্ন।'));
                            } catch (err) {
                              setError(formatFriendlyFirestoreError(err, language));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="px-3 py-2 rounded-xl bg-emerald-800 text-white font-semibold min-h-[44px]"
                        >
                          {tr('Verify', 'যাচাই')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await verifyWasteCollectionRecord({
                                record: rec,
                                verification_status: 'flagged',
                                verifier_assignment_id: verificationDutyAssignment.id,
                                verifier_name: cleanerName,
                              });
                              setSuccess(tr('Peer collection flagged.', 'সংগ্রহ ফ্ল্যাগ করা হয়েছে।'));
                            } catch (err) {
                              setError(formatFriendlyFirestoreError(err, language));
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="px-3 py-2 rounded-xl bg-amber-700 text-white font-semibold min-h-[44px]"
                        >
                          {tr('Flag', 'ফ্ল্যাগ')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 8. NOTICES & ALERTS */}
      {activeTab === 'notices' && (
        <div className="space-y-5">
          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-bold flex items-center gap-2">
              <Bell className="w-4 h-4 text-emerald-700" />
              {tr('My Operational Notifications', 'আমার বিজ্ঞপ্তি')} ({notifications.length})
            </h3>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-500">{tr('No notifications yet.', 'এখনো কোনো বিজ্ঞপ্তি নেই।')}</p>
            ) : (
              <div className="divide-y divide-emerald-900/10 dark:divide-white/10 text-xs">
                {notifications.map((n) => (
                  <div key={n.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{language === 'bn' && n.title_bn ? n.title_bn : n.title}</p>
                      <p className="text-slate-500">{language === 'bn' && n.message_bn ? n.message_bn : n.message}</p>
                    </div>
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(n.id)}
                        className="px-2.5 py-1 rounded-lg neo-btn-secondary font-semibold shrink-0"
                      >
                        {tr('Mark Read', 'পঠিত')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">{tr('Campus Announcements', 'ক্যাম্পাস ঘোষণা')}</h3>
            {announcements
              .filter((a) => ['all', 'cleaners', 'volunteers'].includes(a.audience))
              .map((a) => (
                <div key={a.id} className="neo-inset rounded-xl p-3 text-xs space-y-1">
                  <p className="font-bold">{cleanDisplayText(a.title)}</p>
                  <p className="text-slate-600 dark:text-slate-300">{cleanDisplayText(a.content)}</p>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* 9. WORK HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-5 text-xs">
          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">{tr('Completed Cleaning Tasks', 'সম্পন্ন পরিচ্ছন্নতা কাজ')} ({completedTasks.length})</h3>
            {completedTasks.map((tk) => (
              <div key={tk.id} className="neo-inset rounded-xl p-3 flex items-center justify-between">
                <div>
                  <p className="font-semibold">{cleanDisplayText(tk.title)}</p>
                  <p className="text-slate-500">{tk.task_date} · {zoneMap.get(tk.zone_id)?.name || tk.zone_id}</p>
                </div>
                <StatusLabel status={tk.status} />
              </div>
            ))}
          </div>

          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">{tr('Attendance History', 'উপস্থিতি ইতিহাস')} ({attendanceRecords.length})</h3>
            {attendanceRecords.map((r) => (
              <div key={r.id} className="neo-inset rounded-xl p-3 flex items-center justify-between">
                <span>{r.date} ({r.shift})</span>
                <StatusLabel status={r.status} />
              </div>
            ))}
          </div>

          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">{tr('Waste Collection Logs', 'বর্জ্য সংগ্রহ লগ')} ({myCollections.length})</h3>
            {myCollections.map((c) => (
              <div key={c.id} className="neo-inset rounded-xl p-3 flex items-center justify-between">
                <span>
                  {c.date} · {getCampusWasteCategoryLabel(language, c.waste_category_code)} (
                  {c.quantity !== null && c.quantity !== undefined ? `${c.quantity} ${c.unit}` : 'Unweighed'})
                </span>
                <StatusLabel status={c.verification_status} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
