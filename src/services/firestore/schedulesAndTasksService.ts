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
  writeBatch,
} from 'firebase/firestore';
import { generateSafeDocId, sanitizeMultilineText, sanitizeText } from '../../schemas/validation';
import {
  CampusFloor,
  CampusZone,
  CleanerAssignment,
  CleaningSchedule,
  CleaningTask,
  CleaningTaskCategory,
  Dustbin,
  ScheduleRoundType,
  TaskChecklistItem,
  TaskPriority,
} from '../../types/models';
import {
  buildDeterministicDailyTaskId,
  buildRoundChecklistItems,
  formatLocalDateYmd,
  isAssignmentActiveOnDate,
  scheduleToTaskCategory,
} from '../../utils/campusOps';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import {
  assertCurrentUserIsAdmin,
  assertCurrentUserNotSuspended,
  recordAuditLog,
} from './baseService';
import {
  notifyCleanerOnTaskDecision,
  notifyCleanersOnTaskAssigned,
} from './notificationsService';

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------
export function subscribeCleaningSchedules(
  onData: (items: CleaningSchedule[]) => void
): Unsubscribe {
  const path = 'cleaningSchedules';
  const q = query(collection(db, path), orderBy('start_time', 'asc'));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CleaningSchedule)),
    (err) => {
      console.warn('Cleaning schedules listener note:', err.message);
      onData([]);
    }
  );
}

