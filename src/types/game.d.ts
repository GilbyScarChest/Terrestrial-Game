// Core Game Types


export interface StarSystem {
  id: string;
  name: string;
  position: { x: number; y: number };
  type: 'red-dwarf' | 'yellow-star' | 'blue-giant' | 'white-dwarf';
  discovered: boolean;
  visited: boolean;
  systemData?: SystemData;
  controllingFactionId: string | null;
  adjacentSystemIds: string[];
}

export interface SystemData {
  seed: number;
  planets: Planet[];
  asteroids: Asteroid[];
  npcs: NPCShipData[];
  nebulas: Nebula[];
  shipwrecks: Shipwreck[];
}

export interface NebulaCloudLayer {
  offsetX: number;
  offsetY: number;
  radiusX: number;
  radiusY: number;
  rotation: number;
  alpha: number;
}

export interface Nebula {
  id: string;
  x: number;
  y: number;
  radiusX: number;  // half-width of the nebula ellipse
  radiusY: number;  // half-height of the nebula ellipse
  rotation: number; // overall rotation in radians
  color: number;    // primary hex color
  layers: NebulaCloudLayer[];
}

export interface Planet {
  id: string;
  name: string;
  position: { x: number; y: number };
  radius: number;
  color: number;
  orbitRadius: number;
  orbitSpeed: number;
  type: 'rocky' | 'gas-giant' | 'ice' | 'desert';
  mass: number; // Gravitational mass for orbital mechanics
  cardData?: PlanetCardData;
}

export interface Asteroid {
  id: string;
  position: { x: number; y: number };
  radius: number;
  resourceType: ResourceType | 'empty';
  resourceAmount: number;
  health: number;
  maxHealth: number;
}

export interface NPCShipData {
  id: string;
  factionId: string;
  position: { x: number; y: number };
  velocity?: { x: number; y: number };
  rotation?: number;
  health?: number;
  shields?: number;
  goal?: NPCGoal;
  behaviorState?: 'patrol' | 'pursue' | 'attack' | 'navigating' | 'idle_at_poi' | 'mining';
}

export interface NPCGoal {
  type: 'mining' | 'exploration' | 'patrol' | 'trade' | 'hunt';
  target: string;
  priority: number;
  progress: number;
}

export interface NPCShipStats {
  weapons: number;              // 0-10 rating (10 = 4 dmg/s at base formula)
  shields: number;              // 0-10 rating (5 = player baseline)
  speed: number;                // 0-10 rating (5 = player baseline)
  weaponRange?: number;         // Multiplier vs base 200 units (default 1.0)
  weaponRechargeRate?: number;  // Multiplier on 2000ms base recharge (default 1.0; higher = slower recharge)
}

export interface Faction {
  id: string;
  name: string;
  color: string;
  relationshipWithPlayer: number; // -100 to +100
  traits: FactionTraits;
  homeworld?: string;
  economy?: string;
  shipStats?: NPCShipStats;
  actionPriorities?: {
    mining: number;
    trade: number;
    exploration: number;
    attack: number;
  };
}

export interface FactionTraits {
  aggressiveness: number; // 0-10
  tradeFocus: number; // 0-10
  expansionist: number; // 0-10
  technology: number; // 0-10
}

export interface ShipStatus {
  hull: number;
  shields: number;
  fuel: number;
  speed: number;
}

export interface GameState {
  currentSystemId: string | null;
  playerPosition: { x: number; y: number };
  galaxyDiscovered: boolean;
  visitedSystems: Set<string>;
}

/** Raw mineable resources (asteroid drops) */
export type ResourceType =
  | 'hydrogen'
  | 'iron'
  | 'copper'
  | 'titanium'
  | 'carbon'
  | 'gold'
  | 'kelesium';

/** Items from shipwrecks, markets, or crafting (also used as crafting ingredients) */
export type SalvageType =
  | 'hull_plating'
  | 'medical_supplies'
  | 'ship_components'
  | 'weapons_parts'
  | 'power_cell'
  | 'tarian_coins'
  | 'starship_fuel';

/** High-tier craft-only items (never drop from shipwrecks) */
export type CraftedItemType =
  | 'weapons_array'
  | 'shield_array'
  | 'warp_fuel'
  | 'quantum_generator';

/** Weapon projectiles — stored in the Armory, not the Cargo Bay */
export type ProjectileType = 'torpedo';

export type ItemType = ResourceType | SalvageType | CraftedItemType | ProjectileType;

export interface Shipwreck {
  id: string;
  position: { x: number; y: number };
  rotation: number; // radians, for varied visual orientation
  looted: boolean;
  loot: Array<{ type: ItemType; quantity: number }>;
}

export interface InventoryItem {
  resourceType: ItemType;
  quantity: number;
}

export interface CargoSlot {
  item: InventoryItem | null;
}

export interface WeaponSlot {
  weapon: Weapon | null;
}

export interface Weapon {
  name: string;
  type: 'phaser' | 'laser' | 'missile' | 'torpedo';
  damage: number; // Damage per second
  volleyDuration: number; // Duration of firing volley in ms
  rechargeDuration: number; // Time to recharge in ms
  currentRecharge: number; // Current recharge progress in ms
}

