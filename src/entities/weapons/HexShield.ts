// @ts-nocheck
/* eslint-disable */
import Phaser from 'phaser';

export default class HexShield {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner - Ship the shield is attached to (must have x, y)
   * @param {object} config - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.shieldRadius   = config.shieldRadius   ?? 52;    // px radius of the shield bubble
    this.hexSize        = config.hexSize        ?? 10;    // px center-to-vertex of each hex cell
    this.rippleSpeed    = config.rippleSpeed    ?? 2.8;   // px/frame wavefront expansion
    this.rippleDecay    = config.rippleDecay    ?? 0.016; // alpha lost per frame (lower = longer)
    this.ambientBand    = config.ambientBand    ?? null;  // px band either side of wave — auto: hexSize*2.5
    this.ambientMax     = config.ambientMax     ?? 0.06;  // max opacity of the dim surrounding hexes
    this.gridFadeIn     = config.gridFadeIn     ?? 0.12;  // how fast the grid appears on hit
    this.gridFadeOut    = config.gridFadeOut    ?? 0.013; // how fast the grid fades after last ripple

    // Colors
    this.colorFace      = config.colorFace      ?? { r: 15,  g: 55,  b: 180 }; // hex cell fill
    this.colorEdge      = config.colorEdge      ?? { r: 90,  g: 170, b: 255 }; // hex border
    this.colorHighlight = config.colorHighlight ?? { r: 180, g: 225, b: 255 }; // inner highlight
    this.colorGlow      = config.colorGlow      ?? { r: 60,  g: 130, b: 255 }; // local hex glow
    this.colorRing      = config.colorRing      ?? { r: 80,  g: 180, b: 255 }; // outer bubble ring
    this.colorScene     = config.colorScene     ?? { r: 30,  g: 80,  b: 200 }; // ambient scene blob
    this.colorFlash     = config.colorFlash     ?? { r: 220, g: 240, b: 255 }; // impact flash core

    // --- Derived ---
    this._ambientBand = this.ambientBand ?? this.hexSize * 2.5;

