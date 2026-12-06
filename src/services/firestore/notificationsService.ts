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
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { BOOTSTRAPPED_SUPER_ADMIN_EMAIL } from '../../constants/points';
import { sanitizeText } from '../../schemas/validation';
import {
  AnnouncementAudience,
  AppNotification,
  NotificationCategory,
  NotificationType,
  PlatformStatus,
  RoundingMode,
  StaffDirectory,
  Station,
  UserProfile,
  UserRoleDoc,
  VolunteerStatus,
  WasteCategory,
} from '../../types/models';
import { timestampToMillis } from '../../utils/workflow';
import { auth, db } from '../firebase/client';

function buildNotificationId(eventKey: string, recipientUid: string): string {
  const safeKey = eventKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 68);
  const safeUid = recipientUid.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  const raw = `notif_${safeKey}_${safeUid}`;
  return raw.slice(0, 128);
}

export function subscribeMyNotifications(
  uid: string,
  onData: (items: AppNotification[]) => void
): () => void {
  const q = query(
    collection(db, 'notifications'),
    where('recipient_uid', '==', uid),
    orderBy('created_at', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Omit<AppNotification, 'id'>), id: d.id }))
        .sort((a, b) => timestampToMillis(b.created_at) - timestampToMillis(a.created_at));
      onData(items);
    },
    (err) => {
      console.warn('Notifications subscription error:', err);
      onData([]);
    }
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  await updateDoc(doc(db, 'notifications', notificationId), {
    is_read: true,
    read_at: serverTimestamp(),
  });
}

export async function markNotificationsReadByIds(
  notificationIds: string[]
): Promise<number> {
  const user = auth.currentUser;
  if (!user || notificationIds.length === 0) return 0;
  const uniqueIds = Array.from(new Set(notificationIds.filter(Boolean))).slice(0, 200);
  if (uniqueIds.length === 0) return 0;
  const batch = writeBatch(db);
  uniqueIds.forEach((id) => {
    batch.update(doc(db, 'notifications', id), {
      is_read: true,
      read_at: serverTimestamp(),
    });
  });
  await batch.commit();
  return uniqueIds.length;
}

export async function syncStaffDirectory(): Promise<StaffDirectory | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  try {
    const [rolesSnap, usersSnap] = await Promise.all([
      getDocs(collection(db, 'userRoles')),
      getDocs(collection(db, 'users')),
    ]);

    const suspendedUids = new Set<string>();
    const deletedUids = new Set<string>();
    usersSnap.docs.forEach((d) => {
      const u = d.data() as UserProfile;
      if (u.account_status === 'suspended') suspendedUids.add(d.id);
      if (u.is_deleted) deletedUids.add(d.id);
    });

    const adminSet = new Set<string>();
    const superAdminSet = new Set<string>();

    rolesSnap.docs.forEach((d) => {
      const roleDoc = d.data() as UserRoleDoc;
      const uid = roleDoc.uid || d.id;
      if (suspendedUids.has(uid) || deletedUids.has(uid)) return;
      const roles = Array.isArray(roleDoc.roles) ? roleDoc.roles : [];
      if (roles.includes('super_admin')) {
        superAdminSet.add(uid);
      } else if (roles.includes('admin')) {
        adminSet.add(uid);
      }
    });

    if (
      user.email?.trim().toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()
    ) {
      superAdminSet.add(user.uid);
    }

    const payload = {
      id: 'admins',
      admin_uids: Array.from(adminSet),
      super_admin_uids: Array.from(superAdminSet),
      updated_by: user.uid,
      updated_at: serverTimestamp(),
    };

    await setDoc(doc(db, 'staffDirectory', 'admins'), payload);
    return payload as unknown as StaffDirectory;
  } catch (err) {
    console.warn('Staff directory sync deferred:', err);
    return null;
  }
}

export async function getStaffRecipientUids(): Promise<string[]> {
  const uids = new Set<string>();
  try {
    const dirSnap = await getDoc(doc(db, 'staffDirectory', 'admins'));
    if (dirSnap.exists()) {
      const data = dirSnap.data() as StaffDirectory;
      (data.admin_uids || []).forEach((id) => uids.add(id));
      (data.super_admin_uids || []).forEach((id) => uids.add(id));
    }
  } catch (err) {
    console.warn('Could not read staffDirectory/admins:', err);
  }

  if (uids.size === 0) {
    try {
      const roleSnap = await getDocs(collection(db, 'userRoles'));
      roleSnap.docs.forEach((d) => {
        const roles = (d.data() as UserRoleDoc).roles || [];
        if (roles.includes('admin') || roles.includes('super_admin')) {
          uids.add(d.id);
        }
      });
    } catch {
      // Non-admin callers cannot list userRoles; staffDirectory/admins handles routing once synced.
    }
  }

  return Array.from(uids).filter(Boolean);
}

interface NotificationDispatchItem {
  recipientUid: string;
  recipientRole?: string;
  eventKey: string;
  category: NotificationCategory;
  type: NotificationType;
  title: string;
  titleBn: string;
  message: string;
  messageBn: string;
  targetPortal: 'participant' | 'cleaner' | 'volunteer' | 'admin' | 'public';
  targetTab: string;
  zoneId?: string;
  relatedId?: string;
  relatedReportId?: string;
  relatedTaskId?: string;
  relatedRecordType?: string;
  actorName?: string;
  allowSelf?: boolean;
}

