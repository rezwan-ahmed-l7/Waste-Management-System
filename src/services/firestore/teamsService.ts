import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import { generateSafeDocId, sanitizeMultilineText, sanitizeText } from '../../schemas/validation';
import { Team } from '../../types/models';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import { assertCurrentUserNotSuspended, recordAuditLog } from './baseService';

export function subscribeTeams(onData: (teams: Team[]) => void): Unsubscribe {
  const path = 'teams';
  const q = query(
    collection(db, path),
    where('is_deleted', '==', false),
    orderBy('total_points', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Team));
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export async function createTeam(input: {
  name: string;
  description: string;
  universityId: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verify your email before creating a team.');
  }
  await assertCurrentUserNotSuspended();
  const teamId = generateSafeDocId('team');
  const teamRef = doc(db, 'teams', teamId);
  const userRef = doc(db, 'users', user.uid);

  try {
    await runTransaction(db, async (tx) => {
      tx.set(teamRef, {
        name: sanitizeText(input.name, 80),
        description: sanitizeMultilineText(input.description, 400),
        university_id: sanitizeText(input.universityId, 128),
        leader_uid: user.uid,
        member_uids: [user.uid],
        total_verified_weight: 0,
        total_points: 0,
        is_deleted: false,
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      tx.update(userRef, {
        team_id: teamId,
        updated_at: serverTimestamp(),
      });
    });

    await recordAuditLog({
      action: 'TEAM_CREATED',
      entityType: 'team',
      entityId: teamId,
      description: `Created team "${input.name}"`,
    });
    return teamId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `teams/${teamId}`);
  }
}

export async function joinTeam(teamId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Verified account required.');
  await assertCurrentUserNotSuspended();
  const teamRef = doc(db, 'teams', teamId);
  const userRef = doc(db, 'users', user.uid);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(teamRef);
      if (!snap.exists()) throw new Error('Team not found.');
      const team = snap.data() as Team;
      if (team.member_uids.includes(user.uid)) {
        throw new Error('You are already a member of this team.');
      }
      if (team.member_uids.length >= 25) {
        throw new Error('Team has reached maximum capacity (25 members).');
      }
      tx.update(teamRef, {
        member_uids: [...team.member_uids, user.uid],
        updated_at: serverTimestamp(),
      });
      tx.update(userRef, {
        team_id: teamId,
        updated_at: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
  }
}

export async function leaveTeam(teamId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Verified account required.');
  await assertCurrentUserNotSuspended();
  const teamRef = doc(db, 'teams', teamId);
  const userRef = doc(db, 'users', user.uid);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(teamRef);
      if (!snap.exists()) throw new Error('Team not found.');
      const team = snap.data() as Team;
      if (team.leader_uid === user.uid) {
        throw new Error('Team leaders cannot leave their team without transferring or closing it.');
      }
      if (!team.member_uids.includes(user.uid)) return;
      tx.update(teamRef, {
        member_uids: team.member_uids.filter((id) => id !== user.uid),
        updated_at: serverTimestamp(),
      });
      tx.update(userRef, {
        team_id: '',
        updated_at: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
  }
}

export async function removeTeamMember(teamId: string, memberUid: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  await assertCurrentUserNotSuspended();
  const teamRef = doc(db, 'teams', teamId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(teamRef);
      if (!snap.exists()) throw new Error('Team not found.');
      const team = snap.data() as Team;
      if (memberUid === team.leader_uid) {
        throw new Error('Cannot remove the team leader.');
      }
      tx.update(teamRef, {
        member_uids: team.member_uids.filter((id) => id !== memberUid),
        updated_at: serverTimestamp(),
      });
    });
    await recordAuditLog({
      action: 'TEAM_MEMBER_REMOVED',
      entityType: 'team',
      entityId: teamId,
      description: `Removed member ${memberUid} from team`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
  }
}

export async function softDeleteTeam(teamId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'teams', teamId), {
      is_deleted: true,
      updated_at: serverTimestamp(),
    });
    await recordAuditLog({
      action: 'TEAM_SOFT_DELETED',
      entityType: 'team',
      entityId: teamId,
      description: 'Soft-deleted team record',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `teams/${teamId}`);
  }
}
