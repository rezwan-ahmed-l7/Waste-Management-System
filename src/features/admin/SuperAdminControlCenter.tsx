import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Eye,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  UserCheck,
  UserCog,
} from 'lucide-react';
import { getRoleLabel, getStatusLabel } from '../../constants/i18n';
import { BOOTSTRAPPED_SUPER_ADMIN_EMAIL } from '../../constants/points';
import { useAuth } from '../../context/AuthContext';
import { useThemeLanguage } from '../../context/ThemeLanguageContext';
import { formatFriendlyFirestoreError } from '../../services/firebase/client';
import {
  setUserAccountStatus,
  updateUserRoleDoc,
} from '../../services/firestore/operationsService';
import {
  AuditLogEntry,
  Station,
  SystemConfig,
  UserProfile,
  UserRoleDoc,
  UserRoleName,
  VolunteerProfile,
} from '../../types/models';
import { cleanDisplayText } from '../../utils/display';
import {
  describeRoleTransitionImpact,
  PrimaryOperationalRole,
  primaryRoleToRolesArray,
  resolveSinglePrimaryOperationalRole,
  timestampToMillis,
  validateAdminRoleEdit,
} from '../../utils/workflow';
import { EmptyState, InlineFeedback, StatusLabel } from '../../components/common/DataStates';

interface SuperAdminControlCenterProps {
  users: UserProfile[];
  userRoles: UserRoleDoc[];
  volunteers: VolunteerProfile[];
  stations: Station[];
  auditLogs: AuditLogEntry[];
  systemConfig: SystemConfig | null;
  onNavigateTab: (tabId: string) => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}

type GovernanceFilter =
  | 'all'
  | 'participant'
  | 'cleaner'
  | 'admin'
  | 'super_admin'
  | 'unassigned'
  | 'pending_volunteer'
  | 'rejected_volunteer'
  | 'suspended';

const PRIMARY_ROLE_OPTIONS: PrimaryOperationalRole[] = [
  'participant',
  'cleaner',
  'admin',
  'super_admin',
  'unassigned',
];

