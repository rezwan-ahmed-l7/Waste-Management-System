import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BAUST_CENTER_COORDS,
  calculateContributionPoints,
  DEFAULT_POINTS_PER_KG,
  DEMO_DATASET_ID,
  WASTE_CATEGORIES,
} from '../src/constants/points';
import {
  CATEGORY_LABELS,
  getCategoryGuideLocalized,
  getCategoryLabel,
  getRoleLabel,
  getStatusLabel,
  STATUS_LABELS,
  TRANSLATIONS,
} from '../src/constants/i18n';
import {
  generateSafeDocId,
  isValidEmail,
  isValidFirestoreId,
  isValidSafeUrl,
  sanitizeMultilineText,
  sanitizeText,
  validatePositiveNumber,
} from '../src/schemas/validation';
import { buildInitialUserProfilePayload, translateAuthError } from '../src/services/auth/authService';
import { formatFriendlyFirestoreError } from '../src/services/firebase/client';
import { cleanDisplayText } from '../src/utils/display';
import {
  classifyVolunteerNameRecord,
  compareLeaderboardEntries,
  compareTeams,
  formatRoleLabel,
  getClaimedWeight,
  getContributionStatusLabel,
  getVerifiedCategory,
  hasDemoVolunteerNamePattern,
  isApprovedContribution,
  isPendingAdminReview,
  isPendingVolunteerQueue,
  isQrTokenUsable,
  isRejectedContribution,
  isValidPersonalVolunteerName,
  isVolunteerPlaceholderName,
  normalizeContributionStatus,
  reconcileLedgerBalance,
  resolvePrimaryRole,
} from '../src/utils/workflow';

test('calculateContributionPoints calculates exact category rates and rounding modes', () => {
  assert.equal(calculateContributionPoints(2.5, 'Plastic', DEFAULT_POINTS_PER_KG, 'round'), 25);
  assert.equal(calculateContributionPoints(1.25, 'E-waste', DEFAULT_POINTS_PER_KG, 'round'), 19);
  assert.equal(calculateContributionPoints(1.25, 'E-waste', DEFAULT_POINTS_PER_KG, 'floor'), 18);
  assert.equal(calculateContributionPoints(1.25, 'E-waste', DEFAULT_POINTS_PER_KG, 'ceil'), 19);
  assert.equal(calculateContributionPoints(0.05, 'Other', DEFAULT_POINTS_PER_KG, 'floor'), 1);
});

test('calculateContributionPoints guards zero, negative, and non-finite weights', () => {
  for (const cat of WASTE_CATEGORIES) {
    assert.equal(calculateContributionPoints(0, cat), 0);
    assert.equal(calculateContributionPoints(-4.2, cat), 0);
    assert.equal(calculateContributionPoints(Number.NaN, cat), 0);
    assert.equal(calculateContributionPoints(Number.POSITIVE_INFINITY, cat), 0);
  }
});

test('validation helpers sanitize inputs and reject unsafe IDs and URLs', () => {
  assert.equal(sanitizeText('  Hello   BAUST\n2027  ', 50), 'Hello BAUST 2027');
  assert.equal(sanitizeMultilineText('  line1\nline2  ', 50), 'line1\nline2');
  assert.equal(isValidFirestoreId('contrib_1730000_ab12'), true);
  assert.equal(isValidFirestoreId('../users/admin'), false);
  assert.equal(isValidFirestoreId('id with spaces'), false);
  assert.equal(isValidEmail('student@baust.edu.bd'), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidSafeUrl('/src/assets/images/reward_water_bottle_1795678501510.jpg'), true);
  assert.equal(isValidSafeUrl('https://example.com/img.png'), true);
  assert.equal(isValidSafeUrl('javascript:alert(1)'), false);
  assert.equal(validatePositiveNumber(5.5, 0.05, 5000, 'Weight'), null);
  assert.ok(validatePositiveNumber(0, 0.05, 5000, 'Weight'));
  assert.ok(validatePositiveNumber(-1, 0.05, 5000, 'Weight'));
  assert.equal(isValidFirestoreId(generateSafeDocId('contrib')), true);
});

