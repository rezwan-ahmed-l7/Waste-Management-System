import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  runTransaction,
  serverTimestamp,
  startAfter,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  calculateContributionPoints,
  DEFAULT_POINTS_PER_KG,
} from '../../constants/points';
import {
  generateSafeDocId,
  isValidSafeUrl,
  sanitizeMultilineText,
  sanitizeText,
  validatePositiveNumber,
} from '../../schemas/validation';
import {
  Contribution,
  ContributionActionEvent,
  PublicLeaderboardEntry,
  PublicStats,
  RoundingMode,
  SystemConfig,
  Team,
  UserProfile,
  WasteCategory,
} from '../../types/models';
import {
  getVerifiedCategory,
  isPendingVolunteerQueue,
  normalizeContributionStatus,
} from '../../utils/workflow';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import { assertCurrentUserNotSuspended, recordAuditLog } from './baseService';
import {
  notifyAdminsOnContributionVerified,
  notifyParticipantOnContributionDecision,
  notifyVolunteersOnContributionSubmitted,
} from './notificationsService';

export interface SubmitContributionInput {
  universityId: string;
  department?: string;
  stationId: string;
  teamId?: string;
  wasteCategory: WasteCategory;
  estimatedWeight: number;
  description?: string;
  evidenceUrl?: string;
  submittedAtCustom?: Date;
}

export async function submitContribution(
  profile: UserProfile,
  input: SubmitContributionInput
): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Please verify your email before submitting a contribution.');
  }
  if (profile.account_status === 'suspended') {
    throw new Error('Your account is currently suspended. Submissions are disabled.');
  }
  await assertCurrentUserNotSuspended();
  const weightErr = validatePositiveNumber(input.estimatedWeight, 0.05, 5000, 'Claimed weight');
  if (weightErr) throw new Error(weightErr);
  if (input.evidenceUrl && !isValidSafeUrl(input.evidenceUrl)) {
    throw new Error('Evidence URL must be a valid http(s) link.');
  }

  const cleanWeight = Number(input.estimatedWeight.toFixed(2));
  const contributionId = generateSafeDocId('contrib');
  const contribRef = doc(db, 'contributions', contributionId);
  const statsRef = doc(db, 'publicStats', 'global');
  const nowIso = new Date().toISOString();

  const initialHistory: ContributionActionEvent[] = [
    {
      action: 'submitted',
      actor_uid: user.uid,
      actor_name: sanitizeText(profile.full_name, 100),
      actor_role: 'Participant',
      status_after: 'pending_volunteer_verification',
      note: sanitizeText(input.description || 'Initial contribution logged', 200),
      waste_category: input.wasteCategory,
      verified_weight: cleanWeight,
      timestamp_iso: nowIso,
    },
  ];

  try {
    await runTransaction(db, async (tx) => {
      const statsSnap = await tx.get(statsRef);
      const payload: Record<string, unknown> = {
        participant_uid: user.uid,
        participant_name_snapshot: sanitizeText(profile.full_name, 100),
        university_id: sanitizeText(input.universityId, 128),
        department: sanitizeText(input.department || profile.department || 'General', 80),
        station_id: sanitizeText(input.stationId, 128),
        waste_category: input.wasteCategory,
        estimated_weight: cleanWeight,
        claimed_weight: cleanWeight,
        verified_weight: 0,
        unit: 'kg',
        submission_status: 'submitted',
        verification_status: 'pending',
        status: 'pending_volunteer_verification',
        submitted_at: input.submittedAtCustom
          ? Timestamp.fromDate(input.submittedAtCustom)
          : serverTimestamp(),
        points_awarded: 0,
        action_history: initialHistory,
        is_deleted: false,
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      if (input.teamId?.trim()) {
        payload.team_id = sanitizeText(input.teamId, 128);
      }
      if (input.description?.trim()) {
        payload.description = sanitizeMultilineText(input.description, 400);
      }
      if (input.evidenceUrl?.trim()) {
        payload.evidence_url = sanitizeText(input.evidenceUrl, 500);
      }
      tx.set(contribRef, payload);

      if (statsSnap.exists()) {
        const stats = statsSnap.data() as PublicStats;
        tx.update(statsRef, {
          total_contributions: (stats.total_contributions || 0) + 1,
          updated_at: serverTimestamp(),
        });
      }
    });

    await recordAuditLog({
      action: 'CONTRIBUTION_SUBMITTED',
      entityType: 'contribution',
      entityId: contributionId,
      targetUid: user.uid,
      relatedDocumentId: contributionId,
      newValue: 'pending_volunteer_verification',
      description: `Submitted ${cleanWeight} kg ${input.wasteCategory} at station ${input.stationId} (pending volunteer verification)`,
      metadata: {
        station_id: input.stationId,
        waste_category: input.wasteCategory,
        claimed_weight: cleanWeight,
      },
    });

    void notifyVolunteersOnContributionSubmitted({
      contributionId,
      stationId: sanitizeText(input.stationId, 128),
      wasteCategory: input.wasteCategory,
      weightKg: cleanWeight,
      participantName: profile.full_name,
    });

    return contributionId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `contributions/${contributionId}`);
  }
}

