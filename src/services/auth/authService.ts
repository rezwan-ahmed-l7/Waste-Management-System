import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { BOOTSTRAPPED_SUPER_ADMIN_EMAIL } from '../../constants/points';
import { sanitizeMultilineText, sanitizeText } from '../../schemas/validation';
import { LanguageCode, UserProfile, UserRoleDoc, UserRoleName, VolunteerReviewEvent } from '../../types/models';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import { notifyAdminsOnVolunteerApplication } from '../firestore/notificationsService';

export interface RegisterInput {
  email: string;
  password: string;
  fullName: string;
  universityId: string;
  department: string;
  studentId?: string;
  phone?: string;
}

export interface RegisterVolunteerInput extends RegisterInput {
  studentId: string;
  phone: string;
  motivation: string;
  preferredStationId?: string;
  availability: string;
}

export function translateAuthError(error: unknown, lang: LanguageCode = 'en'): string {
  const code = (error as { code?: string })?.code ?? '';
  const msg = error instanceof Error ? error.message : String(error);
  switch (code) {
    case 'auth/email-already-in-use':
      return lang === 'bn'
        ? 'এই ইমেইলে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে। অনুগ্রহ করে সাইন ইন করুন অথবা পাসওয়ার্ড রিসেট করুন।'
        : 'An account with this email already exists. Please sign in or reset your password.';
    case 'auth/invalid-email':
      return lang === 'bn' ? 'অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা লিখুন।' : 'Please enter a valid email address.';
    case 'auth/weak-password':
      return lang === 'bn' ? 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' : 'Password must be at least 6 characters long.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return lang === 'bn'
        ? 'ইমেইল বা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে তথ্য যাচাই করে আবার চেষ্টা করুন।'
        : 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/too-many-requests':
      return lang === 'bn'
        ? 'অতিরিক্ত প্রচেষ্টার কারণে সাময়িকভাবে বন্ধ রাখা হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।'
        : 'Too many attempts. Please wait a few minutes before trying again.';
    case 'auth/popup-closed-by-user':
      return lang === 'bn'
        ? 'সাইন-ইন সম্পন্ন হওয়ার আগেই পপআপ উইন্ডো বন্ধ হয়ে গেছে।'
        : 'Sign-in popup was closed before completion.';
    case 'auth/popup-blocked':
      return lang === 'bn'
        ? 'ব্রাউজার গুগল সাইন-ইন পপআপ ব্লক করেছে। অনুগ্রহ করে পপআপ অনুমতি দিয়ে আবার চেষ্টা করুন।'
        : 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
    case 'auth/cancelled-popup-request':
      return lang === 'bn'
        ? 'আরেকটি সাইন-ইন পপআপ চালু থাকায় পূর্বের অনুরোধ বাতিল হয়েছে।'
        : 'Previous sign-in popup request was cancelled. Please try again.';
    case 'auth/account-exists-with-different-credential':
      return lang === 'bn'
        ? 'এই ইমেইলটি ভিন্ন লগইন পদ্ধতিতে নিবন্ধিত। অনুগ্রহ করে পূর্বের পদ্ধতিতে সাইন ইন করুন।'
        : 'An account already exists with the same email using a different sign-in method.';
    case 'auth/network-request-failed':
      return lang === 'bn'
        ? 'নেটওয়ার্ক সংযোগ ব্যর্থ হয়েছে। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
        : 'Network error during authentication. Check your connection and try again.';
    case 'auth/operation-not-allowed':
      return lang === 'bn'
        ? 'ফায়ারবেস কনসোলে ইমেইল/পাসওয়ার্ড সাইন-ইন সক্রিয় নয়। অনুগ্রহ করে গুগল দিয়ে সাইন ইন করুন।'
        : 'Email/Password sign-in is not yet enabled in Firebase Console -> Authentication -> Sign-in method. Enable Email/Password there, or sign in with Google.';
    default:
      if (msg.includes('Missing or insufficient permissions') && lang === 'bn') {
        return 'ফায়ারস্টোর প্রোফাইল সংরক্ষণে অনুমতি সমস্যা হয়েছে। অনুগ্রহ করে আবার গুগল সাইন-ইন চেষ্টা করুন।';
      }
      return msg || (lang === 'bn' ? 'প্রমাণীকরণ ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।' : 'Authentication failed. Please try again.');
  }
}

