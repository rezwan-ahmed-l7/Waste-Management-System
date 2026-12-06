import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { generateSafeDocId, sanitizeMultilineText, sanitizeText } from '../../schemas/validation';
import { AssignmentType, CleanerAssignment } from '../../types/models';
import { formatLocalDateYmd, isAssignmentActiveOnDate } from '../../utils/campusOps';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import { assertCurrentUserIsAdmin, recordAuditLog } from './baseService';

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------
export function subscribeCleanerAssignments(
  onData: (items: CleanerAssignment[]) => void
): Unsubscribe {
  const path = 'cleanerAssignments';
  const q = query(collection(db, path), orderBy('created_at', 'desc'));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CleanerAssignment)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeMyCleanerAssignments(
  uid: string,
  onData: (items: CleanerAssignment[]) => void
): Unsubscribe {
  const path = 'cleanerAssignments';
  const q = query(collection(db, path), where('cleaner_uid', '==', uid));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CleanerAssignment)),
    (err) => {
      console.warn('My cleaner assignments note:', err.message);
      onData([]);
    }
  );
}

// ---------------------------------------------------------------------------
// Sync non-PII routing UIDs on zones, floors & areas for participant issue routing
// ---------------------------------------------------------------------------
export async function syncLocationRoutingMemberships(): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) return;

  const today = formatLocalDateYmd();
  const [assignSnap, zonesSnap, floorsSnap, areasSnap] = await Promise.all([
    getDocs(collection(db, 'cleanerAssignments')),
    getDocs(collection(db, 'zones')),
    getDocs(collection(db, 'floors')),
    getDocs(collection(db, 'areas')),
  ]);

  const activeAssignments = assignSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as CleanerAssignment)
    .filter(
      (a) =>
        isAssignmentActiveOnDate(a, today) &&
        a.assignment_type !== 'collection_verification_duty' &&
        Boolean(a.cleaner_uid)
    );

  const zoneUids = new Map<string, Set<string>>();
  const floorUids = new Map<string, Set<string>>();
  const areaUids = new Map<string, Set<string>>();

  activeAssignments.forEach((a) => {
    if (!a.cleaner_uid) return;
    if (!zoneUids.has(a.zone_id)) zoneUids.set(a.zone_id, new Set());
    zoneUids.get(a.zone_id)!.add(a.cleaner_uid);

    a.floor_ids.forEach((fid) => {
      if (!floorUids.has(fid)) floorUids.set(fid, new Set());
      floorUids.get(fid)!.add(a.cleaner_uid!);
    });

    a.area_ids.forEach((aid) => {
      if (!areaUids.has(aid)) areaUids.set(aid, new Set());
      areaUids.get(aid)!.add(a.cleaner_uid!);
    });
  });

  const batch = writeBatch(db);
  let updates = 0;

  zonesSnap.docs.forEach((d) => {
    const next = Array.from(zoneUids.get(d.id) || []);
    const prev = (d.data().assigned_cleaner_uids as string[]) || [];
    if (JSON.stringify(prev.slice().sort()) !== JSON.stringify(next.slice().sort())) {
      batch.update(d.ref, {
        assigned_cleaner_uids: next,
        updated_by: actor.uid,
        updated_at: serverTimestamp(),
      });
      updates += 1;
    }
  });

  floorsSnap.docs.forEach((d) => {
    const next = Array.from(floorUids.get(d.id) || []);
    const prev = (d.data().assigned_cleaner_uids as string[]) || [];
    if (JSON.stringify(prev.slice().sort()) !== JSON.stringify(next.slice().sort())) {
      batch.update(d.ref, {
        assigned_cleaner_uids: next,
        updated_by: actor.uid,
        updated_at: serverTimestamp(),
      });
      updates += 1;
    }
  });

  areasSnap.docs.forEach((d) => {
    const next = Array.from(areaUids.get(d.id) || []);
    const prev = (d.data().assigned_cleaner_uids as string[]) || [];
    if (JSON.stringify(prev.slice().sort()) !== JSON.stringify(next.slice().sort())) {
      batch.update(d.ref, {
        assigned_cleaner_uids: next,
        updated_by: actor.uid,
        updated_at: serverTimestamp(),
      });
      updates += 1;
    }
  });

  if (updates > 0) {
    await batch.commit();
  }
}

