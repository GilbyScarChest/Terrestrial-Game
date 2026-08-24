/**
 * EconomyConfig Constants Tests
 *
 * Validates the integrity of all economy constants — drop tables, trade values,
 * crafting recipes, and market configs.  These are the "single source of truth"
 * for the whole economy, so corruption here would cascade into many systems.
 *
 * Logs: all checked values and any integrity violations found.
 */

import { describe, it, expect } from 'vitest';
import {
  MINING_YIELD_CHANCES,
  MINING_DROP_TABLE,
  SHIPWRECK_DROP_TABLE,
  SHIPWRECK_ITEM_COUNT,
  TRADE_VALUES,
  CRAFTING_RECIPES,
  MARKET_CONFIGS,
  PROJECTILE_TYPES,
  TORPEDO_MAX_STACK,
  ITEM_INFO,
  type ResourceId,
  type SalvageId,
  type CraftedId,
  type ProjectileId,
  type ItemId,
} from '../data/EconomyConfig';

// ── Logger ─────────────────────────────────────────────────────────────────────

function log(fn: string, inputs: Record<string, unknown>, output: unknown) {
  console.log(`[CHECK] EconomyConfig.${fn}`, { inputs, output });
}

// ── Mining yield probabilities ────────────────────────────────────────────────

describe('MINING_YIELD_CHANCES integrity', () => {
  it('probabilities sum to exactly 1.0', () => {
    const total = MINING_YIELD_CHANCES.reduce((s, e) => s + e.chance, 0);
    log('MINING_YIELD_CHANCES sum', {}, total);
    expect(total).toBeCloseTo(1.0, 8);
  });

  it('all quantities are positive integers', () => {
    for (const entry of MINING_YIELD_CHANCES) {
      log('MINING_YIELD_CHANCES entry', {}, entry);
      expect(Number.isInteger(entry.quantity)).toBe(true);
      expect(entry.quantity).toBeGreaterThan(0);
    }
  });

  it('all chances are between 0 and 1', () => {
    for (const entry of MINING_YIELD_CHANCES) {
      expect(entry.chance).toBeGreaterThanOrEqual(0);
      expect(entry.chance).toBeLessThanOrEqual(1);
    }
    log('MINING_YIELD_CHANCES range', {}, 'all in [0,1]');
  });

  it('contains exactly 4 quantity tiers (1, 2, 3, 4)', () => {
    const quantities = MINING_YIELD_CHANCES.map(e => e.quantity).sort();
    log('MINING_YIELD_CHANCES quantities', {}, quantities);
    expect(quantities).toEqual([1, 2, 3, 4]);
  });
});

// ── Mining drop table ─────────────────────────────────────────────────────────

describe('MINING_DROP_TABLE integrity', () => {
  const ALL_RESOURCE_IDS: ResourceId[] = [
    'hydrogen', 'iron', 'copper', 'titanium', 'carbon', 'gold', 'kelesium',
  ];

  it('contains all 7 ResourceId values', () => {
    const tableIds = MINING_DROP_TABLE.map(e => e.id);
    log('MINING_DROP_TABLE IDs', {}, tableIds);
    for (const id of ALL_RESOURCE_IDS) {
      expect(tableIds, `Missing resource: ${id}`).toContain(id);
    }
  });

  it('no duplicate entries', () => {
    const tableIds = MINING_DROP_TABLE.map(e => e.id);
    const unique = new Set(tableIds);
    log('MINING_DROP_TABLE duplicates', {}, { total: tableIds.length, unique: unique.size });
    expect(unique.size).toBe(tableIds.length);
  });

  it('all weights are positive numbers', () => {
    for (const entry of MINING_DROP_TABLE) {
      log('MINING_DROP_TABLE entry', { id: entry.id }, { weight: entry.weight });
      expect(entry.weight).toBeGreaterThan(0);
    }
  });

  it('kelesium has lower weight than hydrogen (rarity order)', () => {
    const kelesium = MINING_DROP_TABLE.find(e => e.id === 'kelesium')!;
    const hydrogen = MINING_DROP_TABLE.find(e => e.id === 'hydrogen')!;
    log('rarity order', {}, { hydrogen: hydrogen.weight, kelesium: kelesium.weight });
    expect(kelesium.weight).toBeLessThan(hydrogen.weight);
  });

  it('gold has lower weight than iron', () => {
    const gold = MINING_DROP_TABLE.find(e => e.id === 'gold')!;
    const iron = MINING_DROP_TABLE.find(e => e.id === 'iron')!;
    log('rarity order', {}, { iron: iron.weight, gold: gold.weight });
    expect(gold.weight).toBeLessThan(iron.weight);
  });
});

