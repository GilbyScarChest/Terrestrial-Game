/**
 * FighterSquadron.js
 * Fighter squadron weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Deploys 5 small autonomous fighter craft from bays across the belly of the
 *   player ship. Each fighter launches with a staggered airlock puff, then
 *   spreads into a loose orbit formation around the nearest enemy, firing rapid
 *   bolts for 6-8 seconds. When the combat timer expires all fighters break off
 *   and return to dock. Fighters can be destroyed by enemy fire — each has HP,
 *   flashes when hit, and explodes on death with a fireball, shockwave rings,
 *   and tumbling debris. Three safety nets prevent fighters getting stuck on RTB:
 *   a per-bay dock check, a wide ship-center pickup radius, and a hard timeout
 *   that despawns any fighter that can't dock within a reasonable window.
 *
 * USAGE:
 *   const weapon = new FighterSquadron(scene, playerShip);
 *   weapon.fire(targetEnemy);    // launches all 5 fighters
 *   weapon.update(delta);        // call inside scene.update()
 *
 * DAMAGE / EVENTS:
 *   weapon.events.on('fighterDestroyed', ({ fighterIndex, x, y }) => { })
 *   weapon.events.on('fighterDocked',    ({ fighterIndex }) => { })
 *   weapon.events.on('boltHit',          ({ enemy, fighterIndex }) => { })
 *   weapon.events.on('allRecovered',     () => { })   — all fighters docked or destroyed
 *
 * ENEMY FIRE INTEGRATION:
 *   Call weapon.checkEnemyBolt(bx, by, damage) each frame for any enemy
 *   projectile position to test hits against active fighters. Returns the
 *   hit fighter index or -1 if no hit.
 *
 * BAY POSITIONS:
 *   Defined in local ship space (ship facing right = angle 0).
 *   Adjust bayLocal to match your ship sprite dimensions.
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class FighterSquadron {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner - Ship that owns this weapon (must have x, y, rotation)
   * @param {object} config                       - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.fighterCount    = config.fighterCount    ?? 5;
    this.deployStagger   = config.deployStagger   ?? 14;    // frames between each launch
    this.combatDuration  = config.combatDuration  ?? null;  // frames; null = random 6-8s
    this.fighterSpeed    = config.fighterSpeed     ?? 3.2;   // px/frame
    this.fighterMaxSpeed = config.fighterMaxSpeed  ?? 4.0;
    this.fighterTurn     = config.fighterTurn      ?? 0.06;  // radians/frame
    this.orbitRadius     = config.orbitRadius      ?? 55;    // px base orbit radius
    this.fireInterval    = config.fireInterval     ?? 22;    // frames between shots
    this.boltSpeed       = config.boltSpeed        ?? 7.0;   // px/frame
    this.boltMaxDist     = config.boltMaxDist      ?? 300;   // px max bolt range
    this.boltHitRadius   = config.boltHitRadius    ?? 12;    // px vs enemy
    this.returnSpeed     = config.returnSpeed      ?? 3.5;
    this.dockRadius      = config.dockRadius       ?? 20;    // px to consider docked
    this.shipPickupRadius= config.shipPickupRadius ?? 28;    // px wide pickup near ship center
    this.rtbTimeout      = config.rtbTimeout       ?? 300;   // frames before forced despawn
    this.fighterHP       = config.fighterHP        ?? 3;
    this.fighterHitRadius= config.fighterHitRadius ?? 10;    // px vs enemy bolts
    this.autoLoop        = config.autoLoop         ?? false;
    this.idleDuration    = config.idleDuration     ?? 2000;  // ms between auto-loop shots

    // Bay positions in local ship space (ship facing right = angle 0)
    // lx/ly are pixel offsets from ship center
    this.bayLocal = config.bayLocal ?? [
      { lx:-12, ly: 8 },
      { lx: -6, ly:10 },
      { lx:  0, ly:11 },
      { lx:  6, ly:10 },
      { lx: 12, ly: 8 },
    ];

    // Per-fighter visual styles — muted military palette
    this.fighterStyles = config.fighterStyles ?? [
      { hull:'#7a8898', trim:'#a0b0c0', engine:'255,140,60'  },
      { hull:'#6a7880', trim:'#90a0b0', engine:'180,200,255' },
      { hull:'#848090', trim:'#a09ab0', engine:'200,160,255' },
      { hull:'#788070', trim:'#a0aa90', engine:'140,220,120' },
      { hull:'#7a7870', trim:'#a8a498', engine:'255,180,60'  },
    ];

    // --- Internal state ---
    this._fighters        = [];
    this._bolts           = [];
    this._exhaustParts    = [];
    this._impactParts     = [];
    this._bayParts        = [];
    this._explosions      = [];
    this._deployQueue     = [];
    this._active          = false;
    this._idleTimer       = 0;
    this._combatTimer     = 0;
    this.loopTarget       = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Launch the fighter squadron toward a target GameObject (must have x, y). */
  fire(target) {
    if (this._active) return;
    this._deployQueue = [];
    for (let i = 0; i < this.fighterCount; i++) {
      this._deployQueue.push({ idx: i, timer: i * this.deployStagger, target });
    }
    const dur = this.combatDuration
      ?? Math.round((6 + Math.random() * 2) * 60);
    this._combatTimer = dur;
    this._active      = true;
    this._idleTimer   = 0;
  }

  /**
   * Check an enemy projectile position against all active fighters.
   * Call this each frame for any enemy bolt in your game.
   * @param {number} bx     - bolt x
   * @param {number} by     - bolt y
   * @param {number} damage - HP to remove on hit (default 1)
   * @returns {number} hit fighter index, or -1 if no hit
   */
  checkEnemyBolt(bx, by, damage = 1) {
    for (let i = this._fighters.length - 1; i >= 0; i--) {
      const f = this._fighters[i];
      if (f.state === 'returning') continue; // RTB fighters evade
      if (Phaser.Math.Distance.Between(bx, by, f.x, f.y) < this.fighterHitRadius) {
        f.hp         -= damage;
        f.flashTimer  = 8;
        // Small hit spark
        this._impactParts.push({
          x: bx, y: by,
          vx: (Math.random()-0.5)*3, vy: (Math.random()-0.5)*3,
          life: 1, size: 2.5, muzzle: false, col: '255,80,40',
        });
        if (f.hp <= 0) {
          this._spawnExplosion(f.x, f.y, f.st);
          this.events.emit('fighterDestroyed', { fighterIndex: f.idx, x: f.x, y: f.y });
          this._fighters.splice(i, 1);
        }
        return f.idx;
      }
    }
    return -1;
  }

  /** Returns true while the squadron is deployed. */
  get isActive() { return this._active; }

  /** Returns how many fighters are currently in attack state. */
  get attackingCount() {
    return this._fighters.filter(f => f.state === 'attacking').length;
  }

  /** Call every frame inside scene.update(). delta is ms since last frame. */
  update(delta = 16) {
    this.gfx.clear();
    const dtScale = delta / 16;

    // Auto-loop
    if (this.autoLoop && !this._active) {
      this._idleTimer += delta;
      if (this._idleTimer >= this.idleDuration && this.loopTarget) {
        this._idleTimer = 0;
        this.fire(this.loopTarget);
      }
    }

    // Process deploy queue
    for (let i = this._deployQueue.length - 1; i >= 0; i--) {
      this._deployQueue[i].timer -= dtScale;
      if (this._deployQueue[i].timer <= 0) {
        const q = this._deployQueue[i];
        this._launchFighter(q.idx, q.target);
        this._deployQueue.splice(i, 1);
      }
    }

    // Combat timer countdown
    if (this._deployQueue.length === 0 &&
        this._fighters.some(f => f.state === 'attacking')) {
      this._combatTimer -= dtScale;
      if (this._combatTimer <= 0) {
        this._fighters.forEach(f => {
          if (f.state === 'attacking') f.state = 'returning';
        });
      }
    }

    this._updateBayParts(dtScale);
    this._updateExhaust(dtScale);
    this._updateExplosions(dtScale);
    this._updateImpactParts(dtScale);
    this._updateBolts(dtScale);
    this._updateFighters(dtScale);

    // Check completion
    const allDone = this._deployQueue.length === 0
      && this._fighters.length === 0
      && this._bolts.length === 0
      && this._explosions.length === 0
      && this._impactParts.filter(p => !p.muzzle).length === 0;

    if (allDone && this._active) {
      this._active = false;
      this.events.emit('allRecovered');
    }
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — fighter launch
  // ---------------------------------------------------------------------------

  _launchFighter(idx, target) {
    const shipAngle = this.owner.rotation;
    const bay       = this.bayLocal[idx % this.bayLocal.length];
    const cos = Math.cos(shipAngle), sin = Math.sin(shipAngle);
    const wx  = this.owner.x + bay.lx*cos - bay.ly*sin;
    const wy  = this.owner.y + bay.lx*sin + bay.ly*cos;

    // Eject away from ship nose with slight spread
    const ejectAngle = shipAngle + Math.PI + (idx - Math.floor(this.fighterCount/2)) * 0.18;

    this._fighters.push({
      x:  wx, y: wy,
      vx: Math.cos(ejectAngle) * this.fighterSpeed,
      vy: Math.sin(ejectAngle) * this.fighterSpeed,
      angle:       ejectAngle,
      speed:       this.fighterSpeed,
      state:       'deploying',
      deployTimer: 0,
      deployDur:   20,
      rtbTimer:    0,
      fireTimer:   Math.floor(Math.random() * this.fireInterval),
      hp:          this.fighterHP,
      flashTimer:  0,
      idx,
      st:    this.fighterStyles[idx % this.fighterStyles.length],
      trail: [],
      target,
    });

    // Bay decompression puff
    for (let k = 0; k < 10; k++) {
      const a   = ejectAngle + (Math.random()-0.5) * 1.0;
      const spd = Math.random() * 2.5 + 0.8;
      this._bayParts.push({
        x: wx, y: wy,
        vx: Math.cos(a)*spd, vy: Math.sin(a)*spd,
        life: 1, size: Math.random()*3+1.5,
        type: Math.random() < 0.6 ? 'steam' : 'spark',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Private — fighter update
  // ---------------------------------------------------------------------------

  _updateFighters(dtScale) {
    const now = this.scene.time.now;

    for (let i = this._fighters.length - 1; i >= 0; i--) {
      const f = this._fighters[i];
      if (f.flashTimer > 0) f.flashTimer -= dtScale;

      // Trail
      f.trail.push({ x: f.x, y: f.y });
      if (f.trail.length > 8) f.trail.shift();
      f.trail.forEach((p, j) => {
        const s = j / f.trail.length;
        this.gfx.fillStyle(
          Phaser.Display.Color.GetColor(...f.st.engine.split(',').map(Number)),
          s * 0.3
        );
        this.gfx.fillCircle(p.x, p.y, 1.5 * s);
      });

      if (f.state === 'deploying') {
        f.deployTimer += dtScale;
        f.x += f.vx * dtScale; f.y += f.vy * dtScale;
        this._addExhaust(f);
        if (f.deployTimer >= f.deployDur) f.state = 'attacking';

      } else if (f.state === 'attacking') {
        // Orbit enemy in loose formation
        const orbitPhase = now * 0.000025 + f.idx * (Math.PI*2 / this.fighterCount);
        const idealDist  = this.orbitRadius + f.idx * 8;
        const orbitX     = f.target.x + Math.cos(orbitPhase) * idealDist;
        const orbitY     = f.target.y + Math.sin(orbitPhase) * idealDist * 0.7;
        this._steerToward(f, orbitX, orbitY, this.fighterTurn * dtScale);
        f.speed = Math.min(f.speed + 0.05 * dtScale, this.fighterMaxSpeed);
        f.vx = Math.cos(f.angle) * f.speed;
        f.vy = Math.sin(f.angle) * f.speed;
        f.x += f.vx * dtScale; f.y += f.vy * dtScale;
        this._addExhaust(f, 0.5);

        // Rapid fire
        f.fireTimer += dtScale;
        if (f.fireTimer >= this.fireInterval) {
          f.fireTimer = 0;
          this._fireBolt(f);
          // Muzzle flash
          this._impactParts.push({
            x: f.x + Math.cos(f.angle)*10,
            y: f.y + Math.sin(f.angle)*10,
            vx: 0, vy: 0, life: 1, size: 3, muzzle: true,
            col: f.st.engine,
          });
        }

      } else if (f.state === 'returning') {
        f.rtbTimer += dtScale;

        // Hard timeout — despawn if stuck
        if (f.rtbTimer >= this.rtbTimeout) {
          this._spawnDespawnPuff(f.x, f.y);
          this.events.emit('fighterDocked', { fighterIndex: f.idx });
          this._fighters.splice(i, 1);
          continue;
        }

        // Wide pickup radius near ship center
        const distToShip = Phaser.Math.Distance.Between(
          f.x, f.y, this.owner.x, this.owner.y
        );
        if (distToShip < this.shipPickupRadius) {
          this._spawnDespawnPuff(f.x, f.y);
          this.events.emit('fighterDocked', { fighterIndex: f.idx });
          this._fighters.splice(i, 1);
          continue;
        }

        // Navigate to bay
        const shipAngle = this.owner.rotation;
        const bay       = this.bayLocal[f.idx % this.bayLocal.length];
        const cos = Math.cos(shipAngle), sin = Math.sin(shipAngle);
        const wx  = this.owner.x + bay.lx*cos - bay.ly*sin;
        const wy  = this.owner.y + bay.lx*sin + bay.ly*cos;
        const distToBay = Phaser.Math.Distance.Between(f.x, f.y, wx, wy);

        // Decelerate on approach
        const approachSpeed = distToBay < 50
          ? Math.max(1.2, this.returnSpeed * (distToBay / 50))
          : this.returnSpeed;

        this._steerToward(f, wx, wy, this.fighterTurn * 1.4 * dtScale);
        f.speed = Math.min(f.speed + 0.04 * dtScale, approachSpeed);
        f.vx = Math.cos(f.angle) * f.speed;
        f.vy = Math.sin(f.angle) * f.speed;
        f.x += f.vx * dtScale; f.y += f.vy * dtScale;
        this._addExhaust(f, 0.3);

        if (distToBay < this.dockRadius) {
          this._spawnDespawnPuff(wx, wy);
          this.events.emit('fighterDocked', { fighterIndex: f.idx });
          this._fighters.splice(i, 1);
          continue;
        }
      }

      this._drawFighter(f);
    }
  }

  _steerToward(f, tx, ty, turnRate) {
    const targetAngle = Phaser.Math.Angle.Between(f.x, f.y, tx, ty);
    const diff        = Phaser.Math.Angle.Wrap(targetAngle - f.angle);
    f.angle += Math.sign(diff) * Math.min(Math.abs(diff), turnRate);
  }

  _addExhaust(f, chance = 0.6) {
    if (Math.random() > chance) return;
    this._exhaustParts.push({
      x:   f.x - Math.cos(f.angle) * 8,
      y:   f.y - Math.sin(f.angle) * 8,
      vx: -Math.cos(f.angle)*(Math.random()+0.4) + (Math.random()-0.5)*0.8,
      vy: -Math.sin(f.angle)*(Math.random()+0.4) + (Math.random()-0.5)*0.8,
      life: 1, size: Math.random()*2+1, col: f.st.engine,
    });
  }

  // ---------------------------------------------------------------------------
  // Private — bolts
  // ---------------------------------------------------------------------------

  _fireBolt(fighter) {
    const aimAngle = Phaser.Math.Angle.Between(
      fighter.x, fighter.y, fighter.target.x, fighter.target.y
    );
    const spread = (Math.random()-0.5) * 0.15;
    const angle  = aimAngle + spread;
    const [r,g,b] = fighter.st.engine.split(',').map(Number);
    this._bolts.push({
      x:      fighter.x, y: fighter.y,
      vx:     Math.cos(angle) * this.boltSpeed,
      vy:     Math.sin(angle) * this.boltSpeed,
      angle, dist: 0, dead: false, r, g, b,
      fighterIdx: fighter.idx,
      target: fighter.target,
    });
  }

  _updateBolts(dtScale) {
    const W = this.scene.sys.canvas.width;
    const H = this.scene.sys.canvas.height;

    for (let i = this._bolts.length - 1; i >= 0; i--) {
      const b = this._bolts[i];
      if (b.dead) { this._bolts.splice(i, 1); continue; }
      b.x += b.vx * dtScale; b.y += b.vy * dtScale;
      b.dist += this.boltSpeed * dtScale;

      if (b.dist >= this.boltMaxDist
        || b.x < -10 || b.x > W+10
        || b.y < -10 || b.y > H+10) {
        b.dead = true; continue;
      }

      // Hit enemy
      const dist = Phaser.Math.Distance.Between(b.x, b.y, b.target.x, b.target.y);
      if (dist < this.boltHitRadius) {
        this._impactParts.push({
          x: b.target.x + (Math.random()-0.5)*8,
          y: b.target.y + (Math.random()-0.5)*8,
          vx: (Math.random()-0.5)*3, vy: (Math.random()-0.5)*3,
          life: 1, size: Math.random()*2+0.8, muzzle: false,
          col: `${b.r},${b.g},${b.b}`,
        });
        this.events.emit('boltHit', { enemy: b.target, fighterIndex: b.fighterIdx });
        b.dead = true;
        continue;
      }

      // Draw bolt
      const nCtx = this.scene.sys.canvas.getContext('2d');
      nCtx.save();
      nCtx.translate(b.x, b.y); nCtx.rotate(b.angle);
      nCtx.beginPath(); nCtx.ellipse(0,0,6,1.5,0,0,Math.PI*2);
      nCtx.fillStyle = `rgba(${b.r},${b.g},${b.b},0.85)`; nCtx.fill();
      nCtx.beginPath(); nCtx.ellipse(0,0,3,0.8,0,0,Math.PI*2);
      nCtx.fillStyle = 'rgba(255,255,220,0.9)'; nCtx.fill();
      nCtx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Private — drawing
  // ---------------------------------------------------------------------------

  _drawFighter(f) {
    const nCtx = this.scene.sys.canvas.getContext('2d');
    const st   = f.st;
    const flashAlpha = f.flashTimer > 0
      ? Math.min(f.flashTimer / 6, 1) * 0.7
      : 0;

    nCtx.save();
    nCtx.translate(f.x, f.y);
    nCtx.rotate(f.angle);

    // Engine glow
    nCtx.beginPath(); nCtx.arc(-7,0,3.5,0,Math.PI*2);
    nCtx.fillStyle = `rgba(${st.engine},0.6)`; nCtx.fill();

    // Body
    nCtx.beginPath();
    nCtx.moveTo(8,0); nCtx.lineTo(2,-2.5); nCtx.lineTo(-5,-2);
    nCtx.lineTo(-7,0); nCtx.lineTo(-5,2); nCtx.lineTo(2,2.5); nCtx.closePath();
    nCtx.fillStyle = flashAlpha > 0
      ? `rgba(255,200,200,${0.5+flashAlpha*0.5})`
      : st.hull;
    nCtx.fill();
    nCtx.strokeStyle = st.trim; nCtx.lineWidth = 0.6; nCtx.stroke();

    // Delta wings
    nCtx.beginPath(); nCtx.moveTo(1,-2.5); nCtx.lineTo(-3,-8); nCtx.lineTo(-6,-2); nCtx.closePath();
    nCtx.fillStyle = flashAlpha>0?'rgba(255,180,180,0.8)':st.hull;
    nCtx.fill(); nCtx.strokeStyle=st.trim; nCtx.lineWidth=0.5; nCtx.stroke();
    nCtx.beginPath(); nCtx.moveTo(1,2.5); nCtx.lineTo(-3,8); nCtx.lineTo(-6,2); nCtx.closePath();
    nCtx.fillStyle = flashAlpha>0?'rgba(255,180,180,0.8)':st.hull;
    nCtx.fill(); nCtx.strokeStyle=st.trim; nCtx.lineWidth=0.5; nCtx.stroke();

    // Canopy
    nCtx.beginPath(); nCtx.ellipse(3,0,2.5,1.5,0,0,Math.PI*2);
    nCtx.fillStyle='rgba(160,200,220,0.5)'; nCtx.fill();

    // Panel line
    nCtx.beginPath(); nCtx.moveTo(5,0); nCtx.lineTo(-4,0);
    nCtx.strokeStyle='rgba(50,60,70,0.5)'; nCtx.lineWidth=0.5; nCtx.stroke();

    nCtx.restore();

    // HP pips — drawn via gfx above the fighter
    const [er,eg,eb] = st.engine.split(',').map(Number);
    for (let h = 0; h < this.fighterHP; h++) {
      const pipX = f.x + (h - (this.fighterHP-1)/2) * 4;
      const pipY = f.y - 14;
      this.gfx.fillStyle(
        h < f.hp
          ? Phaser.Display.Color.GetColor(er,eg,eb)
          : 0x3c3c50,
        h < f.hp ? 0.9 : 0.6
      );
      this.gfx.fillCircle(pipX, pipY, 1.8);
    }
  }

  // ---------------------------------------------------------------------------
  // Private — explosions
  // ---------------------------------------------------------------------------

  _spawnExplosion(x, y, st) {
    const [er,eg,eb] = st.engine.split(',').map(Number);
    this._explosions.push({
      x, y, age: 0, life: 1,
      color: [er,eg,eb],
      rings: [
        { r:0, speed:2.8, life:1, delay:0 },
        { r:0, speed:1.8, life:1, delay:5 },
      ],
      particles: Array.from({length:14}, () => ({
        a:   Math.random()*Math.PI*2,
        spd: Math.random()*3.5+1.5,
        size:Math.random()*2.5+0.8,
        orange: Math.random()<0.5,
      })),
      debris: Array.from({length:5}, () => ({
        x, y,
        vx: (Math.random()-0.5)*4, vy: (Math.random()-0.5)*4,
        angle: Math.random()*Math.PI*2,
        spin:  (Math.random()-0.5)*0.2,
        life:  1,
      })),
    });
  }

  _updateExplosions(dtScale) {
    for (let i = this._explosions.length-1; i >= 0; i--) {
      const e = this._explosions[i];
      e.age += dtScale; e.life -= 0.025 * dtScale;
      if (e.life <= 0) { this._explosions.splice(i,1); continue; }
      const [er,eg,eb] = e.color;

      // Fireball — native canvas for gradient
      const fa = e.life < 0.3 ? e.life/0.3 : Math.max(0, 1-(e.age-10)/22);
      if (fa > 0) {
        const fbR  = Math.min(e.age * 2.2, 28);
        const nCtx = this.scene.sys.canvas.getContext('2d');
        nCtx.save();
        const fg = nCtx.createRadialGradient(e.x,e.y,0,e.x,e.y,fbR);
        fg.addColorStop(0,   `rgba(255,255,200,${fa*0.95})`);
        fg.addColorStop(0.3, `rgba(${er},${eg},${eb},${fa*0.85})`);
        fg.addColorStop(0.7, `rgba(200,80,20,${fa*0.5})`);
        fg.addColorStop(1,   'rgba(60,30,5,0)');
        nCtx.beginPath(); nCtx.arc(e.x,e.y,fbR,0,Math.PI*2);
        nCtx.fillStyle = fg; nCtx.fill();
        nCtx.restore();
      }

      // Shockwave rings
      const engColor = Phaser.Display.Color.GetColor(er,eg,eb);
      e.rings.forEach(r => {
        if (r.delay > 0) { r.delay -= dtScale; return; }
        r.r += r.speed * dtScale; r.life -= 0.04 * dtScale;
        if (r.life <= 0) return;
        this.gfx.lineStyle(1.5, engColor, r.life * 0.5);
        this.gfx.strokeCircle(e.x, e.y, r.r);
      });

      // Particles
      e.particles.forEach(p => {
        const age = 1 - e.life;
        const px  = e.x + Math.cos(p.a) * p.spd * age * 22;
        const py  = e.y + Math.sin(p.a) * p.spd * age * 22;
        this.gfx.fillStyle(
          p.orange ? 0xff8c1e : 0xffe650,
          e.life * 0.8
        );
        this.gfx.fillCircle(px, py, p.size * (1 - age*0.7));
      });

      // Debris chunks
      e.debris.forEach(d => {
        d.x += d.vx * dtScale; d.y += d.vy * dtScale;
        d.angle += d.spin * dtScale;
        d.vx *= 0.97; d.vy *= 0.97;
        d.life -= 0.025 * dtScale;
        if (d.life <= 0) return;
        const nCtx = this.scene.sys.canvas.getContext('2d');
        nCtx.save();
        nCtx.translate(d.x, d.y); nCtx.rotate(d.angle);
        nCtx.beginPath(); nCtx.rect(-2,-1,4,2);
        nCtx.fillStyle = `rgba(100,120,140,${d.life*0.8})`; nCtx.fill();
        nCtx.restore();
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Private — particles
  // ---------------------------------------------------------------------------

  _spawnDespawnPuff(x, y) {
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * Math.PI * 2;
      this._bayParts.push({
        x, y,
        vx: Math.cos(a)*1.5, vy: Math.sin(a)*1.5,
        life: 0.6, size: Math.random()*2+1, type: 'steam',
      });
    }
  }

  _updateBayParts(dtScale) {
    for (let i = this._bayParts.length-1; i >= 0; i--) {
      const p = this._bayParts[i];
      p.life -= 0.045 * dtScale;
      if (p.life <= 0) { this._bayParts.splice(i,1); continue; }
      p.x += p.vx * dtScale; p.y += p.vy * dtScale;
      p.vx *= 0.92; p.vy *= 0.92;
      if (p.type === 'steam') {
        this.gfx.fillStyle(0xa0afbe, p.life * 0.22);
        this.gfx.fillCircle(p.x, p.y, p.size * (1 + (1-p.life)*1.5));
      } else {
        this.gfx.fillStyle(0xd2e6ff, p.life * 0.7);
        this.gfx.fillCircle(p.x, p.y, p.size * p.life);
      }
    }
  }

  _updateExhaust(dtScale) {
    for (let i = this._exhaustParts.length-1; i >= 0; i--) {
      const p = this._exhaustParts[i];
      p.life -= 0.07 * dtScale;
      if (p.life <= 0) { this._exhaustParts.splice(i,1); continue; }
      p.x += p.vx * dtScale; p.y += p.vy * dtScale;
      p.vx *= 0.92; p.vy *= 0.92;
      this.gfx.fillStyle(
        Phaser.Display.Color.GetColor(...p.col.split(',').map(Number)),
        p.life * 0.2
      );
      this.gfx.fillCircle(p.x, p.y, p.size * p.life * 0.6);
      if (p.life > 0.5) {
        this.gfx.fillStyle(0xffa028, (p.life-0.5) * 0.5);
        this.gfx.fillCircle(p.x, p.y, p.size * p.life * 0.3);
      }
    }
  }

  _updateImpactParts(dtScale) {
    for (let i = this._impactParts.length-1; i >= 0; i--) {
      const p = this._impactParts[i];
      p.life -= (p.muzzle ? 0.2 : 0.06) * dtScale;
      if (p.life <= 0) { this._impactParts.splice(i,1); continue; }
      if (!p.muzzle) { p.x += p.vx * dtScale; p.y += p.vy * dtScale; }
      this.gfx.fillStyle(
        Phaser.Display.Color.GetColor(...p.col.split(',').map(Number)),
        p.life * 0.85
      );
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
    this.playerShip  = this.add.image(400, 300, 'player_ship');
    this.enemies     = [this.physics.add.image(600, 200, 'enemy_ship')];

    this.weapon = new FighterSquadron(this, this.playerShip, {
      fighterCount:    5,
      deployStagger:   14,     // frames between each launch
      combatDuration:  null,   // null = random 6-8s, or set frames directly e.g. 420
      fighterSpeed:    3.2,    // px/frame
      fighterMaxSpeed: 4.0,
      orbitRadius:     55,     // px base orbit around enemy
      fireInterval:    22,     // frames between shots per fighter
      boltSpeed:       7.0,    // px/frame
      boltMaxDist:     300,    // px before bolt despawns
      fighterHP:       3,      // hits to destroy a fighter
      rtbTimeout:      300,    // frames before stuck RTB fighter force-despawns
      autoLoop:        false,

      // Bay positions in LOCAL ship space (ship facing right = angle 0).
      // Adjust lx/ly to match your ship sprite. These default to a row across the belly.
      bayLocal: [
        { lx:-12, ly: 8 },
        { lx: -6, ly:10 },
        { lx:  0, ly:11 },
        { lx:  6, ly:10 },
        { lx: 12, ly: 8 },
      ],
    });

    // Fighter destroyed by enemy fire
    this.weapon.events.on('fighterDestroyed', ({ fighterIndex, x, y }) => {
      this.sound.play('fighter_explosion', { volume: 0.7 });
      this.cameras.main.shake(100, 0.005);
    });

    // Fighter successfully docked (or force-despawned via timeout)
    this.weapon.events.on('fighterDocked', ({ fighterIndex }) => {
      console.log(`Fighter ${fighterIndex} recovered`);
    });

    // Bolt hit enemy — apply damage
    this.weapon.events.on('boltHit', ({ enemy, fighterIndex }) => {
      enemy.takeDamage(8); // rapid fire = lower damage per shot
    });

    // All fighters gone — weapon ready to fire again
    this.weapon.events.on('allRecovered', () => {
      console.log('Squadron reloading...');
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.weapon.fire(this.enemies[0]);
    }

    this.weapon.update(delta);

    // Route enemy projectiles through the weapon's hit detection
    // so fighters can be destroyed by enemy fire
    this.enemies.forEach(enemy => {
      enemy.bolts?.forEach(bolt => {
        const hitIdx = this.weapon.checkEnemyBolt(bolt.x, bolt.y, 1);
        if (hitIdx >= 0) bolt.destroy();
      });
    });
  }
}

*/
