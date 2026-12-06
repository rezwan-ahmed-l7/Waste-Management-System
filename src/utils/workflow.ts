import { Timestamp } from 'firebase/firestore';
import {
  Contribution,
  ContributionStatus,
  LanguageCode,
  PublicLeaderboardEntry,
  RewardLedgerEntry,
  Team,
  UserRoleName,
  VolunteerStatus,
  WasteCategory,
} from '../types/models';
import { getRoleLabel, getStatusLabel } from '../constants/i18n';

export type CanonicalRole = 'admin' | 'cleaner' | 'participant';

export type DisplayRole =
  | UserRoleName
  | 'public'
  | 'unassigned'
  | 'pending_volunteer'
  | 'rejected_volunteer'
  | 'suspended_volunteer';

const CONTRIBUTION_STATUS_SET = new Set<ContributionStatus>([
  'pending_volunteer_verification',
  'pending_admin_review',
  'rejected_by_volunteer',
  'approved',
  'rejected_by_admin',
  'returned_for_reverification',
]);

export function timestampToMillis(
  ts?: Timestamp | { seconds?: number; toMillis?: () => number } | null
): number {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export function normalizeContributionStatus(
  contrib: Pick<
    Contribution,
    'status' | 'verification_status' | 'verified_by' | 'approved_by' | 'rejected_by'
  >
): ContributionStatus {
  if (contrib.status && CONTRIBUTION_STATUS_SET.has(contrib.status)) {
    return contrib.status;
  }
  switch (contrib.verification_status) {
    case 'verified':
      return 'approved';
    case 'rejected':
      return contrib.rejected_by ? 'rejected_by_admin' : 'rejected_by_volunteer';
    case 'flagged':
      return 'returned_for_reverification';
    case 'pending':
    default:
      return contrib.verified_by ? 'pending_admin_review' : 'pending_volunteer_verification';
  }
}

export function isApprovedContribution(
  contrib: Pick<
    Contribution,
    'status' | 'verification_status' | 'verified_by' | 'approved_by' | 'rejected_by' | 'is_deleted'
  >
): boolean {
  return !contrib.is_deleted && normalizeContributionStatus(contrib) === 'approved';
}

export function isPendingVolunteerQueue(
  contrib: Pick<
    Contribution,
    | 'status'
    | 'verification_status'
    | 'verified_by'
    | 'approved_by'
    | 'rejected_by'
    | 'is_deleted'
    | 'submission_status'
  >
): boolean {
  if (contrib.is_deleted || contrib.submission_status === 'cancelled') return false;
  const st = normalizeContributionStatus(contrib);
  return st === 'pending_volunteer_verification' || st === 'returned_for_reverification';
}

export function isPendingAdminReview(
  contrib: Pick<
    Contribution,
    | 'status'
    | 'verification_status'
    | 'verified_by'
    | 'approved_by'
    | 'rejected_by'
    | 'is_deleted'
    | 'submission_status'
  >
): boolean {
  if (contrib.is_deleted || contrib.submission_status === 'cancelled') return false;
  return normalizeContributionStatus(contrib) === 'pending_admin_review';
}

export function isRejectedContribution(
  contrib: Pick<
    Contribution,
    'status' | 'verification_status' | 'verified_by' | 'approved_by' | 'rejected_by'
  >
): boolean {
  const st = normalizeContributionStatus(contrib);
  return st === 'rejected_by_volunteer' || st === 'rejected_by_admin';
}

export function getClaimedWeight(
  contrib: Pick<Contribution, 'claimed_weight' | 'estimated_weight'>
): number {
  const w = contrib.claimed_weight ?? contrib.estimated_weight ?? 0;
  return Number.isFinite(w) ? w : 0;
}

export function getVerifiedCategory(
  contrib: Pick<Contribution, 'verified_category' | 'waste_category'>
): WasteCategory {
  return contrib.verified_category ?? contrib.waste_category;
}

export function getContributionStatusLabel(
  status: ContributionStatus,
  lang: LanguageCode = 'en'
): string {
  if (lang === 'bn') {
    return getStatusLabel('bn', status);
  }
  switch (status) {
    case 'pending_volunteer_verification':
      return 'Pending Verification';
    case 'pending_admin_review':
      return 'Pending Admin Review';
    case 'rejected_by_volunteer':
      return 'Rejected by Staff';
    case 'approved':
      return 'Approved';
    case 'rejected_by_admin':
      return 'Rejected by Admin';
    case 'returned_for_reverification':
      return 'Returned for Re-verification';
  }
}

export function compareLeaderboardEntries(
  a: Pick<
    PublicLeaderboardEntry,
    'points' | 'verified_weight' | 'points_updated_at' | 'updated_at' | 'participant_uid'
  >,
  b: Pick<
    PublicLeaderboardEntry,
    'points' | 'verified_weight' | 'points_updated_at' | 'updated_at' | 'participant_uid'
  >
): number {
  if (b.points !== a.points) return b.points - a.points;
  if (b.verified_weight !== a.verified_weight) return b.verified_weight - a.verified_weight;
  const aTime = timestampToMillis(a.points_updated_at ?? a.updated_at);
  const bTime = timestampToMillis(b.points_updated_at ?? b.updated_at);
  if (aTime !== bTime && aTime > 0 && bTime > 0) return aTime - bTime;
  return a.participant_uid.localeCompare(b.participant_uid);
}

export function compareTeams(
  a: Pick<Team, 'total_points' | 'total_verified_weight' | 'updated_at' | 'id'>,
  b: Pick<Team, 'total_points' | 'total_verified_weight' | 'updated_at' | 'id'>
): number {
  if (b.total_points !== a.total_points) return b.total_points - a.total_points;
  if (b.total_verified_weight !== a.total_verified_weight) {
    return b.total_verified_weight - a.total_verified_weight;
  }
  const aTime = timestampToMillis(a.updated_at);
  const bTime = timestampToMillis(b.updated_at);
  if (aTime !== bTime && aTime > 0 && bTime > 0) return aTime - bTime;
  return a.id.localeCompare(b.id);
}

export function reconcileLedgerBalance(
  entries: Pick<RewardLedgerEntry, 'transaction_type' | 'points'>[]
): number {
  return entries.reduce((sum, entry) => {
    if (entry.transaction_type === 'spend') {
      return sum - entry.points;
    }
    return sum + entry.points;
  }, 0);
}

export function toCanonicalRoles(roles: UserRoleName[]): CanonicalRole[] {
  const set = new Set<CanonicalRole>();
  for (const r of roles) {
    if (r === 'super_admin' || r === 'admin') {
      set.add('admin');
    } else if (r === 'cleaner' || r === 'volunteer' || r === 'waste_manager') {
      set.add('cleaner');
    } else if (r === 'participant') {
      set.add('participant');
    }
  }
  return Array.from(set);
}

export function resolvePrimaryRole(roles: Array<UserRoleName | CanonicalRole>): CanonicalRole | null {
  if (roles.includes('super_admin') || roles.includes('admin')) {
    return 'admin';
  }
  if (roles.includes('cleaner') || roles.includes('volunteer') || roles.includes('waste_manager')) {
    return 'cleaner';
  }
  if (roles.includes('participant')) {
    return 'participant';
  }
  return null;
}

export interface EffectiveRoleStateInput {
  isSignedIn: boolean;
  emailVerified: boolean;
  roleDocRoles?: UserRoleName[] | null;
  roleLoadError?: string | null;
  isBootstrappedSuperAdmin?: boolean;
  volunteerStatus?: VolunteerStatus | null;
}

export interface EffectiveRoleState {
  rawRoles: UserRoleName[];
  effectiveRoles: CanonicalRole[];
  highestPortal: CanonicalRole | null;
  primaryRole: DisplayRole;
  isAdmin: boolean;
  isSuperAdmin: boolean;
}

export function resolveEffectiveRoleState(
  input: EffectiveRoleStateInput
): EffectiveRoleState {
  if (!input.isSignedIn) {
    return {
      rawRoles: [],
      effectiveRoles: [],
      highestPortal: null,
      primaryRole: 'public',
      isAdmin: false,
      isSuperAdmin: false,
    };
  }

  if (input.roleLoadError) {
    return {
      rawRoles: [],
      effectiveRoles: [],
      highestPortal: null,
      primaryRole: 'unassigned',
      isAdmin: false,
      isSuperAdmin: false,
    };
  }

  const storedRoles = Array.isArray(input.roleDocRoles) ? input.roleDocRoles : [];
  const rawSet = new Set<UserRoleName>();
  const portalSet = new Set<CanonicalRole>();
  let isSuperAdmin = false;
  let isAdmin = false;

  if (input.isBootstrappedSuperAdmin && input.emailVerified) {
    rawSet.add('super_admin');
    portalSet.add('admin');
    isSuperAdmin = true;
    isAdmin = true;
  }

  for (const r of storedRoles) {
    if (r === 'participant') {
      rawSet.add('participant');
      portalSet.add('participant');
      continue;
    }

    if (!input.emailVerified) {
      continue;
    }

    if (r === 'super_admin') {
      rawSet.add('super_admin');
      portalSet.add('admin');
      isSuperAdmin = true;
      isAdmin = true;
    } else if (r === 'admin') {
      rawSet.add('admin');
      portalSet.add('admin');
      isAdmin = true;
    } else if (r === 'cleaner' || r === 'volunteer' || r === 'waste_manager') {
      rawSet.add(r);
      portalSet.add('cleaner');
    }
  }

  const effectiveRoles = Array.from(portalSet);
  const highestPortal = resolvePrimaryRole(effectiveRoles);

  let primaryRole: DisplayRole;
  if (isSuperAdmin) {
    primaryRole = 'super_admin';
  } else if (highestPortal) {
    primaryRole = highestPortal;
  } else if (input.volunteerStatus === 'pending') {
    primaryRole = 'pending_volunteer';
  } else if (input.volunteerStatus === 'rejected') {
    primaryRole = 'rejected_volunteer';
  } else if (input.volunteerStatus === 'suspended') {
    primaryRole = 'suspended_volunteer';
  } else {
    primaryRole = 'unassigned';
  }

  return {
    rawRoles: Array.from(rawSet),
    effectiveRoles,
    highestPortal,
    primaryRole,
    isAdmin,
    isSuperAdmin,
  };
}

export type PrimaryOperationalRole =
  | 'unassigned'
  | 'participant'
  | 'cleaner'
  | 'admin'
  | 'super_admin';

export function resolveSinglePrimaryOperationalRole(
  roles: Array<UserRoleName | string> | null | undefined
): PrimaryOperationalRole {
  const list = Array.isArray(roles) ? roles : [];
  if (list.includes('super_admin')) return 'super_admin';
  if (list.includes('admin')) return 'admin';
  if (list.includes('cleaner') || list.includes('volunteer') || list.includes('waste_manager')) {
    return 'cleaner';
  }
  if (list.includes('participant')) return 'participant';
  return 'unassigned';
}

export function primaryRoleToRolesArray(
  role: PrimaryOperationalRole
): UserRoleName[] {
  switch (role) {
    case 'super_admin':
      return ['super_admin'];
    case 'admin':
      return ['admin'];
    case 'cleaner':
      return ['cleaner'];
    case 'participant':
      return ['participant'];
    case 'unassigned':
    default:
      return [];
  }
}

export function resolveVolunteerApprovalRoles(
  existingRoles: UserRoleName[],
  nextStatus: VolunteerStatus
): UserRoleName[] {
  if (nextStatus === 'approved') {
    if (
      existingRoles.includes('admin') ||
      existingRoles.includes('super_admin')
    ) {
      throw new Error(
        'Accounts holding Admin privileges cannot be automatically converted into Cleaner via application approval.'
      );
    }
    return ['cleaner'];
  }
  return existingRoles.filter(
    (role) => role !== 'cleaner' && role !== 'volunteer' && role !== 'waste_manager'
  );
}

export function validateAdminRoleEdit(input: {
  actorUid: string;
  actorIsSuperAdmin: boolean;
  targetUid: string;
  targetCurrentRoles: UserRoleName[];
  nextRoles: UserRoleName[];
  isBootstrappedTarget?: boolean;
  activeSuperAdminCount?: number;
}): { ok: true } | { ok: false; reason: string } {
  const targetHadAdmin =
    input.targetCurrentRoles.includes('admin') ||
    input.targetCurrentRoles.includes('super_admin');
  const nextHasAdmin =
    input.nextRoles.includes('admin') || input.nextRoles.includes('super_admin');
  const targetWasSuperAdmin = input.targetCurrentRoles.includes('super_admin');
  const nextIsSuperAdmin = input.nextRoles.includes('super_admin');
  const adminSelectionChanged =
    input.targetCurrentRoles.includes('admin') !== input.nextRoles.includes('admin') ||
    targetWasSuperAdmin !== nextIsSuperAdmin;

  if (!input.actorIsSuperAdmin) {
    if (input.targetUid === input.actorUid) {
      return {
        ok: false,
        reason: 'Non-Super-Admin users cannot modify their own role document.',
      };
    }
    if (targetHadAdmin || nextHasAdmin || adminSelectionChanged) {
      return {
        ok: false,
        reason: 'Only a Super Admin can assign, edit, or revoke Admin privileges.',
      };
    }
  } else {
    if (input.targetUid === input.actorUid && !nextHasAdmin) {
      return {
        ok: false,
        reason: 'Cannot revoke your own Admin privileges.',
      };
    }
    if (input.isBootstrappedTarget && !nextIsSuperAdmin) {
      return {
        ok: false,
        reason: 'Cannot revoke Admin privileges from the bootstrapped platform owner account.',
      };
    }
    if (
      targetWasSuperAdmin &&
      !nextIsSuperAdmin &&
      typeof input.activeSuperAdminCount === 'number' &&
      input.activeSuperAdminCount <= 1
    ) {
      return {
        ok: false,
        reason:
          'Cannot demote or remove the last active Super Admin. Promote another verified user first.',
      };
    }
  }

  return { ok: true };
}

export interface RoleTransitionImpact {
  currentPrimary: PrimaryOperationalRole;
  nextPrimary: PrimaryOperationalRole;
  nextRoles: UserRoleName[];
  isChanged: boolean;
  permissionsRemoved: string[];
  permissionsGranted: string[];
  preservedRecords: string[];
}

function getOperationalPermissionsForRole(role: PrimaryOperationalRole): string[] {
  switch (role) {
    case 'super_admin':
    case 'admin':
      return [
        'Full BAUST Campus Operations supervision (zones, buildings, floors, areas, dustbins)',
        'Cleaner onboarding approvals, assignments, schedules, task generation & verification',
        'Attendance windows & corrections, issue triage, maintenance, waste collection & audit logs',
      ];
    case 'cleaner':
      return [
        'Assigned cleaning rounds, bin checklists, maintenance tasks & attendance submission',
        'Assigned zone/floor issue resolution & Stage 1 waste collection logging',
      ];
    case 'participant':
      return [
        'Report campus cleanliness/bin issues and track own submitted issue reports',
        'View BAUST campus zones, waste segregation guidelines & announcements',
      ];
    case 'unassigned':
    default:
      return ['Read-only public campus guide (no operational portal access)'];
  }
}

export function describeRoleTransitionImpact(
  currentRoles: UserRoleName[],
  nextPrimaryRole: PrimaryOperationalRole
): RoleTransitionImpact {
  const currentPrimary = resolveSinglePrimaryOperationalRole(currentRoles);
  const nextRoles = primaryRoleToRolesArray(nextPrimaryRole);
  const isChanged =
    currentPrimary !== nextPrimaryRole ||
    currentRoles.length !== nextRoles.length ||
    currentRoles.some((r, idx) => r !== nextRoles[idx]);

  const currentPerms = getOperationalPermissionsForRole(currentPrimary);
  const nextPerms = getOperationalPermissionsForRole(nextPrimaryRole);

  return {
    currentPrimary,
    nextPrimary: nextPrimaryRole,
    nextRoles,
    isChanged,
    permissionsRemoved: isChanged ? currentPerms : [],
    permissionsGranted: isChanged ? nextPerms : [],
    preservedRecords: [
      'User profile (`users/{uid}`) and account metadata',
      'All historical cleaning tasks, attendance logs & issue reports',
      'Waste collection records, maintenance history & audit trails',
    ],
  };
}

export function formatRoleLabel(
  role: DisplayRole,
  lang: LanguageCode = 'en'
): string {
  if (lang === 'bn') {
    return getRoleLabel('bn', role);
  }
  switch (role) {
    case 'super_admin':
    case 'admin':
      return 'Admin';
    case 'cleaner':
    case 'waste_manager':
    case 'volunteer':
      return 'Cleaner';
    case 'participant':
      return 'Participant';
    case 'pending_volunteer':
      return 'Cleaner Applicant (Pending)';
    case 'rejected_volunteer':
      return 'Cleaner Applicant (Rejected)';
    case 'suspended_volunteer':
      return 'Cleaner (Suspended)';
    case 'unassigned':
      return 'Unassigned Account';
    case 'public':
      return 'Public Visitor';
  }
}

export function isQrTokenUsable(
  token: { is_active?: boolean; expires_at?: Timestamp | { seconds?: number; toMillis?: () => number } | null },
  nowMs: number = Date.now()
): boolean {
  if (!token || token.is_active !== true) return false;
  if (!token.expires_at) return true;
  const expMs = timestampToMillis(token.expires_at);
  return expMs > 0 && expMs > nowMs;
}

export function hasDemoVolunteerNamePattern(name?: string | null): boolean {
  if (!name) return false;
  return /\b(?:demo|sample|demonstration|test|placeholder)(?:\s*[-_:]*\s*vol(?:unteer)?|\s+user)\b|\b(?:demo|sample)_?vol(?:unteer)?\d*\b/i.test(
    name.trim()
  );
}

export function isVolunteerPlaceholderName(name?: string | null): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed) return true;
  if (hasDemoVolunteerNamePattern(trimmed)) return true;
  return /^(?:volunteer|participant|user|unknown|n\/a|na|none|null|undefined)$/i.test(trimmed);
}

