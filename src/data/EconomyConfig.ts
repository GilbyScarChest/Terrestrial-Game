/**
 * EconomyConfig.ts
 *
 * Single source of truth for all economy-related constants.
 * Tune drop rates, trade values, crafting recipes, and market configs here.
 */

// ── Item ID Types ─────────────────────────────────────────────────────────────

/** Raw mineable resources (asteroid drops) */
export type ResourceId =
  | 'hydrogen'
  | 'iron'
  | 'copper'
  | 'titanium'
  | 'carbon'
  | 'gold'
  | 'kelesium';

/** Items obtainable from shipwrecks, markets, or crafting (also used as crafting ingredients) */
export type SalvageId =
  | 'hull_plating'
  | 'medical_supplies'
  | 'ship_components'
  | 'weapons_parts'
  | 'power_cell'
  | 'tarian_coins'
  | 'starship_fuel';

/** High-tier craft-only items (never drop from shipwrecks) */
export type CraftedId =
  | 'weapons_array'
  | 'shield_array'
  | 'warp_fuel'
  | 'quantum_generator';

/** Weapon projectiles — stored in the Armory, not the Cargo Bay */
export type ProjectileId = 'torpedo';

/** All projectile types, used to validate Armory storage */
export const PROJECTILE_TYPES: ReadonlySet<ProjectileId> = new Set(['torpedo']);

export type ItemId = ResourceId | SalvageId | CraftedId | ProjectileId;

// ── Mining Drop System ────────────────────────────────────────────────────────

/**
 * Mining yield quantity probabilities.
 * On each mine, roll one quantity, then roll each resource individually.
 */
export const MINING_YIELD_CHANCES: { quantity: number; chance: number }[] = [
  { quantity: 1, chance: 0.50 },
  { quantity: 2, chance: 0.30 },
  { quantity: 3, chance: 0.15 },
  { quantity: 4, chance: 0.05 },
];

/**
 * Weighted drop table for asteroid mining.
 * Each resource in the yield is rolled independently from this table.
 */
export const MINING_DROP_TABLE: { id: ResourceId; weight: number }[] = [
  { id: 'hydrogen', weight: 30 },
  { id: 'iron',     weight: 25 },
  { id: 'copper',   weight: 18 },
  { id: 'titanium', weight: 12 },
  { id: 'carbon',   weight: 10 },
  { id: 'gold',     weight:  4 },
  { id: 'kelesium', weight:  1 },
];

// ── Shipwreck Salvage System ──────────────────────────────────────────────────

/** Shipwreck yields 1-3 items with equal probability for each count. */
export const SHIPWRECK_ITEM_COUNT = { min: 1, max: 3 };

/**
 * Weighted drop table for shipwreck salvage.
 * Warp Fuel, Weapons Array, Shield Array, and Quantum Generator never drop here.
 */
export const SHIPWRECK_DROP_TABLE: { id: SalvageId; weight: number }[] = [
  { id: 'hull_plating',     weight: 28 },
  { id: 'medical_supplies', weight: 22 },
  { id: 'ship_components',  weight: 18 },
  { id: 'weapons_parts',    weight: 14 },
  { id: 'power_cell',       weight: 10 },
  { id: 'tarian_coins',     weight:  5 },
  { id: 'starship_fuel',    weight:  3 },
];

// ── Trade Values (Internal Barter System) ────────────────────────────────────

/**
 * Internal Trade Value (TV) for every resource and item.
 * Never displayed to the player. Used to govern NPC barter and market pricing.
 * Players offer any combination of items whose combined TV meets or exceeds the ask.
 */