test('6-state contribution workflow normalization and stage predicates', () => {
  const s1 = {
    status: 'pending_volunteer_verification' as const,
    verification_status: 'pending' as const,
    is_deleted: false,
    submission_status: 'submitted' as const,
  };
  assert.equal(normalizeContributionStatus(s1), 'pending_volunteer_verification');
  assert.equal(isPendingVolunteerQueue(s1), true);
  assert.equal(isPendingAdminReview(s1), false);
  assert.equal(isApprovedContribution(s1), false);

  const s2 = {
    status: 'pending_admin_review' as const,
    verification_status: 'pending' as const,
    verified_by: 'vol_1',
    is_deleted: false,
    submission_status: 'submitted' as const,
  };
  assert.equal(normalizeContributionStatus(s2), 'pending_admin_review');
  assert.equal(isPendingVolunteerQueue(s2), false);
  assert.equal(isPendingAdminReview(s2), true);
  assert.equal(isApprovedContribution(s2), false);

  const returned = {
    status: 'returned_for_reverification' as const,
    verification_status: 'flagged' as const,
    verified_by: 'vol_1',
    is_deleted: false,
    submission_status: 'submitted' as const,
  };
  assert.equal(isPendingVolunteerQueue(returned), true);
  assert.equal(isApprovedContribution(returned), false);

  const approved = {
    status: 'approved' as const,
    verification_status: 'verified' as const,
    verified_by: 'vol_1',
    approved_by: 'super_1',
    is_deleted: false,
  };
  assert.equal(isApprovedContribution(approved), true);
  assert.equal(isRejectedContribution(approved), false);

  const rejectedAdmin = {
    status: 'rejected_by_admin' as const,
    verification_status: 'rejected' as const,
    rejected_by: 'super_1',
    is_deleted: false,
  };
  assert.equal(isRejectedContribution(rejectedAdmin), true);
  assert.equal(isApprovedContribution(rejectedAdmin), false);
  assert.equal(getContributionStatusLabel('pending_admin_review'), 'Pending Admin Review');
  assert.equal(getContributionStatusLabel('pending_admin_review', 'bn'), 'অ্যাডমিন পর্যালোচনার অপেক্ষায়');
});

test('legacy contributions without explicit status normalize accurately without false approvals', () => {
  assert.equal(
    normalizeContributionStatus({ verification_status: 'pending' }),
    'pending_volunteer_verification'
  );
  assert.equal(
    normalizeContributionStatus({ verification_status: 'pending', verified_by: 'vol_1' }),
    'pending_admin_review'
  );
  assert.equal(
    normalizeContributionStatus({ verification_status: 'verified', approved_by: 'sa_1' }),
    'approved'
  );
  assert.equal(
    normalizeContributionStatus({ verification_status: 'rejected' }),
    'rejected_by_volunteer'
  );
  assert.equal(
    normalizeContributionStatus({ verification_status: 'rejected', rejected_by: 'sa_1' }),
    'rejected_by_admin'
  );
  assert.equal(getClaimedWeight({ estimated_weight: 2.4 }), 2.4);
  assert.equal(getClaimedWeight({ estimated_weight: 2.4, claimed_weight: 3.1 }), 3.1);
  assert.equal(getVerifiedCategory({ waste_category: 'Plastic' }), 'Plastic');
  assert.equal(
    getVerifiedCategory({ waste_category: 'Plastic', verified_category: 'Metal' }),
    'Metal'
  );
});

test('reconcileLedgerBalance matches earn, spend, refund, and adjustment transactions', () => {
  const balance = reconcileLedgerBalance([
    { transaction_type: 'earn', points: 120 },
    { transaction_type: 'earn', points: 45 },
    { transaction_type: 'spend', points: 100 },
    { transaction_type: 'refund', points: 100 },
    { transaction_type: 'adjustment', points: 15 },
  ]);
  assert.equal(balance, 180);
});

