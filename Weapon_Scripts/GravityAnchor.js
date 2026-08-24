/**
 * GravityAnchor.js
 * Gravity anchor weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Fires a spinning anchor hook projectile toward the target. On contact it
 *   deploys a fixed anchor point in space and connects the enemy ship with an
 *   elastic tether. The tether acts like a strong rubber band — it constantly
 *   pulls the enemy toward the anchor center with a spring force that grows
 *   stronger the further they stray. The enemy's speed is severely capped and
 *   damped, making it impossible to escape but allowing them to continue
 *   firing. The tether visually responds to tension — wobbling more under
 *   strain and shifting color. Duration is 8 seconds. On expiry the tether
 *   snaps and the enemy is released.
 *
 * USAGE:
 *   const weapon = new GravityAnchor(scene, playerShip);
 *   weapon.fire(targetEnemy);    // fires hook toward target
 *   weapon.update(delta);        // call inside scene.update()
 *
 * PHYSICS INTEGRATION:
 *   Each frame while tethered, weapon.applyTether(enemy) returns the velocity
 *   delta to apply to the enemy. Add it to the enemy's velocity in your
 *   physics step, then cap speed to weapon.maxEnemySpeed.
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('anchored', ({ enemy, anchorX, anchorY }) => { })
 *   weapon.events.on('released', ({ enemy }) => { })
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class GravityAnchor {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.projSpeed      = config.projSpeed      ?? 5.0;   // px/frame hook speed
    this.projMaxDist    = config.projMaxDist    ?? 400;   // px before auto-deploy
    this.hitRadius      = config.hitRadius      ?? 14;    // px for hook hit detection
    this.muzzleOffset   = config.muzzleOffset   ?? 20;    // px from ship center to launch
    this.anchorDuration = config.anchorDuration ?? 480;   // frames (~8s @ 60fps)
    this.springConstant = config.springConstant ?? 0.055; // spring pull strength
    this.damping        = config.damping        ?? 0.82;  // velocity damping per frame
    this.maxEnemySpeed  = config.maxEnemySpeed  ?? 0.6;   // px/frame max while tethered
    this.autoLoop       = config.autoLoop       ?? false;
    this.idleDuration   = config.idleDuration   ?? 1600;  // ms between auto-loop shots

    // Tether beam segments
    this.tetherSegments = config.tetherSegments ?? 22;

    // Colors (amber/orange)
    this.colorHook  = config.colorHook  ?? { r: 255, g: 200, b: 80  };
    this.colorTether= config.colorTether?? { r: 255, g: 180, b: 40  };
    this.colorGlow  = config.colorGlow  ?? { r: 255, g: 160, b: 20  };

    // --- Internal state ---
    this._proj           = null;
    this._projTrail      = [];
    this._anchor         = null;   // { x, y } fixed point in space
    this._anchorTimer    = 0;
    this._tetheredEnemy  = null;
    this._anchorParticles= [];
    this._tetherSparks   = [];
    this._releaseParticles=[];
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

  /** Fire the anchor hook toward a target GameObject (must have x, y). */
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
      spinAge: 0,
    };
    this._projTrail = [];
    this._active    = true;
    this._idleTimer = 0;
  }

  /**
   * Apply elastic tether physics to an enemy each frame while anchored.
   * Returns { dvx, dvy } — add these to the enemy's velocity, then cap speed
   * to this.maxEnemySpeed. Returns null if enemy is not tethered.
   *
   * @param {Phaser.GameObjects.GameObject} enemy - must have x, y
   * @param {{ x: number, y: number }} currentVelocity - enemy's current vx/vy
   */
  applyTether(enemy, currentVelocity) {
    if (!this._anchor || this._tetheredEnemy !== enemy) return null;

    const dx   = this._anchor.x - enemy.x;
    const dy   = this._anchor.y - enemy.y;
    const dist = Math.sqrt(dx*dx + dy*dy);

    let dvx = 0, dvy = 0;
    if (dist > 0.5) {
      const nx = dx/dist, ny = dy/dist;
      // Spring force grows stronger with distance
      const force = this.springConstant * (1 + dist * 0.018);
      dvx += nx * force;
      dvy += ny * force;
    }

    return { dvx, dvy };
  }

  /** Returns true while a tether is active on the given enemy. */
  isAnchored(enemy) {
    return this._tetheredEnemy === enemy && this._anchor !== null;
  }

  /** Returns 0-1 fraction of anchor time remaining (1=just anchored, 0=released). */
  getAnchorProgress(enemy) {
    if (!this.isAnchored(enemy)) return 0;
    return this._anchorTimer / this.anchorDuration;
  }

  /**
   * Draw the tether and anchor visuals. Call each frame after drawing ships.
   * Pass the current world position of the tethered enemy.
   * @param {number} ex - enemy current x
   * @param {number} ey - enemy current y
   */
  drawTetherEffect(ex, ey) {
    if (!this._anchor || !this._tetheredEnemy) return;
    const progress = this._anchorTimer / this.anchorDuration;

    const dx  = ex - this._anchor.x;
    const dy  = ey - this._anchor.y;
    const len = Math.sqrt(dx*dx + dy*dy);
    if (len < 1) return;

    const nx = -dy/len, ny = dx/len;
    const tension = Math.min(len / 80, 1);
    const wobbleAmp = 2 + tension * 5;

    // Build wobbling path
    const pts = [{ x: this._anchor.x, y: this._anchor.y }];
    for (let i = 1; i < this.tetherSegments; i++) {
      const s   = i / this.tetherSegments;
      const bx  = this._anchor.x + dx*s;
      const by  = this._anchor.y + dy*s;
      const wob = Math.sin(s*Math.PI*3 + this.scene.time.now*0.00015)*wobbleAmp
                + (Math.random()-0.5)*0.8;
      pts.push({ x: bx + nx*wob, y: by + ny*wob });
    }
    pts.push({ x: ex, y: ey });

    // Tether color shifts redder under tension
    const { r, g, b } = this.colorTether;
    const gr = Math.round(g + tension*40);
    const br = Math.round(b - tension*30);

    const nCtx = this.scene.sys.canvas.getContext('2d');

    // Outer glow
    nCtx.save();
    nCtx.beginPath(); nCtx.moveTo(pts[0].x, pts[0].y);
    pts.forEach(p => nCtx.lineTo(p.x, p.y));
    nCtx.strokeStyle = `rgba(${r},${gr},${br},0.12)`;
    nCtx.lineWidth = 10; nCtx.lineCap = 'round'; nCtx.stroke();
    // Mid
    nCtx.beginPath(); nCtx.moveTo(pts[0].x, pts[0].y);
    pts.forEach(p => nCtx.lineTo(p.x, p.y));
    nCtx.strokeStyle = `rgba(${r},${gr},${br},0.30)`;
    nCtx.lineWidth = 4; nCtx.stroke();
    // Core
    nCtx.beginPath(); nCtx.moveTo(pts[0].x, pts[0].y);
    pts.forEach(p => nCtx.lineTo(p.x, p.y));
    nCtx.strokeStyle = `rgba(255,220,100,0.85)`;
    nCtx.lineWidth = 1.2; nCtx.stroke();
    nCtx.restore();

    // Attachment ring on enemy — pulses with tension
    this.gfx.lineStyle(1.5,
      Phaser.Display.Color.GetColor(r, gr, Math.max(br, 20)),
      0.4 + tension * 0.3
    );
    this.gfx.strokeCircle(ex, ey, 14 + tension*5 + Math.sin(this.scene.time.now*0.024)*2);

    // Hull glow
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), 0.12);
    this.gfx.fillCircle(ex, ey, 8);

    // Tether sparks
    if (Math.random() < 0.3) {
      const si = Math.floor(Math.random() * pts.length);
      this._tetherSparks.push({
        x: pts[si].x, y: pts[si].y,
        vx: (Math.random()-0.5)*2.5, vy: (Math.random()-0.5)*2.5,
        life: 1, size: Math.random()*1.8+0.6,
      });
    }

    // Thruster strain puffs when enemy is fighting hard
    if (tension > 0.3 && Math.random() < 0.25) {
      const strainAngle = Math.atan2(dy, dx); // away from anchor
      this._anchorParticles.push({
        x: ex + Math.cos(strainAngle)*14,
        y: ey + Math.sin(strainAngle)*14,
        vx: Math.cos(strainAngle)*(1+Math.random()),
        vy: Math.sin(strainAngle)*(1+Math.random()),
        life: 0.7, size: Math.random()*2+1,
      });
    }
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

    if (this._proj)   this._updateProjectile(dtScale);
    if (this._anchor) {
      this._anchorTimer -= dtScale;
      if (this._anchorTimer <= 0) this._releaseAnchor();
      else this._drawAnchorPoint();
    }

    this._updateParticles();

    const allDone = !this._proj && !this._anchor
      && this._anchorParticles.length === 0
      && this._releaseParticles.length === 0
      && this._tetherSparks.length === 0;
    if (allDone) this._active = false;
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
    p.spinAge++;

    this._projTrail.push({ x: p.x, y: p.y, life: 1 });
    if (this._projTrail.length > 16) this._projTrail.shift();

    p.x += p.vx * dtScale;
    p.y += p.vy * dtScale;
    p.dist += this.projSpeed * dtScale;

    // Trail
    const { r: hr, g: hg, b: hb } = this.colorHook;
    for (let i = this._projTrail.length-1; i >= 0; i--) {
      const pt = this._projTrail[i]; pt.life -= 0.06;
      if (pt.life <= 0) { this._projTrail.splice(i,1); continue; }
      const s = i / this._projTrail.length;
      this.gfx.fillStyle(Phaser.Display.Color.GetColor(hr, hg, hb), s * 0.4);
      this.gfx.fillCircle(pt.x, pt.y, 3 * s);
    }

    // Hook glow via native canvas
    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    const g = nCtx.createRadialGradient(p.x,p.y,0,p.x,p.y,10);
    g.addColorStop(0,`rgba(${hr},${hg},${hb},0.9)`);
    g.addColorStop(0.5,'rgba(220,120,20,0.6)');
    g.addColorStop(1,'rgba(180,80,10,0)');
    nCtx.beginPath(); nCtx.arc(p.x,p.y,10,0,Math.PI*2);
    nCtx.fillStyle=g; nCtx.fill();
    // Spinning cross
    nCtx.save(); nCtx.translate(p.x,p.y); nCtx.rotate(p.angle + p.spinAge*0.08);
    nCtx.beginPath();
    nCtx.moveTo(-6,0); nCtx.lineTo(6,0);
    nCtx.moveTo(0,-6); nCtx.lineTo(0,6);
    nCtx.strokeStyle=`rgba(255,220,100,0.9)`; nCtx.lineWidth=2; nCtx.lineCap='round'; nCtx.stroke();
    nCtx.restore();
    nCtx.restore();

    // White core
    this.gfx.fillStyle(0xffffc8, 1);
    this.gfx.fillCircle(p.x, p.y, 2.5);

    // Hit check
    const dist = Phaser.Math.Distance.Between(p.x, p.y, p.target.x, p.target.y);
    if (dist < this.hitRadius) {
      this._deployAnchor(p.target.x, p.target.y, p.target);
      return;
    }
    if (p.dist >= this.projMaxDist) {
      this._deployAnchor(p.x, p.y, p.target);
    }
  }

  // ---------------------------------------------------------------------------
  // Private — anchor
  // ---------------------------------------------------------------------------

  _deployAnchor(x, y, target) {
    this._proj = null;
    this._projTrail = [];
    this._anchor = { x, y };
    this._anchorTimer = this.anchorDuration;
    this._tetheredEnemy = target;

    // Impact burst
    const { r, g, b } = this.colorGlow;
    for (let i = 0; i < 20; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 3.5 + 1;
      this._anchorParticles.push({
        x, y,
        vx: Math.cos(a)*spd, vy: Math.sin(a)*spd,
        life: 1, size: Math.random()*2.5+1,
      });
    }

    this.events.emit('anchored', { enemy: target, anchorX: x, anchorY: y });
  }

  _releaseAnchor() {
    if (!this._anchor) return;
    const { r, g, b } = this.colorGlow;
    for (let i = 0; i < 16; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 3 + 1;
      this._releaseParticles.push({
        x: this._anchor.x, y: this._anchor.y,
        vx: Math.cos(a)*spd, vy: Math.sin(a)*spd,
        life: 1, size: Math.random()*2+0.8,
      });
    }
    const released = this._tetheredEnemy;
    this._anchor         = null;
    this._anchorTimer    = 0;
    this._tetheredEnemy  = null;
    this.events.emit('released', { enemy: released });
  }

  _drawAnchorPoint() {
    if (!this._anchor) return;
    const progress = this._anchorTimer / this.anchorDuration;
    const now      = this.scene.time.now;
    const { r, g, b } = this.colorTether;
    const anchorColor = Phaser.Display.Color.GetColor(r, g, b);
    const { x: ax, y: ay } = this._anchor;

    // Rotating outer arc rings — via native canvas for rotation
    const nCtx = this.scene.sys.canvas.getContext('2d');
    nCtx.save();
    nCtx.translate(ax, ay); nCtx.rotate(now * 0.000015);
    nCtx.beginPath(); nCtx.arc(0,0,18,0,Math.PI*1.5);
    nCtx.strokeStyle=`rgba(${r},${g},${b},0.5)`; nCtx.lineWidth=1.5; nCtx.stroke();
    nCtx.beginPath(); nCtx.moveTo(18,0); nCtx.lineTo(22,0);
    nCtx.moveTo(0,-18); nCtx.lineTo(0,-22);
    nCtx.strokeStyle=`rgba(255,180,60,0.7)`; nCtx.lineWidth=1.2; nCtx.stroke();
    nCtx.restore();

    nCtx.save();
    nCtx.translate(ax, ay); nCtx.rotate(-now * 0.000025);
    nCtx.beginPath(); nCtx.arc(0,0,12,0,Math.PI*1.2);
    nCtx.strokeStyle=`rgba(${r},${g},${b},0.6)`; nCtx.lineWidth=1.2; nCtx.stroke();
    nCtx.restore();

    // Anchor icon
    nCtx.save();
    nCtx.translate(ax, ay);
    nCtx.beginPath();
    nCtx.moveTo(0,-7); nCtx.lineTo(0,7);        // shaft
    nCtx.moveTo(-5,-4); nCtx.lineTo(5,-4);      // crossbar
    nCtx.moveTo(-6,7); nCtx.arc(0,7,6,-Math.PI,0,true); // bottom curve
    nCtx.strokeStyle=`rgba(255,200,80,0.9)`; nCtx.lineWidth=1.5; nCtx.lineCap='round'; nCtx.stroke();
    nCtx.beginPath(); nCtx.arc(0,-7,2,0,Math.PI*2);
    nCtx.fillStyle='rgba(255,220,100,0.9)'; nCtx.fill();
    nCtx.restore();

    // Core glow
    this.gfx.fillStyle(anchorColor, 0.25);
    this.gfx.fillCircle(ax, ay, 16);

    // Countdown arc
    nCtx.save();
    nCtx.beginPath();
    nCtx.arc(ax, ay, 24, -Math.PI/2, -Math.PI/2 + progress*Math.PI*2);
    nCtx.strokeStyle = `rgba(${r},${g},${b},0.55)`;
    nCtx.lineWidth = 1.5; nCtx.stroke();
    nCtx.restore();
  }

  // ---------------------------------------------------------------------------
  // Private — particles
  // ---------------------------------------------------------------------------

  _updateParticles() {
    const { r, g, b } = this.colorGlow;
    const glowColor = Phaser.Display.Color.GetColor(r, g, b);

    // Anchor/impact particles
    for (let i = this._anchorParticles.length-1; i >= 0; i--) {
      const p = this._anchorParticles[i];
      p.life -= 0.04; if (p.life <= 0) { this._anchorParticles.splice(i,1); continue; }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.95; p.vy *= 0.95;
      this.gfx.fillStyle(glowColor, p.life * 0.85);
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
    }

    // Tether sparks
    const { r: tr, g: tg, b: tb } = this.colorHook;
    const tetherColor = Phaser.Display.Color.GetColor(tr, tg, tb);
    for (let i = this._tetherSparks.length-1; i >= 0; i--) {
      const s = this._tetherSparks[i];
      s.life -= 0.07; if (s.life <= 0) { this._tetherSparks.splice(i,1); continue; }
      s.x += s.vx; s.y += s.vy;
      this.gfx.fillStyle(tetherColor, s.life * 0.8);
      this.gfx.fillCircle(s.x, s.y, s.size * s.life);
    }

    // Release particles
    for (let i = this._releaseParticles.length-1; i >= 0; i--) {
      const p = this._releaseParticles[i];
      p.life -= 0.04; if (p.life <= 0) { this._releaseParticles.splice(i,1); continue; }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.96; p.vy *= 0.96;
      this.gfx.fillStyle(glowColor, p.life * 0.7);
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
    this.enemies    = [this.physics.add.image(600, 200, 'enemy_ship')];

    this.weapon = new GravityAnchor(this, this.playerShip, {
      projSpeed:       5.0,   // px/frame hook speed
      projMaxDist:     400,   // px before auto-deploy
      anchorDuration:  480,   // frames (~8s @ 60fps)
      springConstant:  0.055, // how hard tether pulls toward center
      damping:         0.82,  // velocity damping (lower = harder to move)
      maxEnemySpeed:   0.6,   // px/frame cap while tethered
      autoLoop:        false,
    });

    this.weapon.events.on('anchored', ({ enemy, anchorX, anchorY }) => {
      this.sound.play('anchor_deploy', { volume: 0.8 });
    });

    this.weapon.events.on('released', ({ enemy }) => {
      this.sound.play('anchor_release', { volume: 0.5 });
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.weapon.fire(this.enemies[0]);
    }

    this.weapon.update(delta);

    // Apply elastic tether physics to enemies each frame
    this.enemies.forEach(enemy => {
      if (this.weapon.isAnchored(enemy)) {
        const vel  = enemy.body.velocity;
        const pull = this.weapon.applyTether(enemy, { x: vel.x, y: vel.y });

        if (pull) {
          // Apply spring pull
          vel.x += pull.dvx;
          vel.y += pull.dvy;

          // Apply damping
          vel.x *= this.weapon.damping;
          vel.y *= this.weapon.damping;

          // Cap speed
          const spd = Math.sqrt(vel.x*vel.x + vel.y*vel.y);
          if (spd > this.weapon.maxEnemySpeed) {
            vel.x = (vel.x/spd) * this.weapon.maxEnemySpeed;
            vel.y = (vel.y/spd) * this.weapon.maxEnemySpeed;
          }

          enemy.body.setVelocity(vel.x, vel.y);
        }

        // Draw tether visual on top of enemy
        this.weapon.drawTetherEffect(enemy.x, enemy.y);
      }
    });
  }
}

*/