export function subscribeAllCleaningTasks(
  onData: (items: CleaningTask[]) => void
): Unsubscribe {
  const path = 'cleaningTasks';
  const q = query(collection(db, path), orderBy('task_date', 'desc'), limit(300));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CleaningTask)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeMyCleaningTasks(
  uid: string,
  onData: (items: CleaningTask[]) => void
): Unsubscribe {
  const path = 'cleaningTasks';
  const q = query(collection(db, path), where('assigned_cleaner_uid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as CleaningTask)
        .sort((a, b) => (b.task_date || '').localeCompare(a.task_date || ''))
        .slice(0, 150);
      onData(sorted);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

// ---------------------------------------------------------------------------
// Schedules CRUD (Admin)
// ---------------------------------------------------------------------------
export async function saveCleaningSchedule(input: {
  id?: string;
  code: string;
  name: string;
  name_bn?: string;
  round_type: ScheduleRoundType;
  description: string;
  description_bn?: string;
  start_time: string;
  due_time: string;
  includes_floor_sweeping: boolean;
  checklist_templates: string[];
  checklist_templates_bn?: string[];
  applicable_zone_ids: string[];
  days_of_week: number[];
  start_date?: string | null;
  end_date?: string | null;
  requires_verification: boolean;
  active: boolean;
}): Promise<string> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  const id = input.id || generateSafeDocId('sched');
  const ref = doc(db, 'cleaningSchedules', id);
  const cleanTemplates = input.checklist_templates
    .map((s) => sanitizeText(s, 180))
    .filter(Boolean);
  const cleanTemplatesBn = (input.checklist_templates_bn || [])
    .map((s) => sanitizeText(s, 200))
    .filter(Boolean);

  try {
    if (input.id) {
      await updateDoc(ref, {
        code: sanitizeText(input.code, 40),
        name: sanitizeText(input.name, 120),
        ...(input.name_bn ? { name_bn: sanitizeText(input.name_bn, 140) } : {}),
        round_type: input.round_type,
        description: sanitizeMultilineText(input.description, 400),
        ...(input.description_bn
          ? { description_bn: sanitizeMultilineText(input.description_bn, 440) }
          : {}),
        start_time: input.start_time,
        due_time: input.due_time,
        includes_floor_sweeping: input.includes_floor_sweeping,
        checklist_templates: cleanTemplates,
        checklist_templates_bn: cleanTemplatesBn,
        applicable_zone_ids: input.applicable_zone_ids,
        days_of_week: input.days_of_week,
        start_date: input.start_date || null,
        end_date: input.end_date || null,
        requires_verification: input.requires_verification,
        active: input.active,
        updated_by: actor.uid,
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        code: sanitizeText(input.code, 40),
        name: sanitizeText(input.name, 120),
        ...(input.name_bn ? { name_bn: sanitizeText(input.name_bn, 140) } : {}),
        round_type: input.round_type,
        description: sanitizeMultilineText(input.description, 400),
        ...(input.description_bn
          ? { description_bn: sanitizeMultilineText(input.description_bn, 440) }
          : {}),
        start_time: input.start_time,
        due_time: input.due_time,
        includes_floor_sweeping: input.includes_floor_sweeping,
        checklist_templates: cleanTemplates,
        checklist_templates_bn: cleanTemplatesBn,
        applicable_zone_ids: input.applicable_zone_ids,
        days_of_week: input.days_of_week,
        start_date: input.start_date || null,
        end_date: input.end_date || null,
        requires_verification: input.requires_verification,
        active: input.active,
        created_by: actor.uid,
        updated_by: actor.uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }

    await recordAuditLog({
      action: input.id ? 'CLEANING_SCHEDULE_UPDATED' : 'CLEANING_SCHEDULE_CREATED',
      entityType: 'cleaningSchedule',
      entityId: id,
      description: `${input.id ? 'Updated' : 'Created'} cleaning schedule ${input.name} (${input.start_time}-${input.due_time})`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `cleaningSchedules/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Idempotent Daily Task Generator (Morning / Midday / Afternoon / Custom)
// ---------------------------------------------------------------------------
export interface DailyTaskGenerationResult {
  date: string;
  generated: number;
  skippedDuplicates: number;
  unassignedSlotsSkipped: number;
  generatedTaskIds: string[];
}

export async function generateDailyTasks(input: {
  date?: string;
  scheduleIds?: string[];
  zoneIds?: string[];
  normalTasksRequireVerification?: boolean;
}): Promise<DailyTaskGenerationResult> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  const targetDate = input.date || formatLocalDateYmd();
  const parsedDate = new Date(`${targetDate}T12:00:00`);
  const dayOfWeek = Number.isNaN(parsedDate.getTime()) ? new Date().getDay() : parsedDate.getDay();

  try {
    const [schedSnap, assignSnap, zonesSnap, floorsSnap, binsSnap] = await Promise.all([
      getDocs(collection(db, 'cleaningSchedules')),
      getDocs(collection(db, 'cleanerAssignments')),
      getDocs(collection(db, 'zones')),
      getDocs(collection(db, 'floors')),
      getDocs(collection(db, 'dustbins')),
    ]);

    const schedules = schedSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as CleaningSchedule)
      .filter((s) => s.active)
      .filter((s) => !input.scheduleIds || input.scheduleIds.includes(s.id))
      .filter((s) => !s.start_date || targetDate >= s.start_date)
      .filter((s) => !s.end_date || targetDate <= s.end_date)
      .filter((s) => s.days_of_week.length === 0 || s.days_of_week.includes(dayOfWeek));

    const zones = new Map<string, CampusZone>();
    zonesSnap.docs.forEach((d) => zones.set(d.id, { id: d.id, ...d.data() } as CampusZone));

    const floors = new Map<string, CampusFloor>();
    floorsSnap.docs.forEach((d) => floors.set(d.id, { id: d.id, ...d.data() } as CampusFloor));

    const allBins = binsSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Dustbin);

    const assignments = assignSnap.docs.map(
      (d) => ({ id: d.id, ...d.data() }) as CleanerAssignment
    );

    const activeDutyAssignments = assignments.filter(
      (a) =>
        isAssignmentActiveOnDate(a, targetDate) &&
        a.assignment_type !== 'collection_verification_duty'
    );

    const unassignedSlotsCount = assignments.filter(
      (a) => a.active && !a.cleaner_uid && a.assignment_type !== 'collection_verification_duty'
    ).length;

    const candidates: Array<{
      id: string;
      data: Record<string, unknown>;
      notify: {
        cleanerUid: string;
        taskId: string;
        taskTitle: string;
        zoneId: string;
        taskDate: string;
      };
    }> = [];

    for (const sched of schedules) {
      const targetAssignments = activeDutyAssignments.filter(
        (a) =>
          (sched.applicable_zone_ids.length === 0 ||
            sched.applicable_zone_ids.includes(a.zone_id)) &&
          (!input.zoneIds || input.zoneIds.length === 0 || input.zoneIds.includes(a.zone_id))
      );

      for (const assign of targetAssignments) {
        if (!assign.cleaner_uid) continue;
        const zone = zones.get(assign.zone_id);
        if (!zone || !zone.active) continue;

        const scopedBins = allBins.filter((b) => {
          if (!b.active || b.status === 'inactive') return false;
          if (b.zone_id !== assign.zone_id) return false;
          if (assign.floor_ids.length > 0) {
            return Boolean(b.floor_id && assign.floor_ids.includes(b.floor_id));
          }
          if (assign.area_ids.length > 0) {
            return !b.area_id || assign.area_ids.includes(b.area_id);
          }
          return true;
        });

        const floorLabels = assign.floor_ids
          .map((fid) => floors.get(fid)?.floor_code || fid)
          .join('/');
        const scopeKey =
          assign.floor_ids.length > 0 ? assign.floor_ids.join('_') : assign.zone_id;
        const taskId = buildDeterministicDailyTaskId(
          targetDate,
          sched.id,
          scopeKey,
          assign.cleaner_uid
        );

        const scopeSummary = floorLabels ? `${zone.zone_code} (${floorLabels})` : zone.name;
        const taskTitle = `${sched.name} — ${scopeSummary}`;
        const taskTitleBn = `${sched.name_bn || sched.name} — ${zone.name_bn || zone.name}`;

        const checklist = buildRoundChecklistItems(sched, scopedBins);

        candidates.push({
          id: taskId,
          data: {
            title: sanitizeText(taskTitle, 160),
            title_bn: sanitizeText(taskTitleBn, 180),
            description: sanitizeMultilineText(sched.description || taskTitle, 500),
            task_category: scheduleToTaskCategory(sched.round_type),
            round_type: sched.round_type,
            includes_floor_sweeping: sched.includes_floor_sweeping,
            zone_id: assign.zone_id,
            building_id: assign.building_id || null,
            floor_ids: assign.floor_ids,
            area_ids: assign.area_ids,
            bin_ids: scopedBins.map((b) => b.id).slice(0, 40),
            assigned_cleaner_uid: assign.cleaner_uid,
            assigned_cleaner_name: sanitizeText(assign.cleaner_name_snapshot || 'Cleaner', 100),
            schedule_id: sched.id,
            task_date: targetDate,
            start_time: sched.start_time,
            due_time: sched.due_time,
            priority: sched.round_type === 'morning' ? 'high' : 'medium',
            status: 'assigned',
            requires_verification:
              typeof input.normalTasksRequireVerification === 'boolean'
                ? input.normalTasksRequireVerification
                : Boolean(sched.requires_verification),
            checklist,
            created_by: actor.uid,
            created_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          },
          notify: {
            cleanerUid: assign.cleaner_uid,
            taskId,
            taskTitle,
            zoneId: assign.zone_id,
            taskDate: targetDate,
          },
        });
      }
    }

    const existingSnaps = await Promise.all(
      candidates.map((c) => getDoc(doc(db, 'cleaningTasks', c.id)))
    );

    const toCreate = candidates.filter((_, idx) => !existingSnaps[idx].exists());
    const skippedDuplicates = candidates.length - toCreate.length;

    const generatedTaskIds: string[] = [];
    for (let start = 0; start < toCreate.length; start += 300) {
      const slice = toCreate.slice(start, start + 300);
      const batch = writeBatch(db);
      slice.forEach((item) => {
        batch.set(doc(db, 'cleaningTasks', item.id), item.data);
        generatedTaskIds.push(item.id);
      });
      await batch.commit();
    }

    if (toCreate.length > 0) {
      void notifyCleanersOnTaskAssigned({
        items: toCreate.map((c) => c.notify),
        actorName: actor.displayName || 'Admin',
      });
    }

    await recordAuditLog({
      action: 'DAILY_CLEANING_TASKS_GENERATED',
      entityType: 'cleaningTask',
      entityId: targetDate,
      description: `Generated ${toCreate.length} daily cleaning tasks for ${targetDate} (${skippedDuplicates} duplicate tasks skipped, ${unassignedSlotsCount} unassigned slots skipped)`,
      metadata: {
        date: targetDate,
        generated: toCreate.length,
        skippedDuplicates,
        unassignedSlotsSkipped: unassignedSlotsCount,
      },
    });

    return {
      date: targetDate,
      generated: toCreate.length,
      skippedDuplicates,
      unassignedSlotsSkipped: unassignedSlotsCount,
      generatedTaskIds,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'cleaningTasks');
  }
}

// ---------------------------------------------------------------------------
// Custom Task Creation, Reassignment, Cleaner Execution & Verification
// ---------------------------------------------------------------------------
export async function createCustomCleaningTask(input: {
  title: string;
  title_bn?: string;
  description: string;
  task_category: CleaningTaskCategory;
  includes_floor_sweeping: boolean;
  zone_id: string;
  building_id?: string | null;
  floor_ids: string[];
  area_ids: string[];
  bin_ids: string[];
  assigned_cleaner_uid: string;
  assigned_cleaner_name?: string;
  task_date: string;
  start_time: string;
  due_time: string;
  priority: TaskPriority;
  requires_verification: boolean;
  checklistLabels?: string[];
}): Promise<string> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  const id = generateSafeDocId('task');
  const checklist: TaskChecklistItem[] = (input.checklistLabels || [])
    .map((l) => sanitizeText(l, 180))
    .filter(Boolean)
    .map((label, idx) => ({
      id: `step_${idx + 1}`,
      label,
      completed: false,
    }));

  try {
    await setDoc(doc(db, 'cleaningTasks', id), {
      title: sanitizeText(input.title, 160),
      ...(input.title_bn ? { title_bn: sanitizeText(input.title_bn, 180) } : {}),
      description: sanitizeMultilineText(input.description, 500),
      task_category: input.task_category,
      round_type: 'custom',
      includes_floor_sweeping: input.includes_floor_sweeping,
      zone_id: input.zone_id,
      building_id: input.building_id || null,
      floor_ids: input.floor_ids,
      area_ids: input.area_ids,
      bin_ids: input.bin_ids.slice(0, 40),
      assigned_cleaner_uid: input.assigned_cleaner_uid,
      ...(input.assigned_cleaner_name
        ? { assigned_cleaner_name: sanitizeText(input.assigned_cleaner_name, 100) }
        : {}),
      schedule_id: null,
      task_date: input.task_date,
      start_time: input.start_time,
      due_time: input.due_time,
      priority: input.priority,
      status: 'assigned',
      requires_verification: input.requires_verification,
      checklist,
      created_by: actor.uid,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    void notifyCleanersOnTaskAssigned({
      items: [
        {
          cleanerUid: input.assigned_cleaner_uid,
          taskId: id,
          taskTitle: input.title,
          zoneId: input.zone_id,
          taskDate: input.task_date,
        },
      ],
      actorName: actor.displayName || 'Admin',
    });

    await recordAuditLog({
      action: 'CLEANING_TASK_CREATED',
      entityType: 'cleaningTask',
      entityId: id,
      targetUid: input.assigned_cleaner_uid,
      description: `Created custom cleaning task "${input.title}" for ${input.task_date}`,
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `cleaningTasks/${id}`);
  }
}

export async function startCleaningTask(taskId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Verified Cleaner login required.');
  await assertCurrentUserNotSuspended();

  try {
    await updateDoc(doc(db, 'cleaningTasks', taskId), {
      status: 'in_progress',
      started_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cleaningTasks/${taskId}`);
  }
}

export async function updateCleaningTaskChecklist(
  taskId: string,
  checklist: TaskChecklistItem[],
  nextStatus?: 'in_progress' | 'assigned'
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Verified Cleaner login required.');
  await assertCurrentUserNotSuspended();

  try {
    await updateDoc(doc(db, 'cleaningTasks', taskId), {
      checklist,
      status: nextStatus || 'in_progress',
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cleaningTasks/${taskId}`);
  }
}

export async function completeCleaningTask(params: {
  taskId: string;
  checklist: TaskChecklistItem[];
  completion_notes?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Verified Cleaner login required.');
  await assertCurrentUserNotSuspended();

  try {
    const cleanNotes = params.completion_notes
      ? sanitizeMultilineText(params.completion_notes, 500)
      : '';
    await updateDoc(doc(db, 'cleaningTasks', params.taskId), {
      status: 'completed',
      checklist: params.checklist,
      ...(cleanNotes ? { completion_notes: cleanNotes } : {}),
      completed_by: user.uid,
      completed_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    await recordAuditLog({
      action: 'CLEANING_TASK_COMPLETED',
      entityType: 'cleaningTask',
      entityId: params.taskId,
      description: `Cleaner marked task ${params.taskId} completed`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cleaningTasks/${params.taskId}`);
  }
}

export async function reassignCleaningTask(params: {
  taskId: string;
  taskTitle: string;
  zoneId: string;
  taskDate: string;
  nextCleanerUid: string;
  nextCleanerName: string;
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  try {
    await updateDoc(doc(db, 'cleaningTasks', params.taskId), {
      assigned_cleaner_uid: params.nextCleanerUid,
      assigned_cleaner_name: sanitizeText(params.nextCleanerName, 100),
      status: 'assigned',
      updated_at: serverTimestamp(),
    });

    void notifyCleanersOnTaskAssigned({
      items: [
        {
          cleanerUid: params.nextCleanerUid,
          taskId: params.taskId,
          taskTitle: params.taskTitle,
          zoneId: params.zoneId,
          taskDate: params.taskDate,
        },
      ],
      actorName: actor.displayName || 'Admin',
    });

    await recordAuditLog({
      action: 'CLEANING_TASK_REASSIGNED',
      entityType: 'cleaningTask',
      entityId: params.taskId,
      targetUid: params.nextCleanerUid,
      description: `Reassigned task ${params.taskId} to ${params.nextCleanerName}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cleaningTasks/${params.taskId}`);
  }
}

export async function verifyOrRejectCleaningTask(params: {
  taskId: string;
  taskTitle: string;
  zoneId: string;
  cleanerUid: string;
  decision: 'verified' | 'rejected_for_correction';
  notes?: string;
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  const cleanNotes = params.notes ? sanitizeMultilineText(params.notes, 400) : '';
  if (params.decision === 'rejected_for_correction' && cleanNotes.length < 3) {
    throw new Error('Provide correction instructions (at least 3 characters).');
  }

  try {
    await updateDoc(doc(db, 'cleaningTasks', params.taskId), {
      status: params.decision,
      verification_status: params.decision === 'verified' ? 'verified' : 'rejected',
      ...(cleanNotes ? { verification_notes: cleanNotes } : {}),
      verified_by: actor.uid,
      verified_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    void notifyCleanerOnTaskDecision({
      cleanerUid: params.cleanerUid,
      taskId: params.taskId,
      taskTitle: params.taskTitle,
      zoneId: params.zoneId,
      decision: params.decision,
      notes: cleanNotes || undefined,
      actorName: actor.displayName || 'Admin',
      actionNonce: String(Date.now()),
    });

    await recordAuditLog({
      action:
        params.decision === 'verified'
          ? 'CLEANING_TASK_VERIFIED'
          : 'CLEANING_TASK_REJECTED_FOR_CORRECTION',
      entityType: 'cleaningTask',
      entityId: params.taskId,
      targetUid: params.cleanerUid,
      ...(cleanNotes ? { reason: cleanNotes } : {}),
      description: `Admin marked task ${params.taskId} as ${params.decision}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cleaningTasks/${params.taskId}`);
  }
}

export async function cancelCleaningTask(taskId: string, reason: string): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  const cleanReason = sanitizeMultilineText(reason, 300);
  if (cleanReason.length < 3) throw new Error('Cancellation reason is required.');

  try {
    await updateDoc(doc(db, 'cleaningTasks', taskId), {
      status: 'cancelled',
      cancellation_reason: cleanReason,
      updated_at: serverTimestamp(),
    });

    await recordAuditLog({
      action: 'CLEANING_TASK_CANCELLED',
      entityType: 'cleaningTask',
      entityId: taskId,
      reason: cleanReason,
      description: `Cancelled cleaning task ${taskId}: ${cleanReason}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cleaningTasks/${taskId}`);
  }
}