export function subscribeParticipantContributions(
  uid: string,
  maxItems: number,
  onData: (items: Contribution[]) => void
): Unsubscribe {
  const path = 'contributions';
  const q = query(
    collection(db, path),
    where('participant_uid', '==', uid),
    where('is_deleted', '==', false),
    orderBy('submitted_at', 'desc'),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Contribution));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeStationPendingContributions(
  stationIds: string[],
  onData: (items: Contribution[]) => void
): Unsubscribe {
  const path = 'contributions';
  if (stationIds.length === 0) {
    onData([]);
    return () => {};
  }

  const chunks: string[][] = [];
  for (let i = 0; i < stationIds.length; i += 10) {
    chunks.push(stationIds.slice(i, i + 10));
  }

  const chunkResults = new Map<string, Contribution[]>();
  const emitMerged = () => {
    const byId = new Map<string, Contribution>();
    for (const list of chunkResults.values()) {
      for (const item of list) {
        if (isPendingVolunteerQueue(item)) {
          byId.set(item.id, item);
        }
      }
    }
    const merged = Array.from(byId.values());
    merged.sort((a, b) => {
      const ta = a.submitted_at?.toMillis ? a.submitted_at.toMillis() : 0;
      const tb = b.submitted_at?.toMillis ? b.submitted_at.toMillis() : 0;
      return tb - ta;
    });
    onData(merged.slice(0, 100));
  };

  const unsubs: Unsubscribe[] = [];
  chunks.forEach((chunk, idx) => {
    (['pending', 'flagged'] as const).forEach((vStatus) => {
      const q = query(
        collection(db, path),
        where('station_id', 'in', chunk),
        where('verification_status', '==', vStatus),
        orderBy('submitted_at', 'desc'),
        limit(60)
      );
      const key = `${idx}_${vStatus}`;
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            const items = snap.docs
              .map((d) => ({ id: d.id, ...d.data() }) as Contribution)
              .filter((c) => isPendingVolunteerQueue(c));
            chunkResults.set(key, items);
            emitMerged();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, path)
        )
      );
    });
  });

  return () => {
    unsubs.forEach((u) => u());
  };
}

