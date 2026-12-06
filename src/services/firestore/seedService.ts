import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  calculateContributionPoints,
  DEFAULT_POINTS_PER_KG,
  DEMO_DATASET_ID,
  DEMO_SEED_VERSION,
  REWARD_IMAGES,
  WASTE_CATEGORIES,
} from '../../constants/points';
import { WasteCategory } from '../../types/models';
import { auth, db, handleFirestoreError, OperationType } from '../firebase/client';
import { recordAuditLog } from './baseService';

export interface SeedReport {
  datasetId: string;
  seedVersion: number;
  created: number;
  skipped: number;
  failed: number;
  details: string[];
}

interface WriteTask {
  col: string;
  id: string;
  data: Record<string, unknown>;
}

const FICTIONAL_PARTICIPANTS = [
  { name: 'Arafat Hossain', dept: 'CSE' },
  { name: 'Nusrat Jahan', dept: 'CSE' },
  { name: 'Tahmidul Islam', dept: 'EEE' },
  { name: 'Sadia Afrin', dept: 'CSE' },
  { name: 'Mehedi Hasan', dept: 'ME' },
  { name: 'Farhana Yasmin', dept: 'IPE' },
  { name: 'Rakibul Alam', dept: 'CE' },
  { name: 'Tasnim Tabassum', dept: 'CSE' },
  { name: 'Naimur Rahman', dept: 'EEE' },
  { name: 'Maliha Chowdhury', dept: 'BBA' },
  { name: 'Shafiqul Islam', dept: 'CSE' },
  { name: 'Zarin Tasnim', dept: 'English' },
  { name: 'Ashraful Karim', dept: 'CSE' },
  { name: 'Raisa Sultana', dept: 'EEE' },
  { name: 'Tanvir Ahmed', dept: 'ME' },
  { name: 'Sumaiya Akter', dept: 'CSE' },
  { name: 'Mahmudul Hasan', dept: 'IPE' },
  { name: 'Lamia Rahman', dept: 'CSE' },
  { name: 'Fahim Faisal', dept: 'EEE' },
  { name: 'Nabila Nawar', dept: 'CSE' },
  { name: 'Irfan Chowdhury', dept: 'CE' },
  { name: 'Tanjina Islam', dept: 'CSE' },
  { name: 'Sabbir Hossain', dept: 'ME' },
  { name: 'Anika Tabassum', dept: 'EEE' },
  { name: 'Hasibur Rahman', dept: 'CSE' },
  { name: 'Jannatul Ferdous', dept: 'BBA' },
  { name: 'Rashedul Bari', dept: 'CSE' },
  { name: 'Mim Akter', dept: 'IPE' },
  { name: 'Kazi Omar Faruk', dept: 'CSE' },
  { name: 'Samira Haque', dept: 'EEE' },
  { name: 'Shakil Mahmud', dept: 'ME' },
  { name: 'Fariha Zaman', dept: 'CSE' },
  { name: 'Nafis Iqbal', dept: 'CSE' },
  { name: 'Tania Sultana', dept: 'English' },
  { name: 'Imran Kabir', dept: 'CSE' },
];

const FICTIONAL_VOLUNTEERS = [
  { name: 'Tariqul Islam', stationIdx: 0, zone: 'North Gate' },
  { name: 'Nadia Karim', stationIdx: 1, zone: 'Academic Block' },
  { name: 'Sajidul Haque', stationIdx: 2, zone: 'CSE Wing' },
  { name: 'Bushra Rahman', stationIdx: 3, zone: 'Cafeteria' },
  { name: 'Kamrul Hasan', stationIdx: 4, zone: 'Library Plaza' },
  { name: 'Sharmeen Akter', stationIdx: 5, zone: 'Common Room' },
  { name: 'Yasin Arafat', stationIdx: 6, zone: 'Admin Wing' },
  { name: 'Humayra Kabir', stationIdx: 7, zone: 'Sports Ground' },
  { name: 'Rifat Chowdhury', stationIdx: 2, zone: 'CSE Wing' },
  { name: 'Farzana Islam', stationIdx: 1, zone: 'Academic Block' },
];

