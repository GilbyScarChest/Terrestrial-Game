/**
 * DarkMatterCannon.js
 * Charged shot / dark matter cannon weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   A high-level, end-game weapon. Hold to charge — the longer you charge,
 *   the larger and more destructive the shot. On release a heavy slow-moving
 *   orb fires out with a dark void core surrounded by a crimson-magenta
 *   energy rim. It generates a gravity wake as it travels. On contact with
 *   an enemy it pushes the ship backward while the projectile continues
 *   moving with it, then detonates at the projectile's final position with
 *   a massive screen-shaking explosion, radiating crack lines, and three
 *   staggered shockwave rings.
 *
 * USAGE:
 *   const weapon = new DarkMatterCannon(scene, playerShip);
 *   weapon.startCharge(targetEnemy);   // call while fire button held
 *   weapon.release(targetEnemy);       // call when fire button released
 *   weapon.update(delta);              // call inside scene.update()
 *
 * TYPICAL GAME LOOP PATTERN:
 *   if (fireButtonDown)  weapon.startCharge(nearestEnemy);
 *   if (fireButtonUp)    weapon.release(nearestEnemy);
 *   weapon.update(delta);
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('impact', ({ x, y, radius, charge }) => { })
 *   Fires once at detonation. charge (0-1) lets you scale damage:
 *   full charge = maximum damage, partial charge = proportionally less.
 *
 * GRAVITY WAKE:
 *   weapon.events.on('wake', ({ projX, projY, projAngle }) => { })
 *   Fires each frame while projectile is in flight. Use projAngle and
 *   perpendicular vectors to push/pull nearby objects in your physics step.
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class DarkMatterCannon {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.maxChargeDuration  = config.maxChargeDuration  ?? 3300;  // ms to reach full charge
    this.projSpeed          = config.projSpeed          ?? 3.2;   // px/frame — heavy and slow
    this.maxDistance        = config.maxDistance        ?? 750;   // px before proj expires
    this.hitRadius          = config.hitRadius          ?? 16;    // px for enemy hit detection
    this.pushFrames         = config.pushFrames         ?? 14;    // frames of push before blast
    this.muzzleOffset       = config.muzzleOffset       ?? 24;    // px from ship center to launch
    this.impactRadius       = config.impactRadius       ?? 120;   // px area damage radius
    this.shakeIntensity     = config.shakeIntensity     ?? 18;    // screen shake magnitude
    this.wakeWidth          = config.wakeWidth          ?? 40;    // px perpendicular wake spread
    this.autoRelease        = config.autoRelease        ?? true;  // auto-release at full charge
    this.autoLoop           = config.autoLoop           ?? false;
    this.idleDuration       = config.idleDuration       ?? 1200;  // ms between auto-loop shots

    // --- Internal state ---
    this._chargeLevel    = 0;       // 0 → 1
    this._charging       = false;
    this._chargeElapsed  = 0;       // ms
    this._proj           = null;
    this._target         = null;    // live reference to target GameObject
    this._phase          = 'idle';  // 'idle'|'charging'|'flying'|'exploding'
    this._idleTimer      = 0;
    this.loopTarget      = null;

    // Impact state
    this._impactX        = 0;
    this._impactY        = 0;
    this._impactLife     = 0;
    this._impactDur      = 80;      // frames

    // Particle pools
    this._chargeParticles  = [];
    this._wakeParticles    = [];
    this._impactParticles  = [];
    this._shockwaves       = [];
    this._cracks           = [];

    // Screen shake
    this._shake = { x: 0, y: 0, intensity: 0 };

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 10);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Call each frame while the fire button is held. */
  startCharge(target) {
    if (this._phase === 'flying' || this._phase === 'exploding') return;
    this._target   = target;
    this._charging = true;
    this._phase    = 'charging';
  }

  /** Call when the fire button is released. Fires the projectile. */
  release(target) {
    if (this._phase !== 'charging') return;
    this._target   = target ?? this._target;
    this._charging = false;
    this._fire();
  }

  /** Current charge level 0-1. Use to show a charge bar in your UI. */
  get chargeLevel() { return this._chargeLevel; }

  /** True while a projectile is in flight. */
  get isFlying() { return this._proj !== null; }

  /** Call every frame inside scene.update(). delta is ms since last frame. */
  update(delta = 16) {
    this.gfx.clear();

    // Decay screen shake
    if (this._shake.intensity > 0) {
      this._shake.intensity *= 0.82;
      this._shake.x = (Math.random() - 0.5) * this._shake.intensity;
      this._shake.y = (Math.random() - 0.5) * this._shake.intensity;
      if (this._shake.intensity < 0.3) {
        this._shake.x = 0; this._shake.y = 0; this._shake.intensity = 0;
      }
    }

    // Auto-loop
    if (this.autoLoop && this._phase === 'idle') {
      this._idleTimer += delta;
      if (this._idleTimer >= this.idleDuration && this.loopTarget) {
        this._idleTimer = 0;
        this.startCharge(this.loopTarget);
      }
    }

    // Advance charge
    if (this._charging && this._phase === 'charging') {
      this._chargeElapsed += delta;
      this._chargeLevel    = Math.min(this._chargeElapsed / this.maxChargeDuration, 1);
      if (this.autoRelease && this._chargeLevel >= 1) {
        this._charging = false;
        this._fire();
      }
    }

    if (this._phase === 'charging') this._drawChargeEffect();
    if (this._proj)                 this._updateProjectile(delta);
    if (this._phase === 'exploding') this._updateImpact();

    this._updateChargeParticles();
    this._updateWakeParticles();
  }

  /** Apply screen shake offset to a position — use when drawing your game world. */
  getShakeOffset() { return { x: this._shake.x, y: this._shake.y }; }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — firing
  // ---------------------------------------------------------------------------

  _fire() {
    if (!this._target) return;
    const angle = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y, this._target.x, this._target.y
    );
    this._proj = {
      x:         this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y:         this.owner.y + Math.sin(angle) * this.muzzleOffset,
      vx:        Math.cos(angle) * this.projSpeed,
      vy:        Math.sin(angle) * this.projSpeed,
      angle,
      charge:    this._chargeLevel,
      trail:     [],
      dist:      0,
      hitEnemy:  false,
      pushTimer: 0,
    };
    this._phase          = 'flying';
    this._chargeElapsed  = 0;
    this._wakeParticles  = [];
  }

  // ---------------------------------------------------------------------------
  // Private — projectile update
  // ---------------------------------------------------------------------------

  _updateProjectile(delta) {
    const p = this._proj;
    if (!p) return;

    const c    = p.charge;
    const size = 8 + c * 20;

    // --- Push phase: projectile and enemy move together ---
    if (p.hitEnemy && this._target) {
      p.pushTimer++;
      p.x += p.vx;
      p.y += p.vy;
      // Drag target along with projectile
      this._target.x += p.vx;
      this._target.y += p.vy;

      this._drawProjBody(p, size, c);

      if (p.pushTimer >= this.pushFrames) {
        // Detonate at projectile's current position
        this._spawnImpact(p.x, p.y, c);
        this._proj = null;
        this._phase = 'exploding';
      }
      return;
    }

    // --- Normal flight ---
    p.x += p.vx;
    p.y += p.vy;
    p.dist += this.projSpeed;

    // Emit gravity wake event for external physics
    this.events.emit('wake', { projX: p.x, projY: p.y, projAngle: p.angle });

    // Spawn wake particles
    if (Math.random() < 0.7) {
      const perp  = p.angle + Math.PI/2 * (Math.random() < 0.5 ? 1 : -1);
      const wdist = 20 + Math.random() * this.wakeWidth;
      this._wakeParticles.push({
        x:    p.x + Math.cos(perp) * wdist,
        y:    p.y + Math.sin(perp) * wdist,
        vx:   Math.cos(perp) * (1.5 + Math.random() * 1.5),
        vy:   Math.sin(perp) * (1.5 + Math.random() * 1.5),
        life: 1,
        size: Math.random() * 2 + 0.8,
        r: this._chargeColorVal(c).r,
        g: this._chargeColorVal(c).g,
        b: this._chargeColorVal(c).b,
      });
    }

    this._drawProjBody(p, size, c);

    // Hit check
    if (this._target) {
      const dist = Phaser.Math.Distance.Between(p.x, p.y, this._target.x, this._target.y);
      if (dist < this.hitRadius + c * 12) {
        p.hitEnemy = true;
        return;
      }
    }

    // Max distance
    if (p.dist >= this.maxDistance) {
      this._proj  = null;
      this._phase = 'idle';
    }
  }

  _drawProjBody(p, size, c) {
    const { r, g, b } = this._chargeColorVal(c);
    const colorInt    = Phaser.Display.Color.GetColor(r, g, b);

    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 28) p.trail.shift();

    // Trail — dark core with colored rim
    p.trail.forEach((pt, i) => {
      const s  = i / p.trail.length;
      const ts = size * s * 0.7;
      this.gfx.fillStyle(0x000000, s * 0.4);
      this.gfx.fillCircle(pt.x, pt.y, ts * 0.5);
      this.gfx.fillStyle(colorInt, s * 0.25);
      this.gfx.fillCircle(pt.x, pt.y, ts);
    });

    // Outer halo
    this.gfx.fillStyle(colorInt, 0.35);
    this.gfx.fillCircle(p.x, p.y, size * 2.2);
    this.gfx.fillStyle(colorInt, 0.10);
    this.gfx.fillCircle(p.x, p.y, size * 2.2); // double for softness

    // Dark core (drawn via native canvas for gradient)
    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    const cg = nCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, size);
    cg.addColorStop(0,    'rgba(0,0,0,0.97)');
    cg.addColorStop(0.55, `rgba(${r},${g},${b},0.6)`);
    cg.addColorStop(0.8,  'rgba(255,255,255,0.95)');
    cg.addColorStop(1,    `rgba(${r},${g},${b},0)`);
    nCtx.beginPath(); nCtx.arc(p.x, p.y, size, 0, Math.PI * 2);
    nCtx.fillStyle = cg; nCtx.fill();
    nCtx.restore();

    // Rotating orbit rings
    for (let ring = 0; ring < 3; ring++) {
      const rr = size * (1.1 + ring * 0.35);
      const sa = this.scene.time.now * 0.0001 * (ring % 2 === 0 ? 6 : -6) + ring * 1.0;
      this.gfx.lineStyle(1.5, colorInt, 0.55);
      this.gfx.beginPath();
      this.gfx.arc(p.x, p.y, rr, sa, sa + Math.PI * (0.35 + c * 0.3));
      this.gfx.strokePath();
    }

    // Random sparks
    if (Math.random() < 0.6) {
      const sa = Math.random() * Math.PI * 2;
      const sl = Math.random() * 14;
      this.gfx.lineStyle(1, colorInt, 0.7);
      this.gfx.beginPath();
      this.gfx.moveTo(p.x + Math.cos(sa)*size*0.8, p.y + Math.sin(sa)*size*0.8);
      this.gfx.lineTo(p.x + Math.cos(sa)*(size*0.8+sl), p.y + Math.sin(sa)*(size*0.8+sl));
      this.gfx.strokePath();
    }
  }

  // ---------------------------------------------------------------------------
  // Private — charge visual
  // ---------------------------------------------------------------------------

  _drawChargeEffect() {
    if (!this._target) return;
    const c      = this._chargeLevel;
    const angle  = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y, this._target.x, this._target.y
    );
    const mx     = this.owner.x + Math.cos(angle) * 20;
    const my     = this.owner.y + Math.sin(angle) * 20;
    const { r, g, b } = this._chargeColorVal(c);
    const colorInt    = Phaser.Display.Color.GetColor(r, g, b);
    const baseSize    = 5 + c * 22;

    // Spawn inward-streaming particles
    if (Math.random() < 0.5 + c * 0.45) {
      const spread = Math.PI * (1.0 + c * 0.6);
      const pAngle = angle + Math.PI + (Math.random() - 0.5) * spread;
      const dist   = 30 + Math.random() * 80;
      this._chargeParticles.push({
        x:  this.owner.x + Math.cos(pAngle) * dist,
        y:  this.owner.y + Math.sin(pAngle) * dist,
        tx: mx, ty: my,
        life: 1, size: Math.random() * 2.5 + 0.8,
        speed: 0.06 + Math.random() * 0.08,
        r, g, b,
      });
    }

    // Distortion rings at higher charges
    if (c > 0.3) {
      const da = (c - 0.3) / 0.7;
      for (let ring = 0; ring < 3; ring++) {
        const rr = 22 + ring * 14 + Math.sin(this.scene.time.now * 0.002 + ring) * 4;
        this.gfx.lineStyle(2, colorInt, da * 0.12);
        this.gfx.strokeCircle(this.owner.x, this.owner.y, rr);
      }
    }

    // Lightning arcs at high charge
    if (c > 0.55) {
      const arcA = (c - 0.55) / 0.45;
      const nCtx = this.scene.sys.canvas.getContext('2d');
      for (let arc = 0; arc < 3; arc++) {
        if (Math.random() > 0.4) continue;
        const a1 = Math.random() * Math.PI * 2;
        const ar = 15 + Math.random() * 20;
        const sx = mx + Math.cos(a1) * ar, sy = my + Math.sin(a1) * ar;
        nCtx.save();
        nCtx.beginPath(); nCtx.moveTo(sx, sy);
        let lx = sx, ly = sy;
        for (let seg = 0; seg < 5; seg++) {
          lx += (mx - sx) / 5 + (Math.random() - 0.5) * 14;
          ly += (my - sy) / 5 + (Math.random() - 0.5) * 14;
          nCtx.lineTo(lx, ly);
        }
        nCtx.lineTo(mx, my);
        nCtx.strokeStyle = `rgba(${r},${g},${b},${arcA * 0.7})`;
        nCtx.lineWidth = 0.8; nCtx.stroke();
        nCtx.restore();
      }
    }

    // Muzzle charge ball — dark core with bright accretion rim
    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    const cg = nCtx.createRadialGradient(mx, my, 0, mx, my, baseSize);
    cg.addColorStop(0,    'rgba(0,0,0,0.92)');
    cg.addColorStop(0.6,  `rgba(${r},${g},${b},0.7)`);
    cg.addColorStop(0.85, 'rgba(255,255,255,0.9)');
    cg.addColorStop(1,    `rgba(${r},${g},${b},0)`);
    nCtx.beginPath(); nCtx.arc(mx, my, baseSize, 0, Math.PI * 2);
    nCtx.fillStyle = cg; nCtx.fill();

    // Spinning rings
    const now = this.scene.time.now * 0.001;
    for (let ring = 0; ring < 3; ring++) {
      const ringR  = baseSize * (0.9 + ring * 0.45);
      const startA = now * 0.12 * (ring % 2 === 0 ? 1 : -1) + ring * 1.1;
      const arcLen = Math.PI * (0.3 + c * 0.55);
      nCtx.beginPath(); nCtx.arc(mx, my, ringR, startA, startA + arcLen);
      nCtx.strokeStyle = `rgba(${r},${g},${b},${0.3 + c * 0.5})`;
      nCtx.lineWidth = 1.2 + ring * 0.3; nCtx.stroke();
    }
    nCtx.restore();

    // Screen edge vignette at full charge
    if (c > 0.7) {
      const va   = (c - 0.7) / 0.3 * 0.35;
      const nCtx2 = this.scene.sys.canvas.getContext('2d');
      const vg   = nCtx2.createRadialGradient(cx, cy, 100, cx, cy, Math.max(W, H) * 0.8);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, `rgba(0,0,0,${va})`);
      nCtx2.save();
      nCtx2.fillStyle = vg;
      nCtx2.fillRect(0, 0,
        this.scene.sys.canvas.width,
        this.scene.sys.canvas.height
      );
      nCtx2.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Private — impact
  // ---------------------------------------------------------------------------

  _spawnImpact(x, y, charge) {
    this._impactX = x; this._impactY = y; this._impactLife = 0;
    this._shake.intensity = this.shakeIntensity;
    this._cracks = [];
    this._impactParticles = [];
    this._shockwaves = [];

    // Crack lines
    for (let i = 0; i < 8; i++) {
      const a    = Math.random() * Math.PI * 2;
      const len  = 40 + Math.random() * 80;
      const segs = 4 + Math.floor(Math.random() * 4);
      const pts  = [{ x, y }];
      let cx2 = x, cy2 = y, ca = a;
      for (let s = 0; s < segs; s++) {
        ca  += (Math.random() - 0.5) * 0.7;
        const sl = (len / segs) * (0.7 + Math.random() * 0.6);
        cx2 += Math.cos(ca) * sl; cy2 += Math.sin(ca) * sl;
        pts.push({ x: cx2, y: cy2 });
      }
      this._cracks.push({ pts, life: 1, alpha: 0.7 + Math.random() * 0.3 });
    }

    // Particles
    const count = Math.round(20 + charge * 20);
    for (let i = 0; i < count; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = (Math.random() * 6 + 2) * (0.7 + charge * 0.5);
      this._impactParticles.push({
        x, y,
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        life: 1, size: Math.random() * 4 + 1.5,
        type: Math.floor(Math.random() * 3),
      });
    }

    // Shockwaves (more at higher charge)
    const waves = 1 + Math.round(charge * 2);
    for (let i = 0; i < waves; i++) {
      this._shockwaves.push({
        x, y, r: 0, life: 1,
        maxR:  (this.impactRadius * 0.5) + i * (this.impactRadius * 0.35),
        delay: i * 10,
        thick: 3 - i,
      });
    }

    this.events.emit('impact', { x, y, radius: this.impactRadius, charge });
  }

  _updateImpact() {
    this._impactLife++;
    const progress = this._impactLife / this._impactDur;
    const sx = this._shake.x, sy = this._shake.y;
    const ix = this._impactX + sx, iy = this._impactY + sy;

    // Crack lines
    this._cracks.forEach(crack => {
      crack.life = Math.max(0, 1 - (progress - 0.1) / 0.9);
      if (crack.life <= 0) return;
      const nCtx = this.scene.sys.canvas.getContext('2d');
      nCtx.save();
      nCtx.beginPath();
      nCtx.moveTo(crack.pts[0].x + sx, crack.pts[0].y + sy);
      for (let i = 1; i < crack.pts.length; i++) nCtx.lineTo(crack.pts[i].x + sx, crack.pts[i].y + sy);
      nCtx.strokeStyle = `rgba(255,200,255,${crack.life * crack.alpha * 0.7})`;
      nCtx.lineWidth = 1; nCtx.stroke();
      nCtx.strokeStyle = `rgba(220,80,200,${crack.life * 0.3})`;
      nCtx.lineWidth = 3; nCtx.stroke();
      nCtx.restore();
    });

    // Shockwaves
    for (let i = this._shockwaves.length - 1; i >= 0; i--) {
      const sw = this._shockwaves[i];
      if (sw.delay > 0) { sw.delay--; continue; }
      sw.r    += sw.maxR / 45;
      sw.life -= 1 / 45;
      if (sw.life <= 0) { this._shockwaves.splice(i, 1); continue; }
      this.gfx.lineStyle(sw.thick + 1, 0xff50b4, sw.life * 0.6);
      this.gfx.strokeCircle(ix, iy, sw.r);
      this.gfx.lineStyle(1, 0xffffff, sw.life * 0.4);
      this.gfx.strokeCircle(ix, iy, sw.r * 0.85);
    }

    // Fireball (native canvas for gradient)
    const fbR = Math.min(progress * 3, 1) * 65;
    const fbA = progress < 0.15 ? progress / 0.15 : Math.max(0, 1 - (progress - 0.15) / 0.85);
    if (fbA > 0) {
      const nCtx = this.scene.sys.canvas.getContext('2d');
      nCtx.save();
      const fg = nCtx.createRadialGradient(ix, iy, 0, ix, iy, fbR);
      fg.addColorStop(0,    `rgba(255,255,255,${fbA * 0.95})`);
      fg.addColorStop(0.25, `rgba(255,200,255,${fbA * 0.85})`);
      fg.addColorStop(0.55, `rgba(180,20,140,${fbA * 0.7})`);
      fg.addColorStop(0.8,  `rgba(80,0,60,${fbA * 0.4})`);
      fg.addColorStop(1,    'rgba(0,0,0,0)');
      nCtx.beginPath(); nCtx.arc(ix, iy, fbR, 0, Math.PI * 2);
      nCtx.fillStyle = fg; nCtx.fill();
      nCtx.restore();
    }

    // Particles
    const colors = [0xff50c8, 0xffffff, 0xb4148c];
    for (let i = this._impactParticles.length - 1; i >= 0; i--) {
      const p = this._impactParticles[i];
      p.life -= 0.018;
      if (p.life <= 0) { this._impactParticles.splice(i, 1); continue; }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.96; p.vy *= 0.96;
      this.gfx.fillStyle(colors[p.type], p.life * 0.88);
      this.gfx.fillCircle(p.x + sx, p.y + sy, p.size * p.life);
    }

    if (progress >= 1 && this._shockwaves.length === 0 && this._impactParticles.length === 0) {
      this._phase     = 'idle';
      this._idleTimer = 0;
      this._chargeLevel = 0;
    }
  }

  // ---------------------------------------------------------------------------
  // Private — particles
  // ---------------------------------------------------------------------------

  _updateChargeParticles() {
    for (let i = this._chargeParticles.length - 1; i >= 0; i--) {
      const p = this._chargeParticles[i];
      p.x += (p.tx - p.x) * p.speed;
      p.y += (p.ty - p.y) * p.speed;
      p.life -= 0.035;
      if (p.life <= 0 || Math.hypot(p.x - p.tx, p.y - p.ty) < 3) {
        this._chargeParticles.splice(i, 1); continue;
      }
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(p.r, p.g, p.b), p.life * 0.85);
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
    }
  }

  _updateWakeParticles() {
    for (let i = this._wakeParticles.length - 1; i >= 0; i--) {
      const p = this._wakeParticles[i];
      p.life -= 0.055;
      if (p.life <= 0) { this._wakeParticles.splice(i, 1); continue; }
      p.x += p.vx; p.y += p.vy;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(p.r, p.g, p.b), p.life * 0.55);
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
    }
  }

  // ---------------------------------------------------------------------------
  // Private — color
  // ---------------------------------------------------------------------------

  _chargeColorVal(c) {
    if (c < 0.5) {
      const t = c / 0.5;
      return { r: Math.round(140 + t*80), g: Math.round(0 + t*20), b: Math.round(20 + t*80) };
    } else {
      const t = (c - 0.5) / 0.5;
      return { r: Math.round(220 + t*35), g: Math.round(20 + t*160), b: Math.round(100 + t*130) };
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

    this.weapon = new DarkMatterCannon(this, this.playerShip, {
      maxChargeDuration: 3300,  // ms to full charge (~3.3s)
      projSpeed:         3.2,   // px/frame — heavy, slow
      maxDistance:       750,   // px before proj expires
      pushFrames:        14,    // frames of push-back before blast
      impactRadius:      120,   // px area damage radius
      shakeIntensity:    18,    // screen shake magnitude
      autoRelease:       true,  // auto-fire at full charge
      autoLoop:          false,
    });

    // Massive area damage on detonation — scale by charge level
    this.weapon.events.on('impact', ({ x, y, radius, charge }) => {
      this.enemies.forEach(enemy => {
        const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
        if (dist <= radius) {
          const falloff    = 1 - (dist / radius);
          const chargeBonus = 0.5 + charge * 0.5; // 50% damage at 0 charge, 100% at full
          enemy.takeDamage(300 * falloff * chargeBonus);
        }
      });
    });

    // Gravity wake — push/pull nearby objects perpendicular to flight path
    this.weapon.events.on('wake', ({ projX, projY, projAngle }) => {
      const perpAngle = projAngle + Math.PI / 2;
      this.enemies.forEach(enemy => {
        const dist = Phaser.Math.Distance.Between(projX, projY, enemy.x, enemy.y);
        if (dist < 80) {
          // Determine which side of the path the enemy is on
          const dx  = enemy.x - projX, dy = enemy.y - projY;
          const dot = dx * Math.cos(perpAngle) + dy * Math.sin(perpAngle);
          const side = dot > 0 ? 1 : -1;
          const force = (1 - dist / 80) * 0.8;
          // Push objects outward from the path (gravity wake)
          enemy.body.velocity.x += Math.cos(perpAngle) * side * force;
          enemy.body.velocity.y += Math.sin(perpAngle) * side * force;
        }
      });
    });

    this.fireKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    const nearest = this.enemies[0];

    if (this.fireKey.isDown) {
      this.weapon.startCharge(nearest);
    } else if (Phaser.Input.Keyboard.JustUp(this.fireKey)) {
      this.weapon.release(nearest);
    }

    this.weapon.update(delta);

    // Apply screen shake to camera
    const shake = this.weapon.getShakeOffset();
    this.cameras.main.setScroll(
      this.cameras.main.scrollX + shake.x,
      this.cameras.main.scrollY + shake.y
    );
  }
}

*/