export function subscribeVolunteerVerifications(
  volunteerUid: string,
  onData: (items: Contribution[]) => void
): Unsubscribe {
  const path = 'contributions';
  const q = query(
    collection(db, path),
    where('verified_by', '==', volunteerUid),
    orderBy('verified_at', 'desc'),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Contribution)
          .filter((c) => !c.is_deleted)
      );
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAllContributions(
  maxItems: number,
  includeDeleted: boolean,
  onData: (items: Contribution[]) => void
): Unsubscribe {
  const path = 'contributions';
  const q = includeDeleted
    ? query(collection(db, path), orderBy('submitted_at', 'desc'), limit(maxItems))
    : query(
        collection(db, path),
        where('is_deleted', '==', false),
        orderBy('submitted_at', 'desc'),
        limit(maxItems)
      );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Contribution));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function fetchContributionsPage(params: {
  pageSize: number;
  cursor?: QueryDocumentSnapshot | null;
  includeDeleted?: boolean;
}): Promise<{ items: Contribution[]; lastDoc: QueryDocumentSnapshot | null }> {
  const path = 'contributions';
  try {
    const constraints = [];
    if (!params.includeDeleted) {
      constraints.push(where('is_deleted', '==', false));
    }
    constraints.push(orderBy('submitted_at', 'desc'));
    if (params.cursor) {
      constraints.push(startAfter(params.cursor));
    }
    constraints.push(limit(params.pageSize));
    const snap = await getDocs(query(collection(db, path), ...constraints));
    return {
      items: snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Contribution),
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface VolunteerVerifyInput {
  contributionId: string;
  decision: 'verified' | 'rejected';
  verifiedWeightKg: number;
  wasteCategory: WasteCategory;
  notes?: string;
  verifierName: string;
}

/**
 * Stage 1 (Volunteer Verification):
 * Moves a submission from `pending_volunteer_verification` (or `returned_for_reverification`)
 * to `pending_admin_review` or `rejected_by_volunteer`.
 * NEVER awards points, NEVER creates ledger entries, and NEVER updates leaderboard totals.
 */
export async function submitVolunteerVerification(
  input: VolunteerVerifyInput
): Promise<{ statusAfter: 'pending_admin_review' | 'rejected_by_volunteer' }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified authentication is required to verify contributions.');
  }
  await assertCurrentUserNotSuspended();

  const cleanNotes = sanitizeMultilineText(input.notes || '', 400);
  if (input.decision === 'verified') {
    const wErr = validatePositiveNumber(input.verifiedWeightKg, 0.05, 5000, 'Verified weight');
    if (wErr) throw new Error(wErr);
  } else if (cleanNotes.trim().length < 3) {
    throw new Error('A rejection reason (at least 3 characters) is mandatory.');
  }

  const contribRef = doc(db, 'contributions', input.contributionId);
  const verifierName = sanitizeText(input.verifierName || user.displayName || 'Volunteer', 100);

  try {
    const result = await runTransaction(db, async (tx) => {
      const contribSnap = await tx.get(contribRef);
      if (!contribSnap.exists()) {
        throw new Error('Contribution record not found.');
      }
      const contrib = contribSnap.data() as Contribution;

      if (contrib.is_deleted || contrib.submission_status === 'cancelled') {
        throw new Error('This contribution was cancelled or deleted.');
      }
      if (contrib.participant_uid === user.uid) {
        throw new Error('Self-verification is strictly prohibited.');
      }

      const currentStatus = normalizeContributionStatus(contrib);
      if (
        currentStatus !== 'pending_volunteer_verification' &&
        currentStatus !== 'returned_for_reverification'
      ) {
        throw new Error(
          `Contribution is currently "${currentStatus}" and is not open for Volunteer verification.`
        );
      }

      const cleanWeight =
        input.decision === 'verified' ? Number(input.verifiedWeightKg.toFixed(2)) : 0;
      const nextStatus =
        input.decision === 'verified' ? 'pending_admin_review' : 'rejected_by_volunteer';
      const nextLegacyVerificationStatus =
        input.decision === 'verified' ? 'pending' : 'rejected';

      const prevHistory = Array.isArray(contrib.action_history) ? contrib.action_history : [];
      const event: ContributionActionEvent = {
        action: input.decision === 'verified' ? 'volunteer_verified' : 'volunteer_rejected',
        actor_uid: user.uid,
        actor_name: verifierName,
        actor_role: 'Volunteer',
        status_after: nextStatus,
        note: cleanNotes || (input.decision === 'verified' ? 'Verified at station' : 'Rejected at station'),
        verified_weight: cleanWeight,
        waste_category: input.wasteCategory,
        points_awarded: 0,
        timestamp_iso: new Date().toISOString(),
      };

      const updatePayload: Record<string, unknown> = {
        waste_category: input.wasteCategory,
        verified_category: input.wasteCategory,
        verified_weight: cleanWeight,
        verification_status: nextLegacyVerificationStatus,
        status: nextStatus,
        verified_by: user.uid,
        verified_by_name: verifierName,
        verification_notes: cleanNotes,
        verified_at: serverTimestamp(),
        points_awarded: 0,
        action_history: [...prevHistory.slice(-24), event],
        updated_at: serverTimestamp(),
      };

      if (input.decision === 'rejected') {
        updatePayload.rejection_reason = cleanNotes;
      }

      tx.update(contribRef, updatePayload);
      return {
        statusAfter: nextStatus as 'pending_admin_review' | 'rejected_by_volunteer',
        cleanWeight,
        previousStatus: currentStatus,
        participantUid: contrib.participant_uid,
      };
    });

    await recordAuditLog({
      action:
        input.decision === 'verified'
          ? 'CONTRIBUTION_VOLUNTEER_VERIFIED'
          : 'CONTRIBUTION_VOLUNTEER_REJECTED',
      entityType: 'contribution',
      entityId: input.contributionId,
      targetUid: result.participantUid,
      relatedDocumentId: input.contributionId,
      oldValue: result.previousStatus,
      newValue: result.statusAfter,
      ...(cleanNotes ? { reason: cleanNotes } : {}),
      description:
        input.decision === 'verified'
          ? `Volunteer verified ${input.verifiedWeightKg} kg ${input.wasteCategory}; queued for Admin final review`
          : `Volunteer rejected contribution: ${cleanNotes}`,
      metadata: {
        decision: input.decision,
        verified_weight: input.decision === 'verified' ? input.verifiedWeightKg : 0,
        status_after: result.statusAfter,
      },
    });

    void notifyAdminsOnContributionVerified({
      contributionId: input.contributionId,
      decision: input.decision,
      wasteCategory: input.wasteCategory,
      weightKg: result.cleanWeight,
      volunteerName: verifierName,
      actionNonce: String(Date.now()),
    });

    return { statusAfter: result.statusAfter };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `contributions/${input.contributionId}`);
  }
}