const DEMO_STATIONS = [
  {
    id: 'st_main_gate',
    name: 'Main Gate Collection Point',
    code: 'ST-01',
    location_name: 'BAUST Main Entrance Plaza',
    latitude: 25.7758,
    longitude: 88.8924,
    categories: ['Plastic', 'Paper', 'Metal', 'Glass'] as WasteCategory[],
    status: 'open' as const,
  },
  {
    id: 'st_academic',
    name: 'Academic Building Station',
    code: 'ST-02',
    location_name: 'Central Academic Ground Floor',
    latitude: 25.7747,
    longitude: 88.8936,
    categories: ['Paper', 'Plastic', 'E-waste'] as WasteCategory[],
    status: 'open' as const,
  },
  {
    id: 'st_cse',
    name: 'CSE Department Station',
    code: 'ST-03',
    location_name: 'CSE Innovation & Lab Corridor',
    latitude: 25.7749,
    longitude: 88.8942,
    categories: ['E-waste', 'Paper', 'Plastic', 'Metal'] as WasteCategory[],
    status: 'open' as const,
  },
  {
    id: 'st_cafeteria',
    name: 'Cafeteria Recycling Station',
    code: 'ST-04',
    location_name: 'Central Dining & Canteen Deck',
    latitude: 25.7739,
    longitude: 88.8931,
    categories: ['Organic', 'Plastic', 'Metal', 'Glass'] as WasteCategory[],
    status: 'busy' as const,
  },
  {
    id: 'st_library',
    name: 'Library Collection Point',
    code: 'ST-05',
    location_name: 'BAUST Central Library Foyer',
    latitude: 25.7744,
    longitude: 88.8928,
    categories: ['Paper', 'Plastic', 'Other'] as WasteCategory[],
    status: 'open' as const,
  },
  {
    id: 'st_common_room',
    name: 'Student Common Room',
    code: 'ST-06',
    location_name: 'Student Activity Center',
    latitude: 25.7736,
    longitude: 88.8939,
    categories: ['Plastic', 'Paper', 'Metal', 'Other'] as WasteCategory[],
    status: 'open' as const,
  },
  {
    id: 'st_admin',
    name: 'Administrative Building Station',
    code: 'ST-07',
    location_name: 'Registrar & Admin Wing',
    latitude: 25.7751,
    longitude: 88.8932,
    categories: ['Paper', 'E-waste', 'Plastic'] as WasteCategory[],
    status: 'open' as const,
  },
  {
    id: 'st_sports',
    name: 'Sports Ground Collection Point',
    code: 'ST-08',
    location_name: 'Campus Field Pavilion',
    latitude: 25.7731,
    longitude: 88.8946,
    categories: ['Plastic', 'Organic', 'Metal', 'Glass'] as WasteCategory[],
    status: 'maintenance' as const,
  },
];

function daysAgoTimestamp(daysAgo: number, hour = 11): Timestamp {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, 15, 0, 0);
  return Timestamp.fromDate(d);
}

