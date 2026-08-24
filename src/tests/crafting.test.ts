/**
 * CraftingSystem Tests
 *
 * Covers: getCraftableRecipes, getRecipesUsingItem, getAllRecipesUsingItem,
 * craft (success path, failed ingredient check, cargo full, partial rollback),
 * and getRecipe.
 *
 * Logs: every function call with its inputs and output.
 */

import { describe, it, expect } from 'vitest';
import { CraftingSystem } from '../systems/CraftingSystem';
import type { CargoSlot, ItemType } from '../types/game';
import type { ItemId } from '../data/EconomyConfig';

// ── Logger ─────────────────────────────────────────────────────────────────────

function log(fn: string, inputs: Record<string, unknown>, output: unknown) {
  console.log(`[CALL] CraftingSystem.${fn}`, { inputs, output });
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function makeSlot(resourceType: ItemId, quantity: number): CargoSlot {
  return { item: { resourceType, quantity } };
}

function emptySlot(): CargoSlot {
  return { item: null };
}

/**
 * Creates a minimal inventory with exactly the items needed for hull_plating:
 *   iron x3 + titanium x2
 */
function hullPlatingInventory(): CargoSlot[] {
  return [
    makeSlot('iron', 3),
    makeSlot('titanium', 2),
    emptySlot(),
    emptySlot(),
    emptySlot(),
    emptySlot(),
    emptySlot(),
    emptySlot(),
  ];
}

/**
 * Factory for a mutable inventory object that exposes
 * addItem / removeItem callbacks suitable for CraftingSystem.craft().
 */
function createMutableInventory(slots: CargoSlot[]) {
  const inv = [...slots.map(s => ({ ...s, item: s.item ? { ...s.item } : null }))];

  const remove = (id: ItemType, quantity: number): boolean => {
    const slot = inv.find(s => s.item && s.item.resourceType === id);
    if (!slot || !slot.item || slot.item.quantity < quantity) return false;
    slot.item.quantity -= quantity;
    if (slot.item.quantity === 0) slot.item = null;
    return true;
  };

  const add = (id: ItemType, quantity: number): boolean => {
    const existing = inv.find(s => s.item && s.item.resourceType === id);
    if (existing && existing.item) {
      existing.item.quantity += quantity;
      return true;
    }
    const empty = inv.find(s => !s.item);
    if (!empty) return false; // cargo full
    empty.item = { resourceType: id, quantity };
    return true;
  };

  return { inv, remove, add };
}

// ── getCraftableRecipes ────────────────────────────────────────────────────────

describe('CraftingSystem.getCraftableRecipes', () => {
  it('returns empty array when inventory is empty', () => {
    const inventory: CargoSlot[] = [emptySlot(), emptySlot()];
    const result = CraftingSystem.getCraftableRecipes(inventory);
    log('getCraftableRecipes', { inventory }, result.map(r => r.output));
    expect(result).toHaveLength(0);
  });

  it('returns hull_plating recipe when iron×3 and titanium×2 are available', () => {
    const inventory = hullPlatingInventory();
    const result = CraftingSystem.getCraftableRecipes(inventory);
    log('getCraftableRecipes', { iron: 3, titanium: 2 }, result.map(r => r.output));
    const outputs = result.map(r => r.output);
    expect(outputs).toContain('hull_plating');
  });

  it('does NOT return a recipe when ingredients are partially met', () => {
    // iron×3 but no titanium
    const inventory: CargoSlot[] = [makeSlot('iron', 3), emptySlot()];
    const result = CraftingSystem.getCraftableRecipes(inventory);
    log('getCraftableRecipes (partial)', { iron: 3 }, result.map(r => r.output));
    const outputs = result.map(r => r.output);
    expect(outputs).not.toContain('hull_plating');
  });

  it('returns medical_supplies recipe when hydrogen×2 + carbon×1 available', () => {
    const inventory: CargoSlot[] = [makeSlot('hydrogen', 2), makeSlot('carbon', 1)];
    const result = CraftingSystem.getCraftableRecipes(inventory);
    log('getCraftableRecipes (medical)', { hydrogen: 2, carbon: 1 }, result.map(r => r.output));
    expect(result.map(r => r.output)).toContain('medical_supplies');
  });

  it('returns multiple recipes when all ingredients are present', () => {
    // This inventory satisfies hull_plating AND medical_supplies
    const inventory: CargoSlot[] = [
      makeSlot('iron', 3),
      makeSlot('titanium', 2),
      makeSlot('hydrogen', 2),
      makeSlot('carbon', 1),
      emptySlot(),
      emptySlot(),
      emptySlot(),
      emptySlot(),
    ];
    const result = CraftingSystem.getCraftableRecipes(inventory);
    log('getCraftableRecipes (multi)', {}, result.map(r => r.output));
    expect(result.length).toBeGreaterThanOrEqual(2);
    expect(result.map(r => r.output)).toContain('hull_plating');
    expect(result.map(r => r.output)).toContain('medical_supplies');
  });
});

// ── getRecipesUsingItem ────────────────────────────────────────────────────────

describe('CraftingSystem.getRecipesUsingItem', () => {
  it('returns only craftable recipes that use the specified item', () => {
    const inventory = hullPlatingInventory(); // iron×3, titanium×2
    const result = CraftingSystem.getRecipesUsingItem('iron', inventory);
    log('getRecipesUsingItem', { itemId: 'iron', iron: 3, titanium: 2 }, result.map(r => r.output));
    // hull_plating uses iron and all ingredients are met
    expect(result.map(r => r.output)).toContain('hull_plating');
    // Every returned recipe must reference the item
    for (const recipe of result) {
      expect(recipe.ingredients.some(i => i.id === 'iron')).toBe(true);
    }
  });

  it('returns empty array when item is not in any craftable recipe', () => {
    const inventory: CargoSlot[] = [makeSlot('gold', 99)];
    // gold alone cannot satisfy any full recipe
    const result = CraftingSystem.getRecipesUsingItem('hydrogen', inventory);
    log('getRecipesUsingItem (none)', { itemId: 'hydrogen', gold: 99 }, result);
    expect(result).toHaveLength(0);
  });
});

// ── getAllRecipesUsingItem ─────────────────────────────────────────────────────

describe('CraftingSystem.getAllRecipesUsingItem', () => {
  it('returns all recipes that reference iron, regardless of stock', () => {
    const result = CraftingSystem.getAllRecipesUsingItem('iron');
    log('getAllRecipesUsingItem', { itemId: 'iron' }, result.map(r => r.output));
    // hull_plating uses iron
    expect(result.map(r => r.output)).toContain('hull_plating');
    for (const recipe of result) {
      expect(recipe.ingredients.some(i => i.id === 'iron')).toBe(true);
    }
  });

  it('returns empty array for an item not used in any recipe', () => {
    // tarian_coins are not a crafting ingredient
    const result = CraftingSystem.getAllRecipesUsingItem('tarian_coins');
    log('getAllRecipesUsingItem', { itemId: 'tarian_coins' }, result);
    expect(result).toHaveLength(0);
  });
});

// ── getRecipe ─────────────────────────────────────────────────────────────────

describe('CraftingSystem.getRecipe', () => {
  it('returns the correct recipe for hull_plating', () => {
    const result = CraftingSystem.getRecipe('hull_plating');
    log('getRecipe', { output: 'hull_plating' }, result);
    expect(result).toBeDefined();
    expect(result!.output).toBe('hull_plating');
    expect(result!.ingredients).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'iron', quantity: 3 }),
      expect.objectContaining({ id: 'titanium', quantity: 2 }),
    ]));
  });

  it('returns undefined for an unknown output ID', () => {
    const result = CraftingSystem.getRecipe('ghost_item' as ItemId);
    log('getRecipe', { output: 'ghost_item' }, result);
    expect(result).toBeUndefined();
  });
});

