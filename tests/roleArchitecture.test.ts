import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getRoleLabel } from '../src/constants/i18n';
import {
  buildInitialUserProfilePayload,
  isBootstrappedSuperAdminEmail,
} from '../src/services/auth/authService';
import {
  formatRoleLabel,
  resolveEffectiveRoleState,
  resolvePrimaryRole,
  resolveVolunteerApprovalRoles,
  toCanonicalRoles,
  validateAdminRoleEdit,
} from '../src/utils/workflow';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('Scenario 1: Plain signed-in user without userRoles doc resolves unassigned with zero roles (no participant fallback)', () => {
  const state = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: true,
    roleDocRoles: null,
    roleLoadError: null,
    isBootstrappedSuperAdmin: false,
    volunteerStatus: null,
  });
  assert.deepEqual(state.rawRoles, []);
  assert.deepEqual(state.effectiveRoles, []);
  assert.equal(state.highestPortal, null);
  assert.equal(state.primaryRole, 'unassigned');
  assert.equal(state.isAdmin, false);
  assert.equal(state.isSuperAdmin, false);

  const authServiceCode = readProjectFile('src/services/auth/authService.ts');
  assert.match(authServiceCode, /export async function loginWithEmail[\s\S]*?assignParticipantRole: false/);
  assert.match(authServiceCode, /assignParticipantRole: Boolean\(defaults\?\.assignParticipantRole\)/);

  const authPageCode = readProjectFile('src/pages/AuthPage.tsx');
  assert.match(authPageCode, /assignParticipantRole: mode === 'register'/);
});

test('Scenario 2 & 3: Explicit Participant registration grants participant-only access with zero Volunteer/Admin portals', () => {
  const state = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: true,
    roleDocRoles: ['participant'],
    roleLoadError: null,
    isBootstrappedSuperAdmin: false,
    volunteerStatus: null,
  });
  assert.deepEqual(state.rawRoles, ['participant']);
  assert.deepEqual(state.effectiveRoles, ['participant']);
  assert.equal(state.highestPortal, 'participant');
  assert.equal(state.primaryRole, 'participant');
  assert.equal(state.isAdmin, false);
  assert.equal(state.isSuperAdmin, false);

  const authServiceCode = readProjectFile('src/services/auth/authService.ts');
  assert.match(authServiceCode, /export async function registerWithEmail[\s\S]*?assignParticipantRole: true/);
  assert.match(authServiceCode, /export async function completeParticipantRegistration[\s\S]*?roles: \['participant'\]/);
});

test('Scenario 4: Cleaner application starts pending with zero participant or cleaner escalation', () => {
  const pendingState = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: true,
    roleDocRoles: null,
    roleLoadError: null,
    isBootstrappedSuperAdmin: false,
    volunteerStatus: 'pending',
  });
  assert.deepEqual(pendingState.effectiveRoles, []);
  assert.equal(pendingState.highestPortal, null);
  assert.equal(pendingState.primaryRole, 'pending_volunteer');
  assert.equal(formatRoleLabel(pendingState.primaryRole), 'Cleaner Applicant (Pending)');
  assert.equal(getRoleLabel('bn', pendingState.primaryRole), 'পরিচ্ছন্নতাকর্মী আবেদনকারী (অপেক্ষমাণ)');

  const authServiceCode = readProjectFile('src/services/auth/authService.ts');
  assert.match(
    authServiceCode,
    /export async function registerVolunteerWithEmail[\s\S]*?assignParticipantRole: false[\s\S]*?volunteer_status: 'pending'/
  );

  const applyPageCode = readProjectFile('src/pages/VolunteerApplyPage.tsx');
  assert.match(applyPageCode, /loginWithGoogle\(\{[\s\S]*?assignParticipantRole: false/);
  assert.match(applyPageCode, /assignParticipantRole: false/);
});

test('Scenario 5 & 6: Cleaner-only Admin approval assigns [cleaner] ONLY with zero participant or admin escalation', () => {
  const nextRoles = resolveVolunteerApprovalRoles([], 'approved');
  assert.deepEqual(nextRoles, ['cleaner']);

  const state = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: true,
    roleDocRoles: nextRoles,
    roleLoadError: null,
    isBootstrappedSuperAdmin: false,
    volunteerStatus: 'approved',
  });
  assert.deepEqual(state.rawRoles, ['cleaner']);
  assert.deepEqual(state.effectiveRoles, ['cleaner']);
  assert.equal(state.highestPortal, 'cleaner');
  assert.equal(state.primaryRole, 'cleaner');
  assert.equal(state.isAdmin, false);
  assert.equal(state.isSuperAdmin, false);
});

