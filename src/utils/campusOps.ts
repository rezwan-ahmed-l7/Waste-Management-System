import {
  AttendanceWindow,
  BinCompartmentMode,
  CampusAttendanceRecord,
  CampusAttendanceStatus,
  CampusBuilding,
  CampusFloor,
  CampusWasteCategory,
  CampusZone,
  CleanerAssignment,
  CleaningSchedule,
  CleaningTask,
  CleaningTaskCategory,
  Dustbin,
  IssueReport,
  MaintenanceTask,
  ScheduleRoundType,
  TaskChecklistItem,
  WasteCategoryCode,
} from '../types/models';

export const BAUST_CAMPUS_CENTER: [number, number] = [25.7631, 88.9175];

export interface InitialZoneSeed {
  id: string;
  zone_code: string;
  name: string;
  name_bn: string;
  description: string;
  description_bn: string;
  has_floors: boolean;
  latitude: number;
  longitude: number;
  is_approximate_coords: boolean;
  proposed_cleaner_slots: number;
}

export const BAUST_INITIAL_ZONES: InitialZoneSeed[] = [
  {
    id: 'zone_ab',
    zone_code: 'AB',
    name: 'Zone A — Academic Building',
    name_bn: 'জোন এ — একাডেমিক ভবন',
    description: 'Six-floor Academic Building (Ground Floor through 5th Floor) with 4 dustbins per floor.',
    description_bn: 'ছয়তলা একাডেমিক ভবন (নিচতলা থেকে ৫ম তলা) প্রতিটি তলায় ৪টি ডাস্টবিনসহ।',
    has_floors: true,
    latitude: 25.7631,
    longitude: 88.9175,
    is_approximate_coords: true,
    proposed_cleaner_slots: 3,
  },
  {
    id: 'zone_adm',
    zone_code: 'ADM',
    name: 'Zone B — Admission Building',
    name_bn: 'জোন বি — অ্যাডমিশন ভবন',
    description: 'Admission and administrative reception building area with 4 dustbins.',
    description_bn: 'অ্যাডমিশন ও প্রশাসনিক অভ্যর্থনা ভবন এলাকা (৪টি ডাস্টবিন)।',
    has_floors: false,
    latitude: 25.7636,
    longitude: 88.9171,
    is_approximate_coords: true,
    proposed_cleaner_slots: 1,
  },
  {
    id: 'zone_can',
    zone_code: 'CAN',
    name: 'Zone C — Canteen Area',
    name_bn: 'জোন সি — ক্যান্টিন এলাকা',
    description: 'Campus canteen dining, food waste handling, and surrounding seating zone.',
    description_bn: 'ক্যাম্পাস ক্যান্টিন, খাদ্য বর্জ্য সংগ্রহ ও আশেপাশের বসার এলাকা।',
    has_floors: false,
    latitude: 25.7627,
    longitude: 88.9181,
    is_approximate_coords: true,
    proposed_cleaner_slots: 1,
  },
  {
    id: 'zone_law',
    zone_code: 'LAW',
    name: 'Zone D — Lawn and Green Area',
    name_bn: 'জোন ডি — লন ও সবুজ এলাকা',
    description:
      'Green area and lawn between Academic Building and Additional Building, including the gate-to-lawn corridor.',
    description_bn:
      'একাডেমিক ভবন ও অতিরিক্ত ভবনের মধ্যবর্তী সবুজ লন এবং গেট-টু-লন চলাচল এলাকা।',
    has_floors: false,
    latitude: 25.7633,
    longitude: 88.9178,
    is_approximate_coords: true,
    proposed_cleaner_slots: 1,
  },
  {
    id: 'zone_jh_ict',
    zone_code: 'JH-ICT',
    name: 'Zone E — Jikrul Haque Hall ICT Area',
    name_bn: 'জোন ই — জিকরুল হক হল আইসিটি এলাকা',
    description: 'ICT department classroom and corridor wing inside Jikrul Haque Hall.',
    description_bn: 'জিকরুল হক হলের আইসিটি বিভাগের শ্রেণিকক্ষ ও করিডোর অংশ।',
    has_floors: false,
    latitude: 25.7624,
    longitude: 88.9169,
    is_approximate_coords: true,
    proposed_cleaner_slots: 1,
  },
];

export interface InitialBuildingSeed {
  id: string;
  building_code: string;
  name: string;
  name_bn: string;
  zone_id: string;
  floor_count: number;
  description: string;
  latitude: number;
  longitude: number;
  is_approximate_coords: boolean;
}