export async function initializeCorePlatformDefaults(): Promise<void> {
  const sysRef = doc(db, 'system', 'config');
  const statsRef = doc(db, 'publicStats', 'global');
  const baustRef = doc(db, 'universities', 'baust');

  try {
    const [sysSnap, statsSnap, baustSnap] = await Promise.all([
      getDoc(sysRef),
      getDoc(statsRef),
      getDoc(baustRef),
    ]);

    const batch = writeBatch(db);
    let hasWrites = false;

    if (!sysSnap.exists()) {
      batch.set(sysRef, {
        active_dataset: 'none',
        seed_version: 0,
        demo_seeded: false,
        platform_status: 'operational',
        points_per_kg: DEFAULT_POINTS_PER_KG,
        rounding_mode: 'round',
        updated_at: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (!statsSnap.exists()) {
      batch.set(statsRef, {
        total_participants: 0,
        total_volunteers: 0,
        total_verified_weight: 0,
        total_contributions: 0,
        total_points_awarded: 0,
        total_recycled_weight: 0,
        total_stations: 0,
        demo_participants: 0,
        demo_volunteers: 0,
        demo_verified_weight: 0,
        demo_contributions: 0,
        demo_points_awarded: 0,
        demo_recycled_weight: 0,
        updated_at: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (!baustSnap.exists()) {
      batch.set(baustRef, {
        name: 'Bangladesh Army University of Science and Technology (BAUST)',
        short_name: 'BAUST',
        location: 'Saidpur Cantonment, Nilphamari',
        campus: 'Saidpur Main Campus',
        is_active: true,
        is_demo_seed: false,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system/config');
  }
}

export async function seedDemoDataset(
  onProgress?: (label: string, current: number, total: number) => void
): Promise<SeedReport> {
  const actor = auth.currentUser;
  if (!actor || !actor.emailVerified) {
    throw new Error('Verified Admin authentication is required to seed initial data.');
  }

  await initializeCorePlatformDefaults();

  const meta = {
    is_demo_seed: true,
    dataset_id: DEMO_DATASET_ID,
    seed_version: DEMO_SEED_VERSION,
  };

  const tasks: WriteTask[] = [];

  // 1. Universities (BAUST primary already exists as non-demo; add 3 sample partner universities)
  const demoUnis = [
    {
      id: 'hstu',
      name: 'Hajee Mohammad Danesh Science and Technology University (HSTU)',
      short_name: 'HSTU',
      location: 'Dinajpur',
      campus: 'Basherhat Campus',
    },
    {
      id: 'brur',
      name: 'Begum Rokeya University, Rangpur (BRUR)',
      short_name: 'BRUR',
      location: 'Rangpur',
      campus: 'Park Mor Campus',
    },
    {
      id: 'ruet',
      name: 'Rajshahi University of Engineering & Technology (RUET)',
      short_name: 'RUET',
      location: 'Rajshahi',
      campus: 'Talaimari Campus',
    },
  ];
  for (const u of demoUnis) {
    tasks.push({
      col: 'universities',
      id: u.id,
      data: {
        name: u.name,
        short_name: u.short_name,
        location: u.location,
        campus: u.campus,
        is_active: true,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  // 2. 8 Stations
  for (const st of DEMO_STATIONS) {
    tasks.push({
      col: 'stations',
      id: st.id,
      data: {
        name: st.name,
        code: st.code,
        university_id: 'baust',
        location_name: st.location_name,
        latitude: st.latitude,
        longitude: st.longitude,
        accepted_categories: st.categories,
        operating_status: st.status,
        assigned_volunteer_uids: [],
        is_demo_coordinates: true,
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  // 3. 5 Default Reward Catalog Items
  const rewards = [
    {
      id: 'reward_demo_certificate',
      name: 'GreenFest Certificate',
      description: 'Official BAUST CSE Fest 2027 Sustainability Participation & Impact Certificate.',
      points_required: 100,
      available_quantity: 120,
      image_url: REWARD_IMAGES.championBadge,
    },
    {
      id: 'reward_demo_notebook',
      name: 'Eco-Friendly Notebook',
      description: 'Recycled kraft-paper hardcover notebook paired with a bamboo pen.',
      points_required: 150,
      available_quantity: 65,
      image_url: REWARD_IMAGES.ecoNotebook,
    },
    {
      id: 'reward_demo_bottle',
      name: 'Reusable Water Bottle',
      description: 'Insulated matte forest-green stainless steel bottle with leaf engraving.',
      points_required: 250,
      available_quantity: 40,
      image_url: REWARD_IMAGES.waterBottle,
    },
    {
      id: 'reward_demo_badge',
      name: 'Green Champion Badge',
      description: 'Brushed anodized emerald & brass GreenFest leadership medallion.',
      points_required: 500,
      available_quantity: 25,
      image_url: REWARD_IMAGES.championBadge,
    },
    {
      id: 'reward_demo_kit',
      name: 'Campus Sustainability Kit',
      description: 'Organic cotton canvas tote, reusable steel tumbler, and bamboo cutlery roll.',
      points_required: 700,
      available_quantity: 18,
      image_url: REWARD_IMAGES.sustainabilityKit,
    },
  ];
  for (const r of rewards) {
    tasks.push({
      col: 'rewardCatalog',
      id: r.id,
      data: {
        name: r.name,
        description: r.description,
        points_required: r.points_required,
        available_quantity: r.available_quantity,
        image_url: r.image_url,
        is_active: true,
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  // 4. 6 Fictional Teams
  const teamDefs = [
    { id: 'team_demo_1', name: 'ZeroWaste Coders', desc: 'CSE batch sustainability squad' },
    { id: 'team_demo_2', name: 'EcoCircuit BAUST', desc: 'EEE e-waste and battery recovery group' },
    { id: 'team_demo_3', name: 'GreenMech Collective', desc: 'ME metal & industrial scrap recyclers' },
    { id: 'team_demo_4', name: 'Saidpur Paper Trail', desc: 'Campus paper & notebook recovery team' },
    { id: 'team_demo_5', name: 'BioLoop Canteen', desc: 'Cafeteria organic & PET sorting unit' },
    { id: 'team_demo_6', name: 'Northern Eco League', desc: 'Inter-department campus cleanup team' },
  ];

  // Track totals per participant & team (only finally approved contributions accrue points/weight)
  const pPoints: number[] = new Array(FICTIONAL_PARTICIPANTS.length).fill(0);
  const pWeight: number[] = new Array(FICTIONAL_PARTICIPANTS.length).fill(0);
  const pCount: number[] = new Array(FICTIONAL_PARTICIPANTS.length).fill(0);
  const teamPoints: number[] = new Array(teamDefs.length).fill(0);
  const teamWeight: number[] = new Array(teamDefs.length).fill(0);
  const teamCount: number[] = new Array(teamDefs.length).fill(0);
  const invTotals: Record<string, { stationId: string; stationName: string; cat: WasteCategory; weight: number }> = {};

  let totalDemoVerifiedWeight = 0;
  let totalDemoPoints = 0;
  const totalDemoContribs = 85;

  // 5. 85 Sample Contributions across 10 days using the 2-stage workflow
  for (let i = 0; i < totalDemoContribs; i++) {
    const pIdx = i % FICTIONAL_PARTICIPANTS.length;
    const pUid = `demo_part_${String(pIdx + 1).padStart(2, '0')}`;
    const st = DEMO_STATIONS[i % DEMO_STATIONS.length];
    const cat = st.categories[i % st.categories.length];
    const teamIdx = pIdx % teamDefs.length;
    const estWeight = Number((1.2 + ((i * 7) % 14) * 0.45).toFixed(2));
    const daysAgo = i % 10;

    // Distribution across all workflow stages:
    // 65% approved, 15% pending_admin_review, 10% pending_volunteer_verification, 5% rejected_by_volunteer, 5% returned_for_reverification
    const mod = i % 20;
    const workflowStatus =
      mod < 13
        ? 'approved'
        : mod < 16
        ? 'pending_admin_review'
        : mod < 18
        ? 'pending_volunteer_verification'
        : mod === 18
        ? 'rejected_by_volunteer'
        : 'returned_for_reverification';

    const legacyVStatus =
      workflowStatus === 'approved'
        ? 'verified'
        : workflowStatus === 'rejected_by_volunteer'
        ? 'rejected'
        : workflowStatus === 'returned_for_reverification'
        ? 'flagged'
        : 'pending';

    const verifiedWeight =
      workflowStatus === 'approved' || workflowStatus === 'pending_admin_review' || workflowStatus === 'returned_for_reverification'
        ? Number((estWeight * 0.95).toFixed(2))
        : 0;
    const pts =
      workflowStatus === 'approved'
        ? calculateContributionPoints(verifiedWeight, cat, DEFAULT_POINTS_PER_KG, 'round')
        : 0;

    if (workflowStatus === 'approved') {
      pPoints[pIdx] += pts;
      pWeight[pIdx] = Number((pWeight[pIdx] + verifiedWeight).toFixed(2));
      pCount[pIdx] += 1;
      teamPoints[teamIdx] += pts;
      teamWeight[teamIdx] = Number((teamWeight[teamIdx] + verifiedWeight).toFixed(2));
      teamCount[teamIdx] += 1;
      totalDemoVerifiedWeight = Number((totalDemoVerifiedWeight + verifiedWeight).toFixed(2));
      totalDemoPoints += pts;

      const invKey = `${st.id}_${cat.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      if (!invTotals[invKey]) {
        invTotals[invKey] = { stationId: st.id, stationName: st.name, cat, weight: 0 };
      }
      invTotals[invKey].weight = Number((invTotals[invKey].weight + verifiedWeight).toFixed(2));
    }

    const contribId = `demo_contrib_${String(i + 1).padStart(3, '0')}`;
    const volIdx = i % FICTIONAL_VOLUNTEERS.length;
    const volUid = `demo_vol_${String(volIdx + 1).padStart(2, '0')}`;
    const volName = FICTIONAL_VOLUNTEERS[volIdx].name;
    const submittedIso = daysAgoTimestamp(daysAgo, 10).toDate().toISOString();
    const verifiedIso = daysAgoTimestamp(daysAgo, 13).toDate().toISOString();
    const approvedIso = daysAgoTimestamp(daysAgo, 15).toDate().toISOString();

    const history: Array<Record<string, unknown>> = [
      {
        action: 'submitted',
        actor_uid: pUid,
        actor_name: FICTIONAL_PARTICIPANTS[pIdx].name,
        actor_role: 'Participant',
        status_after: 'pending_volunteer_verification',
        verified_weight: estWeight,
        waste_category: cat,
        timestamp_iso: submittedIso,
      },
    ];
    if (workflowStatus !== 'pending_volunteer_verification') {
      history.push({
        action: workflowStatus === 'rejected_by_volunteer' ? 'volunteer_rejected' : 'volunteer_verified',
        actor_uid: volUid,
        actor_name: volName,
        actor_role: 'Volunteer',
        status_after: workflowStatus === 'rejected_by_volunteer' ? 'rejected_by_volunteer' : 'pending_admin_review',
        note:
          workflowStatus === 'rejected_by_volunteer'
            ? 'Contaminated mixed batch rejected at station scale.'
            : 'Weighed on calibrated station scale.',
        verified_weight: verifiedWeight,
        waste_category: cat,
        timestamp_iso: verifiedIso,
      });
    }
    if (workflowStatus === 'approved') {
      history.push({
        action: 'admin_approved',
        actor_uid: actor.uid,
        actor_name: actor.displayName || 'Admin',
        actor_role: 'Admin',
        status_after: 'approved',
        note: 'Final Admin verification completed.',
        verified_weight: verifiedWeight,
        waste_category: cat,
        points_awarded: pts,
        timestamp_iso: approvedIso,
      });
    } else if (workflowStatus === 'returned_for_reverification') {
      history.push({
        action: 'admin_returned',
        actor_uid: actor.uid,
        actor_name: actor.displayName || 'Admin',
        actor_role: 'Admin',
        status_after: 'returned_for_reverification',
        note: 'Please double-check dry vs moisture weight at station.',
        timestamp_iso: approvedIso,
      });
    }

    tasks.push({
      col: 'contributions',
      id: contribId,
      data: {
        participant_uid: pUid,
        participant_name_snapshot: FICTIONAL_PARTICIPANTS[pIdx].name,
        university_id: i < 28 ? 'baust' : i < 31 ? 'hstu' : i < 33 ? 'brur' : 'ruet',
        department: FICTIONAL_PARTICIPANTS[pIdx].dept,
        team_id: teamDefs[teamIdx].id,
        station_id: st.id,
        waste_category: cat,
        verified_category: cat,
        estimated_weight: estWeight,
        claimed_weight: estWeight,
        verified_weight: verifiedWeight,
        unit: 'kg',
        description: `${cat} batch logged at ${st.code}`,
        submission_status: 'submitted',
        verification_status: legacyVStatus,
        status: workflowStatus,
        ...(workflowStatus !== 'pending_volunteer_verification'
          ? {
              verified_by: volUid,
              verified_by_name: volName,
              verified_at: daysAgoTimestamp(daysAgo, 13),
              verification_notes:
                workflowStatus === 'rejected_by_volunteer'
                  ? 'Contaminated batch rejected during station inspection.'
                  : 'Weighed on calibrated station scale.',
            }
          : {}),
        ...(workflowStatus === 'approved'
          ? {
              approved_by: actor.uid,
              approved_by_name: actor.displayName || 'Admin',
              approved_at: daysAgoTimestamp(daysAgo, 15),
            }
          : {}),
        ...(workflowStatus === 'rejected_by_volunteer'
          ? { rejection_reason: 'Contaminated batch rejected during station inspection.' }
          : {}),
        ...(workflowStatus === 'returned_for_reverification'
          ? {
              returned_by: actor.uid,
              returned_by_name: actor.displayName || 'Admin',
              returned_at: daysAgoTimestamp(daysAgo, 15),
              return_reason: 'Please double-check dry vs moisture weight at station.',
            }
          : {}),
        action_history: history,
        submitted_at: daysAgoTimestamp(daysAgo, 10),
        points_awarded: pts,
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });

    if (workflowStatus === 'approved' && pts > 0) {
      tasks.push({
        col: 'rewardLedger',
        id: `contrib_${contribId}`,
        data: {
          participant_uid: pUid,
          transaction_type: 'earn',
          points: pts,
          reference_type: 'contribution',
          reference_id: contribId,
          description: `Approved ${verifiedWeight} kg ${cat} contribution`,
          approved_by: actor.uid,
          approved_by_name: actor.displayName || 'Admin',
          created_at: daysAgoTimestamp(daysAgo, 15),
          ...meta,
        },
      });
    }
  }

  // 6. 35 Fictional Participants (UserProfiles + qualifying PublicLeaderboard)
  for (let i = 0; i < FICTIONAL_PARTICIPANTS.length; i++) {
    const p = FICTIONAL_PARTICIPANTS[i];
    const uid = `demo_part_${String(i + 1).padStart(2, '0')}`;
    const uniId = i < 28 ? 'baust' : i < 31 ? 'hstu' : i < 33 ? 'brur' : 'ruet';
    const teamIdx = i % teamDefs.length;

    tasks.push({
      col: 'users',
      id: uid,
      data: {
        uid,
        full_name: p.name,
        email: `${uid}@sample.greenfest.invalid`,
        university_id: uniId,
        department: p.dept,
        student_id: `GF-27-${String(101 + i)}`,
        account_status: 'active',
        email_verified: true,
        total_points: pPoints[i],
        total_verified_weight: pWeight[i],
        approved_contributions_count: pCount[i],
        points_updated_at: daysAgoTimestamp(i % 4, 15),
        team_id: teamDefs[teamIdx].id,
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });

    if (pPoints[i] > 0) {
      tasks.push({
        col: 'publicLeaderboard',
        id: uid,
        data: {
          participant_uid: uid,
          display_name: p.name,
          university_id: uniId,
          department: p.dept,
          team_id: teamDefs[teamIdx].id,
          team_name: teamDefs[teamIdx].name,
          points: pPoints[i],
          verified_weight: pWeight[i],
          verified_count: pCount[i],
          points_updated_at: daysAgoTimestamp(i % 4, 15),
          ...meta,
          updated_at: serverTimestamp(),
        },
      });
    }
  }

  // 7. Write 6 Teams with computed approved totals
  for (let i = 0; i < teamDefs.length; i++) {
    const members: string[] = [];
    for (let m = i; m < FICTIONAL_PARTICIPANTS.length; m += teamDefs.length) {
      members.push(`demo_part_${String(m + 1).padStart(2, '0')}`);
    }
    tasks.push({
      col: 'teams',
      id: teamDefs[i].id,
      data: {
        name: teamDefs[i].name,
        description: teamDefs[i].desc,
        university_id: 'baust',
        leader_uid: members[0],
        member_uids: members,
        total_verified_weight: teamWeight[i],
        total_points: teamPoints[i],
        approved_contributions_count: teamCount[i],
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  // 8. 10 Fictional Volunteers + 12 Shifts + 12 Attendance
  for (let i = 0; i < FICTIONAL_VOLUNTEERS.length; i++) {
    const v = FICTIONAL_VOLUNTEERS[i];
    const vid = `demo_vol_${String(i + 1).padStart(2, '0')}`;
    const st = DEMO_STATIONS[v.stationIdx];
    tasks.push({
      col: 'volunteers',
      id: vid,
      data: {
        uid: vid,
        display_name: v.name,
        email: `${vid}@sample.greenfest.invalid`,
        university_id: 'baust',
        department: i % 2 === 0 ? 'CSE' : 'EEE',
        assigned_station_ids: i < 9 ? [st.id] : [],
        assigned_zones: i < 9 ? [v.zone] : [],
        volunteer_status: i < 9 ? 'approved' : 'pending',
        availability: 'Weekdays 09:00–17:00',
        ...(i < 9
          ? {
              reviewed_by: actor.uid,
              reviewed_by_name: actor.displayName || 'Admin',
              reviewed_at: daysAgoTimestamp(5, 11),
            }
          : {}),
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  for (let i = 0; i < 12; i++) {
    const st = DEMO_STATIONS[i % DEMO_STATIONS.length];
    const volId = `demo_vol_${String((i % FICTIONAL_VOLUNTEERS.length) + 1).padStart(2, '0')}`;
    const volName = FICTIONAL_VOLUNTEERS[i % FICTIONAL_VOLUNTEERS.length].name;
    const shiftId = `demo_shift_${String(i + 1).padStart(2, '0')}`;
    const dayOffset = (i % 6) - 2;
    const startD = new Date();
    startD.setDate(startD.getDate() + dayOffset);
    startD.setHours(9, 0, 0, 0);
    const endD = new Date(startD.getTime() + 4 * 3600 * 1000);

    tasks.push({
      col: 'shifts',
      id: shiftId,
      data: {
        station_id: st.id,
        station_name: st.name,
        university_id: 'baust',
        volunteer_uids: [volId],
        start_time: Timestamp.fromDate(startD),
        end_time: Timestamp.fromDate(endD),
        shift_status: dayOffset < 0 ? 'completed' : dayOffset === 0 ? 'active' : 'scheduled',
        created_by: actor.uid,
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });

    tasks.push({
      col: 'attendance',
      id: `demo_att_${String(i + 1).padStart(2, '0')}`,
      data: {
        volunteer_uid: volId,
        volunteer_name: volName,
        shift_id: shiftId,
        station_id: st.id,
        check_in: Timestamp.fromDate(startD),
        ...(dayOffset < 0 ? { check_out: Timestamp.fromDate(endD) } : {}),
        attendance_status: dayOffset < 0 ? 'checked_out' : 'checked_in',
        recorded_by: actor.uid,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  // 9. 12 Demo Reward Claims
  for (let i = 0; i < 12; i++) {
    const pIdx = i % 10;
    const pUid = `demo_part_${String(pIdx + 1).padStart(2, '0')}`;
    const rew = rewards[i % rewards.length];
    const claimId = `demo_claim_${String(i + 1).padStart(2, '0')}`;
    const status = i < 4 ? 'fulfilled' : i < 8 ? 'approved' : i < 11 ? 'pending' : 'rejected';
    tasks.push({
      col: 'rewardClaims',
      id: claimId,
      data: {
        participant_uid: pUid,
        participant_name: FICTIONAL_PARTICIPANTS[pIdx].name,
        reward_id: rew.id,
        reward_name: rew.name,
        points_spent: rew.points_required,
        claim_status: status,
        claimed_at: daysAgoTimestamp(i % 5, 16),
        ...(status !== 'pending'
          ? { processed_by: actor.uid, processed_at: daysAgoTimestamp(i % 3, 17) }
          : {}),
        notes: 'Verified reward redemption record',
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  // 10. 6 Announcements, 8 Tickets, 6 Incidents
  const announcements = [
    {
      id: 'demo_ann_1',
      title: 'Welcome to BAUST CSE Fest 2027 GreenFest Recovery Drive',
      content: 'Bring clean PET bottles, paper, and e-waste to any of the 8 campus stations to earn verified sustainability points.',
      audience: 'all',
    },
    {
      id: 'demo_ann_2',
      title: 'E-Waste Collection Bonus Active at CSE Department Station',
      content: 'Calibrated bins for cables, circuit boards, and batteries are now open at ST-03 CSE Department Station (15 pts/kg).',
      audience: 'participants',
    },
    {
      id: 'demo_ann_3',
      title: 'Volunteer Calibration & Shift Briefing Schedule',
      content: 'All station volunteers must check in via the Volunteer Portal 15 minutes before shift start.',
      audience: 'volunteers',
    },
    {
      id: 'demo_ann_4',
      title: 'Cafeteria Organic Composting Handover Window',
      content: 'Daily organic waste handovers occur at 17:30 from Cafeteria Station ST-04.',
      audience: 'staff',
    },
    {
      id: 'demo_ann_5',
      title: 'Reward Fulfillment Desk Hours at Student Common Room',
      content: 'Approved reward claims can be collected from the GreenFest booth daily between 14:00 and 17:00.',
      audience: 'all',
    },
  ];
  for (let i = 0; i < announcements.length; i++) {
    tasks.push({
      col: 'announcements',
      id: announcements[i].id,
      data: {
        title: announcements[i].title,
        content: announcements[i].content,
        audience: announcements[i].audience,
        published_by: actor.uid,
        published_at: daysAgoTimestamp(i, 9),
        status: 'published',
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  for (let i = 0; i < 8; i++) {
    const pIdx = i % 8;
    const pUid = `demo_part_${String(pIdx + 1).padStart(2, '0')}`;
    const cats = ['contribution', 'rewards', 'station', 'account', 'other'];
    const statuses = ['open', 'in_progress', 'resolved', 'closed'];
    tasks.push({
      col: 'tickets',
      id: `demo_tkt_${String(i + 1).padStart(2, '0')}`,
      data: {
        created_by: pUid,
        creator_name: FICTIONAL_PARTICIPANTS[pIdx].name,
        subject: `Inquiry #${i + 1}: Station verification & points check`,
        description: 'Support inquiry regarding station weight verification and points ledger reconciliation.',
        category: cats[i % cats.length],
        status: statuses[i % statuses.length],
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  for (let i = 0; i < 6; i++) {
    const st = DEMO_STATIONS[i % DEMO_STATIONS.length];
    const types = ['overflow', 'contamination', 'equipment', 'safety', 'other'];
    const sevs = ['low', 'medium', 'high', 'medium'];
    const statuses = ['open', 'investigating', 'resolved'];
    tasks.push({
      col: 'incidents',
      id: `demo_inc_${String(i + 1).padStart(2, '0')}`,
      data: {
        reported_by: `demo_vol_0${(i % 8) + 1}`,
        reporter_name: FICTIONAL_VOLUNTEERS[i % 8].name,
        station_id: st.id,
        station_name: st.name,
        incident_type: types[i % types.length],
        description: `Operational incident logged at ${st.code} for bin capacity & sorting inspection.`,
        severity: sevs[i % sevs.length],
        status: statuses[i % statuses.length],
        is_deleted: false,
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  // 11. Inventory & 8 Handovers
  let totalDemoRecycledWeight = 0;
  for (let i = 0; i < 8; i++) {
    const st = DEMO_STATIONS[i % DEMO_STATIONS.length];
    const cat = WASTE_CATEGORIES[i % 5];
    const hoWeight = Number((6.5 + i * 2.1).toFixed(2));
    totalDemoRecycledWeight = Number((totalDemoRecycledWeight + hoWeight).toFixed(2));
    tasks.push({
      col: 'handovers',
      id: `demo_ho_${String(i + 1).padStart(2, '0')}`,
      data: {
        station_id: st.id,
        station_name: st.name,
        waste_category: cat,
        weight: hoWeight,
        unit: 'kg',
        received_by: 'Saidpur Eco-Recovery Partner',
        handed_over_by: actor.uid,
        handover_status: 'completed',
        handover_date: daysAgoTimestamp(i % 6, 17),
        notes: 'Recycling partner handover receipt.',
        ...meta,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
  }

  for (const [invId, entry] of Object.entries(invTotals)) {
    tasks.push({
      col: 'inventory',
      id: invId,
      data: {
        station_id: entry.stationId,
        station_name: entry.stationName,
        waste_category: entry.cat,
        current_weight: entry.weight,
        unit: 'kg',
        last_updated_by: actor.uid,
        updated_at: serverTimestamp(),
        ...meta,
      },
    });
  }

  // Execute idempotently in chunks of 350
  const report: SeedReport = {
    datasetId: DEMO_DATASET_ID,
    seedVersion: DEMO_SEED_VERSION,
    created: 0,
    skipped: 0,
    failed: 0,
    details: [],
  };

  const chunkSize = 350;
  const total = tasks.length;

  for (let start = 0; start < tasks.length; start += chunkSize) {
    const slice = tasks.slice(start, start + chunkSize);
    onProgress?.(
      `Writing demo batch ${Math.floor(start / chunkSize) + 1} of ${Math.ceil(total / chunkSize)}`,
      start,
      total
    );

    const batch = writeBatch(db);
    let batchCount = 0;

    // Check existence to remain strictly idempotent and never overwrite modified/real records
    const checks = await Promise.all(
      slice.map((item) => getDoc(doc(db, item.col, item.id)))
    );

    for (let j = 0; j < slice.length; j++) {
      const item = slice[j];
      if (checks[j].exists()) {
        report.skipped += 1;
      } else {
        batch.set(doc(db, item.col, item.id), item.data);
        batchCount += 1;
      }
    }

    if (batchCount > 0) {
      try {
        await batch.commit();
        report.created += batchCount;
      } catch (err) {
        report.failed += batchCount;
        report.details.push(err instanceof Error ? err.message : String(err));
      }
    }
  }

  // Update publicStats/global demo fields + system/config
  try {
    const statsSnap = await getDoc(doc(db, 'publicStats', 'global'));
    const prevStats = statsSnap.exists() ? statsSnap.data() : {};
    const sysSnap = await getDoc(doc(db, 'system', 'config'));
    const prevSys = sysSnap.exists() ? sysSnap.data() : {};

    const metaBatch = writeBatch(db);
    metaBatch.set(doc(db, 'publicStats', 'global'), {
      total_participants: prevStats.total_participants || 0,
      total_volunteers: prevStats.total_volunteers || 0,
      total_verified_weight: prevStats.total_verified_weight || 0,
      total_contributions: prevStats.total_contributions || 0,
      total_points_awarded: prevStats.total_points_awarded || 0,
      total_recycled_weight: prevStats.total_recycled_weight || 0,
      total_stations: DEMO_STATIONS.length,
      demo_participants: FICTIONAL_PARTICIPANTS.length,
      demo_volunteers: FICTIONAL_VOLUNTEERS.length,
      demo_verified_weight: totalDemoVerifiedWeight,
      demo_contributions: totalDemoContribs,
      demo_points_awarded: totalDemoPoints,
      demo_recycled_weight: totalDemoRecycledWeight,
      updated_at: serverTimestamp(),
    });
    metaBatch.set(doc(db, 'system', 'config'), {
      active_dataset: DEMO_DATASET_ID,
      seed_version: DEMO_SEED_VERSION,
      demo_seeded: true,
      platform_status: prevSys.platform_status || 'operational',
      points_per_kg: prevSys.points_per_kg || DEFAULT_POINTS_PER_KG,
      rounding_mode: prevSys.rounding_mode || 'round',
      updated_at: serverTimestamp(),
    });
    await metaBatch.commit();
  } catch (err) {
    report.failed += 1;
    report.details.push(err instanceof Error ? err.message : String(err));
  }

  await recordAuditLog({
    action: 'DEMO_DATASET_SEEDED',
    entityType: 'system',
    entityId: DEMO_DATASET_ID,
    description: `Seeded demo dataset v${DEMO_SEED_VERSION}: ${report.created} created, ${report.skipped} skipped, ${report.failed} failed`,
    metadata: {
      created: report.created,
      skipped: report.skipped,
      failed: report.failed,
    },
  });

  onProgress?.('Completed', total, total);
  return report;
}

const DEMO_COLLECTIONS = [
  'universities',
  'users',
  'teams',
  'stations',
  'contributions',
  'volunteers',
  'shifts',
  'attendance',
  'rewardCatalog',
  'rewardClaims',
  'rewardLedger',
  'announcements',
  'tickets',
  'incidents',
  'inventory',
  'handovers',
  'publicLeaderboard',
];

export async function clearDemoDatasetOnly(
  onProgress?: (label: string, current: number, total: number) => void
): Promise<{ deleted: number; failed: number }> {
  const actor = auth.currentUser;
  if (!actor || !actor.emailVerified) {
    throw new Error('Verified Admin authentication is required for cleanup.');
  }

  let deleted = 0;
  let failed = 0;

  for (let i = 0; i < DEMO_COLLECTIONS.length; i++) {
    const colName = DEMO_COLLECTIONS[i];
    onProgress?.(`Cleaning demo records from ${colName}`, i, DEMO_COLLECTIONS.length);

    try {
      const snap = await getDocs(
        query(
          collection(db, colName),
          where('is_demo_seed', '==', true),
          where('dataset_id', '==', DEMO_DATASET_ID)
        )
      );
      const targetDocs = snap.docs.filter(
        (d) => d.data().is_demo_seed === true && d.data().dataset_id === DEMO_DATASET_ID
      );
      if (targetDocs.length === 0) continue;

      for (let start = 0; start < targetDocs.length; start += 350) {
        const chunk = targetDocs.slice(start, start + 350);
        const batch = writeBatch(db);
        for (const d of chunk) {
          batch.delete(d.ref);
        }
        await batch.commit();
        deleted += chunk.length;
      }
    } catch (err) {
      failed += 1;
      console.error(`Failed cleaning ${colName}:`, err);
    }
  }

  // Reset only demo_* metrics in publicStats while preserving real metrics
  const statsRef = doc(db, 'publicStats', 'global');
  const statsSnap = await getDoc(statsRef);
  const prev = statsSnap.exists() ? statsSnap.data() : {};
  const sysRef = doc(db, 'system', 'config');
  const sysSnap = await getDoc(sysRef);
  const prevSys = sysSnap.exists() ? sysSnap.data() : {};

  const realStationsSnap = await getDocs(
    query(collection(db, 'stations'), where('is_deleted', '==', false))
  );

  const batch = writeBatch(db);
  batch.set(statsRef, {
    total_participants: prev.total_participants || 0,
    total_volunteers: prev.total_volunteers || 0,
    total_verified_weight: prev.total_verified_weight || 0,
    total_contributions: prev.total_contributions || 0,
    total_points_awarded: prev.total_points_awarded || 0,
    total_recycled_weight: prev.total_recycled_weight || 0,
    total_stations: realStationsSnap.size,
    demo_participants: 0,
    demo_volunteers: 0,
    demo_verified_weight: 0,
    demo_contributions: 0,
    demo_points_awarded: 0,
    demo_recycled_weight: 0,
    updated_at: serverTimestamp(),
  });
  batch.set(sysRef, {
    active_dataset: 'none',
    seed_version: 0,
    demo_seeded: false,
    platform_status: prevSys.platform_status || 'operational',
    points_per_kg: prevSys.points_per_kg || DEFAULT_POINTS_PER_KG,
    rounding_mode: prevSys.rounding_mode || 'round',
    updated_at: serverTimestamp(),
  });
  await batch.commit();

  await recordAuditLog({
    action: 'DEMO_DATASET_CLEARED',
    entityType: 'system',
    entityId: DEMO_DATASET_ID,
    description: `Safely removed ${deleted} demo-only records; preserved all real campus records`,
    metadata: { deleted, failed },
  });

  onProgress?.('Cleanup completed', DEMO_COLLECTIONS.length, DEMO_COLLECTIONS.length);
  return { deleted, failed };
}
