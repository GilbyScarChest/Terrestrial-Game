import Phaser from 'phaser';

/**
 * A minimal "target" for a weapon — any object with world-space x/y.
 * Most weapons also read `.active` to drop a dead target, but it's optional.
 */
export interface WeaponTarget {
  x: number;
  y: number;
  active?: boolean;
}

/**
 * Any ship-like object that can own a weapon.
 * Weapons that rotate (e.g. SeekerDrones bays) also need `.rotation`.
 */
export interface WeaponOwner {
  x: number;
  y: number;
  rotation?: number;
  active?: boolean;
}

export interface RGB { r: number; g: number; b: number; }

/**
 * Common interface every weapon implements. Callers may additionally listen
 * to `weapon.events` for weapon-specific damage events (e.g. 'detonate',
 * 'explosion', 'hit', 'boltHit', 'fragHit', 'pull', 'tether', 'anchored', etc.)
 */
export interface IWeapon {
  /** Human-readable name. */
  readonly name: string;
  /** Internal weapon type id (matches the script file name). */
  readonly type: string;
  /** Effective max engagement range for AI targeting decisions. */
  readonly range: number;
  /** Ms between firings (AI will wait this long between calling fire()). */
  readonly cooldown: number;
  /** Phaser event emitter — weapon-specific events are published here. */
  readonly events: Phaser.Events.EventEmitter;

  /** Begin firing at a target. Behaviour depends on the weapon. */
  fire(target: WeaponTarget): void;
  /** Must be called every frame from the scene's update loop. */
  update(delta: number): void;
  /** True while the weapon is busy (firing, projectile in flight, etc.). */
  readonly isActive: boolean;
  /** Free all resources. */
  destroy(): void;
}