test('leaderboard & team ranking apply identical tie-breaking rules', async () => {
  const { Timestamp } = await import('firebase/firestore');
  const entries = [
    {
      participant_uid: 'u_b',
      points: 200,
      verified_weight: 10,
      points_updated_at: Timestamp.fromMillis(200_000),
      updated_at: Timestamp.fromMillis(200_000),
    },
    {
      participant_uid: 'u_a',
      points: 200,
      verified_weight: 10,
      points_updated_at: Timestamp.fromMillis(100_000),
      updated_at: Timestamp.fromMillis(100_000),
    },
    {
      participant_uid: 'u_c',
      points: 200,
      verified_weight: 14,
      points_updated_at: Timestamp.fromMillis(300_000),
      updated_at: Timestamp.fromMillis(300_000),
    },
    {
      participant_uid: 'u_d',
      points: 350,
      verified_weight: 8,
      points_updated_at: Timestamp.fromMillis(400_000),
      updated_at: Timestamp.fromMillis(400_000),
    },
  ];
  const sorted = [...entries].sort(compareLeaderboardEntries);
  assert.deepEqual(
    sorted.map((e) => e.participant_uid),
    ['u_d', 'u_c', 'u_a', 'u_b']
  );

  const teams = [
    {
      id: 't2',
      total_points: 500,
      total_verified_weight: 22,
      updated_at: Timestamp.fromMillis(200_000),
    },
    {
      id: 't1',
      total_points: 500,
      total_verified_weight: 22,
      updated_at: Timestamp.fromMillis(100_000),
    },
    {
      id: 't3',
      total_points: 600,
      total_verified_weight: 18,
      updated_at: Timestamp.fromMillis(300_000),
    },
  ].sort(compareTeams);
  assert.deepEqual(
    teams.map((t) => t.id),
    ['t3', 't1', 't2']
  );
});

test('resolvePrimaryRole picks highest privilege consistently and formats EN/BN labels', () => {
  assert.equal(resolvePrimaryRole(['participant', 'super_admin', 'admin']), 'admin');
  assert.equal(resolvePrimaryRole(['participant', 'volunteer', 'admin']), 'admin');
  assert.equal(resolvePrimaryRole(['participant', 'waste_manager']), 'cleaner');
  assert.equal(resolvePrimaryRole(['participant', 'volunteer']), 'cleaner');
  assert.equal(resolvePrimaryRole(['cleaner']), 'cleaner');
  assert.equal(resolvePrimaryRole([]), null);
  assert.equal(formatRoleLabel('super_admin'), 'Admin');
  assert.equal(formatRoleLabel('admin'), 'Admin');
  assert.equal(formatRoleLabel('waste_manager'), 'Cleaner');
  assert.equal(formatRoleLabel('cleaner'), 'Cleaner');
  assert.equal(formatRoleLabel('public'), 'Public Visitor');
  assert.equal(formatRoleLabel('admin', 'bn'), 'অ্যাডমিন');
  assert.equal(formatRoleLabel('volunteer', 'bn'), 'পরিচ্ছন্নতাকর্মী');
  assert.equal(formatRoleLabel('cleaner', 'bn'), 'পরিচ্ছন্নতাকর্মী');
  assert.equal(formatRoleLabel('participant', 'bn'), 'অংশগ্রহণকারী');
  assert.equal(getRoleLabel('bn', 'super_admin'), 'সুপার অ্যাডমিন');
});

