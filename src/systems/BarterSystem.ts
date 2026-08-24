/**
 * BarterSystem.ts
 *
 * Trade Value (TV) based barter validation.
 * The player offers any combination of items/resources; the system checks
 * whether the combined TV meets or exceeds the ask price.
 *
 * All prices are governed by EconomyConfig — never displayed as raw numbers
 * to the player (they see lore-flavored descriptions instead).
 */

import { TRADE_VALUES, MARKET_CONFIGS, MarketType, ItemId } from '../data/EconomyConfig';
import { InventorySystem } from './InventorySystem';
import { CargoSlot } from '../types/game';

export interface BarterOffer {
  /** Items the player is offering in exchange */
  items: { id: ItemId; quantity: number }[];
}

export interface BarterResult {
  accepted: boolean;
  offeredTV: number;
  askTV: number;
  surplusTV: number;
  reason?: string;
}

export class BarterSystem {
  /**
   * Evaluate a player's barter offer against an ask TV price.
   *
   * @param offer       Items the player is offering.
   * @param askTV       The TV price of what the player wants to buy.
   * @param marketType  Optional market type — used to enforce Black Market rules.
   */
  static evaluateOffer(
    offer: BarterOffer,
    askTV: number,
    marketType?: MarketType,
  ): BarterResult {
    const marketConfig = marketType ? MARKET_CONFIGS[marketType] : null;

    // Black Market: reject raw resources (minimum TV per offered item)
    if (marketConfig?.minOfferTVPerItem != null) {
      const minTV = marketConfig.minOfferTVPerItem;
      for (const item of offer.items) {
        const tv = TRADE_VALUES[item.id] ?? 0;
        if (tv < minTV) {
          return {
            accepted: false,
            offeredTV: 0,
            askTV,
            surplusTV: 0,
            reason: `The Black Market won't accept ${item.id} — each offered item must be worth at least ${minTV} TV.`,
          };
        }
      }
    }

    const offeredTV = InventorySystem.calculateSelectionTV(offer.items);
    const surplusTV = offeredTV - askTV;

    if (offeredTV >= askTV) {
      return { accepted: true, offeredTV, askTV, surplusTV };
    }

    return {
      accepted: false,
      offeredTV,
      askTV,
      surplusTV,
      reason: `Offer is ${askTV - offeredTV} TV short.`,
    };
  }

  /**
   * Calculate the TV ask price for a market item.
   * Returns 0 if the item is not stocked by this market type.
   */
  static getMarketAskTV(itemId: ItemId, marketType: MarketType): number {
    const config = MARKET_CONFIGS[marketType];
    const entry = config.entries.find(e => e.itemId === itemId);
    if (!entry) return 0;
    return Math.round((TRADE_VALUES[itemId] ?? 0) * entry.priceMultiplier);
  }

  /**
   * Validate that the player has enough of the offered items in their inventory.
   */
  static playerCanAfford(inventory: CargoSlot[], offer: BarterOffer): boolean {
    return InventorySystem.hasIngredients(
      inventory,
      offer.items.map(i => ({ id: i.id, quantity: i.quantity })),
    );
  }

  /**
   * Get the raw Trade Value of a single item (TV per unit).
   */
  static getTV(itemId: ItemId): number {
    return TRADE_VALUES[itemId] ?? 0;
  }

  /**
   * For NPC traders: get the effective buy price of an item.
   * desiredItem: trader accepts at 80% of standard TV (cheaper for player).
   */
  static npcBuyPrice(itemId: ItemId, desiredItemId: ItemId | null): number {
    const base = TRADE_VALUES[itemId] ?? 0;
    return itemId === desiredItemId ? Math.round(base * 0.8) : base;
  }

  /**
   * For NPC traders: get the sell price of an item.
   * surplusItem: trader sells at 80% TV (discount for player).
   */
  static npcSellPrice(itemId: ItemId, surplusItemId: ItemId | null): number {
    const base = TRADE_VALUES[itemId] ?? 0;
    return itemId === surplusItemId ? Math.round(base * 0.8) : base;
  }
}
