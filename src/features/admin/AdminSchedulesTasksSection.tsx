import React, { useMemo, useState } from 'react';
import { CalendarCheck2, Clock, Sparkles } from 'lucide-react';
import { getRoundTypeLabel } from '../../constants/i18n';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  cancelCleaningTask,
  createCustomCleaningTask,
  DailyTaskGenerationResult,
  generateDailyTasks,
  reassignCleaningTask,
  saveCleaningSchedule,
  verifyOrRejectCleaningTask,
} from '../../services/firestore/schedulesAndTasksService';
import {
  CampusSystemSettings,
  CampusZone,
  CleaningSchedule,
  CleaningTask,
  CleaningTaskCategory,
  ScheduleRoundType,
  TaskPriority,
  VolunteerProfile,
} from '../../types/models';
import { formatLocalDateYmd, isCleaningTaskOverdue } from '../../utils/campusOps';
import { cleanDisplayText } from '../../utils/display';
import { EmptyState, StatusLabel } from '../../components/common/DataStates';

interface AdminSchedulesTasksSectionProps {
  activeTab: 'schedules' | 'tasks';
  schedules: CleaningSchedule[];
  tasks: CleaningTask[];
  zones: CampusZone[];
  volunteers: VolunteerProfile[];
  campusSettings: CampusSystemSettings | null;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminSchedulesTasksSection: React.FC<AdminSchedulesTasksSectionProps> = ({
  activeTab,
  schedules,
  tasks,
  zones,
  volunteers,
  campusSettings,
  onSuccess,
  onError,
}) => {
  const { language, t } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [busy, setBusy] = useState(false);

  // Schedule Form
  const [editSchedId, setEditSchedId] = useState<string | undefined>(undefined);
  const [schedCode, setSchedCode] = useState('');
  const [schedName, setSchedName] = useState('');
  const [schedRound, setSchedRound] = useState<ScheduleRoundType>('morning');
  const [schedDesc, setSchedDesc] = useState('');
  const [schedStart, setSchedStart] = useState('07:00');
  const [schedDue, setSchedDue] = useState('09:30');
  const [schedSweeping, setSchedSweeping] = useState(true);
  const [schedTemplatesText, setSchedTemplatesText] = useState(
    'Sweep corridors & stairs\nEmpty dustbins\nWipe surface spots'
  );
  const [schedVerify, setSchedVerify] = useState(false);
  const [schedActive, setSchedActive] = useState(true);

  // Daily Generator + Filters
  const [genDate, setGenDate] = useState(formatLocalDateYmd());
  const [genResult, setGenResult] = useState<DailyTaskGenerationResult | null>(null);
  const [taskDateFilter, setTaskDateFilter] = useState(formatLocalDateYmd());
  const [taskZoneFilter, setTaskZoneFilter] = useState('all');
  const [taskStatusFilter, setTaskStatusFilter] = useState('all');
  const [overdueOnly, setOverdueOnly] = useState(false);

  // Custom Task Modal / Form
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customCategory, setCustomCategory] = useState<CleaningTaskCategory>('bin_cleaning');
  const [customZoneId, setCustomZoneId] = useState('');
  const [customCleanerUid, setCustomCleanerUid] = useState('');
  const [customDate, setCustomDate] = useState(formatLocalDateYmd());
  const [customStart, setCustomStart] = useState('12:00');
  const [customDue, setCustomDue] = useState('13:30');
  const [customPriority, setCustomPriority] = useState<TaskPriority>('medium');
  const [customSweeping, setCustomSweeping] = useState(false);

