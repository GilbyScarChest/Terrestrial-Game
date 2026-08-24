// @ts-nocheck
/* eslint-disable */
import Phaser from 'phaser';

export default class ThreeBoltBurst {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.boltCount      = config.boltCount      ?? 3;     // bolts per burst
    this.boltInterval   = config.boltInterval   ?? 160;   // ms between each bolt in a burst
    this.boltSpeed      = config.boltSpeed      ?? 420;   // px per second
    this.boltMaxDist    = config.boltMaxDist    ?? 500;   // px before bolt auto-despawns
    this.muzzleOffset   = config.muzzleOffset   ?? 18;    // px from ship center to muzzle
    this.trailLength    = config.trailLength    ?? 10;    // number of trail positions kept
    this.hitRadius      = config.hitRadius      ?? 14;    // px for hit detection against target
    this.autoLoop       = config.autoLoop       ?? false; // loop firing for previews
    this.idleDuration   = config.idleDuration   ?? 1400;  // ms between auto-loop bursts

    // Bolt color (gold/yellow by default)
    this.colorGlow   = config.colorGlow   ?? { r: 255, g: 180, b: 60  };
    this.colorCore   = config.colorCore   ?? { r: 255, g: 220, b: 100 };
    this.colorHot    = config.colorHot    ?? { r: 255, g: 255, b: 200 };

