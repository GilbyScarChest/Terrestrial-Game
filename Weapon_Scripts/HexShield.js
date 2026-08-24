/**
 * HexShield.js
 * Hexagonal shield bubble effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API + native canvas context.
 *
 * BEHAVIOR:
 *   Completely invisible at rest. When the shield absorbs a hit, the entire
 *   hex grid bubble appears and a circular ripple wave propagates outward from
 *   the exact impact point across the tessellated hex surface. Only the ~2 hex
 *   rows immediately adjacent to the ripple wavefront are revealed as a dim
 *   ambient band — the bright wavefront travels through them. Multiple hits
 *   stack naturally, creating overlapping ripple patterns. The grid fades back
 *   to invisible once all ripples expire.
 *
 *   Visual layers (outermost to innermost):
 *     - Ambient scene glow blob radiating outward from the bubble
 *     - Outer edge ring (3 layered strokes)
 *     - Hex grid: dim ambient band tracking each ripple + bright wavefront
 *     - Inner highlight on peak-intensity hexes
 *     - Per-hex local glow on the wavefront
 *     - Impact flash at hit origin (bright core + bloom)
 *
 * USAGE:
 *   const shield = new HexShield(scene, shipGameObject);
 *   shield.hit(impactX, impactY);   // call when a projectile hits the shield
 *   shield.update(delta);           // call inside scene.update()
 *
 * INTEGRATION EXAMPLE:
 *   // In your collision handler:
 *   if (shields > 0) {
 *     shield.hit(bullet.x, bullet.y);
 *     shields -= bullet.damage;
 *     bullet.destroy();
 *   }
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class HexShield {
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

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 10);

    this._buildHexGrid();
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

    for (let row = -rows; row <= rows; row++) {
      for (let col = -cols; col <= cols; col++) {
        // Pointy-top hex layout with row offset
        const hx = col * hexW + (row % 2) * hexW * 0.5;
        const hy = row * hexH * 0.75;
        if (Math.sqrt(hx * hx + hy * hy) < this.shieldRadius + this.hexSize) {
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
    const ambR = this.shieldRadius * 2.1;

    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    const ag = nCtx.createRadialGradient(ox, oy, 0, ox, oy, ambR);
    ag.addColorStop(0,   `rgba(${r},${g},${b},${totalGlow * 0.14})`);
    ag.addColorStop(0.5, `rgba(${r},${g},${b},${totalGlow * 0.07})`);
    ag.addColorStop(1,   `rgba(${r},${g},${b},0)`);
    nCtx.beginPath();
    nCtx.arc(ox, oy, ambR, 0, Math.PI * 2);
    nCtx.fillStyle = ag;
    nCtx.fill();
    nCtx.restore();
  }

  _drawHexGrid() {
    const { r: fr, g: fg, b: fb } = this.colorFace;
    const { r: er, g: eg, b: eb } = this.colorEdge;
    const { r: hr, g: hg, b: hb } = this.colorHighlight;
    const { r: gr, g: gg, b: gb } = this.colorGlow;
    const ox = this.owner.x, oy = this.owner.y;
    const nCtx = this.scene.sys.canvas.getContext('2d');

    nCtx.save();
    nCtx.translate(ox, oy);
    nCtx.beginPath();
    nCtx.arc(0, 0, this.shieldRadius + 2, 0, Math.PI * 2);
    nCtx.clip();

    this._hexes.forEach(h => {
      if (h.glow < 0.005 && h.ambient < 0.005) return;

      const pts  = this._hexPoints(h.hx, h.hy, this.hexSize * 0.96);
      const face = Math.min(h.ambient * 0.4 + h.glow * 0.55, 0.6);
      const border = Math.min(h.ambient * 3 + h.glow, 1);

      // Hex face fill
      nCtx.beginPath();
      nCtx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < 6; k++) nCtx.lineTo(pts[k].x, pts[k].y);
      nCtx.closePath();
      nCtx.fillStyle = `rgba(${fr},${fg},${fb},${face})`;
      nCtx.fill();

      // Hex border
      nCtx.strokeStyle = `rgba(${er},${eg},${eb},${border})`;
      nCtx.lineWidth   = 0.5 + h.glow * 0.9;
      nCtx.stroke();

      // Inner highlight on peak-glow hexes
      if (h.glow > 0.35) {
        const inner = this._hexPoints(h.hx, h.hy, this.hexSize * 0.52);
        nCtx.beginPath();
        nCtx.moveTo(inner[0].x, inner[0].y);
        for (let k = 1; k < 6; k++) nCtx.lineTo(inner[k].x, inner[k].y);
        nCtx.closePath();
        nCtx.fillStyle = `rgba(${hr},${hg},${hb},${(h.glow - 0.35) * 0.38})`;
        nCtx.fill();
      }

      // Per-hex local glow blob on wavefront hexes
      if (h.glow > 0.2) {
        const glowR = this.hexSize * 1.4;
        const gg2   = nCtx.createRadialGradient(h.hx, h.hy, 0, h.hx, h.hy, glowR);
        gg2.addColorStop(0, `rgba(${gr},${gg},${gb},${h.glow * 0.22})`);
        gg2.addColorStop(1, `rgba(${gr},${gg},${gb},0)`);
        nCtx.beginPath();
        nCtx.arc(h.hx, h.hy, glowR, 0, Math.PI * 2);
        nCtx.fillStyle = gg2;
        nCtx.fill();
      }
    });

    nCtx.restore();
  }

  _drawEdgeRing(totalGlow) {
    const edgeAlpha = Math.min(this._gridAlpha * 0.36 + totalGlow * 0.4, 0.7);
    if (edgeAlpha < 0.01) return;

    const { r, g, b } = this.colorRing;
    const ox = this.owner.x, oy = this.owner.y;
    const SR = this.shieldRadius;

    // Outer soft halo
    this.gfx.lineStyle(5, Phaser.Display.Color.GetColor(40, 120, 255), Math.min(edgeAlpha * 0.36, 0.28));
    this.gfx.strokeCircle(ox, oy, SR + 3);

    // Main bright ring
    this.gfx.lineStyle(2.2, Phaser.Display.Color.GetColor(r, g, b), edgeAlpha);
    this.gfx.strokeCircle(ox, oy, SR);

    // Inner crisp ring
    this.gfx.lineStyle(1, Phaser.Display.Color.GetColor(160, 220, 255), Math.min(edgeAlpha * 0.46, 0.4));
    this.gfx.strokeCircle(ox, oy, SR - 2);
  }

  _drawImpactFlashes() {
    const { r: cr, g: cg, b: cb } = this.colorFlash;
    const ox = this.owner.x, oy = this.owner.y;

    this._ripples.forEach(rp => {
      if (rp.alpha <= 0.55) return;
      const fa  = (rp.alpha - 0.55) / 0.45;
      const wx  = ox + rp.x;
      const wy  = oy + rp.y;

      // Bright white-blue core
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), fa * 0.9);
      this.gfx.fillCircle(wx, wy, 7 * fa);

      // Wider bloom
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(80, 160, 255), fa * 0.3);
      this.gfx.fillCircle(wx, wy, 18 * fa);
    });
  }
}


// =============================================================================
// EXAMPLE INTEGRATION — Phaser 3 Scene
// Remove or adapt this section for your actual game.
// =============================================================================

/*

class GameScene extends Phaser.Scene {
  create() {
    this.playerShip = this.physics.add.image(400, 300, 'player_ship');
    this.enemies    = [this.physics.add.image(600, 200, 'enemy_ship')];

    this.shield = new HexShield(this, this.playerShip, {
      shieldRadius: 52,    // px — should match your ship's collision radius
      hexSize:      10,    // px — smaller = more cells, finer detail
      rippleSpeed:  2.8,   // px/frame wavefront expansion rate
      rippleDecay:  0.016, // alpha lost per frame (lower = longer visible ripple)
      ambientMax:   0.06,  // opacity of the dim hex band around the ripple (0=off)
      gridFadeIn:   0.12,  // how fast the grid flashes on (~8 frames to full)
      gridFadeOut:  0.013, // how fast the grid fades after last ripple (~80 frames)
    });

    // Optionally adjust colors:
    // this.shield.colorEdge = { r: 120, g: 200, b: 255 }; // icier blue
    // this.shield.colorScene = { r: 20, g: 60, b: 180 };  // deeper ambient

    // Set up collision between enemy bullets and player ship
    this.physics.add.overlap(
      this.enemyBullets,
      this.playerShip,
      (ship, bullet) => {
        if (this.shieldHP > 0) {
          // Shield absorbs the hit
          this.shield.hit(bullet.x, bullet.y);
          this.shieldHP -= bullet.damage;
          bullet.destroy();
        } else {
          // No shield — take hull damage
          this.hullHP -= bullet.damage;
          bullet.destroy();
        }
      }
    );
  }

  update(time, delta) {
    this.shield.update(delta);
  }
}

*/
