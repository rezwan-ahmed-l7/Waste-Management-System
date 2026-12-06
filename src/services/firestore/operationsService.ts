import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { BOOTSTRAPPED_SUPER_ADMIN_EMAIL, DEFAULT_POINTS_PER_KG } from '../../constants/points';
import {
  generateSafeDocId,
  sanitizeMultilineText,
  sanitizeText,
  validatePositiveNumber,
} from '../../schemas/validation';
import {
  AccountStatus,
  Announcement,
  AnnouncementAudience,
  AnnouncementStatus,
  AttendanceRecord,
  AuditLogEntry,
  HandoverRecord,
  IncidentReport,
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
  InventoryItem,
  PublicLeaderboardEntry,
  PublicStats,
  QrToken,
  RoundingMode,
  Shift,
  Station,
  StationOperatingStatus,
  SupportTicket,
  SystemConfig,
  TicketCategory,
  TicketStatus,
  University,
  UserProfile,
  UserRoleDoc,
  UserRoleName,
  VolunteerProfile,
  VolunteerReviewEvent,
  VolunteerStatus,
  WasteCategory,
} from '../../types/models';
import {
  classifyVolunteerNameRecord,
  isVolunteerPlaceholderName,
  resolveSinglePrimaryOperationalRole,
  resolveVolunteerApprovalRoles,
  validateAdminRoleEdit,
  VolunteerNameClassification,
} from '../../utils/workflow';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import {
  assertCurrentUserIsAdmin,
  assertCurrentUserIsSuperAdmin,
  assertCurrentUserNotSuspended,
  recordAuditLog,
} from './baseService';
import {
  notifyAdminsOnVolunteerApplication,
  notifyAnnouncementAudience,
  notifyGovernanceEvent,
  notifySystemConfigChanged,
  notifyUserOnVolunteerDecision,
  syncStaffDirectory,
} from './notificationsService';

