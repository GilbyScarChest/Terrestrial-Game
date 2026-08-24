/**
 * GravityWell.js
 * Gravity well weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   A slow-moving graviton orb is launched toward the target. It deploys at
 *   a configurable fraction of the distance to the target (default 85%), then
 *   becomes a stationary gravity well that pulls nearby enemy ships toward its
 *   center, dealing passive damage while they are in the field. After its
 *   duration expires it detonates in a purple burst of energy.
 *
 * USAGE:
 *   const weapon = new GravityWell(scene, playerShip);
 *   weapon.fire(targetEnemy);         // launches orb toward target
 *   weapon.update(delta);             // call inside scene.update()
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('pull',     ({ enemy, force }) => { })  — fires each frame per pulled enemy
 *   weapon.events.on('detonate', ({ x, y, radius }) => { })  — fires on well expiry
 *
 * GRAVITY PULL:
 *   Call weapon.applyPull(enemyList) each frame while the well is active.
 *   It returns a map of { enemy -> { dx, dy, force } } for enemies in range.
 *   Apply the force to your enemy's velocity in your own physics step.
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class GravityWell {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.orbSpeed         = config.orbSpeed         ?? 2.8;   // px/frame orb travel speed
    this.deployFraction   = config.deployFraction   ?? 0.85;  // 0-1 fraction of dist to target
    this.pullRadius       = config.pullRadius       ?? 90;    // px — field of influence
    this.pullStrength     = config.pullStrength     ?? 1.2;   // base force applied per frame
    this.wellDuration     = config.wellDuration     ?? 180;   // frames well stays active
    this.detonateRadius   = config.detonateRadius   ?? 60;    // px — area damage on expiry
    this.muzzleOffset     = config.muzzleOffset     ?? 20;    // px from ship center to launch
    this.ringParticleCount= config.ringParticleCount?? 24;    // orbiting particles around well
    this.lensingCount     = config.lensingCount     ?? 12;    // lensing streak count
    this.autoLoop         = config.autoLoop         ?? false;
    this.idleDuration     = config.idleDuration     ?? 1400;  // ms between auto-loop shots

    // Colors (purple spectrum by default)
    this.colorOrb       = config.colorOrb       ?? { r: 200, g: 120, b: 255 };
    this.colorWell      = config.colorWell      ?? { r: 160, g: 80,  b: 255 };
    this.colorLensing   = config.colorLensing   ?? { r: 200, g: 140, b: 255 };
    this.colorBurst     = config.colorBurst     ?? { r: 180, g: 80,  b: 255 };

    // --- Internal state ---
    this._orb               = null;
    this._well              = null;
    this._wellLife          = 0;
    this._wellRingParticles = [];
    this._lensingStreaks    = [];
    this._burstParticles    = [];
    this._idleTimer         = 0;
    this._phase             = 'idle'; // 'idle' | 'orb' | 'well'
    this.loopTarget         = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Launch the gravity well orb toward a target GameObject (must have x, y). */
  fire(target) {
    const angle    = Phaser.Math.Angle.Between(this.owner.x, this.owner.y, target.x, target.y);
    const fullDist = Phaser.Math.Distance.Between(this.owner.x, this.owner.y, target.x, target.y);
    const deployDist = fullDist * this.deployFraction;

    this._orb = {
      x:       this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y:       this.owner.y + Math.sin(angle) * this.muzzleOffset,
      vx:      Math.cos(angle) * this.orbSpeed,
      vy:      Math.sin(angle) * this.orbSpeed,
      angle,
      targetX: this.owner.x + Math.cos(angle) * deployDist,
      targetY: this.owner.y + Math.sin(angle) * deployDist,
      trail:   [],
      age:     0,
    };
    this._phase     = 'orb';
    this._idleTimer = 0;
  }

  /**
   * Apply gravitational pull to a list of enemies each frame while well is active.
   * Returns array of pull results: [{ enemy, dx, dy, force }, ...]
   * Apply dx/dy to each enemy's velocity in your physics step.
   * @param {Array} enemies - Array of GameObjects with x, y properties
   */
  applyPull(enemies) {
    if (!this._well) return [];
    const results = [];
    enemies.forEach(enemy => {
      const dx   = this._well.x - enemy.x;
      const dy   = this._well.y - enemy.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < this.pullRadius && dist > 1) {
        const force = this.pullStrength * (1 - dist / this.pullRadius);
        const nx    = dx / dist;
        const ny    = dy / dist;
        results.push({ enemy, dx: nx * force, dy: ny * force, force });
        this.events.emit('pull', { enemy, force });
      }
    });
    return results;
  }

  /** Returns true while the well is deployed and active. */
  get isActive() { return this._well !== null; }

  /** Call every frame inside scene.update(). delta is ms since last frame. */
  update(delta = 16) {
    this.gfx.clear();

    // Auto-loop
    if (this.autoLoop && this._phase === 'idle') {
      this._idleTimer += delta;
      if (this._idleTimer >= this.idleDuration && this.loopTarget) {
        this._idleTimer = 0;
        this.fire(this.loopTarget);
      }
    }

    if (this._orb)  this._updateOrb();
    if (this._well) this._updateWell(delta);
    this._updateBurstParticles();
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — orb
  // ---------------------------------------------------------------------------

  _updateOrb() {
    const o = this._orb;
    o.age++;
    o.trail.push({ x: o.x, y: o.y });
    if (o.trail.length > 20) o.trail.shift();
    o.x += o.vx;
    o.y += o.vy;

    // Trail
    o.trail.forEach((p, i) => {
      const s = i / o.trail.length;
      const { r, g, b } = this.colorOrb;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), s * 0.4);
      this.gfx.fillCircle(p.x, p.y, 4 * s);
    });

    // Outer glow
    const { r: or, g: og, b: ob } = this.colorOrb;
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(or, og, ob), 0.3);
    this.gfx.fillCircle(o.x, o.y, 16);

    // Spinning rings — drawn via manual ellipse rotation using canvas directly
    // since Phaser Graphics doesn't expose ctx.save/rotate. Access scene canvas:
    const canvas = this.scene.sys.canvas;
    const nativeCtx = canvas.getContext('2d');
    nativeCtx.save();
    nativeCtx.translate(o.x, o.y);
    for (let ring = 0; ring < 3; ring++) {
      nativeCtx.beginPath();
      nativeCtx.ellipse(0, 0, 7 - ring * 1.5, 3 - ring * 0.5,
        o.age * 0.12 + ring * 1.1, 0, Math.PI * 2);
      nativeCtx.strokeStyle = `rgba(${180 + ring * 20},${80 + ring * 30},255,${0.8 - ring * 0.15})`;
      nativeCtx.lineWidth = 1.2 - ring * 0.3;
      nativeCtx.stroke();
    }
    nativeCtx.restore();

    // Core
    this.gfx.fillStyle(0xe6b4ff, 0.95);
    this.gfx.fillCircle(o.x, o.y, 3);

    // Arrival check
    const dist = Phaser.Math.Distance.Between(o.x, o.y, o.targetX, o.targetY);
    if (dist < 10 || o.age > 220) {
      this._deployWell(o.x, o.y);
    }
  }

  _deployWell(x, y) {
    this._orb   = null;
    this._well  = { x, y };
    this._wellLife = 0;
    this._wellRingParticles = [];
    this._lensingStreaks    = [];
    this._phase = 'well';

    // Orbiting ring particles
    for (let i = 0; i < this.ringParticleCount; i++) {
      const a = (i / this.ringParticleCount) * Math.PI * 2;
      this._wellRingParticles.push({
        angle: a,
        r:     18 + Math.random() * 14,
        speed: (Math.random() * 0.04 + 0.03) * (Math.random() < 0.5 ? 1 : -1),
        size:  Math.random() * 1.8 + 0.6,
      });
    }

    // Lensing streaks
    for (let i = 0; i < this.lensingCount; i++) {
      this._lensingStreaks.push({
        angle: Math.random() * Math.PI * 2,
        r:     22 + Math.random() * 18,
        len:   Math.random() * 14 + 6,
        speed: 0.02 + Math.random() * 0.03,
        alpha: Math.random() * 0.5 + 0.3,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Private — well
  // ---------------------------------------------------------------------------

  _updateWell(delta) {
    this._wellLife++;
    const progress = this._wellLife / this.wellDuration;
    const alpha    = progress < 0.1 ? progress / 0.1
      : progress > 0.85 ? (1 - progress) / 0.15 : 1;

    const wx = this._well.x;
    const wy = this._well.y;
    const { r: wr, g: wg, b: wb } = this.colorWell;
    const wellColor = Phaser.Display.Color.GetColor(wr, wg, wb);

    // Inward-pulsing distortion rings
    for (let ring = 0; ring < 4; ring++) {
      const ph   = ((this._wellLife * 0.04 / (delta / 16) + ring * 0.25) % 1 + 1) % 1;
      const r    = this.pullRadius * (1 - ph);
      const a    = Math.sin(ph * Math.PI) * alpha * 0.18;
      this.gfx.lineStyle(1.5, wellColor, a);
      this.gfx.strokeCircle(wx, wy, r);
    }

    // Lensing streaks
    const { r: lr, g: lg, b: lb } = this.colorLensing;
    const lensingColor = Phaser.Display.Color.GetColor(lr, lg, lb);
    this._lensingStreaks.forEach(s => {
      s.angle += s.speed;
      const sx = wx + Math.cos(s.angle) * s.r;
      const sy = wy + Math.sin(s.angle) * s.r;
      const ex = wx + Math.cos(s.angle + 0.3) * (s.r - s.len * 0.5);
      const ey = wy + Math.sin(s.angle + 0.3) * (s.r - s.len * 0.5);
      this.gfx.lineStyle(1, lensingColor, s.alpha * alpha * 0.6);
      this.gfx.beginPath();
      this.gfx.moveTo(sx, sy);
      this.gfx.lineTo(ex, ey);
      this.gfx.strokePath();
    });

    // Orbiting ring particles
    this._wellRingParticles.forEach(p => {
      p.angle += p.speed;
      const px = wx + Math.cos(p.angle) * p.r;
      const py = wy + Math.sin(p.angle) * p.r;
      this.gfx.fillStyle(wellColor, alpha * 0.8);
      this.gfx.fillCircle(px, py, p.size);
    });

    // Central singularity core (layered circles)
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(100, 20, 200), alpha * 0.4);
    this.gfx.fillCircle(wx, wy, 14);
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(200, 120, 255), alpha * 0.7);
    this.gfx.fillCircle(wx, wy, 9);
    this.gfx.fillStyle(0xffffff, alpha * 0.9);
    this.gfx.fillCircle(wx, wy, 4);

    // Pulsing ring
    const pulseR = 8 + Math.sin(this._wellLife * 0.2) * 3;
    this.gfx.lineStyle(1.5, Phaser.Display.Color.GetColor(220, 160, 255), alpha * 0.6);
    this.gfx.strokeCircle(wx, wy, pulseR);

    // Ambient inward-streaming particles
    if (Math.random() < 0.4) {
      const a  = Math.random() * Math.PI * 2;
      const r  = this.pullRadius * (0.7 + Math.random() * 0.3);
      const { r: br, g: bg, b: bb } = this.colorBurst;
      this._burstParticles.push({
        x:      wx + Math.cos(a) * r,
        y:      wy + Math.sin(a) * r,
        vx:    -Math.cos(a) * 1.5,
        vy:    -Math.sin(a) * 1.5,
        life:   0.7 + Math.random() * 0.3,
        size:   Math.random() * 1.5 + 0.5,
        color:  Phaser.Display.Color.GetColor(br, bg, bb),
        inward: true,
      });
    }

    if (this._wellLife >= this.wellDuration) this._detonateWell();
  }

  _detonateWell() {
    const { x, y } = this._well;
    const { r, g, b } = this.colorBurst;
    const burstColor = Phaser.Display.Color.GetColor(r, g, b);
    const altColor   = Phaser.Display.Color.GetColor(220, 160, 255);

    for (let i = 0; i < 30; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 5 + 2;
      this._burstParticles.push({
        x, y,
        vx:    Math.cos(a) * spd,
        vy:    Math.sin(a) * spd,
        life:  1,
        size:  Math.random() * 3 + 1,
        color: Math.random() < 0.6 ? burstColor : altColor,
        inward: false,
      });
    }

    this.events.emit('detonate', { x, y, radius: this.detonateRadius });
    this._well              = null;
    this._wellRingParticles = [];
    this._lensingStreaks    = [];
    this._phase             = 'idle';
    this._idleTimer         = 0;
  }

  _updateBurstParticles() {
    const { r, g, b } = this.colorBurst;
    const defaultColor = Phaser.Display.Color.GetColor(r, g, b);

    for (let i = this._burstParticles.length - 1; i >= 0; i--) {
      const p = this._burstParticles[i];
      p.life -= p.inward ? 0.04 : 0.02;
      if (p.life <= 0) { this._burstParticles.splice(i, 1); continue; }
      p.x += p.vx;
      p.y += p.vy;
      if (p.inward) { p.vx *= 0.94; p.vy *= 0.94; }
      this.gfx.fillStyle(p.color ?? defaultColor, p.life * 0.8);
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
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

    // Enemy velocity tracking (your physics system likely handles this already)
    this.enemyVelocities = new Map(this.enemies.map(e => [e, { vx: 0, vy: 0 }]));

    this.weapon = new GravityWell(this, this.playerShip, {
      orbSpeed:       2.8,   // px/frame orb travel
      deployFraction: 0.85,  // deploy at 85% of distance to target
      pullRadius:     90,    // px field of influence
      pullStrength:   1.2,   // force applied per frame at max proximity
      wellDuration:   180,   // frames well stays active (~3s at 60fps)
      detonateRadius: 60,    // px area damage on expiry
      autoLoop:       false,
    });

    // Damage-over-time while enemies are being pulled
    this.weapon.events.on('pull', ({ enemy, force }) => {
      enemy.takeDamage(force * 0.5); // scale to taste
    });

    // Area damage burst on expiry
    this.weapon.events.on('detonate', ({ x, y, radius }) => {
      this.enemies.forEach(enemy => {
        const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
        if (dist <= radius) {
          const falloff = 1 - (dist / radius);
          enemy.takeDamage(40 * falloff);
        }
      });
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.weapon.fire(this.enemies[0]);
    }

    this.weapon.update(delta);

    // Apply gravitational pull to enemy velocities each frame
    const pulls = this.weapon.applyPull(this.enemies);
    pulls.forEach(({ enemy, dx, dy }) => {
      const vel = this.enemyVelocities.get(enemy);
      if (vel) { vel.vx += dx; vel.vy += dy; }
    });

    // Apply velocities to enemy positions (your physics system handles this)
    this.enemies.forEach(enemy => {
      const vel = this.enemyVelocities.get(enemy);
      if (vel) {
        enemy.x += vel.vx;
        enemy.y += vel.vy;
        // Dampen velocity when not being pulled
        if (!this.weapon.isActive) {
          vel.vx *= 0.9; vel.vy *= 0.9;
        }
      }
    });
  }
}

*/