export function isValidPersonalVolunteerName(name?: string | null): boolean {
  const trimmed = (name || '').trim();
  if (trimmed.length < 2 || trimmed.length > 100) return false;
  if (isVolunteerPlaceholderName(trimmed)) return false;
  if (!/[a-zA-Z\u0980-\u09FF]{2,}/.test(trimmed)) return false;
  return true;
}

export type VolunteerNameCleanupStatus = 'safe_to_update' | 'manual_review_required';

export interface VolunteerNameClassification {
  volunteerDocId: string;
  uid: string;
  volunteerDisplayName: string;
  userFullName: string | null;
  leaderboardDisplayName: string | null;
  proposedName: string | null;
  status: VolunteerNameCleanupStatus;
  reason: string;
}

export function classifyVolunteerNameRecord(input: {
  volunteerDocId: string;
  uid?: string | null;
  volunteerDisplayName?: string | null;
  userFullName?: string | null;
  leaderboardDisplayName?: string | null;
}): VolunteerNameClassification {
  const uid = (input.uid || '').trim();
  const volName = (input.volunteerDisplayName || '').trim();
  const userFullName = input.userFullName?.trim() ? input.userFullName.trim() : null;
  const leaderboardDisplayName = input.leaderboardDisplayName?.trim()
    ? input.leaderboardDisplayName.trim()
    : null;

  if (!isVolunteerPlaceholderName(volName)) {
    return {
      volunteerDocId: input.volunteerDocId,
      uid,
      volunteerDisplayName: volName,
      userFullName,
      leaderboardDisplayName,
      proposedName: null,
      status: 'manual_review_required',
      reason: 'Volunteer display_name is already a non-placeholder name.',
    };
  }

  if (!uid) {
    return {
      volunteerDocId: input.volunteerDocId,
      uid: '',
      volunteerDisplayName: volName,
      userFullName,
      leaderboardDisplayName,
      proposedName: null,
      status: 'manual_review_required',
      reason: 'Missing linked UID on volunteer document.',
    };
  }

  if (!userFullName) {
    return {
      volunteerDocId: input.volunteerDocId,
      uid,
      volunteerDisplayName: volName,
      userFullName: null,
      leaderboardDisplayName,
      proposedName: null,
      status: 'manual_review_required',
      reason: 'Linked users/{uid} profile or full_name is missing.',
    };
  }

  if (!isValidPersonalVolunteerName(userFullName)) {
    return {
      volunteerDocId: input.volunteerDocId,
      uid,
      volunteerDisplayName: volName,
      userFullName,
      leaderboardDisplayName,
      proposedName: null,
      status: 'manual_review_required',
      reason: 'Linked users.full_name is also a placeholder or ambiguous.',
    };
  }

  return {
    volunteerDocId: input.volunteerDocId,
    uid,
    volunteerDisplayName: volName,
    userFullName,
    leaderboardDisplayName,
    proposedName: userFullName,
    status: 'safe_to_update',
    reason: 'Valid personal name verified from linked users/{uid}.full_name.',
  };
}