export interface ShieldDamageZone {
  angle: number; // Angle in radians (0 = top, increases clockwise)
  damage: number; // 0 = healthy, 100 = destroyed
}

/**
 * Shared context passed from StarSystemScene to each NPCShip so NPCs can
 * navigate to meaningful points of interest (POIs) in the system.
 *
 * claimedTargets maps a POI id → npcId.  Before moving to a target an NPC
 * checks whether another NPC has already claimed it, so factions spread out
 * rather than all going to the same place.
 */
/** Minimal ship identity/position used by NPCs to sense nearby vessels without creating circular imports. */
export interface NPCShipRef {
  readonly x: number;
  readonly y: number;
  readonly factionId: string;
  readonly npcId: string;
  readonly isRaider: boolean;
  readonly isCloaked: boolean;
  /** Exposed so NPC ally-assist logic can tell whether a nearby ship is actively in combat. */
  getBehaviorState(): 'patrol' | 'pursue' | 'attack' | 'navigating' | 'idle_at_poi' | 'mining';
}

export interface NPCSystemContext {
  asteroids:      Asteroid[];
  planets:        Planet[];
  nebulas:        Nebula[];
  shipwrecks:     Shipwreck[];
  claimedTargets: Map<string, string>; // poiId → npcId
  /** Live reference to all active NPC ships — positions update automatically each frame. */
  otherShips:     NPCShipRef[];
  /** The faction that controls this star system, or null for neutral systems. */
  controllingFactionId: string | null;
}

// ── Planet Card Feature Types ─────────────────────────────────────────────────

export type MissionType =
  | 'resource_gather'
  | 'crew_combat'
  | 'escort'
  | 'investigation'
  | 'craft_and_deliver'
  | 'favor'
  | 'story';

export type MissionStatus = 'available' | 'active' | 'completed' | 'failed';

export interface MissionReward {
  coins?: number;
  resources?: { resourceId: string; quantity: number }[];
  items?: string[];
}

export interface Mission {
  id: string;
  title: string;
  description: string;
  shortDescription: string;
  type: MissionType;
  difficulty: 1 | 2 | 3 | 4 | 5;
  status: MissionStatus;
  originPlanetId: string;
  reward: MissionReward;
}

export type CrewRole =
  | 'pilot'
  | 'engineer'
  | 'tactical'
  | 'medic'
  | 'communications'
  | 'soldier'
  | 'scientist';

export interface CrewMember {
  id: string;
  name: string;
  role: CrewRole;
  stats: {
    piloting: number;
    combat: number;
    engineering: number;
    medicine: number;
    navigation: number;
  };
  rank: number;
  experience: number;
  hireCost: { coins: number };
  backstory?: string;
  trait?: string;
}

export type CrewRank =
  | 'Commander'
  | 'Lt. Commander'
  | 'Lieutenant'
  | 'Ensign'
  | 'Crewman 1st Class'
  | 'Crewman';

export type ShipCrewSpecialty =
  | 'Engineer'
  | 'Scientist'
  | 'Pilot'
  | 'Soldier'
  | 'Gunner'
  | 'Linguist'
  | 'Medic'
  | 'Doctor';

export type SeniorStaffPosition =
  | 'Navigator'
  | 'Pilot'
  | 'Science Officer'
  | 'Comms Officer'
  | 'Tactical Officer'
  | 'First Officer'
  | 'Chief Medical Officer'
  | 'Chief Engineer'
  | 'Transporter Chief';

export type CrewStatus = 'active' | 'deceased';

export interface ShipCrewMember {
  id: string;
  name: string;
  specialty: ShipCrewSpecialty;
  rank: CrewRank;
  status: CrewStatus;
  assignedPosition?: SeniorStaffPosition;
  diedAt?: string;
  /** Stats copied from CrewMember at hire time. Absent for auto-generated crew. */
  stats?: {
    piloting:    number;
    combat:      number;
    engineering: number;
    medicine:    number;
    navigation:  number;
  };
}

export type SeniorStaffAssignments = Partial<Record<SeniorStaffPosition, string>>;

export type MerchantServiceType =
  | 'hull_repair'
  | 'stat_upgrade'
  | 'item_trade'
  | 'crew_training'
  | 'intel'
  | 'custom';

export interface FeaturedMerchant {
  id: string;
  name: string;
  title: string;
  pitchText: string;
  service: {
    type: MerchantServiceType;
    description: string;
    effect: { stat?: string; amount?: number; percentRepair?: number };
  };
  cost: { type: 'currency' | 'favor'; coins?: number };
}

export interface ShopItem {
  id: string;
  name: string;
  description: string;
  price: { coins: number };
  quantity: number;
}

export interface NewsArticle {
  id: string;
  headline: string;
  snippet: string;
  fullText: string;
}

export interface PlanetCardData {
  factionId: string | null;
  factionName: string | null;
  isSafe: boolean;
  threat: 'Safe' | 'Contested' | 'Hostile';
  /** Market type drives the right-panel barter economy */
  marketType: 'mining_colony' | 'tech_hub' | 'black_market';
  missions: Mission[];
  crewForHire: CrewMember[];
  featuredMerchant: FeaturedMerchant | null;
  news: NewsArticle[];
}