// ---------------------------------------------------------------------------
// Public & System Listeners
// ---------------------------------------------------------------------------
export function subscribeUniversities(
  includeInactive: boolean,
  onData: (items: University[]) => void
): Unsubscribe {
  const path = 'universities';
  const q = includeInactive
    ? query(collection(db, path), orderBy('name', 'asc'), limit(50))
    : query(collection(db, path), where('is_active', '==', true), orderBy('name', 'asc'), limit(50));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as University)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeStations(
  includeDeleted: boolean,
  onData: (items: Station[]) => void
): Unsubscribe {
  const path = 'stations';
  const q = includeDeleted
    ? query(collection(db, path), orderBy('name', 'asc'), limit(100))
    : query(collection(db, path), where('is_deleted', '==', false), orderBy('name', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Station)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribePublicLeaderboard(
  maxItems: number,
  onData: (items: PublicLeaderboardEntry[]) => void
): Unsubscribe {
  const path = 'publicLeaderboard';
  const q = query(collection(db, path), orderBy('points', 'desc'), limit(maxItems));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PublicLeaderboardEntry)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribePublicStats(onData: (stats: PublicStats | null) => void): Unsubscribe {
  const path = 'publicStats/global';
  return onSnapshot(
    doc(db, 'publicStats', 'global'),
    (snap) => onData(snap.exists() ? (snap.data() as PublicStats) : null),
    (err) => handleFirestoreError(err, OperationType.GET, path)
  );
}

export function subscribeSystemConfig(onData: (cfg: SystemConfig | null) => void): Unsubscribe {
  const path = 'system/config';
  return onSnapshot(
    doc(db, 'system', 'config'),
    (snap) => onData(snap.exists() ? (snap.data() as SystemConfig) : null),
    (err) => handleFirestoreError(err, OperationType.GET, path)
  );
}

export function subscribeAnnouncements(
  publishedOnly: boolean,
  onData: (items: Announcement[]) => void
): Unsubscribe {
  const path = 'announcements';
  const q = publishedOnly
    ? query(
        collection(db, path),
        where('status', '==', 'published'),
        where('is_deleted', '==', false),
        orderBy('published_at', 'desc'),
        limit(40)
      )
    : query(collection(db, path), where('is_deleted', '==', false), orderBy('published_at', 'desc'), limit(60));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Announcement)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

// ---------------------------------------------------------------------------
// Authenticated Operational Listeners
// ---------------------------------------------------------------------------
export function subscribeMyTickets(uid: string, onData: (items: SupportTicket[]) => void): Unsubscribe {
  const path = 'tickets';
  const q = query(
    collection(db, path),
    where('created_by', '==', uid),
    orderBy('created_at', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) =>
      onData(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as SupportTicket)
          .filter((item) => !item.is_deleted)
      ),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAllTickets(onData: (items: SupportTicket[]) => void): Unsubscribe {
  const path = 'tickets';
  const q = query(collection(db, path), orderBy('created_at', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) =>
      onData(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as SupportTicket)
          .filter((item) => !item.is_deleted)
      ),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeIncidents(onData: (items: IncidentReport[]) => void): Unsubscribe {
  const path = 'incidents';
  const q = query(collection(db, path), orderBy('created_at', 'desc'), limit(80));
  return onSnapshot(
    q,
    (snap) =>
      onData(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as IncidentReport)
          .filter((item) => !item.is_deleted)
      ),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeInventory(onData: (items: InventoryItem[]) => void): Unsubscribe {
  const path = 'inventory';
  const q = query(collection(db, path), orderBy('updated_at', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as InventoryItem)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeHandovers(onData: (items: HandoverRecord[]) => void): Unsubscribe {
  const path = 'handovers';
  const q = query(collection(db, path), orderBy('handover_date', 'desc'), limit(80));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as HandoverRecord)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeVolunteers(onData: (items: VolunteerProfile[]) => void): Unsubscribe {
  const path = 'volunteers';
  const q = query(collection(db, path), orderBy('created_at', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) =>
      onData(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as VolunteerProfile)
          .filter((v) => !v.is_deleted)
      ),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeMyVolunteerApplication(
  uid: string,
  onData: (app: VolunteerProfile | null) => void
): Unsubscribe {
  const q = query(collection(db, 'volunteers'), where('uid', '==', uid), limit(1));
  return onSnapshot(
    q,
    (snap) => {
      if (!snap.empty) {
        const d = snap.docs[0];
        onData({ id: d.id, ...d.data() } as VolunteerProfile);
      } else {
        onData(null);
      }
    },
    (err) => {
      console.warn('Volunteer application listener note:', err.message);
      onData(null);
    }
  );
}

export function subscribeQrTokens(onData: (tokens: QrToken[]) => void): Unsubscribe {
  const path = 'qrTokens';
  const q = query(collection(db, path), orderBy('created_at', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as QrToken)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeShifts(onData: (items: Shift[]) => void): Unsubscribe {
  const path = 'shifts';
  const q = query(collection(db, path), orderBy('start_time', 'desc'), limit(80));
  return onSnapshot(
    q,
    (snap) =>
      onData(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Shift)
          .filter((s) => !s.is_deleted)
      ),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAttendance(
  uidFilter: string | null,
  onData: (items: AttendanceRecord[]) => void
): Unsubscribe {
  const path = 'attendance';
  const q = uidFilter
    ? query(collection(db, path), where('volunteer_uid', '==', uidFilter), orderBy('created_at', 'desc'), limit(60))
    : query(collection(db, path), orderBy('created_at', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AttendanceRecord)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAllUsers(onData: (items: UserProfile[]) => void): Unsubscribe {
  const path = 'users';
  const q = query(collection(db, path), orderBy('created_at', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snap) =>
      onData(
        snap.docs
          .map((d) => ({ ...d.data(), uid: d.id }) as UserProfile)
          .filter((u) => !u.is_deleted)
      ),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAllUserRoles(onData: (items: UserRoleDoc[]) => void): Unsubscribe {
  const path = 'userRoles';
  const q = query(collection(db, path), limit(150));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ ...d.data(), uid: d.id }) as UserRoleDoc)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAuditLogs(onData: (items: AuditLogEntry[]) => void): Unsubscribe {
  const path = 'auditLogs';
  const q = query(collection(db, path), orderBy('timestamp', 'desc'), limit(120));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AuditLogEntry)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

// ---------------------------------------------------------------------------
// Mutations: Universities & Stations
// ---------------------------------------------------------------------------
export async function saveUniversity(input: {
  id?: string;
  name: string;
  short_name: string;
  location: string;
  campus: string;
  is_active: boolean;
}): Promise<string> {
  const uniId = input.id || generateSafeDocId('uni');
  const ref = doc(db, 'universities', uniId);
  try {
    if (input.id) {
      await updateDoc(ref, {
        name: sanitizeText(input.name, 140),
        short_name: sanitizeText(input.short_name, 24),
        location: sanitizeText(input.location, 120),
        campus: sanitizeText(input.campus, 120),
        is_active: input.is_active,
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        name: sanitizeText(input.name, 140),
        short_name: sanitizeText(input.short_name, 24),
        location: sanitizeText(input.location, 120),
        campus: sanitizeText(input.campus, 120),
        is_active: input.is_active,
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
    await recordAuditLog({
      action: input.id ? 'UNIVERSITY_UPDATED' : 'UNIVERSITY_CREATED',
      entityType: 'university',
      entityId: uniId,
      description: `${input.id ? 'Updated' : 'Created'} university ${input.short_name}`,
    });
    return uniId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `universities/${uniId}`);
  }
}

export async function saveStation(input: {
  id?: string;
  name: string;
  code: string;
  university_id: string;
  location_name: string;
  latitude: number;
  longitude: number;
  accepted_categories: WasteCategory[];
  operating_status: StationOperatingStatus;
  assigned_volunteer_uids?: string[];
  is_demo_coordinates?: boolean;
}): Promise<string> {
  const latErr = validatePositiveNumber(input.latitude + 90, 0, 180, 'Latitude');
  if (latErr) throw new Error('Latitude must be between -90 and 90.');
  const lngErr = validatePositiveNumber(input.longitude + 180, 0, 360, 'Longitude');
  if (lngErr) throw new Error('Longitude must be between -180 and 180.');
  if (input.accepted_categories.length === 0) {
    throw new Error('Select at least one accepted waste category.');
  }

  const stationId = input.id || generateSafeDocId('st');
  const ref = doc(db, 'stations', stationId);

  try {
    if (input.id) {
      await updateDoc(ref, {
        name: sanitizeText(input.name, 100),
        code: sanitizeText(input.code, 24),
        university_id: sanitizeText(input.university_id, 128),
        location_name: sanitizeText(input.location_name, 140),
        latitude: Number(input.latitude.toFixed(6)),
        longitude: Number(input.longitude.toFixed(6)),
        accepted_categories: input.accepted_categories,
        operating_status: input.operating_status,
        ...(input.assigned_volunteer_uids ? { assigned_volunteer_uids: input.assigned_volunteer_uids } : {}),
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        name: sanitizeText(input.name, 100),
        code: sanitizeText(input.code, 24),
        university_id: sanitizeText(input.university_id, 128),
        location_name: sanitizeText(input.location_name, 140),
        latitude: Number(input.latitude.toFixed(6)),
        longitude: Number(input.longitude.toFixed(6)),
        accepted_categories: input.accepted_categories,
        operating_status: input.operating_status,
        assigned_volunteer_uids: input.assigned_volunteer_uids || [],
        is_demo_coordinates: Boolean(input.is_demo_coordinates),
        is_deleted: false,
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
    await recordAuditLog({
      action: input.id ? 'STATION_UPDATED' : 'STATION_CREATED',
      entityType: 'station',
      entityId: stationId,
      description: `${input.id ? 'Updated' : 'Created'} station "${input.name}" (${input.code})`,
    });
    return stationId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stations/${stationId}`);
  }
}

export async function updateStationStatus(
  stationId: string,
  operating_status: StationOperatingStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'stations', stationId), {
      operating_status,
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'STATION_STATUS_UPDATED',
      entityType: 'station',
      entityId: stationId,
      description: `Changed station operating status to ${operating_status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stations/${stationId}`);
  }
}

// ---------------------------------------------------------------------------
// Mutations: Volunteers, Shifts, Attendance
// ---------------------------------------------------------------------------
export async function applyAsVolunteer(
  profile: UserProfile,
  availability: string,
  details?: {
    full_name?: string;
    university_id?: string;
    department?: string;
    student_id?: string;
    motivation?: string;
    phone?: string;
    preferred_station_id?: string;
  }
): Promise<'submitted' | 'resubmitted'> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  await user.getIdToken(true).catch(() => {});

  const ref = doc(db, 'volunteers', user.uid);
  const userRef = doc(db, 'users', user.uid);

  const rawName = sanitizeText(details?.full_name || profile.full_name || user.displayName || 'Applicant', 100);
  const cleanName = rawName.length >= 2 ? rawName : 'Applicant';
  const rawUni = sanitizeText(details?.university_id || profile.university_id || 'baust', 128);
  const cleanUni = /^[a-zA-Z0-9_-]+$/.test(rawUni) ? rawUni : 'baust';
  const cleanDept = sanitizeText(details?.department || profile.department || 'CSE', 80) || 'CSE';
  const cleanStudentId = sanitizeText(details?.student_id || profile.student_id || '', 40);
  const cleanPhone = sanitizeText(details?.phone || profile.phone || '', 32);
  const cleanMotivation = details?.motivation ? sanitizeMultilineText(details.motivation, 500) : '';
  const cleanStation = details?.preferred_station_id
    ? sanitizeText(details.preferred_station_id, 128)
    : '';

  let outcome: 'submitted' | 'resubmitted' = 'submitted';
  try {
    const directSnap = await getDoc(ref);
    let existingRef = directSnap.exists() ? directSnap.ref : null;
    let existingData = directSnap.exists() ? (directSnap.data() as VolunteerProfile) : null;

    if (!existingData) {
      const existingQuery = await getDocs(
        query(collection(db, 'volunteers'), where('uid', '==', user.uid), limit(1))
      );
      if (!existingQuery.empty) {
        existingRef = existingQuery.docs[0].ref;
        existingData = existingQuery.docs[0].data() as VolunteerProfile;
      }
    }

    if (existingData && existingRef) {
      if (existingData.volunteer_status === 'pending') {
        throw new Error('Your volunteer application is already submitted and pending Admin review.');
      }
      if (existingData.volunteer_status === 'approved') {
        throw new Error('Your volunteer account is already approved. Open the Volunteer Portal to begin.');
      }
      if (existingData.volunteer_status === 'suspended') {
        throw new Error('Your volunteer status is currently suspended. Contact an Admin for review.');
      }
      if (existingData.volunteer_status === 'rejected') {
        const prevHistory = Array.isArray(existingData.review_history)
          ? existingData.review_history
          : [];
        const reapplyEvent: VolunteerReviewEvent = {
          decision: 'reapplied',
          reviewed_by: user.uid,
          reviewed_by_name: cleanName,
          reason: cleanMotivation || 'Volunteer reapplication submitted',
          ...(existingData.rejection_reason
            ? { previous_rejection_reason: existingData.rejection_reason }
            : {}),
          timestamp_iso: new Date().toISOString(),
        };
        await updateDoc(existingRef, {
          display_name: cleanName,
          email: sanitizeText(profile.email || user.email || '', 160),
          university_id: cleanUni,
          department: cleanDept,
          ...(cleanStudentId ? { student_id: cleanStudentId } : {}),
          ...(cleanPhone ? { phone: cleanPhone } : {}),
          ...(cleanMotivation ? { motivation: cleanMotivation } : {}),
          ...(cleanStation ? { preferred_station_id: cleanStation } : {}),
          assigned_station_ids: [],
          assigned_zones: [],
          availability: sanitizeText(availability, 160),
          volunteer_status: 'pending',
          rejection_reason: '',
          review_history: [...prevHistory.slice(-24), reapplyEvent],
          is_deleted: false,
          updated_at: serverTimestamp(),
        });
        outcome = 'resubmitted';
      }
    } else {
      const initialEvent: VolunteerReviewEvent = {
        decision: 'applied',
        reviewed_by: user.uid,
        reviewed_by_name: cleanName,
        ...(cleanMotivation ? { reason: cleanMotivation } : {}),
        timestamp_iso: new Date().toISOString(),
      };
      await setDoc(ref, {
        uid: user.uid,
        display_name: cleanName,
        email: sanitizeText(profile.email || user.email || '', 160),
        university_id: cleanUni,
        department: cleanDept,
        ...(cleanStudentId ? { student_id: cleanStudentId } : {}),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        ...(cleanMotivation ? { motivation: cleanMotivation } : {}),
        ...(cleanStation ? { preferred_station_id: cleanStation } : {}),
        assigned_station_ids: [],
        assigned_zones: [],
        volunteer_status: 'pending',
        availability: sanitizeText(availability, 160),
        review_history: [initialEvent],
        is_deleted: false,
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      outcome = 'submitted';
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('already submitted') ||
        err.message.includes('already approved') ||
        err.message.includes('suspended'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `volunteers/${user.uid}`);
  }

  await updateDoc(userRef, {
    full_name: cleanName,
    university_id: cleanUni,
    department: cleanDept,
    student_id: cleanStudentId,
    phone: cleanPhone,
    updated_at: serverTimestamp(),
  }).catch(() => {});

  await recordAuditLog({
    action: outcome === 'resubmitted' ? 'VOLUNTEER_REAPPLIED' : 'VOLUNTEER_APPLIED',
    entityType: 'volunteer',
    entityId: user.uid,
    targetUid: user.uid,
    relatedDocumentId: user.uid,
    oldValue: outcome === 'resubmitted' ? 'rejected' : 'none',
    newValue: 'pending',
    description:
      outcome === 'resubmitted'
        ? `${cleanName} resubmitted a volunteer application`
        : `${cleanName} submitted a volunteer application`,
  });

  void notifyAdminsOnVolunteerApplication({
    applicantUid: user.uid,
    applicantName: cleanName,
    isReapplication: outcome === 'resubmitted',
    attemptKey: String(Date.now()),
  });

  return outcome;
}

async function syncVolunteerStationsMembership(
  uid: string,
  previousStations: string[],
  nextStations: string[]
): Promise<void> {
  if (!uid) return;
  const toAdd = nextStations.filter((id) => id && !previousStations.includes(id));
  const toRemove = previousStations.filter((id) => id && !nextStations.includes(id));
  if (toAdd.length === 0 && toRemove.length === 0) return;

  await Promise.allSettled([
    ...toAdd.map((stationId) =>
      updateDoc(doc(db, 'stations', stationId), {
        assigned_volunteer_uids: arrayUnion(uid),
        updated_at: serverTimestamp(),
      })
    ),
    ...toRemove.map((stationId) =>
      updateDoc(doc(db, 'stations', stationId), {
        assigned_volunteer_uids: arrayRemove(uid),
        updated_at: serverTimestamp(),
      })
    ),
  ]);
}

export async function approveAndAssignVolunteer(params: {
  volunteerDocId: string;
  uid: string;
  display_name?: string;
  volunteer_status: VolunteerStatus;
  assigned_station_ids: string[];
  assigned_zones: string[];
  currentRoles?: UserRoleName[];
  rejection_reason?: string;
  reviewer_name?: string;
  prev_history?: VolunteerReviewEvent[];
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserNotSuspended();
  await assertCurrentUserIsAdmin();
  if (params.volunteer_status === 'rejected' && (!params.rejection_reason || params.rejection_reason.trim().length < 3)) {
    throw new Error('A rejection reason (at least 3 characters) is mandatory.');
  }

  const volRef = doc(db, 'volunteers', params.volunteerDocId);
  const roleRef = doc(db, 'userRoles', params.uid);
  const userRef = doc(db, 'users', params.uid);
  const reviewerName = sanitizeText(params.reviewer_name || actor.displayName || 'Admin', 100);
  const cleanReason = sanitizeMultilineText(params.rejection_reason || '', 400);
  const cleanDisplayName = params.display_name ? sanitizeText(params.display_name, 100) : undefined;
  if (cleanDisplayName !== undefined && cleanDisplayName.length < 2) {
    throw new Error('Volunteer display name must be at least 2 characters.');
  }

  const nextStations =
    params.volunteer_status === 'approved' ? params.assigned_station_ids : [];
  const nextZones =
    params.volunteer_status === 'approved' ? params.assigned_zones : [];

  const decisionEvent: VolunteerReviewEvent = {
    decision: params.volunteer_status === 'pending' ? 'suspended' : params.volunteer_status,
    reviewed_by: actor.uid,
    reviewed_by_name: reviewerName,
    ...(cleanReason ? { reason: cleanReason } : {}),
    assigned_station_ids: nextStations,
    timestamp_iso: new Date().toISOString(),
  };

  try {
    const txResult = await runTransaction(db, async (tx) => {
      const volSnap = await tx.get(volRef);
      const roleSnap = await tx.get(roleRef);
      const userSnap = cleanDisplayName ? await tx.get(userRef) : null;

      const volData = volSnap.exists() ? (volSnap.data() as VolunteerProfile) : null;
      const isDemoVol =
        Boolean(volData?.is_demo_seed) || params.volunteerDocId.startsWith('demo_vol_');

      const existingRoles = roleSnap.exists()
        ? (((roleSnap.data().roles as UserRoleName[] | undefined) || []).filter(Boolean))
        : [];
      const finalRoles = resolveVolunteerApprovalRoles(existingRoles, params.volunteer_status);

      const storedHistory = Array.isArray(volData?.review_history)
        ? volData.review_history
        : params.prev_history || [];

      tx.update(volRef, {
        ...(cleanDisplayName ? { display_name: cleanDisplayName } : {}),
        volunteer_status: params.volunteer_status,
        assigned_station_ids: nextStations,
        assigned_zones: nextZones,
        reviewed_by: actor.uid,
        reviewed_by_name: reviewerName,
        reviewed_at: serverTimestamp(),
        ...(cleanReason ? { rejection_reason: cleanReason } : { rejection_reason: '' }),
        review_history: [...storedHistory.slice(-24), decisionEvent],
        updated_at: serverTimestamp(),
      });

      if (cleanDisplayName && userSnap?.exists()) {
        tx.update(userRef, {
          full_name: cleanDisplayName,
          updated_at: serverTimestamp(),
        });
      }

      if (!isDemoVol) {
        if (roleSnap.exists()) {
          tx.update(roleRef, {
            roles: finalRoles,
            assigned_station_ids: nextStations,
            assigned_zones: nextZones,
            assigned_by: actor.uid,
            updated_at: serverTimestamp(),
          });
        } else if (params.volunteer_status === 'approved') {
          tx.set(roleRef, {
            uid: params.uid,
            roles: finalRoles,
            assigned_station_ids: nextStations,
            assigned_zones: nextZones,
            assigned_by: actor.uid,
            updated_at: serverTimestamp(),
          });
        }
      }

      return {
        previousStatus: volData?.volunteer_status || 'unknown',
        previousStations: volData?.assigned_station_ids || [],
        previousRoles: existingRoles,
        finalRoles,
        isDemoVol,
      };
    });

    if (!txResult.isDemoVol) {
      await syncVolunteerStationsMembership(params.uid, txResult.previousStations, nextStations);
    }

    await recordAuditLog({
      action:
        params.volunteer_status === 'approved'
          ? 'VOLUNTEER_APPROVED'
          : params.volunteer_status === 'rejected'
          ? 'VOLUNTEER_REJECTED'
          : 'VOLUNTEER_UPDATED',
      entityType: 'volunteer',
      entityId: params.volunteerDocId,
      targetUid: params.uid,
      relatedDocumentId: params.volunteerDocId,
      oldValue: `${txResult.previousStatus} [${txResult.previousRoles.join(',') || 'unassigned'}]`,
      newValue: `${params.volunteer_status} [${txResult.finalRoles.join(',') || 'unassigned'}]`,
      ...(cleanReason ? { reason: cleanReason } : {}),
      description: `Set volunteer status=${params.volunteer_status}${cleanDisplayName ? `, name="${cleanDisplayName}"` : ''}${cleanReason ? ` (${cleanReason})` : ''}, stations=${params.assigned_station_ids.join(',')}`,
    });

    if (!txResult.isDemoVol) {
      void notifyUserOnVolunteerDecision({
        recipientUid: params.uid,
        decision: params.volunteer_status,
        stationIds: nextStations,
        reason: cleanReason || undefined,
        actorName: reviewerName,
        volunteerDocId: params.volunteerDocId,
        actionNonce: String(Date.now()),
      });
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('Super Admin Control Center')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `volunteers/${params.volunteerDocId}`);
  }
}

export interface VolunteerNameAuditSummary {
  totalInspected: number;
  affected: VolunteerNameClassification[];
}

export interface VolunteerNameUpdateVerification {
  volunteerDocId: string;
  uid: string;
  previousName: string;
  updatedName: string;
  persistedVolunteerDisplayName: string;
  userProfileUpdated: boolean;
  persistedUserFullName: string | null;
  leaderboardUpdated: boolean;
  persistedLeaderboardDisplayName: string | null;
  auditLogId?: string;
  auditLogVerified: boolean;
  verified: boolean;
}

async function readFreshDoc(ref: ReturnType<typeof doc>) {
  try {
    return await getDocFromServer(ref);
  } catch {
    return await getDoc(ref);
  }
}

export async function queryVolunteerPlaceholderAudit(): Promise<VolunteerNameAuditSummary> {
  await assertCurrentUserIsAdmin();

  try {
    const volSnap = await getDocs(collection(db, 'volunteers'));
    const allVolunteers = volSnap.docs.map(
      (d) => ({ id: d.id, ...d.data() }) as VolunteerProfile
    );
    const placeholderVols = allVolunteers.filter((v) =>
      isVolunteerPlaceholderName(v.display_name)
    );

    const affected: VolunteerNameClassification[] = await Promise.all(
      placeholderVols.map(async (v) => {
        const uid = (v.uid || '').trim();
        let userFullName: string | null = null;
        let lbDisplayName: string | null = null;

        if (uid) {
          const [userSnap, lbSnap] = await Promise.all([
            readFreshDoc(doc(db, 'users', uid)).catch(() => null),
            readFreshDoc(doc(db, 'publicLeaderboard', uid)).catch(() => null),
          ]);
          if (userSnap?.exists()) {
            const rawFull = userSnap.data()?.full_name;
            userFullName = typeof rawFull === 'string' ? rawFull : null;
          }
          if (lbSnap?.exists()) {
            const rawLb = lbSnap.data()?.display_name;
            lbDisplayName = typeof rawLb === 'string' ? rawLb : null;
          }
        }

        return classifyVolunteerNameRecord({
          volunteerDocId: v.id,
          uid,
          volunteerDisplayName: v.display_name,
          userFullName,
          leaderboardDisplayName: lbDisplayName,
        });
      })
    );

    return {
      totalInspected: allVolunteers.length,
      affected,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'volunteers');
  }
}

export async function updateVolunteerDisplayName(params: {
  volunteerDocId: string;
  uid: string;
  displayName: string;
}): Promise<VolunteerNameUpdateVerification> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();
  const cleanName = sanitizeText(params.displayName, 100);
  if (cleanName.length < 2) {
    throw new Error('Volunteer display name must be at least 2 characters.');
  }
  if (isVolunteerPlaceholderName(cleanName)) {
    throw new Error('Replacement name cannot be a placeholder value.');
  }

  const volRef = doc(db, 'volunteers', params.volunteerDocId);
  const userRef = doc(db, 'users', params.uid);
  const lbRef = doc(db, 'publicLeaderboard', params.uid);

  try {
    const [volSnap, userSnap, lbSnap] = await Promise.all([
      readFreshDoc(volRef),
      readFreshDoc(userRef).catch(() => null),
      readFreshDoc(lbRef).catch(() => null),
    ]);

    if (!volSnap.exists()) {
      throw new Error(`Volunteer document ${params.volunteerDocId} was not found.`);
    }
    const volData = volSnap.data() as Partial<VolunteerProfile>;
    if ((volData.uid || '').trim() !== params.uid.trim()) {
      throw new Error(
        `UID mismatch on volunteers/${params.volunteerDocId} (expected ${params.uid}).`
      );
    }
    const previousName = (volData.display_name || '').trim();
    const userExists = Boolean(userSnap?.exists());
    const currentUserFullName = userExists ? (userSnap?.data()?.full_name as string | undefined) : undefined;
    const shouldUpdateUser = Boolean(userExists && currentUserFullName !== cleanName);

    const lbExists = Boolean(lbSnap?.exists());
    const currentLbName = lbExists ? (lbSnap?.data()?.display_name as string | undefined) : undefined;
    const shouldUpdateLb = Boolean(lbExists && currentLbName !== cleanName);

    const batch = writeBatch(db);
    batch.update(volRef, {
      display_name: cleanName,
      reviewed_by: actor.uid,
      reviewed_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    if (shouldUpdateUser) {
      batch.update(userRef, {
        full_name: cleanName,
        updated_at: serverTimestamp(),
      });
    }
    if (shouldUpdateLb) {
      batch.update(lbRef, {
        display_name: cleanName,
        updated_at: serverTimestamp(),
      });
    }
    await batch.commit();

    const auditLogId = await recordAuditLog({
      action: 'VOLUNTEER_NAME_UPDATED',
      entityType: 'volunteer',
      entityId: params.volunteerDocId,
      description: `Updated volunteer display_name from "${previousName}" to "${cleanName}"`,
      metadata: {
        uid: params.uid,
        previous_name: previousName,
        updated_name: cleanName,
      },
    });

    // Mandatory read-after-write verification
    const [verifyVolSnap, verifyUserSnap, verifyLbSnap, verifyAuditSnap] = await Promise.all([
      readFreshDoc(volRef),
      userExists ? readFreshDoc(userRef).catch(() => null) : Promise.resolve(null),
      lbExists ? readFreshDoc(lbRef).catch(() => null) : Promise.resolve(null),
      auditLogId ? readFreshDoc(doc(db, 'auditLogs', auditLogId)).catch(() => null) : Promise.resolve(null),
    ]);

    const persistedVolunteerDisplayName = verifyVolSnap.exists()
      ? String(verifyVolSnap.data()?.display_name || '')
      : '';
    const persistedUserFullName =
      verifyUserSnap && verifyUserSnap.exists()
        ? String(verifyUserSnap.data()?.full_name || '')
        : null;
    const persistedLeaderboardDisplayName =
      verifyLbSnap && verifyLbSnap.exists()
        ? String(verifyLbSnap.data()?.display_name || '')
        : null;
    const auditLogVerified = Boolean(
      verifyAuditSnap &&
        verifyAuditSnap.exists() &&
        verifyAuditSnap.data()?.action === 'VOLUNTEER_NAME_UPDATED' &&
        verifyAuditSnap.data()?.entity_id === params.volunteerDocId
    );

    const volVerified = persistedVolunteerDisplayName === cleanName;
    const userVerified = !userExists || persistedUserFullName === cleanName;
    const lbVerified = !lbExists || persistedLeaderboardDisplayName === cleanName;

    if (!volVerified || !userVerified || !lbVerified || !auditLogVerified) {
      throw new Error(
        `Read-after-write verification mismatch on volunteers/${params.volunteerDocId} (vol=${volVerified}, user=${userVerified}, leaderboard=${lbVerified}, audit=${auditLogVerified}).`
      );
    }

    return {
      volunteerDocId: params.volunteerDocId,
      uid: params.uid,
      previousName,
      updatedName: cleanName,
      persistedVolunteerDisplayName,
      userProfileUpdated: shouldUpdateUser,
      persistedUserFullName,
      leaderboardUpdated: shouldUpdateLb,
      persistedLeaderboardDisplayName,
      auditLogId,
      auditLogVerified,
      verified: true,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `volunteers/${params.volunteerDocId}`);
  }
}

export async function createShift(input: {
  station_id: string;
  station_name: string;
  university_id: string;
  volunteer_uids: string[];
  start_time: Date;
  end_time: Date;
}): Promise<string> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  if (input.end_time <= input.start_time) {
    throw new Error('Shift end time must be after start time.');
  }
  const shiftId = generateSafeDocId('shift');
  try {
    await setDoc(doc(db, 'shifts', shiftId), {
      station_id: input.station_id,
      station_name: sanitizeText(input.station_name, 100),
      university_id: input.university_id,
      volunteer_uids: input.volunteer_uids,
      start_time: Timestamp.fromDate(input.start_time),
      end_time: Timestamp.fromDate(input.end_time),
      shift_status: 'scheduled',
      created_by: actor.uid,
      is_deleted: false,
      is_demo_seed: false,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'SHIFT_CREATED',
      entityType: 'shift',
      entityId: shiftId,
      description: `Scheduled shift at ${input.station_name}`,
    });
    return shiftId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `shifts/${shiftId}`);
  }
}

export async function checkInVolunteerShift(params: {
  shiftId: string;
  stationId: string;
  volunteerName: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Verified account required.');
  await assertCurrentUserNotSuspended();
  const attId = `att_${params.shiftId}_${user.uid}`;
  try {
    await setDoc(doc(db, 'attendance', attId), {
      volunteer_uid: user.uid,
      volunteer_name: sanitizeText(params.volunteerName, 100),
      shift_id: params.shiftId,
      station_id: params.stationId,
      check_in: serverTimestamp(),
      attendance_status: 'checked_in',
      recorded_by: user.uid,
      is_demo_seed: false,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'ATTENDANCE_CHECK_IN',
      entityType: 'attendance',
      entityId: attId,
      description: `Checked in for shift ${params.shiftId}`,
    });
    return attId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `attendance/${attId}`);
  }
}

export async function checkOutVolunteerShift(attendanceId: string): Promise<void> {
  await assertCurrentUserNotSuspended();
  try {
    await updateDoc(doc(db, 'attendance', attendanceId), {
      check_out: serverTimestamp(),
      attendance_status: 'checked_out',
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'ATTENDANCE_CHECK_OUT',
      entityType: 'attendance',
      entityId: attendanceId,
      description: `Checked out of shift attendance ${attendanceId}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attendance/${attendanceId}`);
  }
}

// ---------------------------------------------------------------------------
// Mutations: Announcements, Tickets, Incidents
// ---------------------------------------------------------------------------
export async function saveAnnouncement(input: {
  id?: string;
  title: string;
  content: string;
  audience: AnnouncementAudience;
  status: AnnouncementStatus;
}): Promise<string> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  const id = input.id || generateSafeDocId('ann');
  try {
    if (input.id) {
      await updateDoc(doc(db, 'announcements', id), {
        title: sanitizeText(input.title, 140),
        content: sanitizeMultilineText(input.content, 2000),
        audience: input.audience,
        status: input.status,
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'announcements', id), {
        title: sanitizeText(input.title, 140),
        content: sanitizeMultilineText(input.content, 2000),
        audience: input.audience,
        published_by: actor.uid,
        published_at: serverTimestamp(),
        status: input.status,
        is_deleted: false,
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
    await recordAuditLog({
      action: input.id ? 'ANNOUNCEMENT_UPDATED' : 'ANNOUNCEMENT_PUBLISHED',
      entityType: 'announcement',
      entityId: id,
      relatedDocumentId: id,
      newValue: `${input.status}:${input.audience}`,
      description: `${input.id ? 'Updated' : 'Published'} announcement "${input.title}"`,
    });

    if (input.status === 'published') {
      void notifyAnnouncementAudience({
        announcementId: id,
        title: input.title,
        audience: input.audience,
        actorName: actor.displayName || 'Admin',
      });
    }

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `announcements/${id}`);
  }
}

export async function createTicket(input: {
  creatorName: string;
  subject: string;
  description: string;
  category: TicketCategory;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Verify your email before opening a ticket.');
  await assertCurrentUserNotSuspended();
  const id = generateSafeDocId('tkt');
  try {
    await setDoc(doc(db, 'tickets', id), {
      created_by: user.uid,
      creator_name: sanitizeText(input.creatorName, 100),
      subject: sanitizeText(input.subject, 140),
      description: sanitizeMultilineText(input.description, 1500),
      category: input.category,
      status: 'open',
      is_deleted: false,
      is_demo_seed: false,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'TICKET_CREATED',
      entityType: 'ticket',
      entityId: id,
      description: `Opened support ticket "${input.subject}"`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `tickets/${id}`);
  }
}

export async function updateTicketStatus(params: {
  ticketId: string;
  status: TicketStatus;
  resolution_notes?: string;
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserNotSuspended();
  try {
    await updateDoc(doc(db, 'tickets', params.ticketId), {
      status: params.status,
      assigned_to: actor.uid,
      resolution_notes: sanitizeMultilineText(params.resolution_notes || '', 500),
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'TICKET_UPDATED',
      entityType: 'ticket',
      entityId: params.ticketId,
      description: `Updated ticket status to ${params.status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tickets/${params.ticketId}`);
  }
}

export async function createIncident(input: {
  reporterName: string;
  stationId: string;
  stationName: string;
  incidentType: IncidentType;
  severity: IncidentSeverity;
  description: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Verified staff/volunteer account required.');
  await assertCurrentUserNotSuspended();
  const id = generateSafeDocId('inc');
  try {
    await setDoc(doc(db, 'incidents', id), {
      reported_by: user.uid,
      reporter_name: sanitizeText(input.reporterName, 100),
      station_id: input.stationId,
      station_name: sanitizeText(input.stationName, 100),
      incident_type: input.incidentType,
      severity: input.severity,
      description: sanitizeMultilineText(input.description, 1000),
      status: 'open',
      is_deleted: false,
      is_demo_seed: false,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'INCIDENT_REPORTED',
      entityType: 'incident',
      entityId: id,
      description: `Reported ${input.severity} ${input.incidentType} incident at ${input.stationName}`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `incidents/${id}`);
  }
}

export async function updateIncidentStatus(params: {
  incidentId: string;
  status: IncidentStatus;
  resolution_notes?: string;
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserNotSuspended();
  try {
    await updateDoc(doc(db, 'incidents', params.incidentId), {
      status: params.status,
      resolved_by: actor.uid,
      resolution_notes: sanitizeMultilineText(params.resolution_notes || '', 500),
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'INCIDENT_UPDATED',
      entityType: 'incident',
      entityId: params.incidentId,
      description: `Updated incident status to ${params.status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `incidents/${params.incidentId}`);
  }
}

// ---------------------------------------------------------------------------
// Mutations: Waste Inventory & Handovers
// ---------------------------------------------------------------------------
export async function recordHandoverTransaction(input: {
  stationId: string;
  stationName: string;
  wasteCategory: WasteCategory;
  weight: number;
  receivedBy: string;
  notes?: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Verified manager/admin required.');
  await assertCurrentUserNotSuspended();
  const wErr = validatePositiveNumber(input.weight, 0.1, 100000, 'Handover weight');
  if (wErr) throw new Error(wErr);

  const handoverId = generateSafeDocId('ho');
  const invId = `${input.stationId}_${input.wasteCategory.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const invRef = doc(db, 'inventory', invId);
  const hoRef = doc(db, 'handovers', handoverId);
  const statsRef = doc(db, 'publicStats', 'global');

  try {
    await runTransaction(db, async (tx) => {
      const invSnap = await tx.get(invRef);
      const statsSnap = await tx.get(statsRef);

      if (invSnap.exists()) {
        const cur = Number(invSnap.data().current_weight || 0);
        if (cur < input.weight) {
          throw new Error(
            `Available station inventory (${cur} kg) is less than handover weight (${input.weight} kg).`
          );
        }
        tx.update(invRef, {
          current_weight: Number((cur - input.weight).toFixed(2)),
          last_updated_by: user.uid,
          updated_at: serverTimestamp(),
        });
      } else {
        throw new Error(`No ${input.wasteCategory} inventory recorded at ${input.stationName}.`);
      }

      tx.set(hoRef, {
        station_id: input.stationId,
        station_name: sanitizeText(input.stationName, 100),
        waste_category: input.wasteCategory,
        weight: Number(input.weight.toFixed(2)),
        unit: 'kg',
        received_by: sanitizeText(input.receivedBy, 120),
        handed_over_by: user.uid,
        handover_status: 'completed',
        handover_date: serverTimestamp(),
        notes: sanitizeMultilineText(input.notes || '', 400),
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      if (statsSnap.exists()) {
        const st = statsSnap.data() as PublicStats;
        tx.update(statsRef, {
          total_recycled_weight: Number(((st.total_recycled_weight || 0) + input.weight).toFixed(2)),
          updated_at: serverTimestamp(),
        });
      }
    });

    await recordAuditLog({
      action: 'HANDOVER_COMPLETED',
      entityType: 'handover',
      entityId: handoverId,
      description: `Handed over ${input.weight} kg ${input.wasteCategory} from ${input.stationName} to ${input.receivedBy}`,
    });

    return handoverId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `handovers/${handoverId}`);
  }
}

// ---------------------------------------------------------------------------
// Super Admin: Roles, System Config, QR Tokens, Bulk Soft-Delete
// ---------------------------------------------------------------------------
async function countActiveSuperAdmins(): Promise<{
  count: number;
  activeSuperAdminUids: Set<string>;
}> {
  const superRoleSnap = await getDocs(
    query(collection(db, 'userRoles'), where('roles', 'array-contains', 'super_admin'))
  );
  const candidateUids = superRoleSnap.docs.map((d) => d.id);
  const activeUids = new Set<string>();
  await Promise.all(
    candidateUids.map(async (uid) => {
      const uSnap = await getDoc(doc(db, 'users', uid)).catch(() => null);
      if (!uSnap || !uSnap.exists()) {
        activeUids.add(uid);
        return;
      }
      const uData = uSnap.data() as UserProfile;
      if (!uData.is_deleted && uData.account_status !== 'suspended') {
        activeUids.add(uid);
      }
    })
  );
  return { count: activeUids.size, activeSuperAdminUids: activeUids };
}

export async function updateUserRoleDoc(params: {
  targetUid: string;
  roles: UserRoleName[];
  assigned_station_ids: string[];
  assigned_zones: string[];
  reason?: string;
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserNotSuspended();
  await assertCurrentUserIsSuperAdmin();

  const uniqueRoles = Array.from(new Set<UserRoleName>(params.roles.filter(Boolean)));
  if (uniqueRoles.length > 1) {
    throw new Error(
      'Strict Single Primary Operational Role Policy: an account may hold at most one primary operational role.'
    );
  }

  const targetRoleRef = doc(db, 'userRoles', params.targetUid);
  const actorRoleRef = doc(db, 'userRoles', actor.uid);
  const targetUserRef = doc(db, 'users', params.targetUid);
  const targetVolRef = doc(db, 'volunteers', params.targetUid);
  const cleanReason = sanitizeMultilineText(params.reason || '', 400);

  try {
    const { count: activeSuperAdminCount } = await countActiveSuperAdmins();

    const txResult = await runTransaction(db, async (tx) => {
      const [actorRoleSnap, targetRoleSnap, targetUserSnap, targetVolSnap] = await Promise.all([
        tx.get(actorRoleRef),
        tx.get(targetRoleRef),
        tx.get(targetUserRef),
        tx.get(targetVolRef),
      ]);

      const actorRoles = actorRoleSnap.exists()
        ? ((actorRoleSnap.data().roles as UserRoleName[]) || [])
        : [];
      const actorIsSuperAdmin =
        (Boolean(actor.emailVerified) &&
          actor.email?.trim().toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()) ||
        actorRoles.includes('super_admin');

      const targetCurrentRoles = targetRoleSnap.exists()
        ? ((targetRoleSnap.data().roles as UserRoleName[]) || [])
        : [];
      const previousStations = targetRoleSnap.exists()
        ? ((targetRoleSnap.data().assigned_station_ids as string[]) || [])
        : [];
      const targetUser = targetUserSnap.exists()
        ? (targetUserSnap.data() as UserProfile)
        : null;
      const isBootstrappedTarget = Boolean(
        targetUser?.email &&
          targetUser.email.trim().toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()
      );

      const validation = validateAdminRoleEdit({
        actorUid: actor.uid,
        actorIsSuperAdmin,
        targetUid: params.targetUid,
        targetCurrentRoles,
        nextRoles: uniqueRoles,
        isBootstrappedTarget,
        activeSuperAdminCount,
      });

      if (!validation.ok) {
        throw new Error(validation.reason);
      }

      const isCleanerRole =
        uniqueRoles.includes('cleaner') ||
        uniqueRoles.includes('volunteer') ||
        uniqueRoles.includes('waste_manager');
      const nextStations = isCleanerRole ? params.assigned_station_ids : [];
      const nextZones = isCleanerRole ? params.assigned_zones : [];

      if (targetRoleSnap.exists()) {
        tx.update(targetRoleRef, {
          roles: uniqueRoles,
          assigned_station_ids: nextStations,
          assigned_zones: nextZones,
          assigned_by: actor.uid,
          updated_at: serverTimestamp(),
        });
      } else if (uniqueRoles.length > 0) {
        tx.set(targetRoleRef, {
          uid: params.targetUid,
          roles: uniqueRoles,
          assigned_station_ids: nextStations,
          assigned_zones: nextZones,
          assigned_by: actor.uid,
          updated_at: serverTimestamp(),
        });
      }

      if (targetVolSnap.exists()) {
        const volData = targetVolSnap.data() as VolunteerProfile;
        if (!volData.is_demo_seed) {
          if (isCleanerRole) {
            tx.update(targetVolRef, {
              volunteer_status: 'approved',
              assigned_station_ids: nextStations,
              assigned_zones: nextZones,
              reviewed_by: actor.uid,
              reviewed_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            });
          } else if (volData.volunteer_status === 'approved') {
            tx.update(targetVolRef, {
              volunteer_status: 'suspended',
              assigned_station_ids: [],
              assigned_zones: [],
              reviewed_by: actor.uid,
              reviewed_at: serverTimestamp(),
              updated_at: serverTimestamp(),
            });
          }
        }
      } else if (isCleanerRole && targetUser && !targetUser.is_demo_seed) {
        tx.set(targetVolRef, {
          uid: params.targetUid,
          display_name: sanitizeText(targetUser.full_name || 'Cleaner', 100),
          email: sanitizeText(targetUser.email, 160),
          university_id: sanitizeText(targetUser.university_id || 'baust', 128),
          department: sanitizeText(targetUser.department || 'CSE', 80),
          ...(targetUser.student_id ? { student_id: sanitizeText(targetUser.student_id, 40) } : {}),
          ...(targetUser.phone ? { phone: sanitizeText(targetUser.phone, 32) } : {}),
          assigned_station_ids: nextStations,
          assigned_zones: nextZones,
          volunteer_status: 'approved',
          reviewed_by: actor.uid,
          reviewed_by_name: sanitizeText(actor.displayName || 'Super Admin', 100),
          reviewed_at: serverTimestamp(),
          is_deleted: false,
          is_demo_seed: false,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }

      return {
        targetCurrentRoles,
        previousStations,
        nextStations,
        isDemoUser: Boolean(targetUser?.is_demo_seed),
      };
    });

    if (!txResult.isDemoUser) {
      await syncVolunteerStationsMembership(
        params.targetUid,
        txResult.previousStations,
        txResult.nextStations
      );
      await syncStaffDirectory();
    }

    const prevPrimary = resolveSinglePrimaryOperationalRole(txResult.targetCurrentRoles);
    const nextPrimary = resolveSinglePrimaryOperationalRole(uniqueRoles);

    await recordAuditLog({
      action:
        nextPrimary === 'super_admin' || prevPrimary === 'super_admin'
          ? 'SUPER_ADMIN_PRIVILEGE_CHANGED'
          : nextPrimary === 'admin' || prevPrimary === 'admin'
          ? 'ADMIN_PRIVILEGE_CHANGED'
          : 'USER_ROLE_UPDATED',
      entityType: 'userRole',
      entityId: params.targetUid,
      targetUid: params.targetUid,
      relatedDocumentId: params.targetUid,
      oldValue: prevPrimary,
      newValue: nextPrimary,
      ...(cleanReason ? { reason: cleanReason } : {}),
      description: `Transitioned primary role from ${prevPrimary} to ${nextPrimary}${cleanReason ? ` (${cleanReason})` : ''}`,
      metadata: {
        old_role: prevPrimary,
        new_role: nextPrimary,
        roles: uniqueRoles.join(','),
      },
    });

    if (!txResult.isDemoUser) {
      const govType =
        nextPrimary === 'super_admin' || prevPrimary === 'super_admin'
          ? 'super_admin_privilege_changed'
          : nextPrimary === 'admin' || prevPrimary === 'admin'
          ? 'admin_privilege_changed'
          : 'role_changed';
      const targetPortal: 'participant' | 'cleaner' | 'admin' | 'public' =
        nextPrimary === 'super_admin' || nextPrimary === 'admin'
          ? 'admin'
          : nextPrimary === 'cleaner'
          ? 'cleaner'
          : nextPrimary === 'participant'
          ? 'participant'
          : 'public';
      void notifyGovernanceEvent({
        recipientUid: params.targetUid,
        type: govType,
        title: `Account Role Updated: ${nextPrimary.replace('_', ' ')}`,
        titleBn: `অ্যাকাউন্ট ভূমিকা পরিবর্তিত: ${nextPrimary}`,
        message: `Super Admin updated your primary operational role from "${prevPrimary}" to "${nextPrimary}". All prior history remains preserved.${cleanReason ? ` Note: ${cleanReason}` : ''}`,
        messageBn: `সুপার অ্যাডমিন আপনার প্রাথমিক ভূমিকা "${prevPrimary}" থেকে "${nextPrimary}"-এ পরিবর্তন করেছেন। আপনার পূর্বের সকল তথ্য সংরক্ষিত আছে।`,
        targetPortal,
        targetTab: 'overview',
        relatedId: params.targetUid,
        actorName: actor.displayName || 'Super Admin',
        actionNonce: String(Date.now()),
      });
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Super Admin') ||
        err.message.includes('own role') ||
        err.message.includes('bootstrapped') ||
        err.message.includes('Single Primary'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `userRoles/${params.targetUid}`);
  }
}

export async function saveSystemConfig(input: {
  platform_status: 'operational' | 'maintenance';
  points_per_kg: Record<WasteCategory, number>;
  rounding_mode: RoundingMode;
  active_dataset?: string;
  seed_version?: number;
  demo_seeded?: boolean;
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsSuperAdmin();

  const ref = doc(db, 'system', 'config');
  try {
    const existingSnap = await getDocs(query(collection(db, 'system'), limit(1)));
    const prev = existingSnap.docs.find((d) => d.id === 'config')?.data() as
      | SystemConfig
      | undefined;

    await setDoc(ref, {
      active_dataset: input.active_dataset ?? prev?.active_dataset ?? 'none',
      seed_version: input.seed_version ?? prev?.seed_version ?? 0,
      demo_seeded: input.demo_seeded ?? prev?.demo_seeded ?? false,
      platform_status: input.platform_status,
      points_per_kg: input.points_per_kg ?? prev?.points_per_kg ?? DEFAULT_POINTS_PER_KG,
      rounding_mode: input.rounding_mode,
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'SYSTEM_CONFIG_UPDATED',
      entityType: 'system',
      entityId: 'config',
      relatedDocumentId: 'global',
      oldValue: prev ? `${prev.platform_status}:${prev.rounding_mode}` : 'none',
      newValue: `${input.platform_status}:${input.rounding_mode}`,
      description: `Updated platform config (${input.platform_status}, rounding=${input.rounding_mode})`,
    });

    void notifySystemConfigChanged({
      platformStatus: input.platform_status,
      roundingMode: input.rounding_mode,
      actorName: actor.displayName || 'Super Admin',
      actionNonce: String(Date.now()),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system/config');
  }
}

export async function setUserAccountStatus(
  targetUid: string,
  nextStatus: Extract<AccountStatus, 'active' | 'suspended'>,
  targetEmail?: string,
  reason?: string
): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserNotSuspended();
  await assertCurrentUserIsSuperAdmin();

  if (targetUid === actor.uid) {
    throw new Error('You cannot suspend or alter your own account status.');
  }
  if (
    targetEmail &&
    targetEmail.trim().toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase() &&
    nextStatus === 'suspended'
  ) {
    throw new Error('The primary platform super admin account cannot be suspended.');
  }

  const cleanReason = sanitizeMultilineText(reason || '', 400);
  try {
    if (nextStatus === 'suspended') {
      const { activeSuperAdminUids } = await countActiveSuperAdmins();
      if (activeSuperAdminUids.has(targetUid) && activeSuperAdminUids.size <= 1) {
        throw new Error(
          'Cannot suspend the last active Super Admin account. Promote another verified Super Admin first.'
        );
      }
    }

    const userRef = doc(db, 'users', targetUid);
    const prevSnap = await getDoc(userRef);
    const prevStatus = prevSnap.exists()
      ? ((prevSnap.data() as UserProfile).account_status || 'active')
      : 'unknown';

    await updateDoc(userRef, {
      account_status: nextStatus,
      updated_at: serverTimestamp(),
    });

    await syncStaffDirectory();

    await recordAuditLog({
      action: nextStatus === 'suspended' ? 'USER_ACCOUNT_SUSPENDED' : 'USER_ACCOUNT_REACTIVATED',
      entityType: 'user',
      entityId: targetUid,
      targetUid,
      relatedDocumentId: targetUid,
      oldValue: prevStatus,
      newValue: nextStatus,
      ...(cleanReason ? { reason: cleanReason } : {}),
      description: `Updated user account_status to ${nextStatus}${cleanReason ? ` (${cleanReason})` : ''}`,
    });

    void notifyGovernanceEvent({
      recipientUid: targetUid,
      type: nextStatus === 'suspended' ? 'account_suspended' : 'account_reactivated',
      title:
        nextStatus === 'suspended'
          ? 'Account Access Suspended'
          : 'Account Access Reactivated',
      titleBn:
        nextStatus === 'suspended'
          ? 'অ্যাকাউন্ট সাময়িকভাবে স্থগিত হয়েছে'
          : 'অ্যাকাউন্ট পুনরায় সক্রিয় হয়েছে',
      message:
        nextStatus === 'suspended'
          ? `Your account was suspended by Super Admin.${cleanReason ? ` Reason: ${cleanReason}` : ''}`
          : `Your account has been reactivated by Super Admin.${cleanReason ? ` Note: ${cleanReason}` : ''}`,
      messageBn:
        nextStatus === 'suspended'
          ? `সুপার অ্যাডমিন আপনার অ্যাকাউন্ট স্থগিত করেছেন।${cleanReason ? ` কারণ: ${cleanReason}` : ''}`
          : `সুপার অ্যাডমিন আপনার অ্যাকাউন্ট পুনরায় সক্রিয় করেছেন।`,
      targetPortal: 'public',
      targetTab: 'overview',
      relatedId: targetUid,
      actorName: actor.displayName || 'Super Admin',
      actionNonce: String(Date.now()),
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('last active Super Admin')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function generateStationQrToken(
  stationId: string,
  stationCode: string,
  ttlHours: number = 24
): Promise<QrToken> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserNotSuspended();
  const tokenId = generateSafeDocId('qr');
  const expiresAt = Timestamp.fromMillis(Date.now() + Math.max(1, ttlHours) * 60 * 60 * 1000);
  try {
    const data = {
      station_id: stationId,
      station_code: stationCode,
      created_by: actor.uid,
      is_active: true,
      expires_at: expiresAt,
      created_at: serverTimestamp(),
    };
    await setDoc(doc(db, 'qrTokens', tokenId), data);
    await recordAuditLog({
      action: 'QR_TOKEN_CREATED',
      entityType: 'qrToken',
      entityId: tokenId,
      description: `Generated station QR token for ${stationCode} (valid ${ttlHours}h)`,
    });
    return { id: tokenId, ...data } as unknown as QrToken;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `qrTokens/${tokenId}`);
  }
}

export async function deactivateStationQrToken(tokenId: string): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserNotSuspended();
  try {
    await updateDoc(doc(db, 'qrTokens', tokenId), {
      is_active: false,
    });
    await recordAuditLog({
      action: 'QR_TOKEN_DEACTIVATED',
      entityType: 'qrToken',
      entityId: tokenId,
      description: `Deactivated station QR token ${tokenId}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `qrTokens/${tokenId}`);
  }
}
