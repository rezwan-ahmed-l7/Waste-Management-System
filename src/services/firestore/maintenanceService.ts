import {
  collection,
  doc,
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
  MaintenanceTask,
  MaintenanceTaskStatus,
  MaintenanceTaskType,
  TaskPriority,
} from '../../types/models';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import {
  assertCurrentUserIsAdmin,
  assertCurrentUserNotSuspended,
  recordAuditLog,
} from './baseService';
import {
  notifyAdminsOnMaintenanceCompleted,
  notifyCleanerOnMaintenanceAssigned,
} from './notificationsService';

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------
export function subscribeAllMaintenanceTasks(
  onData: (items: MaintenanceTask[]) => void
): Unsubscribe {
  const path = 'maintenanceTasks';
  const q = query(collection(db, path), orderBy('due_date', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as MaintenanceTask)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeMyMaintenanceTasks(
  cleanerUid: string,
  onData: (items: MaintenanceTask[]) => void
): Unsubscribe {
  const path = 'maintenanceTasks';
  const q = query(collection(db, path), where('assigned_cleaner_uid', '==', cleanerUid));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as MaintenanceTask)
        .sort((a, b) => (b.due_date || '').localeCompare(a.due_date || ''))
        .slice(0, 120);
      onData(sorted);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

// ---------------------------------------------------------------------------
// Admin: Create & Manage Maintenance Tasks (Tree Trimming Safety Gate)
// ---------------------------------------------------------------------------
export async function createMaintenanceTask(input: {
  title: string;
  task_type: MaintenanceTaskType;
  zone_id: string;
  area_id?: string | null;
  bin_id?: string | null;
  assigned_cleaner_uid?: string | null;
  assigned_cleaner_name?: string;
  due_date: string;
  priority: TaskPriority;
  instructions: string;
  requires_authorized_personnel: boolean;
  authorizedConfirmed?: boolean;
  requires_verification: boolean;
}): Promise<string> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  const needsAuthGate =
    input.requires_authorized_personnel || input.task_type === 'tree_trimming';
  const isBlockedPendingAuthorization = needsAuthGate && !input.authorizedConfirmed;

  const id = generateSafeDocId('maint');
  const status: MaintenanceTaskStatus = isBlockedPendingAuthorization
    ? 'requires_authorized_personnel'
    : input.assigned_cleaner_uid
    ? 'assigned'
    : 'scheduled';

  const cleanUid = isBlockedPendingAuthorization
    ? null
    : input.assigned_cleaner_uid || null;
  const cleanName =
    cleanUid && input.assigned_cleaner_name
      ? sanitizeText(input.assigned_cleaner_name, 100)
      : '';

  try {
    await setDoc(doc(db, 'maintenanceTasks', id), {
      title: sanitizeText(input.title, 160),
      task_type: input.task_type,
      zone_id: input.zone_id,
      area_id: input.area_id || null,
      bin_id: input.bin_id || null,
      assigned_cleaner_uid: cleanUid,
      ...(cleanName ? { assigned_cleaner_name: cleanName } : {}),
      due_date: input.due_date,
      priority: input.priority,
      instructions: sanitizeMultilineText(input.instructions, 600),
      requires_authorized_personnel: needsAuthGate,
      requires_verification: input.requires_verification,
      status,
      created_by: actor.uid,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    if (cleanUid) {
      void notifyCleanerOnMaintenanceAssigned({
        cleanerUid: cleanUid,
        taskId: id,
        title: input.title,
        zoneId: input.zone_id,
        dueDate: input.due_date,
        actorName: actor.displayName || 'Admin',
      });
    }

    await recordAuditLog({
      action: 'MAINTENANCE_TASK_CREATED',
      entityType: 'maintenanceTask',
      entityId: id,
      ...(cleanUid ? { targetUid: cleanUid } : {}),
      description: `Created maintenance task "${input.title}" (${input.task_type}, status=${status})`,
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `maintenanceTasks/${id}`);
  }
}

export async function updateMaintenanceTaskByCleaner(params: {
  task: MaintenanceTask;
  nextStatus: 'in_progress' | 'completed';
  completion_notes?: string;
  cleanerName: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Cleaner authentication required.');
  }
  await assertCurrentUserNotSuspended();

  const cleanNotes = params.completion_notes
    ? sanitizeMultilineText(params.completion_notes, 500)
    : '';
  if (params.nextStatus === 'completed' && cleanNotes.length < 3) {
    throw new Error('Provide completion notes (at least 3 characters).');
  }

  try {
    await updateDoc(doc(db, 'maintenanceTasks', params.task.id), {
      status: params.nextStatus,
      ...(cleanNotes ? { completion_notes: cleanNotes } : {}),
      ...(params.nextStatus === 'in_progress' ? { started_at: serverTimestamp() } : {}),
      ...(params.nextStatus === 'completed'
        ? { completed_by: user.uid, completed_at: serverTimestamp() }
        : {}),
      updated_at: serverTimestamp(),
    });

    if (params.nextStatus === 'completed') {
      void notifyAdminsOnMaintenanceCompleted({
        taskId: params.task.id,
        title: params.task.title,
        zoneId: params.task.zone_id,
        cleanerName: params.cleanerName,
        actionNonce: String(Date.now()),
      });
    }

    await recordAuditLog({
      action:
        params.nextStatus === 'completed'
          ? 'MAINTENANCE_TASK_COMPLETED'
          : 'MAINTENANCE_TASK_STARTED',
      entityType: 'maintenanceTask',
      entityId: params.task.id,
      description: `Cleaner marked maintenance task ${params.task.id} as ${params.nextStatus}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `maintenanceTasks/${params.task.id}`);
  }
}

export async function verifyOrUpdateMaintenanceTask(params: {
  taskId: string;
  status: MaintenanceTaskStatus;
  assigned_cleaner_uid?: string | null;
  assigned_cleaner_name?: string;
  requires_authorized_personnel?: boolean;
  verification_notes?: string;
  zone_id?: string;
  title?: string;
  due_date?: string;
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  const cleanNotes = params.verification_notes
    ? sanitizeMultilineText(params.verification_notes, 400)
    : '';

  try {
    await updateDoc(doc(db, 'maintenanceTasks', params.taskId), {
      status: params.status,
      ...(params.assigned_cleaner_uid !== undefined
        ? { assigned_cleaner_uid: params.assigned_cleaner_uid || null }
        : {}),
      ...(params.assigned_cleaner_name
        ? { assigned_cleaner_name: sanitizeText(params.assigned_cleaner_name, 100) }
        : {}),
      ...(typeof params.requires_authorized_personnel === 'boolean'
        ? { requires_authorized_personnel: params.requires_authorized_personnel }
        : {}),
      ...(cleanNotes ? { verification_notes: cleanNotes } : {}),
      ...(params.status === 'verified'
        ? { verified_by: actor.uid, verified_at: serverTimestamp() }
        : {}),
      updated_at: serverTimestamp(),
    });

    if (params.assigned_cleaner_uid && params.status === 'assigned' && params.title && params.zone_id) {
      void notifyCleanerOnMaintenanceAssigned({
        cleanerUid: params.assigned_cleaner_uid,
        taskId: params.taskId,
        title: params.title,
        zoneId: params.zone_id,
        dueDate: params.due_date || '',
        actorName: actor.displayName || 'Admin',
      });
    }

    await recordAuditLog({
      action: `MAINTENANCE_TASK_${params.status.toUpperCase()}`,
      entityType: 'maintenanceTask',
      entityId: params.taskId,
      ...(params.assigned_cleaner_uid ? { targetUid: params.assigned_cleaner_uid } : {}),
      description: `Admin updated maintenance task ${params.taskId} to ${params.status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `maintenanceTasks/${params.taskId}`);
  }
}
