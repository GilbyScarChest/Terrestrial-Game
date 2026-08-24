/**
 * NPCTraderSystem.ts
 *
 * Procedural generation and interaction logic for roaming NPC traders.
 *
 * Karnathi and Vessian faction ships can spawn as traders.  Each trader is
 * generated from a seed (e.g. the NPC ship's unique ID hash) so their
 * inventory is consistent for the duration of the encounter but varies
 * between individuals and systems.
 *
 * Emergent deal-finding mechanics:
 *  - desiredItem: the trader will accept this item at 80% of its standard TV
 *    (i.e. the player gets a better deal when offering it).
 *  - surplusItem: the trader sells this item at 80% TV (discounted for player).
 *
 * Integration note: The UI for trader interaction is a future task.
 * This system provides all the data needed to drive a trade dialogue.
 */

import {
  TRADE_VALUES,
  NPC_TRADER_FACTION_IDS,
  ItemId,
} from '../data/EconomyConfig';
import { BarterSystem } from './BarterSystem';

export interface TraderInventoryEntry {
  id: ItemId;
  quantity: number;
  /** TV per unit at which this trader sells the item (may be discounted) */
  sellPriceTV: number;
}

export interface NPCTraderProfile {
  factionId: string;
  npcId: string;
  items: TraderInventoryEntry[];
  /** The trader will accept this item at 80% TV when the player offers it */
  desiredItem: ItemId;
  /** The trader sells this item at 80% TV (shown as a "good deal" to the player) */
  surplusItem: ItemId;
}

export class NPCTraderSystem {
  /**
   * Items that roaming traders may carry (excludes high-tier craft-only items).
   * Adjust this pool during balancing.
   */
  private static readonly TRADER_POOL: ItemId[] = [
    'hydrogen', 'iron', 'copper', 'carbon', 'titanium', 'gold',
    'hull_plating', 'medical_supplies', 'ship_components',
    'weapons_parts', 'power_cell', 'starship_fuel', 'tarian_coins',
  ];

  /**
   * Generate a trader profile for an NPC ship.
   *
   * @param factionId   Must be in NPC_TRADER_FACTION_IDS; returns null otherwise.
   * @param npcId       Used to seed the RNG for consistent per-NPC inventories.
   */
  static generateProfile(factionId: string, npcId: string): NPCTraderProfile | null {
    if (!NPC_TRADER_FACTION_IDS.includes(factionId)) return null;

    const seed = NPCTraderSystem.hashString(npcId);
    const rng = NPCTraderSystem.makeSeededRng(seed);

    // 3–6 distinct item types
    const pool = [...NPCTraderSystem.TRADER_POOL];
    const numSlots = 3 + Math.floor(rng() * 4);
    const chosen: ItemId[] = [];

    for (let i = 0; i < numSlots && pool.length > 0; i++) {
      const idx = Math.floor(rng() * pool.length);
      chosen.push(pool.splice(idx, 1)[0]);
    }

    // Quantity per slot: 1–5 units
    const items: TraderInventoryEntry[] = chosen.map(id => {
      const quantity = 1 + Math.floor(rng() * 5);
      return { id, quantity, sellPriceTV: TRADE_VALUES[id] ?? 0 };
    });

    // Desired and surplus items are drawn from the chosen set
    const desiredItem = chosen[Math.floor(rng() * chosen.length)];
    const surplusItem = chosen[Math.floor(rng() * chosen.length)];

    // Apply surplus discount to the sell price
    for (const entry of items) {
      entry.sellPriceTV = BarterSystem.npcSellPrice(entry.id, surplusItem);
    }

    return { factionId, npcId, items, desiredItem, surplusItem };
  }

  /**
   * TV price the trader charges the player for one unit of an item.
   * Surplus items are discounted to 80% TV.
   */
  static getSellPrice(profile: NPCTraderProfile, itemId: ItemId): number {
    return BarterSystem.npcSellPrice(itemId, profile.surplusItem);
  }

  /**
   * TV the trader demands when the player offers one unit of an item.
   * Desired items are accepted at 80% TV (better deal for the player).
   */
  static getBuyPrice(profile: NPCTraderProfile, itemId: ItemId): number {
    return BarterSystem.npcBuyPrice(itemId, profile.desiredItem);
  }

  /**
   * Check whether this NPC is a trader faction.
   */
  static isTrader(factionId: string): boolean {
    return NPC_TRADER_FACTION_IDS.includes(factionId);
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  private static makeSeededRng(seed: number): () => number {
    let s = seed;
    return () => {
      const x = Math.sin(s++) * 10000;
      return x - Math.floor(x);
    };
  }

  private static hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0; // Convert to 32-bit integer
    }
    return Math.abs(hash);
  }
}