export function isBootstrappedSuperAdminEmail(email?: string | null): boolean {
  return Boolean(
    email && email.trim().toLowerCase() === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase()
  );
}

export interface InitialProfileBuildInput {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  emailVerified: boolean;
  defaults?: {
    fullName?: string;
    universityId?: string;
    department?: string;
    studentId?: string;
    phone?: string;
  };
}

export function buildInitialUserProfilePayload(
  input: InitialProfileBuildInput
): Record<string, unknown> {
  const rawName = sanitizeText(
    input.defaults?.fullName ||
      input.displayName ||
      input.email?.split('@')[0] ||
      'Participant',
    100
  );
  const fullName = rawName.length >= 2 ? rawName : 'Participant';

  const rawUni = sanitizeText(input.defaults?.universityId || 'baust', 128);
  const universityId = /^[a-zA-Z0-9_-]+$/.test(rawUni) ? rawUni : 'baust';

  const rawDept = sanitizeText(input.defaults?.department || 'CSE', 80);
  const department = rawDept.length >= 1 ? rawDept : 'CSE';

  const rawEmail = sanitizeText(input.email || `${input.uid}@greenfest.local`, 160);
  const email = rawEmail.length >= 3 ? rawEmail : `${input.uid}@greenfest.local`;

  const payload: Record<string, unknown> = {
    uid: input.uid,
    full_name: fullName,
    email,
    university_id: universityId,
    department,
    account_status: input.emailVerified ? 'active' : 'pending_verification',
    email_verified: Boolean(input.emailVerified),
    total_points: 0,
    total_verified_weight: 0,
    is_deleted: false,
    is_demo_seed: false,
  };

  if (input.defaults?.studentId?.trim()) {
    payload.student_id = sanitizeText(input.defaults.studentId, 40);
  }
  if (input.defaults?.phone?.trim()) {
    payload.phone = sanitizeText(input.defaults.phone, 32);
  }

  return payload;
}

