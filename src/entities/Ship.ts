import Phaser from 'phaser';

/**
 * Default (starter) engine feel — the player will begin a run here before
 * an engine upgrade unlocks the tuned values in `PlayerShip` (higher thrust,
 * drag coast on key release, slightly higher cap). Keep in sync with `Ship`’s
 * default protected fields and constructor `setDrag` / `setMaxVelocity`.
 */
export const BASELINE_SHIP_MOVEMENT = {
  maxSpeed: 375,
  thrustPower: 225,
  dragCoefficient: 0.99,
} as const;

/** Tuned feel after an engine upgrade (also applied to the player and NPCs for now). */
export const UPGRADED_ENGINE_TUNE = {
  maxSpeed: 420,
  /** Slightly eased vs first pass — still above baseline, less “heavy” ramp-up. */
  thrustPower: 315,
  /**
   * Key release uses thrust accel 0; drag handles coast so planetary gravity
   * (added in the scene) is not fought by an opposing “brake” acceleration.
   */
  drag: 0.992,
  /** NPCs after the same retune; peacetime `autopilotToPoint` sets velocity directly. */
  npcDrag: 0.991,
} as const;

/**
 * Thrust off: inertial “space brakes” in deep interplanetary space, scaled to
 * zero in any real planetary well (|g| past `gravityDampingOff`). A wide
 * 4–22+ blend used to keep partial brakes during orbit; world-space braking
 * then cancels the velocity component that must match the parent planet, so
 * the ship would not co-orbit. Thresholds are kept below normal near-planet
 * |g| (typically a few+).
 */
export const INERTIAL_DAMPING = {
  brakePower: 200,
  /** |g| at or below: full oppositional brake (nearly empty interplanetary). */
  gravityForFullDamping: 0.2,
  /** |g| at or above: no inertial brake — gravity + `setDrag` in the well. */
  gravityDampingOff: 0.55,
  /**
   * Softer than `UPGRADED_ENGINE_TUNE.drag` so tangential speed is not bled
   * each frame while co-moving with a planet. Applied when |g| ≥ off threshold.
   */
  dragInGravityWell: 0.9991,
} as const;

export class Ship extends Phaser.Physics.Arcade.Sprite {
  // Player baseline: 5/10 rating = 375 speed (25% slower), 100 shields, 100 hull
  protected maxSpeed: number = BASELINE_SHIP_MOVEMENT.maxSpeed;
  protected rotationSpeed: number = 3;
  protected thrustPower: number = BASELINE_SHIP_MOVEMENT.thrustPower;
  protected dragCoefficient: number = BASELINE_SHIP_MOVEMENT.dragCoefficient;
  
  // Ship status
  public hull: number = 100;
  public shields: number = 100;
  public fuel: number = 100;
  
  constructor(scene: Phaser.Scene, x: number, y: number, color: number = 0x00FF00) {
    super(scene, x, y, '');
    
    // Add to scene
    scene.add.existing(this);
    scene.physics.add.existing(this);
    
    // Check if player ship sprite exists, use it; otherwise create graphic
    if (scene.textures.exists('player-ship')) {
      this.setTexture('player-ship');
      this.setOrigin(0.5, 0.5);
      this.setDisplaySize(72, 72);
    } else {
      // Create ship visual for NPCs
      this.createShipGraphic(color);
    }
    
    // Physics setup
    this.setDamping(true);
    this.setDrag(this.dragCoefficient);
    this.setMaxVelocity(this.maxSpeed);
    this.setAngularDrag(200);
  }

