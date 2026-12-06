import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, Wrench } from 'lucide-react';
import {
  getDustbinStatusLabel,
  getIssueTypeLabel,
  getMaintenanceTaskTypeLabel,
} from '../../constants/i18n';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import { adminUpdateIssue } from '../../services/firestore/issuesService';
import {
  createMaintenanceTask,
  verifyOrUpdateMaintenanceTask,
} from '../../services/firestore/maintenanceService';
import {
  CampusArea,
  CampusFloor,
  CampusSystemSettings,
  CampusZone,
  Dustbin,
  DustbinStatus,
  IssueReport,
  IssueReportStatus,
  MaintenanceTask,
  MaintenanceTaskStatus,
  MaintenanceTaskType,
  TaskPriority,
  VolunteerProfile,
} from '../../types/models';
import {
  formatLocalDateYmd,
  isIssueReportOverdue,
  isMaintenanceTaskOverdue,
} from '../../utils/campusOps';
import { cleanDisplayText } from '../../utils/display';
import { EmptyState, StatusLabel } from '../../components/common/DataStates';

interface AdminIssuesMaintenanceSectionProps {
  activeTab: 'issues' | 'maintenance';
  issues: IssueReport[];
  maintenanceTasks: MaintenanceTask[];
  zones: CampusZone[];
  floors: CampusFloor[];
  areas: CampusArea[];
  dustbins: Dustbin[];
  volunteers: VolunteerProfile[];
  campusSettings: CampusSystemSettings | null;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

const MAINT_TYPES: MaintenanceTaskType[] = [
  'garden_maintenance',
  'lawn_maintenance',
  'leaf_collection',
  'walkway_cleaning',
  'outdoor_litter_collection',
  'drain_water_issue',
  'tree_trimming',
  'bin_repair',
  'bin_replacement',
  'missing_bin_investigation',
  'general_campus_maintenance',
  'other',
];

export const AdminIssuesMaintenanceSection: React.FC<AdminIssuesMaintenanceSectionProps> = ({
  activeTab,
  issues,
  maintenanceTasks,
  zones,
  floors,
  areas,
  dustbins,
  volunteers,
  campusSettings,
  onSuccess,
  onError,
}) => {
  const { language, t } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [busy, setBusy] = useState(false);

  // Issue Filters & Edit Modal
  const [issueZoneFilter, setIssueZoneFilter] = useState('all');
  const [issueStatusFilter, setIssueStatusFilter] = useState('all');
  const [issueOverdueOnly, setIssueOverdueOnly] = useState(false);
  const [manageIssue, setManageIssue] = useState<IssueReport | null>(null);
  const [issStatus, setIssStatus] = useState<IssueReportStatus>('assigned');
  const [issPriority, setIssPriority] = useState<TaskPriority>('medium');
  const [issCleanerUids, setIssCleanerUids] = useState<string[]>([]);
  const [issDueDate, setIssDueDate] = useState('');
  const [issAdminNotes, setIssAdminNotes] = useState('');
  const [issSyncBinStatus, setIssSyncBinStatus] = useState<'' | DustbinStatus>('');

  // Maintenance Form & Verify Modal
  const [maintTitle, setMaintTitle] = useState('');
  const [maintType, setMaintType] = useState<MaintenanceTaskType>('garden_maintenance');
  const [maintZoneId, setMaintZoneId] = useState('');
  const [maintAreaId, setMaintAreaId] = useState('');
  const [maintBinId, setMaintBinId] = useState('');
  const [maintCleanerUid, setMaintCleanerUid] = useState('');
  const [maintDueDate, setMaintDueDate] = useState(formatLocalDateYmd());
  const [maintPriority, setMaintPriority] = useState<TaskPriority>('medium');
  const [maintInstructions, setMaintInstructions] = useState('');
  const [maintAuthReq, setMaintAuthReq] = useState(false);
  const [maintAuthConfirmed, setMaintAuthConfirmed] = useState(false);
  const [maintFilterStatus, setMaintFilterStatus] = useState('all');
  const [editMaint, setEditMaint] = useState<MaintenanceTask | null>(null);
  const [editMaintStatus, setEditMaintStatus] = useState<MaintenanceTaskStatus>('verified');
  const [editMaintNotes, setEditMaintNotes] = useState('');

  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);
  const floorMap = useMemo(() => new Map(floors.map((f) => [f.id, f])), [floors]);
  const approvedCleaners = useMemo(
    () => volunteers.filter((v) => v.volunteer_status === 'approved' && !v.is_deleted),
    [volunteers]
  );

