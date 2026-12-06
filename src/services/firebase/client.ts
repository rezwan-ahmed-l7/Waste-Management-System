import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const FIREBASE_META = {
  projectId: firebaseConfig.projectId,
  databaseId: firebaseConfig.firestoreDatabaseId,
  authDomain: firebaseConfig.authDomain,
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFriendlyFirestoreError(err: unknown, lang: 'en' | 'bn' = 'en'): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed.error) {
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return lang === 'bn'
          ? 'এই কার্যক্রমের জন্য পর্যাপ্ত অনুমতি নেই। অনুগ্রহ করে নিশ্চিত করুন আপনার ইমেইল যাচাইকৃত এবং প্রয়োজনীয় ভূমিকা সক্রিয় রয়েছে।'
          : `Permission denied for ${parsed.operationType ?? 'operation'} on ${parsed.path ?? 'database'}. Ensure your account is email-verified and has the required role.`;
      }
      if (parsed.error.includes('Quota exceeded')) {
        return lang === 'bn'
          ? 'ফায়ারস্টোরের দৈনিক কোটা পূর্ণ হয়েছে। অনুগ্রহ করে পরে আবার চেষ্টা করুন।'
          : 'Firestore free-tier daily quota exceeded. Please try again tomorrow or review quota usage in Firebase Console.';
      }
      return parsed.error;
    }
  } catch {
    // Plain error message
  }
  if (raw.includes('Missing or insufficient permissions') && lang === 'bn') {
    return 'এই কার্যক্রমের জন্য পর্যাপ্ত অনুমতি নেই। অনুগ্রহ করে নিশ্চিত করুন আপনার অ্যাকাউন্ট যাচাইকৃত।';
  }
  return raw;
}

export type ConnectionStatus = 'checking' | 'connected' | 'offline' | 'error';

export async function testConnection(): Promise<{
  status: ConnectionStatus;
  message?: string;
}> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { status: 'connected' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return {
        status: 'offline',
        message: 'Unable to reach Firestore server (client appears offline).',
      };
    }
    if (message.includes('Missing or insufficient permissions')) {
      return { status: 'connected' };
    }
    return { status: 'error', message };
  }
}