// ── Shipwreck drop table ──────────────────────────────────────────────────────

describe('SHIPWRECK_DROP_TABLE integrity', () => {
  const ALL_SALVAGE_IDS: SalvageId[] = [
    'hull_plating', 'medical_supplies', 'ship_components', 'weapons_parts',
    'power_cell', 'tarian_coins', 'starship_fuel',
  ];

  it('contains all 7 SalvageId values', () => {
    const tableIds = SHIPWRECK_DROP_TABLE.map(e => e.id);
    log('SHIPWRECK_DROP_TABLE IDs', {}, tableIds);
    for (const id of ALL_SALVAGE_IDS) {
      expect(tableIds, `Missing salvage: ${id}`).toContain(id);
    }
  });

  it('does not contain raw resource IDs', () => {
    const resourceIds: ResourceId[] = ['hydrogen', 'iron', 'copper', 'titanium', 'carbon', 'gold', 'kelesium'];
    const tableIds = SHIPWRECK_DROP_TABLE.map(e => e.id);
    for (const id of resourceIds) {
      expect(tableIds).not.toContain(id);
    }
    log('SHIPWRECK_DROP_TABLE (no resources)', {}, 'passed');
  });

  it('all weights are positive', () => {
    for (const entry of SHIPWRECK_DROP_TABLE) {
      expect(entry.weight).toBeGreaterThan(0);
    }
    log('SHIPWRECK_DROP_TABLE weights', {}, 'all positive');
  });

  it('SHIPWRECK_ITEM_COUNT min <= max', () => {
    log('SHIPWRECK_ITEM_COUNT', {}, SHIPWRECK_ITEM_COUNT);
    expect(SHIPWRECK_ITEM_COUNT.min).toBeLessThanOrEqual(SHIPWRECK_ITEM_COUNT.max);
    expect(SHIPWRECK_ITEM_COUNT.min).toBeGreaterThanOrEqual(1);
  });
});

// ── Trade values ──────────────────────────────────────────────────────────────

describe('TRADE_VALUES integrity', () => {
  const ALL_ITEM_IDS: ItemId[] = [
    // Resources
    'hydrogen', 'iron', 'copper', 'titanium', 'carbon', 'gold', 'kelesium',
    // Salvage
    'hull_plating', 'medical_supplies', 'ship_components', 'weapons_parts',
    'power_cell', 'tarian_coins', 'starship_fuel',
    // Crafted
    'weapons_array', 'shield_array', 'warp_fuel', 'quantum_generator',
    // Projectiles
    'torpedo',
  ];

  it('has an entry for every ItemId', () => {
    for (const id of ALL_ITEM_IDS) {
      const tv = TRADE_VALUES[id];
      log('TRADE_VALUES entry', { id }, tv);
      expect(tv).toBeDefined();
      expect(typeof tv).toBe('number');
    }
  });

  it('all trade values are positive', () => {
    for (const [id, tv] of Object.entries(TRADE_VALUES)) {
      expect(tv).toBeGreaterThan(0);
    }
    log('TRADE_VALUES all positive', {}, 'passed');
  });

  it('high-tier items have higher TV than raw resources', () => {
    const quantum = TRADE_VALUES['quantum_generator'];
    const hydrogen = TRADE_VALUES['hydrogen'];
    log('TV ordering', {}, { quantum, hydrogen });
    expect(quantum).toBeGreaterThan(hydrogen);
  });

  it('kelesium TV > gold TV > iron TV (rarity reflected in price)', () => {
    const kelesium = TRADE_VALUES['kelesium'];
    const gold = TRADE_VALUES['gold'];
    const iron = TRADE_VALUES['iron'];
    log('resource TV order', {}, { kelesium, gold, iron });
    expect(kelesium).toBeGreaterThan(gold);
    expect(gold).toBeGreaterThan(iron);
  });

  it('torpedo TV is > 0', () => {
    log('torpedo TV', {}, TRADE_VALUES['torpedo']);
    expect(TRADE_VALUES['torpedo']).toBeGreaterThan(0);
  });
});