  const filteredIssues = useMemo(() => {
    const now = new Date();
    return issues
      .filter((i) => !i.is_deleted)
      .filter((i) => (issueZoneFilter === 'all' ? true : i.zone_id === issueZoneFilter))
      .filter((i) => (issueStatusFilter === 'all' ? true : i.status === issueStatusFilter))
      .filter((i) => (!issueOverdueOnly ? true : isIssueReportOverdue(i, now)));
  }, [issues, issueZoneFilter, issueStatusFilter, issueOverdueOnly]);

  const filteredMaintenance = useMemo(() => {
    return maintenanceTasks.filter((m) =>
      maintFilterStatus === 'all' ? true : m.status === maintFilterStatus
    );
  }, [maintenanceTasks, maintFilterStatus]);

  const handleSaveIssueAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manageIssue) return;
    setBusy(true);
    try {
      await adminUpdateIssue({
        report: manageIssue,
        status: issStatus,
        priority: issPriority,
        assigned_cleaner_uids: issCleanerUids,
        due_date: issDueDate || null,
        admin_notes: issAdminNotes || undefined,
        syncDustbinStatus: issSyncBinStatus || undefined,
      });
      onSuccess(tr('Issue report updated & routed.', 'সমস্যা রিপোর্ট হালনাগাদ ও নির্ধারিত হয়েছে।'));
      setManageIssue(null);
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    const zId = maintZoneId || zones[0]?.id;
    if (!zId) {
      onError(tr('Select a zone.', 'একটি জোন নির্বাচন করুন।'));
      return;
    }
    const cleaner = approvedCleaners.find((c) => c.uid === maintCleanerUid);
    setBusy(true);
    try {
      await createMaintenanceTask({
        title: maintTitle,
        task_type: maintType,
        zone_id: zId,
        area_id: maintAreaId || null,
        bin_id: maintBinId || null,
        assigned_cleaner_uid: maintCleanerUid || null,
        assigned_cleaner_name: cleaner ? cleanDisplayText(cleaner.display_name) : undefined,
        due_date: maintDueDate,
        priority: maintPriority,
        instructions: maintInstructions,
        requires_authorized_personnel: maintAuthReq || maintType === 'tree_trimming',
        authorizedConfirmed: maintAuthConfirmed,
        requires_verification: Boolean(campusSettings?.maintenance_tasks_require_verification ?? true),
      });
      onSuccess(tr('Maintenance task created.', 'রক্ষণাবেক্ষণ কাজ তৈরি হয়েছে।'));
      setMaintTitle('');
      setMaintInstructions('');
      setMaintAuthConfirmed(false);
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {activeTab === 'issues' && (
        <div className="neo-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              {tr('Campus Issue Reports', 'ক্যাম্পাস সমস্যা রিপোর্ট')} ({filteredIssues.length})
            </h3>
            <div className="flex flex-wrap gap-2">
              <select
                value={issueZoneFilter}
                onChange={(e) => setIssueZoneFilter(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Zones', 'সকল জোন')}</option>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.zone_code} — {z.name}
                  </option>
                ))}
              </select>
              <select
                value={issueStatusFilter}
                onChange={(e) => setIssueStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Statuses', 'সকল অবস্থা')}</option>
                <option value="open">Open</option>
                <option value="assigned">Assigned</option>
                <option value="in_progress">In Progress</option>
                <option value="resolved">Resolved</option>
                <option value="verified">Verified</option>
                <option value="closed">Closed</option>
                <option value="reopened">Reopened</option>
              </select>
              <label className="flex items-center gap-1.5 text-xs px-2">
                <input
                  type="checkbox"
                  checked={issueOverdueOnly}
                  onChange={(e) => setIssueOverdueOnly(e.target.checked)}
                />
                {tr('Overdue', 'বিলম্বিত')}
              </label>
            </div>
          </div>

          {filteredIssues.length === 0 ? (
            <EmptyState
              title={tr('No issue reports match filters', 'কোনো সমস্যা রিপোর্ট নেই')}
              description={tr('New reports from students, staff, or anonymous campus visitors appear here.', 'শিক্ষার্থী ও ক্যাম্পাস ব্যবহারকারীদের রিপোর্ট এখানে দেখা যাবে।')}
            />
          ) : (
            <div className="space-y-3">
              {filteredIssues.map((iss) => {
                const overdue = isIssueReportOverdue(iss);
                return (
                  <div key={iss.id} className="neo-inset rounded-2xl p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold">{iss.id}</span>
                          <span className="font-semibold text-emerald-800 dark:text-emerald-400">
                            {getIssueTypeLabel(language, iss.issue_type)}
                          </span>
                          {iss.unassigned_for_admin && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-semibold">
                              {tr('Needs Routing', 'নির্ধারণ প্রয়োজন')}
                            </span>
                          )}
                          {overdue && (
                            <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 font-semibold">
                              {tr('Overdue', 'বিলম্বিত')}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 mt-1">{iss.description}</p>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {zoneMap.get(iss.zone_id)?.name || iss.zone_id}
                          {iss.floor_id ? ` · ${floorMap.get(iss.floor_id)?.floor_code || iss.floor_id}` : ''}
                          {iss.bin_code ? ` · Bin ${iss.bin_code}` : ''} · Reporter: {iss.reporter_name || 'Anonymous'}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <StatusLabel status={iss.status} />
                        <span className="text-[11px] font-mono uppercase text-slate-500">{iss.priority}</span>
                      </div>
                    </div>

                    {iss.resolution_notes && (
                      <p className="bg-white/40 dark:bg-black/20 rounded-lg px-2.5 py-1.5">
                        <strong>{tr('Cleaner Resolution:', 'সমাধান নোট:')}</strong> {iss.resolution_notes}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500">
                        {tr('History events:', 'ইতিহাস:')} {iss.action_history?.length || 0}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setManageIssue(iss);
                          setIssStatus(iss.status);
                          setIssPriority(iss.priority);
                          setIssCleanerUids(iss.assigned_cleaner_uids || []);
                          setIssDueDate(iss.due_date || '');
                          setIssAdminNotes(iss.admin_notes || '');
                          setIssSyncBinStatus('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-800 text-white font-semibold"
                      >
                        {tr('Route / Verify Issue', 'নির্ধারণ ও যাচাই')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'maintenance' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateMaintenance} className="neo-surface rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Wrench className="w-4 h-4 text-emerald-700" />
              {tr('Schedule Garden, Grounds & Bin Maintenance', 'বাগান, প্রাঙ্গণ ও ডাস্টবিন রক্ষণাবেক্ষণ')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={maintTitle}
                onChange={(e) => setMaintTitle(e.target.value)}
                placeholder="Task title (e.g., Repair AB-GF-B02 hinge)"
                className="sm:col-span-2 px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <select
                value={maintType}
                onChange={(e) => {
                  const val = e.target.value as MaintenanceTaskType;
                  setMaintType(val);
                  if (val === 'tree_trimming') setMaintAuthReq(true);
                }}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                {MAINT_TYPES.map((mt) => (
                  <option key={mt} value={mt}>
                    {getMaintenanceTaskTypeLabel(language, mt)}
                  </option>
                ))}
              </select>
              <select
                value={maintZoneId || zones[0]?.id || ''}
                onChange={(e) => setMaintZoneId(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.zone_code} — {z.name}
                  </option>
                ))}
              </select>
              <select
                value={maintAreaId}
                onChange={(e) => setMaintAreaId(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="">{tr('Optional Area', 'ঐচ্ছিক এলাকা')}</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.area_code} — {a.name}
                  </option>
                ))}
              </select>
              <select
                value={maintBinId}
                onChange={(e) => setMaintBinId(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="">{tr('Optional Dustbin', 'ঐচ্ছিক ডাস্টবিন')}</option>
                {dustbins.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bin_code}
                  </option>
                ))}
              </select>
              <select
                value={maintCleanerUid}
                onChange={(e) => setMaintCleanerUid(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="">{tr('Unassigned / Hold for Authorized Team', 'অনির্ধারিত')}</option>
                {approvedCleaners.map((c) => (
                  <option key={c.uid} value={c.uid}>
                    {cleanDisplayText(c.display_name)}
                  </option>
                ))}
              </select>
              <input
                type="date"
                required
                value={maintDueDate}
                onChange={(e) => setMaintDueDate(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <select
                value={maintPriority}
                onChange={(e) => setMaintPriority(e.target.value as TaskPriority)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>

            {(maintType === 'tree_trimming' || maintAuthReq) && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs space-y-2">
                <div className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-300">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{t('treeTrimmingSafetyWarning')}</span>
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={maintAuthConfirmed}
                    onChange={(e) => setMaintAuthConfirmed(e.target.checked)}
                  />
                  {tr(
                    'Confirm authorized campus maintenance/safety personnel have approved execution (otherwise task saves as "Requires Authorized Personnel")',
                    'অনুমোদিত রক্ষণাবেক্ষণ/নিরাপত্তা কর্মীর অনুমোদন নিশ্চিত করুন'
                  )}
                </label>
              </div>
            )}

            <textarea
              rows={2}
              required
              value={maintInstructions}
              onChange={(e) => setMaintInstructions(e.target.value)}
              placeholder={tr('Maintenance instructions & safety notes', 'রক্ষণাবেক্ষণ নির্দেশনা ও নিরাপত্তা নোট')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
            >
              {tr('Create Maintenance Task', 'রক্ষণাবেক্ষণ কাজ তৈরি করুন')}
            </button>
          </form>

          {/* Maintenance Tasks List */}
          <div className="neo-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">
                {tr('Maintenance Tasks Queue', 'রক্ষণাবেক্ষণ কাজের তালিকা')} ({filteredMaintenance.length})
              </h3>
              <select
                value={maintFilterStatus}
                onChange={(e) => setMaintFilterStatus(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Statuses', 'সকল অবস্থা')}</option>
                <option value="requires_authorized_personnel">Requires Authorized Personnel</option>
                <option value="scheduled">Scheduled</option>
                <option value="assigned">Assigned</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="verified">Verified</option>
                <option value="deferred">Deferred</option>
              </select>
            </div>

            {filteredMaintenance.length === 0 ? (
              <EmptyState
                title={tr('No maintenance tasks found', 'কোনো রক্ষণাবেক্ষণ কাজ নেই')}
                description={tr('Create garden care, lawn mowing, tree trimming safety gate, or bin repair tasks above.', 'উপরে বাগান, ঘাস কাটা বা ডাস্টবিন মেরামতের কাজ তৈরি করুন।')}
              />
            ) : (
              <div className="space-y-3">
                {filteredMaintenance.map((m) => {
                  const overdue = isMaintenanceTaskOverdue(m);
                  return (
                    <div key={m.id} className="neo-inset rounded-2xl p-4 space-y-2 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                              Due {m.due_date}
                            </span>
                            <span>{getMaintenanceTaskTypeLabel(language, m.task_type)}</span>
                            {m.requires_authorized_personnel && (
                              <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-semibold">
                                Authorized Safety Gate
                              </span>
                            )}
                            {overdue && (
                              <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 font-semibold">
                                Overdue
                              </span>
                            )}
                          </div>
                          <h4 className="font-bold text-sm mt-1">{cleanDisplayText(m.title)}</h4>
                          <p className="text-slate-500">
                            {zoneMap.get(m.zone_id)?.name || m.zone_id}
                            {m.assigned_cleaner_name ? ` · ${m.assigned_cleaner_name}` : ''}
                          </p>
                        </div>
                        <StatusLabel status={m.status} />
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{m.instructions}</p>
                      {m.completion_notes && (
                        <p className="bg-white/40 dark:bg-black/20 rounded-lg px-2.5 py-1.5">
                          <strong>{tr('Completion Notes:', 'সম্পন্ন নোট:')}</strong> {m.completion_notes}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditMaint(m);
                          setEditMaintStatus(m.status === 'completed' ? 'verified' : m.status);
                          setEditMaintNotes(m.verification_notes || '');
                        }}
                        className="px-3 py-1 rounded-lg neo-btn-secondary font-semibold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 inline mr-1" />
                        {tr('Review / Update Status', 'পর্যালোচনা ও হালনাগাদ')}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Manage Issue Modal */}
      {manageIssue && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveIssueAdmin} className="w-full max-w-lg max-h-[90vh] overflow-y-auto neo-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold">
              {tr('Manage Issue Report', 'সমস্যা রিপোর্ট পরিচালনা')} ({manageIssue.id})
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">{manageIssue.description}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={issStatus}
                onChange={(e) => setIssStatus(e.target.value as IssueReportStatus)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                {(['open', 'assigned', 'in_progress', 'resolved', 'verified', 'closed', 'reopened'] as IssueReportStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
              <select
                value={issPriority}
                onChange={(e) => setIssPriority(e.target.value as TaskPriority)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
              <input
                type="date"
                value={issDueDate}
                onChange={(e) => setIssDueDate(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl neo-inset"
              />
            </div>

            <div>
              <p className="text-xs font-medium mb-1">{tr('Assign Cleaners', 'ক্লিনার নির্ধারণ')}</p>
              <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
                {approvedCleaners.map((c) => (
                  <label key={c.uid} className="inline-flex items-center gap-1.5 text-xs neo-inset px-2.5 py-1 rounded-lg">
                    <input
                      type="checkbox"
                      checked={issCleanerUids.includes(c.uid)}
                      onChange={(e) =>
                        setIssCleanerUids((prev) =>
                          e.target.checked ? [...prev, c.uid] : prev.filter((x) => x !== c.uid)
                        )
                      }
                    />
                    {cleanDisplayText(c.display_name)}
                  </label>
                ))}
              </div>
            </div>

            {manageIssue.bin_id && (
              <div>
                <label className="block text-xs font-medium mb-1">
                  {tr('Sync Linked Dustbin Status (optional)', 'সংশ্লিষ্ট ডাস্টবিনের অবস্থা হালনাগাদ (ঐচ্ছিক)')}
                </label>
                <select
                  value={issSyncBinStatus}
                  onChange={(e) => setIssSyncBinStatus(e.target.value as '' | DustbinStatus)}
                  className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
                >
                  <option value="">{tr('Do not change bin status', 'অপরিবর্তিত রাখুন')}</option>
                  {(['active', 'full', 'damaged', 'missing', 'under_maintenance'] as DustbinStatus[]).map((bs) => (
                    <option key={bs} value={bs}>
                      {getDustbinStatusLabel(language, bs)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <textarea
              rows={2}
              value={issAdminNotes}
              onChange={(e) => setIssAdminNotes(e.target.value)}
              placeholder={tr('Admin notes (recorded in timeline)', 'অ্যাডমিন নোট')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />

            {manageIssue.action_history?.length > 0 && (
              <div className="neo-inset rounded-xl p-3 space-y-1 text-[11px]">
                <p className="font-semibold">{tr('Action Timeline', 'অ্যাকশন টাইমলাইন')}</p>
                {manageIssue.action_history.map((ev, idx) => (
                  <div key={idx} className="text-slate-600 dark:text-slate-300">
                    {ev.timestamp_iso.slice(0, 16).replace('T', ' ')} · <strong>{ev.actor_name}</strong> → {ev.status_after}
                    {ev.note ? ` (${ev.note})` : ''}
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setManageIssue(null)} className="px-4 py-2 text-xs rounded-xl neo-btn-secondary">
                {tr('Cancel', 'বাতিল')}
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white">
                {tr('Save Issue Update', 'হালনাগাদ সংরক্ষণ করুন')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Maintenance Review Modal */}
      {editMaint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await verifyOrUpdateMaintenanceTask({
                  taskId: editMaint.id,
                  status: editMaintStatus,
                  verification_notes: editMaintNotes || undefined,
                  zone_id: editMaint.zone_id,
                  title: editMaint.title,
                  due_date: editMaint.due_date,
                });
                onSuccess(tr('Maintenance task updated.', 'রক্ষণাবেক্ষণ কাজ হালনাগাদ হয়েছে।'));
                setEditMaint(null);
              } catch (err) {
                onError(formatFriendlyFirestoreError(err, language));
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-md neo-surface rounded-2xl p-6 space-y-4"
          >
            <h3 className="text-base font-bold">{cleanDisplayText(editMaint.title)}</h3>
            <select
              value={editMaintStatus}
              onChange={(e) => setEditMaintStatus(e.target.value as MaintenanceTaskStatus)}
              className="w-full px-3 py-2 text-sm rounded-xl neo-inset"
            >
              {(
                [
                  'scheduled',
                  'assigned',
                  'in_progress',
                  'completed',
                  'verified',
                  'rejected_for_correction',
                  'deferred',
                  'cancelled',
                  'requires_authorized_personnel',
                ] as MaintenanceTaskStatus[]
              ).map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <textarea
              rows={3}
              value={editMaintNotes}
              onChange={(e) => setEditMaintNotes(e.target.value)}
              placeholder={tr('Verification / audit notes', 'যাচাই মন্তব্য')}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditMaint(null)} className="px-4 py-2 text-xs rounded-xl neo-btn-secondary">
                {tr('Cancel', 'বাতিল')}
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white">
                {tr('Save', 'সংরক্ষণ')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
