/**
 * MarketSystem.ts
 *
 * Planet market state management — stock quantities and timed refresh.
 *
 * Each planet carries a MarketState object (generated when the planet is
 * first visited).  Stock depletes as the player buys items and refreshes
 * automatically after `stockRefreshMs` milliseconds (configurable per type).
 *
 * Integration note: MarketState should be stored on PlanetCardData or in a
 * scene-level map keyed by planet ID so it persists across planet card opens
 * within the same session.  Long-term persistence (save/load) is a future task.
 */

import {
  MARKET_CONFIGS,
  TRADE_VALUES,
  MarketType,
  MarketEntry,
  ItemId,
} from '../data/EconomyConfig';

export interface MarketState {
  type: MarketType;
  /** Current stock levels per item ID */
  stock: Map<ItemId, number>;
  /** Timestamp (ms, e.g. Date.now()) of the last stock refresh */
  lastRefreshTime: number;
}

export interface MarketPurchaseResult {
  success: boolean;
  tvCost: number;
  reason?: string;
}

export class MarketSystem {
  /**
   * Create a fresh MarketState with full stock.
   */
  static createMarket(type: MarketType, currentTime: number = Date.now()): MarketState {
    const config = MARKET_CONFIGS[type];
    const stock = new Map<ItemId, number>();
    for (const entry of config.entries) {
      stock.set(entry.itemId, entry.baseStock);
    }
    return { type, stock, lastRefreshTime: currentTime };
  }

  /**
   * Refresh stock if enough time has elapsed since the last refresh.
   * Returns true if a refresh occurred.
   */
  static maybeRefresh(market: MarketState, currentTime: number = Date.now()): boolean {
    const config = MARKET_CONFIGS[market.type];
    if (currentTime - market.lastRefreshTime < config.stockRefreshMs) {
      return false;
    }
    for (const entry of config.entries) {
      market.stock.set(entry.itemId, entry.baseStock);
    }
    market.lastRefreshTime = currentTime;
    return true;
  }

  /**
   * Returns items currently in stock, with their entry config and current
   * stock count, sorted by item ID for stable display ordering.
   */
  static getAvailableItems(
    market: MarketState,
  ): { entry: MarketEntry; currentStock: number }[] {
    const config = MARKET_CONFIGS[market.type];
    return config.entries
      .map(entry => ({ entry, currentStock: market.stock.get(entry.itemId) ?? 0 }))
      .filter(({ currentStock }) => currentStock > 0);
  }

  /**
   * Attempt to purchase `quantity` units of `itemId` from the market.
   * Returns the TV cost on success, or a failure reason.
   *
   * The caller is responsible for deducting the cost from the player's
   * barter offer (via BarterSystem) before calling this method.
   */
  static purchase(
    market: MarketState,
    itemId: ItemId,
    quantity: number = 1,
  ): MarketPurchaseResult {
    const config = MARKET_CONFIGS[market.type];
    const entry = config.entries.find(e => e.itemId === itemId);

    if (!entry) {
      return { success: false, tvCost: 0, reason: `${itemId} is not stocked by this market.` };
    }

    const currentStock = market.stock.get(itemId) ?? 0;
    if (currentStock < quantity) {
      return {
        success: false,
        tvCost: 0,
        reason: `Only ${currentStock} in stock (requested ${quantity}).`,
      };
    }

    const tvCost = Math.round((TRADE_VALUES[itemId] ?? 0) * entry.priceMultiplier) * quantity;
    market.stock.set(itemId, currentStock - quantity);
    return { success: true, tvCost };
  }

  /**
   * TV ask price for a single unit of an item at this market.
   */
  static getPrice(market: MarketState, itemId: ItemId): number {
    const config = MARKET_CONFIGS[market.type];
    const entry = config.entries.find(e => e.itemId === itemId);
    if (!entry) return 0;
    return Math.round((TRADE_VALUES[itemId] ?? 0) * entry.priceMultiplier);
  }

  /**
   * Whether an item at this market requires Tarian Coins (cannot be bartered).
   */
  static requiresTarianCoins(market: MarketState, itemId: ItemId): boolean {
    const config = MARKET_CONFIGS[market.type];
    const entry = config.entries.find(e => e.itemId === itemId);
    return entry?.tarianOnly === true;
  }

  /**
   * Derive the appropriate market type from a planet's type and controlling
   * faction.  Override at will during balancing — this is the only place the
   * mapping lives.
   */
  static getMarketTypeForPlanet(
    planetType: 'rocky' | 'gas-giant' | 'ice' | 'desert',
    factionId?: string | null,
  ): MarketType {
    // Faction overrides (by faction ID)
    if (factionId === 'kryonids') return 'mining_colony';
    if (factionId === 'nubians' || factionId === 'goustaxians') return 'tech_hub';
    if (factionId === 'karnathi' || factionId === 'slee') return 'black_market';

    // Planet type fallback
    switch (planetType) {
      case 'rocky':     return 'mining_colony';
      case 'ice':       return 'mining_colony';
      case 'gas-giant': return 'tech_hub';
      case 'desert':    return 'black_market';
      default:          return 'tech_hub';
    }
  }
}