export const BAUST_INITIAL_BUILDINGS: InitialBuildingSeed[] = [
  {
    id: 'bldg_academic',
    building_code: 'AB',
    name: 'Academic Building',
    name_bn: 'একাডেমিক ভবন',
    zone_id: 'zone_ab',
    floor_count: 6,
    description: 'Primary 6-floor academic complex (GF to F5). Approximate campus coordinates.',
    latitude: 25.7631,
    longitude: 88.9175,
    is_approximate_coords: true,
  },
  {
    id: 'bldg_admission',
    building_code: 'ADM',
    name: 'Admission Building',
    name_bn: 'অ্যাডমিশন ভবন',
    zone_id: 'zone_adm',
    floor_count: 1,
    description: 'Admission office and student services wing. Approximate campus coordinates.',
    latitude: 25.7636,
    longitude: 88.9171,
    is_approximate_coords: true,
  },
  {
    id: 'bldg_canteen',
    building_code: 'CAN',
    name: 'Campus Canteen Block',
    name_bn: 'ক্যাম্পাস ক্যান্টিন',
    zone_id: 'zone_can',
    floor_count: 1,
    description: 'Canteen service counter and dining courtyard. Approximate campus coordinates.',
    latitude: 25.7627,
    longitude: 88.9181,
    is_approximate_coords: true,
  },
  {
    id: 'bldg_jh_ict',
    building_code: 'JH-ICT',
    name: 'Jikrul Haque Hall (ICT Area)',
    name_bn: 'জিকরুল হক হল (আইসিটি অংশ)',
    zone_id: 'zone_jh_ict',
    floor_count: 1,
    description: 'ICT classroom wing inside Jikrul Haque Hall. Approximate campus coordinates.',
    latitude: 25.7624,
    longitude: 88.9169,
    is_approximate_coords: true,
  },
];

export interface InitialFloorSeed {
  id: string;
  floor_code: string;
  floor_number: number;
  name: string;
  name_bn: string;
  zone_id: string;
  building_id: string;
}

export const BAUST_INITIAL_FLOORS: InitialFloorSeed[] = [
  { id: 'floor_ab_gf', floor_code: 'GF', floor_number: 0, name: 'Ground Floor', name_bn: 'নিচতলা (GF)', zone_id: 'zone_ab', building_id: 'bldg_academic' },
  { id: 'floor_ab_f1', floor_code: 'F1', floor_number: 1, name: '1st Floor', name_bn: '১ম তলা (F1)', zone_id: 'zone_ab', building_id: 'bldg_academic' },
  { id: 'floor_ab_f2', floor_code: 'F2', floor_number: 2, name: '2nd Floor', name_bn: '২য় তলা (F2)', zone_id: 'zone_ab', building_id: 'bldg_academic' },
  { id: 'floor_ab_f3', floor_code: 'F3', floor_number: 3, name: '3rd Floor', name_bn: '৩য় তলা (F3)', zone_id: 'zone_ab', building_id: 'bldg_academic' },
  { id: 'floor_ab_f4', floor_code: 'F4', floor_number: 4, name: '4th Floor', name_bn: '৪র্থ তলা (F4)', zone_id: 'zone_ab', building_id: 'bldg_academic' },
  { id: 'floor_ab_f5', floor_code: 'F5', floor_number: 5, name: '5th Floor', name_bn: '৫ম তলা (F5)', zone_id: 'zone_ab', building_id: 'bldg_academic' },
];

export interface InitialAreaSeed {
  id: string;
  area_code: string;
  name: string;
  name_bn: string;
  zone_id: string;
  building_id: string | null;
  floor_id: string | null;
  description: string;
}

