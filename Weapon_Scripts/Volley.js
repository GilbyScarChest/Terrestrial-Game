/**
 * Volley.js
 * Broadside volley weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Fires a wide horizontal line of 10 bolts in a staggered broadside sweep,
 *   left to right. Each bolt and its muzzle flash spawn simultaneously from
 *   the exact same position, so the flash and the departing bolt are always
 *   perfectly in sync. The outermost bolts angle very slightly inward so the
 *   volley converges as it travels. Short range — devastating in a corridor,
 *   useless at distance. Good for a broadside/naval-style faction.
 *
 * USAGE:
 *   const weapon = new Volley(scene, playerShip);
 *   weapon.fire(targetEnemy);    // fires the staggered broadside
 *   weapon.update(delta);        // call inside scene.update()
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('boltHit', ({ enemy, boltIndex }) => { })
 *   Fires once per bolt that contacts the enemy. boltIndex (0 = leftmost,
 *   BOLT_COUNT-1 = rightmost) is provided so you can vary damage by position
 *   if desired (e.g. center bolts deal more damage).
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class Volley {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.boltCount      = config.boltCount      ?? 10;    // bolts in the broadside
    this.boltSpeed      = config.boltSpeed      ?? 6.2;   // px/frame
    this.volleySpread   = config.volleySpread   ?? 180;   // px total width of the line
    this.maxDistance    = config.maxDistance    ?? 320;   // px before bolts despawn
    this.hitRadius      = config.hitRadius      ?? 13;    // px for enemy hit detection
    this.convergence    = config.convergence    ?? 0.12;  // radians — outer bolts angle inward
    this.staggerFrames  = config.staggerFrames  ?? 2.5;   // frames between each bolt firing
    this.muzzleOffset   = config.muzzleOffset   ?? 18;    // px from ship center to muzzle line
    this.trailLength    = config.trailLength    ?? 12;    // trail point history per bolt
    this.autoLoop       = config.autoLoop       ?? false;
    this.idleDuration   = config.idleDuration   ?? 1400;  // ms between auto-loop shots

    // --- Internal state ---
    this._boltQueue       = [];  // scheduled bolts not yet spawned
    this._bolts           = [];  // live bolts in flight
    this._muzzleFlashes   = [];
    this._impactParticles = [];
    this._volleyFrame     = 0;   // frame counter within the current firing sequence
    this._active          = false;
    this._idleTimer       = 0;
    this.loopTarget       = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Fire the broadside volley aimed toward a target GameObject (must have x, y). */
  fire(target) {
    if (this._active) return; // prevent overlap
    const aimAngle  = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y, target.x, target.y
    );
    const perpAngle = aimAngle + Math.PI / 2;

    this._boltQueue = [];
    for (let i = 0; i < this.boltCount; i++) {
      const frac      = this.boltCount > 1 ? (i / (this.boltCount - 1)) - 0.5 : 0;
      const offset    = frac * this.volleySpread;
      const sx        = this.owner.x + Math.cos(aimAngle) * this.muzzleOffset
                        + Math.cos(perpAngle) * offset;
      const sy        = this.owner.y + Math.sin(aimAngle) * this.muzzleOffset
                        + Math.sin(perpAngle) * offset;
      const boltAngle = aimAngle - frac * this.convergence;

      this._boltQueue.push({
        spawnAt:   i * this.staggerFrames,
        sx, sy, boltAngle,
        index: i,
        target,
      });
    }

    this._volleyFrame = 0;
    this._active      = true;
    this._idleTimer   = 0;
  }

  /** Returns true while the volley is active (bolts queued or in flight). */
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

    if (this._active) {
      this._volleyFrame++;
      this._trySpawnQueued();
    }

    this._updateBolts();
    this._updateMuzzleFlashes();
    this._updateImpactParticles();

    const allDone = this._boltQueue.length === 0
      && this._bolts.every(b => b.dead)
      && this._impactParticles.length === 0
      && this._muzzleFlashes.length === 0;

    if (allDone && this._active) {
      this._bolts  = [];
      this._active = false;
    }
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — bolt spawning
  // ---------------------------------------------------------------------------

  _trySpawnQueued() {
    for (let i = this._boltQueue.length - 1; i >= 0; i--) {
      const q = this._boltQueue[i];
      if (this._volleyFrame >= q.spawnAt) {
        // Bolt and muzzle flash spawn at the exact same position and same moment
        this._bolts.push({
          x:     q.sx, y: q.sy,
          vx:    Math.cos(q.boltAngle) * this.boltSpeed,
          vy:    Math.sin(q.boltAngle) * this.boltSpeed,
          angle: q.boltAngle,
          trail: [],
          dist:  0,
          dead:  false,
          index: q.index,
          target: q.target,
        });
        this._muzzleFlashes.push({
          x: q.sx, y: q.sy,
          life:  1,
          index: q.index,
        });
        this._boltQueue.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Private — bolts
  // ---------------------------------------------------------------------------

  _updateBolts() {
    const W = this.scene.sys.canvas.width;
    const H = this.scene.sys.canvas.height;

    this._bolts.forEach(b => {
      if (b.dead) return;

      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > this.trailLength) b.trail.shift();

      b.x += b.vx; b.y += b.vy;
      b.dist += this.boltSpeed;

      // Hit target
      const dist = Phaser.Math.Distance.Between(b.x, b.y, b.target.x, b.target.y);
      if (dist < this.hitRadius) {
        this._spawnImpact(b.target.x, b.target.y, b.index);
        this.events.emit('boltHit', { enemy: b.target, boltIndex: b.index });
        b.dead = true;
        return;
      }

      // Max distance or off-screen despawn
      if (b.dist >= this.maxDistance
        || b.x < -10 || b.x > W+10
        || b.y < -10 || b.y > H+10) {
        b.dead = true;
        return;
      }

      const { r, g, b: bc } = this._boltColor(b.index);

      // Trail
      b.trail.forEach((p, j) => {
        const s = j / b.trail.length;
        this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, bc), s * 0.35);
        this.gfx.fillCircle(p.x, p.y, 2.5 * s);
      });

      // Bolt body — pointed diamond needle, drawn via native canvas for rotation
      const nCtx = this.scene.sys.canvas.getContext('2d');
      nCtx.save();
      nCtx.translate(b.x, b.y);
      nCtx.rotate(b.angle);

      // Outer glow
      nCtx.beginPath(); nCtx.ellipse(0, 0, 10, 2.8, 0, 0, Math.PI*2);
      nCtx.fillStyle = `rgba(${r},${g},${bc},0.18)`; nCtx.fill();

      // Diamond body
      nCtx.beginPath();
      nCtx.moveTo( 8,    0);
      nCtx.lineTo( 1.5, -1.2);
      nCtx.lineTo(-7,    0);
      nCtx.lineTo( 1.5,  1.2);
      nCtx.closePath();
      nCtx.fillStyle = `rgba(${r},${g},${bc},0.9)`; nCtx.fill();

      // Hot center spine
      nCtx.beginPath(); nCtx.moveTo(7, 0); nCtx.lineTo(-6, 0);
      nCtx.strokeStyle = 'rgba(255,255,230,0.9)';
      nCtx.lineWidth = 0.8; nCtx.lineCap = 'round'; nCtx.stroke();

      // Tip flare
      nCtx.beginPath(); nCtx.arc(8, 0, 1.4, 0, Math.PI*2);
      nCtx.fillStyle = 'rgba(255,255,220,1)'; nCtx.fill();

      nCtx.restore();
    });
  }

  // ---------------------------------------------------------------------------
  // Private — impact
  // ---------------------------------------------------------------------------

  _spawnImpact(x, y, index) {
    const { r, g, b } = this._boltColor(index);
    for (let k = 0; k < 7; k++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 3.5 + 1;
      this._impactParticles.push({
        x, y,
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        life: 1, size: Math.random() * 2 + 0.8,
        r, g, b,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Private — particles
  // ---------------------------------------------------------------------------

  _updateMuzzleFlashes() {
    for (let i = this._muzzleFlashes.length - 1; i >= 0; i--) {
      const m = this._muzzleFlashes[i];
      m.life -= 0.14;
      if (m.life <= 0) { this._muzzleFlashes.splice(i, 1); continue; }
      const { r, g, b } = this._boltColor(m.index);
      // Flash at the exact bolt spawn position
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), m.life * 0.55);
      this.gfx.fillCircle(m.x, m.y, m.life * 13);
      this.gfx.fillStyle(0xffffd2, m.life * 0.92);
      this.gfx.fillCircle(m.x, m.y, m.life * 5);
    }
  }

  _updateImpactParticles() {
    for (let i = this._impactParticles.length - 1; i >= 0; i--) {
      const p = this._impactParticles[i];
      p.life -= 0.05;
      if (p.life <= 0) { this._impactParticles.splice(i, 1); continue; }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.94; p.vy *= 0.94;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(p.r, p.g, p.b), p.life * 0.85);
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
    }
  }

  // ---------------------------------------------------------------------------
  // Private — color
  // ---------------------------------------------------------------------------

  /**
   * Color gradient across the bolt line.
   * Center bolts: hot white-yellow. Edge bolts: amber-orange.
   */
  _boltColor(index) {
    const center = (this.boltCount - 1) / 2;
    const dist   = Math.abs(index - center) / Math.max(center, 1);
    return {
      r: 255,
      g: Math.round(200 - dist * 80),
      b: Math.round(80  + dist * 60),
    };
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
    this.enemies    = [this.add.image(500, 300, 'enemy_ship')];

    this.weapon = new Volley(this, this.playerShip, {
      boltCount:     10,     // bolts per broadside
      volleySpread:  180,    // px total width of the line
      maxDistance:   320,    // px — short range weapon
      staggerFrames: 2.5,    // frames between each bolt spawning
      convergence:   0.12,   // how much outer bolts angle inward
      autoLoop:      false,
    });

    // Each bolt that connects fires this event
    // boltIndex 0 = leftmost, boltCount-1 = rightmost
    // Center bolts (near boltCount/2) could deal bonus damage
    this.weapon.events.on('boltHit', ({ enemy, boltIndex }) => {
      const center      = (this.weapon.boltCount - 1) / 2;
      const centerBonus = 1 - Math.abs(boltIndex - center) / center * 0.3;
      enemy.takeDamage(12 * centerBonus); // center bolts hit harder
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.weapon.fire(this.enemies[0]);
    }
    this.weapon.update(delta);
  }
}

*/