export const TRADE_VALUES: Record<ItemId, number> = {
  // Raw resources
  hydrogen:          1,
  iron:              1,
  copper:            2,
  carbon:            2,
  titanium:          4,
  gold:             10,
  kelesium:         25,
  // Salvage / crafting items
  hull_plating:      8,
  medical_supplies:  5,
  ship_components:  20,
  weapons_parts:    44,
  power_cell:       48,
  starship_fuel:    10,
  tarian_coins:     15,
  // High-tier items
  warp_fuel:       115,
  weapons_array:   108,
  shield_array:    118,
  quantum_generator: 200,
  // Projectiles (Armory only)
  torpedo:          60,
};

// ── Crafting Recipes ──────────────────────────────────────────────────────────

/** Effect that is applied to the player ship when a crafted item is "used". */
export type CraftEffect =
  | { type: 'repair_hull';              fraction: number }   // fraction of maxHull
  | { type: 'heal_crew';                count: number }      // crew members healed
  | { type: 'refuel';                   fraction: number }   // fraction of max fuel
  | { type: 'upgrade_weapon_range';     amount: number }     // additive multiplier %
  | { type: 'upgrade_shield_power';     amount: number }     // additive multiplier %
  | { type: 'upgrade_shield_recharge';  amount: number }     // additive multiplier %
  | { type: 'extend_warp';             amount: number }      // range extension units
  | { type: 'add_to_armory';           quantity: number }    // add projectiles to armory
  | { type: 'ingredient_only' };                             // cannot be directly used

/** Maximum torpedo stack size in the Armory */
export const TORPEDO_MAX_STACK = 40;

export interface CraftingRecipe {
  output: ItemId;
  ingredients: { id: ItemId; quantity: number }[];
  /** How this item is applied when the player chooses "Use" on it. */
  effect: CraftEffect;
}

export const CRAFTING_RECIPES: CraftingRecipe[] = [
  {
    output: 'hull_plating',
    ingredients: [
      { id: 'iron',     quantity: 3 },
      { id: 'titanium', quantity: 2 },
    ],
    effect: { type: 'repair_hull', fraction: 1 / 8 },
  },
  {
    output: 'medical_supplies',
    ingredients: [
      { id: 'hydrogen', quantity: 2 },
      { id: 'carbon',   quantity: 1 },
    ],
    effect: { type: 'heal_crew', count: 1 },
  },
  {
    output: 'starship_fuel',
    ingredients: [
      { id: 'hydrogen', quantity: 3 },
      { id: 'carbon',   quantity: 2 },
    ],
    effect: { type: 'refuel', fraction: 1 / 5 },
  },
  {
    output: 'ship_components',
    ingredients: [
      { id: 'copper', quantity: 2 },
      { id: 'gold',   quantity: 1 },
      { id: 'carbon', quantity: 2 },
    ],
    effect: { type: 'ingredient_only' },
  },
  {
    output: 'power_cell',
    ingredients: [
      { id: 'kelesium', quantity: 1 },
      { id: 'hydrogen', quantity: 3 },
      { id: 'gold',     quantity: 1 },
    ],
    effect: { type: 'ingredient_only' },
  },
  {
    output: 'weapons_parts',
    ingredients: [
      { id: 'ship_components', quantity: 2 },
      { id: 'titanium',        quantity: 3 },
    ],
    effect: { type: 'ingredient_only' },
  },
  {
    output: 'weapons_array',
    ingredients: [
      { id: 'weapons_parts',   quantity: 2 },
      { id: 'ship_components', quantity: 1 },
    ],
    effect: { type: 'upgrade_weapon_range', amount: 0.02 },
  },
  {
    output: 'shield_array',
    ingredients: [
      { id: 'ship_components', quantity: 2 },
      { id: 'power_cell',      quantity: 1 },
      { id: 'kelesium',        quantity: 1 },
    ],
    effect: { type: 'upgrade_shield_power', amount: 0.02 },
  },
  {
    output: 'warp_fuel',
    ingredients: [
      { id: 'power_cell',    quantity: 1 },
      { id: 'starship_fuel', quantity: 2 },
      { id: 'kelesium',      quantity: 1 },
    ],
    effect: { type: 'extend_warp', amount: 1 },
  },
  {
    output: 'quantum_generator',
    ingredients: [
      { id: 'ship_components', quantity: 3 },
      { id: 'warp_fuel',       quantity: 1 },
      { id: 'titanium',        quantity: 2 },
    ],
    effect: { type: 'upgrade_shield_recharge', amount: 0.02 },
  },
  {
    output: 'torpedo',
    ingredients: [
      { id: 'titanium',  quantity: 3 },
      { id: 'kelesium',  quantity: 1 },
    ],
    effect: { type: 'add_to_armory', quantity: 10 },
  },
];

