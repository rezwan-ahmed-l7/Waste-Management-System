import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { BOOTSTRAPPED_SUPER_ADMIN_EMAIL } from '../../constants/points';
import { generateSafeDocId, sanitizeText } from '../../schemas/validation';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';

export async function assertCurrentUserNotSuspended(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  if (
    user.emailVerified &&
    user.email?.trim().toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()
  ) {
    return;
  }
  const snap = await getDoc(doc(db, 'users', user.uid));
  if (snap.exists() && snap.data()?.account_status === 'suspended') {
    throw new Error('Your account is currently suspended. This action is disabled.');
  }
}

export async function assertCurrentUserIsAdmin(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Admin authentication required.');
  }
  await assertCurrentUserNotSuspended();
  if (
    user.email?.trim().toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()
  ) {
    return;
  }
  const roleSnap = await getDoc(doc(db, 'userRoles', user.uid));
  const roles = roleSnap.exists() ? (roleSnap.data()?.roles as string[] | undefined) || [] : [];
  if (!roles.includes('admin') && !roles.includes('super_admin')) {
    throw new Error('Admin role authorization required for this operation.');
  }
}

export async function assertCurrentUserIsSuperAdmin(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Super Admin authentication required.');
  }
  await assertCurrentUserNotSuspended();
  if (
    user.email?.trim().toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()
  ) {
    return;
  }
  const roleSnap = await getDoc(doc(db, 'userRoles', user.uid));
  const roles = roleSnap.exists() ? (roleSnap.data()?.roles as string[] | undefined) || [] : [];
  if (!roles.includes('super_admin')) {
    throw new Error('Super Admin role authorization required for this operation.');
  }
}

export async function recordAuditLog(params: {
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  targetUid?: string;
  relatedDocumentId?: string;
  oldValue?: string;
  newValue?: string;
  reason?: string;
  metadata?: Record<string, string | number | boolean>;
}): Promise<string | undefined> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return undefined;

  const auditId = generateSafeDocId('audit');
  const path = `auditLogs/${auditId}`;
  try {
    await setDoc(doc(db, 'auditLogs', auditId), {
      actor_uid: user.uid,
      actor_email: user.email || '',
      action: sanitizeText(params.action, 80),
      entity_type: sanitizeText(params.entityType, 60),
      entity_id: sanitizeText(params.entityId, 128),
      description: sanitizeText(params.description, 500),
      timestamp: serverTimestamp(),
      ...(params.targetUid ? { target_uid: sanitizeText(params.targetUid, 128) } : {}),
      ...(params.relatedDocumentId
        ? { related_document_id: sanitizeText(params.relatedDocumentId, 128) }
        : {}),
      ...(params.oldValue !== undefined ? { old_value: sanitizeText(params.oldValue, 300) } : {}),
      ...(params.newValue !== undefined ? { new_value: sanitizeText(params.newValue, 300) } : {}),
      ...(params.reason ? { reason: sanitizeText(params.reason, 400) } : {}),
      ...(params.metadata ? { metadata: params.metadata } : {}),
    });
    return auditId;
  } catch (err) {
    // Surface structured error on audit write failure unless caller catches
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
