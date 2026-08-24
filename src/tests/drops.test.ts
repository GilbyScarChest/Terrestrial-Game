/**
 * DropSystem Tests
 *
 * Covers: rollMiningYield (quantity distribution, valid resource IDs),
 * rollShipwreckLoot (count distribution, valid salvage IDs),
 * rollShipwreckLootSeeded (determinism), weightedPick distribution.
 *
 * Logs: every call with inputs and output summary.
 */

import { describe, it, expect } from 'vitest';
import { DropSystem } from '../systems/DropSystem';
import {
  MINING_DROP_TABLE,
  MINING_YIELD_CHANCES,
  SHIPWRECK_DROP_TABLE,
  SHIPWRECK_ITEM_COUNT,
  type ResourceId,
  type SalvageId,
} from '../data/EconomyConfig';

// ── Logger ─────────────────────────────────────────────────────────────────────

function log(fn: string, inputs: Record<string, unknown>, output: unknown) {
  console.log(`[CALL] DropSystem.${fn}`, { inputs, output });
}

// ── Mining yield quantity distribution ────────────────────────────────────────

describe('DropSystem.rollMiningYield – quantity range', () => {
  it('total quantity is always between 1 and 4', () => {
    const RUNS = 500;
    const totals: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const drops = DropSystem.rollMiningYield();
      const total = drops.reduce((s, d) => s + d.quantity, 0);
      totals.push(total);
    }
    const min = Math.min(...totals);
    const max = Math.max(...totals);
    log('rollMiningYield (quantity range)', { runs: RUNS }, { min, max });
    expect(min).toBeGreaterThanOrEqual(1);
    expect(max).toBeLessThanOrEqual(4);
  });

  it('quantity distribution roughly matches MINING_YIELD_CHANCES', () => {
    const RUNS = 2000;
    const counts = new Map<number, number>([[1, 0], [2, 0], [3, 0], [4, 0]]);
    for (let i = 0; i < RUNS; i++) {
      const drops = DropSystem.rollMiningYield();
      const total = drops.reduce((s, d) => s + d.quantity, 0);
      counts.set(total, (counts.get(total) ?? 0) + 1);
    }
    log('rollMiningYield (distribution)', { runs: RUNS }, Object.fromEntries(counts));

    // Tolerance: ±15% absolute from expected rate
    for (const { quantity, chance } of MINING_YIELD_CHANCES) {
      const observed = (counts.get(quantity) ?? 0) / RUNS;
      expect(observed).toBeGreaterThan(chance - 0.15);
      expect(observed).toBeLessThan(chance + 0.15);
    }
  });
});

// ── Mining yield resource types ───────────────────────────────────────────────

describe('DropSystem.rollMiningYield – resource validity', () => {
  const validResourceIds = new Set<string>(MINING_DROP_TABLE.map(e => e.id));

  it('all dropped resources are valid ResourceId values', () => {
    const RUNS = 200;
    for (let i = 0; i < RUNS; i++) {
      const drops = DropSystem.rollMiningYield();
      for (const drop of drops) {
        const isValid = validResourceIds.has(drop.id);
        if (!isValid) {
          log('rollMiningYield (invalid resource)', { run: i }, drop.id);
        }
        expect(isValid, `Unexpected resource ID: ${drop.id}`).toBe(true);
      }
    }
    log('rollMiningYield (resource validity)', { runs: RUNS }, 'all valid');
  });

  it('each drop result has quantity >= 1', () => {
    const RUNS = 100;
    for (let i = 0; i < RUNS; i++) {
      const drops = DropSystem.rollMiningYield();
      for (const drop of drops) {
        expect(drop.quantity).toBeGreaterThanOrEqual(1);
      }
    }
    log('rollMiningYield (quantity >= 1)', { runs: RUNS }, 'passed');
  });
});

// ── Shipwreck loot count ──────────────────────────────────────────────────────

describe('DropSystem.rollShipwreckLoot – item count', () => {
  it('always returns between SHIPWRECK_ITEM_COUNT.min and .max items (by quantity sum)', () => {
    const RUNS = 500;
    const { min, max } = SHIPWRECK_ITEM_COUNT;
    for (let i = 0; i < RUNS; i++) {
      const drops = DropSystem.rollShipwreckLoot();
      const total = drops.reduce((s, d) => s + d.quantity, 0);
      if (total < min || total > max) {
        log('rollShipwreckLoot (out of range)', { run: i }, { total, min, max });
      }
      expect(total).toBeGreaterThanOrEqual(min);
      expect(total).toBeLessThanOrEqual(max);
    }
    log('rollShipwreckLoot (count range)', { runs: RUNS, min, max }, 'all in range');
  });
});

// ── Shipwreck salvage item types ──────────────────────────────────────────────

