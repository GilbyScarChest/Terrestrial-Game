import Phaser from 'phaser';
import HexShield from './HexShield';
import {
  WeaponTypeId,
  WeaponMeta,
  WEAPON_METADATA,
  createWeapon,
} from './WeaponRegistry';

export interface DamageTarget {
  x: number;
  y: number;
  shields?: number;
  hull?: number;
  active?: boolean;
  /** Reference to a hex shield, if the target has one. */
  hexShield?: HexShield | null;
  /**
   * Called by the weapon system to inflict damage.
   * If omitted, the system falls back to mutating `shields` / `hull` directly.
   */
  takeDamage?: (amount: number, sourceX?: number, sourceY?: number) => void;
}

export interface WeaponSlotConfig {
  type: WeaponTypeId;
  /** Optional config overrides applied on top of WEAPON_METADATA[type].defaults */
  config?: Record<string, any>;
  /** Base damage multiplier (e.g. faction weapons-rating / 5). Defaults to 1. */
  damageMultiplier?: number;
  /** Range multiplier (e.g. faction weaponRange). Defaults to 1. */
  rangeMultiplier?: number;
  /** Cooldown multiplier (faction weaponRechargeRate). Defaults to 1. */
  cooldownMultiplier?: number;
}

/**
 * Per-weapon runtime record kept by ShipWeaponSystem.
 * Holds the weapon instance plus cooldown/firing state.
 */
export interface WeaponSlot {
  meta: WeaponMeta;
  instance: any;
  damageMultiplier: number;
  rangeMultiplier: number;
  range: number;          // meta.range * rangeMultiplier
  cooldown: number;       // ms; derived from meta.cooldown * cooldownMultiplier
  cooldownRemaining: number;
  isFiring: boolean;
  firingDuration: number;
  currentTarget: DamageTarget | null;
  /** Potential targets list (updated each frame by the owner). */
  enemyList: DamageTarget[];
}

/**
 * Attached to a Ship. Manages its primary + secondary weapons, HexShield,
 * and the damage event wiring between weapons and targets.
 */
export class ShipWeaponSystem {
  public scene: Phaser.Scene;
  public owner: any;
  public primary: WeaponSlot | null = null;
  public secondary: WeaponSlot | null = null;
  public hexShield: HexShield | null = null;

  /** Updated each frame by the ship — potential damage targets for this weapon. */
  public enemyList: DamageTarget[] = [];

  constructor(scene: Phaser.Scene, owner: any) {
    this.scene = scene;
    this.owner = owner;
  }

  // ---------------------------------------------------------------------------
  // Setup
  // ---------------------------------------------------------------------------

  public setPrimary(cfg: WeaponSlotConfig): void {
    this.primary?.instance?.destroy?.();
    this.primary = this.buildSlot(cfg);
  }

  public setSecondary(cfg: WeaponSlotConfig | null): void {
    this.secondary?.instance?.destroy?.();
    this.secondary = cfg ? this.buildSlot(cfg) : null;
  }

  public setHexShield(radius: number, config: Record<string, any> = {}): void {
    this.hexShield?.destroy();
    this.hexShield = new HexShield(this.scene, this.owner, { shieldRadius: radius, ...config });
  }

  private buildSlot(cfg: WeaponSlotConfig): WeaponSlot {
    const meta = WEAPON_METADATA[cfg.type];
    const damageMultiplier = cfg.damageMultiplier ?? 1;
    const rangeMultiplier  = cfg.rangeMultiplier ?? 1;
    const cooldownMultiplier = cfg.cooldownMultiplier ?? 1;
    const range = meta.range * rangeMultiplier;
    const cooldown = meta.cooldown * cooldownMultiplier;

    const instance = createWeapon(cfg.type, this.scene, this.owner, cfg.config ?? {});
    const slot: WeaponSlot = {
      meta,
      instance,
      damageMultiplier,
      rangeMultiplier,
      range,
      cooldown,
      cooldownRemaining: 0,
      isFiring: false,
      firingDuration: 0,
      currentTarget: null,
      enemyList: this.enemyList,
    };

    this.wireEvents(slot);
    return slot;
  }