test('i18n dictionaries maintain exact EN/BN key parity and non-empty translations', () => {
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  const bnKeys = Object.keys(TRANSLATIONS.bn).sort();
  assert.deepEqual(bnKeys, enKeys);
  for (const key of enKeys) {
    assert.ok(TRANSLATIONS.en[key]?.trim().length > 0, `Empty EN translation for ${key}`);
    assert.ok(TRANSLATIONS.bn[key]?.trim().length > 0, `Empty BN translation for ${key}`);
  }

  const enStatusKeys = Object.keys(STATUS_LABELS.en).sort();
  const bnStatusKeys = Object.keys(STATUS_LABELS.bn).sort();
  assert.deepEqual(bnStatusKeys, enStatusKeys);
  for (const key of enStatusKeys) {
    assert.ok(STATUS_LABELS.en[key]?.trim().length > 0, `Empty EN status label for ${key}`);
    assert.ok(STATUS_LABELS.bn[key]?.trim().length > 0, `Empty BN status label for ${key}`);
  }

  for (const cat of WASTE_CATEGORIES) {
    assert.ok(CATEGORY_LABELS.en[cat]?.trim().length > 0);
    assert.ok(CATEGORY_LABELS.bn[cat]?.trim().length > 0);
    assert.ok(getCategoryLabel('bn', cat).trim().length > 0);
    const guideBn = getCategoryGuideLocalized('bn', cat);
    assert.ok(guideBn.examples.trim().length > 0);
    assert.ok(guideBn.preparation.trim().length > 0);
  }
  assert.equal(getStatusLabel('bn', 'approved'), 'অনুমোদিত');
});

test('cleanDisplayText strips internal demo markers and normalizes legacy role strings', () => {
  assert.equal(cleanDisplayText('Demo Main Building Station'), 'Main Building Station');
  assert.equal(cleanDisplayText('Sample CSE Eco Team (Demo)'), 'CSE Eco Team');
  assert.equal(cleanDisplayText('Demonstration Plastic Drop [Sample]'), 'Plastic Drop');
  assert.equal(cleanDisplayText('BAUST Hall (Demo Coord)'), 'BAUST Hall');
  assert.equal(cleanDisplayText('LIVE RECORD — ST-01'), 'ST-01');
  assert.equal(cleanDisplayText('Approved by Super Admin'), 'Approved by Admin');
  assert.equal(cleanDisplayText('Reviewed by Waste Manager'), 'Reviewed by Cleaner');
  assert.equal(cleanDisplayText(null), '');
});

test('auth and Firestore errors localize accurately in EN and BN', () => {
  const permPayload = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'create',
    path: 'users/uid_123',
  });
  const enMsg = formatFriendlyFirestoreError(new Error(permPayload), 'en');
  const bnMsg = formatFriendlyFirestoreError(new Error(permPayload), 'bn');
  assert.match(enMsg, /Permission denied/i);
  assert.match(bnMsg, /পর্যাপ্ত অনুমতি নেই/);

  const authEn = translateAuthError({ code: 'auth/popup-blocked' }, 'en');
  const authBn = translateAuthError({ code: 'auth/popup-blocked' }, 'bn');
  assert.match(authEn, /popup/i);
  assert.match(authBn, /পপআপ/);
});

test('buildInitialUserProfilePayload produces valid initial users/{uid} document and BAUST coords match', () => {
  assert.deepEqual(BAUST_CENTER_COORDS, [25.7631, 88.9175]);

  const payload = buildInitialUserProfilePayload({
    uid: 'google_uid_101',
    email: 'volunteer@baust.edu.bd',
    displayName: 'A',
    emailVerified: true,
    defaults: {
      fullName: '  Nadia   Islam ',
      universityId: 'baust',
      department: 'CSE',
      studentId: '210101015',
      phone: '+8801700000000',
    },
  });
  assert.equal(payload.uid, 'google_uid_101');
  assert.equal(payload.full_name, 'Nadia Islam');
  assert.equal(payload.university_id, 'baust');
  assert.equal(payload.department, 'CSE');
  assert.equal(payload.total_points, 0);
  assert.equal(payload.total_verified_weight, 0);
  assert.equal(payload.is_deleted, false);
  assert.equal(payload.is_demo_seed, false);
  assert.equal(payload.account_status, 'active');
  assert.equal(payload.email_verified, true);
});

