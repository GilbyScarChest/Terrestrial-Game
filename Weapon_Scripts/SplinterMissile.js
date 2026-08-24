/**
 * SplinterMissile.js
 * Splinter missile weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Fires a full-size homing missile toward the nearest enemy. When it closes
 *   to within a configurable split distance it detonates in a burst flash and
 *   spawns 3 smaller homing sub-missiles spread slightly apart. Each fragment
 *   independently homes in on the target from a different angle, making it
 *   much harder to dodge than a single missile. Each fragment has a subtle
 *   color variation so they can be tracked individually. Fragments explode on
 *   contact or self-destruct after a timeout.
 *
 * USAGE:
 *   const weapon = new SplinterMissile(scene, playerShip);
 *   weapon.fire(targetEnemy);    // fires main missile toward target
 *   weapon.update(delta);        // call inside scene.update()
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('mainHit',  ({ enemy }) => { })            — main missile hit before split (rare)
 *   weapon.events.on('split',    ({ x, y, fragCount }) => { })  — missile split point
 *   weapon.events.on('fragHit',  ({ enemy, fragIndex }) => { }) — fragment hit enemy
 *   weapon.events.on('expire',   ({ fragIndex }) => { })        — fragment self-destructed
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class SplinterMissile {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    // Main missile
    this.mainSpeed      = config.mainSpeed      ?? 3.8;   // px/frame initial speed
    this.mainMaxSpeed   = config.mainMaxSpeed   ?? 4.8;   // px/frame top speed
    this.mainAccel      = config.mainAccel      ?? 0.06;  // px/frame² acceleration
    this.mainTurnRate   = config.mainTurnRate   ?? 0.042; // radians/frame steering
    this.mainHitRadius  = config.mainHitRadius  ?? 14;    // px for pre-split hit check
    this.splitDistance  = config.splitDistance  ?? 60;    // px from enemy when missile splits
    this.muzzleOffset   = config.muzzleOffset   ?? 22;    // px from ship center to launch

    // Fragments
    this.fragCount      = config.fragCount      ?? 3;
    this.fragSpread     = config.fragSpread     ?? 0.28;  // radians spread between frags
    this.fragSpeed      = config.fragSpeed      ?? 5.2;   // px/frame initial frag speed
    this.fragMaxSpeed   = config.fragMaxSpeed   ?? 6.0;   // px/frame top frag speed
    this.fragAccel      = config.fragAccel      ?? 0.12;  // px/frame² frag acceleration
    this.fragTurnRate   = config.fragTurnRate   ?? 0.065; // radians/frame frag steering
    this.fragHitRadius  = config.fragHitRadius  ?? 13;    // px for frag hit check
    this.fragTimeout    = config.fragTimeout    ?? 280;   // frames before self-destruct
    this.fragMaxDist    = config.fragMaxDist    ?? 800;   // px max travel

    this.autoLoop       = config.autoLoop       ?? false;
    this.idleDuration   = config.idleDuration   ?? 1600;  // ms between auto-loop shots

    // --- Internal state ---
    this._main            = null;
    this._frags           = [];
    this._exhaustParticles= [];
    this._splitFlash      = [];
    this._impactParticles = [];
    this._active          = false;
    this._idleTimer       = 0;
    this.loopTarget       = null;

    this.events = new Phaser.Events.EventEmitter();

    this.gfx = scene.add.graphics();
    this.gfx.setDepth(config.depth ?? 5);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Fire the splinter missile toward a target GameObject (must have x, y). */
  fire(target) {
    const angle = Phaser.Math.Angle.Between(
      this.owner.x, this.owner.y, target.x, target.y
    );
    this._main = {
      x:     this.owner.x + Math.cos(angle) * this.muzzleOffset,
      y:     this.owner.y + Math.sin(angle) * this.muzzleOffset,
      vx:    Math.cos(angle) * this.mainSpeed,
      vy:    Math.sin(angle) * this.mainSpeed,
      angle,
      speed:  this.mainSpeed,
      age:    0,
      trail:  [],
      target,
    };
    this._active    = true;
    this._idleTimer = 0;
  }

  /** Returns true while main missile or fragments are in flight. */
  get isActive() { return this._active; }

  /** Returns number of fragments currently in flight. */
  get fragCount() { return this._frags.length; }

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

    this._updateExhaust(dtScale);
    this._updateSplitFlash(dtScale);
    this._updateImpacts(dtScale);
    if (this._main)  this._updateMain(dtScale);
    this._updateFrags(dtScale);

    const allDone = !this._main
      && this._frags.length === 0
      && this._exhaustParticles.length === 0
      && this._splitFlash.length === 0
      && this._impactParticles.length === 0;

    if (allDone) this._active = false;
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — main missile
  // ---------------------------------------------------------------------------

  _updateMain(dtScale) {
    const m = this._main;
    m.age += dtScale;
    m.speed = Math.min(m.speed + this.mainAccel * dtScale, this.mainMaxSpeed);

    // Steer toward target
    const ta   = Phaser.Math.Angle.Between(m.x, m.y, m.target.x, m.target.y);
    let diff   = Phaser.Math.Angle.Wrap(ta - m.angle);
    m.angle   += Math.sign(diff) * Math.min(Math.abs(diff), this.mainTurnRate * dtScale);
    m.vx = Math.cos(m.angle) * m.speed;
    m.vy = Math.sin(m.angle) * m.speed;
    m.x += m.vx * dtScale;
    m.y += m.vy * dtScale;

    m.trail.push({ x: m.x, y: m.y });
    if (m.trail.length > 18) m.trail.shift();

    // Trail
    m.trail.forEach((p, i) => {
      const s = i / m.trail.length;
      this.gfx.fillStyle(0xffa03c, s * 0.35);
      this.gfx.fillCircle(p.x, p.y, 3.5 * s);
    });

    // Exhaust
    if (Math.random() < 0.7) {
      this._exhaustParticles.push({
        x:   m.x - Math.cos(m.angle) * 10,
        y:   m.y - Math.sin(m.angle) * 10,
        vx: -Math.cos(m.angle) * (Math.random()*1.5+0.5) + (Math.random()-0.5)*1.2,
        vy: -Math.sin(m.angle) * (Math.random()*1.5+0.5) + (Math.random()-0.5)*1.2,
        life: 1, size: Math.random()*3+1.5, frag: false,
      });
    }

    this._drawMissileBody(m.x, m.y, m.angle, 1, 200, 200, 220);

    // Split check
    const dist = Phaser.Math.Distance.Between(m.x, m.y, m.target.x, m.target.y);
    if (dist < this.splitDistance) {
      this._split(m.x, m.y, m.angle, m.target);
      return;
    }
    // Direct hit before split (rare)
    if (dist < this.mainHitRadius) {
      this.events.emit('mainHit', { enemy: m.target });
      this._split(m.x, m.y, m.angle, m.target);
    }
  }

  _split(x, y, angle, target) {
    this._main = null;

    // Split burst flash
    for (let i = 0; i < 18; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 4 + 2;
      this._splitFlash.push({
        x, y,
        vx: Math.cos(a)*spd, vy: Math.sin(a)*spd,
        life: 1, size: Math.random()*2.5+1,
      });
    }

    // Spawn fragments — evenly spread around center angle
    const half = Math.floor(this.fragCount / 2);
    for (let i = 0; i < this.fragCount; i++) {
      const spreadOffset = (i - half) * this.fragSpread;
      const fragAngle    = angle + spreadOffset;
      this._frags.push({
        x:     x + Math.cos(fragAngle) * 8,
        y:     y + Math.sin(fragAngle) * 8,
        vx:    Math.cos(fragAngle) * this.fragSpeed * 0.7,
        vy:    Math.sin(fragAngle) * this.fragSpeed * 0.7,
        angle: fragAngle,
        speed: this.fragSpeed * 0.7,
        age:   0,
        dist:  0,
        trail: [],
        index: i,
        target,
        // Subtle color variation per fragment
        hue:   [0, 15, -12][i] ?? 0,
      });
    }

    this.events.emit('split', { x, y, fragCount: this.fragCount });
  }

  // ---------------------------------------------------------------------------
  // Private — fragments
  // ---------------------------------------------------------------------------

  _updateFrags(dtScale) {
    for (let i = this._frags.length - 1; i >= 0; i--) {
      const f  = this._frags[i];
      f.age   += dtScale;
      f.speed  = Math.min(f.speed + this.fragAccel * dtScale, this.fragMaxSpeed);

      // Steer toward target
      const ta  = Phaser.Math.Angle.Between(f.x, f.y, f.target.x, f.target.y);
      let diff  = Phaser.Math.Angle.Wrap(ta - f.angle);
      f.angle  += Math.sign(diff) * Math.min(Math.abs(diff), this.fragTurnRate * dtScale);
      f.vx = Math.cos(f.angle) * f.speed;
      f.vy = Math.sin(f.angle) * f.speed;
      f.x += f.vx * dtScale;
      f.y += f.vy * dtScale;
      f.dist += f.speed * dtScale;

      f.trail.push({ x: f.x, y: f.y });
      if (f.trail.length > 12) f.trail.shift();

      // Fragment trail — color tinted by hue offset
      const trailG = Math.max(100, 160 + f.hue);
      f.trail.forEach((p, j) => {
        const s = j / f.trail.length;
        this.gfx.fillStyle(
          Phaser.Display.Color.GetColor(255, trailG, 40),
          s * 0.38
        );
        this.gfx.fillCircle(p.x, p.y, 2.5 * s);
      });

      // Exhaust
      if (Math.random() < 0.65) {
        this._exhaustParticles.push({
          x:   f.x - Math.cos(f.angle) * 7,
          y:   f.y - Math.sin(f.angle) * 7,
          vx: -Math.cos(f.angle)*(Math.random()*1.2+0.4)+(Math.random()-0.5)*1,
          vy: -Math.sin(f.angle)*(Math.random()*1.2+0.4)+(Math.random()-0.5)*1,
          life: 1, size: Math.random()*2+1, frag: true,
          r: 255, g: trailG, b: 40,
        });
      }

      // Lock indicator pip
      if (f.age > 10) {
        const lx    = f.x + Math.cos(f.angle) * 18;
        const ly    = f.y + Math.sin(f.angle) * 18;
        const pulse = 0.3 + Math.sin(this.scene.time.now * 0.017 + f.index) * 0.25;
        this.gfx.lineStyle(0.9,
          Phaser.Display.Color.GetColor(255, Math.min(trailG+40, 255), 100),
          pulse
        );
        this.gfx.strokeCircle(lx, ly, 4);
      }

      // Fragment body — slightly smaller than main, color-tinted
      this._drawMissileBody(
        f.x, f.y, f.angle, 0.72,
        Math.min(200 + f.hue * 1.5, 255),
        Math.min(185 + f.hue, 255),
        Math.max(210 - f.hue, 160)
      );

      // Hit check
      const dist = Phaser.Math.Distance.Between(f.x, f.y, f.target.x, f.target.y);
      if (dist < this.fragHitRadius) {
        this._spawnImpact(f.target.x, f.target.y);
        this.events.emit('fragHit', { enemy: f.target, fragIndex: f.index });
        this._frags.splice(i, 1);
        continue;
      }

      // Despawn conditions
      if (f.age > this.fragTimeout || f.dist > this.fragMaxDist) {
        this.events.emit('expire', { fragIndex: f.index });
        this._frags.splice(i, 1);
        continue;
      }

      // Off-screen despawn
      const W = this.scene.sys.canvas.width;
      const H = this.scene.sys.canvas.height;
      if (f.x < -20 || f.x > W+20 || f.y < -20 || f.y > H+20) {
        this._frags.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Private — missile body drawing
  // ---------------------------------------------------------------------------

  _drawMissileBody(x, y, angle, scale, r, g, b) {
    const S   = scale;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const rot = (lx, ly) => ({
      x: x + lx*cos - ly*sin,
      y: y + lx*sin + ly*cos,
    });

    // Body
    const bodyPts = [
      rot( 9*S,  0),
      rot( 3*S, -2.2*S),
      rot(-7*S, -1.8*S),
      rot(-8*S,  0),
      rot(-7*S,  1.8*S),
      rot( 3*S,  2.2*S),
    ];
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), 0.88);
    this.gfx.fillPoints(bodyPts, true);
    this.gfx.lineStyle(0.7,
      Phaser.Display.Color.GetColor(
        Math.min(r+60,255), Math.min(g+60,255), Math.min(b+60,255)
      ), 0.5
    );
    this.gfx.strokePoints(bodyPts, true);

    // Nose cone
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(Math.min(r+40,255), g, b), 0.9);
    this.gfx.fillPoints([rot(9*S,0), rot(14*S,0), rot(9*S,-2*S)], true);
    this.gfx.fillPoints([rot(9*S,0), rot(14*S,0), rot(9*S,2*S)],  true);

    // Fins
    this.gfx.fillStyle(Phaser.Display.Color.GetColor(r, g, b), 0.7);
    this.gfx.fillPoints([rot(-7*S,-1.8*S), rot(-11*S,-6*S), rot(-8*S,-1.8*S)], true);
    this.gfx.fillPoints([rot(-7*S, 1.8*S), rot(-11*S, 6*S), rot(-8*S, 1.8*S)], true);

    // Engine glow
    this.gfx.fillStyle(0xffa03c, 0.65);
    this.gfx.fillCircle(rot(-8*S, 0).x, rot(-8*S, 0).y, 3*S);
  }

  // ---------------------------------------------------------------------------
  // Private — particles
  // ---------------------------------------------------------------------------

  _spawnImpact(x, y) {
    for (let i = 0; i < 12; i++) {
      const a   = Math.random() * Math.PI * 2;
      const spd = Math.random() * 3.5 + 1.5;
      this._impactParticles.push({
        x, y,
        vx: Math.cos(a)*spd, vy: Math.sin(a)*spd,
        life: 1, size: Math.random()*3+1,
      });
    }
    // Shockwave ring
    this._impactParticles.push({ x, y, vx:0, vy:0, life:1, size:0, shockwave:true, r:0 });
  }

  _updateExhaust(dtScale) {
    for (let i = this._exhaustParticles.length-1; i >= 0; i--) {
      const p = this._exhaustParticles[i];
      p.life -= 0.06 * dtScale;
      if (p.life <= 0) { this._exhaustParticles.splice(i,1); continue; }
      p.x += p.vx * dtScale; p.y += p.vy * dtScale;
      p.vx *= 0.93; p.vy *= 0.93;
      if (p.frag) {
        // Fragment exhaust — smoke tinted to trail color
        this.gfx.fillStyle(Phaser.Display.Color.GetColor(p.r??255, p.g??160, p.b??40), p.life*0.18);
        this.gfx.fillCircle(p.x, p.y, p.size*p.life*0.7);
        if (p.life > 0.4) {
          this.gfx.fillStyle(0xffa03c, (p.life-0.4)*0.5);
          this.gfx.fillCircle(p.x, p.y, p.size*p.life*0.4);
        }
      } else {
        // Main missile exhaust — classic smoke + flame
        this.gfx.fillStyle(0xb48c50, p.life*0.15);
        this.gfx.fillCircle(p.x, p.y, p.size*p.life);
        if (p.life > 0.4) {
          this.gfx.fillStyle(0xffa028, (p.life-0.4)*0.6);
          this.gfx.fillCircle(p.x, p.y, p.size*p.life*0.7);
        }
      }
    }
  }

  _updateSplitFlash(dtScale) {
    for (let i = this._splitFlash.length-1; i >= 0; i--) {
      const p = this._splitFlash[i];
      p.life -= 0.04 * dtScale;
      if (p.life <= 0) { this._splitFlash.splice(i,1); continue; }
      p.x += p.vx * dtScale; p.y += p.vy * dtScale;
      p.vx *= 0.94; p.vy *= 0.94;
      this.gfx.fillStyle(0xffc864, p.life * 0.85);
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
    }
  }

  _updateImpacts(dtScale) {
    for (let i = this._impactParticles.length-1; i >= 0; i--) {
      const p = this._impactParticles[i];
      if (p.shockwave) {
        p.r    += 2.8 * dtScale;
        p.life -= 0.04 * dtScale;
        if (p.life <= 0) { this._impactParticles.splice(i,1); continue; }
        this.gfx.lineStyle(2, 0xffb430, p.life * 0.5);
        this.gfx.strokeCircle(p.x, p.y, p.r);
        continue;
      }
      p.life -= 0.025 * dtScale;
      if (p.life <= 0) { this._impactParticles.splice(i,1); continue; }
      p.x += p.vx * dtScale; p.y += p.vy * dtScale;
      p.vx *= 0.96; p.vy *= 0.96;
      this.gfx.fillStyle(0xffa028, p.life * 0.85);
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

    this.weapon = new SplinterMissile(this, this.playerShip, {
      mainSpeed:     3.8,   // px/frame initial missile speed
      mainMaxSpeed:  4.8,   // px/frame top speed
      mainTurnRate:  0.042, // radians/frame steering
      splitDistance: 60,    // px from enemy when missile splits
      fragCount:     3,     // number of homing fragments
      fragSpread:    0.28,  // radians between fragment angles
      fragMaxSpeed:  6.0,   // px/frame top fragment speed
      fragTurnRate:  0.065, // radians/frame fragment steering
      fragTimeout:   280,   // frames before fragment self-destructs
      autoLoop:      false,
    });

    // Main missile split event — good for audio cue
    this.weapon.events.on('split', ({ x, y, fragCount }) => {
      this.sound.play('missile_split', { volume: 0.8 });
      this.cameras.main.shake(80, 0.004);
    });

    // Fragment hit — apply damage per fragment
    this.weapon.events.on('fragHit', ({ enemy, fragIndex }) => {
      enemy.takeDamage(30); // each fragment deals 30 damage
    });

    // Fragment expired without hitting
    this.weapon.events.on('expire', ({ fragIndex }) => {
      // Optional: play a fizzle sound
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    // Fire at nearest enemy on spacebar
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      const nearest = this.enemies.reduce((n, e) => {
        const d = Phaser.Math.Distance.Between(
          this.playerShip.x, this.playerShip.y, e.x, e.y
        );
        return d < n.dist ? { enemy: e, dist: d } : n;
      }, { enemy: null, dist: Infinity });

      if (nearest.enemy) this.weapon.fire(nearest.enemy);
    }

    this.weapon.update(delta);
  }
}

*/
