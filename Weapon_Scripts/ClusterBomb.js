/**
 * ClusterBomb.js
 * Cluster bomb weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   A tiny, barely-visible projectile is launched toward a target position.
 *   When it arrives, it detonates into 5 successive sub-explosions scattered
 *   randomly within a small diameter area, each dealing area damage.
 *   Sub-explosions fire with a short stagger delay between them for a
 *   satisfying chain-detonation feel.
 *
 * USAGE:
 *   const weapon = new ClusterBomb(scene, playerShip);
 *   weapon.fire(targetPoint);         // {x, y} — fires toward this position
 *   weapon.update(delta);             // call inside your scene's update() loop
 *
 * DAMAGE DETECTION:
 *   Each sub-explosion emits an 'explosion' event you can listen to:
 *   weapon.events.on('explosion', ({ x, y, radius }) => { ... })
 *   Apply area damage to any enemies within radius of (x, y).
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class ClusterBomb {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.subBlastCount    = config.subBlastCount    ?? 5;     // number of sub-explosions
    this.blastInterval    = config.blastInterval    ?? 110;   // ms between each sub-blast
    this.blastIntervalJitter = config.blastIntervalJitter ?? 40; // ms random jitter added per blast
    this.scatterRadius    = config.scatterRadius    ?? 22;    // px — half-width of scatter area
    this.explosionRadius  = config.explosionRadius  ?? 18;    // base px radius of each fireball
    this.explosionRadiusJitter = config.explosionRadiusJitter ?? 10; // px random added per blast
    this.projectileSpeed  = config.projectileSpeed  ?? 220;   // px per second
    this.projectileArrivalDist = config.projectileArrivalDist ?? 18; // px to target before detonating
    this.muzzleOffset     = config.muzzleOffset     ?? 18;    // px from ship center to launch point
    this.smokeTrailLength = config.smokeTrailLength ?? 40;    // max smoke trail positions kept
    this.autoLoop         = config.autoLoop         ?? false; // loop for previews
    this.idleDuration     = config.idleDuration     ?? 1300;  // ms between auto-loop shots

    // Explosion colors (orange/yellow fireball by default)
    this.colorFireCore  = config.colorFireCore  ?? { r: 255, g: 255, b: 200 };
    this.colorFireMid   = config.colorFireMid   ?? { r: 255, g: 180, b: 40  };
    this.colorFireOuter = config.colorFireOuter ?? { r: 220, g: 80,  b: 20  };
    this.colorDebris    = config.colorDebris    ?? { r: 200, g: 120, b: 40  };
    this.colorShockwave = config.colorShockwave ?? { r: 255, g: 180, b: 60  };
    this.colorSmoke     = config.colorSmoke     ?? { r: 180, g: 140, b: 80  };

    // --- Internal state ---
    this._projectile    = null;
    this._subExplosions = [];
    this._debris        = [];
    this._shockwaves    = [];
    this._smokeTrail    = [];
    this._active        = false;
    this._idleTimer     = 0;
    this.loopTarget     = null; // set this for autoLoop target

    // Event emitter for damage callbacks
    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Fire the cluster bomb toward a target position {x, y} or GameObject with x, y.
   */
  fire(target) {
    const tx = target.x ?? target.x;
    const ty = target.y ?? target.y;
    const angle = Phaser.Math.Angle.Between(this.owner.x, this.owner.y, tx, ty);

    this._projectile = {
      x:  this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y:  this.owner.y + Math.sin(angle) * this.muzzleOffset,
      vx: Math.cos(angle) * this.projectileSpeed,
      vy: Math.sin(angle) * this.projectileSpeed,
      tx, ty,
    };
    this._smokeTrail    = [];
    this._subExplosions = [];
    this._debris        = [];
    this._shockwaves    = [];
    this._active        = true;
    this._idleTimer     = 0;
  }

  /** Call every frame inside scene.update(). delta is ms since last frame. */
  update(delta = 16) {
    this.gfx.clear();

    // Auto-loop
    if (this.autoLoop && !this._active) {
      this._idleTimer += delta;
      if (this._idleTimer >= this.idleDuration && this.loopTarget) {
        this.fire(this.loopTarget);
      }
    }

    if (!this._active) return;

    const dtSec = delta / 1000;

    // --- Projectile ---
    if (this._projectile) {
      this._updateProjectile(dtSec);
    }

    // --- Sub-explosions ---
    let allExpDone = true;
    this._subExplosions.forEach(exp => {
      exp.delay -= delta;
      if (exp.delay > 0) { allExpDone = false; return; }
      exp.life += delta / 1000 * 0.042 * 60; // normalize to ~60fps rate
      if (exp.life < exp.maxLife) allExpDone = false;
      this._drawExplosion(exp);
    });

    // --- Shockwaves ---
    this._shockwaves.forEach(sw => {
      if (sw.delay > 0) return;
      sw.r    += 1.8 * (delta / 16);
      sw.life -= 0.04 * (delta / 16);
      if (sw.life <= 0) return;
      const { r, g, b } = this.colorShockwave;
      this.gfx.lineStyle(1.2, Phaser.Display.Color.GetColor(r, g, b), sw.life * 0.35);
      this.gfx.strokeCircle(sw.x, sw.y, sw.r);
    });

    // --- Debris ---
    for (let i = this._debris.length - 1; i >= 0; i--) {
      const d = this._debris[i];
      if (d.delay > 0) { d.delay -= delta; continue; }
      d.life -= 0.025 * (delta / 16);
      if (d.life <= 0) { this._debris.splice(i, 1); continue; }
      d.x += d.vx * (delta / 16);
      d.y += d.vy * (delta / 16);
      d.vx *= Math.pow(0.97, delta / 16);
      d.vy *= Math.pow(0.97, delta / 16);
      const { r, g, b } = this.colorDebris;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), d.life * 0.7);
      this.gfx.fillCircle(d.x, d.y, d.size * d.life);
    }

    // Done when all effects have cleared
    const allShockDone  = this._shockwaves.every(sw => sw.life <= 0);
    const allDebrisDone = this._debris.length === 0;
    if (allExpDone && allShockDone && allDebrisDone && !this._projectile) {
      this._active = false;
    }
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  _updateProjectile(dtSec) {
    const p = this._projectile;

    // Smoke trail
    this._smokeTrail.push({ x: p.x, y: p.y, life: 1, r: Math.random() * 3 + 2 });
    if (this._smokeTrail.length > this.smokeTrailLength) this._smokeTrail.shift();

    this._smokeTrail.forEach(s => {
      s.life -= 0.025;
      if (s.life <= 0) return;
      const { r, g, b } = this.colorSmoke;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), s.life * 0.18);
      this.gfx.fillCircle(s.x, s.y, s.r * (1 - s.life * 0.3));
    });

    p.x += p.vx * dtSec;
    p.y += p.vy * dtSec;

    // Tiny faint projectile dot
    this.gfx.fillStyle(0xffc850, 0.5);
    this.gfx.fillCircle(p.x, p.y, 3.5);
    this.gfx.fillStyle(0xfff0b0, 0.9);
    this.gfx.fillCircle(p.x, p.y, 1.5);

    // Arrival check
    const dist = Phaser.Math.Distance.Between(p.x, p.y, p.tx, p.ty);
    if (dist < this.projectileArrivalDist) {
      this._spawnCluster(p.x, p.y);
      this._projectile = null;
      this._smokeTrail = [];
    }
  }

  _spawnCluster(x, y) {
    for (let i = 0; i < this.subBlastCount; i++) {
      const delay  = i * this.blastInterval + Math.random() * this.blastIntervalJitter;
      const ox     = (Math.random() - 0.5) * this.scatterRadius * 2;
      const oy     = (Math.random() - 0.5) * this.scatterRadius * 2;
      const bx     = x + ox;
      const by     = y + oy;
      const radius = this.explosionRadius + Math.random() * this.explosionRadiusJitter;

      this._subExplosions.push({
        x: bx, y: by, delay,
        life: 0, maxLife: 1,
        radius,
        particles: Array.from({ length: 10 }, () => ({
          angle: Math.random() * Math.PI * 2,
          speed: Math.random() * 2.8 + 1.2,
          size:  Math.random() * 2.5 + 0.8,
          orange: Math.random() < 0.5,
        })),
      });

      // Debris chunks
      for (let d = 0; d < 3; d++) {
        this._debris.push({
          x: bx, y: by,
          vx: (Math.random() - 0.5) * 4,
          vy: (Math.random() - 0.5) * 4,
          life: 1,
          size: Math.random() * 2 + 0.8,
          delay,
        });
      }

      this._shockwaves.push({ x: bx, y: by, delay, life: 1, r: 0 });

      // Emit damage event for game logic
      const capturedDelay = delay;
      const capturedRadius = radius;
      this.scene.time.delayedCall(capturedDelay, () => {
        this.events.emit('explosion', { x: bx, y: by, radius: capturedRadius });
      });
    }
  }

  _drawExplosion(exp) {
    const a = exp.life < 0.3
      ? exp.life / 0.3
      : Math.max(0, 1 - (exp.life - 0.3) / 0.7);
    if (a <= 0) return;

    const rOuter = exp.radius * Math.min(exp.life * 2.5, 1);

    // Fireball — drawn via fillStyle layers since Graphics doesn't support radial gradients natively
    // Layer 1: outer dark red
    const { r: or, g: og, b: ob } = this.colorFireOuter;
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(or, og, ob), a * 0.6);
    this.gfx.fillCircle(exp.x, exp.y, rOuter);

    // Layer 2: mid orange
    const { r: mr, g: mg, b: mb } = this.colorFireMid;
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(mr, mg, mb), a * 0.75);
    this.gfx.fillCircle(exp.x, exp.y, rOuter * 0.7);

    // Layer 3: hot white-yellow core
    const { r: cr, g: cg, b: cb } = this.colorFireCore;
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), a * 0.9);
    this.gfx.fillCircle(exp.x, exp.y, rOuter * 0.35);

    // Particles
    exp.particles.forEach(p => {
      const px = exp.x + Math.cos(p.angle) * p.speed * exp.life * 28;
      const py = exp.y + Math.sin(p.angle) * p.speed * exp.life * 28;
      this.gfx.fillStyle(
        p.orange
          ? Phaser.Display.Color.GetColor(255, 140, 30)
          : Phaser.Display.Color.GetColor(255, 230, 80),
        a * 0.8
      );
      this.gfx.fillCircle(px, py, p.size * (1 - exp.life * 0.6));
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
    this.playerShip = this.add.image(400, 300, 'player_ship');
    this.enemies    = [this.add.image(600, 200, 'enemy_ship')];

    this.weapon = new ClusterBomb(this, this.playerShip, {
      subBlastCount:   5,    // number of sub-explosions
      scatterRadius:   22,   // px — half-width of scatter area
      explosionRadius: 18,   // px — base fireball size
      blastInterval:   110,  // ms between each sub-blast
      projectileSpeed: 220,  // px/sec
      autoLoop:        false,
    });

    // Listen for each sub-explosion to apply area damage
    this.weapon.events.on('explosion', ({ x, y, radius }) => {
      this.enemies.forEach(enemy => {
        const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
        if (dist <= radius) {
          const falloff = 1 - (dist / radius); // full damage at center, less at edge
          enemy.takeDamage(30 * falloff);
        }
      });
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      // Fire toward nearest enemy, or toward a pointer position
      this.weapon.fire(this.enemies[0]);
    }
    this.weapon.update(delta);
  }
}

*/