async function dispatchNotifications(
  items: NotificationDispatchItem[]
): Promise<{ sent: number; failed: number }> {
  const actorUid = auth.currentUser?.uid;
  if (!actorUid || items.length === 0) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  const seenRecipients = new Set<string>();

  await Promise.allSettled(
    items.map(async (item) => {
      if (!item.recipientUid) return;
      if (!item.allowSelf && item.recipientUid === actorUid) return;
      const docId = buildNotificationId(item.eventKey, item.recipientUid);
      if (seenRecipients.has(docId)) return;
      seenRecipients.add(docId);

      try {
        await setDoc(doc(db, 'notifications', docId), {
          id: docId,
          recipient_uid: sanitizeText(item.recipientUid, 128),
          ...(item.recipientRole ? { recipient_role: sanitizeText(item.recipientRole, 40) } : {}),
          actor_uid: actorUid,
          ...(item.actorName ? { actor_name: sanitizeText(item.actorName, 100) } : {}),
          category: item.category,
          type: item.type,
          title: sanitizeText(item.title, 160),
          title_bn: sanitizeText(item.titleBn, 180),
          message: sanitizeText(item.message, 500),
          message_bn: sanitizeText(item.messageBn, 500),
          target_portal: item.targetPortal,
          target_tab: sanitizeText(item.targetTab, 80),
          ...(item.zoneId ? { zone_id: sanitizeText(item.zoneId, 128) } : {}),
          ...(item.relatedId ? { related_id: sanitizeText(item.relatedId, 128) } : {}),
          ...(item.relatedReportId ? { related_report_id: sanitizeText(item.relatedReportId, 128) } : {}),
          ...(item.relatedTaskId ? { related_task_id: sanitizeText(item.relatedTaskId, 128) } : {}),
          ...(item.relatedRecordType ? { related_record_type: sanitizeText(item.relatedRecordType, 64) } : {}),
          is_read: false,
          is_demo_seed: false,
          created_at: serverTimestamp(),
        });
        sent += 1;
      } catch (err) {
        failed += 1;
        console.warn(`Notification delivery deferred (${docId}):`, err);
      }
    })
  );

  return { sent, failed };
}

export async function notifyAdminsOnVolunteerApplication(params: {
  applicantUid: string;
  applicantName: string;
  isReapplication: boolean;
  attemptKey: string;
}): Promise<{ sent: number; failed: number }> {
  try {
    const adminUids = await getStaffRecipientUids();
    const safeName = sanitizeText(params.applicantName || 'Applicant', 80);
    return await dispatchNotifications(
      adminUids.map((recipientUid) => ({
        recipientUid,
        recipientRole: 'admin',
        eventKey: `${params.isReapplication ? 'vol_reapp' : 'vol_app'}_${params.applicantUid}_${params.attemptKey}`,
        category: 'volunteer_apps',
        type: params.isReapplication
          ? 'volunteer_reapplication_submitted'
          : 'volunteer_application_submitted',
        title: params.isReapplication
          ? 'Cleaner Onboarding Reapplication'
          : 'New Cleaner Onboarding Application',
        titleBn: params.isReapplication
          ? 'ক্লিনার পুনঃআবেদন জমা হয়েছে'
          : 'নতুন ক্লিনার আবেদন জমা হয়েছে',
        message: params.isReapplication
          ? `${safeName} submitted a cleaner reapplication for Admin review.`
          : `${safeName} applied to join the BAUST Campus Cleaning team.`,
        messageBn: params.isReapplication
          ? `${safeName} ক্লিনার পদের জন্য পুনঃআবেদন জমা দিয়েছেন।`
          : `${safeName} ক্যাম্পাস ক্লিনার হিসেবে যুক্ত হওয়ার জন্য আবেদন করেছেন।`,
        targetPortal: 'admin',
        targetTab: 'cleaners',
        relatedId: params.applicantUid,
        actorName: safeName,
      }))
    );
  } catch (err) {
    console.warn('notifyAdminsOnVolunteerApplication failed:', err);
    return { sent: 0, failed: 1 };
  }
}

