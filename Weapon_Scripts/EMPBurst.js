/**
 * EMPBurst.js
 * EMP burst weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Fires a crackling electromagnetic projectile toward the target. On contact
 *   it detonates in four successive expanding EM rings with radial distortion
 *   lines. The target ship is disabled for a configurable duration — its
 *   movement and weapons are locked, random lightning arcs crackle across its
 *   hull, a blue EM aura pulses around it, and a countdown arc shows the
 *   remaining disable time. Deals no hull damage — pure utility/crowd control.
 *
 * USAGE:
 *   const weapon = new EMPBurst(scene, playerShip);
 *   weapon.fire(targetEnemy);    // fires EMP toward target
 *   weapon.update(delta);        // call inside scene.update()
 *
 * DISABLE INTEGRATION:
 *   Each frame while target is disabled, weapon.isTargetDisabled(enemy) returns
 *   true. Apply your own movement/weapon lockout logic based on this.
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('hit',      ({ enemy }) => { })    — EMP hit enemy
 *   weapon.events.on('disabled', ({ enemy }) => { })    — disable period started
 *   weapon.events.on('restored', ({ enemy }) => { })    — enemy systems restored
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class EMPBurst {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.projSpeed        = config.projSpeed        ?? 4.2;   // px/frame
    this.projMaxDist      = config.projMaxDist      ?? 500;   // px before auto-detonate
    this.hitRadius        = config.hitRadius        ?? 16;    // px for enemy hit detection
    this.muzzleOffset     = config.muzzleOffset     ?? 20;    // px from ship center to launch
    this.disableDuration  = config.disableDuration  ?? 140;   // frames target stays disabled
    this.ringCount        = config.ringCount        ?? 4;     // expanding EM rings on detonate
    this.autoLoop         = config.autoLoop         ?? false;
    this.idleDuration     = config.idleDuration     ?? 1400;  // ms between auto-loop shots

    // Colors (electric blue palette)
    this.colorCore   = config.colorCore   ?? { r: 220, g: 240, b: 255 };
    this.colorMid    = config.colorMid    ?? { r: 80,  g: 180, b: 255 };
    this.colorArc    = config.colorArc    ?? { r: 140, g: 220, b: 255 };
    this.colorDisable= config.colorDisable?? { r: 80,  g: 160, b: 220 };

    // --- Internal state ---
    this._proj             = null;
    this._projTrail        = [];
    this._empRings         = [];
    this._staticParticles  = [];
    this._chargeParticles  = [];
    this._disabledTarget   = null;  // reference to disabled enemy
    this._disableTimer     = 0;
    this._active           = false;
    this._idleTimer        = 0;
    this.loopTarget        = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Fire the EMP toward a target GameObject (must have x, y). */
  fire(target) {
    const angle = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y, target.x, target.y
    );
    this._proj = {
      x:     this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y:     this.owner.y + Math.sin(angle) * this.muzzleOffset,
      vx:    Math.cos(angle) * this.projSpeed,
      vy:    Math.sin(angle) * this.projSpeed,
      angle,
      dist:  0,
      target,
    };
    this._projTrail = [];
    this._active    = true;
    this._idleTimer = 0;

    // Muzzle charge burst
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 8 + Math.random() * 14;
      this._chargeParticles.push({
        x:  this.owner.x + Math.cos(a) * d,
        y:  this.owner.y + Math.sin(a) * d,
        vx: Math.cos(a) * 2.5,
        vy: Math.sin(a) * 2.5,
        life: 1, size: Math.random() * 2 + 0.8,
      });
    }
  }

  /**
   * Returns true while the given enemy is EMP-disabled.
   * Use this to lock enemy movement and weapons in your game logic.
   */
  isTargetDisabled(enemy) {
    return this._disabledTarget === enemy && this._disableTimer > 0;
  }

  /** Returns 0-1 fraction of disable time remaining (1=just disabled, 0=restored). */
  getDisableProgress(enemy) {
    if (!this.isTargetDisabled(enemy)) return 0;
    return this._disableTimer / this.disableDuration;
  }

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

    const dtScale = delta / 16;

    this._updateChargeParticles(dtScale);
    if (this._proj)          this._updateProjectile(dtScale);
    this._updateEMPRings(dtScale);
    this._updateStaticParticles(dtScale);
    if (this._disabledTarget) this._updateDisabledEffect(dtScale);

    const allDone = !this._proj
      && this._empRings.length === 0
      && this._staticParticles.length === 0
      && this._chargeParticles.length === 0
      && this._disableTimer <= 0;

    if (allDone) this._active = false;
  }

  /**
   * Draw the disable effect on the enemy ship each frame while disabled.
   * Call this AFTER drawing the enemy ship so effects render on top.
   * @param {number} ex - enemy x
   * @param {number} ey - enemy y
   */
  drawDisableEffect(ex, ey) {
    if (!this._disabledTarget || this._disableTimer <= 0) return;
    const progress = this._disableTimer / this.disableDuration;
    const alpha    = Math.min(progress * 3, 1);
    const { r: cr, g: cg, b: cb } = this.colorDisable;
    const disableColor = Phaser.Display.Color.GetColor(cr, cg, cb);

    // EM aura
    this.gfx.fillStyle(disableColor, alpha * 0.2);
    this.gfx.fillCircle(ex, ey, 28);

    // Pulsing disable rings
    const now = this.scene.time.now;
    for (let r = 0; r < 2; r++) {
      const pr = 14 + r*8 + Math.sin(now * 0.012 + r * Math.PI) * 3;
      this.gfx.lineStyle(1, disableColor, alpha * 0.4);
      this.gfx.strokeCircle(ex, ey, pr);
    }

    // X cross — systems offline indicator
    const xSize = 8 * alpha;
    const nCtx  = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    nCtx.beginPath();
    nCtx.moveTo(ex-xSize, ey-xSize); nCtx.lineTo(ex+xSize, ey+xSize);
    nCtx.moveTo(ex+xSize, ey-xSize); nCtx.lineTo(ex-xSize, ey+xSize);
    nCtx.strokeStyle = `rgba(${cr},${cg},${cb},${alpha*0.6})`;
    nCtx.lineWidth = 1.2; nCtx.stroke();
    nCtx.restore();

    // Random lightning arcs across hull
    if (Math.random() < 0.35) {
      const a1 = Math.random() * Math.PI * 2;
      const a2 = a1 + Math.PI * (0.5 + Math.random() * 0.8);
      const nCtx2 = this.scene.sys.canvas.getContext('2d');
      nCtx2.save();
      nCtx2.beginPath();
      nCtx2.moveTo(ex + Math.cos(a1)*14, ey + Math.sin(a1)*14);
      let lx = ex + Math.cos(a1)*14, ly = ey + Math.sin(a1)*14;
      for (let s = 0; s < 5; s++) {
        lx += (ex + Math.cos(a2)*14 - lx)/5 + (Math.random()-0.5)*10;
        ly += (ey + Math.sin(a2)*14 - ly)/5 + (Math.random()-0.5)*10;
        nCtx2.lineTo(lx, ly);
      }
      nCtx2.strokeStyle = `rgba(${cr},${cg},${cb},${alpha*0.7})`;
      nCtx2.lineWidth = 0.9; nCtx2.stroke();
      nCtx2.restore();
    }

    // Countdown arc draining around ship
    const nCtx3 = this.scene.sys.canvas.getContext('2d');
    nCtx3.save();
    nCtx3.beginPath();
    nCtx3.arc(ex, ey, 22, -Math.PI/2, -Math.PI/2 + progress * Math.PI * 2);
    nCtx3.strokeStyle = `rgba(${cr},${cg},${cb},${alpha*0.55})`;
    nCtx3.lineWidth = 1.5; nCtx3.stroke();
    nCtx3.restore();

    // Spawn floating static sparks
    if (Math.random() < 0.4) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 14;
      this._staticParticles.push({
        x: ex + Math.cos(a)*r, y: ey + Math.sin(a)*r,
        vx: (Math.random()-0.5)*1.5, vy: (Math.random()-0.5)*1.5,
        life: 1, size: Math.random()*1.8+0.6, burst: false,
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

  _updateProjectile(dtScale) {
    const p = this._proj;

    this._projTrail.push({ x: p.x, y: p.y, life: 1 });
    if (this._projTrail.length > 18) this._projTrail.shift();

    p.x += p.vx * dtScale;
    p.y += p.vy * dtScale;
    p.dist += this.projSpeed * dtScale;

    // Trail
    const { r: mr, g: mg, b: mb } = this.colorMid;
    for (let i = this._projTrail.length-1; i >= 0; i--) {
      const pt = this._projTrail[i];
      pt.life -= 0.06;
      if (pt.life <= 0) { this._projTrail.splice(i, 1); continue; }
      const s = i / this._projTrail.length;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(mr, mg, mb), s * 0.45);
      this.gfx.fillCircle(pt.x, pt.y, 3.5 * s);
    }

    // Projectile glow — native canvas for gradient
    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    const { r: cr, g: cg, b: cb } = this.colorCore;
    const g = nCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 12);
    g.addColorStop(0,   `rgba(${cr},${cg},${cb},0.95)`);
    g.addColorStop(0.4, `rgba(${mr},${mg},${mb},0.7)`);
    g.addColorStop(1,   `rgba(40,120,220,0)`);
    nCtx.beginPath(); nCtx.arc(p.x, p.y, 12, 0, Math.PI*2);
    nCtx.fillStyle = g; nCtx.fill();
    nCtx.restore();

    // White hot core
    this.gfx.fillStyle(0xffffff, 0.95);
    this.gfx.fillCircle(p.x, p.y, 4);

    // Crackling arcs off projectile
    const { r: ar, g: ag, b: ab } = this.colorArc;
    const nCtx2 = this.scene.sys.canvas.getContext('2d');
    for (let k = 0; k < 3; k++) {
      if (Math.random() > 0.5) continue;
      const a = Math.random() * Math.PI * 2;
      nCtx2.save();
      nCtx2.beginPath(); nCtx2.moveTo(p.x, p.y);
      let lx = p.x, ly = p.y;
      for (let s = 0; s < 4; s++) {
        lx += Math.cos(a + s*0.4)*(3+Math.random()*4) + (Math.random()-0.5)*5;
        ly += Math.sin(a + s*0.4)*(3+Math.random()*4) + (Math.random()-0.5)*5;
        nCtx2.lineTo(lx, ly);
      }
      nCtx2.strokeStyle = `rgba(${ar},${ag},${ab},0.7)`;
      nCtx2.lineWidth = 0.8; nCtx2.stroke();
      nCtx2.restore();
    }

    // Hit check
    const dist = Phaser.Math.Distance.Between(p.x, p.y, p.target.x, p.target.y);
    if (dist < this.hitRadius) {
      this._detonate(p.target.x, p.target.y, p.target);
      return;
    }
    if (p.dist >= this.projMaxDist) {
      this._detonate(p.x, p.y, null);
    }
  }

  // ---------------------------------------------------------------------------
  // Private — detonation
  // ---------------------------------------------------------------------------

  _detonate(x, y, target) {
    this._proj = null;
    this._projTrail = [];

    // Spawn expanding EM rings
    for (let i = 0; i < this.ringCount; i++) {
      this._empRings.push({
        x, y, r: 0, life: 1,
        maxR:   50 + i * 30,
        speed:  3.5 + i * 1.2,
        delay:  i * 6,
        thick:  3 - i * 0.5,
      });
    }

    // Initial burst of static sparks
    for (let i = 0; i < 20; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 4 + 2;
      this._staticParticles.push({
        x, y,
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        life: 1, size: Math.random() * 2.5 + 1, burst: true,
      });
    }

    if (target) {
      this.events.emit('hit', { enemy: target });
      this._disabledTarget = target;
      this._disableTimer   = this.disableDuration;
      this.events.emit('disabled', { enemy: target });
    }
  }

  // ---------------------------------------------------------------------------
  // Private — EM rings
  // ---------------------------------------------------------------------------

  _updateEMPRings(dtScale) {
    const { r: cr, g: cg, b: cb } = this.colorMid;
    const { r: ar, g: ag, b: ab } = this.colorCore;
    const midColor  = Phaser.Display.Color.GetColor(cr, cg, cb);
    const coreColor = Phaser.Display.Color.GetColor(ar, ag, ab);

    for (let i = this._empRings.length - 1; i >= 0; i--) {
      const ring = this._empRings[i];
      if (ring.delay > 0) { ring.delay -= dtScale; continue; }
      ring.r    += ring.speed * dtScale;
      ring.life -= 0.028 * dtScale;
      if (ring.life <= 0) { this._empRings.splice(i, 1); continue; }

      // Outer soft field
      this.gfx.lineStyle(10, midColor, ring.life * 0.12);
      this.gfx.strokeCircle(ring.x, ring.y, ring.r + 4);
      // Core ring
      this.gfx.lineStyle(ring.thick, midColor, ring.life * 0.8);
      this.gfx.strokeCircle(ring.x, ring.y, ring.r);
      // Inner flash
      this.gfx.lineStyle(1, coreColor, ring.life * 0.3);
      this.gfx.strokeCircle(ring.x, ring.y, ring.r * 0.85);

      // Radial distortion dashes
      if (ring.life > 0.4) {
        const nCtx = this.scene.sys.canvas.getContext('2d');
        nCtx.save();
        const numDashes = 16;
        for (let d = 0; d < numDashes; d++) {
          const da    = (d / numDashes) * Math.PI * 2;
          const inner = ring.r - 3;
          const outer = ring.r + 8 + Math.random() * 6;
          nCtx.beginPath();
          nCtx.moveTo(ring.x + Math.cos(da)*inner, ring.y + Math.sin(da)*inner);
          nCtx.lineTo(ring.x + Math.cos(da)*outer, ring.y + Math.sin(da)*outer);
          nCtx.strokeStyle = `rgba(${cr},${cg},${cb},${ring.life*0.25})`;
          nCtx.lineWidth = 0.8; nCtx.stroke();
        }
        nCtx.restore();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Private — disable effect tick
  // ---------------------------------------------------------------------------

  _updateDisabledEffect(dtScale) {
    this._disableTimer -= dtScale;
    if (this._disableTimer <= 0) {
      this._disableTimer  = 0;
      const restored      = this._disabledTarget;
      this._disabledTarget = null;
      this.events.emit('restored', { enemy: restored });
    }
  }

  // ---------------------------------------------------------------------------
  // Private — particles
  // ---------------------------------------------------------------------------

  _updateChargeParticles(dtScale) {
    const { r, g, b } = this.colorMid;
    for (let i = this._chargeParticles.length - 1; i >= 0; i--) {
      const p = this._chargeParticles[i];
      p.life -= 0.08 * dtScale;
      if (p.life <= 0) { this._chargeParticles.splice(i, 1); continue; }
      p.x += p.vx * dtScale; p.y += p.vy * dtScale;
      p.vx *= 0.92; p.vy *= 0.92;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), p.life * 0.8);
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
    }
  }

  _updateStaticParticles(dtScale) {
    const { r, g, b } = this.colorArc;
    const color = Phaser.Display.Color.GetColor(r, g, b);
    for (let i = this._staticParticles.length - 1; i >= 0; i--) {
      const p = this._staticParticles[i];
      p.life -= (p.burst ? 0.04 : 0.06) * dtScale;
      if (p.life <= 0) { this._staticParticles.splice(i, 1); continue; }
      p.x += p.vx * dtScale; p.y += p.vy * dtScale;
      p.vx *= 0.94; p.vy *= 0.94;
      this.gfx.fillStyle(color, p.life * 0.85);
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

    this.weapon = new EMPBurst(this, this.playerShip, {
      projSpeed:       4.2,   // px/frame
      projMaxDist:     500,   // px before auto-detonate
      disableDuration: 140,   // frames target is disabled (~2.3s @ 60fps)
      ringCount:       4,     // expanding EM rings on detonation
      autoLoop:        false,
    });

    // EMP hit — start lockout
    this.weapon.events.on('hit', ({ enemy }) => {
      this.sound.play('emp_hit', { volume: 0.8 });
    });

    // Systems restored — enemy can act again
    this.weapon.events.on('restored', ({ enemy }) => {
      this.sound.play('systems_restored', { volume: 0.5 });
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.weapon.fire(this.enemies[0]);
    }

    this.weapon.update(delta);

    // Apply disable lockout in your enemy AI each frame
    this.enemies.forEach(enemy => {
      if (this.weapon.isTargetDisabled(enemy)) {
        // Lock movement and weapons
        enemy.body?.setVelocity(0, 0);
        enemy.canShoot = false;

        // Draw the visual disable effect on top of the enemy sprite
        this.weapon.drawDisableEffect(enemy.x, enemy.y);
      } else {
        enemy.canShoot = true;
      }
    });
  }
}

*/