// ── Planet Market System ──────────────────────────────────────────────────────

export type MarketType = 'mining_colony' | 'tech_hub' | 'black_market';

export interface MarketEntry {
  itemId: ItemId;
  /** Price multiplier applied to TV. e.g. 0.8 = 20% discount, 1.2 = 20% premium */
  priceMultiplier: number;
  /** Starting stock quantity per refresh */
  baseStock: number;
  /** If true, only purchasable with Tarian Coins (not standard barter) */
  tarianOnly?: boolean;
}

export interface MarketConfig {
  name: string;
  entries: MarketEntry[];
  /** How often stock refreshes in ms */
  stockRefreshMs: number;
  /**
   * Black Market restriction: only accepts offered items worth at least this TV each.
   * Raw resources (all TV < 20) are rejected by the black market.
   */
  minOfferTVPerItem?: number;
}

export const MARKET_CONFIGS: Record<MarketType, MarketConfig> = {
  mining_colony: {
    name: 'Mining Colony',
    entries: [
      { itemId: 'copper',        priceMultiplier: 0.8, baseStock: 10 },
      { itemId: 'titanium',      priceMultiplier: 0.8, baseStock: 8  },
      { itemId: 'carbon',        priceMultiplier: 0.8, baseStock: 12 },
      { itemId: 'iron',          priceMultiplier: 1.0, baseStock: 15 },
      { itemId: 'hydrogen',      priceMultiplier: 1.0, baseStock: 20 },
      { itemId: 'starship_fuel', priceMultiplier: 1.0, baseStock: 2  },
      // Does NOT stock Kelesium or Gold
    ],
    stockRefreshMs: 300_000, // 5 minutes
  },

  tech_hub: {
    name: 'Tech Hub',
    entries: [
      { itemId: 'ship_components', priceMultiplier: 1.2, baseStock: 5  },
      { itemId: 'power_cell',      priceMultiplier: 1.2, baseStock: 4  },
      { itemId: 'starship_fuel',   priceMultiplier: 1.2, baseStock: 3  },
      { itemId: 'hydrogen',        priceMultiplier: 1.0, baseStock: 20 },
      { itemId: 'iron',            priceMultiplier: 1.0, baseStock: 15 },
      { itemId: 'copper',          priceMultiplier: 1.0, baseStock: 10 },
      { itemId: 'carbon',          priceMultiplier: 1.0, baseStock: 12 },
      { itemId: 'titanium',        priceMultiplier: 1.0, baseStock: 8  },
      { itemId: 'gold',            priceMultiplier: 1.0, baseStock: 3  },
    ],
    stockRefreshMs: 300_000,
  },

  black_market: {
    name: 'Black Market',
    entries: [
      { itemId: 'tarian_coins', priceMultiplier: 1.0, baseStock: 3, tarianOnly: true },
      { itemId: 'kelesium',     priceMultiplier: 1.0, baseStock: 2 },
      { itemId: 'warp_fuel',    priceMultiplier: 1.0, baseStock: 1, tarianOnly: true },
    ],
    stockRefreshMs: 600_000, // 10 minutes
    minOfferTVPerItem: 20,   // No raw resources (all TV ≤ 10)
  },
};

// ── NPC Trader Factions ───────────────────────────────────────────────────────