// ---------------------------------------------------------------------------
// Mutations: Create / Update / Reassign / Deactivate Cleaner Assignments
// ---------------------------------------------------------------------------
export async function upsertCleanerAssignment(input: {
  id?: string;
  slot_label?: string;
  cleaner_uid: string | null;
  cleaner_name_snapshot?: string;
  zone_id: string;
  building_id?: string | null;
  floor_ids: string[];
  area_ids: string[];
  assignment_type: AssignmentType;
  collection_verification_duty: boolean;
  active: boolean;
  start_date: string;
  end_date?: string | null;
  notes?: string;
}): Promise<string> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  if (!input.zone_id) throw new Error('Campus zone is required.');
  if (input.end_date && input.end_date < input.start_date) {
    throw new Error('Assignment end date cannot be earlier than start date.');
  }

  const id = input.id || generateSafeDocId('assign');
  const ref = doc(db, 'cleanerAssignments', id);
  const cleanNotes = input.notes ? sanitizeMultilineText(input.notes, 300) : '';
  const cleanLabel = input.slot_label ? sanitizeText(input.slot_label, 140) : '';
  const cleanName = input.cleaner_name_snapshot
    ? sanitizeText(input.cleaner_name_snapshot, 100)
    : '';

  try {
    if (input.id) {
      await updateDoc(ref, {
        ...(cleanLabel ? { slot_label: cleanLabel } : {}),
        cleaner_uid: input.cleaner_uid || null,
        ...(cleanName ? { cleaner_name_snapshot: cleanName } : {}),
        zone_id: input.zone_id,
        building_id: input.building_id || null,
        floor_ids: input.floor_ids,
        area_ids: input.area_ids,
        assignment_type: input.assignment_type,
        collection_verification_duty: input.collection_verification_duty,
        active: input.active,
        start_date: input.start_date,
        end_date: input.end_date || null,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        updated_by: actor.uid,
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...(cleanLabel ? { slot_label: cleanLabel } : {}),
        cleaner_uid: input.cleaner_uid || null,
        ...(cleanName ? { cleaner_name_snapshot: cleanName } : {}),
        zone_id: input.zone_id,
        building_id: input.building_id || null,
        floor_ids: input.floor_ids,
        area_ids: input.area_ids,
        assignment_type: input.assignment_type,
        collection_verification_duty: input.collection_verification_duty,
        active: input.active,
        start_date: input.start_date,
        end_date: input.end_date || null,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        created_by: actor.uid,
        updated_by: actor.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    await syncLocationRoutingMemberships().catch((e) => {
      console.warn('Location routing sync note:', e);
    });

    await recordAuditLog({
      action: input.id ? 'CLEANER_ASSIGNMENT_UPDATED' : 'CLEANER_ASSIGNMENT_CREATED',
      entityType: 'cleanerAssignment',
      entityId: id,
      ...(input.cleaner_uid ? { targetUid: input.cleaner_uid } : {}),
      description: `${input.id ? 'Updated' : 'Created'} cleaner assignment (${input.assignment_type}) in ${input.zone_id}${cleanName ? ` for ${cleanName}` : ''}`,
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `cleanerAssignments/${id}`);
  }
}

export async function deactivateCleanerAssignment(
  assignmentId: string,
  reason?: string
): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  try {
    await updateDoc(doc(db, 'cleanerAssignments', assignmentId), {
      active: false,
      end_date: formatLocalDateYmd(),
      ...(reason ? { notes: sanitizeMultilineText(reason, 300) } : {}),
      updated_by: actor.uid,
      updated_at: serverTimestamp(),
    });

    await syncLocationRoutingMemberships().catch(() => {});

    await recordAuditLog({
      action: 'CLEANER_ASSIGNMENT_DEACTIVATED',
      entityType: 'cleanerAssignment',
      entityId: assignmentId,
      ...(reason ? { reason: sanitizeMultilineText(reason, 300) } : {}),
      description: `Deactivated cleaner assignment ${assignmentId}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cleanerAssignments/${assignmentId}`);
  }
}
