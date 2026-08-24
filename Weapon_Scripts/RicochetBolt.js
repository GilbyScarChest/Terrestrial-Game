/**
 * RicochetBolt.js
 * Ricochet bolt weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Fires a single slim needle-shaped bolt that bounces off screen edges and
 *   collidable objects (asteroids, walls) up to 3 times before dissipating.
 *   The bolt color shifts from bright green to yellow-green with each bounce,
 *   visually indicating remaining energy. A faint predicted path is drawn
 *   before firing to reward skilled positional play. On enemy contact the
 *   bolt detonates in a green particle burst.
 *
 * USAGE:
 *   const weapon = new RicochetBolt(scene, playerShip);
 *   weapon.addBounceObject(asteroid);   // register collidable objects
 *   weapon.fire(targetEnemy);           // fires bolt aimed toward target
 *   weapon.update(delta);               // call inside scene.update()
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('hit',    ({ enemy, bounces }) => { })  — bolt hit an enemy
 *   weapon.events.on('bounce', ({ x, y, bounces }) => { })   — bolt bounced off something
 *   weapon.events.on('expire', ({ x, y }) => { })            — bolt ran out of bounces/distance
 *
 * BOUNCE OBJECTS:
 *   Register any collidable world object via weapon.addBounceObject({ x, y, radius }).
 *   The weapon checks circular collision against all registered objects each frame.
 *   Screen edge bouncing is always active.
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class RicochetBolt {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.boltSpeed      = config.boltSpeed      ?? 5.8;   // px/frame
    this.maxBounces     = config.maxBounces     ?? 3;     // bounces before despawn
    this.maxDistance    = config.maxDistance    ?? 1376;  // px total travel (~5s @ 60fps)
    this.hitRadius      = config.hitRadius      ?? 14;    // px proximity for enemy hit
    this.bounceBuffer   = config.bounceBuffer   ?? 5;     // px push-out from surface on bounce
    this.trailLength    = config.trailLength    ?? 22;    // trail point history
    this.muzzleOffset   = config.muzzleOffset   ?? 20;    // px from ship center to launch
    this.aimOffset      = config.aimOffset      ?? -0.45; // radians offset from direct aim (for bouncing)
    this.aimJitter      = config.aimJitter      ?? 0.2;   // random spread on aim offset
    this.showPath       = config.showPath       ?? true;  // draw predicted bounce path
    this.autoLoop       = config.autoLoop       ?? false;
    this.idleDuration   = config.idleDuration   ?? 1400;  // ms between auto-loop shots

    // Bolt colors (green spectrum, shifts with bounces)
    this.colorFresh   = config.colorFresh   ?? { r: 80,  g: 255, b: 60  }; // 0 bounces
    this.colorSpent   = config.colorSpent   ?? { r: 240, g: 195, b: 80  }; // 3 bounces

    // --- Internal state ---
    this._bolt          = null;
    this._bounceObjects = [];   // { x, y, radius } collidables registered by the game
    this._bounceFlashes = [];
    this._hitParticles  = [];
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

  /**
   * Register a collidable world object for bounce detection.
   * @param {{ x: number, y: number, radius: number }} obj
   */
  addBounceObject(obj) {
    this._bounceObjects.push(obj);
  }

  /** Remove all registered bounce objects. */
  clearBounceObjects() {
    this._bounceObjects = [];
  }

  /** Fire a bolt aimed roughly toward target (must have x, y). */
  fire(target) {
    const baseAngle = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y, target.x, target.y
    );
    const aimAngle = baseAngle + this.aimOffset + (Math.random() - 0.5) * this.aimJitter;

    this._bolt = {
      x:             this.owner.x + Math.cos(aimAngle) * this.muzzleOffset,
      y:             this.owner.y + Math.sin(aimAngle) * this.muzzleOffset,
      vx:            Math.cos(aimAngle) * this.boltSpeed,
      vy:            Math.sin(aimAngle) * this.boltSpeed,
      angle:         aimAngle,
      bounces:       0,
      distTravelled: 0,
      trail:         [],
      target,
    };
    this._active    = true;
    this._idleTimer = 0;
  }

  /** Returns true while a bolt is in flight. */
  get isActive() { return this._bolt !== null; }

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

    // Predicted path (drawn before bolt so bolt renders on top)
    if (this.showPath && !this._bolt && this.loopTarget) {
      this._drawPredictedPath(this.loopTarget);
    }

    if (this._bolt) {
      if (this.showPath) this._drawPredictedPath(this._bolt.target);
      this._updateBolt();
    }

    this._updateBounceFlashes();
    this._updateHitParticles();

    // Done
    if (!this._bolt && this._bounceFlashes.length === 0 && this._hitParticles.length === 0) {
      this._active = false;
    }
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — bolt
  // ---------------------------------------------------------------------------

  _updateBolt() {
    const b = this._bolt;
    const W = this.scene.sys.canvas.width;
    const H = this.scene.sys.canvas.height;

    b.trail.push({ x: b.x, y: b.y, bounces: b.bounces });
    if (b.trail.length > this.trailLength) b.trail.shift();

    b.x += b.vx;
    b.y += b.vy;
    b.distTravelled += this.boltSpeed;

    // --- Bounce detection ---
    let bounced = false;

    // Screen edges
    if (b.x < 8 && b.vx < 0)   { b.vx = -b.vx; b.x = 8;   bounced = true; }
    if (b.x > W-8 && b.vx > 0) { b.vx = -b.vx; b.x = W-8; bounced = true; }
    if (b.y < 8 && b.vy < 0)   { b.vy = -b.vy; b.y = 8;   bounced = true; }
    if (b.y > H-8 && b.vy > 0) { b.vy = -b.vy; b.y = H-8; bounced = true; }

    // Registered collidable objects
    if (!bounced) {
      for (const obj of this._bounceObjects) {
        const dx   = b.x - obj.x;
        const dy   = b.y - obj.y;
        const dist = Math.sqrt(dx*dx + dy*dy);
        if (dist < obj.radius + 4) {
          const nx  = dx / dist;
          const ny  = dy / dist;
          const ref = this._reflect(b.vx, b.vy, nx, ny);
          b.vx = ref.vx;
          b.vy = ref.vy;
          b.x  = obj.x + nx * (obj.radius + this.bounceBuffer);
          b.y  = obj.y + ny * (obj.radius + this.bounceBuffer);
          bounced = true;
          break;
        }
      }
    }

    if (bounced) {
      b.bounces++;
      b.angle = Math.atan2(b.vy, b.vx);
      this._spawnBounceFlash(b.x, b.y, b.vx, b.vy, false);
      this.events.emit('bounce', { x: b.x, y: b.y, bounces: b.bounces });
      if (b.bounces >= this.maxBounces) {
        this.events.emit('expire', { x: b.x, y: b.y });
        this._bolt = null;
        return;
      }
    }

    // Enemy hit
    const dist = Phaser.Math.Distance.Between(b.x, b.y, b.target.x, b.target.y);
    if (dist < this.hitRadius) {
      this._spawnHitParticles(b.target.x, b.target.y, b.bounces);
      this.events.emit('hit', { enemy: b.target, bounces: b.bounces });
      this._bolt = null;
      return;
    }

    // Max distance despawn
    if (b.distTravelled >= this.maxDistance) {
      this.events.emit('expire', { x: b.x, y: b.y });
      this._bolt = null;
      return;
    }

    this._drawBolt(b);
  }

  _reflect(vx, vy, nx, ny) {
    const dot = vx*nx + vy*ny;
    return { vx: vx - 2*dot*nx, vy: vy - 2*dot*ny };
  }

  // ---------------------------------------------------------------------------
  // Private — drawing
  // ---------------------------------------------------------------------------

  _boltColor(bounces) {
    const tb = Math.min(bounces / this.maxBounces, 1);
    return {
      r: Math.round(this.colorFresh.r + (this.colorSpent.r - this.colorFresh.r) * tb),
      g: Math.round(this.colorFresh.g + (this.colorSpent.g - this.colorFresh.g) * tb),
      b: Math.round(this.colorFresh.b + (this.colorSpent.b - this.colorFresh.b) * tb),
    };
  }

  _drawBolt(b) {
    const { r, g, b: bl } = this._boltColor(b.bounces);
    const colorInt = Phaser.Display.Color.GetColor(r, g, bl);

    // Trail
    for (let j = 0; j < b.trail.length; j++) {
      const s = j / b.trail.length;
      const { r: tr, g: tg, b: tb } = this._boltColor(b.trail[j].bounces);
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(tr, tg, tb), s * 0.38);
      this.gfx.fillCircle(b.trail[j].x, b.trail[j].y, 2 * s);
    }

    // Outer thin glow ellipse
    this.gfx.fillStyle(colorInt, 0.14);
    this.gfx.fillEllipse(b.x, b.y, 26, 4.4);

    // Mid glow ellipse
    this.gfx.fillStyle(colorInt, 0.32);
    this.gfx.fillEllipse(b.x, b.y, 20, 2.8);

    // Sharp needle body + tip — drawn via native canvas for rotation
    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    nCtx.translate(b.x, b.y);
    nCtx.rotate(b.angle);

    // Needle diamond
    nCtx.beginPath();
    nCtx.moveTo(12, 0);
    nCtx.lineTo(2, -1.1);
    nCtx.lineTo(-10, 0);
    nCtx.lineTo(2,  1.1);
    nCtx.closePath();
    nCtx.fillStyle = `rgba(${r},${g},${bl},0.9)`;
    nCtx.fill();

    // Bright center spine
    nCtx.beginPath();
    nCtx.moveTo(11, 0); nCtx.lineTo(-9, 0);
    nCtx.strokeStyle = `rgba(${Math.min(255,r+60)},${Math.min(255,g+20)},${Math.min(255,bl+100)},0.95)`;
    nCtx.lineWidth = 0.8; nCtx.lineCap = 'round'; nCtx.stroke();

    // Hot front tip
    nCtx.beginPath(); nCtx.arc(12, 0, 1.5, 0, Math.PI*2);
    nCtx.fillStyle = 'rgba(220,255,200,1)'; nCtx.fill();

    nCtx.restore();
  }

  _drawPredictedPath(target) {
    const W = this.scene.sys.canvas.width;
    const H = this.scene.sys.canvas.height;
    const baseAngle = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y, target.x, target.y
    );
    const aimAngle = baseAngle + this.aimOffset;
    let px  = this.owner.x + Math.cos(aimAngle) * this.muzzleOffset;
    let py  = this.owner.y + Math.sin(aimAngle) * this.muzzleOffset;
    let pvx = Math.cos(aimAngle) * this.boltSpeed;
    let pvy = Math.sin(aimAngle) * this.boltSpeed;
    let bounces = 0;
    const steps  = 240;
    const pts    = [{ x: px, y: py }];

    for (let i = 0; i < steps; i++) {
      px += pvx; py += pvy;
      let bounced = false;
      if (px<8&&pvx<0){pvx=-pvx;px=8;bounced=true;}
      if (px>W-8&&pvx>0){pvx=-pvx;px=W-8;bounced=true;}
      if (py<8&&pvy<0){pvy=-pvy;py=8;bounced=true;}
      if (py>H-8&&pvy>0){pvy=-pvy;py=H-8;bounced=true;}
      for (const obj of this._bounceObjects) {
        const dx=px-obj.x,dy=py-obj.y,dist=Math.sqrt(dx*dx+dy*dy);
        if (dist<obj.radius+4) {
          const nx=dx/dist,ny=dy/dist;
          const ref=this._reflect(pvx,pvy,nx,ny);
          pvx=ref.vx;pvy=ref.vy;
          px=obj.x+nx*(obj.radius+this.bounceBuffer);
          py=obj.y+ny*(obj.radius+this.bounceBuffer);
          bounced=true; break;
        }
      }
      if (bounced) bounces++;
      if (bounces > this.maxBounces) break;
      pts.push({ x: px, y: py });
      if (Phaser.Math.Distance.Between(px,py,target.x,target.y)<this.hitRadius) break;
    }

    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    nCtx.setLineDash([3, 5]);
    for (let i = 1; i < pts.length; i++) {
      const s = i / pts.length;
      nCtx.beginPath();
      nCtx.moveTo(pts[i-1].x, pts[i-1].y);
      nCtx.lineTo(pts[i].x,   pts[i].y);
      nCtx.strokeStyle = `rgba(120,220,80,${s*0.12})`;
      nCtx.lineWidth   = 1;
      nCtx.stroke();
    }
    nCtx.setLineDash([]);
    nCtx.restore();
  }

  _spawnBounceFlash(x, y, vx, vy, big) {
    this._bounceFlashes.push({
      x, y, life: 1, big,
      particles: Array.from({ length: big ? 10 : 6 }, () => ({
        angle: Math.atan2(vy, vx) + (Math.random() - 0.5) * Math.PI,
        speed: Math.random() * 3 + 1,
        size:  Math.random() * 2 + 0.8,
      })),
    });
  }

  _spawnHitParticles(x, y, bounces) {
    const { r, g, b } = this._boltColor(bounces);
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      this._hitParticles.push({
        x, y,
        vx: Math.cos(a) * (Math.random()*4+1.5),
        vy: Math.sin(a) * (Math.random()*4+1.5),
        life: 1, size: Math.random()*2.5+1,
        r, g, b,
      });
    }
    this._spawnBounceFlash(x, y, 0, 0, true);
  }

  _updateBounceFlashes() {
    const { r, g, b } = this.colorFresh;
    for (let i = this._bounceFlashes.length-1; i >= 0; i--) {
      const f = this._bounceFlashes[i];
      f.life -= 0.08;
      if (f.life <= 0) { this._bounceFlashes.splice(i, 1); continue; }
      const radius = f.big ? 30 : 14;

      // Expanding ring
      this.gfx.lineStyle(1.5, Phaser.Display.Color.GetColor(r, g, b), f.life * 0.6);
      this.gfx.strokeCircle(f.x, f.y, radius * (1 - f.life));

      // Flash fill
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), f.life * 0.5);
      this.gfx.fillCircle(f.x, f.y, f.life * (f.big ? 18 : 10));

      // Sparks
      const age = 1 - f.life;
      f.particles.forEach(p => {
        const px = f.x + Math.cos(p.angle) * p.speed * age * 20;
        const py = f.y + Math.sin(p.angle) * p.speed * age * 20;
        this.gfx.fillStyle(Phaser.Display.Color.GetColor(140, 255, 100), f.life * 0.8);
        this.gfx.fillCircle(px, py, p.size * (1 - age * 0.7));
      });
    }
  }

  _updateHitParticles() {
    for (let i = this._hitParticles.length-1; i >= 0; i--) {
      const p = this._hitParticles[i];
      p.life -= 0.025;
      if (p.life <= 0) { this._hitParticles.splice(i, 1); continue; }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.96; p.vy *= 0.96;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(p.r, p.g, p.b), p.life * 0.85);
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
    this.enemies    = [this.add.image(550, 200, 'enemy_ship')];

    this.weapon = new RicochetBolt(this, this.playerShip, {
      boltSpeed:    5.8,    // px/frame
      maxBounces:   3,      // bounces before despawn
      maxDistance:  1376,   // px total travel (~5s worth)
      aimOffset:   -0.45,   // radians — fires at an angle for natural bouncing
      showPath:     true,   // show faint predicted bounce path
      autoLoop:     false,
    });

    // Register asteroid/wall collidables
    this.asteroids = [
      { x: 480, y: 140, radius: 22 },
      { x: 130, y: 200, radius: 18 },
    ];
    this.asteroids.forEach(a => this.weapon.addBounceObject(a));

    // Damage on hit — bounced shots do bonus damage
    this.weapon.events.on('hit', ({ enemy, bounces }) => {
      const bonus = 1 + bounces * 0.25; // +25% per bounce
      enemy.takeDamage(20 * bonus);
    });

    // Optional: track bounces for sound effects
    this.weapon.events.on('bounce', ({ x, y, bounces }) => {
      this.sound.play('ricochet', { volume: 0.8 - bounces * 0.2 });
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
