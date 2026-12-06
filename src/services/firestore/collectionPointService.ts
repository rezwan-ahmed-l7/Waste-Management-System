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
import {
  generateSafeDocId,
  sanitizeMultilineText,
  sanitizeText,
} from '../../schemas/validation';
import {
  CollectionChecklistState,
  CollectionPointTransfer,
  ScheduleRoundType,
  WasteCategoryCode,
  WasteCollectionRecord,
  WasteQuantityUnit,
} from '../../types/models';
import { timestampToMillis } from '../../utils/workflow';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import {
  assertCurrentUserIsAdmin,
  assertCurrentUserNotSuspended,
  recordAuditLog,
} from './baseService';
import { notifyCleanerOnCollectionVerified } from './notificationsService';

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------
export function subscribeAllWasteCollectionRecords(
  onData: (items: WasteCollectionRecord[]) => void
): Unsubscribe {
  const path = 'wasteCollectionRecords';
  const q = query(collection(db, path), orderBy('submitted_at', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as WasteCollectionRecord)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeMyWasteCollectionRecords(
  cleanerUid: string,
  onData: (items: WasteCollectionRecord[]) => void
): Unsubscribe {
  const path = 'wasteCollectionRecords';
  const q = query(collection(db, path), where('cleaner_uid', '==', cleanerUid));
  return onSnapshot(
    q,
    (snap) => {
      const sorted = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as WasteCollectionRecord)
        .sort((a, b) => timestampToMillis(b.submitted_at) - timestampToMillis(a.submitted_at))
        .slice(0, 120);
      onData(sorted);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeCollectionPointTransfers(
  onData: (items: CollectionPointTransfer[]) => void
): Unsubscribe {
  const path = 'collectionPointTransfers';
  const q = query(collection(db, path), orderBy('transfer_date', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snap) =>
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as CollectionPointTransfer)),
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

// ---------------------------------------------------------------------------
// Stage 1: Cleaner Logs Zone Waste Collection (Quantity Optional)
// ---------------------------------------------------------------------------
export async function submitWasteCollectionRecord(input: {
  cleaner_name: string;
  zone_id: string;
  date: string;
  round: ScheduleRoundType;
  collection_time: string;
  waste_category_code: WasteCategoryCode;
  quantity?: number | null;
  unit: WasteQuantityUnit;
  destination_collection_point: string;
  notes?: string;
  checklist: CollectionChecklistState;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Cleaner authentication required.');
  }
  await assertCurrentUserNotSuspended();

  if (
    input.quantity !== null &&
    input.quantity !== undefined &&
    (!Number.isFinite(input.quantity) || input.quantity < 0 || input.quantity > 100000)
  ) {
    throw new Error('Quantity must be zero or a positive number.');
  }

  const id = generateSafeDocId('wcol');
  const cleanNotes = input.notes ? sanitizeMultilineText(input.notes, 400) : '';

  try {
    await setDoc(doc(db, 'wasteCollectionRecords', id), {
      cleaner_uid: user.uid,
      cleaner_name: sanitizeText(input.cleaner_name || user.displayName || 'Cleaner', 100),
      zone_id: input.zone_id,
      date: input.date,
      round: input.round,
      collection_time: input.collection_time,
      waste_category_code: input.waste_category_code,
      quantity:
        input.quantity !== null && input.quantity !== undefined
          ? Number(input.quantity.toFixed(2))
          : null,
      unit: input.unit,
      destination_collection_point: sanitizeText(input.destination_collection_point, 140),
      ...(cleanNotes ? { notes: cleanNotes } : {}),
      checklist: input.checklist,
      submission_status: 'submitted',
      verification_status: 'pending',
      submitted_by: user.uid,
      submitted_at: serverTimestamp(),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    await recordAuditLog({
      action: 'WASTE_COLLECTION_LOGGED',
      entityType: 'wasteCollectionRecord',
      entityId: id,
      description: `Logged ${input.waste_category_code} collection from ${input.zone_id} (${input.quantity ?? 'unweighed'} ${input.unit})`,
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `wasteCollectionRecords/${id}`);
  }
}

// ---------------------------------------------------------------------------
// Stage 1 Verification: Admin OR Assigned Collection-Verification-Duty Cleaner
// ---------------------------------------------------------------------------
export async function verifyWasteCollectionRecord(params: {
  record: WasteCollectionRecord;
  verification_status: 'verified' | 'flagged';
  verification_notes?: string;
  verifier_assignment_id?: string;
  verifier_name?: string;
}): Promise<void> {
  const actor = auth.currentUser;
  if (!actor || !actor.emailVerified) {
    throw new Error('Verified staff authentication required.');
  }
  await assertCurrentUserNotSuspended();

  const cleanNotes = params.verification_notes
    ? sanitizeMultilineText(params.verification_notes, 300)
    : '';
  const verifierName = sanitizeText(params.verifier_name || actor.displayName || 'Verifier', 100);

  if (params.verifier_assignment_id && params.record.cleaner_uid === actor.uid) {
    throw new Error('Self-verification of your own collection record is blocked.');
  }

  try {
    await updateDoc(doc(db, 'wasteCollectionRecords', params.record.id), {
      verification_status: params.verification_status,
      verified_by: actor.uid,
      verified_by_name: verifierName,
      ...(cleanNotes ? { verification_notes: cleanNotes } : {}),
      ...(params.verifier_assignment_id
        ? { verifier_assignment_id: params.verifier_assignment_id }
        : {}),
      verified_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    void notifyCleanerOnCollectionVerified({
      cleanerUid: params.record.cleaner_uid,
      recordId: params.record.id,
      zoneId: params.record.zone_id,
      status: params.verification_status,
      actorName: verifierName,
      actionNonce: String(Date.now()),
    });

    await recordAuditLog({
      action:
        params.verification_status === 'verified'
          ? 'WASTE_COLLECTION_VERIFIED'
          : 'WASTE_COLLECTION_FLAGGED',
      entityType: 'wasteCollectionRecord',
      entityId: params.record.id,
      targetUid: params.record.cleaner_uid,
      description: `Marked collection record ${params.record.id} as ${params.verification_status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `wasteCollectionRecords/${params.record.id}`);
  }
}

// ---------------------------------------------------------------------------
// Stage 2: Collection Point Transfer / Disposal Record
// ---------------------------------------------------------------------------
export async function createCollectionPointTransfer(input: {
  transfer_date: string;
  waste_category_code: WasteCategoryCode;
  quantity: number;
  unit: WasteQuantityUnit;
  destination: string;
  transfer_notes?: string;
  responsible_name: string;
  markVerified?: boolean;
}): Promise<string> {
  const actor = auth.currentUser;
  if (!actor || !actor.emailVerified) {
    throw new Error('Verified authentication required.');
  }
  await assertCurrentUserNotSuspended();

  if (!Number.isFinite(input.quantity) || input.quantity < 0) {
    throw new Error('Transfer quantity must be zero or a positive number.');
  }

  const id = generateSafeDocId('cptr');
  const cleanNotes = input.transfer_notes
    ? sanitizeMultilineText(input.transfer_notes, 400)
    : '';
  const cleanResponsible = sanitizeText(
    input.responsible_name || actor.displayName || 'Staff',
    100
  );

  try {
    await setDoc(doc(db, 'collectionPointTransfers', id), {
      transfer_date: input.transfer_date,
      waste_category_code: input.waste_category_code,
      quantity: Number(input.quantity.toFixed(2)),
      unit: input.unit,
      destination: sanitizeText(input.destination, 160),
      ...(cleanNotes ? { transfer_notes: cleanNotes } : {}),
      responsible_uid: actor.uid,
      responsible_name: cleanResponsible,
      ...(input.markVerified
        ? { verified_by: actor.uid, verified_at: serverTimestamp() }
        : {}),
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });

    await recordAuditLog({
      action: 'COLLECTION_POINT_TRANSFER_LOGGED',
      entityType: 'collectionPointTransfer',
      entityId: id,
      description: `Logged Stage 2 collection-point transfer (${input.waste_category_code}, ${input.quantity} ${input.unit} -> ${input.destination})`,
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `collectionPointTransfers/${id}`);
  }
}

export async function verifyCollectionPointTransfer(transferId: string): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Authentication required.');
  await assertCurrentUserIsAdmin();

  try {
    await updateDoc(doc(db, 'collectionPointTransfers', transferId), {
      verified_by: actor.uid,
      verified_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'COLLECTION_POINT_TRANSFER_VERIFIED',
      entityType: 'collectionPointTransfer',
      entityId: transferId,
      description: `Admin verified collection-point transfer ${transferId}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `collectionPointTransfers/${transferId}`);
  }
}