export interface WalkInCollectionInput {
  participantUid: string;
  participantName: string;
  universityId: string;
  department?: string;
  stationId: string;
  wasteCategory: WasteCategory;
  verifiedWeightKg: number;
  notes?: string;
  verifierName: string;
}

/**
 * Station-assigned Volunteer records a walk-in collection drop-off for a participant.
 * Creates the contribution directly in `pending_admin_review` with 0 points so Stage 2
 * Admin approval remains strictly enforced before any points or leaderboard totals change.
 */
export async function recordVolunteerWalkInCollection(
  input: WalkInCollectionInput
): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified volunteer authentication is required.');
  }
  await assertCurrentUserNotSuspended();
  const cleanParticipantUid = sanitizeText(input.participantUid, 128);
  if (!cleanParticipantUid) {
    throw new Error('Participant UID is required to record a walk-in collection.');
  }
  if (cleanParticipantUid === user.uid) {
    throw new Error('Self-verification is strictly prohibited.');
  }
  const wErr = validatePositiveNumber(input.verifiedWeightKg, 0.05, 5000, 'Verified weight');
  if (wErr) throw new Error(wErr);

  const cleanWeight = Number(input.verifiedWeightKg.toFixed(2));
  const cleanNotes = sanitizeMultilineText(input.notes || 'Recorded at collection station', 400);
  const verifierName = sanitizeText(input.verifierName || user.displayName || 'Volunteer', 100);
  const participantName = sanitizeText(input.participantName || cleanParticipantUid, 100);
  const contributionId = generateSafeDocId('contrib');
  const contribRef = doc(db, 'contributions', contributionId);
  const statsRef = doc(db, 'publicStats', 'global');
  const nowIso = new Date().toISOString();

  const history: ContributionActionEvent[] = [
    {
      action: 'volunteer_verified',
      actor_uid: user.uid,
      actor_name: verifierName,
      actor_role: 'Volunteer',
      status_after: 'pending_admin_review',
      note: cleanNotes,
      waste_category: input.wasteCategory,
      verified_weight: cleanWeight,
      points_awarded: 0,
      timestamp_iso: nowIso,
    },
  ];

  try {
    await runTransaction(db, async (tx) => {
      const statsSnap = await tx.get(statsRef);
      tx.set(contribRef, {
        participant_uid: cleanParticipantUid,
        participant_name_snapshot: participantName,
        university_id: sanitizeText(input.universityId || 'baust', 128),
        department: sanitizeText(input.department || 'General', 80),
        station_id: sanitizeText(input.stationId, 128),
        waste_category: input.wasteCategory,
        verified_category: input.wasteCategory,
        estimated_weight: cleanWeight,
        claimed_weight: cleanWeight,
        verified_weight: cleanWeight,
        unit: 'kg',
        description: cleanNotes,
        submission_status: 'submitted',
        verification_status: 'pending',
        status: 'pending_admin_review',
        verified_by: user.uid,
        verified_by_name: verifierName,
        verification_notes: cleanNotes,
        submitted_at: serverTimestamp(),
        verified_at: serverTimestamp(),
        points_awarded: 0,
        action_history: history,
        is_deleted: false,
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });

      if (statsSnap.exists()) {
        const stats = statsSnap.data() as PublicStats;
        tx.update(statsRef, {
          total_contributions: (stats.total_contributions || 0) + 1,
          updated_at: serverTimestamp(),
        });
      }
    });

    await recordAuditLog({
      action: 'CONTRIBUTION_VOLUNTEER_WALKIN_LOGGED',
      entityType: 'contribution',
      entityId: contributionId,
      targetUid: cleanParticipantUid,
      relatedDocumentId: contributionId,
      newValue: 'pending_admin_review',
      description: `Volunteer logged walk-in ${cleanWeight} kg ${input.wasteCategory} for ${participantName}`,
      metadata: {
        station_id: input.stationId,
        waste_category: input.wasteCategory,
        verified_weight: cleanWeight,
      },
    });

    void notifyAdminsOnContributionVerified({
      contributionId,
      decision: 'verified',
      wasteCategory: input.wasteCategory,
      weightKg: cleanWeight,
      volunteerName: verifierName,
      actionNonce: String(Date.now()),
    });

    return contributionId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `contributions/${contributionId}`);
  }
}