describe('DropSystem.rollShipwreckLoot – salvage validity', () => {
  const validSalvageIds = new Set<string>(SHIPWRECK_DROP_TABLE.map(e => e.id));

  it('all salvage items are valid SalvageId values', () => {
    const RUNS = 200;
    for (let i = 0; i < RUNS; i++) {
      const drops = DropSystem.rollShipwreckLoot();
      for (const drop of drops) {
        const isValid = validSalvageIds.has(drop.id);
        if (!isValid) {
          log('rollShipwreckLoot (invalid id)', { run: i }, drop.id);
        }
        expect(isValid, `Unexpected salvage ID: ${drop.id}`).toBe(true);
      }
    }
    log('rollShipwreckLoot (salvage validity)', { runs: RUNS }, 'all valid');
  });

  it('salvage IDs are never raw resource types', () => {
    const resourceIds: ResourceId[] = ['hydrogen', 'iron', 'copper', 'titanium', 'carbon', 'gold', 'kelesium'];
    const RUNS = 100;
    for (let i = 0; i < RUNS; i++) {
      const drops = DropSystem.rollShipwreckLoot();
      for (const drop of drops) {
        expect(resourceIds).not.toContain(drop.id);
      }
    }
    log('rollShipwreckLoot (no resources)', { runs: RUNS }, 'none found');
  });
});

// ── Seeded loot determinism ───────────────────────────────────────────────────

describe('DropSystem.rollShipwreckLootSeeded – determinism', () => {
  /**
   * Create a deterministic RNG from a fixed seed using the same formula
   * as ProceduralGenerator.seededRandom.
   */
  function makeRng(initialSeed: number) {
    let s = initialSeed;
    return () => {
      const x = Math.sin(s++) * 10000;
      return x - Math.floor(x);
    };
  }

  it('produces identical results for the same seed', () => {
    const SEED = 42;
    const result1 = DropSystem.rollShipwreckLootSeeded(makeRng(SEED));
    const result2 = DropSystem.rollShipwreckLootSeeded(makeRng(SEED));
    log('rollShipwreckLootSeeded (determinism)', { seed: SEED }, { result1, result2 });
    expect(result1).toEqual(result2);
  });

  it('produces different results for different seeds', () => {
    let matchCount = 0;
    const TRIALS = 10;
    for (let i = 0; i < TRIALS; i++) {
      const a = DropSystem.rollShipwreckLootSeeded(makeRng(i * 1000));
      const b = DropSystem.rollShipwreckLootSeeded(makeRng(i * 1000 + 9999));
      if (JSON.stringify(a) === JSON.stringify(b)) matchCount++;
    }
    log('rollShipwreckLootSeeded (uniqueness)', { trials: TRIALS }, { matchCount });
    // Statistically they should rarely match
    expect(matchCount).toBeLessThan(TRIALS);
  });

  it('seeded drops are valid SalvageId values', () => {
    const validSalvageIds = new Set<string>(SHIPWRECK_DROP_TABLE.map(e => e.id));
    for (let seed = 0; seed < 50; seed++) {
      const drops = DropSystem.rollShipwreckLootSeeded(makeRng(seed));
      for (const drop of drops) {
        const isValid = validSalvageIds.has(drop.id);
        if (!isValid) {
          log('rollShipwreckLootSeeded (invalid)', { seed }, drop.id);
        }
        expect(isValid, `Seed ${seed}: invalid salvage ID ${drop.id}`).toBe(true);
      }
    }
    log('rollShipwreckLootSeeded (validity)', { seeds: '0-49' }, 'all valid');
  });
});

// ── Drop table weight coverage ────────────────────────────────────────────────

describe('DropSystem – weighted distribution coverage', () => {
  it('all MINING_DROP_TABLE entries appear in a large sample', () => {
    const RUNS = 2000;
    const seen = new Set<string>();
    for (let i = 0; i < RUNS; i++) {
      for (const drop of DropSystem.rollMiningYield()) {
        seen.add(drop.id);
      }
    }
    log('weightedPick (mining coverage)', { runs: RUNS }, [...seen]);
    for (const entry of MINING_DROP_TABLE) {
      expect(seen.has(entry.id), `Resource ${entry.id} never appeared in ${RUNS} runs`).toBe(true);
    }
  });

  it('all SHIPWRECK_DROP_TABLE entries appear in a large sample', () => {
    const RUNS = 2000;
    const seen = new Set<string>();
    for (let i = 0; i < RUNS; i++) {
      for (const drop of DropSystem.rollShipwreckLoot()) {
        seen.add(drop.id);
      }
    }
    log('weightedPick (shipwreck coverage)', { runs: RUNS }, [...seen]);
    for (const entry of SHIPWRECK_DROP_TABLE) {
      expect(seen.has(entry.id), `Salvage ${entry.id} never appeared in ${RUNS} runs`).toBe(true);
    }
  });

  it('kelesium (rarest resource, weight=1) appears eventually', () => {
    // kelesium has weight 1 out of total 100 — extremely rare.
    // In 5000 rolls of 1-4 drops each, we should see it at least once.
    const RUNS = 5000;
    let found = false;
    for (let i = 0; i < RUNS && !found; i++) {
      for (const drop of DropSystem.rollMiningYield()) {
        if (drop.id === 'kelesium') found = true;
      }
    }
    log('weightedPick (kelesium rarity)', { runs: RUNS }, { found });
    expect(found).toBe(true);
  });
});