test('Scenario 7: Approving an existing Participant as Cleaner assigns clean [cleaner] single operational role and blocks Admin auto-conversion', () => {
  const nextRoles = resolveVolunteerApprovalRoles(['participant'], 'approved');
  assert.deepEqual(nextRoles, ['cleaner']);

  assert.throws(() => resolveVolunteerApprovalRoles(['admin'], 'approved'));
  assert.throws(() => resolveVolunteerApprovalRoles(['super_admin'], 'approved'));

  const state = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: true,
    roleDocRoles: nextRoles,
    roleLoadError: null,
    isBootstrappedSuperAdmin: false,
    volunteerStatus: 'approved',
  });
  assert.deepEqual(state.effectiveRoles, ['cleaner']);
  assert.equal(state.highestPortal, 'cleaner');
  assert.equal(state.primaryRole, 'cleaner');
  assert.equal(state.isAdmin, false);
});

test('Scenario 8: Admin-only account gets [admin] ONLY with no auto-bundled volunteer or participant role', () => {
  assert.deepEqual(toCanonicalRoles(['admin']), ['admin']);
  const state = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: true,
    roleDocRoles: ['admin'],
    roleLoadError: null,
    isBootstrappedSuperAdmin: false,
    volunteerStatus: null,
  });
  assert.deepEqual(state.rawRoles, ['admin']);
  assert.deepEqual(state.effectiveRoles, ['admin']);
  assert.equal(state.highestPortal, 'admin');
  assert.equal(state.primaryRole, 'admin');
  assert.equal(state.isAdmin, true);
  assert.equal(state.isSuperAdmin, false);
});

test('Scenario 9: Bootstrap Super Admin resolves super_admin and admin portal ONLY unless holding other explicit roles', () => {
  assert.equal(isBootstrappedSuperAdminEmail('www.gamingstsr1000@gmail.com'), true);
  assert.equal(isBootstrappedSuperAdminEmail('other@baust.edu.bd'), false);

  const state = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: true,
    roleDocRoles: null,
    roleLoadError: null,
    isBootstrappedSuperAdmin: true,
    volunteerStatus: null,
  });
  assert.deepEqual(state.rawRoles, ['super_admin']);
  assert.deepEqual(state.effectiveRoles, ['admin']);
  assert.equal(state.highestPortal, 'admin');
  assert.equal(state.primaryRole, 'super_admin');
  assert.equal(state.isAdmin, true);
  assert.equal(state.isSuperAdmin, true);

  const authServiceCode = readProjectFile('src/services/auth/authService.ts');
  assert.match(
    authServiceCode,
    /export async function ensureBootstrappedSuperAdminRoleDoc[\s\S]*?roles: \['super_admin'\]/
  );
  assert.equal(
    /ensureBootstrappedSuperAdminRoleDoc[\s\S]*?'participant'/.test(authServiceCode),
    false
  );
});

test('Scenario 10 & 11: Regular Admin is denied assigning admin/super_admin and denied modifying own userRoles', () => {
  const grantAdminAttempt = validateAdminRoleEdit({
    actorUid: 'admin_1',
    actorIsSuperAdmin: false,
    targetUid: 'user_2',
    targetCurrentRoles: ['participant'],
    nextRoles: ['participant', 'admin'],
  });
  assert.equal(grantAdminAttempt.ok, false);

  const grantSuperAttempt = validateAdminRoleEdit({
    actorUid: 'admin_1',
    actorIsSuperAdmin: false,
    targetUid: 'user_2',
    targetCurrentRoles: [],
    nextRoles: ['super_admin'],
  });
  assert.equal(grantSuperAttempt.ok, false);

  const editExistingAdminAttempt = validateAdminRoleEdit({
    actorUid: 'admin_1',
    actorIsSuperAdmin: false,
    targetUid: 'admin_2',
    targetCurrentRoles: ['admin'],
    nextRoles: ['participant'],
  });
  assert.equal(editExistingAdminAttempt.ok, false);

  const selfEditAttempt = validateAdminRoleEdit({
    actorUid: 'admin_1',
    actorIsSuperAdmin: false,
    targetUid: 'admin_1',
    targetCurrentRoles: ['admin'],
    nextRoles: ['admin', 'cleaner'],
  });
  assert.equal(selfEditAttempt.ok, false);

  const validNonAdminEdit = validateAdminRoleEdit({
    actorUid: 'admin_1',
    actorIsSuperAdmin: false,
    targetUid: 'user_2',
    targetCurrentRoles: ['participant'],
    nextRoles: ['cleaner'],
  });
  assert.equal(validNonAdminEdit.ok, true);
});

test('Scenario 12: Super Admin can assign/revoke admin and super_admin for others, but cannot strip self or bootstrap owner', () => {
  const assignAdmin = validateAdminRoleEdit({
    actorUid: 'super_1',
    actorIsSuperAdmin: true,
    targetUid: 'user_2',
    targetCurrentRoles: ['participant'],
    nextRoles: ['participant', 'admin'],
  });
  assert.equal(assignAdmin.ok, true);

  const revokeAdmin = validateAdminRoleEdit({
    actorUid: 'super_1',
    actorIsSuperAdmin: true,
    targetUid: 'admin_2',
    targetCurrentRoles: ['admin'],
    nextRoles: [],
  });
  assert.equal(revokeAdmin.ok, true);

  const stripSelf = validateAdminRoleEdit({
    actorUid: 'super_1',
    actorIsSuperAdmin: true,
    targetUid: 'super_1',
    targetCurrentRoles: ['super_admin'],
    nextRoles: ['participant'],
  });
  assert.equal(stripSelf.ok, false);

  const stripBootstrapOwner = validateAdminRoleEdit({
    actorUid: 'super_2',
    actorIsSuperAdmin: true,
    targetUid: 'super_owner',
    targetCurrentRoles: ['super_admin'],
    nextRoles: ['admin'],
    isBootstrappedTarget: true,
  });
  assert.equal(stripBootstrapOwner.ok, false);
});

