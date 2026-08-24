import Phaser from 'phaser';
import { INERTIAL_DAMPING, Ship, UPGRADED_ENGINE_TUNE } from './Ship';
import { CargoSlot, ItemType, ProjectileType, WeaponSlot, ShieldDamageZone } from '../types/game';
import { PROJECTILE_TYPES } from '../data/EconomyConfig';
import PhaserWeapon from './weapons/PhaserWeapon';
import HomingMissile from './weapons/HomingMissile';
import HexShield from './weapons/HexShield';

/**
 * Player Ship - Human Faction
 * 
 * Comparative Stats (Rating / Actual Values):
 * Race: Humans
 * Weapons: 6/10 (2 damage/sec)
 * Shields: 6/10 (100 shields, recharges when deactivated)
 * Speed: 5/10 (375 max speed)
 * Hull: 25 (low but protected by shields)
 * 
 * vs. Sythene (Aggressive):
 * Weapons: 10/10 (4 damage/sec) - 2x player
 * Shields: 2/10 (40 shields) - Very weak
 * Speed: 7/10 (525 max speed) - 40% faster
 * Hull: 40 - Weak but faster
 * 
 * Strategy: Player has better shields and balanced stats. Sythene are glass cannons.
 * Note: Weapons stop firing immediately when target leaves range (200 units).
 *
 * Movement: see `UPGRADED_ENGINE_TUNE` / `INERTIAL_DAMPING` in `Ship.ts` for a
 * future pre-upgrade run.
 */
export class PlayerShip extends Ship {
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private wasd!: {
    W: Phaser.Input.Keyboard.Key;
    A: Phaser.Input.Keyboard.Key;
    S: Phaser.Input.Keyboard.Key;
    D: Phaser.Input.Keyboard.Key;
  };
  // Autopilot system
  public isAutopilotEnabled: boolean = false;
  private autopilotTarget: { x: number; y: number } | null = null;
  private autopilotThreshold: number = 5; // Distance threshold to consider "arrived" (5 units = center of reticle)

  // Comms freeze — ship settles to a stop and turns toward an NPC during dialogue
  public isCommsFrozen: boolean = false;
  public isSettlingForComms: boolean = false;
  private commsSettleTargetAngle: number = 0;
  
  // Inventory system
  public inventory: CargoSlot[] = [];
  public maxCargoSlots: number = 8; // 2x4 grid; can be expanded up to 20

  // Armory — weapon projectiles only (3 slots, vertical column)
  public armory: CargoSlot[] = [{ item: null }, { item: null }, { item: null }];

  // Stackable upgrade multipliers (each use of the corresponding crafted item adds the listed %)
  public weaponRangeMultiplier: number = 1.0;   // +2% per Weapons Array used
  public shieldPowerMultiplier: number = 1.0;   // +2% per Shield Array used
  public shieldRechargeMultiplier: number = 1.0; // +2% per Quantum Generator used

  // Crew passive multipliers — recomputed by StarSystemScene whenever the roster changes
  public crewWeaponMultiplier: number = 1.0;         // from hired crew combat stats
  public crewShieldRechargeMultiplier: number = 1.0; // from hired crew engineering stats
  public crewSpeedMultiplier: number = 1.0;          // from hired crew piloting stats
  
  // Weapon system
  public weaponSlots: WeaponSlot[] = [];
  private readonly maxWeaponSlots: number = 3;
  public weaponsActive: boolean = false;
  public activeWeaponSlot: number = 0; // Which weapon slot is currently selected (0=phaser, 1=torpedo)
  public weaponTarget: any = null; // Asteroid or enemy ship
  private isFiringWeapon: boolean = false;
  private weaponFiringTime: number = 0;
  /** Reused audio context — never recreated after first init. */
  private audioCtx: AudioContext | null = null;
  /** Incremented on any cargo change; scene compares to skip redundant redraws. */
  public inventoryVersion: number = 0;
  /** Incremented on any armory change; scene compares to skip redundant redraws. */
  public armoryVersion: number = 0;

  /**
   * Magnitude of last frame’s total planetary g (set in `applyPlanetaryGravity`);
   * used to scale inertial dampers to zero in wells so orbits still work.
   */
  public lastFrameTotalGravity: number = 0;