  protected createShipGraphic(color: number) {
    const graphics = this.scene.add.graphics();
    const texSize = 48;
    const centerX = texSize / 2;
    const centerY = texSize / 2;
    
    // Draw ship body (elongated diamond/rocket shape)
    graphics.fillStyle(0x8899BB, 1); // Gray-blue body
    graphics.beginPath();
    graphics.moveTo(centerX, centerY - 20);  // Nose
    graphics.lineTo(centerX - 10, centerY);  // Left side
    graphics.lineTo(centerX - 8, centerY + 14); // Left back
    graphics.lineTo(centerX, centerY + 12);   // Center back
    graphics.lineTo(centerX + 8, centerY + 14);  // Right back
    graphics.lineTo(centerX + 10, centerY);  // Right side
    graphics.closePath();
    graphics.fill();
    
    // Cockpit window
    graphics.fillStyle(0x4488FF, 0.8); // Blue window
    graphics.fillCircle(centerX, centerY - 5, 4);
    
    // Left wing with red accent
    graphics.fillStyle(0x6677AA, 1);
    graphics.fillTriangle(
      centerX - 10, centerY + 2,
      centerX - 18, centerY + 8,
      centerX - 10, centerY + 10
    );
    graphics.fillStyle(0xFF4444, 1); // Red accent
    graphics.fillRect(centerX - 16, centerY + 6, 4, 2);
    
    // Right wing with red accent
    graphics.fillStyle(0x6677AA, 1);
    graphics.fillTriangle(
      centerX + 10, centerY + 2,
      centerX + 18, centerY + 8,
      centerX + 10, centerY + 10
    );
    graphics.fillStyle(0xFF4444, 1); // Red accent
    graphics.fillRect(centerX + 12, centerY + 6, 4, 2);
    
    // Engine glow (left)
    graphics.fillStyle(0xFF8800, 0.8);
    graphics.fillCircle(centerX - 6, centerY + 14, 3);
    graphics.fillStyle(0xFFFF00, 0.6);
    graphics.fillCircle(centerX - 6, centerY + 14, 1.5);
    
    // Engine glow (right)
    graphics.fillStyle(0xFF8800, 0.8);
    graphics.fillCircle(centerX + 6, centerY + 14, 3);
    graphics.fillStyle(0xFFFF00, 0.6);
    graphics.fillCircle(centerX + 6, centerY + 14, 1.5);
    
    // Outline for definition
    graphics.lineStyle(1, 0x445566, 0.5);
    graphics.beginPath();
    graphics.moveTo(centerX, centerY - 20);
    graphics.lineTo(centerX - 10, centerY);
    graphics.lineTo(centerX - 8, centerY + 14);
    graphics.lineTo(centerX, centerY + 12);
    graphics.lineTo(centerX + 8, centerY + 14);
    graphics.lineTo(centerX + 10, centerY);
    graphics.closePath();
    graphics.strokePath();
    
    // Generate texture from graphics
    graphics.generateTexture('ship-' + color.toString(16), texSize, texSize);
    graphics.destroy();
    
    // Apply texture with centered origin
    this.setTexture('ship-' + color.toString(16));
    this.setOrigin(0.5, 0.5);
  }

  public getSpeed(): number {
    return Math.sqrt(this.body!.velocity.x ** 2 + this.body!.velocity.y ** 2);
  }

  /**
   * Brakes along velocity (inertial dampers). Only used when blended in from
   * a caller that knows local gravity, so it does not cancel orbit/approach.
   */
  protected applyOpposingBrake(brakePower: number): void {
    if (brakePower <= 0) {
      this.setAcceleration(0, 0);
      return;
    }
    const body = this.body as Phaser.Physics.Arcade.Body;
    const vx = body.velocity.x;
    const vy = body.velocity.y;
    const speed = Math.hypot(vx, vy);
    if (speed < 2.5) {
      this.setVelocity(0, 0);
      this.setAcceleration(0, 0);
      return;
    }
    this.setAcceleration(-(vx / speed) * brakePower, -(vy / speed) * brakePower);
  }

  public takeDamage(amount: number) {
    if (this.shields > 0) {
      this.shields = Math.max(0, this.shields - amount);
    } else {
      this.hull = Math.max(0, this.hull - amount);
    }
    
    if (this.hull <= 0) {
      this.onDestroyed();
    }
  }

  protected onDestroyed() {
    // To be overridden by subclasses
    console.log('Ship destroyed');
  }

  public update(_time: number, _delta: number) {
    // To be overridden by subclasses for AI or player control
  }
}
