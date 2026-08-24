/**
 * ThreeBeamSpray.js
 * Three-beam spray weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Three beams extend simultaneously in a fixed spread fan from the firing ship.
 *   The beams do NOT track or attach to enemies — they hold their angle for the
 *   duration of the fire cycle. Any enemy ship that crosses the path of one or
 *   more beams takes damage-over-time while intersecting.
 *
 * USAGE:
 *   const weapon = new ThreeBeamSpray(scene, playerShip);
 *   weapon.fire(targetEnemy);   // aims center beam toward target and fires
 *   weapon.stop();              // cancels beam early
 *   weapon.update(delta);       // call inside your scene's update() loop
 *
 * DAMAGE DETECTION:
 *   Each frame while firing, weapon.getHitTargets(enemyList) returns an array
 *   of any enemies currently intersecting one or more beams. Apply your
 *   damage-over-time logic to those enemies in your scene's update().
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class ThreeBeamSpray {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.beamCount      = config.beamCount      ?? 3;     // number of beams in the fan
    this.spreadAngle    = config.spreadAngle    ?? 0.32;  // radians between each beam
    this.beamLength     = config.beamLength     ?? 220;   // px length of each beam
    this.beamDuration   = config.beamDuration   ?? 1800;  // ms beams stay active
    this.hitThreshold   = config.hitThreshold   ?? 12;    // px proximity for hit detection
    this.muzzleOffset   = config.muzzleOffset   ?? 16;    // px from ship center to muzzle
    this.autoLoop       = config.autoLoop       ?? false; // loop for previews
    this.idleDuration   = config.idleDuration   ?? 1100;  // ms between auto-loop bursts

    // Beam color (green by default)
    this.colorOuter = config.colorOuter ?? { r: 100, g: 255, b: 180 };
    this.colorMid   = config.colorMid   ?? { r: 60,  g: 220, b: 140 };
    this.colorCore  = config.colorCore  ?? { r: 140, g: 255, b: 200 };

    // --- Internal state ---
    this._active      = false;
    this._elapsed     = 0;
    this._idleTimer   = 0;
    this._beamAngles  = [];   // fixed angles set at fire time
    this._muzzleX     = 0;
    this._muzzleY     = 0;
    this._sparks      = [];   // active spark particles

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Fire the beam spray aimed toward a target GameObject (must have x, y).
   * The aim angle is locked at fire time — beams do not follow the target.
   */
  fire(target) {
    const aimAngle = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y,
      target.x, target.y
    );

    // Build fixed beam angles centered on the aim direction
    this._beamAngles = [];
    const half = Math.floor(this.beamCount / 2);
    for (let i = 0; i < this.beamCount; i++) {
      const offset = (i - half) * this.spreadAngle;
      this._beamAngles.push(aimAngle + offset);
    }

    this._muzzleX = this.owner.x + Math.cos(aimAngle) * this.muzzleOffset;
    this._muzzleY = this.owner.y + Math.sin(aimAngle) * this.muzzleOffset;
    this._active  = true;
    this._elapsed = 0;
  }

  /** Stop the beams immediately. */
  stop() {
    this._active = false;
    this._beamAngles = [];
    this.gfx.clear();
  }

  /**
   * Returns an array of enemies from the provided list that are currently
   * intersecting one or more active beams. Apply DOT damage to these each frame.
   * @param {Array} enemies - Array of GameObjects with x, y properties
   * @returns {Array} - Subset of enemies currently hit
   */
  getHitTargets(enemies) {
    if (!this._active || this._beamAngles.length === 0) return [];
    const hit = [];
    enemies.forEach(enemy => {
      for (const angle of this._beamAngles) {
        const ex2 = this._muzzleX + Math.cos(angle) * this.beamLength;
        const ey2 = this._muzzleY + Math.sin(angle) * this.beamLength;
        if (this._pointNearSegment(enemy.x, enemy.y, this._muzzleX, this._muzzleY, ex2, ey2, this.hitThreshold)) {
          if (!hit.includes(enemy)) hit.push(enemy);
          break;
        }
      }
    });
    return hit;
  }

  /** Call every frame inside scene.update(). delta is ms since last frame. */
  update(delta = 16) {
    this.gfx.clear();

    // Auto-loop idle
    if (this.autoLoop && !this._active) {
      this._idleTimer += delta;
      if (this._idleTimer >= this.idleDuration && this.loopTarget) {
        this._idleTimer = 0;
        this.fire(this.loopTarget);
      }
    }

    if (!this._active) {
      this._updateSparks(delta);
      return;
    }

    this._elapsed += delta;
    const progress = Math.min(this._elapsed / this.beamDuration, 1);

    // Fade envelope
    let alpha;
    if (progress < 0.08)      alpha = progress / 0.08;
    else if (progress > 0.85) alpha = (1 - progress) / 0.15;
    else                      alpha = 1;

    this._drawMuzzleFlare(this._muzzleX, this._muzzleY, alpha);

    this._beamAngles.forEach(angle => {
      const ex = this._muzzleX + Math.cos(angle) * this.beamLength;
      const ey = this._muzzleY + Math.sin(angle) * this.beamLength;
      this._drawBeam(this._muzzleX, this._muzzleY, ex, ey, alpha);
      this._drawBeamTip(ex, ey, alpha);
    });

    this._updateSparks(delta);

    if (progress >= 1) {
      if (this.autoLoop) {
        this._active    = false;
        this._idleTimer = 0;
      } else {
        this.stop();
      }
    }
  }

  /**
   * Spawn hit sparks at a position — call this when getHitTargets() returns enemies.
   * e.g. hitTargets.forEach(e => weapon.spawnHitSparks(e.x, e.y));
   */
  spawnHitSparks(x, y) {
    for (let i = 0; i < 5; i++) {
      this._sparks.push({
        x, y,
        vx: (Math.random() - 0.5) * 3,
        vy: (Math.random() - 0.5) * 3,
        life: 1,
        size: Math.random() * 2 + 1,
      });
    }
  }

  /** Free all resources. */
  destroy() {
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private drawing helpers
  // ---------------------------------------------------------------------------

  _drawBeam(x1, y1, x2, y2, alpha) {
    const { r: or, g: og, b: ob } = this.colorOuter;
    const { r: mr, g: mg, b: mb } = this.colorMid;
    const { r: cr, g: cg, b: cb } = this.colorCore;

    // Outer soft glow
    this.gfx.lineStyle(10, Phaser.Display.Color.GetColor(or, og, ob), alpha * 0.10);
    this.gfx.beginPath();
    this.gfx.moveTo(x1, y1);
    this.gfx.lineTo(x2, y2);
    this.gfx.strokePath();

    // Mid glow
    this.gfx.lineStyle(5, Phaser.Display.Color.GetColor(mr, mg, mb), alpha * 0.22);
    this.gfx.beginPath();
    this.gfx.moveTo(x1, y1);
    this.gfx.lineTo(x2, y2);
    this.gfx.strokePath();

    // Core beam
    this.gfx.lineStyle(1.8, Phaser.Display.Color.GetColor(cr, cg, cb), alpha * 0.95);
    this.gfx.beginPath();
    this.gfx.moveTo(x1, y1);
    this.gfx.lineTo(x2, y2);
    this.gfx.strokePath();

    // Bright white inner core
    this.gfx.lineStyle(0.7, 0xddfff0, alpha * 0.6);
    this.gfx.beginPath();
    this.gfx.moveTo(x1, y1);
    this.gfx.lineTo(x2, y2);
    this.gfx.strokePath();
  }

  _drawMuzzleFlare(x, y, alpha) {
    const { r, g, b } = this.colorCore;
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), alpha * 0.7);
    this.gfx.fillCircle(x, y, 14);
    this.gfx.fillStyle(0xffffff, alpha * 0.9);
    this.gfx.fillCircle(x, y, 3);
  }

  _drawBeamTip(x, y, alpha) {
    const { r, g, b } = this.colorMid;
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), alpha * 0.5);
    this.gfx.fillCircle(x, y, 10);
  }

  _updateSparks(delta) {
    for (let i = this._sparks.length - 1; i >= 0; i--) {
      const s = this._sparks[i];
      s.life -= delta / 400;
      if (s.life <= 0) { this._sparks.splice(i, 1); continue; }
      s.x += s.vx;
      s.y += s.vy;
      const { r, g, b } = this.colorCore;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), s.life * 0.9);
      this.gfx.fillCircle(s.x, s.y, s.size * s.life);
    }
  }

  _pointNearSegment(px, py, x1, y1, x2, y2, thresh) {
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx*dx + dy*dy;
    if (lenSq === 0) return Math.hypot(px-x1, py-y1) < thresh;
    let t = ((px-x1)*dx + (py-y1)*dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const nx = x1 + t*dx, ny = y1 + t*dy;
    return Math.hypot(px-nx, py-ny) < thresh;
  }
}


// =============================================================================
// EXAMPLE INTEGRATION — Phaser 3 Scene
// Remove or adapt this section for your actual game.
// =============================================================================

/*

class GameScene extends Phaser.Scene {
  create() {
    this.playerShip = this.add.image(400, 300, 'player_ship');
    this.enemies    = [this.add.image(600, 200, 'enemy_ship')];

    this.weapon = new ThreeBeamSpray(this, this.playerShip, {
      beamLength:   220,    // px — how far beams extend
      spreadAngle:  0.32,   // radians between beams (~18 degrees)
      beamDuration: 1800,   // ms beams stay active
      hitThreshold: 12,     // px proximity for hit detection
      autoLoop:     false,
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.weapon.fire(this.enemies[0]);
    }

    this.weapon.update(delta);

    // Damage-over-time: check which enemies are crossing beams this frame
    const hitTargets = this.weapon.getHitTargets(this.enemies);
    hitTargets.forEach(enemy => {
      enemy.takeDamage(5 * (delta / 1000)); // 5 DPS, scaled to delta
      this.weapon.spawnHitSparks(enemy.x, enemy.y);
    });
  }
}

*/
