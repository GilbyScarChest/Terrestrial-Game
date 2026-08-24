/**
 * InventorySystem Tests
 *
 * Covers: getQuantity, hasIngredients, calculateSelectionTV,
 * calculateInventoryTV, getOwnedItemIds.
 *
 * Logs: every tested function call with its inputs and output.
 */

import { describe, it, expect } from 'vitest';
import { InventorySystem } from '../systems/InventorySystem';
import type { CargoSlot } from '../types/game';
import { TRADE_VALUES, type ItemId } from '../data/EconomyConfig';

// ── Logger ─────────────────────────────────────────────────────────────────────

function log(fn: string, inputs: Record<string, unknown>, output: unknown) {
  console.log(`[CALL] InventorySystem.${fn}`, { inputs, output });
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function makeSlot(resourceType: ItemId, quantity: number): CargoSlot {
  return { item: { resourceType, quantity } };
}

function emptySlot(): CargoSlot {
  return { item: null };
}

// ── getQuantity ────────────────────────────────────────────────────────────────

describe('InventorySystem.getQuantity', () => {
  it('returns 0 for a completely empty inventory', () => {
    const inventory: CargoSlot[] = [emptySlot(), emptySlot()];
    const result = InventorySystem.getQuantity(inventory, 'iron');
    log('getQuantity', { inventory, itemId: 'iron' }, result);
    expect(result).toBe(0);
  });

  it('returns 0 when the item is not in inventory', () => {
    const inventory: CargoSlot[] = [makeSlot('gold', 3)];
    const result = InventorySystem.getQuantity(inventory, 'iron');
    log('getQuantity', { inventory, itemId: 'iron' }, result);
    expect(result).toBe(0);
  });

  it('returns the correct quantity for an item that is present', () => {
    const inventory: CargoSlot[] = [makeSlot('copper', 7)];
    const result = InventorySystem.getQuantity(inventory, 'copper');
    log('getQuantity', { inventory, itemId: 'copper' }, result);
    expect(result).toBe(7);
  });

  it('returns quantity from the first matching slot', () => {
    // Only one slot should hold a given item type in normal gameplay,
    // but getQuantity stops at the first match — verify that behaviour.
    const inventory: CargoSlot[] = [makeSlot('hydrogen', 5), makeSlot('hydrogen', 3)];
    const result = InventorySystem.getQuantity(inventory, 'hydrogen');
    log('getQuantity', { inventory, itemId: 'hydrogen' }, result);
    expect(result).toBe(5); // returns first match
  });

  it('works across a full 8-slot cargo bay', () => {
    const inventory: CargoSlot[] = [
      makeSlot('iron', 2),
      makeSlot('copper', 4),
      emptySlot(),
      emptySlot(),
      makeSlot('gold', 1),
      emptySlot(),
      emptySlot(),
      makeSlot('kelesium', 1),
    ];
    for (const [id, qty] of [['iron', 2], ['copper', 4], ['gold', 1], ['kelesium', 1]] as const) {
      const result = InventorySystem.getQuantity(inventory, id);
      log('getQuantity (8-slot)', { itemId: id }, result);
      expect(result).toBe(qty);
    }
  });
});

// ── hasIngredients ─────────────────────────────────────────────────────────────

describe('InventorySystem.hasIngredients', () => {
  it('returns true when all ingredients are satisfied', () => {
    const inventory: CargoSlot[] = [makeSlot('iron', 3), makeSlot('titanium', 2)];
    const ingredients = [{ id: 'iron' as ItemId, quantity: 3 }, { id: 'titanium' as ItemId, quantity: 2 }];
    const result = InventorySystem.hasIngredients(inventory, ingredients);
    log('hasIngredients', { inventory, ingredients }, result);
    expect(result).toBe(true);
  });

  it('returns true when inventory has more than required', () => {
    const inventory: CargoSlot[] = [makeSlot('copper', 10)];
    const ingredients = [{ id: 'copper' as ItemId, quantity: 2 }];
    const result = InventorySystem.hasIngredients(inventory, ingredients);
    log('hasIngredients', { inventory, ingredients }, result);
    expect(result).toBe(true);
  });

  it('returns false when one ingredient is missing entirely', () => {
    const inventory: CargoSlot[] = [makeSlot('iron', 5)];
    const ingredients = [
      { id: 'iron' as ItemId, quantity: 3 },
      { id: 'titanium' as ItemId, quantity: 2 },
    ];
    const result = InventorySystem.hasIngredients(inventory, ingredients);
    log('hasIngredients', { inventory, ingredients }, result);
    expect(result).toBe(false);
  });

  it('returns false when quantity is one short', () => {
    const inventory: CargoSlot[] = [makeSlot('iron', 2)]; // need 3
    const ingredients = [{ id: 'iron' as ItemId, quantity: 3 }];
    const result = InventorySystem.hasIngredients(inventory, ingredients);
    log('hasIngredients', { inventory, ingredients }, result);
    expect(result).toBe(false);
  });

  it('returns true for empty ingredients list', () => {
    const inventory: CargoSlot[] = [];
    const result = InventorySystem.hasIngredients(inventory, []);
    log('hasIngredients', { inventory, ingredients: [] }, result);
    expect(result).toBe(true);
  });

  it('returns false for non-empty ingredients against empty inventory', () => {
    const inventory: CargoSlot[] = [emptySlot(), emptySlot()];
    const ingredients = [{ id: 'gold' as ItemId, quantity: 1 }];
    const result = InventorySystem.hasIngredients(inventory, ingredients);
    log('hasIngredients', { inventory, ingredients }, result);
    expect(result).toBe(false);
  });
});

// ── calculateSelectionTV ───────────────────────────────────────────────────────

describe('InventorySystem.calculateSelectionTV', () => {
  it('returns 0 for an empty selection', () => {
    const result = InventorySystem.calculateSelectionTV([]);
    log('calculateSelectionTV', { selection: [] }, result);
    expect(result).toBe(0);
  });

  it('calculates TV for a single item correctly', () => {
    // gold TV = 10, quantity 3 → 30
    const selection = [{ id: 'gold' as ItemId, quantity: 3 }];
    const result = InventorySystem.calculateSelectionTV(selection);
    const expected = TRADE_VALUES['gold'] * 3;
    log('calculateSelectionTV', { selection }, result);
    expect(result).toBe(expected);
    expect(result).toBe(30);
  });

  it('sums TV across multiple items', () => {
    // iron=1*2=2, copper=2*1=2, kelesium=25*1=25 → total 29
    const selection = [
      { id: 'iron' as ItemId, quantity: 2 },
      { id: 'copper' as ItemId, quantity: 1 },
      { id: 'kelesium' as ItemId, quantity: 1 },
    ];
    const result = InventorySystem.calculateSelectionTV(selection);
    const expected = 1 * 2 + 2 * 1 + 25 * 1;
    log('calculateSelectionTV', { selection }, result);
    expect(result).toBe(expected);
  });

  it('treats unknown item IDs as TV=0', () => {
    const selection = [{ id: 'nonexistent' as ItemId, quantity: 5 }];
    const result = InventorySystem.calculateSelectionTV(selection);
    log('calculateSelectionTV (unknown item)', { selection }, result);
    expect(result).toBe(0);
  });

  it('correctly prices high-tier items', () => {
    // quantum_generator TV = 200
    const selection = [{ id: 'quantum_generator' as ItemId, quantity: 2 }];
    const result = InventorySystem.calculateSelectionTV(selection);
    log('calculateSelectionTV (high-tier)', { selection }, result);
    expect(result).toBe(400);
  });
});

// ── calculateInventoryTV ───────────────────────────────────────────────────────

describe('InventorySystem.calculateInventoryTV', () => {
  it('returns 0 for empty inventory', () => {
    const inventory: CargoSlot[] = [emptySlot(), emptySlot()];
    const result = InventorySystem.calculateInventoryTV(inventory);
    log('calculateInventoryTV', { inventory }, result);
    expect(result).toBe(0);
  });

  it('sums trade values across occupied slots', () => {
    const inventory: CargoSlot[] = [
      makeSlot('iron', 3),    // 3 * 1 = 3
      makeSlot('gold', 2),    // 2 * 10 = 20
      emptySlot(),
    ];
    const result = InventorySystem.calculateInventoryTV(inventory);
    log('calculateInventoryTV', { inventory }, result);
    expect(result).toBe(23);
  });

  it('handles a full cargo bay', () => {
    const inventory: CargoSlot[] = Array(8).fill(null).map(() => makeSlot('hydrogen', 1));
    const result = InventorySystem.calculateInventoryTV(inventory);
    // hydrogen TV = 1, quantity 1 each, 8 slots
    log('calculateInventoryTV (full bay)', { slots: 8, itemId: 'hydrogen', qty: 1 }, result);
    expect(result).toBe(8);
  });
});

// ── getOwnedItemIds ────────────────────────────────────────────────────────────

describe('InventorySystem.getOwnedItemIds', () => {
  it('returns empty array for empty inventory', () => {
    const inventory: CargoSlot[] = [emptySlot(), emptySlot()];
    const result = InventorySystem.getOwnedItemIds(inventory);
    log('getOwnedItemIds', { inventory }, result);
    expect(result).toEqual([]);
  });

  it('returns IDs for all non-empty slots', () => {
    const inventory: CargoSlot[] = [
      makeSlot('iron', 2),
      emptySlot(),
      makeSlot('kelesium', 1),
    ];
    const result = InventorySystem.getOwnedItemIds(inventory);
    log('getOwnedItemIds', { inventory }, result);
    expect(result).toContain('iron');
    expect(result).toContain('kelesium');
    expect(result).toHaveLength(2);
  });

  it('excludes slots where quantity is 0', () => {
    // Simulate a depleted item (quantity=0 should be filtered out)
    const inventory: CargoSlot[] = [
      { item: { resourceType: 'iron', quantity: 0 } },
      makeSlot('copper', 3),
    ];
    const result = InventorySystem.getOwnedItemIds(inventory);
    log('getOwnedItemIds (zero quantity)', { inventory }, result);
    expect(result).not.toContain('iron');
    expect(result).toContain('copper');
  });
});
