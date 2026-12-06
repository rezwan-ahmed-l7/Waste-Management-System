import React, { useMemo, useState } from 'react';
import { BarChart3, Bell, CheckCircle2, FileText, Megaphone, Settings } from 'lucide-react';
import {
  getCampusWasteCategoryLabel,
  getRoleLabel,
} from '../../constants/i18n';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { isBootstrappedSuperAdminEmail } from '../../services/auth/authService';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  saveCampusSystemSettings,
  saveCampusWasteCategory,
} from '../../services/firestore/campusLocationService';
import {
  markNotificationRead,
  markNotificationsReadByIds,
} from '../../services/firestore/notificationsService';
import {
  saveAnnouncement,
  setUserAccountStatus,
  updateUserRoleDoc,
} from '../../services/firestore/operationsService';
import {
  Announcement,
  AnnouncementAudience,
  AppNotification,
  AuditLogEntry,
  CampusAttendanceRecord,
  CampusSystemSettings,
  CampusWasteCategory,
  CampusZone,
  CleaningTask,
  CollectionPointTransfer,
  IssueReport,
  MaintenanceTask,
  UserProfile,
  UserRoleDoc,
  UserRoleName,
  WasteCollectionRecord,
} from '../../types/models';
import {
  isCleaningTaskOverdue,
  isIssueReportOverdue,
  isMaintenanceTaskOverdue,
} from '../../utils/campusOps';
import { cleanDisplayText } from '../../utils/display';
import { downloadCsv } from '../../utils/exportCsv';
import {
  DisplayRole,
  resolveEffectiveRoleState,
  timestampToMillis,
} from '../../utils/workflow';
import { EmptyState, StatusLabel } from '../../components/common/DataStates';

interface AdminAnalyticsAuditSettingsProps {
  activeTab: 'analytics' | 'notifications' | 'audit_logs' | 'settings';
  zones: CampusZone[];
  tasks: CleaningTask[];
  attendanceRecords: CampusAttendanceRecord[];
  issues: IssueReport[];
  maintenanceTasks: MaintenanceTask[];
  collectionRecords: WasteCollectionRecord[];
  transfers: CollectionPointTransfer[];
  wasteCategories: CampusWasteCategory[];
  campusSettings: CampusSystemSettings | null;
  announcements: Announcement[];
  notifications: AppNotification[];
  auditLogs: AuditLogEntry[];
  users: UserProfile[];
  roleDocs: UserRoleDoc[];
  onNavigateTab: (tab: string) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminAnalyticsAuditSettingsSection: React.FC<AdminAnalyticsAuditSettingsProps> = ({
  activeTab,
  zones,
  tasks,
  attendanceRecords,
  issues,
  maintenanceTasks,
  collectionRecords,
  transfers,
  wasteCategories,
  campusSettings,
  announcements,
  notifications,
  auditLogs,
  users,
  roleDocs,
  onNavigateTab,
  onSuccess,
  onError,
}) => {
  const { user, isSuperAdmin } = useAuth();
  const { language, t } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [busy, setBusy] = useState(false);

  // Settings Form
  const [campusName, setCampusName] = useState(
    campusSettings?.campus_name || 'Bangladesh Army University of Science and Technology (BAUST), Saidpur'
  );
  const [collectionPoint, setCollectionPoint] = useState(
    campusSettings?.default_collection_point || 'Central Campus Waste Collection Point'
  );
  const [normalVerify, setNormalVerify] = useState(
    campusSettings?.normal_tasks_require_verification ?? false
  );
  const [maintVerify, setMaintVerify] = useState(
    campusSettings?.maintenance_tasks_require_verification ?? true
  );
  const [allowAnon, setAllowAnon] = useState(
    campusSettings?.allow_anonymous_issue_reports ?? true
  );

  // Waste Category Quick Edit
  const [editCat, setEditCat] = useState<CampusWasteCategory | null>(null);
  const [catName, setCatName] = useState('');
  const [catExamples, setCatExamples] = useState('');
  const [catHandling, setCatHandling] = useState('');

  // Announcements
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annAudience, setAnnAudience] = useState<AnnouncementAudience>('all');

  // Audit Log Filter
  const [auditSearch, setAuditSearch] = useState('');

  // Role Management Search
  const [userSearch, setUserSearch] = useState('');

  const roleMap = useMemo(() => new Map(roleDocs.map((r) => [r.uid, r])), [roleDocs]);

