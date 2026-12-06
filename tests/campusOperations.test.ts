import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BAUST_CAMPUS_CENTER,
  BAUST_INITIAL_AREAS,
  BAUST_INITIAL_BUILDINGS,
  BAUST_INITIAL_DUSTBINS,
  BAUST_INITIAL_FLOORS,
  BAUST_INITIAL_SCHEDULES,
  BAUST_INITIAL_WASTE_CATEGORIES,
  BAUST_INITIAL_ZONES,
  BAUST_PROPOSED_ASSIGNMENT_SLOTS,
  buildDeterministicDailyTaskId,
  buildRoundChecklistItems,
  buildZoneBuildingHierarchySummary,
  computeAttendanceSubmissionStatus,
  computeWindowCleanerState,
  isAssignmentActiveOnDate,
  isCleaningTaskOverdue,
  isIssueReportOverdue,
  isMaintenanceTaskOverdue,
  resolveAssignedCleanersForIssue,
  scheduleToTaskCategory,
} from '../src/utils/campusOps';
import { CleanerAssignment } from '../src/types/models';

test('BAUST seed topology has exact 5 zones, 4 buildings, 6 Academic floors (GF-F5), 11 areas, 40 bins, 3 waste categories, 3 schedules, and 7 staff slots', () => {
  assert.deepEqual(BAUST_CAMPUS_CENTER, [25.7631, 88.9175]);
  assert.equal(BAUST_INITIAL_ZONES.length, 5);
  assert.equal(BAUST_INITIAL_BUILDINGS.length, 4);
  assert.equal(BAUST_INITIAL_FLOORS.length, 6);
  assert.equal(BAUST_INITIAL_AREAS.length, 11);
  assert.equal(BAUST_INITIAL_DUSTBINS.length, 40);
  assert.equal(BAUST_INITIAL_WASTE_CATEGORIES.length, 3);
  assert.equal(BAUST_INITIAL_SCHEDULES.length, 3);
  assert.equal(BAUST_PROPOSED_ASSIGNMENT_SLOTS.length, 7);

  // Academic Building must have 24 bins (4 bins per floor x 6 floors GF..F5)
  const abBins = BAUST_INITIAL_DUSTBINS.filter((b) => b.zone_id === 'zone_ab');
  assert.equal(abBins.length, 24);
  for (const floor of BAUST_INITIAL_FLOORS) {
    assert.equal(abBins.filter((b) => b.floor_id === floor.id).length, 4);
  }

  // Remaining 4 zones must have 4 bins each (4 x 4 = 16 bins)
  for (const zoneId of ['zone_adm', 'zone_can', 'zone_law', 'zone_jh_ict']) {
    assert.equal(BAUST_INITIAL_DUSTBINS.filter((b) => b.zone_id === zoneId).length, 4);
  }

  // Waste category codes match exact 3 BAUST streams
  assert.deepEqual(
    BAUST_INITIAL_WASTE_CATEGORIES.map((c) => c.code),
    ['organic_compostable', 'recyclable', 'non_recyclable']
  );
});

test('3 daily cleaning rounds enforce floor sweeping strictly in Morning (07:00) round only', () => {
  const morning = BAUST_INITIAL_SCHEDULES.find((s) => s.round_type === 'morning');
  const midday = BAUST_INITIAL_SCHEDULES.find((s) => s.round_type === 'midday');
  const afternoon = BAUST_INITIAL_SCHEDULES.find((s) => s.round_type === 'afternoon');

  assert.ok(morning && midday && afternoon);
  assert.equal(morning.start_time, '07:00');
  assert.equal(morning.includes_floor_sweeping, true);

  assert.equal(midday.start_time, '12:00');
  assert.equal(midday.includes_floor_sweeping, false);

  assert.equal(afternoon.start_time, '16:00');
  assert.equal(afternoon.includes_floor_sweeping, false);

  assert.equal(scheduleToTaskCategory('morning'), 'morning_cleaning');
  assert.equal(scheduleToTaskCategory('midday'), 'midday_cleaning');
  assert.equal(scheduleToTaskCategory('afternoon'), 'afternoon_cleaning');

  const sampleBins = [
    {
      id: 'bin_ab-gf-b01',
      bin_code: 'AB-GF-B01',
      location_description: 'Lobby',
      status: 'active' as const,
      active: true,
    },
    {
      id: 'bin_ab-gf-b02',
      bin_code: 'AB-GF-B02',
      location_description: 'Inactive bin',
      status: 'inactive' as const,
      active: false,
    },
  ];

  const morningChecklist = buildRoundChecklistItems(morning, sampleBins);
  assert.ok(morningChecklist.some((item) => /\bsweep/i.test(item.label)));
  assert.equal(morningChecklist.some((item) => item.bin_id === 'bin_ab-gf-b01'), true);
  assert.equal(morningChecklist.some((item) => item.bin_id === 'bin_ab-gf-b02'), false);

  const middayChecklist = buildRoundChecklistItems(midday, sampleBins);
  assert.equal(middayChecklist.some((item) => /\bsweep/i.test(item.label)), false);

  const afternoonChecklist = buildRoundChecklistItems(afternoon, sampleBins);
  assert.equal(afternoonChecklist.some((item) => /\bsweep/i.test(item.label)), false);
});

