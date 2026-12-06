import { RoundingMode, WasteCategory } from '../types/models';

export const DEMO_DATASET_ID = 'greenfest_demo_2027_v1';
export const DEMO_SEED_VERSION = 1;

export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'www.gamingstsr1000@gmail.com';

// Verified coordinates for BAUST Main Building, Saidpur Cantonment
export const BAUST_CENTER_COORDS: [number, number] = [25.7631, 88.9175];

export const WASTE_CATEGORIES: WasteCategory[] = [
  'Plastic',
  'Paper',
  'Metal',
  'Glass',
  'Organic',
  'E-waste',
  'Other',
];

export const DEFAULT_POINTS_PER_KG: Record<WasteCategory, number> = {
  Plastic: 10,
  Paper: 8,
  Metal: 12,
  Glass: 10,
  Organic: 5,
  'E-waste': 15,
  Other: 3,
};

export const WASTE_CATEGORY_GUIDE: Record<
  WasteCategory,
  {
    examples: string;
    preparation: string;
    co2SavedPerKg: number;
  }
> = {
  Plastic: {
    examples: 'PET bottles, HDPE containers, clean food packaging',
    preparation: 'Rinse liquid residue, flatten bottles, keep caps attached',
    co2SavedPerKg: 1.8,
  },
  Paper: {
    examples: 'Assignment sheets, cardboard boxes, newspapers, notebooks',
    preparation: 'Keep dry and unsoiled; remove plastic spiral bindings',
    co2SavedPerKg: 1.1,
  },
  Metal: {
    examples: 'Aluminum beverage cans, tin containers, clean foil',
    preparation: 'Empty and rinse; crush cans safely if possible',
    co2SavedPerKg: 4.5,
  },
  Glass: {
    examples: 'Clear or colored beverage bottles, laboratory glass jars',
    preparation: 'Rinse clean and handle carefully; avoid shattered shards',
    co2SavedPerKg: 0.7,
  },
  Organic: {
    examples: 'Cafeteria fruit peels, coffee grounds, dry leaf litter',
    preparation: 'Separate from plastic wrappers and foil packets',
    co2SavedPerKg: 0.5,
  },
  'E-waste': {
    examples: 'Broken cables, dead batteries, obsolete mice, circuit boards',
    preparation: 'Place in insulated bin; never crush lithium batteries',
    co2SavedPerKg: 3.2,
  },
  Other: {
    examples: 'Clean textile scraps, composite materials approved at kiosk',
    preparation: 'Check with station volunteer before weighing',
    co2SavedPerKg: 0.4,
  },
};

export function calculateContributionPoints(
  verifiedWeightKg: number,
  category: WasteCategory,
  pointsMap: Record<WasteCategory, number> = DEFAULT_POINTS_PER_KG,
  roundingMode: RoundingMode = 'round'
): number {
  if (!Number.isFinite(verifiedWeightKg) || verifiedWeightKg <= 0) {
    return 0;
  }
  const rate = pointsMap[category] ?? DEFAULT_POINTS_PER_KG.Other;
  const raw = verifiedWeightKg * rate;
  if (roundingMode === 'floor') return Math.max(1, Math.floor(raw));
  if (roundingMode === 'ceil') return Math.max(1, Math.ceil(raw));
  return Math.max(1, Math.round(raw));
}

export const REWARD_IMAGES = {
  waterBottle: '/src/assets/images/reward_water_bottle_1795678501510.jpg',
  ecoNotebook: '/src/assets/images/reward_eco_notebook_1795678501193.jpg',
  sustainabilityKit: '/src/assets/images/reward_sustainability_kit_1795678501525.jpg',
  championBadge: '/src/assets/images/reward_champion_badge_1795678502309.jpg',
};

export const HERO_IMAGE = '/src/assets/images/hero_campus_greenfest_1795678500777.jpg';