export const BAUST_INITIAL_AREAS: InitialAreaSeed[] = [
  { id: 'area_ab_gf', area_code: 'AB-GF', name: 'Academic Building — Ground Floor', name_bn: 'একাডেমিক ভবন — নিচতলা', zone_id: 'zone_ab', building_id: 'bldg_academic', floor_id: 'floor_ab_gf', description: 'Main lobby, entrance corridor, ground classrooms & staircase.' },
  { id: 'area_ab_f1', area_code: 'AB-F1', name: 'Academic Building — 1st Floor', name_bn: 'একাডেমিক ভবন — ১ম তলা', zone_id: 'zone_ab', building_id: 'bldg_academic', floor_id: 'floor_ab_f1', description: '1st floor corridor, classroom entrances, labs & washroom landing.' },
  { id: 'area_ab_f2', area_code: 'AB-F2', name: 'Academic Building — 2nd Floor', name_bn: 'একাডেমিক ভবন — ২য় তলা', zone_id: 'zone_ab', building_id: 'bldg_academic', floor_id: 'floor_ab_f2', description: '2nd floor corridor, laboratories & staircase landings.' },
  { id: 'area_ab_f3', area_code: 'AB-F3', name: 'Academic Building — 3rd Floor', name_bn: 'একাডেমিক ভবন — ৩য় তলা', zone_id: 'zone_ab', building_id: 'bldg_academic', floor_id: 'floor_ab_f3', description: '3rd floor classroom wing, corridor & washroom access.' },
  { id: 'area_ab_f4', area_code: 'AB-F4', name: 'Academic Building — 4th Floor', name_bn: 'একাডেমিক ভবন — ৪র্থ তলা', zone_id: 'zone_ab', building_id: 'bldg_academic', floor_id: 'floor_ab_f4', description: '4th floor classrooms, corridor & labs.' },
  { id: 'area_ab_f5', area_code: 'AB-F5', name: 'Academic Building — 5th Floor', name_bn: 'একাডেমিক ভবন — ৫ম তলা', zone_id: 'zone_ab', building_id: 'bldg_academic', floor_id: 'floor_ab_f5', description: '5th floor classrooms, corridor & upper staircase landing.' },
  { id: 'area_adm_main', area_code: 'ADM-MAIN', name: 'Admission Building & Lobby', name_bn: 'অ্যাডমিশন ভবন ও লবি', zone_id: 'zone_adm', building_id: 'bldg_admission', floor_id: null, description: 'Admission reception desk, waiting corridor & exterior entry.' },
  { id: 'area_can_main', area_code: 'CAN-MAIN', name: 'Canteen Dining & Counter Area', name_bn: 'ক্যান্টিন ডাইনিং ও কাউন্টার এলাকা', zone_id: 'zone_can', building_id: 'bldg_canteen', floor_id: null, description: 'Canteen seating tables, serving counter & outdoor bin bay.' },
  { id: 'area_law_between', area_code: 'LAW-MAIN', name: 'Lawn Between Academic & Additional Building', name_bn: 'একাডেমিক ও অতিরিক্ত ভবনের মধ্যবর্তী লন', zone_id: 'zone_law', building_id: null, floor_id: null, description: 'Central campus green lawn, trees, garden beds & walkway.' },
  { id: 'area_law_gate', area_code: 'LAW-GATE', name: 'Main Gate to Lawn Walkway', name_bn: 'মেইন গেট থেকে লন চলাচল পথ', zone_id: 'zone_law', building_id: null, floor_id: null, description: 'Gate-to-lawn entry walkway and green border.' },
  { id: 'area_jh_ict', area_code: 'JH-ICT-WING', name: 'Jikrul Haque Hall ICT Wing', name_bn: 'জিকরুল হক হল আইসিটি অংশ', zone_id: 'zone_jh_ict', building_id: 'bldg_jh_ict', floor_id: null, description: 'ICT department classrooms, corridor & entry bay in Jikrul Haque Hall.' },
];

export interface InitialDustbinSeed {
  id: string;
  bin_code: string;
  zone_id: string;
  building_id: string | null;
  floor_id: string | null;
  area_id: string;
  location_description: string;
  location_description_bn: string;
  compartment_mode: BinCompartmentMode;
}

const AB_BIN_DESCRIPTIONS: Array<{ en: string; bn: string }> = [
  { en: 'Building lobby / Main staircase landing', bn: 'ভবনের লবি / প্রধান সিঁড়ি ল্যান্ডিং' },
  { en: 'Near classroom entrance (East corridor)', bn: 'শ্রেণিকক্ষের প্রবেশপথের পাশে (পূর্ব করিডোর)' },
  { en: 'Near laboratory wing corridor', bn: 'ল্যাবরেটরি করিডোরের পাশে' },
  { en: 'Near washroom & rear staircase landing', bn: 'ওয়াশরুম ও পেছনের সিঁড়ি ল্যান্ডিংয়ের পাশে' },
];

