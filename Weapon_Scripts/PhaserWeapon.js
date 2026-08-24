/**
 * PhaserWeapon.js
 * Red phaser beam weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * USAGE:
 *   const weapon = new PhaserWeapon(scene, playerShip);
 *   weapon.fire(targetEnemy);   // call to begin firing
 *   weapon.stop();              // call to stop firing
 *   weapon.update();            // call inside your scene's update() loop
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class PhaserWeapon {
  /**
   * @param {Phaser.Scene} scene       - The scene this weapon belongs to
   * @param {Phaser.GameObjects.GameObject} owner - The ship that owns this weapon
   * @param {object} config            - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;
    this.target = null;

    // --- Tuneable parameters ---
    this.beamDuration   = config.beamDuration   ?? 2000;   // ms beam stays active
    this.idleDuration   = config.idleDuration   ?? 1000;   // ms between bursts (auto-loop)
    this.autoLoop       = config.autoLoop        ?? false;  // set true for looping preview
    this.muzzleOffset   = config.muzzleOffset    ?? 14;     // px from ship center to muzzle
    this.wobbleAmp      = config.wobbleAmp       ?? 2.5;    // beam lateral wobble amount
    this.wobbleFreq     = config.wobbleFreq      ?? 4;      // beam wobble cycles along length
    this.wobbleSpeed    = config.wobbleSpeed     ?? 0.18;   // wobble animation speed
    this.beamSegments   = config.beamSegments    ?? 18;     // path resolution
    this.hitFlareRadius = config.hitFlareRadius  ?? 18;     // px radius of hit flare
    this.muzzleRadius   = config.muzzleRadius    ?? 14;     // px radius of muzzle flash

    // Beam color (red spectrum by default)
    this.colorOuter = config.colorOuter ?? { r: 255, g: 60,  b: 60  };
    this.colorMid   = config.colorMid   ?? { r: 255, g: 120, b: 100 };
    this.colorInner = config.colorMid   ?? { r: 255, g: 200, b: 180 };

    // --- Internal state ---
    this._active    = false;
    this._elapsed   = 0;
    this._phase     = 'idle';   // 'idle' | 'firing'
    this._idleTimer = 0;
    this._tick      = 0;        // frame counter for animation

    // Graphics layer (drawn below ships by setting depth)
    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Begin firing at a target GameObject (must have x, y). */
  fire(target) {
    this.target  = target;
    this._active = true;
    this._phase  = 'firing';
    this._elapsed = 0;
  }

  /** Stop the beam immediately. */
  stop() {
    this._active = false;
    this._phase  = 'idle';
    this.target  = null;
    this.gfx.clear();
  }

  /** Call every frame inside scene.update(). */
  update(delta = 16) {
    this.gfx.clear();
    this._tick++;

    if (this._phase === 'idle') {
      if (this.autoLoop) {
        this._idleTimer += delta;
        if (this._idleTimer >= this.idleDuration) {
          this._idleTimer = 0;
          this._elapsed   = 0;
          this._phase     = 'firing';
        }
      }
      return;
    }

    if (this._phase === 'firing') {
      if (!this.target || !this._active) { this.stop(); return; }

      this._elapsed += delta;
      const progress = Math.min(this._elapsed / this.beamDuration, 1);

      // Fade in/out envelope
      let alpha;
      if (progress < 0.1)       alpha = progress / 0.1;
      else if (progress > 0.85) alpha = (1 - progress) / 0.15;
      else                      alpha = 1;

      // Muzzle point (tip of the player ship toward target)
      const angle = Phaser.Math.Angle.Between(
        this.owner.x, this.owner.y,
        this.target.x, this.target.y
      );
      const mx = this.owner.x + Math.cos(angle) * this.muzzleOffset;
      const my = this.owner.y + Math.sin(angle) * this.muzzleOffset;

      this._drawBeam(mx, my, this.target.x, this.target.y, alpha);
      this._drawMuzzleFlash(mx, my, alpha);
      this._drawHitFlare(this.target.x, this.target.y, alpha);

      if (progress >= 1) {
        if (this.autoLoop) {
          this._phase     = 'idle';
          this._idleTimer = 0;
          this._active    = false;
          this.target     = null;
        } else {
          this.stop();
        }
      }
    }
  }

  /** Free all resources. Call when removing the weapon. */
  destroy() {
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private drawing helpers
  // ---------------------------------------------------------------------------

  _drawBeam(x1, y1, x2, y2, alpha) {
    const dx  = x2 - x1;
    const dy  = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len === 0) return;

    // Normal vector for lateral wobble
    const nx = -dy / len;
    const ny =  dx / len;

    // Three-layer beam: wide soft glow → medium glow → bright core
    const layers = [
      { width: 10, a: 0.08, c: this.colorInner },
      { width: 5,  a: 0.18, c: this.colorMid   },
      { width: 2,  a: 0.90, c: this.colorOuter  },
    ];

    layers.forEach(layer => {
      const { r, g, b } = layer.c;
      const points = this._buildBeamPoints(x1, y1, dx, dy, nx, ny, len);

      this.gfx.lineStyle(
        layer.width,
        Phaser.Display.Color.GetColor(r, g, b),
        alpha * layer.a
      );
      this.gfx.beginPath();
      this.gfx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        this.gfx.lineTo(points[i].x, points[i].y);
      }
      this.gfx.strokePath();
    });

    // Bright white-hot core line (no wobble — perfectly straight)
    this.gfx.lineStyle(1.2, 0xffffffff, alpha * 0.9);
    this.gfx.beginPath();
    this.gfx.moveTo(x1, y1);
    this.gfx.lineTo(x2, y2);
    this.gfx.strokePath();
  }

  _buildBeamPoints(x1, y1, dx, dy, nx, ny, len) {
    const pts = [];
    pts.push({ x: x1, y: y1 });
    for (let i = 1; i < this.beamSegments; i++) {
      const s      = i / this.beamSegments;
      const bx     = x1 + dx * s;
      const by     = y1 + dy * s;
      const wobble = Math.sin(s * Math.PI * this.wobbleFreq + this._tick * this.wobbleSpeed) * this.wobbleAmp
                   + (Math.random() - 0.5) * 0.5;
      pts.push({ x: bx + nx * wobble, y: by + ny * wobble });
    }
    pts.push({ x: x1 + dx, y: y1 + dy });
    return pts;
  }

  _drawMuzzleFlash(x, y, alpha) {
    const { r, g, b } = this.colorMid;
    // Outer soft ring
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), alpha * 0.3);
    this.gfx.fillCircle(x, y, this.muzzleRadius);
    // Bright center dot
    this.gfx.fillStyle(0xffffff, alpha * 0.8);
    this.gfx.fillCircle(x, y, 3);
  }

  _drawHitFlare(x, y, alpha) {
    const { r, g, b } = this.colorOuter;
    const pulse = 4 + Math.sin(this._tick * 0.3) * 1.5;

    // Outer glow ring
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), alpha * 0.25);
    this.gfx.fillCircle(x, y, this.hitFlareRadius);

    // Inner glow
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), alpha * 0.45);
    this.gfx.fillCircle(x, y, this.hitFlareRadius * 0.55);

    // Pulsing bright core
    this.gfx.fillStyle(0xffddcc, alpha * 0.9);
    this.gfx.fillCircle(x, y, pulse);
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
    this.enemyShip  = this.add.image(600, 200, 'enemy_ship');

    this.weapon = new PhaserWeapon(this, this.playerShip, {
      beamDuration: 2000,   // 2 seconds of fire
      idleDuration: 1000,   // 1 second recharge
      autoLoop: false,      // set true for testing loop
    });
  }

  update(time, delta) {
    // Fire on spacebar press
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.weapon.fire(this.enemyShip);
    }

    // Always tick the weapon
    this.weapon.update(delta);
  }
}

*/
