/**
 * CraftingSystem.ts
 *
 * Manages recipe lookup, craftability checks, and crafting execution.
 * Decoupled from PlayerShip — interacts through function callbacks so it can
 * be tested independently and reused from different UI contexts.
 */

import { CargoSlot, ItemType } from '../types/game';
import { CRAFTING_RECIPES, CraftingRecipe, ItemId } from '../data/EconomyConfig';
import { InventorySystem } from './InventorySystem';

export interface CraftResult {
  success: boolean;
  recipe?: CraftingRecipe;
  reason?: string;
}

export class CraftingSystem {
  /**
   * Returns every recipe that can be crafted right now given the inventory.
   */
  static getCraftableRecipes(inventory: CargoSlot[]): CraftingRecipe[] {
    return CRAFTING_RECIPES.filter(recipe =>
      InventorySystem.hasIngredients(inventory, recipe.ingredients),
    );
  }

  /**
   * Returns recipes where `itemId` appears as an ingredient AND all other
   * ingredients are also available — suitable for the "Craft" sub-menu on a
   * specific inventory item.
   */
  static getRecipesUsingItem(itemId: ItemId, inventory: CargoSlot[]): CraftingRecipe[] {
    return CRAFTING_RECIPES.filter(recipe =>
      recipe.ingredients.some(ing => ing.id === itemId) &&
      InventorySystem.hasIngredients(inventory, recipe.ingredients),
    );
  }

  /**
   * Returns ALL recipes that use this item as an ingredient (regardless of
   * whether all ingredients are in stock — for reference / UI display).
   */
  static getAllRecipesUsingItem(itemId: ItemId): CraftingRecipe[] {
    return CRAFTING_RECIPES.filter(recipe =>
      recipe.ingredients.some(ing => ing.id === itemId),
    );
  }

  /**
   * Attempt to craft one unit of `recipeOutput`.
   *
   * @param inventory      Current cargo bay (read-only reference for checks).
   * @param recipeOutput   The item ID to craft.
   * @param removeFn       Callback to deduct an ingredient from the inventory.
   *                       Should return false if the item wasn't found.
   * @param addFn          Callback to add the crafted output to the inventory.
   *                       Should return false if the cargo bay is full.
   *
   * The caller is responsible for applying any `effect` from the returned recipe
   * (e.g. hull repair, refuel, stat upgrade) if `success` is true.
   */
  static craft(
    inventory: CargoSlot[],
    recipeOutput: ItemId,
    removeFn: (id: ItemType, quantity: number) => boolean,
    addFn: (id: ItemType, quantity: number) => boolean,
  ): CraftResult {
    const recipe = CRAFTING_RECIPES.find(r => r.output === recipeOutput);
    if (!recipe) {
      return { success: false, reason: 'Unknown recipe.' };
    }

    if (!InventorySystem.hasIngredients(inventory, recipe.ingredients)) {
      return { success: false, reason: 'Insufficient materials.' };
    }

    // Deduct all ingredients first (atomic — fail early if any removal fails)
    const deducted: { id: ItemType; quantity: number }[] = [];
    for (const ing of recipe.ingredients) {
      const ok = removeFn(ing.id as ItemType, ing.quantity);
      if (!ok) {
        // Roll back already-deducted ingredients
        for (const d of deducted) {
          addFn(d.id, d.quantity);
        }
        return { success: false, reason: `Failed to remove ${ing.id} from cargo.` };
      }
      deducted.push({ id: ing.id as ItemType, quantity: ing.quantity });
    }

    // Add crafted output
    const added = addFn(recipeOutput as ItemType, 1);
    if (!added) {
      // Cargo full — roll back ingredient deductions
      for (const d of deducted) {
        addFn(d.id, d.quantity);
      }
      return { success: false, reason: 'Cargo bay is full.' };
    }

    return { success: true, recipe };
  }

  /**
   * Look up a single recipe by its output item ID.
   */
  static getRecipe(output: ItemId): CraftingRecipe | undefined {
    return CRAFTING_RECIPES.find(r => r.output === output);
  }
}