test('demo dataset cleanup predicate never matches real user records', () => {
  const canDeleteAsDemo = (doc: { is_demo_seed?: boolean; dataset_id?: string }) =>
    doc.is_demo_seed === true && doc.dataset_id === DEMO_DATASET_ID;

  assert.equal(canDeleteAsDemo({ is_demo_seed: true, dataset_id: 'greenfest_demo_2027_v1' }), true);
  assert.equal(canDeleteAsDemo({ is_demo_seed: false, dataset_id: 'greenfest_demo_2027_v1' }), false);
  assert.equal(canDeleteAsDemo({ is_demo_seed: true, dataset_id: 'other_dataset' }), false);
  assert.equal(canDeleteAsDemo({ is_demo_seed: false }), false);
});

test('firebase-blueprint.json defines all legacy and BAUST operational collections', () => {
  const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
  const raw = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));
  const expectedCollections = [
    '/universities/{universityId}',
    '/users/{uid}',
    '/userRoles/{uid}',
    '/teams/{teamId}',
    '/stations/{stationId}',
    '/contributions/{contributionId}',
    '/volunteers/{volunteerId}',
    '/shifts/{shiftId}',
    '/attendance/{attendanceId}',
    '/rewardCatalog/{rewardId}',
    '/rewardClaims/{claimId}',
    '/rewardLedger/{ledgerId}',
    '/announcements/{announcementId}',
    '/tickets/{ticketId}',
    '/incidents/{incidentId}',
    '/inventory/{inventoryId}',
    '/handovers/{handoverId}',
    '/auditLogs/{auditId}',
    '/publicLeaderboard/{entryId}',
    '/publicStats/{statId}',
    '/system/{configId}',
    '/qrTokens/{tokenId}',
    '/zones/{zoneId}',
    '/buildings/{buildingId}',
    '/floors/{floorId}',
    '/areas/{areaId}',
    '/dustbins/{binId}',
    '/wasteCategories/{catId}',
    '/cleanerAssignments/{assignmentId}',
    '/cleaningSchedules/{scheduleId}',
    '/cleaningTasks/{taskId}',
    '/attendanceWindows/{windowId}',
    '/attendanceRecords/{recordId}',
    '/issueReports/{reportId}',
    '/wasteCollectionRecords/{recordId}',
    '/collectionPointTransfers/{transferId}',
    '/maintenanceTasks/{taskId}',
    '/systemSettings/{settingId}',
  ];
  for (const col of expectedCollections) {
    assert.ok(raw.firestore[col], `Missing blueprint collection ${col}`);
  }
});

test('firestore.indexes.json defines 2-stage workflow composite indexes', () => {
  const indexesPath = path.resolve(process.cwd(), 'firestore.indexes.json');
  const raw = JSON.parse(fs.readFileSync(indexesPath, 'utf8'));
  const hasVerifiedByIndex = raw.indexes.some(
    (idx: { collectionGroup: string; fields: Array<{ fieldPath: string }> }) =>
      idx.collectionGroup === 'contributions' &&
      idx.fields.some((f) => f.fieldPath === 'verified_by')
  );
  const hasStatusIndex = raw.indexes.some(
    (idx: { collectionGroup: string; fields: Array<{ fieldPath: string }> }) =>
      idx.collectionGroup === 'contributions' &&
      idx.fields.some((f) => f.fieldPath === 'status')
  );
  assert.equal(hasVerifiedByIndex, true);
  assert.equal(hasStatusIndex, true);
});

test('isQrTokenUsable validates active flag and expires_at timestamp accurately', async () => {
  const { Timestamp } = await import('firebase/firestore');
  const now = 1_750_000_000_000;
  assert.equal(
    isQrTokenUsable({ is_active: true, expires_at: Timestamp.fromMillis(now + 60_000) }, now),
    true
  );
  assert.equal(
    isQrTokenUsable({ is_active: true, expires_at: Timestamp.fromMillis(now - 1_000) }, now),
    false
  );
  assert.equal(
    isQrTokenUsable({ is_active: false, expires_at: Timestamp.fromMillis(now + 60_000) }, now),
    false
  );
  assert.equal(isQrTokenUsable({ is_active: true, expires_at: null }, now), true);
});