export const SuperAdminControlCenter: React.FC<SuperAdminControlCenterProps> = ({
  users,
  userRoles,
  volunteers,
  stations,
  auditLogs,
  systemConfig,
  onNavigateTab,
  onSuccess,
  onError,
}) => {
  const { user, isSuperAdmin } = useAuth();
  const { language } = useThemeLanguage();
  const tr = (en: string, bn: string) => (language === 'bn' ? bn : en);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<GovernanceFilter>('all');
  const [busy, setBusy] = useState(false);

  // Role Transition Modal State
  const [roleTarget, setRoleTarget] = useState<{
    profile: UserProfile;
    currentRoles: UserRoleName[];
    currentStations: string[];
    currentZones: string[];
  } | null>(null);
  const [selectedPrimaryRole, setSelectedPrimaryRole] =
    useState<PrimaryOperationalRole>('participant');
  const [selectedStationIds, setSelectedStationIds] = useState<string[]>([]);
  const [roleChangeReason, setRoleChangeReason] = useState('');
  const [roleModalError, setRoleModalError] = useState<string | null>(null);

  // User Inspection Modal State
  const [inspectTarget, setInspectTarget] = useState<UserProfile | null>(null);

  // Suspend / Reactivate Modal State
  const [statusTarget, setStatusTarget] = useState<{
    profile: UserProfile;
    nextStatus: 'active' | 'suspended';
  } | null>(null);
  const [statusReason, setStatusReason] = useState('');

  const roleMap = useMemo(() => {
    const map = new Map<string, UserRoleDoc>();
    userRoles.forEach((doc) => map.set(doc.uid, doc));
    return map;
  }, [userRoles]);

  const volunteerMap = useMemo(() => {
    const map = new Map<string, VolunteerProfile>();
    volunteers.forEach((v) => {
      if (v.uid && !v.is_deleted) map.set(v.uid, v);
    });
    return map;
  }, [volunteers]);

  const isBootstrappedEmail = (email?: string | null) =>
    Boolean(
      email &&
        email.trim().toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()
    );

  const enrichedUsers = useMemo(() => {
    return users
      .filter((u) => !u.is_deleted)
      .map((u) => {
        const roleDoc = roleMap.get(u.uid);
        const rawRoles: UserRoleName[] = roleDoc?.roles?.length
          ? roleDoc.roles
          : isBootstrappedEmail(u.email)
          ? ['super_admin']
          : [];
        const primary = resolveSinglePrimaryOperationalRole(rawRoles);
        const vol = volunteerMap.get(u.uid) || null;
        return {
          user: u,
          roleDoc,
          rawRoles,
          primary,
          vol,
          isBootstrapped: isBootstrappedEmail(u.email),
        };
      });
  }, [users, roleMap, volunteerMap]);

  const activeSuperAdminCount = useMemo(
    () =>
      enrichedUsers.filter(
        (item) =>
          item.primary === 'super_admin' && item.user.account_status !== 'suspended'
      ).length,
    [enrichedUsers]
  );

  const kpis = useMemo(() => {
    return {
      total: enrichedUsers.length,
      superAdmins: enrichedUsers.filter((x) => x.primary === 'super_admin').length,
      admins: enrichedUsers.filter((x) => x.primary === 'admin').length,
      volunteers: enrichedUsers.filter((x) => x.primary === 'cleaner').length,
      participants: enrichedUsers.filter((x) => x.primary === 'participant').length,
      unassigned: enrichedUsers.filter((x) => x.primary === 'unassigned').length,
      pendingVols: enrichedUsers.filter(
        (x) => x.vol?.volunteer_status === 'pending'
      ).length,
      rejectedVols: enrichedUsers.filter(
        (x) => x.vol?.volunteer_status === 'rejected'
      ).length,
      suspended: enrichedUsers.filter((x) => x.user.account_status === 'suspended')
        .length,
    };
  }, [enrichedUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedUsers.filter((item) => {
      if (filter === 'participant' && item.primary !== 'participant') return false;
      if (filter === 'cleaner' && item.primary !== 'cleaner') return false;
      if (filter === 'admin' && item.primary !== 'admin') return false;
      if (filter === 'super_admin' && item.primary !== 'super_admin') return false;
      if (filter === 'unassigned' && item.primary !== 'unassigned') return false;
      if (filter === 'pending_volunteer' && item.vol?.volunteer_status !== 'pending')
        return false;
      if (filter === 'rejected_volunteer' && item.vol?.volunteer_status !== 'rejected')
        return false;
      if (filter === 'suspended' && item.user.account_status !== 'suspended')
        return false;
      if (!q) return true;
      return (
        cleanDisplayText(item.user.full_name).toLowerCase().includes(q) ||
        item.user.email.toLowerCase().includes(q) ||
        item.user.uid.toLowerCase().includes(q) ||
        (item.user.department || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedUsers, filter, search]);

  const filterChips: Array<{ id: GovernanceFilter; label: string; count: number }> = [
    { id: 'all', label: tr('All Users', 'সব ব্যবহারকারী'), count: kpis.total },
    { id: 'participant', label: getRoleLabel(language, 'participant'), count: kpis.participants },
    { id: 'cleaner', label: getRoleLabel(language, 'cleaner'), count: kpis.volunteers },
    { id: 'admin', label: getRoleLabel(language, 'admin'), count: kpis.admins },
    { id: 'super_admin', label: getRoleLabel(language, 'super_admin'), count: kpis.superAdmins },
    { id: 'unassigned', label: tr('Unassigned', 'অনির্ধারিত'), count: kpis.unassigned },
    {
      id: 'pending_volunteer',
      label: tr('Pending Applicant', 'অপেক্ষমাণ আবেদনকারী'),
      count: kpis.pendingVols,
    },
    {
      id: 'rejected_volunteer',
      label: tr('Rejected Applicant', 'প্রত্যাখ্যাত আবেদনকারী'),
      count: kpis.rejectedVols,
    },
    { id: 'suspended', label: tr('Suspended', 'স্থগিত'), count: kpis.suspended },
  ];

  const openRoleModal = (item: (typeof enrichedUsers)[number]) => {
    setRoleTarget({
      profile: item.user,
      currentRoles: item.rawRoles,
      currentStations: item.roleDoc?.assigned_station_ids || [],
      currentZones: item.roleDoc?.assigned_zones || [],
    });
    setSelectedPrimaryRole(item.primary);
    setSelectedStationIds(item.roleDoc?.assigned_station_ids || []);
    setRoleChangeReason('');
    setRoleModalError(null);
  };

  const transitionPreview = useMemo(() => {
    if (!roleTarget) return null;
    return describeRoleTransitionImpact(roleTarget.currentRoles, selectedPrimaryRole);
  }, [roleTarget, selectedPrimaryRole]);

  const roleEditValidation = useMemo(() => {
    if (!roleTarget || !user) return { ok: true as const };
    return validateAdminRoleEdit({
      actorUid: user.uid,
      actorIsSuperAdmin: true,
      targetUid: roleTarget.profile.uid,
      targetCurrentRoles: roleTarget.currentRoles,
      nextRoles: primaryRoleToRolesArray(selectedPrimaryRole),
      isBootstrappedTarget: isBootstrappedEmail(roleTarget.profile.email),
      activeSuperAdminCount,
    });
  }, [roleTarget, user, selectedPrimaryRole, activeSuperAdminCount]);

  const handleConfirmRoleTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleTarget || busy) return;
    setRoleModalError(null);

    if (!roleEditValidation.ok) {
      setRoleModalError(roleEditValidation.reason);
      return;
    }

    const nextRoles = primaryRoleToRolesArray(selectedPrimaryRole);
    setBusy(true);
    try {
      await updateUserRoleDoc({
        targetUid: roleTarget.profile.uid,
        roles: nextRoles,
        assigned_station_ids:
          selectedPrimaryRole === 'cleaner' ? selectedStationIds : [],
        assigned_zones:
          selectedPrimaryRole === 'cleaner' ? roleTarget.currentZones : [],
        reason: roleChangeReason.trim() || undefined,
      });
      onSuccess(
        tr(
          `Updated ${cleanDisplayText(roleTarget.profile.full_name)} to primary role "${selectedPrimaryRole}". Historical records preserved.`,
          `${cleanDisplayText(roleTarget.profile.full_name)}-এর ভূমিকা "${selectedPrimaryRole}"-এ হালনাগাদ হয়েছে। পূর্বের সব রেকর্ড সংরক্ষিত আছে।`
        )
      );
      setRoleTarget(null);
    } catch (err) {
      const msg = formatFriendlyFirestoreError(err, language);
      setRoleModalError(msg);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAccountStatus = async () => {
    if (!statusTarget || busy) return;
    setBusy(true);
    try {
      await setUserAccountStatus(
        statusTarget.profile.uid,
        statusTarget.nextStatus,
        statusTarget.profile.email,
        statusReason.trim() || undefined
      );
      onSuccess(
        statusTarget.nextStatus === 'suspended'
          ? tr(
              `Suspended account for ${cleanDisplayText(statusTarget.profile.full_name)}.`,
              `${cleanDisplayText(statusTarget.profile.full_name)}-এর অ্যাকাউন্ট স্থগিত করা হয়েছে।`
            )
          : tr(
              `Reactivated account for ${cleanDisplayText(statusTarget.profile.full_name)}.`,
              `${cleanDisplayText(statusTarget.profile.full_name)}-এর অ্যাকাউন্ট পুনরায় সক্রিয় করা হয়েছে।`
            )
      );
      setStatusTarget(null);
      setStatusReason('');
    } catch (err) {
      onError(formatFriendlyFirestoreError(err, language));
    } finally {
      setBusy(false);
    }
  };

  const inspectItem = useMemo(() => {
    if (!inspectTarget) return null;
    const match = enrichedUsers.find((x) => x.user.uid === inspectTarget.uid);
    const relatedLogs = auditLogs.filter(
      (log) =>
        log.target_uid === inspectTarget.uid || log.entity_id === inspectTarget.uid
    );
    return {
      ...match,
      user: inspectTarget,
      relatedLogs,
    };
  }, [inspectTarget, enrichedUsers, auditLogs]);

  const roleBadgeClass = (role: PrimaryOperationalRole) => {
    switch (role) {
      case 'super_admin':
        return 'bg-purple-100 text-purple-900 border-purple-300 dark:bg-purple-950/60 dark:text-purple-200 dark:border-purple-800';
      case 'admin':
        return 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800';
      case 'cleaner':
        return 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800';
      case 'participant':
        return 'bg-teal-50 text-teal-900 border-teal-200 dark:bg-teal-950/50 dark:text-teal-200 dark:border-teal-800';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
    }
  };

  const formatPrimaryRoleName = (role: PrimaryOperationalRole) => {
    if (role === 'unassigned') return tr('Unassigned', 'অনির্ধারিত');
    return getRoleLabel(language, role);
  };

  if (!isSuperAdmin) {
    return (
      <div className="neo-card rounded-2xl p-6 border border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 className="text-base font-bold text-rose-900 dark:text-rose-200">
            {tr('Super Admin Access Required', 'সুপার অ্যাডমিন অ্যাক্সেস প্রয়োজন')}
          </h3>
          <p className="text-sm text-rose-800 dark:text-rose-300">
            {tr(
              'The Super Admin Control Center is strictly restricted to verified Super Admin accounts.',
              'সুপার অ্যাডমিন কন্ট্রোল সেন্টার শুধুমাত্র যাচাইকৃত সুপার অ্যাডমিন অ্যাকাউন্টের জন্য সংরক্ষিত।'
            )}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Control Center Banner */}
      <div className="neo-card rounded-2xl p-5 border border-purple-300/60 dark:border-purple-800/60 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-900 text-white flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold">
              {tr('Super Admin Control Center', 'সুপার অ্যাডমিন কন্ট্রোল সেন্টার')}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              {tr(
                'Exclusive authority over Admin/Super Admin governance, strict single-primary-role transitions, account suspension, system configuration, and immutable audit oversight.',
                'অ্যাডমিন ও সুপার অ্যাডমিন নিয়োগ, একক-ভূমিকা পরিবর্তন, অ্যাকাউন্ট স্থগিতকরণ, সিস্টেম কনফিগারেশন এবং অডিট লগ নিয়ন্ত্রণের একচেটিয়া প্যানেল।'
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab('volunteer_apps')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
          >
            <UserCheck className="w-3.5 h-3.5" />
            {tr('Volunteer Apps', 'স্বেচ্ছাসেবক আবেদন')} ({kpis.pendingVols})
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('system_config')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
          >
            <Sliders className="w-3.5 h-3.5" />
            {tr('System & Demo Controls', 'সিস্টেম ও ডেমো নিয়ন্ত্রণ')}
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('audit_logs')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl neo-btn-secondary"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {tr('Audit Logs', 'অডিট লগ')}
          </button>
        </div>
      </div>

      {/* Governance Overview KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="neo-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">{tr('Active Super Admins', 'সক্রিয় সুপার অ্যাডমিন')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-purple-800 dark:text-purple-300 mt-1">
            {activeSuperAdminCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
            <Lock className="w-3 h-3" />
            {tr('Min 1 protected', 'ন্যূনতম ১ সুরক্ষিত')}
          </p>
        </div>
        <div className="neo-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">{tr('Admins', 'অ্যাডমিন')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-emerald-800 dark:text-emerald-300 mt-1">
            {kpis.admins}
          </p>
        </div>
        <div className="neo-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">{tr('Volunteers', 'স্বেচ্ছাসেবক')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-sky-800 dark:text-sky-300 mt-1">
            {kpis.volunteers}
          </p>
        </div>
        <div className="neo-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">{tr('Participants', 'অংশগ্রহণকারী')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">{kpis.participants}</p>
        </div>
        <div className="neo-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">{tr('Pending Applicants', 'অপেক্ষমাণ আবেদন')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {kpis.pendingVols}
          </p>
        </div>
        <div className="neo-card rounded-2xl p-4">
          <p className="text-xs text-slate-500">{tr('Suspended', 'স্থগিত অ্যাকাউন্ট')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 mt-1">
            {kpis.suspended}
          </p>
        </div>
      </div>

      {/* System Mode & Owner Protection Notice */}
      <div className="neo-surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
          <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>
            {tr('Bootstrap Owner Lock:', 'বুটস্ট্র্যাপ ওনার সুরক্ষা:')}{' '}
            <span className="font-mono font-semibold">{BOOTSTRAPPED_SUPER_ADMIN_EMAIL}</span> ·{' '}
            {tr('Platform Status:', 'প্ল্যাটফর্ম অবস্থা:')}{' '}
            <span className="font-semibold uppercase">
              {systemConfig?.platform_status || 'operational'}
            </span>
          </span>
        </div>
        <span className="text-slate-500">
          {tr(
            'Policy: Strict single primary operational role per account; history never deleted.',
            'নীতি: প্রতি অ্যাকাউন্টে একটি প্রধান ভূমিকা; পূর্বের কোনো রেকর্ড মুছে ফেলা হয় না।'
          )}
        </span>
      </div>

      {/* Search & Filter Chips */}
      <div className="neo-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr(
              'Search by name, email, UID, or department...',
              'নাম, ইমেইল, ইউআইডি বা বিভাগ দিয়ে খুঁজুন...'
            )}
            className="w-full sm:max-w-md px-3.5 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
          />
          <span className="text-xs text-slate-500">
            {tr(`Showing ${filteredUsers.length} of ${enrichedUsers.length} accounts`, `মোট ${enrichedUsers.length}টির মধ্যে ${filteredUsers.length}টি অ্যাকাউন্ট`)}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {filterChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-xl border transition-colors ${
                filter === chip.id
                  ? 'bg-emerald-800 text-white border-emerald-800'
                  : 'border-emerald-900/15 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-emerald-900/5 dark:hover:bg-white/5'
              }`}
            >
              {chip.label} ({chip.count})
            </button>
          ))}
        </div>
      </div>

      {/* Governance Table */}
      {filteredUsers.length === 0 ? (
        <EmptyState
          title={tr('No Matching Accounts', 'কোনো অ্যাকাউন্ট মেলেনি')}
          description={tr(
            'Adjust your search term or selected role/status filter.',
            'অনুসন্ধানের শব্দ বা ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন।'
          )}
        />
      ) : (
        <div className="neo-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-emerald-900/10 dark:border-emerald-400/10 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">{tr('User & UID', 'ব্যবহারকারী ও ইউআইডি')}</th>
                  <th className="py-3 px-4 font-medium">{tr('Primary Role', 'প্রধান ভূমিকা')}</th>
                  <th className="py-3 px-4 font-medium">{tr('Volunteer App', 'স্বেচ্ছাসেবক আবেদন')}</th>
                  <th className="py-3 px-4 font-medium">{tr('Account Status', 'অবস্থা')}</th>
                  <th className="py-3 px-4 font-medium text-right">{tr('Points / Kg', 'পয়েন্ট / কেজি')}</th>
                  <th className="py-3 px-4 font-medium text-right">{tr('Governance Actions', 'নিয়ন্ত্রণ কার্যক্রম')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-900/5 dark:divide-white/5">
                {filteredUsers.map((item) => {
                  const u = item.user;
                  const isSelf = u.uid === user?.uid;
                  const isSuspendedUser = u.account_status === 'suspended';
                  const hasLegacyMultiRole = item.rawRoles.length > 1;
                  const isLastActiveSuperAdmin =
                    item.primary === 'super_admin' &&
                    !isSuspendedUser &&
                    activeSuperAdminCount <= 1;

                  return (
                    <tr key={u.uid} className="hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold">
                            {cleanDisplayText(u.full_name)}
                          </span>
                          {item.isBootstrapped && (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-purple-100 text-purple-900 dark:bg-purple-950 dark:text-purple-200">
                              {tr('Owner', 'মালিক')}
                            </span>
                          )}
                          {isSelf && (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {tr('You', 'আপনি')}
                            </span>
                          )}
                          {u.is_demo_seed && (
                            <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                              Demo
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">{u.email}</div>
                        <div className="text-[11px] font-mono text-slate-400">{u.uid}</div>
                      </td>

                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border ${roleBadgeClass(
                            item.primary
                          )}`}
                        >
                          {formatPrimaryRoleName(item.primary)}
                        </span>
                        {hasLegacyMultiRole && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
                            {tr('Legacy roles:', 'পূর্বের ভূমিকা:')}{' '}
                            {item.rawRoles.join(', ')}
                          </p>
                        )}
                        {item.primary === 'cleaner' &&
                          (item.roleDoc?.assigned_station_ids?.length || 0) > 0 && (
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {tr('Stations:', 'স্টেশন:')}{' '}
                              {item.roleDoc?.assigned_station_ids.length}
                            </p>
                          )}
                      </td>

                      <td className="py-3 px-4 text-xs">
                        {item.vol ? (
                          <StatusLabel status={item.vol.volunteer_status} />
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <StatusLabel status={u.account_status || 'active'} />
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                        <div>{u.total_points || 0} {tr('pts', 'পয়েন্ট')}</div>
                        <div className="text-slate-500">
                          {(u.total_verified_weight || 0).toFixed(2)} {tr('kg', 'কেজি')}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setInspectTarget(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg neo-btn-secondary"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {tr('Inspect', 'বিস্তারিত')}
                        </button>
                        <button
                          type="button"
                          onClick={() => openRoleModal(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-800 text-white hover:bg-emerald-900"
                        >
                          <UserCog className="w-3.5 h-3.5" />
                          {tr('Change Role', 'ভূমিকা পরিবর্তন')}
                        </button>
                        {!isSelf && !item.isBootstrapped && (
                          <button
                            type="button"
                            disabled={busy || (!isSuspendedUser && isLastActiveSuperAdmin)}
                            title={
                              !isSuspendedUser && isLastActiveSuperAdmin
                                ? tr(
                                    'Cannot suspend the last active Super Admin.',
                                    'সর্বশেষ সক্রিয় সুপার অ্যাডমিন স্থগিত করা যাবে না।'
                                  )
                                : undefined
                            }
                            onClick={() => {
                              setStatusTarget({
                                profile: u,
                                nextStatus: isSuspendedUser ? 'active' : 'suspended',
                              });
                              setStatusReason('');
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg disabled:opacity-40 ${
                              isSuspendedUser
                                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                : 'bg-rose-700 text-white hover:bg-rose-800'
                            }`}
                          >
                            {isSuspendedUser ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {tr('Reactivate', 'সক্রিয় করুন')}
                              </>
                            ) : (
                              <>
                                <Ban className="w-3.5 h-3.5" />
                                {tr('Suspend', 'স্থগিত করুন')}
                              </>
                            )}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Single Primary Role Transition Modal with Before/After Impact Preview */}
      {roleTarget && transitionPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmRoleTransition}
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto neo-surface rounded-2xl p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">
                  {tr('Primary Operational Role Transition', 'প্রাথমিক ভূমিকা পরিবর্তন')}
                </h3>
                <p className="text-xs text-slate-500">
                  {cleanDisplayText(roleTarget.profile.full_name)} · {roleTarget.profile.email} ·{' '}
                  <span className="font-mono">{roleTarget.profile.uid}</span>
                </p>
              </div>
              <span
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg border ${roleBadgeClass(
                  transitionPreview.currentPrimary
                )}`}
              >
                {formatPrimaryRoleName(transitionPreview.currentPrimary)}
              </span>
            </div>

            <InlineFeedback
              type="error"
              message={roleModalError}
              onDismiss={() => setRoleModalError(null)}
            />

            {!roleEditValidation.ok && (
              <div className="rounded-xl p-3 border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{roleEditValidation.reason}</span>
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-xs font-semibold">
                {tr(
                  'Select Single Primary Operational Role',
                  'একটি প্রধান ভূমিকা নির্বাচন করুন'
                )}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PRIMARY_ROLE_OPTIONS.map((opt) => (
                  <label
                    key={opt}
                    className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer text-xs transition-colors ${
                      selectedPrimaryRole === opt
                        ? 'border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/40 font-semibold'
                        : 'border-emerald-900/10 dark:border-white/10'
                    }`}
                  >
                    <input
                      type="radio"
                      name="primaryRoleSelect"
                      checked={selectedPrimaryRole === opt}
                      onChange={() => setSelectedPrimaryRole(opt)}
                    />
                    <span>{formatPrimaryRoleName(opt)}</span>
                  </label>
                ))}
              </div>
            </div>

            {selectedPrimaryRole === 'cleaner' && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold">
                  {tr(
                    `Assigned Collection Stations (${selectedStationIds.length})`,
                    `নির্ধারিত সংগ্রহ স্টেশনসমূহ (${selectedStationIds.length})`
                  )}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto p-2 neo-inset rounded-xl">
                  {stations.map((s) => {
                    const checked = selectedStationIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className="flex items-center gap-2 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedStationIds((prev) =>
                              e.target.checked
                                ? [...prev, s.id]
                                : prev.filter((id) => id !== s.id)
                            );
                          }}
                        />
                        <span className="truncate">
                          {s.code} — {cleanDisplayText(s.name)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Before -> After Transition Impact Preview */}
            <div className="neo-inset rounded-xl p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-semibold">
                <span>{formatPrimaryRoleName(transitionPreview.currentPrimary)}</span>
                <ArrowRight className="w-3.5 h-3.5 text-emerald-700" />
                <span className="text-emerald-800 dark:text-emerald-300">
                  {formatPrimaryRoleName(transitionPreview.nextPrimary)}
                </span>
              </div>

              {transitionPreview.isChanged ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <p className="font-semibold text-rose-700 dark:text-rose-400">
                      {tr('Previous Portal Access Replaced:', 'পূর্বের পোর্টাল অ্যাক্সেস প্রতিস্থাপিত:')}
                    </p>
                    <ul className="list-disc list-inside text-slate-600 dark:text-slate-400 space-y-0.5">
                      {transitionPreview.permissionsRemoved.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="space-y-1">
                    <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {tr('New Portal Access Granted:', 'নতুন পোর্টাল অ্যাক্সেস প্রদান:')}
                    </p>
                    <ul className="list-disc list-inside text-slate-600 dark:text-slate-400 space-y-0.5">
                      {transitionPreview.permissionsGranted.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <p className="text-slate-500">
                  {tr(
                    'Primary role remains unchanged; saving updates station assignments if Volunteer is selected.',
                    'প্রধান ভূমিকা অপরিবর্তিত রয়েছে; স্বেচ্ছাসেবক নির্বাচিত হলে স্টেশন তালিকা হালনাগাদ হবে।'
                  )}
                </p>
              )}

              <div className="pt-2 border-t border-emerald-900/10 dark:border-white/10">
                <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {tr('100% Historical Records Preserved:', 'পূর্বের সকল রেকর্ড অক্ষুণ্ণ থাকবে:')}
                </p>
                <p className="text-slate-500 leading-relaxed">
                  {tr(
                    'Profile points, verified weights, submitted contributions, reward ledger entries, reward claims, leaderboard standings, teams, and volunteer review_history are never deleted.',
                    'ব্যবহারকারীর পয়েন্ট, যাচাইকৃত ওজন, পূর্বের জমাদান, রিওয়ার্ড লেজার, পুরস্কার দাবি, লিডারবোর্ড ও স্বেচ্ছাসেবক ইতিহাস কখনো মুছে ফেলা হবে না।'
                  )}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                {tr(
                  'Governance Audit Note / Reason (optional)',
                  'অডিট নোট / কারণ (ঐচ্ছিক)'
                )}
              </label>
              <input
                type="text"
                maxLength={300}
                value={roleChangeReason}
                onChange={(e) => setRoleChangeReason(e.target.value)}
                placeholder={tr(
                  'e.g., Assigned department moderator for fest shift',
                  'যেমন: ফেস্ট পরিচালনার জন্য অ্যাডমিন দায়িত্ব প্রদান'
                )}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setRoleTarget(null)}
                className="px-4 py-2 text-sm rounded-xl neo-btn-secondary"
              >
                {tr('Cancel', 'বাতিল')}
              </button>
              <button
                type="submit"
                disabled={busy || !roleEditValidation.ok}
                className="px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-40"
              >
                {busy
                  ? tr('Saving Transition...', 'সংরক্ষণ হচ্ছে...')
                  : tr('Confirm Role Transition', 'ভূমিকা পরিবর্তন নিশ্চিত করুন')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* User Details & Role Audit History Inspection Modal */}
      {inspectItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto neo-surface rounded-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">
                  {cleanDisplayText(inspectItem.user.full_name)}
                </h3>
                <p className="text-xs text-slate-500">
                  {inspectItem.user.email} ·{' '}
                  <span className="font-mono">{inspectItem.user.uid}</span>
                </p>
              </div>
              <StatusLabel status={inspectItem.user.account_status || 'active'} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="neo-inset rounded-xl p-3">
                <p className="text-slate-500">{tr('Primary Role', 'প্রধান ভূমিকা')}</p>
                <p className="font-semibold mt-0.5">
                  {formatPrimaryRoleName(inspectItem.primary || 'unassigned')}
                </p>
              </div>
              <div className="neo-inset rounded-xl p-3">
                <p className="text-slate-500">{tr('Points Balance', 'পয়েন্ট ব্যালেন্স')}</p>
                <p className="font-mono font-bold mt-0.5">
                  {inspectItem.user.total_points || 0}
                </p>
              </div>
              <div className="neo-inset rounded-xl p-3">
                <p className="text-slate-500">{tr('Verified Kg', 'যাচাইকৃত কেজি')}</p>
                <p className="font-mono font-bold mt-0.5">
                  {(inspectItem.user.total_verified_weight || 0).toFixed(2)}
                </p>
              </div>
              <div className="neo-inset rounded-xl p-3">
                <p className="text-slate-500">{tr('Department', 'বিভাগ')}</p>
                <p className="font-semibold mt-0.5">
                  {cleanDisplayText(inspectItem.user.department || '—')}
                </p>
              </div>
            </div>

            {inspectItem.vol && (
              <div className="neo-inset rounded-xl p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-semibold">
                    {tr('Volunteer Application History', 'স্বেচ্ছাসেবক আবেদনের ইতিহাস')}
                  </p>
                  <StatusLabel status={inspectItem.vol.volunteer_status} />
                </div>
                {inspectItem.vol.rejection_reason && (
                  <p className="text-rose-700 dark:text-rose-400">
                    {tr('Latest Rejection Reason:', 'সর্বশেষ প্রত্যাখ্যানের কারণ:')}{' '}
                    {cleanDisplayText(inspectItem.vol.rejection_reason)}
                  </p>
                )}
                {Array.isArray(inspectItem.vol.review_history) &&
                  inspectItem.vol.review_history.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {inspectItem.vol.review_history.map((ev, idx) => (
                        <div
                          key={`${ev.timestamp_iso}_${idx}`}
                          className="p-2 rounded-lg bg-white/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-2"
                        >
                          <span>
                            <span className="font-semibold uppercase">{ev.decision}</span>{' '}
                            {ev.reviewed_by_name ? `· ${cleanDisplayText(ev.reviewed_by_name)}` : ''}
                            {ev.reason ? ` — ${cleanDisplayText(ev.reason)}` : ''}
                            {ev.previous_rejection_reason
                              ? ` (${tr('Prior rejection:', 'পূর্বের কারণ:')} ${cleanDisplayText(
                                  ev.previous_rejection_reason
                                )})`
                              : ''}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {new Date(ev.timestamp_iso).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-semibold">
                {tr(
                  `Governance & Activity Audit Trail (${inspectItem.relatedLogs.length})`,
                  `অডিট লগ ইতিহাস (${inspectItem.relatedLogs.length})`
                )}
              </p>
              {inspectItem.relatedLogs.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {tr('No recent audit entries matched this UID.', 'এই ব্যবহারকারীর জন্য কোনো অডিট লগ পাওয়া যায়নি।')}
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-1.5 neo-inset rounded-xl p-3 text-xs">
                  {inspectItem.relatedLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-2 rounded-lg bg-white/70 dark:bg-slate-900/40 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                          {log.action}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {timestampToMillis(log.timestamp)
                            ? new Date(timestampToMillis(log.timestamp)).toLocaleString()
                            : '—'}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{log.description}</p>
                      {(log.old_value || log.new_value) && (
                        <p className="text-[11px] font-mono text-slate-500">
                          {log.old_value || '—'} {'->'} {log.new_value || '—'}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="px-4 py-2 text-sm rounded-xl neo-btn-secondary"
              >
                {tr('Close', 'বন্ধ করুন')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Suspend / Reactivate Confirmation Modal */}
      {statusTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md neo-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-base font-bold">
              {statusTarget.nextStatus === 'suspended'
                ? tr('Suspend User Account', 'ব্যবহারকারী স্থগিত করুন')
                : tr('Reactivate User Account', 'ব্যবহারকারী পুনরায় সক্রিয় করুন')}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {cleanDisplayText(statusTarget.profile.full_name)} ({statusTarget.profile.email})
            </p>
            <p className="text-xs text-slate-500">
              {statusTarget.nextStatus === 'suspended'
                ? tr(
                    'Suspending blocks all portal mutations and notifies the user. All historical points, contributions, and ledger entries remain preserved.',
                    'স্থগিত করলে ব্যবহারকারীর সব কার্যক্রম বন্ধ হবে এবং বিজ্ঞপ্তি পাঠানো হবে। পূর্বের কোনো রেকর্ড মুছে যাবে না।'
                  )
                : tr(
                    'Reactivating restores account access under its currently assigned primary role.',
                    'পুনরায় সক্রিয় করলে বর্তমান ভূমিকা অনুযায়ী অ্যাক্সেস ফিরে আসবে।'
                  )}
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">
                {tr('Reason / Audit Note (optional)', 'কারণ / অডিট নোট (ঐচ্ছিক)')}
              </label>
              <input
                type="text"
                maxLength={300}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder={tr('Document why status is changing...', 'অবস্থা পরিবর্তনের কারণ লিখুন...')}
                className="w-full px-3 py-2 text-sm rounded-xl neo-inset text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setStatusTarget(null)}
                className="px-4 py-2 text-sm rounded-xl neo-btn-secondary"
              >
                {tr('Cancel', 'বাতিল')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmAccountStatus}
                className={`px-4 py-2 text-sm font-semibold rounded-xl text-white disabled:opacity-50 ${
                  statusTarget.nextStatus === 'suspended'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {busy
                  ? tr('Processing...', 'প্রক্রিয়াকরণ হচ্ছে...')
                  : statusTarget.nextStatus === 'suspended'
                  ? tr('Confirm Suspend', 'স্থগিত নিশ্চিত করুন')
                  : tr('Confirm Reactivate', 'সক্রিয় নিশ্চিত করুন')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