  const zoneCompletionStats = useMemo(() => {
    return zones.map((z) => {
      const zTasks = tasks.filter((tk) => tk.zone_id === z.id && tk.status !== 'cancelled');
      const done = zTasks.filter((tk) => tk.status === 'completed' || tk.status === 'verified').length;
      return {
        zone: z,
        total: zTasks.length,
        done,
        rate: zTasks.length > 0 ? Math.round((done / zTasks.length) * 100) : 0,
      };
    });
  }, [zones, tasks]);

  const filteredAudits = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((a) => {
      if (!q) return true;
      return (
        a.action.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        (a.actor_email || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users
      .filter((u) => !u.is_deleted)
      .filter((u) => {
        if (!q) return true;
        return (
          cleanDisplayText(u.full_name).toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q)
        );
      });
  }, [users, userSearch]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveCampusSystemSettings({
        campus_name: campusName,
        default_collection_point: collectionPoint,
        normal_tasks_require_verification: normalVerify,
        maintenance_tasks_require_verification: maintVerify,
        allow_anonymous_issue_reports: allowAnon,
      });
      onSuccess(tr('BAUST campus settings updated.', 'ক্যাম্পাস সেটিংস সংরক্ষিত হয়েছে।'));
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveWasteCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCat) return;
    setBusy(true);
    try {
      await saveCampusWasteCategory({
        id: editCat.id,
        code: editCat.code,
        name: catName,
        name_bn: editCat.name_bn,
        description: editCat.description,
        description_bn: editCat.description_bn,
        examples: catExamples,
        examples_bn: editCat.examples_bn,
        handling_note: catHandling,
        handling_note_bn: editCat.handling_note_bn,
        sort_order: editCat.sort_order,
        active: editCat.active,
      });
      onSuccess(tr('Waste category updated.', 'বর্জ্য ধারা হালনাগাদ হয়েছে।'));
      setEditCat(null);
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveAnnouncement({
        title: annTitle,
        content: annContent,
        audience: annAudience,
        status: 'published',
      });
      onSuccess(tr('Campus announcement published.', 'ক্যাম্পাস ঘোষণা প্রকাশিত হয়েছে।'));
      setAnnTitle('');
      setAnnContent('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const handleQuickRoleUpdate = async (targetUser: UserProfile, nextRole: UserRoleName | 'none') => {
    setBusy(true);
    try {
      await updateUserRoleDoc({
        targetUid: targetUser.uid,
        roles: nextRole === 'none' ? [] : [nextRole],
        assigned_station_ids: [],
        assigned_zones: [],
      });
      onSuccess(tr(`Updated role for ${targetUser.full_name}.`, `${targetUser.full_name}-এর ভূমিকা হালনাগাদ হয়েছে।`));
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="neo-card rounded-2xl p-4">
              <p className="text-xs text-slate-500">{tr('Overdue Cleaning Tasks', 'বিলম্বিত পরিচ্ছন্নতা কাজ')}</p>
              <p className="text-2xl font-bold font-mono text-rose-700 dark:text-rose-400">
                {tasks.filter((tk) => isCleaningTaskOverdue(tk)).length}
              </p>
            </div>
            <div className="neo-card rounded-2xl p-4">
              <p className="text-xs text-slate-500">{tr('Overdue Issues', 'বিলম্বিত সমস্যা')}</p>
              <p className="text-2xl font-bold font-mono text-amber-700 dark:text-amber-400">
                {issues.filter((i) => isIssueReportOverdue(i)).length}
              </p>
            </div>
            <div className="neo-card rounded-2xl p-4">
              <p className="text-xs text-slate-500">{tr('Overdue Maintenance', 'বিলম্বিত রক্ষণাবেক্ষণ')}</p>
              <p className="text-2xl font-bold font-mono text-amber-700 dark:text-amber-400">
                {maintenanceTasks.filter((m) => isMaintenanceTaskOverdue(m)).length}
              </p>
            </div>
            <div className="neo-card rounded-2xl p-4">
              <p className="text-xs text-slate-500">{tr('Attendance Logs', 'উপস্থিতি রেকর্ড')}</p>
              <p className="text-2xl font-bold font-mono text-emerald-700 dark:text-emerald-400">
                {attendanceRecords.length}
              </p>
            </div>
          </div>

          <div className="neo-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-700" />
                {tr('Zone Completion Rate', 'জোনভিত্তিক কাজ সম্পন্নের হার')}
              </h3>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'baust_zone_analytics.csv',
                    ['Zone Code', 'Zone Name', 'Completed Tasks', 'Total Tasks', 'Completion %'],
                    zoneCompletionStats.map((s) => [
                      s.zone.zone_code,
                      s.zone.name,
                      s.done,
                      s.total,
                      `${s.rate}%`,
                    ])
                  )
                }
                className="px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {t('exportCsv')}
              </button>
            </div>
            <div className="space-y-3 text-xs">
              {zoneCompletionStats.map((item) => (
                <div key={item.zone.id} className="space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold">
                      {item.zone.zone_code} — {item.zone.name}
                    </span>
                    <span className="font-mono">
                      {item.done}/{item.total} ({item.rate}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-700"
                      style={{ width: `${item.rate}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="neo-card rounded-2xl p-5 text-xs">
            <h3 className="text-sm font-bold mb-2">
              {tr('Stage 1 & Stage 2 Waste Summary', 'ধাপ ১ ও ধাপ ২ বর্জ্য সারসংক্ষেপ')}
            </h3>
            <p className="text-slate-600 dark:text-slate-300">
              {tr('Stage 1 Zone Collection Logs:', 'ধাপ ১ জোন সংগ্রহ:')} <strong>{collectionRecords.length}</strong> ·{' '}
              {tr('Stage 2 Central Point Transfers:', 'ধাপ ২ কেন্দ্রীয় স্থানান্তর:')} <strong>{transfers.length}</strong>
            </p>
          </div>
        </div>
      )}

      {activeTab === 'notifications' && (
        <div className="neo-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold flex items-center gap-2">
              <Bell className="w-4 h-4 text-emerald-700" />
              {tr('Admin Operational Notifications', 'অ্যাডমিন বিজ্ঞপ্তিসমূহ')} ({notifications.length})
            </h3>
            {notifications.some((n) => !n.is_read) && (
              <button
                type="button"
                onClick={() =>
                  void markNotificationsReadByIds(
                    notifications.filter((n) => !n.is_read).map((n) => n.id)
                  )
                }
                className="px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {tr('Mark All Read', 'সব পঠিত চিহ্নিত করুন')}
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <EmptyState
              title={tr('No notifications', 'কোনো বিজ্ঞপ্তি নেই')}
              description={tr('New operational alerts appear here automatically.', 'নতুন অপারেশনাল বিজ্ঞপ্তি এখানে দেখা যাবে।')}
            />
          ) : (
            <div className="divide-y divide-emerald-900/10 dark:divide-white/10 text-xs">
              {notifications.map((n) => (
                <div key={n.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      {!n.is_read && <span className="inline-block w-2 h-2 rounded-full bg-emerald-600 mr-1.5" />}
                      {language === 'bn' && n.title_bn ? n.title_bn : n.title}
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      {language === 'bn' && n.message_bn ? n.message_bn : n.message}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {n.target_tab && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab(n.target_tab!)}
                        className="px-2.5 py-1 rounded-lg neo-btn-secondary font-semibold"
                      >
                        {tr('Open', 'খুলুন')}
                      </button>
                    )}
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(n.id)}
                        className="px-2.5 py-1 rounded-lg text-emerald-700 font-semibold"
                      >
                        {tr('Read', 'পঠিত')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'audit_logs' && (
        <div className="neo-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-700" />
              {tr('Immutable Audit Trail', 'অপরিবর্তনীয় অডিট লগ')} ({filteredAudits.length})
            </h3>
            <div className="flex gap-2">
              <input
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder={tr('Filter audit logs...', 'অডিট লগ খুঁজুন...')}
                className="px-3 py-1.5 text-xs rounded-xl neo-inset"
              />
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'baust_audit_logs.csv',
                    ['Timestamp', 'Action', 'Entity Type', 'Entity ID', 'Actor', 'Description'],
                    filteredAudits.map((a) => [
                      new Date(timestampToMillis(a.timestamp)).toISOString(),
                      a.action,
                      a.entity_type,
                      a.entity_id,
                      a.actor_email || a.actor_uid,
                      a.description,
                    ])
                  )
                }
                className="px-3 py-1.5 text-xs font-semibold rounded-xl neo-btn-secondary"
              >
                {t('exportCsv')}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-emerald-900/10 dark:border-white/10 text-left text-slate-500">
                  <th className="py-2 pr-3">{tr('Action', 'অ্যাকশন')}</th>
                  <th className="py-2 pr-3">{tr('Entity', 'এনটিটি')}</th>
                  <th className="py-2 pr-3">{tr('Actor', 'ব্যবহারকারী')}</th>
                  <th className="py-2">{tr('Description', 'বিবরণ')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                {filteredAudits.slice(0, 100).map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                      {a.action}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px]">
                      {a.entity_type}:{a.entity_id}
                    </td>
                    <td className="py-2 pr-3 text-[11px]">{a.actor_email || a.actor_uid}</td>
                    <td className="py-2">{a.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Campus System Settings */}
            <form onSubmit={handleSaveSettings} className="neo-surface rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Settings className="w-4 h-4 text-emerald-700" />
                {tr('BAUST Campus Operations Settings', 'BAUST ক্যাম্পাস অপারেশন সেটিংস')}
              </h3>
              <div>
                <label className="block text-xs font-medium mb-1">{tr('Campus Name', 'ক্যাম্পাসের নাম')}</label>
                <input
                  required
                  value={campusName}
                  onChange={(e) => setCampusName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{tr('Default Collection Point', 'ডিফল্ট সংগ্রহ পয়েন্ট')}</label>
                <input
                  required
                  value={collectionPoint}
                  onChange={(e) => setCollectionPoint(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
                />
              </div>
              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={normalVerify}
                    onChange={(e) => setNormalVerify(e.target.checked)}
                  />
                  {tr('Require Admin verification for routine cleaning rounds', 'দৈনিক রাউন্ড শেষে অ্যাডমিন যাচাই আবশ্যক')}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={maintVerify}
                    onChange={(e) => setMaintVerify(e.target.checked)}
                  />
                  {tr('Require Admin verification for maintenance tasks', 'রক্ষণাবেক্ষণ কাজের পর অ্যাডমিন যাচাই আবশ্যক')}
                </label>
                <label className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
                  <input
                    type="checkbox"
                    checked={allowAnon}
                    onChange={(e) => setAllowAnon(e.target.checked)}
                  />
                  {tr('Allow anonymous campus issue reports (Public Portal)', 'অতিথিদের বেনামী সমস্যা রিপোর্ট অনুমতি দিন')}
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
              >
                {tr('Save Campus Settings', 'সেটিংস সংরক্ষণ করুন')}
              </button>
            </form>

            {/* Campus Announcements Publisher */}
            <form onSubmit={handlePublishAnnouncement} className="neo-surface rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-emerald-700" />
                {tr('Publish Campus Announcement', 'ক্যাম্পাস ঘোষণা প্রকাশ করুন')}
              </h3>
              <input
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder={tr('Announcement title', 'ঘোষণার শিরোনাম')}
                className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <select
                value={annAudience}
                onChange={(e) => setAnnAudience(e.target.value as AnnouncementAudience)}
                className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
              >
                <option value="all">{tr('All Campus Users', 'সকল ব্যবহারকারী')}</option>
                <option value="cleaners">{tr('Cleaners Only', 'শুধুমাত্র পরিচ্ছন্নতাকর্মী')}</option>
                <option value="participants">{tr('Participants Only', 'শুধুমাত্র অংশগ্রহণকারী')}</option>
                <option value="staff">{tr('Admin Staff Only', 'শুধুমাত্র অ্যাডমিন')}</option>
              </select>
              <textarea
                rows={3}
                required
                value={annContent}
                onChange={(e) => setAnnContent(e.target.value)}
                placeholder={tr('Notice body...', 'ঘোষণার বিস্তারিত...')}
                className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-800 text-white"
              >
                {tr('Publish Notice', 'প্রকাশ করুন')}
              </button>
              <p className="text-[11px] text-slate-500">
                {tr('Total announcements:', 'মোট ঘোষণা:')} {announcements.length}
              </p>
            </form>
          </div>

          {/* 3 Waste Categories Editor */}
          <div className="neo-card rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold">
              {tr('3 Campus Waste Categories', '৩টি ক্যাম্পাস বর্জ্য ধারা')} ({wasteCategories.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              {wasteCategories.map((wc) => (
                <div key={wc.id} className="neo-inset rounded-xl p-3 space-y-1.5">
                  <p className="font-bold text-emerald-800 dark:text-emerald-400">
                    {getCampusWasteCategoryLabel(language, wc.code)}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">{wc.examples}</p>
                  <p className="text-[11px] text-slate-500">{wc.handling_note}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditCat(wc);
                      setCatName(wc.name);
                      setCatExamples(wc.examples);
                      setCatHandling(wc.handling_note);
                    }}
                    className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                  >
                    {tr('Edit Category', 'সম্পাদনা')}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Super Admin Role & User Access Governance */}
          <div className="neo-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold">
                  {tr('User Roles & Access Control', 'ব্যবহারকারী ভূমিকা ও প্রবেশাধিকার')}
                </h3>
                <p className="text-xs text-slate-500">
                  {tr(
                    'Only Super Admin may modify privileged Admin / Super Admin roles or suspend accounts.',
                    'শুধুমাত্র সুপার অ্যাডমিন অ্যাডমিন/সুপার অ্যাডমিন ভূমিকা বা অ্যাকাউন্ট স্থগিত করতে পারবেন।'
                  )}
                </p>
              </div>
              <input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder={tr('Search users...', 'ব্যবহারকারী খুঁজুন...')}
                className="px-3 py-1.5 text-xs rounded-xl neo-inset"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-emerald-900/10 dark:border-white/10 text-left text-slate-500">
                    <th className="py-2 pr-3">{tr('User', 'ব্যবহারকারী')}</th>
                    <th className="py-2 pr-3">{tr('Role', 'ভূমিকা')}</th>
                    <th className="py-2 pr-3">{tr('Status', 'অবস্থা')}</th>
                    <th className="py-2">{tr('Governance', 'নিয়ন্ত্রণ')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                  {filteredUsers.slice(0, 60).map((u) => {
                    const rDoc = roleMap.get(u.uid);
                    const eff = resolveEffectiveRoleState({
                      isSignedIn: true,
                      emailVerified: u.email_verified,
                      roleDocRoles: rDoc?.roles || [],
                      roleLoadError: null,
                      isBootstrappedSuperAdmin: isBootstrappedSuperAdminEmail(u.email),
                      volunteerStatus: null,
                    });
                    const isSelf = u.uid === user?.uid;
                    const isBootOwner = isBootstrappedSuperAdminEmail(u.email);
                    return (
                      <tr key={u.uid}>
                        <td className="py-2 pr-3">
                          <div className="font-semibold">{cleanDisplayText(u.full_name)}</div>
                          <div className="text-[11px] text-slate-500">{u.email}</div>
                        </td>
                        <td className="py-2 pr-3 font-medium">
                          {getRoleLabel(language, eff.primaryRole as DisplayRole)}
                        </td>
                        <td className="py-2 pr-3">
                          <StatusLabel status={u.account_status || 'active'} />
                        </td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-2">
                            <select
                              disabled={busy || !isSuperAdmin || isSelf || isBootOwner}
                              value={eff.rawRoles[0] || 'none'}
                              onChange={(e) =>
                                void handleQuickRoleUpdate(
                                  u,
                                  e.target.value as UserRoleName | 'none'
                                )
                              }
                              className="px-2 py-1 rounded-lg neo-inset text-[11px] disabled:opacity-50"
                            >
                              <option value="none">Unassigned</option>
                              <option value="participant">Participant</option>
                              <option value="cleaner">Cleaner</option>
                              <option value="admin">Admin</option>
                              <option value="super_admin">Super Admin</option>
                            </select>
                            {isSuperAdmin && !isSelf && !isBootOwner && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void setUserAccountStatus(
                                    u.uid,
                                    u.account_status === 'suspended' ? 'active' : 'suspended',
                                    u.email,
                                    'Updated from Settings governance console'
                                  )
                                }
                                className="px-2 py-1 rounded-lg neo-btn-secondary font-semibold"
                              >
                                {u.account_status === 'suspended'
                                  ? tr('Reactivate', 'সক্রিয় করুন')
                                  : tr('Suspend', 'স্থগিত')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {editCat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveWasteCategory} className="w-full max-w-md neo-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold">
              <CheckCircle2 className="w-4 h-4 inline mr-1.5 text-emerald-700" />
              {tr('Edit Waste Category', 'বর্জ্য ধারা সম্পাদনা')}
            </h3>
            <input
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <textarea
              rows={2}
              required
              value={catExamples}
              onChange={(e) => setCatExamples(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <textarea
              rows={2}
              required
              value={catHandling}
              onChange={(e) => setCatHandling(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl neo-inset"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditCat(null)} className="px-4 py-2 text-xs rounded-xl neo-btn-secondary">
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
