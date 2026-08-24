/**
 * InventorySystem.ts
 *
 * Stateless utility functions for working with the player's CargoSlot inventory.
 * All functions accept the raw CargoSlot array so they remain decoupled from PlayerShip.
 */

import { CargoSlot } from '../types/game';
import { TRADE_VALUES, ItemId } from '../data/EconomyConfig';

export class InventorySystem {
  /**
   * Returns the total quantity of a given item currently in the inventory.
   */
  static getQuantity(inventory: CargoSlot[], itemId: ItemId): number {
    for (const slot of inventory) {
      if (slot.item && slot.item.resourceType === itemId) {
        return slot.item.quantity;
      }
    }
    return 0;
  }

  /**
   * Returns true if the inventory contains at least the specified quantity of
   * every ingredient in the list.
   */
  static hasIngredients(
    inventory: CargoSlot[],
    ingredients: { id: ItemId; quantity: number }[],
  ): boolean {
    for (const ing of ingredients) {
      if (InventorySystem.getQuantity(inventory, ing.id) < ing.quantity) {
        return false;
      }
    }
    return true;
  }

  /**
   * Calculates the combined Trade Value of an arbitrary selection of items.
   * Use this for barter and trade validation.
   */
  static calculateSelectionTV(selection: { id: ItemId; quantity: number }[]): number {
    return selection.reduce((total, item) => {
      const tv = TRADE_VALUES[item.id] ?? 0;
      return total + tv * item.quantity;
    }, 0);
  }

  /**
   * Calculates the total Trade Value of everything currently in the inventory.
   */
  static calculateInventoryTV(inventory: CargoSlot[]): number {
    let total = 0;
    for (const slot of inventory) {
      if (slot.item) {
        const tv = TRADE_VALUES[slot.item.resourceType as ItemId] ?? 0;
        total += tv * slot.item.quantity;
      }
    }
    return total;
  }

  /**
   * Returns all item IDs that have at least 1 unit in the inventory.
   */
  static getOwnedItemIds(inventory: CargoSlot[]): ItemId[] {
    const ids: ItemId[] = [];
    for (const slot of inventory) {
      if (slot.item && slot.item.quantity > 0) {
        ids.push(slot.item.resourceType as ItemId);
      }
    }
    return ids;
  }
}
