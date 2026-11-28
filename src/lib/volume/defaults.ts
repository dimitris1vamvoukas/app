/**
 * Default volume table (m³ per item) used to seed each new company. Companies can edit every value.
 * Figures are typical Australian removalist cubic estimates for standard sizes.
 * `variance` is the ± fraction used to build the volume range; `extraMinutes` is handling time per item
 * (e.g. disassembly, wrapping) on top of the volume-based loading time.
 */
export interface VolumeDefault {
  key: string;
  label: string;
  category: string;
  volumeM3: number;
  variance?: number;
  extraMinutes?: number;
}

export const DEFAULT_VOLUME_TABLE: VolumeDefault[] = [
  // Living
  { key: "sofa_2_seater", label: "Sofa (2 seater)", category: "living", volumeM3: 1.2 },
  { key: "sofa_3_seater", label: "Sofa (3 seater)", category: "living", volumeM3: 1.6 },
  {
    key: "sofa_corner",
    label: "Corner / modular sofa",
    category: "living",
    volumeM3: 2.8,
    variance: 0.25,
    extraMinutes: 10,
  },
  { key: "armchair", label: "Armchair", category: "living", volumeM3: 0.7 },
  { key: "recliner", label: "Recliner chair", category: "living", volumeM3: 0.9 },
  { key: "coffee_table", label: "Coffee table", category: "living", volumeM3: 0.4 },
  { key: "side_table", label: "Side table", category: "living", volumeM3: 0.15 },
  {
    key: "tv_unit",
    label: "TV unit / entertainment unit",
    category: "living",
    volumeM3: 0.6,
    variance: 0.25,
  },
  { key: "tv_large", label: 'TV (over 50")', category: "living", volumeM3: 0.3, extraMinutes: 5 },
  { key: "tv_small", label: 'TV (up to 50")', category: "living", volumeM3: 0.2, extraMinutes: 3 },
  { key: "bookcase", label: "Bookcase", category: "living", volumeM3: 0.8, variance: 0.25 },
  { key: "display_cabinet", label: "Display cabinet", category: "living", volumeM3: 1.0, extraMinutes: 10 },
  { key: "rug", label: "Rug (rolled)", category: "living", volumeM3: 0.15 },
  { key: "floor_lamp", label: "Floor lamp", category: "living", volumeM3: 0.1 },
  { key: "ottoman", label: "Ottoman / footstool", category: "living", volumeM3: 0.25 },
  // Dining
  {
    key: "dining_table_4",
    label: "Dining table (4 seat)",
    category: "dining",
    volumeM3: 0.9,
    extraMinutes: 5,
  },
  {
    key: "dining_table_6",
    label: "Dining table (6–8 seat)",
    category: "dining",
    volumeM3: 1.4,
    extraMinutes: 10,
  },
  { key: "dining_chair", label: "Dining chair", category: "dining", volumeM3: 0.2 },
  { key: "buffet_sideboard", label: "Buffet / sideboard", category: "dining", volumeM3: 1.0 },
  { key: "bar_stool", label: "Bar stool", category: "dining", volumeM3: 0.15 },
  // Bedroom
  { key: "bed_single", label: "Bed (single)", category: "bedroom", volumeM3: 1.0, extraMinutes: 10 },
  { key: "bed_double", label: "Bed (double)", category: "bedroom", volumeM3: 1.5, extraMinutes: 15 },
  { key: "bed_queen", label: "Bed (queen)", category: "bedroom", volumeM3: 1.8, extraMinutes: 15 },
  { key: "bed_king", label: "Bed (king)", category: "bedroom", volumeM3: 2.2, extraMinutes: 20 },
  { key: "bunk_bed", label: "Bunk bed", category: "bedroom", volumeM3: 1.8, extraMinutes: 25 },
  { key: "cot", label: "Cot", category: "bedroom", volumeM3: 0.6, extraMinutes: 10 },
  { key: "bedside_table", label: "Bedside table", category: "bedroom", volumeM3: 0.2 },
  { key: "chest_of_drawers", label: "Chest of drawers / tallboy", category: "bedroom", volumeM3: 0.8 },
  { key: "dresser", label: "Dresser / dressing table", category: "bedroom", volumeM3: 0.9 },
  {
    key: "wardrobe_single",
    label: "Wardrobe (single, freestanding)",
    category: "bedroom",
    volumeM3: 1.2,
    extraMinutes: 10,
  },
  {
    key: "wardrobe_double",
    label: "Wardrobe (double, freestanding)",
    category: "bedroom",
    volumeM3: 2.0,
    extraMinutes: 20,
  },
  // Kitchen & laundry
  {
    key: "fridge_large",
    label: "Fridge (large / side-by-side)",
    category: "kitchen",
    volumeM3: 1.6,
    extraMinutes: 10,
  },
  { key: "fridge_standard", label: "Fridge (standard)", category: "kitchen", volumeM3: 1.0, extraMinutes: 5 },
  { key: "freezer_chest", label: "Chest freezer", category: "kitchen", volumeM3: 0.8, extraMinutes: 5 },
  { key: "microwave", label: "Microwave", category: "kitchen", volumeM3: 0.1 },
  { key: "washing_machine", label: "Washing machine", category: "laundry", volumeM3: 0.6, extraMinutes: 10 },
  { key: "dryer", label: "Clothes dryer", category: "laundry", volumeM3: 0.5, extraMinutes: 5 },
  {
    key: "dishwasher",
    label: "Dishwasher (freestanding)",
    category: "kitchen",
    volumeM3: 0.5,
    extraMinutes: 10,
  },
  // Office
  { key: "desk", label: "Desk", category: "office", volumeM3: 0.9, extraMinutes: 5 },
  { key: "office_chair", label: "Office chair", category: "office", volumeM3: 0.35 },
  { key: "filing_cabinet", label: "Filing cabinet", category: "office", volumeM3: 0.5 },
  {
    key: "computer_monitor",
    label: "Computer / monitor",
    category: "office",
    volumeM3: 0.1,
    extraMinutes: 2,
  },
  // Outdoor & garage
  { key: "outdoor_table", label: "Outdoor table", category: "outdoor", volumeM3: 1.0 },
  { key: "outdoor_chair", label: "Outdoor chair", category: "outdoor", volumeM3: 0.25 },
  { key: "bbq", label: "BBQ", category: "outdoor", volumeM3: 0.9, extraMinutes: 10 },
  { key: "bicycle", label: "Bicycle", category: "outdoor", volumeM3: 0.5 },
  { key: "lawn_mower", label: "Lawn mower", category: "outdoor", volumeM3: 0.5 },
  { key: "pot_plant", label: "Pot plant (large)", category: "outdoor", volumeM3: 0.25 },
  { key: "tool_chest", label: "Tool chest / workbench", category: "garage", volumeM3: 0.8, variance: 0.3 },
  {
    key: "shelving_unit",
    label: "Shelving unit",
    category: "garage",
    volumeM3: 0.6,
    variance: 0.3,
    extraMinutes: 10,
  },
  {
    key: "treadmill",
    label: "Treadmill / exercise machine",
    category: "garage",
    volumeM3: 1.2,
    extraMinutes: 15,
  },
  // Boxes & specials
  { key: "box_standard", label: "Moving box (standard)", category: "boxes", volumeM3: 0.1, variance: 0.1 },
  {
    key: "box_wardrobe",
    label: "Port-a-robe (wardrobe box)",
    category: "boxes",
    volumeM3: 0.25,
    variance: 0.1,
  },
  { key: "suitcase", label: "Suitcase", category: "boxes", volumeM3: 0.12 },
  {
    key: "piano_upright",
    label: "Piano (upright)",
    category: "special",
    volumeM3: 1.5,
    variance: 0.1,
    extraMinutes: 30,
  },
  {
    key: "piano_grand",
    label: "Piano (grand)",
    category: "special",
    volumeM3: 3.0,
    variance: 0.2,
    extraMinutes: 60,
  },
  { key: "safe", label: "Safe", category: "special", volumeM3: 0.4, variance: 0.3, extraMinutes: 30 },
  {
    key: "pool_table",
    label: "Pool table",
    category: "special",
    volumeM3: 2.5,
    variance: 0.2,
    extraMinutes: 60,
  },
  {
    key: "mirror_artwork",
    label: "Mirror / framed artwork",
    category: "special",
    volumeM3: 0.1,
    variance: 0.3,
    extraMinutes: 3,
  },
  { key: "other_small", label: "Other (small item)", category: "other", volumeM3: 0.15, variance: 0.5 },
  { key: "other_medium", label: "Other (medium item)", category: "other", volumeM3: 0.5, variance: 0.5 },
  { key: "other_large", label: "Other (large item)", category: "other", volumeM3: 1.2, variance: 0.5 },
];
