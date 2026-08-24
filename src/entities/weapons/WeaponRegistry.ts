import Phaser from 'phaser';
import PhaserWeapon from './PhaserWeapon';
import HomingMissile from './HomingMissile';
import ThreeBoltBurst from './ThreeBoltBurst';
import ThreeBeamSpray from './ThreeBeamSpray';
import SpreadFan from './SpreadFan';
import ClusterBomb from './ClusterBomb';
import RicochetBolt from './RicochetBolt';
import Volley from './Volley';
import GravityWell from './GravityWell';
import TetherMine from './TetherMine';
import SeekerDrones from './SeekerDrones';
import GravityAnchor from './GravityAnchor';

/**
 * All weapon type ids — match the script file names in Weapon_Scripts/.
 */
export type WeaponTypeId =
  | 'PhaserWeapon'
  | 'HomingMissile'
  | 'ThreeBoltBurst'
  | 'ThreeBeamSpray'
  | 'SpreadFan'
  | 'ClusterBomb'
  | 'RicochetBolt'
  | 'Volley'
  | 'GravityWell'
  | 'TetherMine'
  | 'SeekerDrones'
  | 'GravityAnchor';

/**
 * How a weapon delivers damage — drives the ShipWeaponSystem wiring.
 *
 *   beam      : continuous beam, apply DPS every frame while firing
 *   dot       : each frame, call getHitTargets()/checkHits() for DOT damage
 *   detonate  : listen for 'detonate' event (single area explosion)
 *   explosion : listen for 'explosion' events (multiple area blasts)
 *   hit       : listen for 'hit' event with a direct target
 *   boltHit   : listen for 'boltHit' with boltIndex (Volley)
 *   droneHit  : listen for 'droneHit' with { enemy } (SeekerDrones)
 *   pull      : gravity force effect (GravityWell)
 *   tether    : per-frame shield drain (TetherMine)
 *   anchored  : tether physics hookup (GravityAnchor)
 */
export type DamageModel =
  | 'beam'
  | 'dot'
  | 'detonate'
  | 'explosion'
  | 'hit'
  | 'boltHit'
  | 'droneHit'
  | 'pull'
  | 'tether'
  | 'anchored';

export interface WeaponMeta {
  /** Internal id — matches WeaponTypeId / script filename. */
  type: WeaponTypeId;
  /** Human-readable name for UI / logs. */
  name: string;
  /** How the weapon inflicts damage (see DamageModel). */
  damageModel: DamageModel;
  /** Base range (px) for AI engagement and projectile culling. */
  range: number;
  /** Ms between firings. */
  cooldown: number;
  /** Base damage amount — interpreted per damageModel. */
  baseDamage: number;
  /** Default config overrides to pass to the weapon constructor. */
  defaults?: Record<string, any>;
  /** Extra events to listen to (for weapons with multiple damage events). */
  extraEvents?: Array<{ event: string; damageMultiplier?: number }>;
}

// -----------------------------------------------------------------------------
// Per-weapon metadata — sourced from the script defaults + assignment doc.
// -----------------------------------------------------------------------------

export const WEAPON_METADATA: Record<WeaponTypeId, WeaponMeta> = {
  PhaserWeapon: {
    type: 'PhaserWeapon',
    name: 'Phaser Cannon',
    damageModel: 'beam',
    range: 200,
    cooldown: 2500,
    baseDamage: 2, // 2 DPS
    defaults: {
      beamDuration: 1500,
      idleDuration: 1000,
      muzzleOffset: 18,
    },
  },
  HomingMissile: {
    type: 'HomingMissile',
    name: 'Homing Missile',
    damageModel: 'detonate',
    range: 500,
    cooldown: 3000,
    baseDamage: 35,
    defaults: {
      explosionRadius: 50,
      timeoutFrames: 320,
      hitRadius: 18,
    },
  },
  ThreeBoltBurst: {
    type: 'ThreeBoltBurst',
    name: 'Three-Bolt Burst',
    damageModel: 'hit',
    range: 500,
    cooldown: 1500,
    baseDamage: 8,
    defaults: { boltMaxDist: 500, boltInterval: 90 },
  },
  ThreeBeamSpray: {
    type: 'ThreeBeamSpray',
    name: 'Three-Beam Spray',
    damageModel: 'dot',
    range: 260,
    cooldown: 2500,
    baseDamage: 5, // 5 DPS per beam
    defaults: { beamLength: 260, beamDuration: 1800 },
  },
  SpreadFan: {
    type: 'SpreadFan',
    name: 'Spread Fan',
    damageModel: 'hit', // emits 'hit' event; per-frame via checkHits
    range: 320,
    cooldown: 2200,
    baseDamage: 40,
    defaults: { fanDuration: 1400, spreadAngle: 60 * Math.PI / 180 },
  },
  ClusterBomb: {
    type: 'ClusterBomb',
    name: 'Cluster Bomb',
    damageModel: 'explosion',
    range: 420,
    cooldown: 2800,
    baseDamage: 25,
    defaults: { subCount: 6, spreadRadius: 60, fuseTime: 40 },
  },
  RicochetBolt: {
    type: 'RicochetBolt',
    name: 'Ricochet Bolt',
    damageModel: 'hit',
    range: 600,
    cooldown: 1600,
    baseDamage: 15,
    defaults: { maxBounces: 3, boltSpeed: 8, maxLife: 360 },
  },
  Volley: {
    type: 'Volley',
    name: 'Broadside Volley',
    damageModel: 'boltHit',
    range: 340,
    cooldown: 3200,
    baseDamage: 10,
    defaults: { boltCount: 7, boltMaxDist: 340 },
  },
  GravityWell: {
    type: 'GravityWell',
    name: 'Gravity Well',
    damageModel: 'pull',
    range: 500,
    cooldown: 8000,
    baseDamage: 3, // passive DPS inside the well
    defaults: { wellDuration: 6000, wellRadius: 180 },
  },
  TetherMine: {
    type: 'TetherMine',
    name: 'Tether Mine',
    damageModel: 'tether',
    range: 420,
    cooldown: 8000,
    baseDamage: 6, // shield drain per second
    defaults: { mineLifetime: 10000, tetherRadius: 180 },
  },
  SeekerDrones: {
    type: 'SeekerDrones',
    name: 'Seeker Drones',
    damageModel: 'droneHit',
    range: 600,
    cooldown: 9000,
    baseDamage: 18,
    defaults: { droneCount: 3, droneLife: 320, droneSpeed: 3 },
  },
  GravityAnchor: {
    type: 'GravityAnchor',
    name: 'Gravity Anchor',
    damageModel: 'anchored',
    range: 480,
    cooldown: 10000,
    baseDamage: 0, // effect is suppression, not damage
    defaults: { tetherLife: 5000 },
  },
};

