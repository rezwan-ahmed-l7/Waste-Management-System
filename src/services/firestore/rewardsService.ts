import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  generateSafeDocId,
  isValidSafeUrl,
  sanitizeMultilineText,
  sanitizeText,
  validatePositiveNumber,
} from '../../schemas/validation';
import {
  ClaimStatus,
  RewardCatalogItem,
  RewardClaim,
  RewardLedgerEntry,
  UserProfile,
} from '../../types/models';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import { recordAuditLog } from './baseService';
import {
  notifyAdminsOnRewardClaim,
  notifyParticipantOnRewardClaimDecision,
} from './notificationsService';

export function subscribeRewardCatalog(
  includeInactive: boolean,
  onData: (items: RewardCatalogItem[]) => void
): Unsubscribe {
  const path = 'rewardCatalog';
  const q = query(
    collection(db, path),
    where('is_deleted', '==', false),
    orderBy('points_required', 'asc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }) as RewardCatalogItem)
        .filter((item) => includeInactive || item.is_active);
      onData(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeParticipantLedger(
  uid: string,
  onData: (entries: RewardLedgerEntry[]) => void
): Unsubscribe {
  const path = 'rewardLedger';
  const q = query(
    collection(db, path),
    where('participant_uid', '==', uid),
    orderBy('created_at', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as RewardLedgerEntry));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeParticipantClaims(
  uid: string,
  onData: (claims: RewardClaim[]) => void
): Unsubscribe {
  const path = 'rewardClaims';
  const q = query(
    collection(db, path),
    where('participant_uid', '==', uid),
    orderBy('claimed_at', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as RewardClaim));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAllRewardClaims(
  onData: (claims: RewardClaim[]) => void
): Unsubscribe {
  const path = 'rewardClaims';
  const q = query(collection(db, path), orderBy('claimed_at', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as RewardClaim));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function claimRewardTransaction(
  profile: UserProfile,
  rewardId: string
): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verify your email before claiming rewards.');
  }

  const claimId = generateSafeDocId('claim');
  const userRef = doc(db, 'users', user.uid);
  const rewardRef = doc(db, 'rewardCatalog', rewardId);
  const claimRef = doc(db, 'rewardClaims', claimId);
  const ledgerRef = doc(db, 'rewardLedger', claimId);

  try {
    const claimMeta = await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      const rewardSnap = await tx.get(rewardRef);

      if (!userSnap.exists()) throw new Error('User profile not found.');
      if (!rewardSnap.exists()) throw new Error('Reward item not found.');

      const userData = userSnap.data() as UserProfile;
      const rewardData = rewardSnap.data() as RewardCatalogItem;

      if (userData.account_status === 'suspended') {
        throw new Error('Your account is currently suspended. Reward redemptions are disabled.');
      }
      if (!rewardData.is_active || rewardData.is_deleted) {
        throw new Error('This reward is no longer active.');
      }
      if (rewardData.available_quantity < 1) {
        throw new Error('This reward is currently out of stock.');
      }
      if ((userData.total_points || 0) < rewardData.points_required) {
        throw new Error(
          `Insufficient points. You need ${rewardData.points_required} pts, but have ${userData.total_points} pts.`
        );
      }

      const newBalance = userData.total_points - rewardData.points_required;
      if (newBalance < 0) throw new Error('Balance cannot become negative.');

      tx.update(userRef, {
        total_points: newBalance,
        last_claim_id: claimId,
        updated_at: serverTimestamp(),
      });

      tx.update(rewardRef, {
        available_quantity: rewardData.available_quantity - 1,
        updated_at: serverTimestamp(),
      });

      tx.set(claimRef, {
        participant_uid: user.uid,
        participant_name: sanitizeText(profile.full_name, 100),
        reward_id: rewardId,
        reward_name: sanitizeText(rewardData.name, 100),
        points_spent: rewardData.points_required,
        claim_status: 'pending',
        claimed_at: serverTimestamp(),
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      tx.set(ledgerRef, {
        participant_uid: user.uid,
        transaction_type: 'spend',
        points: rewardData.points_required,
        reference_type: 'reward_claim',
        reference_id: claimId,
        description: `Redeemed reward: ${rewardData.name}`,
        created_at: serverTimestamp(),
        is_demo_seed: false,
      });

      return {
        rewardName: rewardData.name,
        pointsSpent: rewardData.points_required,
      };
    });

    await recordAuditLog({
      action: 'REWARD_CLAIMED',
      entityType: 'rewardClaim',
      entityId: claimId,
      targetUid: user.uid,
      relatedDocumentId: claimId,
      newValue: 'pending',
      description: `Participant claimed reward ${rewardId}`,
      metadata: { reward_id: rewardId },
    });

    void notifyAdminsOnRewardClaim({
      claimId,
      participantName: profile.full_name,
      rewardName: claimMeta.rewardName,
      pointsSpent: claimMeta.pointsSpent,
    });

    return claimId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rewardClaims/${claimId}`);
  }
}

export async function saveRewardCatalogItem(
  item: {
    id?: string;
    name: string;
    description: string;
    points_required: number;
    available_quantity: number;
    image_url?: string;
    is_active: boolean;
  }
): Promise<string> {
  const ptsErr = validatePositiveNumber(item.points_required, 1, 100000, 'Points required');
  if (ptsErr) throw new Error(ptsErr);
  const qtyErr = validatePositiveNumber(item.available_quantity, 0, 100000, 'Available quantity');
  if (qtyErr) throw new Error(qtyErr);
  if (item.image_url && !isValidSafeUrl(item.image_url)) {
    throw new Error('Invalid image URL.');
  }

  const rewardId = item.id || generateSafeDocId('reward');
  const ref = doc(db, 'rewardCatalog', rewardId);

  try {
    if (item.id) {
      await updateDoc(ref, {
        name: sanitizeText(item.name, 100),
        description: sanitizeMultilineText(item.description, 400),
        points_required: Math.round(item.points_required),
        available_quantity: Math.round(item.available_quantity),
        image_url: (item.image_url || '').slice(0, 500),
        is_active: item.is_active,
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        name: sanitizeText(item.name, 100),
        description: sanitizeMultilineText(item.description, 400),
        points_required: Math.round(item.points_required),
        available_quantity: Math.round(item.available_quantity),
        image_url: (item.image_url || '').slice(0, 500),
        is_active: item.is_active,
        is_deleted: false,
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
    await recordAuditLog({
      action: item.id ? 'REWARD_UPDATED' : 'REWARD_CREATED',
      entityType: 'rewardCatalog',
      entityId: rewardId,
      description: `${item.id ? 'Updated' : 'Created'} reward "${item.name}"`,
    });
    return rewardId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rewardCatalog/${rewardId}`);
  }
}

export async function processRewardClaimTransaction(params: {
  claimId: string;
  nextStatus: Extract<ClaimStatus, 'approved' | 'rejected' | 'fulfilled'>;
  notes?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');

  const claimRef = doc(db, 'rewardClaims', params.claimId);
  const refundLedgerId = `refund_${params.claimId}`;
  const refundLedgerRef = doc(db, 'rewardLedger', refundLedgerId);

  try {
    const claimInfo = await runTransaction(db, async (tx) => {
      const claimSnap = await tx.get(claimRef);
      if (!claimSnap.exists()) throw new Error('Reward claim not found.');
      const claim = claimSnap.data() as RewardClaim;

      if (claim.claim_status === 'rejected' || claim.claim_status === 'fulfilled') {
        throw new Error(`Claim is already ${claim.claim_status}.`);
      }

      if (params.nextStatus === 'rejected') {
        const userRef = doc(db, 'users', claim.participant_uid);
        const rewardRef = doc(db, 'rewardCatalog', claim.reward_id);
        const refundSnap = await tx.get(refundLedgerRef);
        const userSnap = await tx.get(userRef);
        const rewardSnap = await tx.get(rewardRef);

        if (!refundSnap.exists() && userSnap.exists()) {
          const u = userSnap.data() as UserProfile;
          tx.update(userRef, {
            total_points: (u.total_points || 0) + claim.points_spent,
            updated_at: serverTimestamp(),
          });
          tx.set(refundLedgerRef, {
            participant_uid: claim.participant_uid,
            transaction_type: 'refund',
            points: claim.points_spent,
            reference_type: 'reward_claim',
            reference_id: params.claimId,
            description: `Refunded points for rejected reward claim: ${claim.reward_name || claim.reward_id}`,
            created_at: serverTimestamp(),
            is_demo_seed: Boolean(claim.is_demo_seed),
          });
        }
        if (rewardSnap.exists()) {
          const r = rewardSnap.data() as RewardCatalogItem;
          tx.update(rewardRef, {
            available_quantity: (r.available_quantity || 0) + 1,
            updated_at: serverTimestamp(),
          });
        }
      }

      tx.update(claimRef, {
        claim_status: params.nextStatus,
        processed_by: user.uid,
        processed_at: serverTimestamp(),
        notes: sanitizeMultilineText(params.notes || '', 300),
        updated_at: serverTimestamp(),
      });

      return {
        participantUid: claim.participant_uid,
        rewardName: claim.reward_name || claim.reward_id,
        pointsSpent: claim.points_spent,
        previousStatus: claim.claim_status,
      };
    });

    await recordAuditLog({
      action: `REWARD_CLAIM_${params.nextStatus.toUpperCase()}`,
      entityType: 'rewardClaim',
      entityId: params.claimId,
      targetUid: claimInfo.participantUid,
      relatedDocumentId: params.claimId,
      oldValue: claimInfo.previousStatus,
      newValue: params.nextStatus,
      ...(params.notes ? { reason: params.notes } : {}),
      description: `Marked reward claim as ${params.nextStatus}`,
    });

    void notifyParticipantOnRewardClaimDecision({
      claimId: params.claimId,
      recipientUid: claimInfo.participantUid,
      nextStatus: params.nextStatus,
      rewardName: claimInfo.rewardName,
      pointsSpent: claimInfo.pointsSpent,
      notes: params.notes,
      actorName: user.displayName || 'Admin',
      actionNonce: String(Date.now()),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rewardClaims/${params.claimId}`);
  }
}
