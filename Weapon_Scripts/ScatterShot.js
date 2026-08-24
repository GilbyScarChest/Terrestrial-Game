/**
 * ScatterShot.js
 * Scatter shot weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Fires a single large primary bolt toward the target. When it either hits
 *   an enemy or reaches max range, it detonates in a burst flash and sprays
 *   7 sharp fragment shards outward in all directions. Fragments slow slightly
 *   as they travel and fade out at max range. Any fragment that contacts an
 *   enemy triggers a small hit flash and deals damage.
 *
 * USAGE:
 *   const weapon = new ScatterShot(scene, playerShip);
 *   weapon.fire(targetEnemy);    // fires primary bolt toward target
 *   weapon.update(delta);        // call inside scene.update()
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('primaryHit',  ({ enemy }) => { })         — primary bolt hit enemy
 *   weapon.events.on('scatter',     ({ x, y }) => { })          — primary detonated (hit or range)
 *   weapon.events.on('fragHit',     ({ enemy, fragIndex }) => { }) — a fragment hit enemy
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class ScatterShot {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.primarySpeed    = config.primarySpeed    ?? 5.5;   // px/frame
    this.primaryMaxDist  = config.primaryMaxDist  ?? 400;   // px before auto-scatter
    this.primaryHitRadius= config.primaryHitRadius?? 14;   // px for enemy hit detection
    this.fragCount       = config.fragCount       ?? 7;     // fragments per scatter
    this.fragSpeedMin    = config.fragSpeedMin    ?? 3.8;   // px/frame min
    this.fragSpeedMax    = config.fragSpeedMax    ?? 6.2;   // px/frame max
    this.fragMaxDist     = config.fragMaxDist     ?? 220;   // px before frags despawn
    this.fragHitRadius   = config.fragHitRadius   ?? 12;    // px for frag hit detection
    this.fragDrag        = config.fragDrag        ?? 0.984; // velocity multiplier per frame
    this.muzzleOffset    = config.muzzleOffset    ?? 20;    // px from ship center to launch
    this.trailLengthPrimary = config.trailLengthPrimary ?? 16;
    this.trailLengthFrag    = config.trailLengthFrag    ?? 10;
    this.autoLoop        = config.autoLoop        ?? false;
    this.idleDuration    = config.idleDuration    ?? 1200;  // ms between auto-loop shots

    // --- Internal state ---
    this._primary        = null;   // single active primary bolt
    this._frags          = [];
    this._impactParticles= [];
    this._muzzleFlashes  = [];
    this._active         = false;
    this._idleTimer      = 0;
    this.loopTarget      = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Fire the scatter shot toward a target GameObject (must have x, y). */
  fire(target) {
    if (this._primary) return; // one shot at a time
    const angle = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y, target.x, target.y
    );
    this._primary = {
      x:      this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y:      this.owner.y + Math.sin(angle) * this.muzzleOffset,
      vx:     Math.cos(angle) * this.primarySpeed,
      vy:     Math.sin(angle) * this.primarySpeed,
      angle,
      trail:  [],
      dist:   0,
      target,
    };
    this._muzzleFlashes.push({
      x: this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y: this.owner.y + Math.sin(angle) * this.muzzleOffset,
      life: 1,
    });
    this._active    = true;
    this._idleTimer = 0;
  }

  /**
   * Check which enemies are hit by fragments this frame.
   * Call each frame with your full enemy list.
   * Returns array of { enemy, fragIndex } for any frag hits this frame.
   * @param {Array} enemies - Array of GameObjects with x, y
   */
  checkFragHits(enemies) {
    const hits = [];
    this._frags.forEach((f, fi) => {
      if (f.dead) return;
      enemies.forEach(enemy => {
        const dist = Phaser.Math.Distance.Between(f.x, f.y, enemy.x, enemy.y);
        if (dist < this.fragHitRadius) {
          this._spawnFragHitFlash(enemy.x, enemy.y);
          f.dead = true;
          hits.push({ enemy, fragIndex: fi });
          this.events.emit('fragHit', { enemy, fragIndex: fi });
        }
      });
    });
    return hits;
  }

  /** Returns true while primary or fragments are in flight. */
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

    if (this._primary) this._updatePrimary();
    this._updateFrags();
    this._updateMuzzleFlashes();
    this._updateImpactParticles();

    const allClear = !this._primary
      && this._frags.every(f => f.dead)
      && this._impactParticles.length === 0
      && this._muzzleFlashes.length === 0;

    if (allClear) {
      this._frags  = [];
      this._active = false;
    }
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — primary bolt
  // ---------------------------------------------------------------------------

  _updatePrimary() {
    const b = this._primary;

    b.trail.push({ x: b.x, y: b.y });
    if (b.trail.length > this.trailLengthPrimary) b.trail.shift();

    b.x += b.vx; b.y += b.vy;
    b.dist += this.primarySpeed;

    // Hit enemy
    const dist = Phaser.Math.Distance.Between(b.x, b.y, b.target.x, b.target.y);
    if (dist < this.primaryHitRadius) {
      this.events.emit('primaryHit', { enemy: b.target });
      this._scatter(b.x, b.y, b.angle, b.target);
      this._primary = null;
      return;
    }

    // Max distance scatter
    if (b.dist >= this.primaryMaxDist) {
      this._scatter(b.x, b.y, b.angle, b.target);
      this._primary = null;
      return;
    }

    // Draw trail
    b.trail.forEach((p, j) => {
      const s = j / b.trail.length;
      this.gfx.fillStyle(0xffc850, s * 0.4);
      this.gfx.fillCircle(p.x, p.y, 3.5 * s);
    });

    // Primary bolt body — large elongated oval
    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    nCtx.translate(b.x, b.y);
    nCtx.rotate(b.angle);

    // Outer glow
    nCtx.beginPath(); nCtx.ellipse(0, 0, 13, 4.5, 0, 0, Math.PI*2);
    nCtx.fillStyle = 'rgba(255,160,30,0.28)'; nCtx.fill();
    // Core body
    nCtx.beginPath(); nCtx.ellipse(0, 0, 10, 3, 0, 0, Math.PI*2);
    nCtx.fillStyle = 'rgba(255,210,80,0.9)'; nCtx.fill();
    // Hot center
    nCtx.beginPath(); nCtx.ellipse(0, 0, 5, 1.5, 0, 0, Math.PI*2);
    nCtx.fillStyle = 'rgba(255,255,200,1)'; nCtx.fill();

    nCtx.restore();
  }

  // ---------------------------------------------------------------------------
  // Private — scatter
  // ---------------------------------------------------------------------------

  _scatter(x, y, parentAngle, target) {
    this.events.emit('scatter', { x, y });

    // Spawn fragments
    for (let i = 0; i < this.fragCount; i++) {
      const a   = parentAngle - Math.PI + (i / this.fragCount) * Math.PI * 2
                  + (Math.random() - 0.5) * 0.4;
      const spd = this.fragSpeedMin + Math.random() * (this.fragSpeedMax - this.fragSpeedMin);
      this._frags.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        angle: a,
        trail: [],
        dist:  0,
        dead:  false,
        size:  0.55 + Math.random() * 0.55,
        hue:   Math.random(), // 0=more orange, 1=more yellow
        target,
      });
    }

    // Scatter burst particles
    for (let i = 0; i < 14; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 4 + 1.5;
      this._impactParticles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 1,
        size: Math.random() * 2.5 + 1,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Private — fragments
  // ---------------------------------------------------------------------------

  _updateFrags() {
    this._frags.forEach(f => {
      if (f.dead) return;

      f.trail.push({ x: f.x, y: f.y });
      if (f.trail.length > this.trailLengthFrag) f.trail.shift();

      f.x  += f.vx; f.y  += f.vy;
      f.dist += Math.hypot(f.vx, f.vy);
      f.vx *= this.fragDrag;
      f.vy *= this.fragDrag;

      // Auto-despawn at max range
      if (f.dist >= this.fragMaxDist) { f.dead = true; return; }

      const fade = Math.max(0, 1 - f.dist / this.fragMaxDist);
      const g    = f.hue < 0.5
        ? Math.round(140 + f.hue * 120)
        : 220;

      // Trail
      f.trail.forEach((p, j) => {
        const s = j / f.trail.length;
        this.gfx.fillStyle(
          Phaser.Display.Color.GetColor(255, Math.round(140 + f.hue * 100), 40),
          s * 0.35 * fade
        );
        this.gfx.fillCircle(p.x, p.y, 2 * s * f.size);
      });

      // Shard body — drawn via native canvas for rotation
      const nCtx = this.scene.sys.canvas.getContext('2d');
      nCtx.save();
      nCtx.translate(f.x, f.y);
      nCtx.rotate(f.angle);

      // Outer glow ellipse
      nCtx.beginPath(); nCtx.ellipse(0, 0, 8*f.size, 2.5*f.size, 0, 0, Math.PI*2);
      nCtx.fillStyle = `rgba(255,${g},30,${0.2*fade})`; nCtx.fill();

      // Pointed diamond shard
      nCtx.beginPath();
      nCtx.moveTo( 7*f.size,  0);
      nCtx.lineTo( 1.5*f.size, -1.2*f.size);
      nCtx.lineTo(-5*f.size,   0);
      nCtx.lineTo( 1.5*f.size,  1.2*f.size);
      nCtx.closePath();
      nCtx.fillStyle = `rgba(255,${g},40,${0.85*fade})`; nCtx.fill();

      // Bright core spine
      nCtx.beginPath();
      nCtx.moveTo( 6*f.size, 0);
      nCtx.lineTo(-4*f.size, 0);
      nCtx.strokeStyle = `rgba(255,240,180,${0.9*fade})`;
      nCtx.lineWidth = 0.8; nCtx.lineCap = 'round'; nCtx.stroke();

      nCtx.restore();
    });
  }

  _spawnFragHitFlash(x, y) {
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * Math.PI * 2;
      this._impactParticles.push({
        x, y,
        vx: Math.cos(a) * 3, vy: Math.sin(a) * 3,
        life: 1, size: Math.random() * 1.8 + 0.8,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Private — particles
  // ---------------------------------------------------------------------------

  _updateMuzzleFlashes() {
    for (let i = this._muzzleFlashes.length - 1; i >= 0; i--) {
      const m = this._muzzleFlashes[i];
      m.life -= 0.15;
      if (m.life <= 0) { this._muzzleFlashes.splice(i, 1); continue; }
      this.gfx.fillStyle(0xffd250, m.life * 0.6);
      this.gfx.fillCircle(m.x, m.y, m.life * 14);
      this.gfx.fillStyle(0xffffc8, m.life * 0.9);
      this.gfx.fillCircle(m.x, m.y, m.life * 5);
    }
  }

  _updateImpactParticles() {
    for (let i = this._impactParticles.length - 1; i >= 0; i--) {
      const p = this._impactParticles[i];
      p.life -= 0.045;
      if (p.life <= 0) { this._impactParticles.splice(i, 1); continue; }
      p.x += p.vx; p.y += p.vy;
      p.vx *= 0.94; p.vy *= 0.94;
      this.gfx.fillStyle(0xffb43c, p.life * 0.85);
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

    this.weapon = new ScatterShot(this, this.playerShip, {
      primaryMaxDist:   400,   // px — fires this far before auto-scattering
      fragCount:        7,     // fragments per scatter
      fragMaxDist:      220,   // px — how far each fragment travels
      fragSpeedMin:     3.8,   // px/frame min fragment speed
      fragSpeedMax:     6.2,   // px/frame max fragment speed
      autoLoop:         false,
    });

    // Primary bolt hit — high direct damage
    this.weapon.events.on('primaryHit', ({ enemy }) => {
      enemy.takeDamage(35);
    });

    // Fragment hits — lower damage but each frag counts
    this.weapon.events.on('fragHit', ({ enemy, fragIndex }) => {
      enemy.takeDamage(8);
    });

    // Scatter event — useful for audio/camera cues
    this.weapon.events.on('scatter', ({ x, y }) => {
      this.sound.play('scatter_burst', { volume: 0.7 });
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.weapon.fire(this.enemies[0]);
    }

    this.weapon.update(delta);

    // Check fragment hits against all enemies each frame
    this.weapon.checkFragHits(this.enemies);
  }
}

*/