export interface SuperAdminReviewInput {
  contributionId: string;
  decision: 'approve' | 'reject' | 'return';
  notes?: string;
  reviewerName: string;
  verifiedWeightOverrideKg?: number;
  verifiedCategoryOverride?: WasteCategory;
}

/**
 * Stage 2 (Admin Final Review):
 * ONLY Admin can transition `pending_admin_review` -> `approved` (minting exactly one
 * ledger transaction, updating user totals, public leaderboard, team totals, inventory, and publicStats),
 * OR `rejected_by_admin` (0 pts), OR `returned_for_reverification` (preserving action history).
 */
export async function reviewContributionBySuperAdmin(
  input: SuperAdminReviewInput
): Promise<{ pointsAwarded: number; statusAfter: Contribution['status'] }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Admin authentication is required.');
  }

  const cleanNotes = sanitizeMultilineText(input.notes || '', 400);
  if ((input.decision === 'reject' || input.decision === 'return') && cleanNotes.trim().length < 3) {
    throw new Error(
      `A ${input.decision === 'reject' ? 'rejection' : 'return'} reason (at least 3 characters) is required.`
    );
  }

  const contribRef = doc(db, 'contributions', input.contributionId);
  const ledgerId = `contrib_${input.contributionId}`;
  const ledgerRef = doc(db, 'rewardLedger', ledgerId);
  const sysRef = doc(db, 'system', 'config');
  const statsRef = doc(db, 'publicStats', 'global');
  const reviewerName = sanitizeText(input.reviewerName || user.displayName || 'Admin', 100);

  try {
    const result = await runTransaction(db, async (tx) => {
      const contribSnap = await tx.get(contribRef);
      if (!contribSnap.exists()) {
        throw new Error('Contribution record not found.');
      }
      const contrib = contribSnap.data() as Contribution;

      if (contrib.is_deleted || contrib.submission_status === 'cancelled') {
        throw new Error('This contribution was cancelled or deleted.');
      }

      const currentStatus = normalizeContributionStatus(contrib);
      if (currentStatus === 'approved') {
        throw new Error('This contribution has already been finally approved. Duplicate points award is blocked.');
      }

      if (input.decision === 'approve') {
        if (currentStatus !== 'pending_admin_review' && currentStatus !== 'returned_for_reverification') {
          throw new Error(
            `Contribution must be verified by a Volunteer first (current status: ${currentStatus}).`
          );
        }
      } else if (
        currentStatus !== 'pending_admin_review' &&
        currentStatus !== 'pending_volunteer_verification' &&
        currentStatus !== 'returned_for_reverification'
      ) {
        throw new Error(`Cannot ${input.decision} contribution in status "${currentStatus}".`);
      }

      const ledgerSnap = await tx.get(ledgerRef);
      if (ledgerSnap.exists()) {
        throw new Error('Points transaction already exists for this contribution.');
      }

      const sysSnap = await tx.get(sysRef);
      const sysConfig = sysSnap.exists() ? (sysSnap.data() as SystemConfig) : null;
      const pointsMap = sysConfig?.points_per_kg ?? DEFAULT_POINTS_PER_KG;
      const roundingMode: RoundingMode = sysConfig?.rounding_mode ?? 'round';

      const finalCategory = input.verifiedCategoryOverride ?? getVerifiedCategory(contrib);
      const candidateWeight =
        input.verifiedWeightOverrideKg !== undefined
          ? input.verifiedWeightOverrideKg
          : contrib.verified_weight || contrib.estimated_weight;
      const cleanWeight = Number((candidateWeight || 0).toFixed(2));

      if (input.decision === 'approve' && (!Number.isFinite(cleanWeight) || cleanWeight <= 0)) {
        throw new Error('Verified weight must be greater than 0 kg before final approval.');
      }

      const prevHistory = Array.isArray(contrib.action_history) ? contrib.action_history : [];

      if (input.decision === 'reject') {
        const event: ContributionActionEvent = {
          action: 'admin_rejected',
          actor_uid: user.uid,
          actor_name: reviewerName,
          actor_role: 'Admin',
          status_after: 'rejected_by_admin',
          note: cleanNotes,
          points_awarded: 0,
          timestamp_iso: new Date().toISOString(),
        };
        tx.update(contribRef, {
          status: 'rejected_by_admin',
          verification_status: 'rejected',
          rejected_by: user.uid,
          rejected_by_name: reviewerName,
          rejected_at: serverTimestamp(),
          rejection_reason: cleanNotes,
          points_awarded: 0,
          action_history: [...prevHistory.slice(-24), event],
          updated_at: serverTimestamp(),
        });
        return {
          pointsAwarded: 0,
          statusAfter: 'rejected_by_admin' as const,
          participantUid: contrib.participant_uid,
          verifiedWeight: cleanWeight,
          category: finalCategory,
          previousStatus: currentStatus,
          verifiedByUid: contrib.verified_by,
        };
      }

      if (input.decision === 'return') {
        const event: ContributionActionEvent = {
          action: 'admin_returned',
          actor_uid: user.uid,
          actor_name: reviewerName,
          actor_role: 'Admin',
          status_after: 'returned_for_reverification',
          note: cleanNotes,
          points_awarded: 0,
          timestamp_iso: new Date().toISOString(),
        };
        tx.update(contribRef, {
          status: 'returned_for_reverification',
          verification_status: 'flagged',
          returned_by: user.uid,
          returned_by_name: reviewerName,
          returned_at: serverTimestamp(),
          return_reason: cleanNotes,
          points_awarded: 0,
          action_history: [...prevHistory.slice(-24), event],
          updated_at: serverTimestamp(),
        });
        return {
          pointsAwarded: 0,
          statusAfter: 'returned_for_reverification' as const,
          participantUid: contrib.participant_uid,
          verifiedWeight: cleanWeight,
          category: finalCategory,
          previousStatus: currentStatus,
          verifiedByUid: contrib.verified_by,
        };
      }

      // Decision === 'approve'
      const pointsAwarded = calculateContributionPoints(
        cleanWeight,
        finalCategory,
        pointsMap,
        roundingMode
      );

      // Read all dependent docs BEFORE writes
      const participantRef = doc(db, 'users', contrib.participant_uid);
      const participantSnap = await tx.get(participantRef);

      const lbRef = doc(db, 'publicLeaderboard', contrib.participant_uid);
      const lbSnap = await tx.get(lbRef);

      const statsSnap = await tx.get(statsRef);

      const invId = `${contrib.station_id}_${finalCategory.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const invRef = doc(db, 'inventory', invId);
      const invSnap = await tx.get(invRef);

      const pData = participantSnap.exists() ? (participantSnap.data() as UserProfile) : null;
      const effectiveTeamId = contrib.team_id || pData?.team_id || '';
      const teamRef = effectiveTeamId ? doc(db, 'teams', effectiveTeamId) : null;
      const teamSnap = teamRef ? await tx.get(teamRef) : null;
      const teamData = teamSnap && teamSnap.exists() ? (teamSnap.data() as Team) : null;

      const event: ContributionActionEvent = {
        action: 'admin_approved',
        actor_uid: user.uid,
        actor_name: reviewerName,
        actor_role: 'Admin',
        status_after: 'approved',
        note: cleanNotes || `Final approval (${cleanWeight} kg ${finalCategory}, +${pointsAwarded} pts)`,
        verified_weight: cleanWeight,
        waste_category: finalCategory,
        points_awarded: pointsAwarded,
        timestamp_iso: new Date().toISOString(),
      };

      // 1. Contribution final approval update
      tx.update(contribRef, {
        waste_category: finalCategory,
        verified_category: finalCategory,
        verified_weight: cleanWeight,
        status: 'approved',
        verification_status: 'verified',
        approved_by: user.uid,
        approved_by_name: reviewerName,
        approved_at: serverTimestamp(),
        points_awarded: pointsAwarded,
        action_history: [...prevHistory.slice(-24), event],
        updated_at: serverTimestamp(),
      });

      // 2. Idempotent Reward Ledger Entry
      tx.set(ledgerRef, {
        participant_uid: contrib.participant_uid,
        transaction_type: 'earn',
        points: pointsAwarded,
        reference_type: 'contribution',
        reference_id: input.contributionId,
        description: `Approved ${cleanWeight} kg ${finalCategory} contribution`,
        approved_by: user.uid,
        approved_by_name: reviewerName,
        created_at: serverTimestamp(),
        is_demo_seed: Boolean(contrib.is_demo_seed),
        ...(contrib.dataset_id ? { dataset_id: contrib.dataset_id } : {}),
        ...(contrib.seed_version ? { seed_version: contrib.seed_version } : {}),
      });

      // 3. Update Participant profile balance & approved count
      if (participantSnap.exists() && pData) {
        tx.update(participantRef, {
          total_points: (pData.total_points || 0) + pointsAwarded,
          total_verified_weight: Number(
            ((pData.total_verified_weight || 0) + cleanWeight).toFixed(2)
          ),
          approved_contributions_count: (pData.approved_contributions_count || 0) + 1,
          points_updated_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }

      // 4. Update Public Leaderboard (only approved points enter/increment leaderboard)
      if (lbSnap.exists()) {
        const lb = lbSnap.data() as PublicLeaderboardEntry;
        tx.update(lbRef, {
          display_name: pData?.full_name || contrib.participant_name_snapshot,
          university_id: pData?.university_id || contrib.university_id,
          department: pData?.department || contrib.department || lb.department || 'General',
          ...(effectiveTeamId ? { team_id: effectiveTeamId } : {}),
          ...(teamData?.name ? { team_name: teamData.name } : {}),
          points: (lb.points || 0) + pointsAwarded,
          verified_weight: Number(((lb.verified_weight || 0) + cleanWeight).toFixed(2)),
          verified_count: (lb.verified_count || 0) + 1,
          points_updated_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      } else {
        tx.set(lbRef, {
          participant_uid: contrib.participant_uid,
          display_name: pData?.full_name || contrib.participant_name_snapshot,
          university_id: pData?.university_id || contrib.university_id,
          department: pData?.department || contrib.department || 'General',
          ...(effectiveTeamId ? { team_id: effectiveTeamId } : {}),
          ...(teamData?.name ? { team_name: teamData.name } : {}),
          points: pointsAwarded,
          verified_weight: cleanWeight,
          verified_count: 1,
          is_demo_seed: Boolean(contrib.is_demo_seed),
          ...(contrib.dataset_id ? { dataset_id: contrib.dataset_id } : {}),
          ...(contrib.seed_version ? { seed_version: contrib.seed_version } : {}),
          points_updated_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }

      // 5. Update Station Inventory
      if (invSnap.exists()) {
        const prevWeight = Number(invSnap.data().current_weight || 0);
        tx.update(invRef, {
          current_weight: Number((prevWeight + cleanWeight).toFixed(2)),
          last_updated_by: user.uid,
          updated_at: serverTimestamp(),
        });
      } else {
        tx.set(invRef, {
          station_id: contrib.station_id,
          waste_category: finalCategory,
          current_weight: cleanWeight,
          unit: 'kg',
          last_updated_by: user.uid,
          updated_at: serverTimestamp(),
          is_demo_seed: Boolean(contrib.is_demo_seed),
        });
      }

      // 6. Update Team totals
      if (teamRef && teamData) {
        tx.update(teamRef, {
          total_points: (teamData.total_points || 0) + pointsAwarded,
          total_verified_weight: Number(
            ((teamData.total_verified_weight || 0) + cleanWeight).toFixed(2)
          ),
          approved_contributions_count: (teamData.approved_contributions_count || 0) + 1,
          updated_at: serverTimestamp(),
        });
      }

      // 7. Update Public Stats (real vs demo isolated)
      if (statsSnap.exists()) {
        const st = statsSnap.data() as PublicStats;
        if (contrib.is_demo_seed) {
          tx.update(statsRef, {
            demo_verified_weight: Number(
              ((st.demo_verified_weight || 0) + cleanWeight).toFixed(2)
            ),
            demo_points_awarded: (st.demo_points_awarded || 0) + pointsAwarded,
            updated_at: serverTimestamp(),
          });
        } else {
          tx.update(statsRef, {
            total_verified_weight: Number(
              ((st.total_verified_weight || 0) + cleanWeight).toFixed(2)
            ),
            total_points_awarded: (st.total_points_awarded || 0) + pointsAwarded,
            updated_at: serverTimestamp(),
          });
        }
      }

      return {
        pointsAwarded,
        statusAfter: 'approved' as const,
        participantUid: contrib.participant_uid,
        verifiedWeight: cleanWeight,
        category: finalCategory,
        previousStatus: currentStatus,
        verifiedByUid: contrib.verified_by,
      };
    });

    await recordAuditLog({
      action:
        input.decision === 'approve'
          ? 'CONTRIBUTION_ADMIN_APPROVED'
          : input.decision === 'reject'
          ? 'CONTRIBUTION_ADMIN_REJECTED'
          : 'CONTRIBUTION_RETURNED_FOR_REVERIFICATION',
      entityType: 'contribution',
      entityId: input.contributionId,
      targetUid: result.participantUid,
      relatedDocumentId: input.contributionId,
      oldValue: result.previousStatus,
      newValue: result.statusAfter,
      ...(cleanNotes ? { reason: cleanNotes } : {}),
      description:
        input.decision === 'approve'
          ? `Admin finally approved contribution (${result.pointsAwarded} pts)`
          : `Admin ${input.decision}ed contribution: ${cleanNotes}`,
      metadata: {
        decision: input.decision,
        status_after: result.statusAfter || 'pending_admin_review',
        points_awarded: result.pointsAwarded,
      },
    });

    void notifyParticipantOnContributionDecision({
      contributionId: input.contributionId,
      recipientUid: result.participantUid,
      decision: input.decision,
      pointsAwarded: result.pointsAwarded,
      verifiedWeight: result.verifiedWeight,
      category: result.category,
      reason: cleanNotes || undefined,
      actorName: reviewerName,
      verifiedByUid: result.verifiedByUid,
      actionNonce: String(Date.now()),
    });

    return { pointsAwarded: result.pointsAwarded, statusAfter: result.statusAfter };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `contributions/${input.contributionId}`);
  }
}

export async function softDeleteContribution(
  contributionId: string,
  reason: string,
  isPendingOwnerCancel = false
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  await assertCurrentUserNotSuspended();
  const ref = doc(db, 'contributions', contributionId);
  try {
    await updateDoc(ref, {
      ...(isPendingOwnerCancel ? { submission_status: 'cancelled' } : {}),
      is_deleted: true,
      deleted_at: serverTimestamp(),
      deleted_by: user.uid,
      deletion_reason: sanitizeText(reason || 'Removed by user', 240),
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'CONTRIBUTION_SOFT_DELETED',
      entityType: 'contribution',
      entityId: contributionId,
      description: `Soft-deleted contribution: ${reason}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `contributions/${contributionId}`);
  }
}

export async function recoverContribution(contributionId: string): Promise<void> {
  const ref = doc(db, 'contributions', contributionId);
  try {
    await updateDoc(ref, {
      is_deleted: false,
      submission_status: 'submitted',
      deletion_reason: '',
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'CONTRIBUTION_RECOVERED',
      entityType: 'contribution',
      entityId: contributionId,
      description: 'Restored soft-deleted contribution record',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `contributions/${contributionId}`);
  }
}