    // --- Internal state ---
    this._bolts       = [];   // active bolt objects
    this._impacts     = [];   // active impact flare objects
    this._muzzles     = [];   // active muzzle flash objects
    this._firing      = false;
    this._boltsFired  = 0;
    this._burstTimer  = 0;    // ms since last bolt in current burst
    this._idleTimer   = 0;    // ms since last burst ended (autoLoop only)
    this._target      = null; // {x, y} snapshot at fire time — bolts fly in a straight line

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);

    // Event emitter so ShipWeaponSystem can wire damage ('hit' event)
    this.events = new Phaser.Events.EventEmitter();
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Fire a burst aimed at a target GameObject (must have x, y).
   * The aim angle is computed once at call time; bolts travel in a straight line.
   */
  fire(target) {
    // Snapshot target position at fire time so the burst flies straight
    this._target    = { x: target.x, y: target.y };
    // Keep a live reference to the enemy so hit events can carry it.
    this._enemy     = target;
    this._firing    = true;
    this._boltsFired = 0;
    this._burstTimer = this.boltInterval; // fire first bolt immediately
  }

  /** Call every frame inside scene.update(). delta is ms since last frame. */
  update(delta = 16) {
    this.gfx.clear();

    // --- Auto-loop idle timer ---
    if (this.autoLoop && !this._firing) {
      this._idleTimer += delta;
      if (this._idleTimer >= this.idleDuration) {
        this._idleTimer = 0;
        // Re-aim at current target position each loop (set externally via weapon.loopTarget)
        if (this.loopTarget) this.fire(this.loopTarget);
      }
    }

    // --- Burst sequencer ---
    if (this._firing) {
      this._burstTimer += delta;
      if (this._burstTimer >= this.boltInterval && this._boltsFired < this.boltCount) {
        this._burstTimer = 0;
        this._spawnBolt();
        this._boltsFired++;
        if (this._boltsFired >= this.boltCount) {
          this._firing = false;
          this._idleTimer = 0;
        }
      }
    }

    // --- Update & draw bolts ---
    const dtSec = delta / 1000;
    for (let i = this._bolts.length - 1; i >= 0; i--) {
      const b = this._bolts[i];

      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > this.trailLength) b.trail.shift();

      b.x += b.vx * dtSec;
      b.y += b.vy * dtSec;
      b.distTravelled += this.boltSpeed * dtSec;

      // ── Despawn conditions ──────────────────────────────────────────────────
      // 1. Max travel distance reached (primary — keeps off-screen bolts from running)
      if (b.distTravelled >= this.boltMaxDist) {
        this._bolts.splice(i, 1);
        continue;
      }
      // 2. Hit registered against target
      if (b.target) {
        // Prefer live enemy position if it's still alive so bolts track moving ships
        const tx = (b.enemy && b.enemy.active !== false) ? b.enemy.x : b.target.x;
        const ty = (b.enemy && b.enemy.active !== false) ? b.enemy.y : b.target.y;
        const dist = Phaser.Math.Distance.Between(b.x, b.y, tx, ty);
        if (dist < this.hitRadius) {
          this._spawnImpact(tx, ty);
          if (b.enemy) {
            this.events.emit('hit', { enemy: b.enemy, x: tx, y: ty });
          }
          this._bolts.splice(i, 1);
          continue;
        }
      }
      // ────────────────────────────────────────────────────────────────────────

      this._drawBolt(b);
    }

    // --- Update & draw impacts ---
    for (let i = this._impacts.length - 1; i >= 0; i--) {
      const imp = this._impacts[i];
      imp.life -= delta / 600;
      if (imp.life <= 0) { this._impacts.splice(i, 1); continue; }
      this._drawImpact(imp);
    }

    // --- Update & draw muzzle flashes ---
    for (let i = this._muzzles.length - 1; i >= 0; i--) {
      const m = this._muzzles[i];
      m.life -= delta / 180;
      if (m.life <= 0) { this._muzzles.splice(i, 1); continue; }
      this._drawMuzzleFlash(m);
    }
  }

  /** Free all resources. */
  destroy() {
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  _spawnBolt() {
    const tx = this._target.x;
    const ty = this._target.y;
    const angle = Phaser.Math.Angle.Between(this.owner.x, this.owner.y, tx, ty);
    const sx = this.owner.x + Math.cos(angle) * this.muzzleOffset;
    const sy = this.owner.y + Math.sin(angle) * this.muzzleOffset;

    this._bolts.push({
      x: sx, y: sy,
      vx: Math.cos(angle) * this.boltSpeed,
      vy: Math.sin(angle) * this.boltSpeed,
      angle,
      trail: [],
      distTravelled: 0,
      target: this._target,
      enemy:  this._enemy,
    });

    this._muzzles.push({ x: sx, y: sy, life: 1 });
  }

  _drawBolt(b) {
    const { r: gr, g: gg, b: gb } = this.colorGlow;
    const { r: cr, g: cg, b: cb } = this.colorCore;
    const { r: hr, g: hg, b: hb } = this.colorHot;

    // Trail
    for (let j = 0; j < b.trail.length; j++) {
      const s = j / b.trail.length;
      this.gfx.fillStyle(
        Phaser.Display.Color.GetColor(gr, gg, gb),
        s * 0.35
      );
      this.gfx.fillCircle(b.trail[j].x, b.trail[j].y, 2.5 * s);
    }

    // Bolt body — elongated ellipse along travel angle
    // Phaser Graphics doesn't have fillEllipse with rotation, so we use a save/restore + transform
    // via a RenderTexture for the rotated ellipse. For simplicity we approximate with two circles
    // offset along the travel axis, which reads well at game scale.
    const cos = Math.cos(b.angle);
    const sin = Math.sin(b.angle);

    // Outer glow
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(gr, gg, gb), 0.25);
    this.gfx.fillCircle(b.x - cos*3, b.y - sin*3, 5);
    this.gfx.fillCircle(b.x,          b.y,          6);
    this.gfx.fillCircle(b.x + cos*3, b.y + sin*3, 5);

    // Core
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), 0.95);
    this.gfx.fillCircle(b.x - cos*2, b.y - sin*2, 3);
    this.gfx.fillCircle(b.x,          b.y,          3.5);
    this.gfx.fillCircle(b.x + cos*2, b.y + sin*2, 3);

    // Hot center
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(hr, hg, hb), 1);
    this.gfx.fillCircle(b.x, b.y, 1.8);
  }

  _spawnImpact(x, y) {
    this._impacts.push({
      x, y,
      life: 1,
      particles: Array.from({ length: 8 }, () => ({
        angle: Math.random() * Math.PI * 2,
        speed: Math.random() * 3 + 1,
        size:  Math.random() * 3 + 1,
      })),
    });
  }

  _drawImpact(imp) {
    const a   = imp.life;
    const age = 1 - imp.life;
    const { r, g, b } = this.colorGlow;
    const colorInt = Phaser.Display.Color.GetColor(r, g, b);

    // Expanding ring
    this.gfx.lineStyle(2, colorInt, a * 0.5);
    this.gfx.strokeCircle(imp.x, imp.y, age * 28);

    // Flare core
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(255, 240, 160), a * 0.8);
    this.gfx.fillCircle(imp.x, imp.y, a * 10);

    // Particles
    imp.particles.forEach(p => {
      const px = imp.x + Math.cos(p.angle) * p.speed * age * 30;
      const py = imp.y + Math.sin(p.angle) * p.speed * age * 30;
      this.gfx.fillStyle(colorInt, a * 0.7);
      this.gfx.fillCircle(px, py, p.size * (1 - age * 0.7));
    });
  }

  _drawMuzzleFlash(m) {
    const { r, g, b } = this.colorCore;
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), m.life * 0.7);
    this.gfx.fillCircle(m.x, m.y, m.life * 10);
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(255, 255, 200), m.life * 0.9);
    this.gfx.fillCircle(m.x, m.y, m.life * 4);
  }
}
