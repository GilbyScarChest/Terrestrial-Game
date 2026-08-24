/**
 * IonCloud.js
 * Ion cloud weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Fires a slow-moving ion canister toward a predicted lead position ahead
 *   of the target. On arrival (or at max range) the canister deploys a
 *   lingering ion cloud — an asymmetric, organically shaped haze of 5 oblong
 *   lobes that slowly drift and rotate. Any enemy ship inside the cloud has
 *   its speed dramatically reduced (88% by default) and takes damage over
 *   time. Electrical tendrils arc from the cloud center toward trapped ships.
 *   The cloud persists for several seconds then fades out gradually.
 *
 * USAGE:
 *   const weapon = new IonCloud(scene, playerShip);
 *   weapon.fire(targetEnemy);    // leads the shot and fires the canister
 *   weapon.update(delta);        // call inside scene.update()
 *
 * PHYSICS INTEGRATION:
 *   Each frame while a ship is inside the cloud, weapon.getSlowedEnemies()
 *   returns a list of affected enemies. Apply the slow to their velocity
 *   in your own physics step — the weapon does NOT modify positions directly.
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('cloudHit',  ({ enemy, alpha }) => { }) — per frame per enemy in cloud
 *   weapon.events.on('deployed',  ({ x, y }) => { })         — cloud deployed at position
 *   weapon.events.on('dissipated',() => { })                 — cloud fully expired
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class IonCloud {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.projSpeed      = config.projSpeed      ?? 3.8;            // px/frame canister speed
    this.projMaxDist    = config.projMaxDist    ?? 480;            // px max travel before deploy
    this.muzzleOffset   = config.muzzleOffset   ?? 20;             // px from ship center
    this.cloudLife      = config.cloudLife      ?? 352;            // frames cloud lingers (~5.9s @ 60fps)
    this.cloudRadius    = config.cloudRadius    ?? 38 * 1.2;       // px collision/effect radius
    this.lobeCount      = config.lobeCount      ?? 5;              // haze lobe count
    this.particleCount  = config.particleCount  ?? 55;             // floating ion particles
    this.slowFactor     = config.slowFactor     ?? 0.12;           // speed multiplier inside cloud (0.12 = 88% slow)
    this.hitRadius      = config.hitRadius      ?? 18;             // px projectile hit detection
    this.leadFactor     = config.leadFactor     ?? 0.72;           // how aggressively to lead the target (0-1)
    this.autoLoop       = config.autoLoop       ?? false;
    this.idleDuration   = config.idleDuration   ?? 1200;           // ms between auto-loop shots

    // Colors (teal/green ion palette)
    this.colorCore   = config.colorCore   ?? { r: 40,  g: 200, b: 160 };
    this.colorMid    = config.colorMid    ?? { r: 20,  g: 160, b: 130 };
    this.colorGlow   = config.colorGlow   ?? { r: 80,  g: 240, b: 190 };
    this.colorArc    = config.colorArc    ?? { r: 80,  g: 255, b: 180 };
    this.colorSpark  = config.colorSpark  ?? { r: 80,  g: 230, b: 180 };

    // --- Internal state ---
    this._proj          = null;
    this._cloud         = null;
    this._cloudParticles= [];
    this._slowSparks    = [];
    this._idleTimer     = 0;
    this._active        = false;
    this.loopTarget     = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Fire the ion canister toward a target GameObject (must have x, y, body.velocity). */
  fire(target) {
    // Lead the target based on its current velocity and estimated travel time
    const dist         = Phaser.Math.Distance.Between(this.owner.x, this.owner.y, target.x, target.y);
    const travelFrames = dist / this.projSpeed;
    const vx           = target.body?.velocity?.x ?? 0;
    const vy           = target.body?.velocity?.y ?? 0;
    const leadX        = target.x + vx * travelFrames * this.leadFactor / 60;
    const leadY        = target.y + vy * travelFrames * this.leadFactor / 60;

    const angle = Phaser.Math.Angle.Between(this.owner.x, this.owner.y, leadX, leadY);

    this._proj = {
      x:     this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y:     this.owner.y + Math.sin(angle) * this.muzzleOffset,
      vx:    Math.cos(angle) * this.projSpeed,
      vy:    Math.sin(angle) * this.projSpeed,
      angle,
      trail: [],
      dist:  0,
      target,
    };
    this._active    = true;
    this._idleTimer = 0;
  }

  /**
   * Returns array of enemies currently inside the cloud this frame.
   * Apply your slow multiplier to their velocities in your physics step.
   * @param {Array} enemies - Array of GameObjects with x, y
   * @returns {Array} enemies inside cloud
   */
  getSlowedEnemies(enemies) {
    if (!this._cloud) return [];
    return enemies.filter(e =>
      Phaser.Math.Distance.Between(e.x, e.y, this._cloud.x, this._cloud.y) < this.cloudRadius
    );
  }

  /** Returns true while the cloud is deployed. */
  get cloudActive() { return this._cloud !== null; }

  /** Returns true while projectile is in flight. */
  get projActive() { return this._proj !== null; }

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

    if (this._proj)   this._updateProjectile(delta);
    if (this._cloud)  this._updateCloud(delta);
    this._updateSlowSparks();

    const allDone = !this._proj && !this._cloud && this._slowSparks.length === 0;
    if (allDone) this._active = false;
  }

  /**
   * Spawn slow sparks at an enemy position — call this each frame for enemies
   * returned by getSlowedEnemies() to show the visual debuff effect.
   */
  spawnSlowSparks(x, y) {
    for (let k = 0; k < 4; k++) {
      const a = Math.random() * Math.PI * 2;
      this._slowSparks.push({
        x: x + Math.cos(a) * 16, y: y + Math.sin(a) * 16,
        vx: (Math.random() - 0.5) * 2.5, vy: (Math.random() - 0.5) * 2.5,
        life: 1, size: Math.random() * 2 + 0.8,
      });
    }
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — projectile
  // ---------------------------------------------------------------------------

  _updateProjectile(delta) {
    const p = this._proj;
    const dtScale = delta / 16;

    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 14) p.trail.shift();
    p.x += p.vx * dtScale;
    p.y += p.vy * dtScale;
    p.dist += this.projSpeed * dtScale;

    // Trail
    const { r: cr, g: cg, b: cb } = this.colorCore;
    p.trail.forEach((pt, i) => {
      const s = i / p.trail.length;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), s * 0.4);
      this.gfx.fillCircle(pt.x, pt.y, 3 * s);
    });

    // Canister glow — drawn via native canvas for gradient
    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    const g = nCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 10);
    g.addColorStop(0, 'rgba(180,255,220,0.9)');
    g.addColorStop(0.5, `rgba(${cr},${cg},${cb},0.6)`);
    g.addColorStop(1, 'rgba(20,140,120,0)');
    nCtx.beginPath(); nCtx.arc(p.x, p.y, 10, 0, Math.PI*2);
    nCtx.fillStyle = g; nCtx.fill();
    nCtx.restore();

    this.gfx.fillStyle(0xdcffe0, 0.95);
    this.gfx.fillCircle(p.x, p.y, 4);

    // Leaking wisps
    if (Math.random() < 0.5) {
      const a = Math.random() * Math.PI * 2;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), 0.6);
      this.gfx.fillCircle(p.x + Math.cos(a)*6, p.y + Math.sin(a)*6, 1.5);
    }

    // Hit check
    if (p.target) {
      const dist = Phaser.Math.Distance.Between(p.x, p.y, p.target.x, p.target.y);
      if (dist < this.hitRadius || p.dist >= this.projMaxDist) {
        this._deployCloud(p.x, p.y);
        return;
      }
    } else if (p.dist >= this.projMaxDist) {
      this._deployCloud(p.x, p.y);
    }
  }

  // ---------------------------------------------------------------------------
  // Private — cloud deployment
  // ---------------------------------------------------------------------------

  _deployCloud(x, y) {
    this._proj = null;
    const lobes = Array.from({ length: this.lobeCount }, () => ({
      ox:  (Math.random() - 0.5) * 22,
      oy:  (Math.random() - 0.5) * 22,
      rx:  this.cloudRadius * (0.7 + Math.random() * 0.8),
      ry:  this.cloudRadius * (0.35 + Math.random() * 0.55),
      rot: Math.random() * Math.PI,
    }));

    this._cloud = {
      x, y,
      life:    this.cloudLife,
      maxLife: this.cloudLife,
      r:       0,
      fullR:   this.cloudRadius,
      lobes,
    };

    // Seed cloud particles
    this._cloudParticles = [];
    for (let i = 0; i < this.particleCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * this.cloudRadius;
      this._cloudParticles.push({
        x: x + Math.cos(a)*r, y: y + Math.sin(a)*r,
        orbitA:   a,
        orbitR:   r * (0.6 + Math.random() * 0.7),
        orbitSpd: (Math.random() - 0.5) * 0.014,
        driftA:   Math.random() * Math.PI * 2,
        driftR:   4 + Math.random() * 10,
        size:     Math.random() * 1.4 + 0.4,
        hue:      155 + Math.random() * 50,
      });
    }

    this.events.emit('deployed', { x, y });
  }

  // ---------------------------------------------------------------------------
  // Private — cloud update
  // ---------------------------------------------------------------------------

  _updateCloud(delta) {
    const c = this._cloud;
    const dtScale = delta / 16;

    c.life -= dtScale;
    if (c.life <= 0) {
      this._cloud = null;
      this._cloudParticles = [];
      this.events.emit('dissipated');
      return;
    }

    if (c.r < c.fullR) c.r += 2.2 * dtScale;
    const progress = c.life / c.maxLife;

    // Fade envelope — slow fade out over last 25% of life
    const fadeOutStart = 0.25;
    const fadeInEnd    = 0.96;
    let alpha;
    if (progress > fadeInEnd)         alpha = (1 - progress) / (1 - fadeInEnd);
    else if (progress < fadeOutStart) alpha = progress / fadeOutStart;
    else                              alpha = 1;

    // Draw oblong haze lobes
    const nCtx = this.scene.sys.canvas.getContext('2d');
    const { r: cr, g: cg, b: cb }   = this.colorCore;
    const { r: mr, g: mg, b: mb }   = this.colorMid;
    const { r: gr, g: gg, b: gb }   = this.colorGlow;
    const { r: ar, g: ag, b: ab }   = this.colorArc;

    c.lobes.forEach((lobe, li) => {
      // Drift lobes slowly for organic feel
      lobe.rot += 0.0008 * (li % 2 === 0 ? 1 : -1) * dtScale;
      lobe.ox  += Math.sin(this.scene.time.now * 0.00012 + li) * 0.04;
      lobe.oy  += Math.cos(this.scene.time.now * 0.00010 + li) * 0.04;

      nCtx.save();
      nCtx.translate(c.x + lobe.ox, c.y + lobe.oy);
      nCtx.rotate(lobe.rot);
      const lg = nCtx.createRadialGradient(0,0,0,0,0,Math.max(lobe.rx, lobe.ry));
      lg.addColorStop(0,    `rgba(${cr},${cg},${cb},${alpha*0.28})`);
      lg.addColorStop(0.45, `rgba(${mr},${mg},${mb},${alpha*0.16})`);
      lg.addColorStop(0.8,  `rgba(10,120,100,${alpha*0.07})`);
      lg.addColorStop(1,    'rgba(5,80,70,0)');
      nCtx.beginPath(); nCtx.ellipse(0,0,lobe.rx,lobe.ry,0,0,Math.PI*2);
      nCtx.fillStyle = lg; nCtx.fill();
      nCtx.restore();
    });

    // Pulsing inner glow
    const pulse = c.r*0.45 + Math.sin(this.scene.time.now * 0.009)*c.r*0.06;
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(gr, gg, gb), alpha * 0.18);
    this.gfx.fillCircle(c.x, c.y, pulse);

    // Cloud particles
    this._cloudParticles.forEach(p => {
      p.orbitA += p.orbitSpd * dtScale;
      p.x = c.x + Math.cos(p.orbitA)*p.orbitR + Math.sin(this.scene.time.now*0.00004+p.driftA)*p.driftR*0.3;
      p.y = c.y + Math.sin(p.orbitA)*p.orbitR + Math.cos(this.scene.time.now*0.00004+p.driftA)*p.driftR*0.3;
      this.gfx.fillStyle(
        Phaser.Display.Color.HSLToColor(p.hue/360, 0.8, 0.65).color,
        alpha * 0.65
      );
      this.gfx.fillCircle(p.x, p.y, p.size);
    });

    // Lifetime bar
    const barW = c.r*2, barX = c.x - barW/2, barY = c.y + c.fullR + 10;
    this.gfx.fillStyle(0xffffff, 0.08);
    this.gfx.fillRect(barX, barY, barW, 3);
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(60, 220, 160), alpha * 0.7);
    this.gfx.fillRect(barX, barY, barW * progress, 3);
  }

  /**
   * Draw the slow effect visuals on an enemy inside the cloud.
   * Call this each frame for enemies returned by getSlowedEnemies().
   * @param {number} ex  - enemy x
   * @param {number} ey  - enemy y
   * @param {number} alpha - current cloud alpha (0-1)
   */
  drawSlowEffect(ex, ey, alpha = 1) {
    const { r: cr, g: cg, b: cb } = this.colorCore;
    const { r: ar, g: ag, b: ab } = this.colorArc;
    const now = this.scene.time.now;

    if (!this._cloud) return;
    const c = this._cloud;

    // Electrical tendrils from cloud center to enemy
    const nCtx = this.scene.sys.canvas.getContext('2d');
    for (let k = 0; k < 5; k++) {
      if (Math.random() > 0.6) continue;
      nCtx.save();
      nCtx.beginPath(); nCtx.moveTo(c.x, c.y);
      let lx = c.x, ly = c.y;
      for (let s = 0; s < 5; s++) {
        lx += (ex - c.x)/5 + (Math.random()-0.5)*10;
        ly += (ey - c.y)/5 + (Math.random()-0.5)*10;
        nCtx.lineTo(lx, ly);
      }
      nCtx.strokeStyle = `rgba(${ar},${ag},${ab},${alpha*0.65})`;
      nCtx.lineWidth = 1; nCtx.stroke();
      nCtx.restore();
    }

    // Slow rings on enemy hull
    this.gfx.lineStyle(2.5, Phaser.Display.Color.GetColor(40,220,160), alpha*0.75);
    this.gfx.strokeCircle(ex, ey, 22 + Math.sin(now*0.003)*4);
    this.gfx.lineStyle(1.5, Phaser.Display.Color.GetColor(80,255,180), alpha*0.55);
    this.gfx.strokeCircle(ex, ey, 14);
    this.gfx.lineStyle(1, Phaser.Display.Color.GetColor(140,255,200), alpha*0.4);
    this.gfx.strokeCircle(ex, ey, 7);

    // Hull glow
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr,cg,cb), alpha*0.18);
    this.gfx.fillCircle(ex, ey, 20);
  }

  // ---------------------------------------------------------------------------
  // Private — sparks
  // ---------------------------------------------------------------------------

  _updateSlowSparks() {
    const { r, g, b } = this.colorSpark;
    for (let i = this._slowSparks.length-1; i >= 0; i--) {
      const s = this._slowSparks[i];
      s.life -= 0.08;
      if (s.life <= 0) { this._slowSparks.splice(i,1); continue; }
      s.x += s.vx; s.y += s.vy;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(r,g,b), s.life * 0.85);
      this.gfx.fillCircle(s.x, s.y, s.size * s.life);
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
    this.playerShip = this.physics.add.image(400, 300, 'player_ship');
    this.enemies    = [this.physics.add.image(600, 200, 'enemy_ship')];

    this.weapon = new IonCloud(this, this.playerShip, {
      projSpeed:    3.8,    // px/frame — slow, arcing canister
      projMaxDist:  480,    // px before auto-deploy
      cloudLife:    352,    // frames (~5.9s @ 60fps)
      cloudRadius:  45.6,   // px hit/slow radius
      slowFactor:   0.12,   // 88% speed reduction inside cloud
      leadFactor:   0.72,   // how far ahead to lead the shot
      autoLoop:     false,
    });

    // Cloud deployed — play a sound, shake camera, etc.
    this.weapon.events.on('deployed', ({ x, y }) => {
      this.sound.play('ion_deploy', { volume: 0.7 });
    });

    // Cloud expired
    this.weapon.events.on('dissipated', () => {
      this.sound.play('ion_dissipate', { volume: 0.4 });
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.weapon.fire(this.enemies[0]);
    }

    this.weapon.update(delta);

    // Apply slow and damage to enemies inside the cloud
    const slowed = this.weapon.getSlowedEnemies(this.enemies);
    slowed.forEach(enemy => {
      // Reduce enemy velocity (multiply by slowFactor)
      enemy.body.velocity.x *= this.weapon.slowFactor;
      enemy.body.velocity.y *= this.weapon.slowFactor;

      // Damage over time — ~5 DPS scaled to frame delta
      enemy.takeDamage(5 * (delta / 1000));

      // Visual slow effect on enemy hull
      const cloudProgress = this.weapon._cloud
        ? this.weapon._cloud.life / this.weapon._cloud.maxLife
        : 0;
      this.weapon.drawSlowEffect(enemy.x, enemy.y, Math.min(cloudProgress * 4, 1));

      // Sparks
      if (Math.random() < 0.4) this.weapon.spawnSlowSparks(enemy.x, enemy.y);
    });
  }
}

*/