test('buildDeterministicDailyTaskId generates stable idempotent IDs per date, schedule, scope, and cleaner', () => {
  const id1 = buildDeterministicDailyTaskId('2027-02-15', 'sched_morning_0700', 'slot:ab_gf_f1', 'uid_cleaner_a');
  const id2 = buildDeterministicDailyTaskId('2027-02-15', 'sched_morning_0700', 'slot:ab_gf_f1', 'uid_cleaner_a');
  const id3 = buildDeterministicDailyTaskId('2027-02-15', 'sched_midday_1200', 'slot:ab_gf_f1', 'uid_cleaner_a');

  assert.equal(id1, id2);
  assert.notEqual(id1, id3);
  assert.ok(id1.length <= 128);
  assert.match(id1, /^[a-zA-Z0-9_-]+$/);
});

test('resolveAssignedCleanersForIssue routes Academic Building floor pairs accurately and flags unassigned zones for Admin', () => {
  const baseTs = {} as CleanerAssignment['created_at'];
  const assignments: CleanerAssignment[] = [
    {
      id: 'asgn_a',
      cleaner_uid: 'cleaner_a',
      cleaner_name_snapshot: 'Cleaner A',
      zone_id: 'zone_ab',
      building_id: 'bldg_academic',
      floor_ids: ['floor_ab_gf', 'floor_ab_f1'],
      area_ids: ['area_ab_gf', 'area_ab_f1'],
      assignment_type: 'floor_assignment',
      collection_verification_duty: false,
      active: true,
      start_date: '2027-02-01',
      created_by: 'admin_1',
      updated_by: 'admin_1',
      created_at: baseTs,
      updated_at: baseTs,
    },
    {
      id: 'asgn_b',
      cleaner_uid: 'cleaner_b',
      cleaner_name_snapshot: 'Cleaner B',
      zone_id: 'zone_ab',
      building_id: 'bldg_academic',
      floor_ids: ['floor_ab_f2', 'floor_ab_f3'],
      area_ids: ['area_ab_f2', 'area_ab_f3'],
      assignment_type: 'floor_assignment',
      collection_verification_duty: false,
      active: true,
      start_date: '2027-02-01',
      created_by: 'admin_1',
      updated_by: 'admin_1',
      created_at: baseTs,
      updated_at: baseTs,
    },
    {
      id: 'asgn_verify_only',
      cleaner_uid: 'cleaner_verifier',
      cleaner_name_snapshot: 'Verifier',
      zone_id: 'zone_ab',
      building_id: 'bldg_academic',
      floor_ids: ['floor_ab_gf'],
      area_ids: [],
      assignment_type: 'collection_verification_duty',
      collection_verification_duty: true,
      active: true,
      start_date: '2027-02-01',
      created_by: 'admin_1',
      updated_by: 'admin_1',
      created_at: baseTs,
      updated_at: baseTs,
    },
    {
      id: 'asgn_temp_canteen',
      cleaner_uid: 'cleaner_temp',
      cleaner_name_snapshot: 'Temp Relief',
      zone_id: 'zone_can',
      building_id: 'bldg_canteen',
      floor_ids: [],
      area_ids: ['area_can_main'],
      assignment_type: 'temporary_duty',
      start_date: '2027-02-10',
      end_date: '2027-02-12',
      collection_verification_duty: false,
      active: true,
      created_by: 'admin_1',
      updated_by: 'admin_1',
      created_at: baseTs,
      updated_at: baseTs,
    },
  ];

  const gfRoute = resolveAssignedCleanersForIssue({
    zoneId: 'zone_ab',
    floorId: 'floor_ab_gf',
    assignments,
    dateStr: '2027-02-11',
  });
  assert.deepEqual(gfRoute.assignedCleanerUids, ['cleaner_a']);
  assert.equal(gfRoute.unassignedForAdmin, false);

  const f3Route = resolveAssignedCleanersForIssue({
    zoneId: 'zone_ab',
    floorId: 'floor_ab_f3',
    assignments,
    dateStr: '2027-02-11',
  });
  assert.deepEqual(f3Route.assignedCleanerUids, ['cleaner_b']);
  assert.equal(f3Route.unassignedForAdmin, false);

  const f5Unassigned = resolveAssignedCleanersForIssue({
    zoneId: 'zone_ab',
    floorId: 'floor_ab_f5',
    assignments,
    dateStr: '2027-02-11',
  });
  assert.deepEqual(f5Unassigned.assignedCleanerUids, []);
  assert.equal(f5Unassigned.unassignedForAdmin, true);

  // Temporary duty active within window routes, outside window does not
  const canActive = resolveAssignedCleanersForIssue({
    zoneId: 'zone_can',
    areaId: 'area_can_main',
    assignments,
    dateStr: '2027-02-11',
  });
  assert.deepEqual(canActive.assignedCleanerUids, ['cleaner_temp']);
  assert.equal(isAssignmentActiveOnDate(assignments[3], '2027-02-15'), false);
});