// ── Crafting recipes ──────────────────────────────────────────────────────────

describe('CRAFTING_RECIPES integrity', () => {
  const ALL_ITEM_IDS = new Set<string>([
    'hydrogen', 'iron', 'copper', 'titanium', 'carbon', 'gold', 'kelesium',
    'hull_plating', 'medical_supplies', 'ship_components', 'weapons_parts',
    'power_cell', 'tarian_coins', 'starship_fuel',
    'weapons_array', 'shield_array', 'warp_fuel', 'quantum_generator',
    'torpedo',
  ]);

  it('all recipe outputs are valid ItemId values', () => {
    for (const recipe of CRAFTING_RECIPES) {
      log('recipe.output', {}, recipe.output);
      expect(ALL_ITEM_IDS.has(recipe.output), `Unknown output: ${recipe.output}`).toBe(true);
    }
  });

  it('all recipe ingredients are valid ItemId values', () => {
    for (const recipe of CRAFTING_RECIPES) {
      for (const ing of recipe.ingredients) {
        log('recipe.ingredient', { recipe: recipe.output }, { id: ing.id, quantity: ing.quantity });
        expect(ALL_ITEM_IDS.has(ing.id), `Unknown ingredient: ${ing.id} in ${recipe.output}`).toBe(true);
      }
    }
  });

  it('all ingredient quantities are positive integers', () => {
    for (const recipe of CRAFTING_RECIPES) {
      for (const ing of recipe.ingredients) {
        expect(Number.isInteger(ing.quantity)).toBe(true);
        expect(ing.quantity).toBeGreaterThan(0);
      }
    }
    log('ingredient quantities', {}, 'all positive integers');
  });

  it('no recipe has 0 ingredients', () => {
    for (const recipe of CRAFTING_RECIPES) {
      log('recipe.ingredientCount', { output: recipe.output }, recipe.ingredients.length);
      expect(recipe.ingredients.length).toBeGreaterThan(0);
    }
  });

  it('no duplicate output IDs in recipe list', () => {
    const outputs = CRAFTING_RECIPES.map(r => r.output);
    const unique = new Set(outputs);
    log('recipe uniqueness', {}, { total: outputs.length, unique: unique.size });
    expect(unique.size).toBe(outputs.length);
  });

  it('hull_plating recipe uses iron and titanium', () => {
    const recipe = CRAFTING_RECIPES.find(r => r.output === 'hull_plating')!;
    log('hull_plating recipe', {}, recipe.ingredients);
    expect(recipe).toBeDefined();
    expect(recipe.ingredients.some(i => i.id === 'iron')).toBe(true);
    expect(recipe.ingredients.some(i => i.id === 'titanium')).toBe(true);
  });

  it('every recipe has a valid effect type', () => {
    const validEffects = new Set([
      'repair_hull', 'heal_crew', 'refuel', 'upgrade_weapon_range',
      'upgrade_shield_power', 'upgrade_shield_recharge', 'extend_warp',
      'add_to_armory', 'ingredient_only',
    ]);
    for (const recipe of CRAFTING_RECIPES) {
      log('recipe.effect', { output: recipe.output }, recipe.effect.type);
      expect(validEffects.has(recipe.effect.type), `Invalid effect: ${recipe.effect.type}`).toBe(true);
    }
  });
});

// ── Market configs ────────────────────────────────────────────────────────────