  // Action Modals
  const [reassignTarget, setReassignTarget] = useState<CleaningTask | null>(null);
  const [nextCleanerUid, setNextCleanerUid] = useState('');
  const [verifyTarget, setVerifyTarget] = useState<{
    task: CleaningTask;
    decision: 'verified' | 'rejected_for_correction';
  } | null>(null);
  const [verifyNotes, setVerifyNotes] = useState('');
  const [cancelTarget, setCancelTarget] = useState<CleaningTask | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);
  const approvedCleaners = useMemo(
    () => volunteers.filter((v) => v.volunteer_status === 'approved' && !v.is_deleted),
    [volunteers]
  );

  const filteredTasks = useMemo(() => {
    const nowMs = Date.now();
    return tasks
      .filter((tk) => (!taskDateFilter ? true : tk.task_date === taskDateFilter))
      .filter((tk) => (taskZoneFilter === 'all' ? true : tk.zone_id === taskZoneFilter))
      .filter((tk) => (taskStatusFilter === 'all' ? true : tk.status === taskStatusFilter))
      .filter((tk) => (!overdueOnly ? true : isCleaningTaskOverdue(tk, nowMs)));
  }, [tasks, taskDateFilter, taskZoneFilter, taskStatusFilter, overdueOnly]);

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveCleaningSchedule({
        id: editSchedId,
        code: schedCode,
        name: schedName,
        round_type: schedRound,
        description: schedDesc,
        start_time: schedStart,
        due_time: schedDue,
        includes_floor_sweeping: schedSweeping,
        checklist_templates: schedTemplatesText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        applicable_zone_ids: [],
        days_of_week: [0, 1, 2, 3, 4, 5, 6],
        requires_verification: schedVerify,
        active: schedActive,
      });
      onSuccess(tr('Cleaning schedule saved.', 'পরিচ্ছন্নতা সময়সূচি সংরক্ষিত হয়েছে।'));
      setEditSchedId(undefined);
      setSchedCode('');
      setSchedName('');
      setSchedDesc('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateTasks = async () => {
    setBusy(true);
    try {
      const res = await generateDailyTasks({
        date: genDate,
        normalTasksRequireVerification: Boolean(campusSettings?.normal_tasks_require_verification),
      });
      setGenResult(res);
      setTaskDateFilter(genDate);
      onSuccess(
        tr(
          `Generated ${res.generated} task(s) for ${res.date} (${res.skippedDuplicates} duplicate skipped, ${res.unassignedSlotsSkipped} unassigned slots skipped).`,
          `${res.date} তারিখের জন্য ${res.generated}টি কাজ তৈরি হয়েছে (${res.skippedDuplicates}টি ডুপ্লিকেট স্কিপ)।`
        )
      );
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCustomTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const zId = customZoneId || zones[0]?.id;
    const cUid = customCleanerUid || approvedCleaners[0]?.uid;
    if (!zId || !cUid) {
      onError(tr('Select both zone and cleaner.', 'জোন এবং ক্লিনার নির্বাচন করুন।'));
      return;
    }
    const cleaner = approvedCleaners.find((c) => c.uid === cUid);
    setBusy(true);
    try {
      await createCustomCleaningTask({
        title: customTitle,
        description: customDesc,
        task_category: customCategory,
        includes_floor_sweeping: customSweeping,
        zone_id: zId,
        floor_ids: [],
        area_ids: [],
        bin_ids: [],
        assigned_cleaner_uid: cUid,
        assigned_cleaner_name: cleaner ? cleanDisplayText(cleaner.display_name) : undefined,
        task_date: customDate,
        start_time: customStart,
        due_time: customDue,
        priority: customPriority,
        requires_verification: Boolean(campusSettings?.normal_tasks_require_verification),
        checklistLabels: [customTitle],
      });
      onSuccess(tr('Custom cleaning task created.', 'কাস্টম পরিচ্ছন্নতা কাজ তৈরি হয়েছে।'));
      setShowCustomForm(false);
      setCustomTitle('');
      setCustomDesc('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {activeTab === 'schedules' && (
        <div className="space-y-6">
          <form onSubmit={handleSaveSchedule} className="neo-surface rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-700" />
                {editSchedId ? tr('Edit Cleaning Schedule', 'সময়সূচি সম্পাদনা') : tr('Create / Update Cleaning Schedule', 'দৈনিক পরিচ্ছন্নতা সময়সূচি')}
              </h3>
              {editSchedId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditSchedId(undefined);
                    setSchedCode('');
                    setSchedName('');
                    setSchedDesc('');
                  }}
                  className="text-xs text-slate-500 hover:underline"
                >
                  {tr('Reset', 'রিসেট')}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                required
                value={schedCode}
                onChange={(e) => setSchedCode(e.target.value)}
                placeholder="Code (e.g., ROUND-07)"
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <input
                required
                value={schedName}
                onChange={(e) => setSchedName(e.target.value)}
                placeholder="Schedule Title"
                className="sm:col-span-2 px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <select
                value={schedRound}
                onChange={(e) => {
                  const r = e.target.value as ScheduleRoundType;
                  setSchedRound(r);
                  if (r === 'morning') setSchedSweeping(true);
                  if (r === 'midday' || r === 'afternoon') setSchedSweeping(false);
                }}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="morning">{getRoundTypeLabel(language, 'morning')}</option>
                <option value="midday">{getRoundTypeLabel(language, 'midday')}</option>
                <option value="afternoon">{getRoundTypeLabel(language, 'afternoon')}</option>
                <option value="custom">{getRoundTypeLabel(language, 'custom')}</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{tr('Start Time', 'শুরুর সময়')}</label>
                <input
                  type="time"
                  value={schedStart}
                  onChange={(e) => setSchedStart(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">{tr('Due Time', 'শেষ সময়')}</label>
                <input
                  type="time"
                  value={schedDue}
                  onChange={(e) => setSchedDue(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
                />
              </div>
            </div>
            <textarea
              rows={2}
              required
              value={schedDesc}
              onChange={(e) => setSchedDesc(e.target.value)}
              placeholder={tr('Round instructions (e.g., Floor sweeping + bin emptying or dustbin clearance only)', 'রাউন্ডের নির্দেশনা')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <textarea
              rows={3}
              value={schedTemplatesText}
              onChange={(e) => setSchedTemplatesText(e.target.value)}
              placeholder={tr('Checklist items (one per line)', 'চেকলিস্ট আইটেম (প্রতি লাইনে একটি)')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <div className="flex flex-wrap gap-5 text-xs">
              <label className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
                <input
                  type="checkbox"
                  checked={schedSweeping}
                  onChange={(e) => setSchedSweeping(e.target.checked)}
                />
                {t('includesFloorSweeping')}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={schedVerify}
                  onChange={(e) => setSchedVerify(e.target.checked)}
                />
                {tr('Require Admin verification after completion', 'সম্পন্নের পর অ্যাডমিন যাচাই আবশ্যক')}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={schedActive}
                  onChange={(e) => setSchedActive(e.target.checked)}
                />
                {tr('Active', 'সক্রিয়')}
              </label>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
            >
              {tr('Save Schedule', 'সময়সূচি সংরক্ষণ করুন')}
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {schedules.map((s) => (
              <div key={s.id} className="neo-card rounded-2xl p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {s.start_time} – {s.due_time}
                  </span>
                  <StatusLabel status={s.active ? 'active' : 'inactive'} />
                </div>
                <h4 className="font-bold text-sm">
                  {cleanDisplayText(language === 'bn' && s.name_bn ? s.name_bn : s.name)}
                </h4>
                <span
                  className={`inline-block px-2 py-0.5 rounded font-semibold ${
                    s.includes_floor_sweeping
                      ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                      : 'bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300'
                  }`}
                >
                  {s.includes_floor_sweeping ? t('includesFloorSweeping') : t('noRoutineFloorSweeping')}
                </span>
                <p className="text-slate-500">{cleanDisplayText(s.description)}</p>
                <button
                  type="button"
                  onClick={() => {
                    setEditSchedId(s.id);
                    setSchedCode(s.code);
                    setSchedName(s.name);
                    setSchedRound(s.round_type);
                    setSchedDesc(s.description);
                    setSchedStart(s.start_time);
                    setSchedDue(s.due_time);
                    setSchedSweeping(s.includes_floor_sweeping);
                    setSchedTemplatesText((s.checklist_templates || []).join('\n'));
                    setSchedVerify(s.requires_verification);
                    setSchedActive(s.active);
                  }}
                  className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                >
                  {tr('Edit Schedule', 'সম্পাদনা')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'tasks' && (
        <div className="space-y-6">
          {/* Daily Task Generator Bar */}
          <div className="neo-surface rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-700" />
                {t('generateDailyTasksBtn')}
              </h3>
              <p className="text-xs text-slate-500">
                {tr(
                  'Idempotently creates Morning (07:00 w/ sweeping), Midday (12:00), and Afternoon (16:00) tasks from active schedules and cleaner assignments.',
                  'সক্রিয় সময়সূচি ও ক্লিনার দায়িত্ব থেকে নির্বাচিত তারিখের দৈনিক কাজ তৈরি করে (ডুপ্লিকেট তৈরি করে না)।'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={genDate}
                onChange={(e) => setGenDate(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGenerateTasks()}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50 min-h-[44px]"
              >
                {t('generateDailyTasksBtn')}
              </button>
              <button
                type="button"
                onClick={() => setShowCustomForm((v) => !v)}
                className="px-4 py-2 text-xs font-semibold rounded-xl neo-btn-secondary min-h-[44px]"
              >
                {showCustomForm ? tr('Hide Custom Task', 'ফর্ম বন্ধ করুন') : tr('+ Custom Task', '+ কাস্টম কাজ')}
              </button>
            </div>
          </div>

          {genResult && (
            <div className="neo-card rounded-xl p-3 text-xs font-mono text-emerald-800 dark:text-emerald-300">
              {genResult.date}: generated={genResult.generated}, skippedDuplicates={genResult.skippedDuplicates}, unassignedSlotsSkipped={genResult.unassignedSlotsSkipped}
            </div>
          )}

          {showCustomForm && (
            <form onSubmit={handleCreateCustomTask} className="neo-surface rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold">{tr('Assign Custom Cleaning Task', 'কাস্টম পরিচ্ছন্নতা কাজ নির্ধারণ')}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  required
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Task title"
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <select
                  value={customZoneId || zones[0]?.id || ''}
                  onChange={(e) => setCustomZoneId(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.zone_code} — {z.name}
                    </option>
                  ))}
                </select>
                <select
                  value={customCleanerUid || approvedCleaners[0]?.uid || ''}
                  onChange={(e) => setCustomCleanerUid(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  {approvedCleaners.map((c) => (
                    <option key={c.uid} value={c.uid}>
                      {cleanDisplayText(c.display_name)}
                    </option>
                  ))}
                </select>
                <select
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value as CleaningTaskCategory)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  <option value="bin_cleaning">Bin Emptying & Cleaning</option>
                  <option value="floor_sweeping">Floor Sweeping</option>
                  <option value="litter_collection">Litter Pickup / Grounds</option>
                  <option value="waste_transfer">Waste Transfer to Collection Point</option>
                  <option value="inspection">Inspection / Special Event</option>
                  <option value="other">Other Cleaning Task</option>
                </select>
                <input
                  type="date"
                  value={customDate}
                  onChange={(e) => setCustomDate(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <select
                  value={customPriority}
                  onChange={(e) => setCustomPriority(e.target.value as TaskPriority)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
                <input
                  type="time"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <input
                  type="time"
                  value={customDue}
                  onChange={(e) => setCustomDue(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl neo-inset"
                />
                <label className="flex items-center gap-2 text-xs px-2">
                  <input
                    type="checkbox"
                    checked={customSweeping}
                    onChange={(e) => setCustomSweeping(e.target.checked)}
                  />
                  {t('includesFloorSweepingBadge')}
                </label>
              </div>
              <textarea
                rows={2}
                required
                value={customDesc}
                onChange={(e) => setCustomDesc(e.target.value)}
                placeholder="Task instructions"
                className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
              >
                {tr('Create Task', 'কাজ তৈরি করুন')}
              </button>
            </form>
          )}

          {/* Tasks Table & Filters */}
          <div className="neo-card rounded-2xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="date"
                value={taskDateFilter}
                onChange={(e) => setTaskDateFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <select
                value={taskZoneFilter}
                onChange={(e) => setTaskZoneFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Zones', 'সকল জোন')}</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.zone_code} — {z.name}
                  </option>
                ))}
              </select>
              <select
                value={taskStatusFilter}
                onChange={(e) => setTaskStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Statuses', 'সকল অবস্থা')}</option>
                <option value="assigned">Assigned</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="verified">Verified</option>
                <option value="rejected_for_correction">Rejected for Correction</option>
                <option value="cancelled">Cancelled</option>
              </select>
              <label className="flex items-center gap-2 text-xs px-2">
                <input
                  type="checkbox"
                  checked={overdueOnly}
                  onChange={(e) => setOverdueOnly(e.target.checked)}
                />
                {tr('Overdue Only', 'শুধুমাত্র বিলম্বিত')}
              </label>
            </div>

            {filteredTasks.length === 0 ? (
              <EmptyState
                title={tr('No cleaning tasks found', 'কোনো পরিচ্ছন্নতা কাজ নেই')}
                description={tr('Use "Generate Daily Tasks" or adjust filters.', '"দৈনিক কাজ তৈরি করুন" চাপুন বা ফিল্টার পরিবর্তন করুন।')}
              />
            ) : (
              <div className="space-y-3">
                {filteredTasks.map((tk) => {
                  const overdue = isCleaningTaskOverdue(tk);
                  const doneCount = (tk.checklist || []).filter((c) => c.completed).length;
                  const totalCount = (tk.checklist || []).length;
                  return (
                    <div key={tk.id} className="neo-inset rounded-2xl p-4 space-y-2 text-xs">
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
                            <span className="px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-medium">
                              {tk.includes_floor_sweeping ? t('includesFloorSweeping') : t('noRoutineFloorSweeping')}
                            </span>
                          </div>
                          <h4 className="font-bold text-sm mt-1">{cleanDisplayText(tk.title)}</h4>
                          <p className="text-slate-500">
                            {zoneMap.get(tk.zone_id)?.name || tk.zone_id} · Cleaner:{' '}
                            <strong>{cleanDisplayText(tk.assigned_cleaner_name || tk.assigned_cleaner_uid)}</strong> · Checklist:{' '}
                            {doneCount}/{totalCount}
                          </p>
                        </div>
                        <StatusLabel status={tk.status} />
                      </div>
                      {tk.completion_notes && (
                        <p className="text-slate-600 dark:text-slate-300 bg-white/40 dark:bg-black/20 rounded-lg px-2.5 py-1.5">
                          {tr('Cleaner Notes:', 'ক্লিনার নোট:')} {tk.completion_notes}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        {tk.status !== 'cancelled' && tk.status !== 'verified' && (
                          <button
                            type="button"
                            onClick={() => {
                              setReassignTarget(tk);
                              setNextCleanerUid(tk.assigned_cleaner_uid);
                            }}
                            className="px-3 py-1 rounded-lg neo-btn-secondary font-semibold"
                          >
                            {tr('Reassign', 'পুনঃনির্ধারণ')}
                          </button>
                        )}
                        {tk.status === 'completed' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setVerifyTarget({ task: tk, decision: 'verified' });
                                setVerifyNotes('');
                              }}
                              className="px-3 py-1 rounded-lg bg-emerald-800 text-white font-semibold"
                            >
                              <CalendarCheck2 className="w-3.5 h-3.5 inline mr-1" />
                              {tr('Verify', 'যাচাই')}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setVerifyTarget({ task: tk, decision: 'rejected_for_correction' });
                                setVerifyNotes('');
                              }}
                              className="px-3 py-1 rounded-lg bg-amber-700 text-white font-semibold"
                            >
                              {tr('Return for Correction', 'সংশোধনের জন্য ফেরত')}
                            </button>
                          </>
                        )}
                        {tk.status !== 'cancelled' && tk.status !== 'verified' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTarget(tk);
                              setCancelReason('');
                            }}
                            className="px-3 py-1 rounded-lg text-rose-700 dark:text-rose-400 font-semibold hover:underline"
                          >
                            {tr('Cancel', 'বাতিল')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reassign Modal */}
      {reassignTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const cleaner = approvedCleaners.find((c) => c.uid === nextCleanerUid);
              if (!cleaner) return;
              setBusy(true);
              try {
                await reassignCleaningTask({
                  taskId: reassignTarget.id,
                  taskTitle: reassignTarget.title,
                  zoneId: reassignTarget.zone_id,
                  taskDate: reassignTarget.task_date,
                  nextCleanerUid: cleaner.uid,
                  nextCleanerName: cleanDisplayText(cleaner.display_name),
                });
                onSuccess(tr('Task reassigned.', 'কাজ পুনঃনির্ধারিত হয়েছে।'));
                setReassignTarget(null);
              } catch (err) {
                onError(formatFriendlyFirestoreError(err, language));
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md neo-surface rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-bold">{tr('Reassign Cleaning Task', 'কাজ পুনঃনির্ধারণ')}</h3>
            <p className="text-xs text-slate-500">{reassignTarget.title}</p>
            <select
              value={nextCleanerUid}
              onChange={(e) => setNextCleanerUid(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            >
              {approvedCleaners.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {cleanDisplayText(c.display_name)}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReassignTarget(null)} className="px-4 py-2 text-xs rounded-xl neo-btn-secondary">
                {tr('Cancel', 'বাতিল')}
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white">
                {tr('Confirm Reassign', 'নিশ্চিত করুন')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Verify / Reject Modal */}
      {verifyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await verifyOrRejectCleaningTask({
                  taskId: verifyTarget.task.id,
                  taskTitle: verifyTarget.task.title,
                  zoneId: verifyTarget.task.zone_id,
                  cleanerUid: verifyTarget.task.assigned_cleaner_uid,
                  decision: verifyTarget.decision,
                  notes: verifyNotes || undefined,
                });
                onSuccess(tr('Task review recorded.', 'কাজ পর্যালোচনা সংরক্ষিত হয়েছে।'));
                setVerifyTarget(null);
              } catch (err) {
                onError(formatFriendlyFirestoreError(err, language));
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md neo-surface rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-bold">
              {verifyTarget.decision === 'verified'
                ? tr('Verify Completed Task', 'সম্পন্ন কাজ যাচাই করুন')
                : tr('Return Task for Correction', 'সংশোধনের জন্য ফেরত পাঠান')}
            </h3>
            <textarea
              rows={3}
              required={verifyTarget.decision === 'rejected_for_correction'}
              value={verifyNotes}
              onChange={(e) => setVerifyNotes(e.target.value)}
              placeholder={tr('Verification notes / correction instructions...', 'যাচাই মন্তব্য বা নির্দেশনা...')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setVerifyTarget(null)} className="px-4 py-2 text-xs rounded-xl neo-btn-secondary">
                {tr('Cancel', 'বাতিল')}
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white">
                {tr('Confirm', 'নিশ্চিত করুন')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel Task Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await cancelCleaningTask(cancelTarget.id, cancelReason);
                onSuccess(tr('Task cancelled.', 'কাজ বাতিল করা হয়েছে।'));
                setCancelTarget(null);
              } catch (err) {
                onError(formatFriendlyFirestoreError(err, language));
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md neo-surface rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-bold">{tr('Cancel Cleaning Task', 'পরিচ্ছন্নতা কাজ বাতিল')}</h3>
            <input
              required
              minLength={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={tr('Mandatory cancellation reason', 'বাতিলের কারণ লিখুন')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancelTarget(null)} className="px-4 py-2 text-xs rounded-xl neo-btn-secondary">
                {tr('Back', 'পিছনে')}
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-xl bg-rose-700 text-white">
                {tr('Cancel Task', 'বাতিল নিশ্চিত করুন')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