export async function notifyUserOnVolunteerDecision(params: {
  recipientUid: string;
  decision: VolunteerStatus;
  stationIds: string[];
  reason?: string;
  actorName: string;
  volunteerDocId: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  const safeReason = params.reason ? sanitizeText(params.reason, 220) : '';
  const type: NotificationType =
    params.decision === 'approved'
      ? 'volunteer_application_approved'
      : params.decision === 'suspended'
      ? 'volunteer_suspended'
      : 'volunteer_application_rejected';

  const title =
    params.decision === 'approved'
      ? 'Cleaner Onboarding Approved'
      : params.decision === 'suspended'
      ? 'Cleaner Access Suspended'
      : 'Cleaner Application Not Approved';

  const titleBn =
    params.decision === 'approved'
      ? 'ক্লিনার আবেদন অনুমোদিত হয়েছে'
      : params.decision === 'suspended'
      ? 'ক্লিনার অনুমতি স্থগিত করা হয়েছে'
      : 'ক্লিনার আবেদন অনুমোদিত হয়নি';

  const message =
    params.decision === 'approved'
      ? 'Your Cleaner account is approved. Open the Cleaner Portal to view assigned zones, attendance windows, and daily cleaning tasks.'
      : params.decision === 'suspended'
      ? `Your Cleaner operational access was suspended.${safeReason ? ` Reason: ${safeReason}` : ''}`
      : `Your cleaner application was rejected.${safeReason ? ` Feedback: ${safeReason}` : ' You may review the notes and reapply.'}`;

  const messageBn =
    params.decision === 'approved'
      ? 'আপনার ক্লিনার অ্যাকাউন্ট অনুমোদিত হয়েছে। নির্ধারিত জোন, উপস্থিতি ও দৈনিক পরিচ্ছন্নতা কাজ দেখতে ক্লিনার পোর্টাল খুলুন।'
      : params.decision === 'suspended'
      ? `আপনার ক্লিনার অনুমতি স্থগিত করা হয়েছে।${safeReason ? ` কারণ: ${safeReason}` : ''}`
      : `আপনার ক্লিনার আবেদন অনুমোদিত হয়নি।${safeReason ? ` মন্তব্য: ${safeReason}` : ' আপনি মন্তব্য দেখে পুনরায় আবেদন করতে পারবেন।'}`;

  return dispatchNotifications([
    {
      recipientUid: params.recipientUid,
      recipientRole: params.decision === 'approved' ? 'cleaner' : 'public',
      eventKey: `vol_dec_${params.volunteerDocId}_${params.decision}_${params.actionNonce}`,
      category: 'volunteer_apps',
      type,
      title,
      titleBn,
      message,
      messageBn,
      targetPortal: params.decision === 'approved' ? 'cleaner' : 'public',
      targetTab: params.decision === 'approved' ? 'overview' : 'volunteer_apply',
      relatedId: params.volunteerDocId,
      actorName: params.actorName,
    },
  ]);
}

export async function notifyVolunteersOnContributionSubmitted(params: {
  contributionId: string;
  stationId: string;
  wasteCategory: WasteCategory;
  weightKg: number;
  participantName: string;
}): Promise<{ sent: number; failed: number }> {
  try {
    const stationSnap = await getDoc(doc(db, 'stations', params.stationId));
    if (!stationSnap.exists()) return { sent: 0, failed: 0 };
    const station = stationSnap.data() as Station;
    const volunteerUids = Array.isArray(station.assigned_volunteer_uids)
      ? station.assigned_volunteer_uids
      : [];
    if (volunteerUids.length === 0) return { sent: 0, failed: 0 };

    const safeName = sanitizeText(params.participantName, 80);
    return await dispatchNotifications(
      volunteerUids.map((recipientUid) => ({
        recipientUid,
        eventKey: `contrib_sub_${params.contributionId}`,
        category: 'contributions',
        type: 'contribution_submitted',
        title: 'New Drop-Off Waiting for Verification',
        titleBn: 'নতুন জমাদান যাচাইয়ের অপেক্ষায়',
        message: `${safeName} submitted ${params.weightKg.toFixed(2)} kg (${params.wasteCategory}) at ${station.code || params.stationId}.`,
        messageBn: `${safeName} ${station.code || params.stationId} স্টেশনে ${params.weightKg.toFixed(2)} কেজি (${params.wasteCategory}) জমা দিয়েছেন।`,
        targetPortal: 'volunteer',
        targetTab: 'verify',
        relatedId: params.contributionId,
        actorName: safeName,
      }))
    );
  } catch (err) {
    console.warn('notifyVolunteersOnContributionSubmitted failed:', err);
    return { sent: 0, failed: 1 };
  }
}

export async function notifyAdminsOnContributionVerified(params: {
  contributionId: string;
  decision: 'verified' | 'rejected';
  wasteCategory: WasteCategory;
  weightKg: number;
  volunteerName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  try {
    const adminUids = await getStaffRecipientUids();
    const safeVol = sanitizeText(params.volunteerName || 'Volunteer', 80);
    const isVerified = params.decision === 'verified';
    return await dispatchNotifications(
      adminUids.map((recipientUid) => ({
        recipientUid,
        eventKey: `contrib_vol_${params.contributionId}_${params.decision}_${params.actionNonce}`,
        category: 'contributions',
        type: isVerified
          ? 'contribution_verified_by_volunteer'
          : 'contribution_rejected_by_volunteer',
        title: isVerified
          ? 'Contribution Ready for Admin Approval'
          : 'Contribution Rejected by Volunteer',
        titleBn: isVerified
          ? 'জমাদান অ্যাডমিন অনুমোদনের অপেক্ষায়'
          : 'স্বেচ্ছাসেবক কর্তৃক জমাদান প্রত্যাখ্যাত',
        message: isVerified
          ? `${safeVol} verified ${params.weightKg.toFixed(2)} kg (${params.wasteCategory}). Ready for final Admin review.`
          : `${safeVol} rejected contribution ${params.contributionId} (${params.wasteCategory}) at station inspection.`,
        messageBn: isVerified
          ? `${safeVol} ${params.weightKg.toFixed(2)} কেজি (${params.wasteCategory}) যাচাই করেছেন। চূড়ান্ত অনুমোদনের অপেক্ষায়।`
          : `${safeVol} স্টেশন পরিদর্শনে জমাদান ${params.contributionId} প্রত্যাখ্যান করেছেন।`,
        targetPortal: 'admin',
        targetTab: 'verification_queue',
        relatedId: params.contributionId,
        actorName: safeVol,
      }))
    );
  } catch (err) {
    console.warn('notifyAdminsOnContributionVerified failed:', err);
    return { sent: 0, failed: 1 };
  }
}

export async function notifyParticipantOnContributionDecision(params: {
  contributionId: string;
  recipientUid: string;
  decision: 'approve' | 'reject' | 'return';
  pointsAwarded: number;
  verifiedWeight: number;
  category: WasteCategory;
  reason?: string;
  actorName: string;
  verifiedByUid?: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  const safeReason = params.reason ? sanitizeText(params.reason, 220) : '';
  const items: NotificationDispatchItem[] = [];

  if (params.decision === 'approve') {
    items.push({
      recipientUid: params.recipientUid,
      eventKey: `contrib_adm_app_${params.contributionId}_${params.actionNonce}`,
      category: 'contributions',
      type: 'contribution_approved',
      title: `Contribution Approved (+${params.pointsAwarded} pts)`,
      titleBn: `জমাদান অনুমোদিত হয়েছে (+${params.pointsAwarded} পয়েন্ট)`,
      message: `${params.verifiedWeight.toFixed(2)} kg (${params.category}) approved by Admin. ${params.pointsAwarded} points credited to your balance.`,
      messageBn: `${params.verifiedWeight.toFixed(2)} কেজি (${params.category}) অ্যাডমিন অনুমোদন করেছেন এবং ${params.pointsAwarded} পয়েন্ট যুক্ত হয়েছে।`,
      targetPortal: 'participant',
      targetTab: 'history',
      relatedId: params.contributionId,
      actorName: params.actorName,
    });
  } else if (params.decision === 'reject') {
    items.push({
      recipientUid: params.recipientUid,
      eventKey: `contrib_adm_rej_${params.contributionId}_${params.actionNonce}`,
      category: 'contributions',
      type: 'contribution_rejected_by_admin',
      title: 'Contribution Rejected by Admin',
      titleBn: 'অ্যাডমিন কর্তৃক জমাদান প্রত্যাখ্যাত',
      message: `Your ${params.category} contribution was rejected.${safeReason ? ` Reason: ${safeReason}` : ''}`,
      messageBn: `আপনার ${params.category} জমাদানটি প্রত্যাখ্যাত হয়েছে।${safeReason ? ` কারণ: ${safeReason}` : ''}`,
      targetPortal: 'participant',
      targetTab: 'history',
      relatedId: params.contributionId,
      actorName: params.actorName,
    });
  } else {
    items.push({
      recipientUid: params.recipientUid,
      eventKey: `contrib_adm_ret_${params.contributionId}_${params.actionNonce}`,
      category: 'contributions',
      type: 'contribution_returned_for_reverification',
      title: 'Contribution Returned for Re-verification',
      titleBn: 'জমাদান পুনরায় যাচাইয়ের জন্য ফেরত পাঠানো হয়েছে',
      message: `Your ${params.category} entry was returned to the station volunteer.${safeReason ? ` Note: ${safeReason}` : ''}`,
      messageBn: `আপনার ${params.category} জমাদান পুনরায় যাচাইয়ের জন্য স্টেশন স্বেচ্ছাসেবকের কাছে ফেরত গেছে।${safeReason ? ` নোট: ${safeReason}` : ''}`,
      targetPortal: 'participant',
      targetTab: 'history',
      relatedId: params.contributionId,
      actorName: params.actorName,
    });

    if (params.verifiedByUid) {
      items.push({
        recipientUid: params.verifiedByUid,
        eventKey: `contrib_vol_ret_${params.contributionId}_${params.actionNonce}`,
        category: 'contributions',
        type: 'contribution_returned_for_reverification',
        title: 'Contribution Returned for Re-check',
        titleBn: 'জমাদান পুনরায় পরীক্ষার জন্য ফেরত এসেছে',
        message: `Admin returned ${params.contributionId} (${params.category}) for station re-verification.${safeReason ? ` Instructions: ${safeReason}` : ''}`,
        messageBn: `অ্যাডমিন ${params.contributionId} (${params.category}) পুনরায় স্টেশন যাচাইয়ের জন্য ফেরত পাঠিয়েছেন।${safeReason ? ` নির্দেশনা: ${safeReason}` : ''}`,
        targetPortal: 'volunteer',
        targetTab: 'verify',
        relatedId: params.contributionId,
        actorName: params.actorName,
      });
    }
  }

  return dispatchNotifications(items);
}

export async function notifyAdminsOnRewardClaim(params: {
  claimId: string;
  participantName: string;
  rewardName: string;
  pointsSpent: number;
}): Promise<{ sent: number; failed: number }> {
  try {
    const adminUids = await getStaffRecipientUids();
    const safeName = sanitizeText(params.participantName, 80);
    const safeReward = sanitizeText(params.rewardName, 100);
    return await dispatchNotifications(
      adminUids.map((recipientUid) => ({
        recipientUid,
        eventKey: `claim_sub_${params.claimId}`,
        category: 'rewards',
        type: 'reward_claim_submitted',
        title: 'New Reward Claim Requested',
        titleBn: 'নতুন পুরস্কার দাবি জমা হয়েছে',
        message: `${safeName} redeemed "${safeReward}" (${params.pointsSpent} pts). Ready for approval/fulfillment.`,
        messageBn: `${safeName} "${safeReward}" (${params.pointsSpent} পয়েন্ট) দাবি করেছেন। অনুমোদনের অপেক্ষায়।`,
        targetPortal: 'admin',
        targetTab: 'rewards',
        relatedId: params.claimId,
        actorName: safeName,
      }))
    );
  } catch (err) {
    console.warn('notifyAdminsOnRewardClaim failed:', err);
    return { sent: 0, failed: 1 };
  }
}

export async function notifyParticipantOnRewardClaimDecision(params: {
  claimId: string;
  recipientUid: string;
  nextStatus: 'approved' | 'fulfilled' | 'rejected';
  rewardName: string;
  pointsSpent: number;
  notes?: string;
  actorName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  const safeReward = sanitizeText(params.rewardName, 100);
  const safeNotes = params.notes ? sanitizeText(params.notes, 200) : '';
  const type: NotificationType =
    params.nextStatus === 'approved'
      ? 'reward_claim_approved'
      : params.nextStatus === 'fulfilled'
      ? 'reward_claim_fulfilled'
      : 'reward_claim_rejected';

  const title =
    params.nextStatus === 'approved'
      ? 'Reward Claim Approved'
      : params.nextStatus === 'fulfilled'
      ? 'Reward Fulfilled!'
      : 'Reward Claim Rejected & Refunded';

  const titleBn =
    params.nextStatus === 'approved'
      ? 'পুরস্কার দাবি অনুমোদিত হয়েছে'
      : params.nextStatus === 'fulfilled'
      ? 'পুরস্কার প্রদান সম্পন্ন হয়েছে!'
      : 'পুরস্কার দাবি প্রত্যাখ্যাত ও পয়েন্ট ফেরত';

  const message =
    params.nextStatus === 'approved'
      ? `Your claim for "${safeReward}" was approved. Collect it at the event desk.`
      : params.nextStatus === 'fulfilled'
      ? `Your reward "${safeReward}" has been marked fulfilled.${safeNotes ? ` Note: ${safeNotes}` : ''}`
      : `Your claim for "${safeReward}" was rejected and ${params.pointsSpent} pts refunded.${safeNotes ? ` Reason: ${safeNotes}` : ''}`;

  const messageBn =
    params.nextStatus === 'approved'
      ? `"${safeReward}" পুরস্কারের দাবিটি অনুমোদিত হয়েছে। ইভেন্ট ডেস্ক থেকে সংগ্রহ করুন।`
      : params.nextStatus === 'fulfilled'
      ? `আপনার "${safeReward}" পুরস্কার প্রদান সম্পন্ন হয়েছে।${safeNotes ? ` নোট: ${safeNotes}` : ''}`
      : `"${safeReward}" দাবিটি প্রত্যাখ্যাত হয়েছে এবং ${params.pointsSpent} পয়েন্ট ফেরত দেওয়া হয়েছে।${safeNotes ? ` কারণ: ${safeNotes}` : ''}`;

  return dispatchNotifications([
    {
      recipientUid: params.recipientUid,
      eventKey: `claim_${params.nextStatus}_${params.claimId}_${params.actionNonce}`,
      category: 'rewards',
      type,
      title,
      titleBn,
      message,
      messageBn,
      targetPortal: 'participant',
      targetTab: 'rewards',
      relatedId: params.claimId,
      actorName: params.actorName,
    },
  ]);
}

export async function notifyGovernanceEvent(params: {
  recipientUid: string;
  type:
    | 'role_changed'
    | 'admin_privilege_changed'
    | 'super_admin_privilege_changed'
    | 'account_suspended'
    | 'account_reactivated';
  title: string;
  titleBn: string;
  message: string;
  messageBn: string;
  targetPortal: 'participant' | 'cleaner' | 'volunteer' | 'admin' | 'public';
  targetTab: string;
  relatedId: string;
  actorName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  return dispatchNotifications([
    {
      recipientUid: params.recipientUid,
      eventKey: `gov_${params.type}_${params.recipientUid}_${params.actionNonce}`,
      category: 'governance',
      type: params.type,
      title: params.title,
      titleBn: params.titleBn,
      message: params.message,
      messageBn: params.messageBn,
      targetPortal: params.targetPortal,
      targetTab: params.targetTab,
      relatedId: params.relatedId,
      actorName: params.actorName,
    },
  ]);
}

export async function notifySystemConfigChanged(params: {
  platformStatus: PlatformStatus;
  roundingMode: RoundingMode;
  actorName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  try {
    const adminUids = await getStaffRecipientUids();
    return await dispatchNotifications(
      adminUids.map((recipientUid) => ({
        recipientUid,
        eventKey: `sys_cfg_${params.actionNonce}`,
        category: 'system',
        type: 'system_config_changed',
        title: 'System Configuration Updated',
        titleBn: 'সিস্টেম কনফিগারেশন আপডেট হয়েছে',
        message: `Super Admin (${params.actorName}) updated platform status to "${params.platformStatus}" (${params.roundingMode} rounding).`,
        messageBn: `সুপার অ্যাডমিন (${params.actorName}) প্ল্যাটফর্ম অবস্থা "${params.platformStatus}"-এ আপডেট করেছেন।`,
        targetPortal: 'admin',
        targetTab: 'super_admin_control',
        relatedId: 'global',
        actorName: params.actorName,
      }))
    );
  } catch (err) {
    console.warn('notifySystemConfigChanged failed:', err);
    return { sent: 0, failed: 1 };
  }
}

export async function notifyAnnouncementAudience(params: {
  announcementId: string;
  title: string;
  audience: AnnouncementAudience;
  actorName: string;
}): Promise<{ sent: number; failed: number }> {
  try {
    const [usersSnap, rolesSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'userRoles')),
    ]);

    const rolesMap = new Map<string, string[]>();
    rolesSnap.docs.forEach((d) => {
      rolesMap.set(d.id, (d.data() as UserRoleDoc).roles || []);
    });

    const recipients: Array<{ uid: string; portal: 'participant' | 'cleaner' | 'admin' | 'public'; tab: string }> = [];
    usersSnap.docs.forEach((d) => {
      const u = d.data() as UserProfile;
      if (u.is_deleted || u.is_demo_seed || u.account_status === 'suspended') return;
      const roles = rolesMap.get(d.id) || [];
      const isStaff = roles.includes('admin') || roles.includes('super_admin');
      const isCleanerRole =
        roles.includes('cleaner') || roles.includes('volunteer') || roles.includes('waste_manager');
      const isPart = roles.includes('participant');

      if (params.audience === 'staff' && !isStaff) return;
      if ((params.audience === 'cleaners' || params.audience === 'volunteers') && !isCleanerRole) return;
      if (params.audience === 'participants' && !isPart) return;

      const portal: 'participant' | 'cleaner' | 'admin' | 'public' = isStaff
        ? 'admin'
        : isCleanerRole
        ? 'cleaner'
        : isPart
        ? 'participant'
        : 'public';
      const tab =
        portal === 'admin'
          ? 'notifications'
          : portal === 'cleaner'
          ? 'notices'
          : portal === 'participant'
          ? 'announcements'
          : 'overview';
      recipients.push({ uid: d.id, portal, tab });
    });

    const safeTitle = sanitizeText(params.title, 100);
    return await dispatchNotifications(
      recipients.slice(0, 120).map((r) => ({
        recipientUid: r.uid,
        recipientRole: r.portal,
        eventKey: `ann_${params.announcementId}`,
        category: 'announcements',
        type: 'announcement_published',
        title: `Announcement: ${safeTitle}`,
        titleBn: `ঘোষণা: ${safeTitle}`,
        message: `${params.actorName} published a campus announcement for ${params.audience}.`,
        messageBn: `${params.actorName} ${params.audience} গ্রুপের জন্য একটি নতুন ঘোষণা প্রকাশ করেছেন।`,
        targetPortal: r.portal,
        targetTab: r.tab,
        relatedId: params.announcementId,
        actorName: params.actorName,
      }))
    );
  } catch (err) {
    console.warn('notifyAnnouncementAudience failed:', err);
    return { sent: 0, failed: 1 };
  }
}

// ---------------------------------------------------------------------------
// BAUST Campus Cleaning & Waste Management Operational Notifications
// ---------------------------------------------------------------------------
export async function notifyCleanersOnTaskAssigned(params: {
  items: Array<{
    cleanerUid: string;
    taskId: string;
    taskTitle: string;
    zoneId: string;
    taskDate: string;
  }>;
  actorName: string;
}): Promise<{ sent: number; failed: number }> {
  return dispatchNotifications(
    params.items.map((item) => ({
      recipientUid: item.cleanerUid,
      recipientRole: 'cleaner',
      eventKey: `task_assign_${item.taskId}`,
      category: 'tasks',
      type: 'cleaning_task_assigned',
      title: `Cleaning Task Assigned: ${sanitizeText(item.taskTitle, 90)}`,
      titleBn: `নতুন পরিচ্ছন্নতা কাজ নির্ধারিত হয়েছে`,
      message: `${sanitizeText(item.taskTitle, 120)} scheduled for ${item.taskDate}. Open Cleaning Tasks to start.`,
      messageBn: `${item.taskDate} তারিখের জন্য "${sanitizeText(item.taskTitle, 120)}" কাজটি নির্ধারণ করা হয়েছে।`,
      targetPortal: 'cleaner',
      targetTab: 'tasks',
      zoneId: item.zoneId,
      relatedId: item.taskId,
      relatedTaskId: item.taskId,
      relatedRecordType: 'cleaningTask',
      actorName: params.actorName,
    }))
  );
}

export async function notifyCleanerOnTaskDecision(params: {
  cleanerUid: string;
  taskId: string;
  taskTitle: string;
  zoneId: string;
  decision: 'verified' | 'rejected_for_correction';
  notes?: string;
  actorName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  const isVerified = params.decision === 'verified';
  const safeNotes = params.notes ? sanitizeText(params.notes, 200) : '';
  return dispatchNotifications([
    {
      recipientUid: params.cleanerUid,
      recipientRole: 'cleaner',
      eventKey: `task_dec_${params.taskId}_${params.decision}_${params.actionNonce}`,
      category: 'tasks',
      type: isVerified ? 'cleaning_task_verified' : 'cleaning_task_rejected',
      title: isVerified ? 'Cleaning Task Verified' : 'Cleaning Task Returned for Correction',
      titleBn: isVerified ? 'পরিচ্ছন্নতা কাজ যাচাইকৃত হয়েছে' : 'সংশোধনের জন্য কাজ ফেরত পাঠানো হয়েছে',
      message: isVerified
        ? `Admin verified "${sanitizeText(params.taskTitle, 100)}".`
        : `"${sanitizeText(params.taskTitle, 100)}" requires correction.${safeNotes ? ` Note: ${safeNotes}` : ''}`,
      messageBn: isVerified
        ? `অ্যাডমিন "${sanitizeText(params.taskTitle, 100)}" কাজটি যাচাই করেছেন।`
        : `"${sanitizeText(params.taskTitle, 100)}" কাজটি সংশোধনের প্রয়োজন।${safeNotes ? ` নোট: ${safeNotes}` : ''}`,
      targetPortal: 'cleaner',
      targetTab: 'tasks',
      zoneId: params.zoneId,
      relatedId: params.taskId,
      relatedTaskId: itemOrFallback(params.taskId),
      relatedRecordType: 'cleaningTask',
      actorName: params.actorName,
    },
  ]);
}

function itemOrFallback(val: string): string {
  return val;
}

export async function notifyCleanersOnAttendanceWindow(params: {
  windowId: string;
  windowTitle: string;
  date: string;
  action: 'opened' | 'closed';
  cleanerUids: string[];
  actorName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  const isOpened = params.action === 'opened';
  return dispatchNotifications(
    params.cleanerUids.map((recipientUid) => ({
      recipientUid,
      recipientRole: 'cleaner',
      eventKey: `att_win_${params.windowId}_${params.action}_${params.actionNonce}`,
      category: 'attendance',
      type: isOpened ? 'attendance_window_opened' : 'attendance_window_closed',
      title: isOpened
        ? `Attendance Window Open: ${sanitizeText(params.windowTitle, 80)}`
        : `Attendance Window Closed: ${sanitizeText(params.windowTitle, 80)}`,
      titleBn: isOpened
        ? 'উপস্থিতি জমা দেওয়ার সময়সীমা শুরু হয়েছে'
        : 'উপস্থিতি জমা দেওয়ার সময়সীমা শেষ হয়েছে',
      message: isOpened
        ? `Submit attendance for ${params.date} (${sanitizeText(params.windowTitle, 90)}) before closing.`
        : `Attendance window ${sanitizeText(params.windowTitle, 90)} (${params.date}) is now closed.`,
      messageBn: isOpened
        ? `${params.date} তারিখের (${sanitizeText(params.windowTitle, 90)}) উপস্থিতি এখন জমা দেওয়া যাচ্ছে।`
        : `${params.date} তারিখের উপস্থিতি উইন্ডো বন্ধ করা হয়েছে।`,
      targetPortal: 'cleaner',
      targetTab: 'attendance',
      relatedId: params.windowId,
      relatedRecordType: 'attendanceWindow',
      actorName: params.actorName,
    }))
  );
}

export async function notifyCleanerOnAttendanceCorrected(params: {
  cleanerUid: string;
  recordId: string;
  date: string;
  nextStatus: string;
  reason: string;
  actorName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  return dispatchNotifications([
    {
      recipientUid: params.cleanerUid,
      recipientRole: 'cleaner',
      eventKey: `att_corr_${params.recordId}_${params.actionNonce}`,
      category: 'attendance',
      type: 'attendance_corrected',
      title: `Attendance Updated (${params.date})`,
      titleBn: `উপস্থিতি রেকর্ড সংশোধিত হয়েছে (${params.date})`,
      message: `Admin updated your attendance on ${params.date} to "${params.nextStatus}". Reason: ${sanitizeText(params.reason, 180)}`,
      messageBn: `অ্যাডমিন ${params.date} তারিখে আপনার উপস্থিতি "${params.nextStatus}"-এ হালনাগাদ করেছেন। কারণ: ${sanitizeText(params.reason, 180)}`,
      targetPortal: 'cleaner',
      targetTab: 'attendance',
      relatedId: params.recordId,
      relatedRecordType: 'attendanceRecord',
      actorName: params.actorName,
    },
  ]);
}

export async function notifyOnIssueReported(params: {
  reportId: string;
  zoneId: string;
  zoneName: string;
  issueTypeLabel: string;
  assignedCleanerUids: string[];
  reporterName: string;
}): Promise<{ sent: number; failed: number }> {
  if (!auth.currentUser) return { sent: 0, failed: 0 };
  const adminUids = await getStaffRecipientUids();
  const safeZone = sanitizeText(params.zoneName || params.zoneId, 80);
  const safeType = sanitizeText(params.issueTypeLabel, 60);
  const safeReporter = sanitizeText(params.reporterName || 'Campus Reporter', 80);

  const items: NotificationDispatchItem[] = [];

  for (const cleanerUid of params.assignedCleanerUids) {
    items.push({
      recipientUid: cleanerUid,
      recipientRole: 'cleaner',
      eventKey: `issue_rep_${params.reportId}`,
      category: 'issues',
      type: 'issue_reported',
      title: `Issue Assigned: ${safeType} (${safeZone})`,
      titleBn: `নতুন সমস্যা নির্ধারিত হয়েছে (${safeZone})`,
      message: `${safeReporter} reported "${safeType}" in ${safeZone}. Check Assigned Issues to resolve.`,
      messageBn: `${safeReporter} ${safeZone} এলাকায় "${safeType}" সমস্যা রিপোর্ট করেছেন।`,
      targetPortal: 'cleaner',
      targetTab: 'issues',
      zoneId: params.zoneId,
      relatedId: params.reportId,
      relatedReportId: params.reportId,
      relatedRecordType: 'issueReport',
      actorName: safeReporter,
    });
  }

  for (const adminUid of adminUids) {
    items.push({
      recipientUid: adminUid,
      recipientRole: 'admin',
      eventKey: `issue_rep_${params.reportId}`,
      category: 'issues',
      type: 'issue_reported',
      title: `Campus Issue Reported (${safeZone})`,
      titleBn: `ক্যাম্পাসে নতুন সমস্যা রিপোর্ট হয়েছে (${safeZone})`,
      message: `${safeReporter} reported "${safeType}" in ${safeZone}${params.assignedCleanerUids.length === 0 ? ' (unassigned — requires Admin routing).' : '.'}`,
      messageBn: `${safeReporter} ${safeZone}-এ "${safeType}" রিপোর্ট করেছেন${params.assignedCleanerUids.length === 0 ? ' (অ্যাডমিন রাউটিং প্রয়োজন)।' : '।'}`,
      targetPortal: 'admin',
      targetTab: 'issues',
      zoneId: params.zoneId,
      relatedId: params.reportId,
      relatedReportId: params.reportId,
      relatedRecordType: 'issueReport',
      actorName: safeReporter,
    });
  }

  return dispatchNotifications(items);
}

export async function notifyAdminsOnIssueResolved(params: {
  reportId: string;
  zoneId: string;
  cleanerName: string;
  notes?: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  const adminUids = await getStaffRecipientUids();
  const safeCleaner = sanitizeText(params.cleanerName || 'Cleaner', 80);
  return dispatchNotifications(
    adminUids.map((recipientUid) => ({
      recipientUid,
      recipientRole: 'admin',
      eventKey: `issue_res_${params.reportId}_${params.actionNonce}`,
      category: 'issues',
      type: 'issue_resolved',
      title: 'Campus Issue Marked Resolved',
      titleBn: 'সমস্যা সমাধান হিসেবে চিহ্নিত হয়েছে',
      message: `${safeCleaner} resolved issue ${params.reportId}.${params.notes ? ` Notes: ${sanitizeText(params.notes, 160)}` : ''}`,
      messageBn: `${safeCleaner} সমস্যা ${params.reportId} সমাধান করেছেন।`,
      targetPortal: 'admin',
      targetTab: 'issues',
      zoneId: params.zoneId,
      relatedId: params.reportId,
      relatedReportId: params.reportId,
      relatedRecordType: 'issueReport',
      actorName: safeCleaner,
    }))
  );
}

export async function notifyOnIssueAdminAction(params: {
  reportId: string;
  zoneId: string;
  assignedCleanerUids: string[];
  reporterUid?: string | null;
  type: 'issue_assigned' | 'issue_verified' | 'issue_reopened';
  note?: string;
  actorName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  const items: NotificationDispatchItem[] = [];
  const safeNote = params.note ? sanitizeText(params.note, 180) : '';

  if (params.type === 'issue_assigned' || params.type === 'issue_reopened') {
    for (const cleanerUid of params.assignedCleanerUids) {
      items.push({
        recipientUid: cleanerUid,
        recipientRole: 'cleaner',
        eventKey: `issue_${params.type}_${params.reportId}_${params.actionNonce}`,
        category: 'issues',
        type: params.type,
        title: params.type === 'issue_reopened' ? 'Issue Reopened for Action' : 'Issue Assigned to You',
        titleBn: params.type === 'issue_reopened' ? 'সমস্যা পুনরায় খোলা হয়েছে' : 'আপনাকে একটি সমস্যা নির্ধারণ করা হয়েছে',
        message: `Admin ${params.type === 'issue_reopened' ? 'reopened' : 'assigned'} issue ${params.reportId}.${safeNote ? ` Note: ${safeNote}` : ''}`,
        messageBn: `অ্যাডমিন সমস্যা ${params.reportId} ${params.type === 'issue_reopened' ? 'পুনরায় খুলেছেন' : 'আপনাকে নির্ধারণ করেছেন'}।`,
        targetPortal: 'cleaner',
        targetTab: 'issues',
        zoneId: params.zoneId,
        relatedId: params.reportId,
        relatedReportId: params.reportId,
        relatedRecordType: 'issueReport',
        actorName: params.actorName,
      });
    }
  }

  if (params.type === 'issue_verified' && params.reporterUid) {
    items.push({
      recipientUid: params.reporterUid,
      recipientRole: 'participant',
      eventKey: `issue_ver_${params.reportId}_${params.actionNonce}`,
      category: 'issues',
      type: 'issue_verified',
      title: 'Your Campus Issue Report Was Verified',
      titleBn: 'আপনার রিপোর্টকৃত সমস্যা সমাধান যাচাইকৃত হয়েছে',
      message: `Issue ${params.reportId} has been resolved and verified by Admin.`,
      messageBn: `সমস্যা ${params.reportId} সমাধান ও যাচাই সম্পন্ন হয়েছে।`,
      targetPortal: 'participant',
      targetTab: 'track_reports',
      zoneId: params.zoneId,
      relatedId: params.reportId,
      relatedReportId: params.reportId,
      relatedRecordType: 'issueReport',
      actorName: params.actorName,
    });
  }

  return dispatchNotifications(items);
}

export async function notifyCleanerOnMaintenanceAssigned(params: {
  cleanerUid: string;
  taskId: string;
  title: string;
  zoneId: string;
  dueDate: string;
  actorName: string;
}): Promise<{ sent: number; failed: number }> {
  return dispatchNotifications([
    {
      recipientUid: params.cleanerUid,
      recipientRole: 'cleaner',
      eventKey: `maint_assign_${params.taskId}`,
      category: 'maintenance',
      type: 'maintenance_task_assigned',
      title: `Maintenance Assigned: ${sanitizeText(params.title, 80)}`,
      titleBn: 'নতুন রক্ষণাবেক্ষণ কাজ নির্ধারিত হয়েছে',
      message: `Due ${params.dueDate}: ${sanitizeText(params.title, 120)}.`,
      messageBn: `শেষ তারিখ ${params.dueDate}: ${sanitizeText(params.title, 120)}।`,
      targetPortal: 'cleaner',
      targetTab: 'maintenance',
      zoneId: params.zoneId,
      relatedId: params.taskId,
      relatedTaskId: params.taskId,
      relatedRecordType: 'maintenanceTask',
      actorName: params.actorName,
    },
  ]);
}

export async function notifyAdminsOnMaintenanceCompleted(params: {
  taskId: string;
  title: string;
  zoneId: string;
  cleanerName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  const adminUids = await getStaffRecipientUids();
  const safeCleaner = sanitizeText(params.cleanerName || 'Cleaner', 80);
  return dispatchNotifications(
    adminUids.map((recipientUid) => ({
      recipientUid,
      recipientRole: 'admin',
      eventKey: `maint_done_${params.taskId}_${params.actionNonce}`,
      category: 'maintenance',
      type: 'maintenance_task_completed',
      title: 'Maintenance Task Completed',
      titleBn: 'রক্ষণাবেক্ষণ কাজ সম্পন্ন হয়েছে',
      message: `${safeCleaner} completed "${sanitizeText(params.title, 100)}".`,
      messageBn: `${safeCleaner} "${sanitizeText(params.title, 100)}" কাজটি সম্পন্ন করেছেন।`,
      targetPortal: 'admin',
      targetTab: 'maintenance',
      zoneId: params.zoneId,
      relatedId: params.taskId,
      relatedTaskId: params.taskId,
      relatedRecordType: 'maintenanceTask',
      actorName: safeCleaner,
    }))
  );
}

export async function notifyCleanerOnCollectionVerified(params: {
  cleanerUid: string;
  recordId: string;
  zoneId: string;
  status: 'verified' | 'flagged';
  actorName: string;
  actionNonce: string;
}): Promise<{ sent: number; failed: number }> {
  return dispatchNotifications([
    {
      recipientUid: params.cleanerUid,
      recipientRole: 'cleaner',
      eventKey: `coll_ver_${params.recordId}_${params.status}_${params.actionNonce}`,
      category: 'collection',
      type: 'waste_collection_verified',
      title: params.status === 'verified' ? 'Waste Collection Record Verified' : 'Waste Collection Record Flagged',
      titleBn: params.status === 'verified' ? 'বর্জ্য সংগ্রহ রেকর্ড যাচাইকৃত হয়েছে' : 'বর্জ্য সংগ্রহ রেকর্ডে পর্যালোচনা প্রয়োজন',
      message: `Your Stage 1 waste collection record (${params.recordId}) was marked ${params.status}.`,
      messageBn: `আপনার বর্জ্য সংগ্রহ রেকর্ড (${params.recordId}) "${params.status}" হিসেবে চিহ্নিত হয়েছে।`,
      targetPortal: 'cleaner',
      targetTab: 'collection',
      zoneId: params.zoneId,
      relatedId: params.recordId,
      relatedRecordType: 'wasteCollectionRecord',
      actorName: params.actorName,
    },
  ]);
}