describe('MARKET_CONFIGS integrity', () => {
  const validItemIds = new Set<string>([
    'hydrogen', 'iron', 'copper', 'titanium', 'carbon', 'gold', 'kelesium',
    'hull_plating', 'medical_supplies', 'ship_components', 'weapons_parts',
    'power_cell', 'tarian_coins', 'starship_fuel',
    'weapons_array', 'shield_array', 'warp_fuel', 'quantum_generator',
    'torpedo',
  ]);

  it('all three market types are defined', () => {
    log('MARKET_CONFIGS keys', {}, Object.keys(MARKET_CONFIGS));
    expect(MARKET_CONFIGS.mining_colony).toBeDefined();
    expect(MARKET_CONFIGS.tech_hub).toBeDefined();
    expect(MARKET_CONFIGS.black_market).toBeDefined();
  });

  it('all market entries reference valid ItemId values', () => {
    for (const [marketType, config] of Object.entries(MARKET_CONFIGS)) {
      for (const entry of config.entries) {
        log('market entry', { marketType, itemId: entry.itemId }, entry.priceMultiplier);
        expect(
          validItemIds.has(entry.itemId),
          `Unknown itemId in ${marketType}: ${entry.itemId}`,
        ).toBe(true);
      }
    }
  });

  it('all price multipliers are positive', () => {
    for (const [marketType, config] of Object.entries(MARKET_CONFIGS)) {
      for (const entry of config.entries) {
        expect(entry.priceMultiplier).toBeGreaterThan(0);
      }
    }
    log('price multipliers', {}, 'all positive');
  });

  it('all base stock values are positive integers', () => {
    for (const [marketType, config] of Object.entries(MARKET_CONFIGS)) {
      for (const entry of config.entries) {
        expect(Number.isInteger(entry.baseStock)).toBe(true);
        expect(entry.baseStock).toBeGreaterThan(0);
      }
    }
    log('base stock values', {}, 'all positive integers');
  });

  it('stockRefreshMs is greater than 0 for all markets', () => {
    for (const [marketType, config] of Object.entries(MARKET_CONFIGS)) {
      log('stockRefreshMs', { marketType }, config.stockRefreshMs);
      expect(config.stockRefreshMs).toBeGreaterThan(0);
    }
  });
});

// ── Projectiles ───────────────────────────────────────────────────────────────

describe('Projectile constants', () => {
  it('PROJECTILE_TYPES contains "torpedo"', () => {
    log('PROJECTILE_TYPES', {}, [...PROJECTILE_TYPES]);
    expect(PROJECTILE_TYPES.has('torpedo')).toBe(true);
  });

  it('TORPEDO_MAX_STACK is a positive integer', () => {
    log('TORPEDO_MAX_STACK', {}, TORPEDO_MAX_STACK);
    expect(Number.isInteger(TORPEDO_MAX_STACK)).toBe(true);
    expect(TORPEDO_MAX_STACK).toBeGreaterThan(0);
  });
});

// ── ITEM_INFO display metadata ────────────────────────────────────────────────

describe('ITEM_INFO display metadata', () => {
  it('every TRADE_VALUES key has a corresponding ITEM_INFO entry', () => {
    for (const id of Object.keys(TRADE_VALUES)) {
      const info = ITEM_INFO[id as ItemId];
      log('ITEM_INFO entry', { id }, { label: info?.label, title: info?.title });
      expect(info, `Missing ITEM_INFO for ${id}`).toBeDefined();
    }
  });

  it('all ITEM_INFO entries have non-empty label and title', () => {
    for (const [id, info] of Object.entries(ITEM_INFO)) {
      expect(info.label.length).toBeGreaterThan(0);
      expect(info.title.length).toBeGreaterThan(0);
    }
    log('ITEM_INFO non-empty', {}, 'all passed');
  });

  it('all ITEM_INFO color values are valid hex numbers', () => {
    for (const [id, info] of Object.entries(ITEM_INFO)) {
      log('ITEM_INFO color', { id }, info.color.toString(16));
      expect(typeof info.color).toBe('number');
      expect(info.color).toBeGreaterThanOrEqual(0);
      expect(info.color).toBeLessThanOrEqual(0xFFFFFF);
    }
  });
});
