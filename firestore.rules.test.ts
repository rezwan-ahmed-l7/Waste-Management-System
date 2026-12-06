import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Static Security Rules & Mirror Parity Test Suite.
 *
 * Note: Java / Firebase Local Emulator is not available in this build environment,
 * so this suite executes deterministic static AST/pattern assertions against the
 * synchronized root `/firestore.rules` and `/firebase/firestore.rules` files
 * rather than runtime Firebase Rules Unit Testing emulator calls.
 */

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const mirrorRulesPath = path.resolve(process.cwd(), 'firebase/firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const mirrorRulesText = fs.readFileSync(mirrorRulesPath, 'utf8');

test('Rule parity: root firestore.rules and firebase/firestore.rules remain byte-for-byte identical', () => {
  assert.equal(rulesText, mirrorRulesText);
});

test('Global default-deny safety net is present', () => {
  assert.match(rulesText, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
});

test('Test 1 & 5: Participant and Volunteer cannot verify their own contributions', () => {
  assert.match(
    rulesText,
    /match \/contributions\/\{contributionId\}[\s\S]*?existing\(\)\.participant_uid != request\.auth\.uid/
  );
  assert.match(rulesText, /isVolunteerForStation\(existing\(\)\.station_id\)/);
});

test('Test 2 & 8: Participant cannot change their own role; privileged roles require Super Admin or scoped Admin', () => {
  assert.match(
    rulesText,
    /match \/userRoles\/\{uid\}[\s\S]*?incoming\(\)\.roles\.size\(\) == 1 &&[\s\S]*?incoming\(\)\.roles\[0\] == 'participant'/
  );
  assert.match(rulesText, /match \/userRoles\/\{uid\}[\s\S]*?allow update:[\s\S]*?isSuperAdmin\(\)/);
  assert.match(
    rulesText,
    /match \/users\/\{uid\}[\s\S]*?incoming\(\)\.total_points == 0[\s\S]*?incoming\(\)\.total_verified_weight == 0/
  );
});

test('Test 3 & 12: Participant cannot award points and repeated approval cannot mint double ledger entries', () => {
  assert.match(rulesText, /match \/contributions\/\{contributionId\}[\s\S]*?allow create:[\s\S]*?incoming\(\)\.points_awarded == 0/);
  assert.match(
    rulesText,
    /match \/rewardLedger\/\{ledgerId\}[\s\S]*?!exists\(\/databases\/\$\(database\)\/documents\/rewardLedger\/\$\(ledgerId\)\)/
  );
  assert.match(rulesText, /match \/rewardLedger\/\{ledgerId\}[\s\S]*?isSuperAdmin\(\) \|\|/);
  assert.match(rulesText, /match \/rewardLedger\/\{ledgerId\}[\s\S]*?allow update: if false;/);
});

test('Test 4 & 6: Volunteer cannot approve final contributions, mint points, or alter completed verifications', () => {
  assert.match(
    rulesText,
    /match \/contributions\/\{contributionId\}[\s\S]*?incoming\(\)\.points_awarded == 0[\s\S]*?!\( 'approved_by' in incoming\(\) \)[\s\S]*?\(incoming\(\)\.get\('status', ''\) == 'pending_admin_review'/
  );
  assert.match(
    rulesText,
    /existing\(\)\.get\('status', 'pending_volunteer_verification'\) in \['pending_volunteer_verification', 'returned_for_reverification'\]/
  );
  assert.match(
    rulesText,
    /match \/publicLeaderboard\/\{entryId\}[\s\S]*?allow update:[\s\S]*?\(isSuperAdmin\(\) \|\| \(isAdmin\(\) && incoming\(\)\.is_demo_seed == existing\(\)\.is_demo_seed\)\);/
  );
});

test('Test 7: Regular Admin cannot assign admin/super_admin, self-modify roles, alter admin accounts, or write system config while retaining non-self Stage 2 approval', () => {
  assert.match(rulesText, /!existing\(\)\.roles\.hasAny\(\['admin', 'super_admin'\]\)/);
  assert.match(rulesText, /!incoming\(\)\.roles\.hasAny\(\['admin', 'super_admin'\]\)/);
  assert.match(
    rulesText,
    /match \/userRoles\/\{uid\}[\s\S]*?allow update:[\s\S]*?isAdmin\(\) &&[\s\S]*?uid != request\.auth\.uid &&[\s\S]*?!existing\(\)\.roles\.hasAny\(\['admin', 'super_admin'\]\) &&[\s\S]*?!incoming\(\)\.roles\.hasAny\(\['admin', 'super_admin'\]\)/
  );
  assert.match(
    rulesText,
    /match \/contributions\/\{contributionId\}[\s\S]*?\(isAdmin\(\) &&[\s\S]*?existing\(\)\.participant_uid != request\.auth\.uid &&[\s\S]*?\(existing\(\)\.get\('status', ''\) != 'approved' && existing\(\)\.verification_status != 'verified'\)/
  );
  assert.match(
    rulesText,
    /match \/system\/\{configId\}[\s\S]*?allow create, update: if isActiveVerifiedUser\(\) && isSuperAdmin\(\)/
  );
});

test('Test 9 & 10: Unauthenticated users cannot read private collections or write operational records', () => {
  assert.match(rulesText, /match \/users\/\{uid\}[\s\S]*?allow get: if isValidId\(uid\) && \(isOwner\(uid\) \|\| isAdmin\(\)\);/);
  assert.match(rulesText, /match \/users\/\{uid\}[\s\S]*?allow list: if isSignedIn\(\) && \(existing\(\)\.uid == request\.auth\.uid \|\| isAdmin\(\)\);/);
  assert.match(rulesText, /match \/auditLogs\/\{auditId\}[\s\S]*?allow get, list: if isAdmin\(\);/);
  assert.match(rulesText, /match \/auditLogs\/\{auditId\}[\s\S]*?allow update, delete: if false;/);
  assert.match(rulesText, /match \/handovers\/\{handoverId\}[\s\S]*?allow get: if isValidId\(handoverId\) && \(isWasteManager\(\) \|\| isAdmin\(\)\);/);
});

test('Test 11: Demo cleanup deletes strictly require active verified isSuperAdmin() and is_demo_seed == true', () => {
  assert.match(
    rulesText,
    /match \/contributions\/\{contributionId\}[\s\S]*?allow delete: if isActiveVerifiedUser\(\) && isSuperAdmin\(\) && isValidId\(contributionId\) && existing\(\)\.is_demo_seed == true;/
  );
  assert.match(
    rulesText,
    /match \/users\/\{uid\}[\s\S]*?allow delete: if isActiveVerifiedUser\(\) && isSuperAdmin\(\) && isValidId\(uid\) && existing\(\)\.is_demo_seed == true;/
  );
  assert.match(
    rulesText,
    /match \/volunteers\/\{volunteerId\}[\s\S]*?allow delete: if isActiveVerifiedUser\(\) && isSuperAdmin\(\) && isValidId\(volunteerId\) && existing\(\)\.is_demo_seed == true;/
  );
});

test('Test 13: Reward stock and user total_points spend require atomic claim + ledger proof', () => {
  assert.match(
    rulesText,
    /match \/rewardCatalog\/\{rewardId\}[\s\S]*?allow update:[\s\S]*?incoming\(\)\.available_quantity == existing\(\)\.available_quantity - 1[\s\S]*?affectedKeys\(\)\.hasOnly\(\['available_quantity', 'updated_at'\]\)/
  );
  assert.match(
    rulesText,
    /match \/rewardClaims\/\{claimId\}[\s\S]*?available_quantity >= 1[\s\S]*?getAfter\(\/databases\/\$\(database\)\/documents\/rewardCatalog\/\$\(incoming\(\)\.reward_id\)\)\.data\.available_quantity ==/
  );
  assert.match(
    rulesText,
    /match \/rewardClaims\/\{claimId\}[\s\S]*?getAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)\.data\.last_claim_id == claimId[\s\S]*?existsAfter\(\/databases\/\$\(database\)\/documents\/rewardLedger\/\$\(claimId\)\)/
  );
  assert.match(
    rulesText,
    /match \/users\/\{uid\}[\s\S]*?'last_claim_id' in incoming\(\)[\s\S]*?existsAfter\(\/databases\/\$\(database\)\/documents\/rewardClaims\/\$\(incoming\(\)\.last_claim_id\)\)[\s\S]*?existsAfter\(\/databases\/\$\(database\)\/documents\/rewardLedger\/\$\(incoming\(\)\.last_claim_id\)\)[\s\S]*?getAfter\(\/databases\/\$\(database\)\/documents\/rewardLedger\/\$\(incoming\(\)\.last_claim_id\)\)\.data\.transaction_type == 'spend'/
  );
});

test('Suspension enforcement: isNotSuspended() & isActiveVerifiedUser() protect writes and block self-suspension', () => {
  assert.match(rulesText, /function isNotSuspended\(\) \{[\s\S]*?account_status != 'suspended'/);
  assert.match(rulesText, /function isActiveVerifiedUser\(\) \{\s*return isEmailVerified\(\) && isNotSuspended\(\);\s*\}/);
  assert.match(
    rulesText,
    /match \/users\/\{uid\}[\s\S]*?allow update:[\s\S]*?\(uid != request\.auth\.uid \|\| incoming\(\)\.account_status == existing\(\)\.account_status\)/
  );
  assert.match(
    rulesText,
    /match \/users\/\{uid\}[\s\S]*?existing\(\)\.account_status != 'suspended'[\s\S]*?affectedKeys\(\)\.hasOnly\(\['full_name', 'phone'/
  );
  assert.match(
    rulesText,
    /match \/rewardClaims\/\{claimId\}[\s\S]*?get\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)\.data\.account_status != 'suspended'/
  );
});

test('No allow list rule calls document get(/databases/...) or isNotSuspended() (prevents invalid Firestore query rules)', () => {
  const listMatches = [...rulesText.matchAll(/allow list:[^;]+;/g)].map((m) => m[0]);
  assert.ok(listMatches.length > 0);
  for (const rule of listMatches) {
    assert.equal(
      /get\(\/databases\/|isNotSuspended\(|isActiveVerifiedUser\(/.test(rule),
      false,
      `allow list rule must not invoke document get() or isNotSuspended(): ${rule}`
    );
  }
});

test('publicStats writes are strictly scoped to global and exclude total_participants for non-admins', () => {
  assert.match(
    rulesText,
    /match \/publicStats\/\{statId\}[\s\S]*?allow create: if isActiveVerifiedUser\(\) && statId == 'global'[\s\S]*?isSuperAdmin\(\);/
  );
  assert.match(
    rulesText,
    /match \/publicStats\/\{statId\}[\s\S]*?allow update: if isActiveVerifiedUser\(\) && statId == 'global'[\s\S]*?\(incoming\(\)\.total_contributions == existing\(\)\.total_contributions \+ 1 &&[\s\S]*?incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\['total_contributions', 'updated_at'\]\)\)/
  );
  const publicStatsSection = rulesText.match(/match \/publicStats\/\{statId\}[\s\S]*?\n    \}/)?.[0] || '';
  assert.equal(publicStatsSection.includes('total_participants'), false);
});

test('qrTokens rules restrict read to Cleaners/Volunteers/Admins and validate creator, active status, station existence, and expiry', () => {
  assert.match(rulesText, /match \/qrTokens\/\{tokenId\}[\s\S]*?allow get, list: if isVolunteer\(\) \|\| isCleaner\(\) \|\| isAdmin\(\);/);
  assert.match(
    rulesText,
    /match \/qrTokens\/\{tokenId\}[\s\S]*?allow create: if isActiveVerifiedUser\(\) && isAdmin\(\)[\s\S]*?incoming\(\)\.created_by == request\.auth\.uid &&[\s\S]*?incoming\(\)\.created_at == request\.time &&[\s\S]*?incoming\(\)\.is_active == true &&[\s\S]*?exists\(\/databases\/\$\(database\)\/documents\/stations\/\$\(incoming\(\)\.station_id\)\) &&[\s\S]*?\(!\('expires_at' in incoming\(\)\) \|\| incoming\(\)\.expires_at > request\.time\);/
  );
  assert.match(
    rulesText,
    /match \/qrTokens\/\{tokenId\}[\s\S]*?allow update: if isActiveVerifiedUser\(\) && isAdmin\(\)[\s\S]*?incoming\(\)\.station_id == existing\(\)\.station_id &&[\s\S]*?incoming\(\)\.created_by == existing\(\)\.created_by &&[\s\S]*?incoming\(\)\.created_at == existing\(\)\.created_at;/
  );
});

test('Volunteer pre-approval isolation: self-application locked to pending with zero stations, owner may sync display_name, and rejected applicants may reapply', () => {
  assert.match(
    rulesText,
    /match \/volunteers\/\{volunteerId\}[\s\S]*?allow get: if isValidId\(volunteerId\) && \(isOwner\(volunteerId\) \|\| \(resource != null && isOwner\(existing\(\)\.uid\)\) \|\| isAdmin\(\)\);/
  );
  assert.match(
    rulesText,
    /match \/volunteers\/\{volunteerId\}[\s\S]*?allow create: if isSignedIn\(\) && isNotSuspended\(\)[\s\S]*?incoming\(\)\.volunteer_status == 'pending' &&[\s\S]*?incoming\(\)\.assigned_station_ids\.size\(\) == 0/
  );
  assert.match(
    rulesText,
    /match \/volunteers\/\{volunteerId\}[\s\S]*?affectedKeys\(\)\.hasOnly\(\['display_name', 'availability', 'motivation', 'phone', 'updated_at'\]\)/
  );
  assert.match(
    rulesText,
    /match \/volunteers\/\{volunteerId\}[\s\S]*?existing\(\)\.volunteer_status == 'rejected' &&[\s\S]*?incoming\(\)\.volunteer_status == 'pending'/
  );
});

test('Google Auth / signed-in user onboarding rules allow initial users/{uid} and userRoles/{uid} creation safely', () => {
  assert.match(
    rulesText,
    /match \/users\/\{uid\}[\s\S]*?allow create: if isSignedIn\(\) && isNotSuspended\(\) && isValidId\(uid\) && isValidUserProfile\(incoming\(\)\)[\s\S]*?\(incoming\(\)\.email_verified == false \|\| isEmailVerified\(\)\)/
  );
  assert.match(
    rulesText,
    /match \/userRoles\/\{uid\}[\s\S]*?allow create: if isSignedIn\(\) && isNotSuspended\(\) && isValidId\(uid\) && isValidUserRole\(incoming\(\)\)/
  );
});

test('Volunteer walk-in collection intake is strictly scoped to assigned stations, prohibits self-logging, and keeps points_awarded at 0', () => {
  assert.match(
    rulesText,
    /match \/contributions\/\{contributionId\}[\s\S]*?isVolunteerForStation\(incoming\(\)\.station_id\) &&[\s\S]*?incoming\(\)\.participant_uid != request\.auth\.uid &&[\s\S]*?incoming\(\)\.get\('status', ''\) == 'pending_admin_review' &&[\s\S]*?incoming\(\)\.points_awarded == 0/
  );
});

test('Role separation: isVolunteer/isVolunteerForStation do not auto-bundle Admin, empty roles[] allowed on revocation, and publicLeaderboard closes zero-point user self-create', () => {
  assert.match(
    rulesText,
    /function isVolunteer\(\) \{\s*return isEmailVerified\(\) && hasRoleDoc\(\) && 'volunteer' in roleData\(\)\.roles;\s*\}/
  );
  assert.match(
    rulesText,
    /function isVolunteerForStation\(stationId\) \{\s*return isVolunteer\(\) && stationId in roleData\(\)\.assigned_station_ids;\s*\}/
  );
  assert.match(
    rulesText,
    /function isValidUserRole\(data\)[\s\S]*?data\.roles is list && data\.roles\.size\(\) >= 0 && data\.roles\.size\(\) <= 6/
  );
  assert.match(
    rulesText,
    /function isTargetAdminOrSuperAdmin\(uid\)[\s\S]*?hasAny\(\['admin', 'super_admin'\]\)/
  );
  assert.match(
    rulesText,
    /match \/users\/\{uid\}[\s\S]*?uid != request\.auth\.uid && !isTargetAdminOrSuperAdmin\(uid\)/
  );
  assert.match(
    rulesText,
    /match \/publicLeaderboard\/\{entryId\}[\s\S]*?allow create:[\s\S]*?\(isSuperAdmin\(\) \|\| \(isAdmin\(\) && incoming\(\)\.is_demo_seed == false\)\);/
  );
  assert.equal(
    /match \/publicLeaderboard\/\{entryId\}[\s\S]*?incoming\(\)\.participant_uid == request\.auth\.uid/.test(rulesText),
    false,
    'publicLeaderboard must not permit participant self-create'
  );
});

test('BAUST Campus Operations collections define rules with safe list queries, attendance gating, issue privacy, and peer waste verification', () => {
  assert.match(
    rulesText,
    /function isCleaner\(\) \{\s*return isEmailVerified\(\) && hasRoleDoc\(\) && roleData\(\)\.roles\.hasAny\(\['cleaner', 'volunteer', 'waste_manager'\]\);\s*\}/
  );

  const baustCollections = [
    'zones',
    'buildings',
    'floors',
    'areas',
    'dustbins',
    'wasteCategories',
    'cleanerAssignments',
    'cleaningSchedules',
    'cleaningTasks',
    'attendanceWindows',
    'attendanceRecords',
    'issueReports',
    'wasteCollectionRecords',
    'collectionPointTransfers',
    'maintenanceTasks',
    'systemSettings',
  ];
  for (const col of baustCollections) {
    assert.ok(
      rulesText.includes(`match /${col}/`),
      `Expected Firestore rules block for /${col}`
    );
  }

  // Deterministic attendance record ID & open-window enforcement
  assert.match(
    rulesText,
    /match \/attendanceRecords\/\{recordId\}[\s\S]*?recordId == 'att_' \+ incoming\(\)\.window_id \+ '_' \+ request\.auth\.uid[\s\S]*?get\(\/databases\/\$\(database\)\/documents\/attendanceWindows\/\$\(incoming\(\)\.window_id\)\)\.data\.status == 'open'[\s\S]*?incoming\(\)\.get\('correction_reason', ''\)\.size\(\) >= 3/
  );

  // Issue reports scoped privacy & systemSettings anonymous gating
  assert.match(
    rulesText,
    /match \/issueReports\/\{reportId\}[\s\S]*?existing\(\)\.get\('reporter_uid', ''\) == request\.auth\.uid \|\| request\.auth\.uid in existing\(\)\.assigned_cleaner_uids[\s\S]*?allow_anonymous_issue_reports == true/
  );

  // Stage 1 waste collection peer verification requires active verification duty and blocks self-verification
  assert.match(
    rulesText,
    /match \/wasteCollectionRecords\/\{recordId\}[\s\S]*?existing\(\)\.cleaner_uid != request\.auth\.uid[\s\S]*?collection_verification_duty == true/
  );

  // Maintenance & cleaningTasks cleaner execution scoped to assigned_cleaner_uid
  assert.match(
    rulesText,
    /match \/cleaningTasks\/\{taskId\}[\s\S]*?existing\(\)\.assigned_cleaner_uid == request\.auth\.uid/
  );
  assert.match(
    rulesText,
    /match \/maintenanceTasks\/\{taskId\}[\s\S]*?allow list: if isAdmin\(\) \|\| \(isSignedIn\(\) && existing\(\)\.assigned_cleaner_uid == request\.auth\.uid\);/
  );
  assert.match(
    rulesText,
    /match \/issueReports\/\{reportId\}[\s\S]*?allow list:[\s\S]*?existing\(\)\.reporter_uid == request\.auth\.uid \|\|\s*request\.auth\.uid in existing\(\)\.assigned_cleaner_uids/
  );
});