test('Scenario 13: Cleaner suspension or rejection revokes cleaner/volunteer roles while preserving participant if present', () => {
  assert.deepEqual(resolveVolunteerApprovalRoles(['cleaner'], 'suspended'), []);
  assert.deepEqual(resolveVolunteerApprovalRoles(['volunteer'], 'rejected'), []);
  assert.deepEqual(resolveVolunteerApprovalRoles(['participant', 'cleaner'], 'suspended'), [
    'participant',
  ]);
  assert.deepEqual(resolveVolunteerApprovalRoles(['participant', 'volunteer'], 'rejected'), [
    'participant',
  ]);

  const suspendedState = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: true,
    roleDocRoles: [],
    roleLoadError: null,
    isBootstrappedSuperAdmin: false,
    volunteerStatus: 'suspended',
  });
  assert.deepEqual(suspendedState.effectiveRoles, []);
  assert.equal(suspendedState.primaryRole, 'suspended_volunteer');
  assert.equal(suspendedState.highestPortal, null);
});

test('Scenario 14: Missing userRoles or roleLoadError resolves zero roles and NEVER defaults to participant', () => {
  assert.equal(resolvePrimaryRole([]), null);
  assert.deepEqual(toCanonicalRoles([]), []);

  const erroredState = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: true,
    roleDocRoles: ['participant', 'admin'],
    roleLoadError: 'permission-denied',
    isBootstrappedSuperAdmin: false,
    volunteerStatus: null,
  });
  assert.deepEqual(erroredState.rawRoles, []);
  assert.deepEqual(erroredState.effectiveRoles, []);
  assert.equal(erroredState.highestPortal, null);
  assert.equal(erroredState.primaryRole, 'unassigned');
  assert.equal(erroredState.isAdmin, false);

  const authCtxCode = readProjectFile('src/context/AuthContext.tsx');
  assert.equal(/new Set<CanonicalRole>\(\['participant'\]\)/.test(authCtxCode), false);

  const appCode = readProjectFile('src/App.tsx');
  assert.match(appCode, /if \(user && roleLoadError\)/);
  assert.match(appCode, /CompleteRegistrationView/);
});

test('Scenario 15: Demo volunteer cleanup/rules isolate is_demo_seed writes and skip userRoles injection', () => {
  const opsCode = readProjectFile('src/services/firestore/operationsService.ts');
  assert.match(opsCode, /const isDemoVol =[\s\S]*?is_demo_seed[\s\S]*?demo_vol_/);
  assert.match(opsCode, /if \(!isDemoVol\)/);

  const rulesCode = readProjectFile('firestore.rules');
  assert.match(
    rulesCode,
    /match \/volunteers\/\{volunteerId\}[\s\S]*?allow delete: if isActiveVerifiedUser\(\) && isSuperAdmin\(\) && isValidId\(volunteerId\) && existing\(\)\.is_demo_seed == true;/
  );

  const payload = buildInitialUserProfilePayload({
    uid: 'plain_google_user',
    email: 'student@baust.edu.bd',
    displayName: 'Rafiq Hasan',
    emailVerified: true,
  });
  assert.equal('roles' in payload, false);
  assert.equal(payload.total_points, 0);
  assert.equal(payload.is_demo_seed, false);
});

test('Scenario 16 & 17: Unverified email blocks elevated roles and system config auto-seed stays gated to isSuperAdmin', () => {
  const unverifiedCleaner = resolveEffectiveRoleState({
    isSignedIn: true,
    emailVerified: false,
    roleDocRoles: ['participant', 'cleaner', 'volunteer', 'admin', 'super_admin'],
    roleLoadError: null,
    isBootstrappedSuperAdmin: true,
    volunteerStatus: 'approved',
  });
  assert.deepEqual(unverifiedCleaner.rawRoles, ['participant']);
  assert.deepEqual(unverifiedCleaner.effectiveRoles, ['participant']);
  assert.equal(unverifiedCleaner.isAdmin, false);
  assert.equal(unverifiedCleaner.isSuperAdmin, false);

  const authCtxCode = readProjectFile('src/context/AuthContext.tsx');
  assert.match(
    authCtxCode,
    /emailVerified &&[\s\S]*?isSuperAdmin &&[\s\S]*?initializeCorePlatformDefaults\(\)/
  );

  const unifiedAdminCode = readProjectFile('src/features/admin/UnifiedAdminPortal.tsx');
  assert.match(unifiedAdminCode, /disabled=\{busy \|\| !isSuperAdmin\}/);
});