    // --- Internal state ---
    this._ripples   = [];  // active ripple waves
    this._hexes     = [];  // pre-computed hex grid
    this._gridAlpha = 0;   // current global grid visibility (0=invisible, 1=fully faded in)
    this._lastActive = false; // edge-detect setActive for power-on/power-off pulses

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 10);

    this._buildHexGrid();
  }

  /**
   * Shields are visually "up" only when there is shield strength **and** (for
   * the player) the shield system is toggled on. NPCs have no `shieldsActive`.
   */
  _ownerShieldVisualsEnabled() {
    const o = this.owner;
    if (!o) return false;
    if (typeof o.shields === 'number' && o.shields <= 0) return false;
    if (typeof o.shieldsActive === 'boolean' && !o.shieldsActive) return false;
    return true;
  }

  /**
   * Mark the shield as powered on or off. Rising edge spawns a ring of ripples
   * around the perimeter so the hex grid shimmers on briefly — providing a
   * clearly-different "shield online" visual that reads as the hex script
   * rather than a plain circle.
   */
  setActive(active) {
    const next = !!active;
    if (next && !this._lastActive && this._ownerShieldVisualsEnabled()) {
      this._powerOnPulse();
    }
    this._lastActive = next;
  }

  /** Brief activation shimmer — fewer / softer ripples so it doesn't read as a second full shield. */
  _powerOnPulse() {
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      this._ripples.push({
        x:     Math.cos(a) * this.shieldRadius,
        y:     Math.sin(a) * this.shieldRadius,
        r:     0,
        alpha: 0.48,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Trigger a shield hit — spawns a ripple from the impact point.
   * The impact point is projected onto the shield surface automatically,
   * so you can pass the raw bullet/projectile position.
   *
   * @param {number} impactX - World x of the impact
   * @param {number} impactY - World y of the impact
   */
  hit(impactX, impactY) {
    if (!this._ownerShieldVisualsEnabled()) return;
    const lx   = impactX - this.owner.x;
    const ly   = impactY - this.owner.y;
    const dist = Math.sqrt(lx * lx + ly * ly);
    const nx   = dist > 0 ? lx / dist : 1;
    const ny   = dist > 0 ? ly / dist : 0;

    this._ripples.push({
      x:     nx * this.shieldRadius,
      y:     ny * this.shieldRadius,
      r:     0,
      alpha: 1,
    });
  }

  /** Returns true while any ripples are active or the grid is still fading out. */
  get isActive() {
    return this._ripples.length > 0 || this._gridAlpha > 0.005;
  }

  /** Call every frame inside scene.update(). delta is ms since last frame. */
  update(delta = 16) {
    this.gfx.clear();

    if (!this._ownerShieldVisualsEnabled()) {
      this._ripples.length = 0;
      this._gridAlpha = 0;
      this._lastActive = false;
      return;
    }

    const dtScale = delta / 16;

    // Advance ripples
    for (let i = this._ripples.length - 1; i >= 0; i--) {
      const rp = this._ripples[i];
      rp.r     += this.rippleSpeed * dtScale;
      rp.alpha -= this.rippleDecay * dtScale;
      if (rp.alpha <= 0) this._ripples.splice(i, 1);
    }

    // Fade grid in/out
    if (this._ripples.length > 0) {
      this._gridAlpha = Math.min(this._gridAlpha + this.gridFadeIn * dtScale, 1);
    } else {
      this._gridAlpha = Math.max(this._gridAlpha - this.gridFadeOut * dtScale, 0);
    }

    if (!this.isActive) return;

    const totalGlow = this._ripples.reduce((a, rp) => a + rp.alpha, 0);

    this._drawSceneGlow(totalGlow);
    this._computeHexGlow();
    this._drawHexGrid();
    this._drawEdgeRing(totalGlow);
    this._drawImpactFlashes();
  }

  /** Free all resources. */
  destroy() {
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — hex grid construction
  // ---------------------------------------------------------------------------

  _buildHexGrid() {
    this._hexes = [];
    const hexW  = this.hexSize * Math.sqrt(3);
    const hexH  = this.hexSize * 2;
    const rows  = Math.ceil((this.shieldRadius * 2) / (hexH * 0.75)) + 2;
    const cols  = Math.ceil((this.shieldRadius * 2) / hexW) + 2;
    // Drawn hex uses vertices at ~hexSize*0.96 from cell center — keep every
    // cell fully inside the outer ring (stroke width needs a tiny inset).
    const vertexR = this.hexSize * 0.96;
    const inset   = 1.5;

    for (let row = -rows; row <= rows; row++) {
      for (let col = -cols; col <= cols; col++) {
        // Pointy-top hex layout with row offset
        const hx = col * hexW + (row % 2) * hexW * 0.5;
        const hy = row * hexH * 0.75;
        const d  = Math.sqrt(hx * hx + hy * hy);
        if (d + vertexR <= this.shieldRadius - inset) {
          this._hexes.push({ hx, hy, glow: 0, ambient: 0 });
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Private — per-frame glow computation
  // ---------------------------------------------------------------------------

  _computeHexGlow() {
    this._hexes.forEach(h => {
      let rippleGlow  = 0;
      let ambientBand = 0;

      this._ripples.forEach(rp => {
        const dx  = h.hx - rp.x;
        const dy  = h.hy - rp.y;
        const d   = Math.sqrt(dx * dx + dy * dy);
        const wd  = Math.abs(d - rp.r); // distance from wavefront

        // Bright ripple wavefront — 16px wide band
        if (wd < 16) {
          const wf  = 1 - wd / 16;
          const dir = d < rp.r ? 0.55 : 1.0; // leading edge brighter
          rippleGlow += wf * wf * dir * rp.alpha * 1.1;
        }

        // Dim ambient band — only ~2 hex rows adjacent to the wave
        if (wd < this._ambientBand) {
          const af = 1 - wd / this._ambientBand;
          ambientBand = Math.max(
            ambientBand,
            af * rp.alpha * this.ambientMax * this._gridAlpha
          );
        }
      });

      h.glow    = Math.min(rippleGlow, 1);
      h.ambient = ambientBand;
    });
  }

  // ---------------------------------------------------------------------------
  // Private — drawing
  // ---------------------------------------------------------------------------

  _hexPoints(hx, hy, size) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 30);
      pts.push({ x: hx + size * Math.cos(a), y: hy + size * Math.sin(a) });
    }
    return pts;
  }

  _drawSceneGlow(totalGlow) {
    if (totalGlow < 0.02) return;
    const { r, g, b } = this.colorScene;
    const ox = this.owner.x, oy = this.owner.y;
    const col = Phaser.Display.Color.GetColor(r, g, b);
    // Keep glow *inside* the shield silhouette — a huge outer blob read as a
    // second bubble stacked on the hex shell.
    const rIn = this.shieldRadius * 0.92;
    this.gfx.fillStyle(col, totalGlow * 0.045);
    this.gfx.fillCircle(ox, oy, rIn);
    this.gfx.fillStyle(col, totalGlow * 0.028);
    this.gfx.fillCircle(ox, oy, rIn * 0.55);
  }

  _drawHexGrid() {
    const faceCol = Phaser.Display.Color.GetColor(
      this.colorFace.r, this.colorFace.g, this.colorFace.b);
    const edgeCol = Phaser.Display.Color.GetColor(
      this.colorEdge.r, this.colorEdge.g, this.colorEdge.b);
    const hiCol   = Phaser.Display.Color.GetColor(
      this.colorHighlight.r, this.colorHighlight.g, this.colorHighlight.b);
    const glowCol = Phaser.Display.Color.GetColor(
      this.colorGlow.r, this.colorGlow.g, this.colorGlow.b);
    const ox = this.owner.x, oy = this.owner.y;

    this._hexes.forEach(h => {
      if (h.glow < 0.005 && h.ambient < 0.005) return;

      const wx = ox + h.hx;
      const wy = oy + h.hy;
      const pts  = this._hexPoints(wx, wy, this.hexSize * 0.96);
      const face = Math.min(h.ambient * 0.4 + h.glow * 0.55, 0.6);
      const border = Math.min(h.ambient * 3 + h.glow, 1);

      // Per-hex glow — clamp radius so blobs never spill past the shield rim.
      if (h.glow > 0.2) {
        const distFromOwner = Math.hypot(h.hx, h.hy);
        const room = Math.max(0, this.shieldRadius - distFromOwner - 1);
        const glowR = Math.min(this.hexSize * 1.25, room * 0.95);
        if (glowR > 1.2) {
          this.gfx.fillStyle(glowCol, h.glow * 0.14);
          this.gfx.fillCircle(wx, wy, glowR);
          this.gfx.fillStyle(glowCol, h.glow * 0.22);
          this.gfx.fillCircle(wx, wy, glowR * 0.55);
        }
      }

      // Hex face fill
      this.gfx.fillStyle(faceCol, face);
      this.gfx.beginPath();
      this.gfx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < 6; k++) this.gfx.lineTo(pts[k].x, pts[k].y);
      this.gfx.closePath();
      this.gfx.fillPath();

      // Hex border
      this.gfx.lineStyle(0.5 + h.glow * 0.9, edgeCol, border);
      this.gfx.beginPath();
      this.gfx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < 6; k++) this.gfx.lineTo(pts[k].x, pts[k].y);
      this.gfx.closePath();
      this.gfx.strokePath();

      // Inner highlight on peak-glow hexes
      if (h.glow > 0.35) {
        const inner = this._hexPoints(wx, wy, this.hexSize * 0.52);
        this.gfx.fillStyle(hiCol, (h.glow - 0.35) * 0.38);
        this.gfx.beginPath();
        this.gfx.moveTo(inner[0].x, inner[0].y);
        for (let k = 1; k < 6; k++) this.gfx.lineTo(inner[k].x, inner[k].y);
        this.gfx.closePath();
        this.gfx.fillPath();
      }
    });
  }

  _drawEdgeRing(totalGlow) {
    const edgeAlpha = Math.min(this._gridAlpha * 0.28 + totalGlow * 0.32, 0.55);
    if (edgeAlpha < 0.01) return;

    const { r, g, b } = this.colorRing;
    const ox = this.owner.x, oy = this.owner.y;
    const SR = this.shieldRadius;

    // Single primary rim — avoids a “double hull” from halo + inner ring.
    this.gfx.lineStyle(2.2, Phaser.Display.Color.GetColor(r, g, b), edgeAlpha);
    this.gfx.strokeCircle(ox, oy, SR);

    this.gfx.lineStyle(1, Phaser.Display.Color.GetColor(160, 220, 255), Math.min(edgeAlpha * 0.35, 0.28));
    this.gfx.strokeCircle(ox, oy, SR - 1.5);
  }

  _drawImpactFlashes() {
    const { r: cr, g: cg, b: cb } = this.colorFlash;
    const ox = this.owner.x, oy = this.owner.y;
    const SR = this.shieldRadius;

    this._ripples.forEach(rp => {
      if (rp.alpha <= 0.55) return;
      const fa  = (rp.alpha - 0.55) / 0.45;
      const wx  = ox + rp.x;
      const wy  = oy + rp.y;
      // Ripples sit on the shell; keep blooms inside the rim.
      const coreR = Math.min(7 * fa, SR * 0.14);
      const bloomR = Math.min(18 * fa, SR * 0.22);

      this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), fa * 0.9);
      this.gfx.fillCircle(wx, wy, coreR);

      this.gfx.fillStyle(Phaser.Display.Color.GetColor(80, 160, 255), fa * 0.3);
      this.gfx.fillCircle(wx, wy, bloomR);
    });
  }
}