  private wireEvents(slot: WeaponSlot): void {
    const w = slot.instance;
    const events = w.events as Phaser.Events.EventEmitter | undefined;
    if (!events) return;

    const baseDmg = () => slot.meta.baseDamage * slot.damageMultiplier;

    switch (slot.meta.damageModel) {
      case 'detonate':
        events.on('detonate', (payload: { x: number; y: number; radius: number }) => {
          this.applyAreaDamage(payload.x, payload.y, payload.radius, baseDmg());
        });
        break;
      case 'explosion':
        events.on('explosion', (payload: { x: number; y: number; radius: number }) => {
          this.applyAreaDamage(payload.x, payload.y, payload.radius, baseDmg());
        });
        break;
      case 'hit':
        events.on('hit', (payload: any) => {
          const enemy: DamageTarget | undefined = payload?.enemy;
          if (!enemy) return;
          let dmg = baseDmg();
          // SpreadFan scales by alpha * (1 - spreadFrac * 0.5)
          if (payload.alpha !== undefined && payload.spreadFrac !== undefined) {
            dmg *= payload.alpha * (1 - payload.spreadFrac * 0.5);
          }
          // RicochetBolt gives +25% per bounce
          if (payload.bounces !== undefined) {
            dmg *= 1 + payload.bounces * 0.25;
          }
          this.applyDamageToTarget(enemy, dmg, this.owner.x, this.owner.y);
        });
        break;
      case 'boltHit':
        events.on('boltHit', (payload: any) => {
          const enemy: DamageTarget | undefined = payload?.enemy;
          if (!enemy) return;
          const count = w.boltCount ?? 7;
          const center = (count - 1) / 2;
          const bonus = payload.boltIndex !== undefined
            ? 1 - Math.abs(payload.boltIndex - center) / center * 0.3
            : 1;
          this.applyDamageToTarget(enemy, baseDmg() * bonus, this.owner.x, this.owner.y);
        });
        break;
      case 'droneHit':
        events.on('droneHit', (payload: any) => {
          const enemy: DamageTarget | undefined = payload?.enemy;
          if (!enemy) return;
          this.applyDamageToTarget(enemy, baseDmg(), this.owner.x, this.owner.y);
        });
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // AI-facing API
  // ---------------------------------------------------------------------------

  /** Returns true if this slot's weapon is ready to fire. */
  public canFire(slot: WeaponSlot | null): boolean {
    return !!slot && slot.cooldownRemaining <= 0 && !slot.isFiring;
  }

  public fire(slot: WeaponSlot | null, target: DamageTarget): boolean {
    if (!slot || !this.canFire(slot)) return false;
    slot.instance.fire(target);
    slot.isFiring = true;
    slot.firingDuration = 0;
    slot.currentTarget = target;
    slot.cooldownRemaining = slot.cooldown;
    return true;
  }

  public firePrimary(target: DamageTarget): boolean {
    return this.fire(this.primary, target);
  }

  public fireSecondary(target: DamageTarget): boolean {
    return this.fire(this.secondary, target);
  }

  /** Cancel any active fire and reset recharge. */
  public stopAll(): void {
    if (this.primary)   this.cancelSlot(this.primary);
    if (this.secondary) this.cancelSlot(this.secondary);
  }

  private cancelSlot(slot: WeaponSlot): void {
    if (slot.instance.stop) slot.instance.stop();
    slot.isFiring = false;
    slot.currentTarget = null;
  }

  // ---------------------------------------------------------------------------
  // Per-frame update
  // ---------------------------------------------------------------------------

  public update(delta: number): void {
    // Update enemy list on slots (so event handlers can read it if needed)
    if (this.primary)   this.primary.enemyList   = this.enemyList;
    if (this.secondary) this.secondary.enemyList = this.enemyList;

    this.updateSlot(this.primary, delta);
    this.updateSlot(this.secondary, delta);
    this.hexShield?.update(delta);
  }

  private updateSlot(slot: WeaponSlot | null, delta: number): void {
    if (!slot) return;

    slot.instance.update(delta);

    // Advance cooldown timer
    if (slot.cooldownRemaining > 0) {
      slot.cooldownRemaining = Math.max(0, slot.cooldownRemaining - delta);
    }

    if (!slot.isFiring) return;

    slot.firingDuration += delta;

    // Per-frame damage for beam-style weapons
    if (slot.meta.damageModel === 'beam' && slot.currentTarget) {
      const dps = slot.meta.baseDamage * slot.damageMultiplier;
      const dmg = (dps * delta) / 1000;
      this.applyDamageToTarget(slot.currentTarget, dmg, this.owner.x, this.owner.y);
    }

    // Per-frame DOT for beams that need getHitTargets (ThreeBeamSpray)
    if (slot.meta.damageModel === 'dot' && slot.instance.getHitTargets) {
      const dps = slot.meta.baseDamage * slot.damageMultiplier;
      const dmgThisFrame = (dps * delta) / 1000;
      const hits: DamageTarget[] = slot.instance.getHitTargets(this.enemyList) ?? [];
      for (const e of hits) {
        this.applyDamageToTarget(e, dmgThisFrame, this.owner.x, this.owner.y);
        slot.instance.spawnHitSparks?.(e.x, e.y);
      }
    }

    // SpreadFan: checkHits() each frame, applies damage via 'hit' event
    if (slot.meta.damageModel === 'hit' && slot.instance.checkHits) {
      slot.instance.checkHits(this.enemyList);
    }

    // GravityWell: applyPull() each frame, emits 'pull' events
    if (slot.meta.damageModel === 'pull' && slot.instance.applyPull) {
      const pulls = slot.instance.applyPull(this.enemyList) ?? [];
      const dps = slot.meta.baseDamage * slot.damageMultiplier;
      const dmgThisFrame = (dps * delta) / 1000;
      for (const p of pulls) {
        if (!p.enemy) continue;
        this.applyDamageToTarget(p.enemy, dmgThisFrame, this.owner.x, this.owner.y);
        // Apply pull force if target exposes a velocity object
        const body = (p.enemy as any).body as Phaser.Physics.Arcade.Body | undefined;
        if (body && typeof p.dx === 'number' && typeof p.dy === 'number') {
          body.velocity.x += p.dx * 60;   // dx is per-frame impulse; scale to px/s
          body.velocity.y += p.dy * 60;
        }
      }
    }

    // TetherMine: checkTethers() each frame, drains shields of tethered enemies
    if (slot.meta.damageModel === 'tether' && slot.instance.checkTethers) {
      const tethered: DamageTarget[] = slot.instance.checkTethers(this.enemyList) ?? [];
      const dps = slot.meta.baseDamage * slot.damageMultiplier;
      const dmgThisFrame = (dps * delta) / 1000;
      for (const e of tethered) {
        this.applyDamageToTarget(e, dmgThisFrame, this.owner.x, this.owner.y);
      }
      // The mine needs to know which enemy to drift toward
      slot.instance._nearestEnemyRef = tethered[0] ?? null;
    }

    // GravityAnchor: applyTether per-frame for anchored enemies
    if (slot.meta.damageModel === 'anchored' && slot.instance.isAnchored) {
      for (const e of this.enemyList) {
        if (!slot.instance.isAnchored(e)) continue;
        const body = (e as any).body as Phaser.Physics.Arcade.Body | undefined;
        if (body) {
          const pull = slot.instance.applyTether(e, { x: body.velocity.x, y: body.velocity.y });
          if (pull) {
            body.velocity.x += pull.dvx;
            body.velocity.y += pull.dvy;
            const damping = slot.instance.damping ?? 0.92;
            body.velocity.x *= damping;
            body.velocity.y *= damping;
            const max = slot.instance.maxEnemySpeed ?? 60;
            const spd = Math.hypot(body.velocity.x, body.velocity.y);
            if (spd > max) {
              body.velocity.x = (body.velocity.x / spd) * max;
              body.velocity.y = (body.velocity.y / spd) * max;
            }
          }
        }
        slot.instance.drawTetherEffect?.(e.x, e.y);
      }
    }

    // Drop target if it's dead or gone
    if (slot.currentTarget && !slot.currentTarget.active) {
      this.cancelSlot(slot);
      return;
    }

    // End of volley for beam weapons that don't stop themselves — done when
    // the instance reports no longer active, or after its beamDuration.
    const instActive = slot.instance._active ?? slot.instance._exploding ?? slot.instance._missile;
    const stillBusy = !!instActive;
    if (!stillBusy) {
      slot.isFiring = false;
      slot.currentTarget = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Damage plumbing
  // ---------------------------------------------------------------------------

  /** Apply damage to one target — uses its takeDamage if available. */
  public applyDamageToTarget(
    target: DamageTarget,
    amount: number,
    sourceX?: number,
    sourceY?: number,
  ): void {
    if (!target || !target.active || amount <= 0) return;

    // Shield ripple is driven by each ship's takeDamage / takeDamageFromDirection
    // (avoids double flashes and respects player shieldsActive).

    const hasShields = (target.shields ?? 0) > 0;
    if (target.takeDamage) {
      target.takeDamage(amount, sourceX, sourceY);
    } else {
      // Fallback: direct mutation of shields/hull
      if (hasShields) {
        target.shields = Math.max(0, (target.shields ?? 0) - amount);
      } else {
        target.hull = Math.max(0, (target.hull ?? 0) - amount);
      }
    }
  }

  /** Apply radial damage to all enemies within `radius` of (x,y). */
  public applyAreaDamage(x: number, y: number, radius: number, peakDamage: number): void {
    for (const e of this.enemyList) {
      if (!e.active) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const d  = Math.hypot(dx, dy);
      if (d > radius) continue;
      const falloff = 1 - d / radius;
      this.applyDamageToTarget(e, peakDamage * falloff, x, y);
    }
  }

  // ---------------------------------------------------------------------------
  // Cleanup
  // ---------------------------------------------------------------------------

  public destroy(): void {
    this.primary?.instance?.destroy?.();
    this.secondary?.instance?.destroy?.();
    this.hexShield?.destroy();
    this.primary = null;
    this.secondary = null;
    this.hexShield = null;
  }
}