function buildInitialDustbins(): InitialDustbinSeed[] {
  const bins: InitialDustbinSeed[] = [];

  for (const floor of BAUST_INITIAL_FLOORS) {
    for (let i = 1; i <= 4; i++) {
      const code = `AB-${floor.floor_code}-B0${i}`;
      const desc = AB_BIN_DESCRIPTIONS[i - 1];
      bins.push({
        id: `bin_${code.toLowerCase()}`,
        bin_code: code,
        zone_id: 'zone_ab',
        building_id: 'bldg_academic',
        floor_id: floor.id,
        area_id: `area_ab_${floor.floor_code.toLowerCase()}`,
        location_description: `${floor.name} — ${desc.en}`,
        location_description_bn: `${floor.name_bn} — ${desc.bn}`,
        compartment_mode: 'single',
      });
    }
  }

  const singleZoneBins: Array<{
    prefix: string;
    zoneId: string;
    buildingId: string | null;
    areaId: string;
    spots: Array<{ en: string; bn: string }>;
  }> = [
    {
      prefix: 'ADM',
      zoneId: 'zone_adm',
      buildingId: 'bldg_admission',
      areaId: 'area_adm_main',
      spots: [
        { en: 'Admission building main entrance lobby', bn: 'অ্যাডমিশন ভবনের মূল প্রবেশ লবি' },
        { en: 'Waiting desk & notice board corridor', bn: 'অপেক্ষমাণ ডেস্ক ও নোটিশ বোর্ড করিডোর' },
        { en: 'Administrative wing hallway', bn: 'প্রশাসনিক শাখার করিডোর' },
        { en: 'Admission office side exit', bn: 'অ্যাডমিশন অফিসের পাশের বহির্গমন পথ' },
      ],
    },
    {
      prefix: 'CAN',
      zoneId: 'zone_can',
      buildingId: 'bldg_canteen',
      areaId: 'area_can_main',
      spots: [
        { en: 'Canteen main dining entrance', bn: 'ক্যান্টিনের মূল ডাইনিং প্রবেশপথ' },
        { en: 'Food counter & handwash bay', bn: 'খাদ্য কাউন্টার ও হাত ধোয়ার স্থান' },
        { en: 'Student seating area (South side)', bn: 'শিক্ষার্থী বসার এলাকা (দক্ষিণ দিক)' },
        { en: 'Canteen rear service exit', bn: 'ক্যান্টিনের পেছনের সার্ভিস পথ' },
      ],
    },
    {
      prefix: 'LAW',
      zoneId: 'zone_law',
      buildingId: null,
      areaId: 'area_law_between',
      spots: [
        { en: 'Lawn walkway near Academic Building', bn: 'একাডেমিক ভবনের পাশের লন পথ' },
        { en: 'Central green lawn seating corner', bn: 'কেন্দ্রীয় সবুজ লনের বসার কোণ' },
        { en: 'Lawn border near Additional Building', bn: 'অতিরিক্ত ভবনের পাশের লন সীমানা' },
        { en: 'Main Gate to Lawn entry walkway', bn: 'মেইন গেট থেকে লন প্রবেশ পথ' },
      ],
    },
    {
      prefix: 'JH-ICT',
      zoneId: 'zone_jh_ict',
      buildingId: 'bldg_jh_ict',
      areaId: 'area_jh_ict',
      spots: [
        { en: 'ICT wing entrance corridor', bn: 'আইসিটি অংশের প্রবেশ করিডোর' },
        { en: 'Near ICT classroom block 1', bn: 'আইসিটি শ্রেণিকক্ষ ব্লক ১-এর পাশে' },
        { en: 'Near ICT classroom block 2', bn: 'আইসিটি শ্রেণিকক্ষ ব্লক ২-এর পাশে' },
        { en: 'Jikrul Haque Hall ICT staircase bay', bn: 'জিকরুল হক হল আইসিটি সিঁড়ি সংলগ্ন স্থান' },
      ],
    },
  ];

  for (const group of singleZoneBins) {
    group.spots.forEach((spot, idx) => {
      const code = `${group.prefix}-B0${idx + 1}`;
      bins.push({
        id: `bin_${code.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        bin_code: code,
        zone_id: group.zoneId,
        building_id: group.buildingId,
        floor_id: null,
        area_id: group.areaId,
        location_description: spot.en,
        location_description_bn: spot.bn,
        compartment_mode: 'single',
      });
    });
  }

  return bins;
}

export const BAUST_INITIAL_DUSTBINS: InitialDustbinSeed[] = buildInitialDustbins();

export const BAUST_INITIAL_WASTE_CATEGORIES: Array<
  Omit<CampusWasteCategory, 'created_at' | 'updated_at' | 'created_by' | 'updated_by'>
> = [
  {
    id: 'cat_organic_compostable',
    code: 'organic_compostable',
    name: 'Organic / Compostable',
    name_bn: 'জৈব / পচনশীল বর্জ্য',
    description: 'Biodegradable food and garden waste suitable for composting where available.',
    description_bn: 'কম্পোস্টিংয়ের উপযোগী পচনশীল খাদ্য ও বাগানের বর্জ্য।',
    examples: 'Food scraps, fruit/vegetable peels, leaves, suitable lawn/garden trimmings.',
    examples_bn: 'খাবারের উচ্ছিষ্ট, ফল ও সবজির খোসা, শুকনো পাতা, বাগানের ঝরা পাতা।',
    handling_note: 'Separate from plastic wrappers and foils at canteen and lawn collection points.',
    handling_note_bn: 'ক্যান্টিন ও লন সংগ্রহ পয়েন্টে প্লাস্টিকের মোড়ক ও ফয়েল থেকে আলাদা রাখুন।',
    sort_order: 1,
    active: true,
  },
  {
    id: 'cat_recyclable',
    code: 'recyclable',
    name: 'Recyclable',
    name_bn: 'পুনর্ব্যবহারযোগ্য বর্জ্য',
    description:
      'Clean paper, cardboard, suitable plastic bottles, and metal cans accepted by local recycling channels.',
    description_bn:
      'স্থানীয় রিসাইক্লিং চ্যানেলে গ্রহণযোগ্য পরিষ্কার কাগজ, কার্ডবোর্ড, উপযুক্ত প্লাস্টিক বোতল ও ধাতব ক্যান।',
    examples: 'Clean office/exam paper, dry cardboard, rinsed PET bottles, aluminum cans.',
    examples_bn: 'পরিষ্কার কাগজ, শুকনো কার্ডবোর্ড, খালি ও পরিষ্কার প্লাস্টিক বোতল, অ্যালুমিনিয়াম ক্যান।',
    handling_note:
      'Acceptance depends on local collection route conditions; keep dry and free of food contamination.',
    handling_note_bn:
      'স্থানীয় সংগ্রহ রুটের ওপর গ্রহণযোগ্যতা নির্ভর করে; শুকনো ও খাদ্য-দূষণমুক্ত রাখুন।',
    sort_order: 2,
    active: true,
  },
  {
    id: 'cat_non_recyclable',
    code: 'non_recyclable',
    name: 'Non-Recyclable',
    name_bn: 'অ-পুনর্ব্যবহারযোগ্য বর্জ্য',
    description:
      'Contaminated wrappers, mixed residual waste, and items unsuitable for local recycling routes.',
    description_bn:
      'দূষিত প্যাকেট, মিশ্র অবশিষ্ট বর্জ্য এবং স্থানীয় রিসাইক্লিংয়ে অনুপযোগী উপাদান।',
    examples: 'Soiled food wrappers, mixed floor sweepings, tissues, non-accepted packaging.',
    examples_bn: 'ময়লাযুক্ত খাবারের মোড়ক, ঝাড়ু দেওয়া মিশ্র ধুলাবালি, টিস্যু, অনুপযোগী প্যাকেজিং।',
    handling_note: 'Bag securely and transfer to the central campus collection point for disposal.',
    handling_note_bn: 'নিরাপদ ব্যাগে সংগ্রহ করে নির্ধারিত কেন্দ্রীয় কালেকশন পয়েন্টে স্থানান্তর করুন।',
    sort_order: 3,
    active: true,
  },
];

export const BAUST_INITIAL_SCHEDULES: Array<
  Omit<CleaningSchedule, 'created_at' | 'updated_at' | 'created_by' | 'updated_by'>
> = [
  {
    id: 'sched_morning_0700',
    code: 'MORNING-0700',
    name: 'Morning Round — 7:00 AM',
    name_bn: 'সকালের রাউন্ড — সকাল ৭:০০',
    round_type: 'morning',
    description:
      'Prepare campus before 8:00 AM academic hours. Only default routine round including floor sweeping.',
    description_bn:
      'সকাল ৮:০০ টার ক্লাসের আগে ক্যাম্পাস প্রস্তুত করা। একমাত্র নিয়মিত রাউন্ড যাতে ফ্লোর ঝাড়ু অন্তর্ভুক্ত।',
    start_time: '07:00',
    due_time: '08:15',
    includes_floor_sweeping: true,
    checklist_templates: [
      'Empty assigned dustbins and clean bin exteriors where needed',
      'Inspect assigned dustbins for damage or missing status',
      'Sweep assigned floors, corridors, and designated areas',
      'Pick up visible litter and clean assigned spaces',
      'Transfer collected waste to the designated collection point',
      'Report damaged/missing bins or maintenance needs',
    ],
    checklist_templates_bn: [
      'নির্ধারিত ডাস্টবিন খালি করা ও প্রয়োজনে পরিষ্কার করা',
      'ডাস্টবিন ক্ষতিগ্রস্ত বা নিখোঁজ কিনা তা পরীক্ষা করা',
      'নির্ধারিত ফ্লোর, করিডোর ও স্থান ঝাড়ু দেওয়া',
      'দৃশ্যমান ময়লা-আবর্জনা সংগ্রহ ও স্থান পরিষ্কার করা',
      'সংগ্রহকৃত বর্জ্য নির্ধারিত কালেকশন পয়েন্টে স্থানান্তর করা',
      'ক্ষতিগ্রস্ত বা নিখোঁজ বিন বা মেরামত সংক্রান্ত সমস্যা রিপোর্ট করা',
    ],
    applicable_zone_ids: ['zone_ab', 'zone_adm', 'zone_can', 'zone_law', 'zone_jh_ict'],
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    start_date: null,
    end_date: null,
    requires_verification: false,
    active: true,
  },
  {
    id: 'sched_midday_1200',
    code: 'MIDDAY-1200',
    name: 'Midday Round — 12:00 PM',
    name_bn: 'দুপুরের রাউন্ড — দুপুর ১২:০০',
    round_type: 'midday',
    description:
      'Post-break inspection, bin emptying, overflow control, and spot-cleaning without routine sweeping.',
    description_bn:
      'বিরতির পর উপচে পড়া বিন নিয়ন্ত্রণ, বিন খালি করা ও প্রয়োজনে স্পট-ক্লিনিং (নিয়মিত ঝাড়ু নয়)।',
    start_time: '12:00',
    due_time: '13:00',
    includes_floor_sweeping: false,
    checklist_templates: [
      'Empty assigned dustbins and inspect for overflow',
      'Clean bins when necessary and spot-clean spills or litter',
      'Transfer collected waste to the designated collection point',
      'Report damaged or missing dustbins',
    ],
    checklist_templates_bn: [
      'নির্ধারিত ডাস্টবিন খালি করা ও উপচে পড়া পরীক্ষা করা',
      'প্রয়োজনে বিন পরিষ্কার করা ও স্পিল/ময়লা স্পট-ক্লিন করা',
      'সংগ্রহকৃত বর্জ্য নির্ধারিত কালেকশন পয়েন্টে স্থানান্তর করা',
      'ক্ষতিগ্রস্ত বা নিখোঁজ ডাস্টবিন রিপোর্ট করা',
    ],
    applicable_zone_ids: ['zone_ab', 'zone_adm', 'zone_can', 'zone_law', 'zone_jh_ict'],
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    start_date: null,
    end_date: null,
    requires_verification: false,
    active: true,
  },
  {
    id: 'sched_afternoon_1600',
    code: 'AFTERNOON-1600',
    name: 'Afternoon Round — 4:00 PM',
    name_bn: 'বিকালের রাউন্ড — বিকাল ৪:০০',
    round_type: 'afternoon',
    description:
      'End-of-day bin emptying, area check, bin inspection, and waste transfer without routine sweeping.',
    description_bn:
      'দিনের শেষে বিন খালি করা, এলাকা পর্যবেক্ষণ ও বর্জ্য স্থানান্তর (নিয়মিত ঝাড়ু নয়)।',
    start_time: '16:00',
    due_time: '17:15',
    includes_floor_sweeping: false,
    checklist_templates: [
      'Empty assigned dustbins and clean where necessary',
      'Collect remaining visible waste and inspect assigned areas',
      'Inspect assigned bins and log any damage or missing units',
      'Transfer end-of-day waste to collection point and submit status',
    ],
    checklist_templates_bn: [
      'নির্ধারিত ডাস্টবিন খালি করা ও প্রয়োজনে পরিষ্কার করা',
      'অবশিষ্ট ময়লা সংগ্রহ ও নির্ধারিত এলাকা পরিদর্শন করা',
      'বিনসমূহ পরীক্ষা করা এবং ক্ষতি/নিখোঁজ অবস্থা রিপোর্ট করা',
      'দিনের শেষের বর্জ্য কালেকশন পয়েন্টে স্থানান্তর ও স্ট্যাটাস জমা দেওয়া',
    ],
    applicable_zone_ids: ['zone_ab', 'zone_adm', 'zone_can', 'zone_law', 'zone_jh_ict'],
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    start_date: null,
    end_date: null,
    requires_verification: false,
    active: true,
  },
];

export const BAUST_PROPOSED_ASSIGNMENT_SLOTS: Array<{
  id: string;
  slot_label: string;
  zone_id: string;
  building_id: string | null;
  floor_ids: string[];
  area_ids: string[];
  assignment_type: 'primary_zone' | 'floor_assignment';
  notes: string;
}> = [
  {
    id: 'slot_ab_gf_f1',
    slot_label: 'Academic Building — Cleaner A (GF + 1st Floor · 8 bins)',
    zone_id: 'zone_ab',
    building_id: 'bldg_academic',
    floor_ids: ['floor_ab_gf', 'floor_ab_f1'],
    area_ids: ['area_ab_gf', 'area_ab_f1'],
    assignment_type: 'floor_assignment',
    notes: 'Link approved Cleaner UID via Admin Assignments.',
  },
  {
    id: 'slot_ab_f2_f3',
    slot_label: 'Academic Building — Cleaner B (2nd + 3rd Floor · 8 bins)',
    zone_id: 'zone_ab',
    building_id: 'bldg_academic',
    floor_ids: ['floor_ab_f2', 'floor_ab_f3'],
    area_ids: ['area_ab_f2', 'area_ab_f3'],
    assignment_type: 'floor_assignment',
    notes: 'Link approved Cleaner UID via Admin Assignments.',
  },
  {
    id: 'slot_ab_f4_f5',
    slot_label: 'Academic Building — Cleaner C (4th + 5th Floor · 8 bins)',
    zone_id: 'zone_ab',
    building_id: 'bldg_academic',
    floor_ids: ['floor_ab_f4', 'floor_ab_f5'],
    area_ids: ['area_ab_f4', 'area_ab_f5'],
    assignment_type: 'floor_assignment',
    notes: 'Link approved Cleaner UID via Admin Assignments.',
  },
  {
    id: 'slot_adm',
    slot_label: 'Admission Building — Zone B Cleaner (4 bins)',
    zone_id: 'zone_adm',
    building_id: 'bldg_admission',
    floor_ids: [],
    area_ids: ['area_adm_main'],
    assignment_type: 'primary_zone',
    notes: 'Link approved Cleaner UID via Admin Assignments.',
  },
  {
    id: 'slot_can',
    slot_label: 'Canteen Area — Zone C Cleaner (4 bins)',
    zone_id: 'zone_can',
    building_id: 'bldg_canteen',
    floor_ids: [],
    area_ids: ['area_can_main'],
    assignment_type: 'primary_zone',
    notes: 'Link approved Cleaner UID via Admin Assignments.',
  },
  {
    id: 'slot_law',
    slot_label: 'Lawn & Green Area — Zone D Cleaner (4 bins)',
    zone_id: 'zone_law',
    building_id: null,
    floor_ids: [],
    area_ids: ['area_law_between', 'area_law_gate'],
    assignment_type: 'primary_zone',
    notes: 'Link approved Cleaner UID via Admin Assignments.',
  },
  {
    id: 'slot_jh_ict',
    slot_label: 'Jikrul Haque Hall ICT Area — Zone E Cleaner (4 bins)',
    zone_id: 'zone_jh_ict',
    building_id: 'bldg_jh_ict',
    floor_ids: [],
    area_ids: ['area_jh_ict'],
    assignment_type: 'primary_zone',
    notes: 'Link approved Cleaner UID via Admin Assignments.',
  },
];

export function formatLocalDateYmd(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatLocalTimeHm(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isAssignmentActiveOnDate(
  assignment: Pick<CleanerAssignment, 'active' | 'start_date' | 'end_date' | 'cleaner_uid'>,
  dateStr: string
): boolean {
  if (!assignment.active || !assignment.cleaner_uid) return false;
  if (assignment.start_date && dateStr < assignment.start_date) return false;
  if (assignment.end_date && dateStr > assignment.end_date) return false;
  return true;
}

/**
 * Pure data-driven issue routing resolver.
 * Uses real cleanerAssignments records (or non-PII floor/zone routing arrays as fallback)
 * to determine responsible cleaner UIDs without hardcoding Academic Building floors in UI.
 */
export function resolveAssignedCleanersForIssue(input: {
  zoneId: string;
  floorId?: string | null;
  areaId?: string | null;
  assignments: CleanerAssignment[];
  floors?: CampusFloor[];
  zones?: CampusZone[];
  dateStr?: string;
}): {
  assignedCleanerUids: string[];
  unassignedForAdmin: boolean;
} {
  const dateStr = input.dateStr || formatLocalDateYmd();
  const activeAssignments = input.assignments.filter(
    (a) =>
      isAssignmentActiveOnDate(a, dateStr) &&
      a.assignment_type !== 'collection_verification_duty' &&
      a.zone_id === input.zoneId
  );

  const matched = new Set<string>();

  if (input.floorId) {
    for (const a of activeAssignments) {
      if (a.floor_ids.includes(input.floorId) && a.cleaner_uid) {
        matched.add(a.cleaner_uid);
      }
    }
    if (matched.size === 0 && input.floors) {
      const floor = input.floors.find((f) => f.id === input.floorId);
      floor?.assigned_cleaner_uids?.forEach((uid) => {
        if (uid) matched.add(uid);
      });
    }
  } else if (input.areaId) {
    for (const a of activeAssignments) {
      if (
        (a.area_ids.includes(input.areaId) || a.assignment_type === 'primary_zone') &&
        a.cleaner_uid
      ) {
        matched.add(a.cleaner_uid);
      }
    }
  }

  if (matched.size === 0 && !input.floorId) {
    for (const a of activeAssignments) {
      if (a.cleaner_uid) matched.add(a.cleaner_uid);
    }
    if (matched.size === 0 && input.zones) {
      const zone = input.zones.find((z) => z.id === input.zoneId);
      zone?.assigned_cleaner_uids?.forEach((uid) => {
        if (uid) matched.add(uid);
      });
    }
  }

  // Also include temporary_duty cleaners covering this zone on this date
  for (const a of activeAssignments) {
    if (a.assignment_type === 'temporary_duty' && a.cleaner_uid) {
      if (!input.floorId || a.floor_ids.length === 0 || a.floor_ids.includes(input.floorId)) {
        matched.add(a.cleaner_uid);
      }
    }
  }

  const assignedCleanerUids = Array.from(matched);
  return {
    assignedCleanerUids,
    unassignedForAdmin: assignedCleanerUids.length === 0,
  };
}

export function buildDeterministicDailyTaskId(
  dateStr: string,
  scheduleId: string,
  scopeKey: string,
  cleanerUid: string
): string {
  const safe = (v: string) => v.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `task_${safe(dateStr)}_${safe(scheduleId)}_${safe(scopeKey)}_${safe(cleanerUid)}`.slice(
    0,
    128
  );
}

export function scheduleToTaskCategory(roundType: ScheduleRoundType): CleaningTaskCategory {
  if (roundType === 'morning') return 'morning_cleaning';
  if (roundType === 'midday') return 'midday_cleaning';
  if (roundType === 'afternoon') return 'afternoon_cleaning';
  return 'other';
}

export function buildRoundChecklistItems(
  schedule: Pick<
    CleaningSchedule,
    'round_type' | 'includes_floor_sweeping' | 'checklist_templates' | 'checklist_templates_bn'
  >,
  bins: Array<Pick<Dustbin, 'id' | 'bin_code' | 'location_description' | 'status' | 'active'>>
): TaskChecklistItem[] {
  const items: TaskChecklistItem[] = [];
  const templates = schedule.checklist_templates || [];
  const templatesBn = schedule.checklist_templates_bn || [];

  templates.forEach((label, idx) => {
    // Safety guard: non-morning default rounds must never automatically include routine floor sweeping
    const isSweepingTemplate = /\bsweep/i.test(label);
    if (!schedule.includes_floor_sweeping && isSweepingTemplate) {
      return;
    }
    items.push({
      id: `step_${idx + 1}`,
      label,
      label_bn: templatesBn[idx] || label,
      completed: false,
    });
  });

  const activeBins = bins.filter((b) => b.active && b.status !== 'inactive');
  activeBins.forEach((b) => {
    items.push({
      id: `bin_${b.id}`,
      label: `Inspect & empty bin ${b.bin_code} (${b.location_description})`,
      label_bn: `ডাস্টবিন ${b.bin_code} পরীক্ষা ও খালি করা (${b.location_description})`,
      bin_id: b.id,
      bin_code: b.bin_code,
      completed: false,
    });
  });

  return items;
}

export function parseDateTimeLocal(dateStr: string, timeHm: string): number {
  const mDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const mTime = /^(\d{2}):(\d{2})$/.exec(timeHm.trim());
  if (!mDate || !mTime) return 0;
  return new Date(
    Number(mDate[1]),
    Number(mDate[2]) - 1,
    Number(mDate[3]),
    Number(mTime[1]),
    Number(mTime[2]),
    0,
    0
  ).getTime();
}

export function computeAttendanceSubmissionStatus(
  window: Pick<AttendanceWindow, 'date' | 'opening_time' | 'closing_time' | 'late_threshold' | 'status'>,
  nowDate: Date = new Date()
): 'before_open' | 'present' | 'late' | 'closed' {
  if (window.status === 'closed') return 'closed';
  if (window.status === 'scheduled') return 'before_open';

  const nowMs = nowDate.getTime();
  const openMs = parseDateTimeLocal(window.date, window.opening_time);
  const closeMs = parseDateTimeLocal(window.date, window.closing_time);
  const lateMs = parseDateTimeLocal(window.date, window.late_threshold);

  if (openMs && nowMs < openMs) return 'before_open';
  if (closeMs && nowMs > closeMs) return 'closed';
  if (lateMs && nowMs > lateMs) return 'late';
  return 'present';
}

export function computeWindowCleanerState(
  window: Pick<AttendanceWindow, 'date' | 'opening_time' | 'closing_time' | 'late_threshold' | 'status'>,
  existingRecord?: Pick<CampusAttendanceRecord, 'status'> | null,
  nowDate: Date = new Date()
): CampusAttendanceStatus {
  if (existingRecord) return existingRecord.status;
  if (window.status === 'closed') return 'absent';
  const closeMs = parseDateTimeLocal(window.date, window.closing_time);
  if (closeMs && nowDate.getTime() > closeMs && window.status !== 'open') {
    return 'absent';
  }
  return 'pending';
}

export function isCleaningTaskOverdue(
  task: Pick<CleaningTask, 'task_date' | 'due_time' | 'status'>,
  nowMs: number = Date.now()
): boolean {
  if (
    task.status === 'completed' ||
    task.status === 'verified' ||
    task.status === 'cancelled'
  ) {
    return false;
  }
  const dueMs = parseDateTimeLocal(task.task_date, task.due_time || '23:59');
  return dueMs > 0 && nowMs > dueMs;
}

export function isIssueReportOverdue(
  report: Pick<IssueReport, 'due_date' | 'status' | 'is_deleted'>,
  nowDate: Date = new Date()
): boolean {
  if (report.is_deleted || !report.due_date) return false;
  if (report.status === 'resolved' || report.status === 'verified' || report.status === 'closed') {
    return false;
  }
  const today = formatLocalDateYmd(nowDate);
  return report.due_date < today;
}

export function isMaintenanceTaskOverdue(
  task: Pick<MaintenanceTask, 'due_date' | 'status'>,
  nowDate: Date = new Date()
): boolean {
  if (
    task.status === 'completed' ||
    task.status === 'verified' ||
    task.status === 'cancelled'
  ) {
    return false;
  }
  const today = formatLocalDateYmd(nowDate);
  return Boolean(task.due_date && task.due_date < today);
}

export function buildZoneBuildingHierarchySummary(input: {
  zones: CampusZone[];
  buildings: CampusBuilding[];
  floors: CampusFloor[];
  bins: Dustbin[];
}) {
  return input.zones.map((z) => {
    const zBuildings = input.buildings.filter((b) => b.zone_id === z.id);
    const zFloors = input.floors
      .filter((f) => f.zone_id === z.id)
      .sort((a, b) => a.floor_number - b.floor_number);
    const zBins = input.bins.filter((bin) => bin.zone_id === z.id);
    return {
      zone: z,
      buildings: zBuildings,
      floors: zFloors,
      bins: zBins,
      activeBinsCount: zBins.filter((b) => b.active && b.status === 'active').length,
    };
  });
}
