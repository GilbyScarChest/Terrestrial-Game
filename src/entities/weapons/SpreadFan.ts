// @ts-nocheck
/* eslint-disable */
import Phaser from 'phaser';
import { shipForwardAngle } from './shipFacing';

export default class SpreadFan {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.numBeams       = config.numBeams       ?? 7;           // beams in the fan
    this.maxSpread      = config.maxSpread      ?? Math.PI * 0.92; // total arc in radians (~166deg)
    this.beamLength     = config.beamLength     ?? 120;         // px — max effective range
    this.fireDuration   = config.fireDuration   ?? 2000;        // ms for full fire cycle
    this.muzzleOffset   = config.muzzleOffset   ?? 16;          // px from ship center to muzzle
    this.chargePhase    = config.chargePhase    ?? 0.18;        // 0-1 fraction spent charging
    this.autoLoop       = config.autoLoop       ?? false;
    this.idleDuration   = config.idleDuration   ?? 1100;        // ms between auto-loop shots

    // Beam color (amber/orange by default)
    this.colorOuter  = config.colorOuter  ?? { r: 255, g: 130, b: 15  };
    this.colorMid    = config.colorMid    ?? { r: 255, g: 175, b: 35  };
    this.colorCore   = config.colorCore   ?? { r: 255, g: 235, b: 110 };
    this.colorHot    = config.colorHot    ?? { r: 255, g: 255, b: 230 };
    this.colorCharge = config.colorCharge ?? { r: 255, g: 200, b: 80  };

    // --- Internal state ---
    this._active     = false;
    this._elapsed    = 0;
    this._idleTimer  = 0;
    this.loopTarget  = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Fire the spread fan. The fan tracks the ship's nose for the whole burst
   * (same convention as ThreeBeamSpray / NPC weapon arc).
   */
  fire(target) {
    void target;
    this._active  = true;
    this._elapsed = 0;
    this._idleTimer = 0;
  }

  /**
   * Check which enemies are inside the fan arc this frame.
   * Returns array of enemies currently being hit.
   * @param {Array} enemies - Array of GameObjects with x, y
   */
  checkHits(enemies) {
    if (!this._active) return [];
    const progress   = Math.min(this._elapsed / this.fireDuration, 1);
    const spreadFrac = this._spreadCurve(progress);
    const halfSpread = (spreadFrac * this.maxSpread) / 2;
    const alpha      = this._alphaEnvelope(progress);
    if (alpha < 0.05) return [];

    const aim = shipForwardAngle(this.owner);
    const muzzleX = this.owner.x + Math.cos(aim) * this.muzzleOffset;
    const muzzleY = this.owner.y + Math.sin(aim) * this.muzzleOffset;

    const hit = enemies.filter(e =>
      this._pointInFan(e.x, e.y, muzzleX, muzzleY, aim, halfSpread, this.beamLength)
    );

    hit.forEach(enemy => {
      this.events.emit('hit', { enemy, alpha, spreadFrac });
    });

    return hit;
  }

  /** Returns true while the fan is actively firing. */
  get isActive() { return this._active; }

  /** Call every frame inside scene.update(). delta is ms since last frame. */
  update(delta = 16) {
    this.gfx.clear();

    // Auto-loop
    if (this.autoLoop && !this._active) {
      this._idleTimer += delta;
      if (this._idleTimer >= this.idleDuration && this.loopTarget) {
        this._idleTimer = 0;
        this.fire(this.loopTarget);
      }
    }

    if (!this._active) return;

    this._elapsed += delta;
    const progress = Math.min(this._elapsed / this.fireDuration, 1);
    this._drawFan(progress);

    if (progress >= 1) {
      this._active    = false;
      this._idleTimer = 0;
    }
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — animation curves
  // ---------------------------------------------------------------------------

  /**
   * Spread curve: 0 during charge phase, then cubic ease-in-out to 1.
   * Gives slow start from center, acceleration through mid-arc, smooth
   * deceleration into max spread — all as one continuous motion.
   */
  _spreadCurve(p) {
    if (p < this.chargePhase) return 0;
    const s = (p - this.chargePhase) / (1 - this.chargePhase);
    // Cubic ease-in-out
    return s < 0.5
      ? 4 * s * s * s
      : 1 - Math.pow(-2*s + 2, 3) / 2;
  }

  /** Alpha envelope: fast fade-in, long fade-out at max spread. */
  _alphaEnvelope(p) {
    if (p < 0.10) return p / 0.10;
    if (p > 0.72) return (1 - p) / 0.28;
    return 1;
  }

  /** Central charge beam alpha: builds during charge, fades as fan spreads. */
  _coreAlpha(p, spreadFrac) {
    if (p < this.chargePhase) return this._easeIn(p / this.chargePhase);
    return Math.max(0, 1 - spreadFrac * 2.2);
  }

  _easeIn(t)  { return t * t * t; }
  _easeOut(t) { return 1 - Math.pow(1-t, 3); }

  // ---------------------------------------------------------------------------
  // Private — drawing
  // ---------------------------------------------------------------------------

  _drawFan(progress) {
    const aim        = shipForwardAngle(this.owner);
    const muzzleX    = this.owner.x + Math.cos(aim) * this.muzzleOffset;
    const muzzleY    = this.owner.y + Math.sin(aim) * this.muzzleOffset;
    const spreadFrac = this._spreadCurve(progress);
    const currentSpread = spreadFrac * this.maxSpread;
    const halfSpread    = currentSpread / 2;
    const alpha         = this._alphaEnvelope(progress);
    const coreA         = this._coreAlpha(progress, spreadFrac);

    const { r: or, g: og, b: ob } = this.colorOuter;
    const { r: mr, g: mg, b: mb } = this.colorMid;
    const { r: cr, g: cg, b: cb } = this.colorCore;
    const { r: hr, g: hg, b: hb } = this.colorHot;
    const { r: chr, g: chg, b: chb } = this.colorCharge;

    // --- Area fill (Phaser Graphics — survives full scene redraw) ---
    if (currentSpread > 0.04) {
      const fillA = alpha * 0.06 * (0.3 + spreadFrac * 0.7);
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(255, 140, 20), fillA);
      this.gfx.beginPath();
      this.gfx.moveTo(muzzleX, muzzleY);
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const a = aim - halfSpread + (i / steps) * currentSpread;
        this.gfx.lineTo(
          muzzleX + Math.cos(a) * this.beamLength,
          muzzleY + Math.sin(a) * this.beamLength,
        );
      }
      this.gfx.closePath();
      this.gfx.fillPath();
    }