function isTransientPermissionError(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 'permission-denied' ||
    code === 'unauthenticated' ||
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('permission-denied')
  );
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function initializeUserProfileIfMissing(
  user: User,
  defaults?: {
    fullName?: string;
    universityId?: string;
    department?: string;
    studentId?: string;
    phone?: string;
    assignParticipantRole?: boolean;
  }
): Promise<UserProfile> {
  const userRef = doc(db, 'users', user.uid);
  const retryDelays = [150, 350, 700];
  let lastOp: OperationType = OperationType.WRITE;

  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      if (typeof auth.authStateReady === 'function') {
        await auth.authStateReady().catch(() => {});
      }

      // Force-refresh ID token so Firestore rules receive up-to-date auth & email_verified claims
      const tokenResult = await user.getIdTokenResult(true);
      const tokenEmailVerified = Boolean(tokenResult.claims?.email_verified);

      lastOp = OperationType.GET;
      const quickSnap = await getDoc(userRef);
      let profile: UserProfile;

      if (quickSnap.exists()) {
        profile = { ...(quickSnap.data() as UserProfile), uid: quickSnap.id };
      } else {
        const basePayload = buildInitialUserProfilePayload({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          emailVerified: tokenEmailVerified,
          defaults,
        });

        lastOp = OperationType.WRITE;
        profile = await runTransaction(db, async (tx) => {
          const existingSnap = await tx.get(userRef);
          if (existingSnap.exists()) {
            return { ...(existingSnap.data() as UserProfile), uid: existingSnap.id };
          }

          const newProfile: Record<string, unknown> = {
            ...basePayload,
            created_at: serverTimestamp(),
            updated_at: serverTimestamp(),
          };

          tx.set(userRef, newProfile);
          return newProfile as unknown as UserProfile;
        });
      }

      // Only explicit Participant registration assigns the Participant role.
      // Plain login and Volunteer application MUST NOT create userRoles/{uid} with ['participant'].
      if (defaults?.assignParticipantRole && !isBootstrappedSuperAdminEmail(user.email)) {
        const roleRef = doc(db, 'userRoles', user.uid);
        const roleRetryDelays = [150, 350, 700];
        for (let roleAttempt = 0; roleAttempt <= roleRetryDelays.length; roleAttempt++) {
          try {
            const roleSnap = await getDoc(roleRef);
            if (!roleSnap.exists()) {
              await setDoc(roleRef, {
                uid: user.uid,
                roles: ['participant'] as UserRoleName[],
                assigned_station_ids: [],
                assigned_zones: [],
                assigned_by: user.uid,
                updated_at: serverTimestamp(),
              });
            }
            break;
          } catch (roleErr) {
            if (roleAttempt < roleRetryDelays.length && isTransientPermissionError(roleErr)) {
              await waitMs(roleRetryDelays[roleAttempt]);
              await user.getIdToken(true).catch(() => {});
              continue;
            }
            console.warn('Participant role initialization deferred after retries:', roleErr);
            break;
          }
        }
      }

      return profile;
    } catch (err) {
      if (attempt < retryDelays.length && isTransientPermissionError(err)) {
        await waitMs(retryDelays[attempt]);
        await user.getIdToken(true).catch(() => {});
        continue;
      }
      handleFirestoreError(err, lastOp, `users/${user.uid}`);
    }
  }
  handleFirestoreError(new Error('Profile initialization exhausted retries'), lastOp, `users/${user.uid}`);
}

export async function completeParticipantRegistration(
  user: User,
  input: {
    fullName: string;
    universityId: string;
    department: string;
    studentId?: string;
    phone?: string;
  }
): Promise<void> {
  const cleanName = sanitizeText(input.fullName, 100);
  const cleanUni = /^[a-zA-Z0-9_-]+$/.test(sanitizeText(input.universityId || 'baust', 128))
    ? sanitizeText(input.universityId || 'baust', 128)
    : 'baust';
  const cleanDept = sanitizeText(input.department || 'CSE', 80);
  const cleanStudentId = sanitizeText(input.studentId || '', 40);
  const cleanPhone = sanitizeText(input.phone || '', 32);

  await initializeUserProfileIfMissing(user, {
    fullName: cleanName,
    universityId: cleanUni,
    department: cleanDept,
    studentId: cleanStudentId,
    phone: cleanPhone,
    assignParticipantRole: false,
  });

  const userRef = doc(db, 'users', user.uid);
  const userSnap = await getDoc(userRef);
  if (userSnap.exists() && (userSnap.data() as UserProfile).account_status !== 'suspended') {
    await updateDoc(userRef, {
      full_name: cleanName.length >= 2 ? cleanName : (userSnap.data() as UserProfile).full_name,
      university_id: cleanUni,
      department: cleanDept.length >= 1 ? cleanDept : 'CSE',
      ...(cleanStudentId ? { student_id: cleanStudentId } : {}),
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      updated_at: serverTimestamp(),
    });
  }

  if (isBootstrappedSuperAdminEmail(user.email)) {
    return;
  }

  const roleRef = doc(db, 'userRoles', user.uid);
  try {
    const roleSnap = await getDoc(roleRef);
    if (!roleSnap.exists()) {
      await setDoc(roleRef, {
        uid: user.uid,
        roles: ['participant'] as UserRoleName[],
        assigned_station_ids: [],
        assigned_zones: [],
        assigned_by: user.uid,
        updated_at: serverTimestamp(),
      });
      return;
    }
    const existingRoles = (roleSnap.data() as UserRoleDoc).roles || [];
    if (!existingRoles.includes('participant')) {
      throw new Error(
        'Your account already has a role assignment managed by Admins. Ask an Admin to add Participant access in Users & Roles.'
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('already has a role assignment')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `userRoles/${user.uid}`);
  }
}

export async function ensureBootstrappedSuperAdminRoleDoc(user: User): Promise<void> {
  if (!user.emailVerified || !isBootstrappedSuperAdminEmail(user.email)) return;
  const roleRef = doc(db, 'userRoles', user.uid);
  const retryDelays = [150, 350, 700];
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      const snap = await getDoc(roleRef);
      if (!snap.exists()) {
        await setDoc(roleRef, {
          uid: user.uid,
          roles: ['super_admin'] as UserRoleName[],
          assigned_station_ids: [],
          assigned_zones: [],
          assigned_by: user.uid,
          updated_at: serverTimestamp(),
        });
        return;
      }
      const existing = snap.data() as UserRoleDoc;
      if (!existing.roles?.includes('super_admin')) {
        const merged = Array.from(
          new Set<UserRoleName>(['super_admin', ...(existing.roles || [])])
        );
        await updateDoc(roleRef, {
          roles: merged,
          assigned_by: user.uid,
          updated_at: serverTimestamp(),
        });
      }
      return;
    } catch (err) {
      if (attempt < retryDelays.length && isTransientPermissionError(err)) {
        await waitMs(retryDelays[attempt]);
        await user.getIdToken(true).catch(() => {});
        continue;
      }
      console.warn('Super Admin role doc sync deferred:', err);
      return;
    }
  }
}

