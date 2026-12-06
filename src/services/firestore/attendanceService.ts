import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import { generateSafeDocId, sanitizeMultilineText, sanitizeText } from '../../schemas/validation';
import {
  AttendanceCorrectionEvent,
  AttendanceShiftType,
  AttendanceWindow,
  CampusAttendanceRecord,
  CampusAttendanceStatus,
  VolunteerProfile,
} from '../../types/models';
import { computeAttendanceSubmissionStatus } from '../../utils/campusOps';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import {
  assertCurrentUserIsAdmin,
  assertCurrentUserNotSuspended,
  recordAuditLog,
} from './baseService';
import {
  notifyCleanerOnAttendanceCorrected,
  notifyCleanersOnAttendanceWindow,
} from './notificationsService';

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------
export function subscribeAttendanceWindows(
  onData: (items: AttendanceWindow[]) => void
): Unsubscribe {
  const path = 'attendanceWindows';
  const q = query(collection(db, path), orderBy('date', 'desc'), limit(90));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AttendanceWindow)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAllAttendanceRecords(
  onData: (items: CampusAttendanceRecord[]) => void
): Unsubscribe {
  const path = 'attendanceRecords';
  const q = query(collection(db, path), orderBy('date', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CampusAttendanceRecord)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeMyAttendanceRecords(
  uid: string,
  onData: (items: CampusAttendanceRecord[]) => void
): Unsubscribe {
  const path = 'attendanceRecords';
  const q = query(collection(db, path), where('cleaner_uid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as CampusAttendanceRecord)
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
        .slice(0, 90);
      onData(sorted);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

// ---------------------------------------------------------------------------
// Admin: Attendance Window Lifecycle
// ---------------------------------------------------------------------------
async function getActiveApprovedCleanerUids(): Promise<string[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'volunteers'), where('volunteer_status', '==', 'approved'))
    );
    return snap.docs
      .map((d) => d.data() as VolunteerProfile)
      .filter((v) => !v.is_deleted && !v.is_demo_seed && v.uid)
      .map((v) => v.uid);
  } catch {
    return [];
  }
}

export async function saveAttendanceWindow(input: {
  id?: string;
  date: string;
  shift: AttendanceShiftType;
  title: string;
  title_bn?: string;
  opening_time: string;
  closing_time: string;
  late_threshold: string;
  applicable_zone_ids: string[];
  applicable_cleaner_uids: string[];
  status: 'scheduled' | 'open' | 'closed';
}): Promise<string> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  if (input.closing_time <= input.opening_time) {
    throw new Error('Closing time must be after opening time.');
  }
  if (input.late_threshold < input.opening_time || input.late_threshold > input.closing_time) {
    throw new Error('Late threshold must fall between opening time and closing time.');
  }

  const id = input.id || generateSafeDocId('win');
  const ref = doc(db, 'attendanceWindows', id);

  try {
    if (input.id) {
      await updateDoc(ref, {
        date: input.date,
        shift: input.shift,
        title: sanitizeText(input.title, 120),
        ...(input.title_bn ? { title_bn: sanitizeText(input.title_bn, 140) } : {}),
        opening_time: input.opening_time,
        closing_time: input.closing_time,
        late_threshold: input.late_threshold,
        applicable_zone_ids: input.applicable_zone_ids,
        applicable_cleaner_uids: input.applicable_cleaner_uids,
        status: input.status,
        ...(input.status === 'open' ? { opened_at: serverTimestamp() } : {}),
        ...(input.status === 'closed' ? { closed_at: serverTimestamp() } : {}),
        updated_by: actor.uid,
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        date: input.date,
        shift: input.shift,
        title: sanitizeText(input.title, 120),
        ...(input.title_bn ? { title_bn: sanitizeText(input.title_bn, 140) } : {}),
        opening_time: input.opening_time,
        closing_time: input.closing_time,
        late_threshold: input.late_threshold,
        applicable_zone_ids: input.applicable_zone_ids,
        applicable_cleaner_uids: input.applicable_cleaner_uids,
        status: input.status,
        ...(input.status === 'open' ? { opened_at: serverTimestamp() } : {}),
        created_by: actor.uid,
        updated_by: actor.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    if (input.status === 'open') {
      const targetUids =
        input.applicable_cleaner_uids.length > 0
          ? input.applicable_cleaner_uids
          : await getActiveApprovedCleanerUids();
      if (targetUids.length > 0) {
        void notifyCleanersOnAttendanceWindow({
          windowId: id,
          windowTitle: input.title,
          date: input.date,
          action: 'opened',
          cleanerUids: targetUids,
          actorName: actor.displayName || 'Admin',
          actionNonce: String(Date.now()),
        });
      }
    }

    await recordAuditLog({
      action: input.id ? 'ATTENDANCE_WINDOW_UPDATED' : 'ATTENDANCE_WINDOW_CREATED',
      entityType: 'attendanceWindow',
      entityId: id,
      description: `${input.id ? 'Updated' : 'Created'} attendance window "${input.title}" (${input.date} ${input.opening_time}-${input.closing_time}, status=${input.status})`,
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `attendanceWindows/${id}`);
  }
}

export async function openAttendanceWindow(windowItem: AttendanceWindow): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  try {
    await updateDoc(doc(db, 'attendanceWindows', windowItem.id), {
      status: 'open',
      opened_at: serverTimestamp(),
      updated_by: actor.uid,
      updated_at: serverTimestamp(),
    });

    const targetUids =
      windowItem.applicable_cleaner_uids.length > 0
        ? windowItem.applicable_cleaner_uids
        : await getActiveApprovedCleanerUids();
    if (targetUids.length > 0) {
      void notifyCleanersOnAttendanceWindow({
        windowId: windowItem.id,
        windowTitle: windowItem.title,
        date: windowItem.date,
        action: 'opened',
        cleanerUids: targetUids,
        actorName: actor.displayName || 'Admin',
        actionNonce: String(Date.now()),
      });
    }

    await recordAuditLog({
      action: 'ATTENDANCE_WINDOW_OPENED',
      entityType: 'attendanceWindow',
      entityId: windowItem.id,
      description: `Opened attendance window "${windowItem.title}" (${windowItem.date})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attendanceWindows/${windowItem.id}`);
  }
}

export async function closeAttendanceWindow(windowItem: AttendanceWindow): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  try {
    await updateDoc(doc(db, 'attendanceWindows', windowItem.id), {
      status: 'closed',
      closed_at: serverTimestamp(),
      updated_by: actor.uid,
      updated_at: serverTimestamp(),
    });

    const targetUids =
      windowItem.applicable_cleaner_uids.length > 0
        ? windowItem.applicable_cleaner_uids
        : await getActiveApprovedCleanerUids();
    if (targetUids.length > 0) {
      void notifyCleanersOnAttendanceWindow({
        windowId: windowItem.id,
        windowTitle: windowItem.title,
        date: windowItem.date,
        action: 'closed',
        cleanerUids: targetUids,
        actorName: actor.displayName || 'Admin',
        actionNonce: String(Date.now()),
      });
    }

    await recordAuditLog({
      action: 'ATTENDANCE_WINDOW_CLOSED',
      entityType: 'attendanceWindow',
      entityId: windowItem.id,
      description: `Closed attendance window "${windowItem.title}" (${windowItem.date})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `attendanceWindows/${windowItem.id}`);
  }
}

// ---------------------------------------------------------------------------
// Cleaner: Window-Based Attendance Submission (Deterministic doc ID)
// ---------------------------------------------------------------------------
export async function submitCleanerAttendance(params: {
  windowItem: AttendanceWindow;
  cleanerName: string;
  zoneId?: string;
  notes?: string;
}): Promise<{ recordId: string; status: 'present' | 'late' }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Cleaner authentication required.');
  }
  await assertCurrentUserNotSuspended();

  const evalStatus = computeAttendanceSubmissionStatus(params.windowItem, new Date());
  if (evalStatus === 'before_open') {
    throw new Error(
      `Attendance window opens at ${params.windowItem.opening_time}. Early submission is not allowed.`
    );
  }
  if (evalStatus === 'closed') {
    throw new Error('This attendance window is closed. Contact Admin for attendance assistance.');
  }

  const recordId = `att_${params.windowItem.id}_${user.uid}`;
  const ref = doc(db, 'attendanceRecords', recordId);

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      throw new Error('Attendance has already been submitted for this window.');
    }

    const cleanNotes = params.notes ? sanitizeMultilineText(params.notes, 300) : '';
    await setDoc(ref, {
      cleaner_uid: user.uid,
      cleaner_name: sanitizeText(params.cleanerName || user.displayName || 'Cleaner', 100),
      window_id: params.windowItem.id,
      date: params.windowItem.date,
      shift: params.windowItem.shift,
      ...(params.zoneId ? { zone_id: params.zoneId } : {}),
      status: evalStatus,
      submitted_at: serverTimestamp(),
      ...(cleanNotes ? { notes: cleanNotes } : {}),
      correction_history: [],
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    await recordAuditLog({
      action: 'CLEANER_ATTENDANCE_SUBMITTED',
      entityType: 'attendanceRecord',
      entityId: recordId,
      newValue: evalStatus,
      description: `Submitted attendance (${evalStatus}) for window ${params.windowItem.title} (${params.windowItem.date})`,
    });

    return { recordId, status: evalStatus };
  } catch (err) {
    if (err instanceof Error && err.message.includes('already been submitted')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, `attendanceRecords/${recordId}`);
  }
}

// ---------------------------------------------------------------------------
// Admin: Attendance Correction (Mandatory Reason + Audit History)
// ---------------------------------------------------------------------------
export async function correctAttendanceRecord(params: {
  windowItem: AttendanceWindow;
  cleanerUid: string;
  cleanerName: string;
  existingRecord?: CampusAttendanceRecord | null;
  nextStatus: CampusAttendanceStatus;
  reason: string;
}): Promise<string> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  const cleanReason = sanitizeMultilineText(params.reason, 400);
  if (cleanReason.length < 3) {
    throw new Error('A correction reason (at least 3 characters) is required.');
  }

  const recordId = params.existingRecord?.id || `att_${params.windowItem.id}_${params.cleanerUid}`;
  const ref = doc(db, 'attendanceRecords', recordId);
  const previousStatus: CampusAttendanceStatus = params.existingRecord?.status || 'pending';
  const prevHistory = Array.isArray(params.existingRecord?.correction_history)
    ? params.existingRecord!.correction_history
    : [];

  const correctionEvent: AttendanceCorrectionEvent = {
    previous_status: previousStatus,
    next_status: params.nextStatus,
    corrected_by: actor.uid,
    corrected_by_name: sanitizeText(actor.displayName || 'Admin', 100),
    reason: cleanReason,
    timestamp_iso: new Date().toISOString(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        status: params.nextStatus,
        corrected_by: actor.uid,
        correction_reason: cleanReason,
        correction_history: [...prevHistory.slice(-24), correctionEvent],
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        cleaner_uid: params.cleanerUid,
        cleaner_name: sanitizeText(params.cleanerName || 'Cleaner', 100),
        window_id: params.windowItem.id,
        date: params.windowItem.date,
        shift: params.windowItem.shift,
        status: params.nextStatus,
        corrected_by: actor.uid,
        correction_reason: cleanReason,
        correction_history: [correctionEvent],
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    void notifyCleanerOnAttendanceCorrected({
      cleanerUid: params.cleanerUid,
      recordId,
      date: params.windowItem.date,
      nextStatus: params.nextStatus,
      reason: cleanReason,
      actorName: actor.displayName || 'Admin',
      actionNonce: String(Date.now()),
    });

    await recordAuditLog({
      action: 'ATTENDANCE_RECORD_CORRECTED',
      entityType: 'attendanceRecord',
      entityId: recordId,
      targetUid: params.cleanerUid,
      oldValue: previousStatus,
      newValue: params.nextStatus,
      reason: cleanReason,
      description: `Admin updated attendance for ${params.cleanerName} on ${params.windowItem.date} from ${previousStatus} to ${params.nextStatus} (${cleanReason})`,
    });

    return recordId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `attendanceRecords/${recordId}`);
  }
}