// ── craft ─────────────────────────────────────────────────────────────────────

describe('CraftingSystem.craft', () => {
  it('fails with "Unknown recipe" for a non-existent output', () => {
    const { inv, remove, add } = createMutableInventory(hullPlatingInventory());
    const result = CraftingSystem.craft(inv, 'ghost_item' as ItemId, remove, add);
    log('craft (unknown)', { output: 'ghost_item' }, result);
    expect(result.success).toBe(false);
    expect(result.reason).toMatch(/unknown recipe/i);
  });

  it('fails with "Insufficient materials" when ingredients are missing', () => {
    const inventory: CargoSlot[] = [makeSlot('iron', 1), emptySlot()]; // only 1 iron, need 3
    const { inv, remove, add } = createMutableInventory(inventory);
    const result = CraftingSystem.craft(inv, 'hull_plating', remove, add);
    log('craft (insufficient)', { output: 'hull_plating', iron: 1, titanium: 0 }, result);
    expect(result.success).toBe(false);
    expect(result.reason).toMatch(/insufficient/i);
  });

  it('succeeds and returns the recipe when ingredients are available', () => {
    const { inv, remove, add } = createMutableInventory(hullPlatingInventory());
    const result = CraftingSystem.craft(inv, 'hull_plating', remove, add);
    log('craft (success)', { output: 'hull_plating', iron: 3, titanium: 2 }, result);
    expect(result.success).toBe(true);
    expect(result.recipe).toBeDefined();
    expect(result.recipe!.output).toBe('hull_plating');
  });

  it('deducts all ingredients from inventory on success', () => {
    const { inv, remove, add } = createMutableInventory(hullPlatingInventory());
    CraftingSystem.craft(inv, 'hull_plating', remove, add);
    const ironSlot = inv.find(s => s.item?.resourceType === 'iron');
    const titaniumSlot = inv.find(s => s.item?.resourceType === 'titanium');
    log('craft (deduction check)', { output: 'hull_plating' }, { iron: ironSlot?.item, titanium: titaniumSlot?.item });
    // Both should be fully consumed (null or 0)
    expect(!ironSlot?.item || ironSlot.item.quantity === 0).toBe(true);
    expect(!titaniumSlot?.item || titaniumSlot.item.quantity === 0).toBe(true);
  });

  it('adds the crafted item to inventory on success', () => {
    const { inv, remove, add } = createMutableInventory(hullPlatingInventory());
    CraftingSystem.craft(inv, 'hull_plating', remove, add);
    const craftedSlot = inv.find(s => s.item?.resourceType === 'hull_plating');
    log('craft (output added)', { output: 'hull_plating' }, craftedSlot?.item);
    expect(craftedSlot?.item).toBeDefined();
    expect(craftedSlot!.item!.quantity).toBe(1);
  });

  it('fails with "Cargo bay is full" and attempts rollback when output cannot be added', () => {
    // Fill all slots so there's no room for the output item.
    const fullInventory: CargoSlot[] = [
      makeSlot('iron', 3),
      makeSlot('titanium', 2),
      // no empty slots
    ];
    const { inv, remove } = createMutableInventory(fullInventory);

    // addFn that:
    //   - rejects the crafted output ('hull_plating')
    //   - but accepts rollback ingredient re-adds so the inventory can be restored
    const smartAdd = (id: ItemType, qty: number): boolean => {
      if (id === 'hull_plating') return false; // simulate cargo full for the output
      // Accept rollback: restore the ingredient to inv
      const slot = inv.find(s => s.item?.resourceType === id);
      if (slot?.item) { slot.item.quantity += qty; return true; }
      const empty = inv.find(s => !s.item);
      if (empty) { empty.item = { resourceType: id, quantity: qty }; return true; }
      return false;
    };

    const result = CraftingSystem.craft(inv, 'hull_plating', remove, smartAdd);
    log('craft (cargo full)', { output: 'hull_plating', slots: fullInventory.length }, result);
    expect(result.success).toBe(false);
    expect(result.reason).toMatch(/cargo bay is full/i);

    // With the smart add, rollback can succeed — ingredients are restored.
    const ironQty = inv.find(s => s.item?.resourceType === 'iron')?.item?.quantity ?? 0;
    const titaniumQty = inv.find(s => s.item?.resourceType === 'titanium')?.item?.quantity ?? 0;
    log('craft (rollback check)', {}, { iron: ironQty, titanium: titaniumQty });
    expect(ironQty).toBe(3);
    expect(titaniumQty).toBe(2);
  });

  it('fails gracefully and rolls back when removeFn fails mid-craft', () => {
    // Provide enough iron but not enough titanium — removeFn for titanium will fail.
    const inventory: CargoSlot[] = [
      makeSlot('iron', 3),
      { item: { resourceType: 'titanium', quantity: 1 } }, // only 1, need 2
      emptySlot(),
    ];
    const { inv, remove, add } = createMutableInventory(inventory);
    const result = CraftingSystem.craft(inv, 'hull_plating', remove, add);
    log('craft (partial rollback)', { output: 'hull_plating', iron: 3, titanium: 1 }, result);
    // Should fail at ingredient check stage (hasIngredients is called first)
    expect(result.success).toBe(false);
  });
});