export async function registerWithEmail(input: RegisterInput): Promise<User> {
  await setPersistence(auth, browserLocalPersistence);
  const credential = await createUserWithEmailAndPassword(
    auth,
    input.email.trim(),
    input.password
  );
  const user = credential.user;

  await updateProfile(user, {
    displayName: sanitizeText(input.fullName, 100),
  });
  await user.getIdToken(true);

  await initializeUserProfileIfMissing(user, {
    fullName: input.fullName,
    universityId: input.universityId,
    department: input.department,
    studentId: input.studentId,
    phone: input.phone,
    assignParticipantRole: true,
  });

  await sendEmailVerification(user);
  return user;
}

export async function registerVolunteerWithEmail(
  input: RegisterVolunteerInput
): Promise<User> {
  await setPersistence(auth, browserLocalPersistence);
  const credential = await createUserWithEmailAndPassword(
    auth,
    input.email.trim(),
    input.password
  );
  const user = credential.user;

  const rawName = sanitizeText(input.fullName, 100);
  const safeName = rawName.length >= 2 ? rawName : 'Cleaner Applicant';
  const rawUni = sanitizeText(input.universityId || 'baust', 128);
  const safeUni = /^[a-zA-Z0-9_-]+$/.test(rawUni) ? rawUni : 'baust';

  await updateProfile(user, {
    displayName: safeName,
  });
  await user.getIdToken(true);

  await initializeUserProfileIfMissing(user, {
    fullName: safeName,
    universityId: safeUni,
    department: input.department,
    studentId: input.studentId,
    phone: input.phone,
    assignParticipantRole: false,
  });

  const nowIso = new Date().toISOString();
  const initialReviewHistory: VolunteerReviewEvent[] = [
    {
      decision: 'applied',
      reviewed_by: user.uid,
      reviewed_by_name: safeName,
      reason: sanitizeMultilineText(input.motivation, 300),
      timestamp_iso: nowIso,
    },
  ];

  // Create Volunteer Application record strictly in pending status (never grants active volunteer or participant role)
  const volRef = doc(db, 'volunteers', user.uid);
  try {
    await setDoc(volRef, {
      uid: user.uid,
      display_name: safeName,
      email: sanitizeText(input.email.trim(), 160),
      university_id: safeUni,
      department: sanitizeText(input.department || 'CSE', 80),
      student_id: sanitizeText(input.studentId, 40),
      phone: sanitizeText(input.phone, 32),
      motivation: sanitizeMultilineText(input.motivation, 500),
      ...(input.preferredStationId?.trim()
        ? { preferred_station_id: sanitizeText(input.preferredStationId, 128) }
        : {}),
      assigned_station_ids: [],
      assigned_zones: [],
      volunteer_status: 'pending',
      availability: sanitizeText(input.availability || 'Flexible fest schedule', 160),
      review_history: initialReviewHistory,
      is_deleted: false,
      is_demo_seed: false,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `volunteers/${user.uid}`);
  }

  void notifyAdminsOnVolunteerApplication({
    applicantUid: user.uid,
    applicantName: safeName,
    isReapplication: false,
    attemptKey: String(Date.now()),
  });

  await sendEmailVerification(user);
  return user;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  await setPersistence(auth, browserLocalPersistence);
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  await credential.user.reload();
  const refreshed = auth.currentUser || credential.user;
  await refreshed.getIdToken(true);
  await initializeUserProfileIfMissing(refreshed, { assignParticipantRole: false });
  await ensureBootstrappedSuperAdminRoleDoc(refreshed);
  return refreshed;
}

export async function loginWithGoogle(defaults?: {
  fullName?: string;
  universityId?: string;
  department?: string;
  studentId?: string;
  phone?: string;
  assignParticipantRole?: boolean;
}): Promise<User> {
  await setPersistence(auth, browserLocalPersistence);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(auth, provider);
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady().catch(() => {});
  }
  await credential.user.reload().catch(() => {});
  const currentUser = auth.currentUser || credential.user;
  await currentUser.getIdToken(true);
  await initializeUserProfileIfMissing(currentUser, {
    ...defaults,
    assignParticipantRole: Boolean(defaults?.assignParticipantRole),
  });
  await ensureBootstrappedSuperAdminRoleDoc(currentUser);
  return currentUser;
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export async function resendVerification(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('No authenticated user session found.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function reloadAndSyncEmailVerification(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) return false;
  await user.reload();
  await user.getIdToken(true);
  const current = auth.currentUser;
  if (!current) return false;

  if (current.emailVerified) {
    const userRef = doc(db, 'users', current.uid);
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        if (data.account_status === 'suspended') {
          return current.emailVerified;
        }
        if (!data.email_verified) {
          await updateDoc(userRef, {
            email_verified: true,
            account_status: 'active',
            updated_at: serverTimestamp(),
          });
        }
      } else {
        await initializeUserProfileIfMissing(current, { assignParticipantRole: false });
      }
      await ensureBootstrappedSuperAdminRoleDoc(current);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${current.uid}`);
    }
  }
  return current.emailVerified;
}

export async function fetchUserRole(uid: string): Promise<UserRoleDoc | null> {
  try {
    const snap = await getDoc(doc(db, 'userRoles', uid));
    return snap.exists() ? (snap.data() as UserRoleDoc) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `userRoles/${uid}`);
  }
}

export async function updateOwnProfile(
  uid: string,
  updates: {
    full_name: string;
    phone?: string;
    department: string;
    student_id?: string;
    university_id: string;
  }
): Promise<void> {
  const userRef = doc(db, 'users', uid);
  const cleanName = sanitizeText(updates.full_name, 100);
  const cleanPhone = sanitizeText(updates.phone || '', 32);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists() && (snap.data() as UserProfile).account_status === 'suspended') {
      throw new Error('Your account is currently suspended. Profile edits are disabled.');
    }
    await updateDoc(userRef, {
      full_name: cleanName,
      phone: cleanPhone,
      department: sanitizeText(updates.department, 80),
      student_id: sanitizeText(updates.student_id || '', 40),
      university_id: sanitizeText(updates.university_id, 128),
      updated_at: serverTimestamp(),
    });

    // Sync volunteer display_name & phone if a volunteer profile exists for this UID
    const volRef = doc(db, 'volunteers', uid);
    const volSnap = await getDoc(volRef).catch(() => null);
    if (volSnap?.exists()) {
      await updateDoc(volRef, {
        display_name: cleanName,
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        updated_at: serverTimestamp(),
      }).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}