// -----------------------------------------------------------------------------
// Faction → weapon loadout mapping (see NPC_Weapon_Assignments.md)
// -----------------------------------------------------------------------------

export interface FactionWeaponLoadout {
  primary: WeaponTypeId;
  secondary?: WeaponTypeId;
}

/**
 * Faction id → standard and ship02-variant weapon loadouts.
 * Keys lowercased to match FactionManager ids.
 */
export const FACTION_WEAPONS: Record<string, {
  standard: FactionWeaponLoadout;
  ship02?: FactionWeaponLoadout;
}> = {
  // Player — used when creating default PlayerShip weapons
  player: {
    standard: { primary: 'PhaserWeapon', secondary: 'HomingMissile' },
  },
  bothashans: {
    standard: { primary: 'PhaserWeapon' },
  },
  goustaxians: {
    standard: { primary: 'ClusterBomb', secondary: 'GravityWell' },
  },
  karnathi: {
    standard: { primary: 'RicochetBolt' },
    ship02:   { primary: 'ThreeBeamSpray', secondary: 'TetherMine' },
  },
  kryonids: {
    standard: { primary: 'ThreeBeamSpray' },
  },
  nubians: {
    standard: { primary: 'ThreeBoltBurst' },
  },
  nubians2: {
    standard: { primary: 'ThreeBoltBurst' },
  },
  okaffi: {
    standard: { primary: 'ThreeBoltBurst' },
  },
  slee: {
    standard: { primary: 'PhaserWeapon', secondary: 'SeekerDrones' },
  },
  sythene: {
    standard: { primary: 'ThreeBoltBurst' },
  },
  velyth: {
    standard: { primary: 'SpreadFan' },
    ship02:   { primary: 'SpreadFan', secondary: 'GravityAnchor' },
  },
  vessians: {
    standard: { primary: 'Volley', secondary: 'HomingMissile' },
  },
};

/** Get the correct loadout for a faction, respecting ship02 variant. */
export function getFactionLoadout(
  factionId: string,
  isShip02Variant: boolean,
): FactionWeaponLoadout | null {
  const entry = FACTION_WEAPONS[factionId];
  if (!entry) return null;
  if (isShip02Variant && entry.ship02) return entry.ship02;
  return entry.standard;
}

// -----------------------------------------------------------------------------
// Factory — construct a weapon instance from type id.
// -----------------------------------------------------------------------------

const WEAPON_CTORS: Record<WeaponTypeId, any> = {
  PhaserWeapon,
  HomingMissile,
  ThreeBoltBurst,
  ThreeBeamSpray,
  SpreadFan,
  ClusterBomb,
  RicochetBolt,
  Volley,
  GravityWell,
  TetherMine,
  SeekerDrones,
  GravityAnchor,
};

/**
 * Create a new weapon instance of the given type.
 *
 * @param type    weapon type id
 * @param scene   the Phaser scene
 * @param owner   the ship object (must have x, y)
 * @param config  config overrides merged over weapon metadata defaults
 * @returns       the weapon instance (typed as any — weapon APIs vary)
 */
export function createWeapon(
  type: WeaponTypeId,
  scene: Phaser.Scene,
  owner: any,
  config: Record<string, any> = {},
): any {
  const Ctor = WEAPON_CTORS[type];
  if (!Ctor) throw new Error(`Unknown weapon type: ${type}`);
  const defaults = WEAPON_METADATA[type].defaults ?? {};
  return new Ctor(scene, owner, { ...defaults, ...config });
}

/** Convenience lookup — may return undefined for unknown ids. */
export function getWeaponMeta(type: WeaponTypeId): WeaponMeta {
  return WEAPON_METADATA[type];
}