test('Attendance window status evaluation handles before_open, present, late, closed, absent, and manual corrections', () => {
  const openWin = {
    date: '2027-02-15',
    opening_time: '07:00',
    late_threshold: '07:15',
    closing_time: '07:45',
    status: 'open' as const,
  };

  assert.equal(
    computeAttendanceSubmissionStatus(openWin, new Date(2027, 1, 15, 6, 50, 0)),
    'before_open'
  );
  assert.equal(
    computeAttendanceSubmissionStatus(openWin, new Date(2027, 1, 15, 7, 10, 0)),
    'present'
  );
  assert.equal(
    computeAttendanceSubmissionStatus(openWin, new Date(2027, 1, 15, 7, 25, 0)),
    'late'
  );
  assert.equal(
    computeAttendanceSubmissionStatus(openWin, new Date(2027, 1, 15, 7, 50, 0)),
    'closed'
  );
  assert.equal(
    computeAttendanceSubmissionStatus({ ...openWin, status: 'closed' }, new Date(2027, 1, 15, 7, 10, 0)),
    'closed'
  );

  // Cleaner state roll-call evaluation
  assert.equal(computeWindowCleanerState(openWin, null, new Date(2027, 1, 15, 7, 10, 0)), 'pending');
  assert.equal(
    computeWindowCleanerState({ ...openWin, status: 'closed' }, null, new Date(2027, 1, 15, 8, 0, 0)),
    'absent'
  );
  assert.equal(
    computeWindowCleanerState({ ...openWin, status: 'closed' }, { status: 'excused' }, new Date(2027, 1, 15, 8, 0, 0)),
    'excused'
  );
});

test('Overdue predicates and zone hierarchy summary evaluate accurately', () => {
  const pastDueTask = {
    task_date: '2027-02-10',
    due_time: '08:15',
    status: 'assigned' as const,
  };
  assert.equal(isCleaningTaskOverdue(pastDueTask, new Date(2027, 1, 10, 8, 30, 0).getTime()), true);
  assert.equal(
    isCleaningTaskOverdue({ ...pastDueTask, status: 'completed' }, new Date(2027, 1, 10, 8, 30, 0).getTime()),
    false
  );

  assert.equal(
    isIssueReportOverdue(
      { due_date: '2027-02-09', status: 'open', is_deleted: false },
      new Date(2027, 1, 10, 9, 0, 0)
    ),
    true
  );
  assert.equal(
    isIssueReportOverdue(
      { due_date: '2027-02-09', status: 'verified', is_deleted: false },
      new Date(2027, 1, 10, 9, 0, 0)
    ),
    false
  );

  assert.equal(
    isMaintenanceTaskOverdue(
      { due_date: '2027-02-09', status: 'in_progress' },
      new Date(2027, 1, 10, 9, 0, 0)
    ),
    true
  );

  const summary = buildZoneBuildingHierarchySummary({
    zones: BAUST_INITIAL_ZONES.map((z) => ({
      ...z,
      assigned_cleaner_uids: [],
      active: true,
      created_by: 'sys',
      updated_by: 'sys',
      created_at: {} as CleanerAssignment['created_at'],
      updated_at: {} as CleanerAssignment['updated_at'],
    })),
    buildings: BAUST_INITIAL_BUILDINGS.map((b) => ({
      ...b,
      active: true,
      created_by: 'sys',
      updated_by: 'sys',
      created_at: {} as CleanerAssignment['created_at'],
      updated_at: {} as CleanerAssignment['updated_at'],
    })),
    floors: BAUST_INITIAL_FLOORS.map((f) => ({
      ...f,
      assigned_cleaner_uids: [],
      active: true,
      created_by: 'sys',
      updated_by: 'sys',
      created_at: {} as CleanerAssignment['created_at'],
      updated_at: {} as CleanerAssignment['updated_at'],
    })),
    bins: BAUST_INITIAL_DUSTBINS.map((bin) => ({
      ...bin,
      compartments: [],
      status: 'active' as const,
      active: true,
      created_by: 'sys',
      updated_by: 'sys',
      created_at: {} as CleanerAssignment['created_at'],
      updated_at: {} as CleanerAssignment['updated_at'],
    })),
  });
  assert.equal(summary.length, 5);
  const abSummary = summary.find((s) => s.zone.id === 'zone_ab');
  assert.ok(abSummary);
  assert.equal(abSummary.floors.length, 6);
  assert.equal(abSummary.activeBinsCount, 24);
});
