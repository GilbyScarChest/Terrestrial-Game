/**
 * HomingMissile.js
 * Homing missile weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   A small missile sprite is launched toward the nearest enemy. It steers
 *   toward its target each frame using a configurable turn rate, accelerating
 *   from launch speed up to max speed. On contact with the target it detonates
 *   with a large layered fireball explosion and shockwave rings. If it fails
 *   to hit within a timeout period it self-destructs at its current position.
 *
 * USAGE:
 *   const weapon = new HomingMissile(scene, playerShip);
 *   weapon.fire(targetEnemy);    // launches a missile toward target
 *   weapon.update(delta);        // call inside your scene's update() loop
 *
 * DAMAGE DETECTION:
 *   Listen for the 'detonate' event to apply area damage:
 *   weapon.events.on('detonate', ({ x, y, radius }) => { ... })
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class HomingMissile {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.launchSpeed      = config.launchSpeed      ?? 2.5;   // initial px/frame speed
    this.maxSpeed         = config.maxSpeed         ?? 4.2;   // top speed in px/frame
    this.acceleration     = config.acceleration     ?? 0.04;  // speed increase per frame
    this.turnRate         = config.turnRate         ?? 0.045; // radians per frame max turn
    this.hitRadius        = config.hitRadius        ?? 14;    // px proximity for detonation
    this.timeoutFrames    = config.timeoutFrames    ?? 320;   // frames before self-destruct
    this.muzzleOffset     = config.muzzleOffset     ?? 20;    // px from ship center to launch
    this.missileScale     = config.missileScale     ?? 0.72;  // scale of missile sprite
    this.exhaustLength    = config.exhaustLength    ?? 80;    // max exhaust particle count
    this.explosionRadius  = config.explosionRadius  ?? 50;    // px — area damage radius
    this.autoLoop         = config.autoLoop         ?? false;
    this.idleDuration     = config.idleDuration     ?? 1500;  // ms between auto-loop shots

    // --- Internal state ---
    this._missile            = null;
    this._exhaustParticles   = [];
    this._explosionParticles = [];
    this._fireballRings      = [];
    this._shockwaves         = [];
    this._exploding          = false;
    this._explosionLife      = 0;
    this._idleTimer          = 0;
    this.loopTarget          = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Launch a missile toward a target GameObject (must have x, y). */
  fire(target) {
    const angle = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y, target.x, target.y
    );
    this._missile = {
      x:     this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y:     this.owner.y + Math.sin(angle) * this.muzzleOffset,
      vx:    Math.cos(angle) * this.launchSpeed,
      vy:    Math.sin(angle) * this.launchSpeed,
      angle,
      speed: this.launchSpeed,
      target,
      age:   0,
    };
    this._exhaustParticles = [];
    this._idleTimer        = 0;
  }

  /** Call every frame inside scene.update(). delta is ms since last frame. */
  update(delta = 16) {
    this.gfx.clear();

    // Auto-loop
    if (this.autoLoop && !this._missile && !this._exploding) {
      this._idleTimer += delta;
      if (this._idleTimer >= this.idleDuration && this.loopTarget) {
        this._idleTimer = 0;
        this.fire(this.loopTarget);
      }
    }

    if (this._missile)   this._updateMissile();
    if (this._exploding) this._updateExplosion(delta);
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — missile
  // ---------------------------------------------------------------------------

  _updateMissile() {
    const m = this._missile;
    m.age++;

    // Accelerate
    m.speed = Math.min(this.maxSpeed, m.speed + this.acceleration);

    // Steer toward target
    const targetAngle = Phaser.Math.Angle.Between(m.x, m.y, m.target.x, m.target.y);
    let diff = Phaser.Math.Angle.Wrap(targetAngle - m.angle);
    m.angle += Math.sign(diff) * Math.min(Math.abs(diff), this.turnRate);

    m.vx = Math.cos(m.angle) * m.speed;
    m.vy = Math.sin(m.angle) * m.speed;
    m.x += m.vx;
    m.y += m.vy;

    this._drawExhaust(m);
    this._drawMissileSprite(m);

    // Hit check
    const dist = Phaser.Math.Distance.Between(m.x, m.y, m.target.x, m.target.y);
    if (dist < this.hitRadius) {
      this._detonate(m.target.x, m.target.y);
      return;
    }

    // Timeout self-destruct
    if (m.age > this.timeoutFrames) {
      this._detonate(m.x, m.y);
    }
  }

  _detonate(x, y) {
    this._missile          = null;
    this._exhaustParticles = [];
    this._spawnExplosion(x, y);
    this.events.emit('detonate', { x, y, radius: this.explosionRadius });
  }

  _drawExhaust(m) {
    this._exhaustParticles.push({
      x:   m.x - Math.cos(m.angle) * 6,
      y:   m.y - Math.sin(m.angle) * 6,
      vx: -Math.cos(m.angle) * (Math.random() * 1.5 + 0.5) + (Math.random() - 0.5) * 1.2,
      vy: -Math.sin(m.angle) * (Math.random() * 1.5 + 0.5) + (Math.random() - 0.5) * 1.2,
      life: 1,
      size: Math.random() * 2.5 + 1.5,
    });
    if (this._exhaustParticles.length > this.exhaustLength) {
      this._exhaustParticles.shift();
    }

    for (let i = this._exhaustParticles.length - 1; i >= 0; i--) {
      const p = this._exhaustParticles[i];
      p.life -= 0.055;
      if (p.life <= 0) { this._exhaustParticles.splice(i, 1); continue; }
      p.x += p.vx;
      p.y += p.vy;
      // Smoke
      this.gfx.fillStyle(0xb48c50, p.life * 0.15);
      this.gfx.fillCircle(p.x, p.y, p.size * (1 + p.life * 0.5));
      // Flame
      if (p.life > 0.4) {
        this.gfx.fillStyle(0xff9828, (p.life - 0.4) * 0.6);
        this.gfx.fillCircle(p.x, p.y, p.size * p.life * 0.7);
      }
    }
  }

  _drawMissileSprite(m) {
    const S   = this.missileScale;
    const cos = Math.cos(m.angle);
    const sin = Math.sin(m.angle);

    // Helper: rotate local coords to world space
    const r = (lx, ly) => ({
      x: m.x + lx * cos - ly * sin,
      y: m.y + lx * sin + ly * cos,
    });

    // Lock reticle ahead of nose
    if (m.age > 20) {
      const lookX = m.x + cos * 28;
      const lookY = m.y + sin * 28;
      const pulse = 0.5 + Math.sin(m.age * 0.25) * 0.5;
      this.gfx.lineStyle(1, 0xff5040, pulse * 0.5);
      this.gfx.strokeCircle(lookX, lookY, 7);
    }

    // Engine glow
    this.gfx.fillStyle(0xffa028, 0.6);
    this.gfx.fillEllipse(
      m.x - cos * 5 * S,
      m.y - sin * 5 * S,
      10 * S, 5 * S
    );

    // Body
    const bodyPts = [
      r( 9*S,  0),
      r( 4*S, -2.5*S),
      r(-7*S, -2*S),
      r(-8*S,  0),
      r(-7*S,  2*S),
      r( 4*S,  2.5*S),
    ];
    this.gfx.fillStyle(0xc0c8d8, 1);
    this.gfx.fillPoints(bodyPts, true);
    this.gfx.lineStyle(0.7, 0xc8dcff, 0.5);
    this.gfx.strokePoints(bodyPts, true);

    // Nose cone
    this.gfx.fillStyle(0xe05030, 1);
    this.gfx.fillPoints([r(9*S, 0), r(13*S, 0), r(9*S, -2*S)], true);
    this.gfx.fillPoints([r(9*S, 0), r(13*S, 0), r(9*S,  2*S)], true);

    // Fins
    this.gfx.fillStyle(0x8898b0, 1);
    this.gfx.fillPoints([r(-7*S, -2*S), r(-11*S, -6*S), r(-8*S, -2*S)], true);
    this.gfx.fillPoints([r(-7*S,  2*S), r(-11*S,  6*S), r(-8*S,  2*S)], true);
  }

  // ---------------------------------------------------------------------------
  // Private — explosion
  // ---------------------------------------------------------------------------

  _spawnExplosion(x, y) {
    this._exploding         = true;
    this._explosionLife     = 0;
    this._explosionParticles= [];
    this._fireballRings     = [];
    this._shockwaves        = [];

    // Spark particles
    for (let i = 0; i < 28; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 4 + 1.5;
      this._explosionParticles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 1,
        size: Math.random() * 3.5 + 1.5,
        orange: Math.random() < 0.6,
      });
    }

    // Five offset fireball rings for volume
    for (let i = 0; i < 5; i++) {
      const ox = (Math.random() - 0.5) * 18;
      const oy = (Math.random() - 0.5) * 18;
      this._fireballRings.push({
        x: x + ox, y: y + oy,
        life: 1,
        maxR: 28 + Math.random() * 22,
        delay: i * 6,
      });
    }

    this._shockwaves.push({ x, y, r: 0, life: 1, delay: 0  });
    this._shockwaves.push({ x, y, r: 0, life: 1, delay: 10 });
  }

  _updateExplosion(delta) {
    this._explosionLife++;

    // Layered fireball rings
    this._fireballRings.forEach(fb => {
      if (fb.delay > 0) { fb.delay--; return; }
      fb.life -= 0.025;
      if (fb.life <= 0) return;
      const age = 1 - fb.life;
      const a   = age < 0.15 ? age / 0.15 : Math.max(0, 1 - (age - 0.15) / 0.85);
      const r   = fb.maxR * Math.min(age * 3, 1);

      this.gfx.fillStyle(0x3c1e0a, a * 0.35);  // dark smoke
      this.gfx.fillCircle(fb.x, fb.y, r * 1.3);
      this.gfx.fillStyle(0xc83c0a, a * 0.6);   // outer red fire
      this.gfx.fillCircle(fb.x, fb.y, r);
      this.gfx.fillStyle(0xff8c14, a * 0.8);   // orange
      this.gfx.fillCircle(fb.x, fb.y, r * 0.72);
      this.gfx.fillStyle(0xffdc3c, a * 0.9);   // yellow
      this.gfx.fillCircle(fb.x, fb.y, r * 0.45);
      this.gfx.fillStyle(0xffffc8, a * 0.95);  // white-hot core
      this.gfx.fillCircle(fb.x, fb.y, r * 0.22);
    });

    // Shockwave rings
    for (let i = this._shockwaves.length - 1; i >= 0; i--) {
      const sw = this._shockwaves[i];
      if (sw.delay > 0) { sw.delay--; continue; }
      sw.r    += 3.2 * (delta / 16);
      sw.life -= 0.036 * (delta / 16);
      if (sw.life <= 0) { this._shockwaves.splice(i, 1); continue; }
      this.gfx.lineStyle(2, 0xffb450, sw.life * 0.5);
      this.gfx.strokeCircle(sw.x, sw.y, sw.r);
    }

    // Spark particles
    for (let i = this._explosionParticles.length - 1; i >= 0; i--) {
      const p = this._explosionParticles[i];
      p.life -= 0.022 * (delta / 16);
      if (p.life <= 0) { this._explosionParticles.splice(i, 1); continue; }
      p.x  += p.vx * (delta / 16);
      p.y  += p.vy * (delta / 16);
      p.vx *= Math.pow(0.96, delta / 16);
      p.vy *= Math.pow(0.96, delta / 16);
      this.gfx.fillStyle(p.orange ? 0xff8c1e : 0xffe650, p.life * 0.85);
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
    }

    // Done check
    const allFbDone   = this._fireballRings.every(fb => fb.life <= 0);
    const allSwDone   = this._shockwaves.length === 0;
    const allPartDone = this._explosionParticles.length === 0;
    if (allFbDone && allSwDone && allPartDone) {
      this._exploding     = false;
      this._fireballRings = [];
    }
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

    this.weapon = new HomingMissile(this, this.playerShip, {
      launchSpeed:     2.5,   // px/frame initial speed
      maxSpeed:        4.2,   // px/frame top speed
      turnRate:        0.045, // radians/frame steering
      timeoutFrames:   320,   // frames before self-destruct if no hit
      explosionRadius: 50,    // px area damage radius
      autoLoop:        false,
    });

    // Apply area damage on detonation
    this.weapon.events.on('detonate', ({ x, y, radius }) => {
      this.enemies.forEach(enemy => {
        const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
        if (dist <= radius) {
          const falloff = 1 - (dist / radius);
          enemy.takeDamage(50 * falloff);
        }
      });
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    // Fire at nearest enemy on spacebar
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      const nearest = this.enemies.reduce((closest, e) => {
        const d = Phaser.Math.Distance.Between(
          this.playerShip.x, this.playerShip.y, e.x, e.y
        );
        return d < closest.dist ? { enemy: e, dist: d } : closest;
      }, { enemy: null, dist: Infinity });

      if (nearest.enemy) this.weapon.fire(nearest.enemy);
    }

    this.weapon.update(delta);
  }
}

*/