/** Faction IDs that spawn as roaming traders */
export const NPC_TRADER_FACTION_IDS: string[] = ['karnathi', 'vessian'];

// ── Display Metadata ──────────────────────────────────────────────────────────

/** Human-readable names and descriptions for every item. */
export const ITEM_INFO: Record<ItemId, { label: string; title: string; description: string; color: number }> = {
  // Resources
  hydrogen:         { label: 'H₂',    title: 'Hydrogen',          description: 'Volatile gas used in fuel synthesis and medical compounds.',             color: 0x88CCFF },
  iron:             { label: 'Iron',   title: 'Iron',              description: 'Structural metal used in manufacturing and construction.',                color: 0xB87333 },
  copper:           { label: 'Cu',     title: 'Copper',            description: 'Conductive metal essential for electronics and ship systems.',           color: 0xFF8C00 },
  titanium:         { label: 'Ti',     title: 'Titanium',          description: 'Lightweight yet incredibly strong. Essential for hull fabrication.',      color: 0xC0C0C0 },
  carbon:           { label: 'C',      title: 'Carbon',            description: 'Versatile element found in organic compounds and carbon-fibre hulls.',    color: 0x888888 },
  gold:             { label: 'Au',     title: 'Gold',              description: 'A precious metal valued across all known factions.',                      color: 0xFFD700 },
  kelesium:         { label: 'Kel.',   title: 'Kelesium',          description: 'Rare exotic mineral. Catalyst for advanced energy systems.',              color: 0xAA44FF },
  // Salvage / crafted items
  hull_plating:     { label: 'Hull',   title: 'Hull Plating',      description: 'Armour panels used for ship repairs. Restores 1/8 of max hull.',          color: 0xCC7733 },
  medical_supplies: { label: 'Med.',   title: 'Medical Supplies',  description: 'Emergency medical kit. Fully heals one crew member.',                    color: 0x44FF88 },
  ship_components:  { label: 'Comp.',  title: 'Ship Components',   description: 'Mechanical & electronic parts. Used as a crafting ingredient.',           color: 0x4466CC },
  weapons_parts:    { label: 'W.Pts',  title: 'Weapons Parts',     description: 'Weapon assemblies. Ingredient for advanced weapons manufacturing.',       color: 0xFF4444 },
  power_cell:       { label: 'Power',  title: 'Power Cell',        description: 'High-capacity energy storage unit. Crafting ingredient.',                 color: 0xFFEE44 },
  tarian_coins:     { label: 'Tarian', title: 'Tarian Coins',      description: 'Rare currency accepted for goods unobtainable through normal trade.',     color: 0xDDAA22 },
  starship_fuel:    { label: 'S.Fuel', title: 'Starship Fuel',     description: 'Refined propellant. Replenishes 1/5 of the fuel tank.',                  color: 0x44DDFF },
  // High-tier
  weapons_array:    { label: 'W.Arr.', title: 'Weapons Array',     description: 'Targeting upgrade. Increases weapon range angle by 2% (stackable).',     color: 0xFF6644 },
  shield_array:     { label: 'Sh.Arr', title: 'Shield Array',      description: 'Shield emitter upgrade. Increases shield power by 2% (stackable).',      color: 0x44AAFF },
  warp_fuel:        { label: 'W.Fuel', title: 'Warp Fuel',         description: 'Exotic fuel blend that extends star system travel range when consumed.',  color: 0xCC44FF },
  quantum_generator:{ label: 'Q.Gen.', title: 'Quantum Generator', description: 'Recharge enhancer. Increases shield recharge rate by 2% (stackable).',   color: 0x00FFCC },
  // Projectiles (Armory only)
  torpedo:          { label: 'Torp.',  title: 'Torpedo',           description: 'Heavy-warhead projectile. Stored in the Armory for use in combat.',         color: 0xFF6600 },
};