    // --- Individual beams ---
    for (let i = 0; i < this.numBeams; i++) {
      const frac      = this.numBeams > 1 ? i / (this.numBeams - 1) : 0.5;
      const beamAngle = aim - halfSpread + frac * currentSpread;
      const ex        = muzzleX + Math.cos(beamAngle) * this.beamLength;
      const ey        = muzzleY + Math.sin(beamAngle) * this.beamLength;

      // Outer beams dim proportionally to distance from center
      const centerDist = Math.abs(frac - 0.5) * 2;
      const outerFade  = 1 - centerDist * spreadFrac * 0.55;
      const beamAlpha  = alpha * outerFade;

      // Outer glow
      this.gfx.lineStyle(12, Phaser.Display.Color.GetColor(or, og, ob), beamAlpha * 0.13);
      this.gfx.beginPath(); this.gfx.moveTo(muzzleX, muzzleY); this.gfx.lineTo(ex, ey);
      this.gfx.strokePath();

      // Mid glow
      this.gfx.lineStyle(5.5, Phaser.Display.Color.GetColor(mr, mg, mb), beamAlpha * 0.28);
      this.gfx.beginPath(); this.gfx.moveTo(muzzleX, muzzleY); this.gfx.lineTo(ex, ey);
      this.gfx.strokePath();

      // Core
      this.gfx.lineStyle(1.6, Phaser.Display.Color.GetColor(cr, cg, cb), beamAlpha * 0.94);
      this.gfx.beginPath(); this.gfx.moveTo(muzzleX, muzzleY); this.gfx.lineTo(ex, ey);
      this.gfx.strokePath();

      // White-hot center
      this.gfx.lineStyle(0.6, Phaser.Display.Color.GetColor(hr, hg, hb), beamAlpha * 0.55);
      this.gfx.beginPath(); this.gfx.moveTo(muzzleX, muzzleY); this.gfx.lineTo(ex, ey);
      this.gfx.strokePath();

      // Tip glow — fades as spread reaches max
      const tipA = beamAlpha * (1 - spreadFrac * 0.9);
      if (tipA > 0.02) {
        this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), tipA * 0.55);
        this.gfx.fillCircle(ex, ey, 8);
      }
    }

    // --- Central charge beam (cross-fades out continuously as fan spreads) ---
    if (coreA > 0.01) {
      const cex = muzzleX + Math.cos(aim) * this.beamLength;
      const cey = muzzleY + Math.sin(aim) * this.beamLength;

      this.gfx.lineStyle(16, Phaser.Display.Color.GetColor(chr, chg, chb), coreA * 0.45);
      this.gfx.beginPath(); this.gfx.moveTo(muzzleX, muzzleY); this.gfx.lineTo(cex, cey);
      this.gfx.strokePath();

      this.gfx.lineStyle(3.5, Phaser.Display.Color.GetColor(hr, hg, hb), coreA * 0.88);
      this.gfx.beginPath(); this.gfx.moveTo(muzzleX, muzzleY); this.gfx.lineTo(cex, cey);
      this.gfx.strokePath();

      // End flare
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(hr, hg, hb), coreA * 0.85);
      this.gfx.fillCircle(cex, cey, 18 * coreA);
    }

    // --- Muzzle burst ---
    const muzzleSize = 10 + this._easeOut(Math.min(progress / 0.3, 1)) * 16
      + Math.sin(progress * Math.PI) * 6;
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), alpha * 0.7);
    this.gfx.fillCircle(muzzleX, muzzleY, muzzleSize);
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(hr, hg, hb), alpha * 0.88);
    this.gfx.fillCircle(muzzleX, muzzleY, muzzleSize * 0.5);
    this.gfx.fillStyle(0xffffd2, alpha);
    this.gfx.fillCircle(muzzleX, muzzleY, 4);
  }

  // ---------------------------------------------------------------------------
  // Private — geometry
  // ---------------------------------------------------------------------------

  _pointInFan(px, py, ox, oy, aimAngle, halfSpread, length) {
    const dx   = px - ox, dy = py - oy;
    const dist = Math.sqrt(dx*dx + dy*dy);
    if (dist > length || dist < 1) return false;
    let a = Math.atan2(dy, dx) - aimAngle;
    while (a >  Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return Math.abs(a) <= halfSpread;
  }
}
