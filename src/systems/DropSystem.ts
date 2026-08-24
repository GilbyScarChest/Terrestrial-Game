/**
 * DropSystem.ts
 *
 * Handles all random drop resolution for mining and shipwreck salvage.
 * All rates are driven by EconomyConfig so nothing is hardcoded here.
 */

import {
  MINING_YIELD_CHANCES,
  MINING_DROP_TABLE,
  SHIPWRECK_DROP_TABLE,
  SHIPWRECK_ITEM_COUNT,
  ResourceId,
  SalvageId,
} from '../data/EconomyConfig';

export interface DropResult<T extends string = string> {
  id: T;
  quantity: number;
}

export class DropSystem {
  /**
   * Roll a complete mining yield.
   *
   * 1. Roll total quantity (50/30/15/5 distribution).
   * 2. For each unit in the yield, independently roll a resource from the
   *    weighted drop table.
   * Returns an array of { id, quantity } objects, stacked by resource type.
   */
  static rollMiningYield(): DropResult<ResourceId>[] {
    const totalYield = DropSystem.rollMiningQuantity();
    const accumulated = new Map<ResourceId, number>();

    for (let i = 0; i < totalYield; i++) {
      const id = DropSystem.weightedPick(MINING_DROP_TABLE) as ResourceId;
      accumulated.set(id, (accumulated.get(id) ?? 0) + 1);
    }

    return Array.from(accumulated.entries()).map(([id, quantity]) => ({ id, quantity }));
  }

  /**
   * Roll a complete shipwreck salvage haul.
   *
   * Count is uniformly distributed between 1 and 3.
   * Each slot is independently rolled from the shipwreck drop table.
   */
  static rollShipwreckLoot(): DropResult<SalvageId>[] {
    const { min, max } = SHIPWRECK_ITEM_COUNT;
    // Equal probability for each count value: floor(rand * (max - min + 1)) + min
    const count = min + Math.floor(Math.random() * (max - min + 1));
    const accumulated = new Map<SalvageId, number>();

    for (let i = 0; i < count; i++) {
      const id = DropSystem.weightedPick(SHIPWRECK_DROP_TABLE) as SalvageId;
      accumulated.set(id, (accumulated.get(id) ?? 0) + 1);
    }

    return Array.from(accumulated.entries()).map(([id, quantity]) => ({ id, quantity }));
  }

  /**
   * Same as rollShipwreckLoot but uses a seeded RNG for deterministic generation
   * (used by ProceduralGenerator so wrecks are consistent per system seed).
   */
  static rollShipwreckLootSeeded(rng: () => number): DropResult<SalvageId>[] {
    const { min, max } = SHIPWRECK_ITEM_COUNT;
    const count = min + Math.floor(rng() * (max - min + 1));
    const accumulated = new Map<SalvageId, number>();

    for (let i = 0; i < count; i++) {
      const id = DropSystem.weightedPickSeeded(SHIPWRECK_DROP_TABLE, rng) as SalvageId;
      accumulated.set(id, (accumulated.get(id) ?? 0) + 1);
    }

    return Array.from(accumulated.entries()).map(([id, quantity]) => ({ id, quantity }));
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  private static rollMiningQuantity(): number {
    const rand = Math.random();
    let cumulative = 0;
    for (const entry of MINING_YIELD_CHANCES) {
      cumulative += entry.chance;
      if (rand < cumulative) return entry.quantity;
    }
    return 1; // fallback
  }

  private static weightedPick(table: { id: string; weight: number }[]): string {
    const total = table.reduce((s, e) => s + e.weight, 0);
    let rand = Math.random() * total;
    for (const entry of table) {
      rand -= entry.weight;
      if (rand <= 0) return entry.id;
    }
    return table[table.length - 1].id; // fallback (rounding)
  }

  private static weightedPickSeeded(
    table: { id: string; weight: number }[],
    rng: () => number,
  ): string {
    const total = table.reduce((s, e) => s + e.weight, 0);
    let rand = rng() * total;
    for (const entry of table) {
      rand -= entry.weight;
      if (rand <= 0) return entry.id;
    }
    return table[table.length - 1].id;
  }
}
