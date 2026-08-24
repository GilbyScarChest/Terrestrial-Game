/**
 * TetherMine.js
 * Tether mine weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   A small hexagonal mine is launched and deploys at a midpoint between the
 *   player and the target. Once deployed it sits stationary in space with a
 *   visible trigger range ring. When an enemy ship enters range, three cyan
 *   energy tether beams snap out and connect to the enemy, draining its
 *   shields. While tethered, the mine slowly drifts toward the enemy, making
 *   it progressively harder to escape. A fuse timer arc around the mine
 *   counts down to detonation. On expiry the mine explodes in a cyan burst.
 *
 * USAGE:
 *   const weapon = new TetherMine(scene, playerShip);
 *   weapon.fire(targetPoint);    // {x,y} or GameObject — launches mine
 *   weapon.update(delta);        // call inside scene.update()
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('tether',   ({ enemy, numTethers }) => { })  — fires each frame per tethered enemy
 *   weapon.events.on('detonate', ({ x, y, radius }) => { })       — fires on mine expiry
 *
 * ENEMY DETECTION:
 *   Call weapon.checkTethers(enemyList) each frame.
 *   It returns an array of enemies currently in tether range.
 *   Apply shield drain to those enemies in your own update loop.
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class TetherMine {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.launchSpeed      = config.launchSpeed      ?? 3.5;   // px/frame projectile speed
    this.deployFraction   = config.deployFraction   ?? 0.55;  // 0-1 fraction of dist to target
    this.tetherRange      = config.tetherRange      ?? 85;    // px — trigger radius
    this.numTethers       = config.numTethers       ?? 3;     // number of tether beams
    this.mineDuration     = config.mineDuration     ?? 480;   // frames before detonation (~8s @ 60fps)
    this.detonateRadius   = config.detonateRadius   ?? 55;    // px — area damage on expiry
    this.driftSpeed       = config.driftSpeed       ?? 0.28;  // px/frame max drift toward enemy
    this.driftAccel       = config.driftAccel       ?? 0.035; // px/frame² acceleration
    this.muzzleOffset     = config.muzzleOffset     ?? 18;    // px from ship center to launch
    this.autoLoop         = config.autoLoop         ?? false;
    this.idleDuration     = config.idleDuration     ?? 1200;  // ms between auto-loop shots

    // Colors — body is grey metal, energy is cyan
    this.colorMetal       = config.colorMetal       ?? { r: 55,  g: 62,  b: 72  }; // hull fill
    this.colorMetalEdge   = config.colorMetalEdge   ?? { r: 140, g: 155, b: 170 }; // hull stroke
    this.colorCyan        = config.colorCyan        ?? { r: 40,  g: 220, b: 200 }; // energy / tethers
    this.colorCyanBright  = config.colorCyanBright  ?? { r: 180, g: 255, b: 240 }; // hot core

    // --- Internal state ---
    this._proj              = null;   // traveling mine projectile
    this._mine              = null;   // deployed mine { x, y, vx, vy }
    this._mineLife          = 0;
    this._tethers           = [];
    this._tetheredEnemies   = [];
    this._drainSparks       = [];
    this._mineParticles     = [];
    this._detonationParticles = [];
    this._phase             = 'idle'; // 'idle'|'launching'|'deployed'|'detonating'
    this._idleTimer         = 0;
    this.loopTarget         = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Launch the mine toward a target position or GameObject (must have x, y). */
  fire(target) {
    const tx    = target.x;
    const ty    = target.y;
    const angle = Phaser.Math.Angle.Between(this.owner.x, this.owner.y, tx, ty);
    const dist  = Phaser.Math.Distance.Between(this.owner.x, this.owner.y, tx, ty);
    const deployDist = dist * this.deployFraction;

    this._proj = {
      x:       this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y:       this.owner.y + Math.sin(angle) * this.muzzleOffset,
      vx:      Math.cos(angle) * this.launchSpeed,
      vy:      Math.sin(angle) * this.launchSpeed,
      targetX: this.owner.x + Math.cos(angle) * deployDist,
      targetY: this.owner.y + Math.sin(angle) * deployDist,
      trail:   [],
      age:     0,
    };
    this._phase     = 'launching';
    this._idleTimer = 0;
  }

  /**
   * Check which enemies are in tether range this frame.
   * Returns array of enemies currently being tethered.
   * Apply shield drain to these enemies in your own update loop.
   * @param {Array} enemies - Array of GameObjects with x, y
   */
  checkTethers(enemies) {
    if (!this._mine) return [];
    const inRange = enemies.filter(e =>
      Phaser.Math.Distance.Between(e.x, e.y, this._mine.x, this._mine.y) < this.tetherRange
    );
    if (inRange.length > 0) {
      this.events.emit('tether', { enemies: inRange, numTethers: this.numTethers });
    }
    return inRange;
  }

  /** Returns true while the mine is deployed. */
  get isDeployed() { return this._mine !== null; }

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

    if (this._proj)  this._updateProjectile();
    if (this._mine)  this._updateMine(delta);
    this._updateDrainSparks();
    this._updateDetonationParticles();

    // Done detonating
    if (this._phase === 'detonating' && this._detonationParticles.length === 0) {
      this._phase     = 'idle';
      this._idleTimer = 0;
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

  _updateProjectile() {
    const p = this._proj;
    p.age++;
    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 12) p.trail.shift();
    p.x += p.vx;
    p.y += p.vy;

    // Trail
    const { r: cr, g: cg, b: cb } = this.colorCyan;
    p.trail.forEach((pt, i) => {
      const s = i / p.trail.length;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), s * 0.35);
      this.gfx.fillCircle(pt.x, pt.y, 3 * s);
    });

    // Tiny mine body in flight — drawn via native canvas for rotation
    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    nCtx.translate(p.x, p.y);
    nCtx.rotate(p.age * 0.08);
    nCtx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      i === 0 ? nCtx.moveTo(Math.cos(a)*5, Math.sin(a)*5)
              : nCtx.lineTo(Math.cos(a)*5, Math.sin(a)*5);
    }
    nCtx.closePath();
    const { r: mr, g: mg, b: mb } = this.colorMetal;
    nCtx.fillStyle = `rgba(${mr},${mg},${mb},0.92)`;
    nCtx.fill();
    nCtx.strokeStyle = 'rgba(80,220,200,0.9)';
    nCtx.lineWidth = 1;
    nCtx.stroke();
    nCtx.restore();

    // Core glow
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(cr, cg, cb), 0.7);
    this.gfx.fillCircle(p.x, p.y, 1.5);

    // Arrival check
    const dist = Phaser.Math.Distance.Between(p.x, p.y, p.targetX, p.targetY);
    if (dist < 8 || p.age > 150) this._deployMine(p.x, p.y);
  }

  _deployMine(x, y) {
    this._proj      = null;
    this._mine      = { x, y, vx: 0, vy: 0 };
    this._mineLife  = 0;
    this._tethers   = [];
    this._mineParticles = [];
    this._phase     = 'deployed';

    // Orbiting energy particles
    for (let i = 0; i < 6; i++) {
      this._mineParticles.push({
        angle: (i / 6) * Math.PI * 2,
        r:     10 + Math.random() * 3,
        speed: (0.022 + Math.random() * 0.012) * (Math.random() < 0.5 ? 1 : -1),
        size:  Math.random() * 1.2 + 0.5,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Private — deployed mine
  // ---------------------------------------------------------------------------

  _updateMine(delta) {
    const m           = this._mine;
    const S           = 0.7; // mine body scale
    const nCtx        = this.scene.sys.canvas.getContext('2d');
    const { r: cr, g: cg, b: cb }   = this.colorCyan;
    const { r: cbr, g: cbg, b: cbb } = this.colorCyanBright;
    const { r: mr, g: mg, b: mb }   = this.colorMetal;
    const { r: mer, g: meg, b: meb } = this.colorMetalEdge;
    const cyanColor   = Phaser.Display.Color.GetColor(cr, cg, cb);
    const brightColor = Phaser.Display.Color.GetColor(cbr, cbg, cbb);
    const metalColor  = Phaser.Display.Color.GetColor(mr, mg, mb);
    const edgeColor   = Phaser.Display.Color.GetColor(mer, meg, meb);

    this._mineLife++;

    // --- Find tethered enemies (driven externally via checkTethers, but we
    //     also track nearest for drift and visual purposes) ---
    // For the visual we just check the loopTarget if set (preview mode).
    // In real game, drift is applied based on checkTethers() results.
    const nearestEnemy = this._nearestEnemy;
    const distToEnemy  = nearestEnemy
      ? Phaser.Math.Distance.Between(m.x, m.y, nearestEnemy.x, nearestEnemy.y)
      : Infinity;
    const inRange = distToEnemy < this.tetherRange;

    // Build/clear tethers
    if (inRange && this._tethers.length === 0) this._buildTethers();
    if (!inRange && this._tethers.length > 0) { this._tethers = []; m.vx = 0; m.vy = 0; }

    // Drift toward nearest enemy when tethered
    if (inRange && nearestEnemy && distToEnemy > 18) {
      const dx  = nearestEnemy.x - m.x;
      const dy  = nearestEnemy.y - m.y;
      const len = Math.sqrt(dx*dx + dy*dy);
      m.vx += (dx / len) * this.driftAccel;
      m.vy += (dy / len) * this.driftAccel;
      const spd = Math.sqrt(m.vx*m.vx + m.vy*m.vy);
      if (spd > this.driftSpeed) { m.vx = (m.vx/spd)*this.driftSpeed; m.vy = (m.vy/spd)*this.driftSpeed; }
    } else if (!inRange) {
      m.vx *= 0.88; m.vy *= 0.88;
    }
    m.x += m.vx; m.y += m.vy;

    // --- Range ring ---
    const ringAlpha = inRange ? 0.35 + Math.sin(this._mineLife * 0.3) * 0.15 : 0.08;
    this.gfx.lineStyle(0.8, cyanColor, ringAlpha);
    this.gfx.setDefaultStyles();
    // Draw dashed range ring via native ctx
    nCtx.save();
    nCtx.beginPath();
    nCtx.arc(m.x, m.y, this.tetherRange, 0, Math.PI * 2);
    nCtx.strokeStyle = `rgba(${cr},${cg},${cb},${ringAlpha})`;
    nCtx.lineWidth = 0.8;
    nCtx.setLineDash([3, 6]);
    nCtx.stroke();
    nCtx.setLineDash([]);
    nCtx.restore();

    // --- Tether beams ---
    if (inRange && nearestEnemy) {
      this._tethers.forEach(tether => {
        tether.alpha = Math.min(1, tether.alpha + 0.08);
        const a   = tether.alpha;
        const mAx = m.x + Math.cos(tether.offsetAngle + this._mineLife * 0.02) * 8 * S;
        const mAy = m.y + Math.sin(tether.offsetAngle + this._mineLife * 0.02) * 8 * S;
        const eOff = tether.offsetAngle * 0.3;
        const eAx = nearestEnemy.x + Math.cos(eOff) * 6;
        const eAy = nearestEnemy.y + Math.sin(eOff) * 6;
        const dx  = eAx - mAx, dy = eAy - mAy;
        const len = Math.sqrt(dx*dx + dy*dy);
        const nx  = -dy / len, ny = dx / len;

        tether.wobblePhase += tether.wobbleSpeed;

        const SEGS = 16;
        const pts  = [{ x: mAx, y: mAy }];
        for (let i = 1; i < SEGS; i++) {
          const s   = i / SEGS;
          const bx  = mAx + dx*s, by = mAy + dy*s;
          const wob = Math.sin(s*Math.PI*3 + tether.wobblePhase)*2.5 + (Math.random()-0.5)*0.6;
          pts.push({ x: bx + nx*wob, y: by + ny*wob });
        }
        pts.push({ x: eAx, y: eAy });

        // Outer glow
        nCtx.save();
        nCtx.beginPath();
        nCtx.moveTo(pts[0].x, pts[0].y);
        pts.forEach(p => nCtx.lineTo(p.x, p.y));
        nCtx.strokeStyle = `rgba(${cr},${cg},${cb},${a*0.12})`;
        nCtx.lineWidth = 7; nCtx.lineCap = 'round'; nCtx.stroke();
        // Mid glow
        nCtx.beginPath();
        nCtx.moveTo(pts[0].x, pts[0].y);
        pts.forEach(p => nCtx.lineTo(p.x, p.y));
        nCtx.strokeStyle = `rgba(80,240,220,${a*0.25})`;
        nCtx.lineWidth = 3.5; nCtx.stroke();
        // Core
        nCtx.beginPath();
        nCtx.moveTo(pts[0].x, pts[0].y);
        pts.forEach(p => nCtx.lineTo(p.x, p.y));
        nCtx.strokeStyle = `rgba(${cbr},${cbg},${cbb},${a*0.9})`;
        nCtx.lineWidth = 1.2; nCtx.stroke();
        nCtx.restore();

        // Drain sparks at enemy end
        if (Math.random() < 0.3) {
          this._drainSparks.push({
            x: eAx + (Math.random()-0.5)*4,
            y: eAy + (Math.random()-0.5)*4,
            vx: (Math.random()-0.5)*2,
            vy: (Math.random()-0.5)*2,
            life: 1, size: Math.random()*2+0.8,
          });
        }
      });

      // Enemy drain flash
      this.gfx.fillStyle(cyanColor, 0.10);
      this.gfx.fillCircle(nearestEnemy.x, nearestEnemy.y, 15 + Math.sin(this._mineLife*0.4)*3);

      // Drift thruster flicker (behind mine, away from enemy)
      const driftAngle = Phaser.Math.Angle.Between(m.x, m.y, nearestEnemy.x, nearestEnemy.y);
      const tx2 = m.x - Math.cos(driftAngle)*10;
      const ty2 = m.y - Math.sin(driftAngle)*10;
      this.gfx.fillStyle(cyanColor, 0.3 + Math.random()*0.3);
      this.gfx.fillCircle(tx2, ty2, 3 + Math.random()*2);
    }

    // --- Orbiting energy particles ---
    this._mineParticles.forEach(p => {
      p.angle += p.speed;
      const px = m.x + Math.cos(p.angle) * p.r;
      const py = m.y + Math.sin(p.angle) * p.r;
      this.gfx.fillStyle(cyanColor, 0.7);
      this.gfx.fillCircle(px, py, p.size);
    });

    // --- Mine body (grey metal hex, cyan energy) ---
    nCtx.save();
    nCtx.translate(m.x, m.y);
    nCtx.rotate(this._mineLife * 0.025);

    // Outer hex — grey metal fill
    nCtx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      i === 0 ? nCtx.moveTo(Math.cos(a)*8*S, Math.sin(a)*8*S)
              : nCtx.lineTo(Math.cos(a)*8*S, Math.sin(a)*8*S);
    }
    nCtx.closePath();
    nCtx.fillStyle = `rgba(${mr},${mg},${mb},0.92)`;
    nCtx.fill();
    nCtx.strokeStyle = inRange
      ? `rgba(${mer},${meg},${meb},0.95)`
      : `rgba(110,125,140,0.7)`;
    nCtx.lineWidth = 1.2;
    nCtx.stroke();

    // Panel line inset hex
    nCtx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.52;
      i === 0 ? nCtx.moveTo(Math.cos(a)*5*S, Math.sin(a)*5*S)
              : nCtx.lineTo(Math.cos(a)*5*S, Math.sin(a)*5*S);
    }
    nCtx.closePath();
    nCtx.strokeStyle = 'rgba(80,92,106,0.6)';
    nCtx.lineWidth = 0.7;
    nCtx.stroke();

    // Rivet dots at corners
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      nCtx.beginPath();
      nCtx.arc(Math.cos(a)*7.5*S, Math.sin(a)*7.5*S, 0.9, 0, Math.PI*2);
      nCtx.fillStyle = 'rgba(130,145,160,0.8)';
      nCtx.fill();
    }

    // Cyan energy core
    const coreGrad = nCtx.createRadialGradient(0,0,0,0,0,4*S);
    coreGrad.addColorStop(0, `rgba(${cbr},${cbg},${cbb},${inRange?0.95:0.55})`);
    coreGrad.addColorStop(0.5, `rgba(${cr},${cg},${cb},${inRange?0.65:0.3})`);
    coreGrad.addColorStop(1, 'rgba(20,120,110,0)');
    nCtx.beginPath(); nCtx.arc(0, 0, 4*S, 0, Math.PI*2);
    nCtx.fillStyle = coreGrad; nCtx.fill();

    // Cyan spike emitters
    for (let i = 0; i < this.numTethers; i++) {
      const a = (i / this.numTethers) * Math.PI * 2 + this._mineLife * 0.02;
      nCtx.beginPath();
      nCtx.moveTo(Math.cos(a)*7*S, Math.sin(a)*7*S);
      nCtx.lineTo(Math.cos(a)*11*S, Math.sin(a)*11*S);
      nCtx.strokeStyle = inRange ? `rgba(${cr},255,220,0.9)` : `rgba(${cr},${cg},${cb},0.4)`;
      nCtx.lineWidth = 1.2; nCtx.stroke();
      nCtx.beginPath();
      nCtx.arc(Math.cos(a)*7*S, Math.sin(a)*7*S, 1.5, 0, Math.PI*2);
      nCtx.fillStyle = inRange ? `rgba(${cbr},${cbg},${cbb},0.95)` : `rgba(${cr},${cg},${cb},0.5)`;
      nCtx.fill();
    }
    nCtx.restore();

    // --- Fuse timer arc (drains down, drawn outside rotation) ---
    const fuseProgress = 1 - this._mineLife / this.mineDuration;
    nCtx.save();
    nCtx.beginPath();
    nCtx.arc(m.x, m.y, 14, -Math.PI/2, -Math.PI/2 + fuseProgress * Math.PI * 2);
    nCtx.strokeStyle = `rgba(${cr},${cg},${cb},${inRange?0.6:0.3})`;
    nCtx.lineWidth = 1.5; nCtx.stroke();
    nCtx.restore();

    if (this._mineLife >= this.mineDuration) this._detonateMine();
  }

  _buildTethers() {
    this._tethers = [];
    for (let i = 0; i < this.numTethers; i++) {
      this._tethers.push({
        offsetAngle:  (i / this.numTethers) * Math.PI * 2,
        wobblePhase:  Math.random() * Math.PI * 2,
        wobbleSpeed:  0.08 + Math.random() * 0.06,
        alpha:        0,
      });
    }
  }

  _detonateMine() {
    const { x, y } = this._mine;
    const { r: cr, g: cg, b: cb }   = this.colorCyan;
    const { r: cbr, g: cbg, b: cbb } = this.colorCyanBright;

    for (let i = 0; i < 24; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 4 + 1.5;
      this._detonationParticles.push({
        x, y,
        vx: Math.cos(a) * spd, vy: Math.sin(a) * spd,
        life: 1, size: Math.random() * 2.5 + 1,
        bright: Math.random() < 0.5,
        cr, cg, cb, cbr, cbg, cbb,
      });
    }

    this.events.emit('detonate', { x, y, radius: this.detonateRadius });
    this._mine    = null;
    this._tethers = [];
    this._drainSparks = [];
    this._phase   = 'detonating';
  }

  // ---------------------------------------------------------------------------
  // Private — particles
  // ---------------------------------------------------------------------------

  _updateDrainSparks() {
    const { r, g, b } = this.colorCyanBright;
    for (let i = this._drainSparks.length - 1; i >= 0; i--) {
      const s = this._drainSparks[i];
      s.life -= 0.08;
      if (s.life <= 0) { this._drainSparks.splice(i, 1); continue; }
      s.x += s.vx; s.y += s.vy;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), s.life * 0.85);
      this.gfx.fillCircle(s.x, s.y, s.size * s.life);
    }
  }

  _updateDetonationParticles() {
    for (let i = this._detonationParticles.length - 1; i >= 0; i--) {
      const p = this._detonationParticles[i];
      p.life -= 0.022;
      if (p.life <= 0) { this._detonationParticles.splice(i, 1); continue; }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.96; p.vy *= 0.96;
      const color = p.bright
        ? Phaser.Display.Color.GetColor(p.cbr, p.cbg, p.cbb)
        : Phaser.Display.Color.GetColor(p.cr, p.cg, p.cb);
      this.gfx.fillStyle(color, p.life * 0.85);
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
    }
  }

  // ---------------------------------------------------------------------------
  // Internal helper — set nearest enemy reference for drift/visual
  // (called automatically by checkTethers; also set manually for autoLoop)
  // ---------------------------------------------------------------------------
  set _nearestEnemyRef(enemy) { this.__nearestEnemy = enemy; }
  get _nearestEnemy()          { return this.__nearestEnemy ?? null; }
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

    this.weapon = new TetherMine(this, this.playerShip, {
      tetherRange:    85,    // px trigger radius
      numTethers:     3,     // beams per tethered ship
      mineDuration:   480,   // frames (~8s @ 60fps)
      driftSpeed:     0.28,  // px/frame max drift toward enemy
      detonateRadius: 55,    // px area blast on expiry
      autoLoop:       false,
    });

    // Shield drain while tethered
    this.weapon.events.on('tether', ({ enemies }) => {
      enemies.forEach(enemy => {
        enemy.drainShield(8); // 8 shield per frame — scale to taste
      });
    });

    // Area damage on detonation
    this.weapon.events.on('detonate', ({ x, y, radius }) => {
      this.enemies.forEach(enemy => {
        const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
        if (dist <= radius) {
          const falloff = 1 - (dist / radius);
          enemy.takeDamage(35 * falloff);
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

    // Check tethers + pass nearest enemy reference for drift
    const tethered = this.weapon.checkTethers(this.enemies);
    if (tethered.length > 0) {
      // Feed nearest tethered enemy to weapon for drift targeting
      this.weapon._nearestEnemyRef = tethered.reduce((nearest, e) => {
        const d = Phaser.Math.Distance.Between(
          this.weapon._mine?.x ?? 0, this.weapon._mine?.y ?? 0, e.x, e.y
        );
        return d < nearest.dist ? { enemy: e, dist: d } : nearest;
      }, { enemy: null, dist: Infinity }).enemy;
    } else {
      this.weapon._nearestEnemyRef = null;
    }
  }
}

*/