  // Shield system
  public shieldsActive: boolean = false;
  public shieldDamageZones: ShieldDamageZone[] = [];
  private readonly shieldZoneCount: number = 16; // 16 zones around ship
  private shieldRechargeRate: number = 0.833; // Points per second (3x slower: 2.5 / 3 = 0.833)
  private readonly maxShields: number = 100;
  private readonly maxHull: number = 25;

  // ── New weapon / shield effects ────────────────────────────────────────────
  /** Red phaser beam effect — replaces the legacy drawn beam. */
  public phaserWeapon: PhaserWeapon | null = null;
  /** Active homing missiles — replaces the legacy TorpedoProjectile list. */
  public activeMissiles: HomingMissile[] = [];
  /** Hex shield bubble — replaces the old circle-bubble shield effect. */
  public hexShield: HexShield | null = null;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, 0x00FF00); // Green for player (will be replaced by sprite)
    
    // Setup input
    this.cursors = this.scene.input.keyboard!.createCursorKeys();
    this.wasd = {
      W: this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.W),
      A: this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.A),
      S: this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.S),
      D: this.scene.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.D),
    };
    
    // Initialize inventory with empty slots
    for (let i = 0; i < this.maxCargoSlots; i++) {
      this.inventory.push({ item: null });
    }
    
    // Initialize weapon slots
    for (let i = 0; i < this.maxWeaponSlots; i++) {
      if (i === 0) {
        // Slot 0: Phaser Cannon (default beam weapon)
        this.weaponSlots.push({
          weapon: {
            name: 'Phaser Cannon',
            type: 'phaser',
            damage: 2, // 2 damage per second
            volleyDuration: 1500, // 1.5 second volley
            rechargeDuration: 2500, // 2.5 second recharge
            currentRecharge: 2500, // Start fully charged
          }
        });
      } else if (i === 1) {
        // Slot 1: Torpedo Launcher (uses ammo from Armory)
        this.weaponSlots.push({
          weapon: {
            name: 'Torpedo Launcher',
            type: 'torpedo',
            damage: 0,    // Damage handled by explosion, not per-frame
            volleyDuration: 0,
            rechargeDuration: 3000, // 3s cooldown between launches
            currentRecharge: 3000,  // Start fully charged
          }
        });
      } else {
        this.weaponSlots.push({ weapon: null });
      }
    }

    // Start with 10 torpedoes in the Armory
    this.armory[0].item = { resourceType: 'torpedo', quantity: 10 };
    
    // Initialize shield damage zones
    for (let i = 0; i < this.shieldZoneCount; i++) {
      this.shieldDamageZones.push({
        angle: (i / this.shieldZoneCount) * Math.PI * 2,
        damage: 0,
      });
    }
    
    // Override hull to match max
    this.hull = this.maxHull;

    // Initialize new visual weapon / shield effects
    // PhaserWeapon default red beam; HexShield bubble; missiles are spawned on demand.
    this.phaserWeapon = new PhaserWeapon(scene, this, {
      beamDuration: 1500,
      idleDuration: 1000,
      muzzleOffset: 20,
    });
    this.hexShield = new HexShield(scene, this, {
      shieldRadius: 48,
    });

    // Upgraded engine feel (see `BASELINE_SHIP_MOVEMENT` / `UPGRADED_ENGINE_TUNE` in `Ship.ts`)
    this.maxSpeed = UPGRADED_ENGINE_TUNE.maxSpeed;
    this.thrustPower = UPGRADED_ENGINE_TUNE.thrustPower;
    this.setMaxVelocity(UPGRADED_ENGINE_TUNE.maxSpeed);
    this.setDrag(UPGRADED_ENGINE_TUNE.drag);
  }

  /**
   * Spawn a homing missile at the given target. The caller should register a
   * listener on `.events.on('detonate', …)` before calling to apply damage.
   * Returns the newly created missile so the scene can wire its events.
   */
  public spawnHomingMissile(target: { x: number; y: number; active?: boolean }): HomingMissile | null {
    const missile = new HomingMissile(this.scene, this, {
      launchSpeed: 2.5,
      maxSpeed: 4.2,
      turnRate: 0.045,
      timeoutFrames: 320,
      explosionRadius: 50,
      hitRadius: 18,
    });
    missile.fire(target);
    this.activeMissiles.push(missile);
    return missile;
  }

  /**
   * Tick every homing missile in flight. Missiles that have finished their
   * explosion animation are destroyed and removed from the list.
   */
  public updateHomingMissiles(delta: number) {
    for (let i = this.activeMissiles.length - 1; i >= 0; i--) {
      const m: any = this.activeMissiles[i];
      m.update(delta);
      // Missile is idle when both the projectile and explosion have ended
      if (!m._missile && !m._exploding) {
        m.destroy();
        this.activeMissiles.splice(i, 1);
      }
    }
  }

  /**
   * Begin a smooth settle: bleed off velocity and rotate toward the NPC.
   * Once the ship is slow and aligned, isCommsFrozen flips on automatically.
   */
  public freezeForComms(targetX: number, targetY: number): void {
    this.commsSettleTargetAngle = Math.atan2(targetX - this.x, -(targetY - this.y));
    this.isSettlingForComms = true;
    this.setAcceleration(0, 0);
  }

  /** Resume normal manual / autopilot control after comms dialogue ends. */
  public unfreezeFromComms(): void {
    this.isSettlingForComms = false;
    this.isCommsFrozen = false;
  }

  /** Called every frame while settling toward the NPC before freeze locks in. */
  private handleCommsSettle(): void {
    const body = this.body as Phaser.Physics.Arcade.Body;

    // Smoothly rotate toward the NPC (same lerp used for mouse rotation)
    const angleDiff = Phaser.Math.Angle.Wrap(this.commsSettleTargetAngle - this.rotation);
    const maxAV    = this.rotationSpeed * 100;
    const targetAV = Phaser.Math.Clamp(angleDiff * 350, -maxAV, maxAV);
    this.setAngularVelocity(Phaser.Math.Linear(body.angularVelocity, targetAV, 0.2));

    // Bleed off linear velocity (no thrust input, just friction)
    body.setVelocity(body.velocity.x * 0.92, body.velocity.y * 0.92);
    body.setAcceleration(0, 0);

    // Transition to full freeze once the ship is aligned and nearly stopped
    const rotSettled = Math.abs(angleDiff) < 0.04 && Math.abs(body.angularVelocity) < 2;
    const velSettled = body.velocity.length() < 5;
    if (rotSettled && velSettled) {
      this.isSettlingForComms = false;
      this.isCommsFrozen = true;
      this.setAngularVelocity(0);
      this.setVelocity(0, 0);
      this.setRotation(this.commsSettleTargetAngle);
    }
  }

  public update(time: number, delta: number) {
    super.update(time, delta);

    if (this.isSettlingForComms) {
      this.handleCommsSettle();
    } else if (this.isCommsFrozen) {
      // Hold position; counteract any residual physics (gravity, etc.)
      this.setVelocity(0, 0);
      this.setAcceleration(0, 0);
      this.setAngularVelocity(0);
    } else if (this.isAutopilotEnabled) {
      if (this.autopilotTarget) {
        this.handleAutopilot(delta);
      }
      // Don't process manual input at all when autopilot mode is active
    } else {
      this.handleInput(delta);
    }

    if (!this.isCommsFrozen && !this.isSettlingForComms) {
      this.syncLinearDragToGravity();
    }
    
    this.updateWeaponRecharge(delta);
    this.updateShieldRecharge(delta);

    // Tick visual weapon + shield effects
    this.phaserWeapon?.update(delta);
    // Keep hex shield ambient ring in sync with the player's shields-active flag
    // and only while there's actual shield energy to absorb hits.
    (this.hexShield as any)?.setActive?.(this.shieldsActive && this.shields > 0);
    this.hexShield?.update(delta);
    this.updateHomingMissiles(delta);
  }

  private handleInput(_delta: number) {
    // ── Mouse-based rotation ─────────────────────────────────────────────────
    // Recalculate world position from screen coords every frame so rotation stays
    // stable when the ship moves toward a stationary cursor (avoids 180° flip).
    const pointer = this.scene.input.activePointer;
    const worldPt = this.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const dx = worldPt.x - this.x;
    const dy = worldPt.y - this.y;
    const targetAngle = Math.atan2(dx, -dy); // 0 = facing up, matches Phaser convention
    const angleDiff = Phaser.Math.Angle.Wrap(targetAngle - this.rotation);
    const maxAV    = this.rotationSpeed * 100;
    const targetAV = Phaser.Math.Clamp(angleDiff * 350, -maxAV, maxAV);
    // Lerp angular velocity to smooth out jitter when the mouse updates mid-flight
    const currentAV = (this.body as Phaser.Physics.Arcade.Body).angularVelocity;
    this.setAngularVelocity(Phaser.Math.Linear(currentAV, targetAV, 0.2));

    // ── Twin-stick roguelite movement (world-relative) ────────────────────────
    // WASD moves in world (screen) space regardless of ship facing direction.
    // The ship sprite rotates to face the mouse independently of movement.
    const moveUp    = this.cursors.up?.isDown    || this.wasd.W.isDown;
    const moveDown  = this.cursors.down?.isDown  || this.wasd.S.isDown;
    const moveLeft  = this.cursors.left?.isDown  || this.wasd.A.isDown;
    const moveRight = this.cursors.right?.isDown || this.wasd.D.isDown;

    const thrust = this.thrustPower * this.crewSpeedMultiplier;
    let accelX = 0;
    let accelY = 0;

    if (moveUp)    accelY -= thrust;
    if (moveDown)  accelY += thrust;
    if (moveLeft)  accelX -= thrust;
    if (moveRight) accelX += thrust;

    const moving = moveUp || moveDown || moveLeft || moveRight;

    if (moving) {
      if (this.fuel <= 0) {
        accelX = 0;
        accelY = 0;
      } else {
        this.fuel = Math.max(0, this.fuel - 0.01);
      }
      this.setAcceleration(accelX, accelY);
    } else {
      this.applyInertialDamping();
    }
  }

  /**
   * Softer `setDrag` in a gravity well so orbits are not sapped; normal drag in
   * interplanetary. Uses `lastFrameTotalGravity` (one frame old).
   */
  private syncLinearDragToGravity(): void {
    const g = this.lastFrameTotalGravity;
    const d =
      g >= INERTIAL_DAMPING.gravityDampingOff
        ? INERTIAL_DAMPING.dragInGravityWell
        : UPGRADED_ENGINE_TUNE.drag;
    this.setDrag(d);
  }

  /**
   * Opposes drift in deep space; inertial brakes step down once |g| leaves the
   * interplanetary floor so co-orbit and planet-carrying velocity are possible.
   */
  private applyInertialDamping(): void {
    const g = this.lastFrameTotalGravity;
    const { brakePower, gravityForFullDamping, gravityDampingOff } = INERTIAL_DAMPING;
    let damperT = 1;
    if (g >= gravityDampingOff) {
      damperT = 0;
    } else if (g > gravityForFullDamping) {
      const span = gravityDampingOff - gravityForFullDamping;
      damperT = span > 0 ? 1 - (g - gravityForFullDamping) / span : 0;
    }
    const power = brakePower * damperT * this.crewSpeedMultiplier;
    this.applyOpposingBrake(power);
  }

  protected onDestroyed() {
    super.onDestroyed();
    // Player death - trigger game over
    console.log('💀 Player ship destroyed!');

    // Create explosion effect
    this.scene.cameras.main.shake(800, 0.015);
    
    // Emit game over event
    this.scene.events.emit('player-destroyed');
  }

  public refuel(amount: number) {
    this.fuel = Math.min(100, this.fuel + amount);
  }

  public repair(amount: number) {
    this.hull = Math.min(100, this.hull + amount);
  }

  public rechargeShields(amount: number) {
    this.shields = Math.min(100, this.shields + amount);
  }

  /**
   * Add a resource to the inventory
   * @returns true if successfully added, false if inventory is full
   */
  public addToInventory(resourceType: ItemType, quantity: number): boolean {
    // Projectile types belong in the Armory, not the Cargo Bay
    if (PROJECTILE_TYPES.has(resourceType as ProjectileType)) return false;

    // Try to find an existing stack of the same resource
    for (const slot of this.inventory) {
      if (slot.item && slot.item.resourceType === resourceType) {
        slot.item.quantity += quantity;
        this.inventoryVersion++;
        return true;
      }
    }

    // If no existing stack, find an empty slot
    for (const slot of this.inventory) {
      if (!slot.item) {
        slot.item = { resourceType, quantity };
        this.inventoryVersion++;
        return true;
      }
    }

    // Inventory is full
    return false;
  }

  /**
   * Remove a quantity of a resource/item from the inventory.
   * Returns true if successful, false if the item wasn't found or quantity was insufficient.
   */
  public removeFromInventory(resourceType: ItemType, quantity: number): boolean {
    for (const slot of this.inventory) {
      if (slot.item && slot.item.resourceType === resourceType) {
        if (slot.item.quantity < quantity) return false;
        slot.item.quantity -= quantity;
        if (slot.item.quantity === 0) slot.item = null;
        this.inventoryVersion++;
        return true;
      }
    }
    return false;
  }

  /**
   * Get the quantity of a specific item currently in the inventory.
   */
  public getInventoryQuantity(resourceType: ItemType): number {
    for (const slot of this.inventory) {
      if (slot.item && slot.item.resourceType === resourceType) {
        return slot.item.quantity;
      }
    }
    return 0;
  }

  /**
   * Get inventory for display
   */
  public getInventory(): CargoSlot[] {
    return this.inventory;
  }

  /**
   * Adds one empty cargo slot (max 20). Returns false if already at cap.
   */
  public expandCargoSlot(): boolean {
    if (this.maxCargoSlots >= 20) return false;
    this.maxCargoSlots++;
    this.inventory.push({ item: null });
    this.inventoryVersion++;
    return true;
  }

  /**
   * Swaps two cargo slot contents by index. Used for drag-and-drop rearrangement.
   */
  public swapInventorySlots(a: number, b: number): void {
    if (a < 0 || b < 0 || a >= this.inventory.length || b >= this.inventory.length) return;
    const tmp = this.inventory[a].item;
    this.inventory[a].item = this.inventory[b].item;
    this.inventory[b].item = tmp;
    this.inventoryVersion++;
  }

  // ── Armory (projectile storage) ──────────────────────────────────────────

  public addToArmory(projectileType: ProjectileType, quantity: number): boolean {
    for (const slot of this.armory) {
      if (slot.item && slot.item.resourceType === projectileType) {
        slot.item.quantity += quantity;
        this.armoryVersion++;
        return true;
      }
    }
    for (const slot of this.armory) {
      if (!slot.item) {
        slot.item = { resourceType: projectileType, quantity };
        this.armoryVersion++;
        return true;
      }
    }
    return false; // Armory full
  }

  public removeFromArmory(projectileType: ProjectileType, quantity: number): boolean {
    for (const slot of this.armory) {
      if (slot.item && slot.item.resourceType === projectileType) {
        if (slot.item.quantity < quantity) return false;
        slot.item.quantity -= quantity;
        if (slot.item.quantity === 0) slot.item = null;
        this.armoryVersion++;
        return true;
      }
    }
    return false;
  }

  public getArmory(): CargoSlot[] {
    return this.armory;
  }

  /** Set the active weapon slot (0 = phaser, 1 = torpedo, 2 = empty). Clamped to valid range. */
  public setActiveWeaponSlot(slot: number): void {
    this.activeWeaponSlot = Math.max(0, Math.min(this.maxWeaponSlots - 1, slot));
  }

  /** Returns the current torpedo count from the Armory. */
  public getTorpedoCount(): number {
    for (const slot of this.armory) {
      if (slot.item && slot.item.resourceType === 'torpedo') {
        return slot.item.quantity;
      }
    }
    return 0;
  }

  /** Consume one torpedo from the Armory. Returns false if none available. */
  public consumeTorpedo(): boolean {
    return this.removeFromArmory('torpedo', 1);
  }

  /** Exposed max hull so external systems can compute repair fractions. */
  public getMaxHull(): number {
    return this.maxHull;
  }

  /** Exposed max shields so external systems can compute shield power. */
  public getMaxShields(): number {
    return this.maxShields;
  }

  /**
   * Set autopilot target position
   */
  public setAutopilotTarget(x: number, y: number) {
    this.autopilotTarget = { x, y };
  }

  /**
   * Clear autopilot target
   */
  public clearAutopilotTarget() {
    this.autopilotTarget = null;
    this.setAcceleration(0, 0);
  }

  /**
   * Toggle autopilot mode
   */
  public toggleAutopilot() {
    this.isAutopilotEnabled = !this.isAutopilotEnabled;
    if (!this.isAutopilotEnabled) {
      // Switching back to manual - stop all movement
      this.clearAutopilotTarget();
      this.setVelocity(0, 0);
      this.setAcceleration(0, 0);
      this.setAngularVelocity(0);
    }
  }

  /**
   * Handle autopilot movement - direct movement without inertia
   */
  private handleAutopilot(_delta: number) {
    if (!this.autopilotTarget) return;

    const dx = this.autopilotTarget.x - this.x;
    const dy = this.autopilotTarget.y - this.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    // Check if we've arrived
    if (distance < this.autopilotThreshold) {
      // Stop completely and clear target
      this.setVelocity(0, 0);
      this.setAcceleration(0, 0);
      this.setAngularVelocity(0);
      this.clearAutopilotTarget();
      return;
    }

    // Calculate desired angle to target
    const targetAngle = Math.atan2(dy, dx) + Math.PI / 2;
    
    const angleDiff = Phaser.Math.Angle.Wrap(targetAngle - this.rotation);

    // Directly set rotation towards target (no inertia)
    const rotationSpeed = 0.1;
    if (Math.abs(angleDiff) > 0.05) {
      this.rotation += angleDiff * rotationSpeed;
      this.setAngularVelocity(0); // No angular velocity
    } else {
      this.rotation = targetAngle;
      this.setAngularVelocity(0);
    }

    // Move directly towards target without physics
    // Calculate movement speed based on distance
    const baseSpeed = 200; // Base movement speed
    const slowdownDistance = 300; // Start slowing down at this distance
    
    let moveSpeed = baseSpeed;
    if (distance < slowdownDistance) {
      // Slow down as we approach
      moveSpeed = baseSpeed * (distance / slowdownDistance);
      moveSpeed = Math.max(moveSpeed, 30); // Minimum speed
    }

    // Calculate velocity to move towards target
    const directionX = dx / distance;
    const directionY = dy / distance;
    
    // No fuel — coast to a stop, don't consume or move further
    if (this.fuel <= 0) {
      this.setAcceleration(0, 0);
      return;
    }

    // Set velocity directly (overriding physics)
    this.setVelocity(directionX * moveSpeed, directionY * moveSpeed);
    this.setAcceleration(0, 0); // No acceleration in autopilot

    // Consume fuel
    this.fuel = Math.max(0, this.fuel - 0.005);
  }
  
  /**
   * Update weapon recharge timers
   */
  private updateWeaponRecharge(delta: number) {
    for (const slot of this.weaponSlots) {
      if (slot.weapon && slot.weapon.currentRecharge < slot.weapon.rechargeDuration) {
        const wasCharging = slot.weapon.currentRecharge < slot.weapon.rechargeDuration;
        
        slot.weapon.currentRecharge = Math.min(
          slot.weapon.rechargeDuration,
          slot.weapon.currentRecharge + delta
        );
        
        // Play sound when weapon becomes fully charged
        if (wasCharging && slot.weapon.currentRecharge >= slot.weapon.rechargeDuration) {
          this.playWeaponReadySound();
        }
      }
    }
  }
  
  /**
   * Play audio cue when weapon is ready to fire
   */
  private playWeaponReadySound() {
    try {
      // Lazy-init once and reuse — creating a new AudioContext per sound causes GC spikes
      if (!this.audioCtx) {
        this.audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      const audioContext = this.audioCtx;
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();

      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);

      oscillator.frequency.value = 800;
      oscillator.type = 'sine';

      gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.1);

      oscillator.start(audioContext.currentTime);
      oscillator.stop(audioContext.currentTime + 0.1);
    } catch (e) {
      console.warn('Could not play weapon ready sound:', e);
    }
  }
  
  /**
   * Update shield recharge (only when shields are deactivated)
   */
  private updateShieldRecharge(delta: number) {
    if (!this.shieldsActive && this.shields < this.maxShields) {
      const rechargeAmount =
        (this.shieldRechargeRate * this.shieldRechargeMultiplier * this.crewShieldRechargeMultiplier * delta) / 1000;
      this.shields = Math.min(this.maxShields, this.shields + rechargeAmount);
      
      // Also heal shield zones as shields recharge
      const zoneHealRate = (rechargeAmount / this.maxShields) * 100;
      for (const zone of this.shieldDamageZones) {
        zone.damage = Math.max(0, zone.damage - zoneHealRate);
      }
    }
  }
  
  /**
   * Toggle weapons on/off
   */
  public toggleWeapons(): boolean {
    this.weaponsActive = !this.weaponsActive;
    if (!this.weaponsActive) {
      this.weaponTarget = null;
      this.isFiringWeapon = false;
      this.weaponFiringTime = 0;
    }
    return this.weaponsActive;
  }
  
  /**
   * Toggle shields on/off
   */
  public toggleShields(): boolean {
    this.shieldsActive = !this.shieldsActive;
    return this.shieldsActive;
  }
  
  /**
   * Start firing weapon at target
   */
  public startFiringWeapon(target: any): boolean {
    // Check if we have a weapon that's charged
    const weapon = this.weaponSlots[0]?.weapon;
    if (!weapon || !this.weaponsActive) return false;
    
    if (weapon.currentRecharge >= weapon.rechargeDuration) {
      this.weaponTarget = target;
      this.isFiringWeapon = true;
      this.weaponFiringTime = 0;
      // Kick off the visual phaser beam effect
      this.phaserWeapon?.fire(target);
      // Don't start recharge yet - wait for volley to finish
      return true;
    }
    
    return false;
  }
  
  /**
   * Update weapon firing
   */
  public updateWeaponFiring(delta: number): boolean {
    if (!this.isFiringWeapon || !this.weaponTarget) return false;
    
    const weapon = this.weaponSlots[0]?.weapon;
    if (!weapon) return false;
    
    this.weaponFiringTime += delta;
    
    if (this.weaponFiringTime >= weapon.volleyDuration) {
      // Volley complete - NOW start recharging
      weapon.currentRecharge = 0;
      this.isFiringWeapon = false;
      this.weaponTarget = null;
      this.weaponFiringTime = 0;
      this.phaserWeapon?.stop();
      return false;
    }
    
    return true;
  }
  
  /**
   * Get current weapon damage for this frame
   */
  public getWeaponDamageThisFrame(delta: number): number {
    if (!this.isFiringWeapon) return 0;
    
    const weapon = this.weaponSlots[0]?.weapon;
    if (!weapon) return 0;
    
    // Damage per second * delta in seconds
    return (weapon.damage * delta) / 1000;
  }
  
  /**
   * Route weapon-system damage through the directional pipeline when a source
   * position is known. Falls back to default Ship.takeDamage behaviour otherwise.
   */
  public override takeDamage(amount: number, sourceX?: number, sourceY?: number) {
    if (sourceX !== undefined && sourceY !== undefined) {
      this.takeDamageFromDirection(amount, sourceX, sourceY);
      return;
    }
    super.takeDamage(amount);
  }

  /**
   * Take damage to shields or hull
   * Returns which zone was hit
   */
  public takeDamageFromDirection(amount: number, sourceX: number, sourceY: number): number {
    if (this.shieldsActive && this.shields > 0) {
      // Calculate angle from ship to source
      const dx = sourceX - this.x;
      const dy = sourceY - this.y;
      let angle = Math.atan2(dy, dx);
      
      // Normalize to 0-2PI
      if (angle < 0) angle += Math.PI * 2;
      
      // Find which zone was hit
      let zoneIndex = Math.floor((angle / (Math.PI * 2)) * this.shieldZoneCount);
      zoneIndex = Math.min(zoneIndex, this.shieldZoneCount - 1);
      
      // Damage the zone
      const zone = this.shieldDamageZones[zoneIndex];
      zone.damage = Math.min(100, zone.damage + (amount / this.maxShields) * 100);
      
      // Trigger the HexShield ripple at the impact point
      this.hexShield?.hit(sourceX, sourceY);

      // Damage shields
      this.shields = Math.max(0, this.shields - amount);

      this.scene.events.emit('player-damaged', { amount, sourceX, sourceY, shieldHit: true });
      return zoneIndex;
    } else {
      // Shields down, damage hull
      this.hull = Math.max(0, this.hull - amount);
      
      if (this.hull <= 0) {
        this.onDestroyed();
      }

      this.scene.events.emit('player-damaged', { amount, sourceX, sourceY, shieldHit: false });
      return -1;
    }
  }
  
  /**
   * Check if can warp (weapons and shields must be deactivated)
   */
  public canWarp(): { canWarp: boolean; reason?: string } {
    if (this.weaponsActive) {
      return { canWarp: false, reason: 'Deactivate weapons before warping' };
    }
    if (this.shieldsActive) {
      return { canWarp: false, reason: 'Deactivate shields before warping' };
    }
    return { canWarp: true };
  }
}