test('hasDemoVolunteerNamePattern flags demo/sample/test volunteer placeholders without matching normal names', () => {
  assert.equal(hasDemoVolunteerNamePattern('Demo Vol 1'), true);
  assert.equal(hasDemoVolunteerNamePattern('Demo Volunteer'), true);
  assert.equal(hasDemoVolunteerNamePattern('Sample Vol - North'), true);
  assert.equal(hasDemoVolunteerNamePattern('DemoVol'), true);
  assert.equal(hasDemoVolunteerNamePattern('Test Volunteer'), true);
  assert.equal(hasDemoVolunteerNamePattern('Placeholder Volunteer'), true);
  assert.equal(hasDemoVolunteerNamePattern('Demo User'), true);
  assert.equal(hasDemoVolunteerNamePattern('Tariqul Islam'), false);
  assert.equal(hasDemoVolunteerNamePattern('Nadia Karim'), false);
  assert.equal(hasDemoVolunteerNamePattern(null), false);
});

test('isVolunteerPlaceholderName and isValidPersonalVolunteerName classify placeholder vs real names accurately', () => {
  assert.equal(isVolunteerPlaceholderName(''), true);
  assert.equal(isVolunteerPlaceholderName(null), true);
  assert.equal(isVolunteerPlaceholderName('Volunteer'), true);
  assert.equal(isVolunteerPlaceholderName('Sample Vol'), true);
  assert.equal(isVolunteerPlaceholderName('Nadia Karim'), false);
  assert.equal(isVolunteerPlaceholderName('তানভীর আহমেদ'), false);

  assert.equal(isValidPersonalVolunteerName('Nadia Karim'), true);
  assert.equal(isValidPersonalVolunteerName('তানভীর আহমেদ'), true);
  assert.equal(isValidPersonalVolunteerName('Demo Volunteer'), false);
  assert.equal(isValidPersonalVolunteerName('Volunteer'), false);
  assert.equal(isValidPersonalVolunteerName('A'), false);
  assert.equal(isValidPersonalVolunteerName('12345'), false);
});

test('classifyVolunteerNameRecord proposes linked real user name only when safe and never invents names', () => {
  const safe = classifyVolunteerNameRecord({
    volunteerDocId: 'vol_1',
    uid: 'uid_1',
    volunteerDisplayName: 'Demo Vol 1',
    userFullName: 'Farhana Rahman',
    leaderboardDisplayName: 'Demo Vol 1',
  });
  assert.equal(safe.status, 'safe_to_update');
  assert.equal(safe.proposedName, 'Farhana Rahman');
  assert.equal(safe.leaderboardDisplayName, 'Demo Vol 1');

  const bothPlaceholders = classifyVolunteerNameRecord({
    volunteerDocId: 'vol_2',
    uid: 'uid_2',
    volunteerDisplayName: 'Demo Volunteer',
    userFullName: 'Sample Vol',
    leaderboardDisplayName: null,
  });
  assert.equal(bothPlaceholders.status, 'manual_review_required');
  assert.equal(bothPlaceholders.proposedName, null);

  const missingProfile = classifyVolunteerNameRecord({
    volunteerDocId: 'vol_3',
    uid: 'uid_3',
    volunteerDisplayName: 'Sample Vol',
    userFullName: null,
    leaderboardDisplayName: null,
  });
  assert.equal(missingProfile.status, 'manual_review_required');
  assert.equal(missingProfile.proposedName, null);

  const missingUid = classifyVolunteerNameRecord({
    volunteerDocId: 'vol_4',
    uid: '',
    volunteerDisplayName: 'Demo Vol',
    userFullName: 'Real Name',
    leaderboardDisplayName: null,
  });
  assert.equal(missingUid.status, 'manual_review_required');
  assert.equal(missingUid.proposedName, null);

  const alreadyReal = classifyVolunteerNameRecord({
    volunteerDocId: 'vol_5',
    uid: 'uid_5',
    volunteerDisplayName: 'Tariqul Islam',
    userFullName: 'Tariqul Islam Updated',
    leaderboardDisplayName: 'Tariqul Islam',
  });
  assert.equal(alreadyReal.status, 'manual_review_required');
  assert.equal(alreadyReal.proposedName, null);
});


