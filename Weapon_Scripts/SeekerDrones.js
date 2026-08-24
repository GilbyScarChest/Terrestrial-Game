/**
 * SeekerDrones.js
 * Seeker drone weapon effect for a top-down space game.
 * Built for Phaser 3 using the Graphics API.
 *
 * BEHAVIOR:
 *   Deploys 3 autonomous seeker drones from separate bays on the player ship.
 *   Each bay fires a decompression airlock puff before the drone emerges —
 *   the drone sprite only appears after the smoke clears, then flies out at
 *   full speed from the hatch. Drones orbit the ship briefly before locking
 *   onto the nearest enemy and homing in. Each drone explodes on contact.
 *   All three drones have distinct metallic frame designs and engine colors.
 *
 * USAGE:
 *   const weapon = new SeekerDrones(scene, playerShip);
 *   weapon.fire(targetEnemy);    // deploys all 3 drones
 *   weapon.update(delta);        // call inside scene.update()
 *
 * DAMAGE DETECTION:
 *   weapon.events.on('droneHit',    ({ enemy, droneIndex }) => { }) — drone hit enemy
 *   weapon.events.on('droneExpired',({ droneIndex, x, y }) => { }) — drone self-destructed
 *   weapon.events.on('allDepleted', () => { })                     — all drones gone
 *
 * BAY POSITIONS:
 *   Bays are defined in local ship space and rotated by the ship's current
 *   heading at fire time. Update BAY_LOCAL offsets to match your ship sprite.
 *   Default layout assumes ship faces right in local space:
 *     Drone 0 (scout)  — nose tip, ejects forward
 *     Drone 1 (heavy)  — left nacelle, ejects back-left
 *     Drone 2 (recon)  — right nacelle, ejects back-right
 *
 * DEPENDENCIES:
 *   Phaser 3.x
 */

class SeekerDrones {
  /**
   * @param {Phaser.Scene} scene
   * @param {Phaser.GameObjects.GameObject} owner  - Ship that owns this weapon (must have x, y, rotation)
   * @param {object} config                        - Optional config overrides
   */
  constructor(scene, owner, config = {}) {
    this.scene = scene;
    this.owner = owner;

    // --- Tuneable parameters ---
    this.droneCount     = config.droneCount     ?? 3;
    this.orbitRadius    = config.orbitRadius    ?? 32;    // px radius drones orbit before launch
    this.orbitSpeed     = config.orbitSpeed     ?? 0.055; // radians/frame orbit speed
    this.droneMaxSpeed  = config.droneMaxSpeed  ?? 4.5;   // px/frame top speed
    this.droneAccel     = config.droneAccel     ?? 0.1;   // px/frame² acceleration
    this.turnRate       = config.turnRate       ?? 0.052; // radians/frame max turn
    this.ejectSpeed     = config.ejectSpeed     ?? 2.8;   // px/frame initial eject velocity
    this.droneTimeout   = config.droneTimeout   ?? 280;   // frames before self-destruct
    this.airlockDur     = config.airlockDur     ?? 18;    // frames of smoke before drone appears
    this.ejectDur       = config.ejectDur       ?? 16;    // frames of eject travel before orbit
    this.hitRadius      = config.hitRadius      ?? 16;    // px for enemy hit detection
    this.launchDelay    = config.launchDelay    ?? [0, 18, 36]; // stagger frames per drone
    this.autoLoop       = config.autoLoop       ?? false;
    this.idleDuration   = config.idleDuration   ?? 1800;  // ms between auto-loop shots

    // Bay positions in local ship space (ship facing right = angle 0)
    // lx/ly = position offset, ejectAngle = local launch direction
    this.bayLocal = config.bayLocal ?? [
      { lx:  16, ly:  0,   ejectAngle:  0              }, // nose
      { lx:  -7, ly: -11,  ejectAngle: -Math.PI * 0.55  }, // left nacelle
      { lx:  -7, ly:  11,  ejectAngle:  Math.PI * 0.55  }, // right nacelle
    ];

    // Per-drone style definitions — metallic industrial palette
    this.droneStyles = config.droneStyles ?? [
      // Drone 0: brushed steel scout — swept wings, orange engine
      { hullLight:'#b8c4d0', hullDark:'#6a7a8a', hullMid:'#8a9aaa',
        trim:'#c8d4e0', rivet:'#9ab0c0',
        engGlow:'255,140,60', thrustCol:'255,120,40', trailCol:'255,140,60',
        shape:'scout' },
      // Drone 1: gunmetal heavy — armored plates, blue engine
      { hullLight:'#909aa4', hullDark:'#404850', hullMid:'#606870',
        trim:'#788088', rivet:'#5a6870',
        engGlow:'180,220,255', thrustCol:'120,180,255', trailCol:'140,200,255',
        shape:'heavy' },
      // Drone 2: dark iron recon — amber warning stripe, amber engine
      { hullLight:'#787880', hullDark:'#303038', hullMid:'#505058',
        trim:'#e8a020', rivet:'#686870',
        engGlow:'220,160,40', thrustCol:'200,140,30', trailCol:'220,160,40',
        shape:'recon' },
    ];

    // --- Internal state ---
    this._drones          = [];
    this._explosions      = [];
    this._thrustParticles = [];
    this._bayParticles    = [];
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

  /** Deploy all drones. target is a GameObject the drones will home toward. */
  fire(target) {
    if (this._active) return;
    const shipAngle = this.owner.rotation; // Phaser rotation in radians

    for (let i = 0; i < this.droneCount; i++) {
      const style = this.droneStyles[i % this.droneStyles.length];
      const bay   = this.bayLocal[i % this.bayLocal.length];

      // Rotate bay local position to world space by ship heading
      const cos = Math.cos(shipAngle), sin = Math.sin(shipAngle);
      const wx  = this.owner.x + bay.lx * cos - bay.ly * sin;
      const wy  = this.owner.y + bay.lx * sin + bay.ly * cos;
      const worldEjectAngle = bay.ejectAngle + shipAngle;

      this._drones.push({
        x: wx, y: wy,
        vx: Math.cos(worldEjectAngle) * this.ejectSpeed,
        vy: Math.sin(worldEjectAngle) * this.ejectSpeed,
        angle: worldEjectAngle,
        orbitAngle: worldEjectAngle,
        state: 'airlock',        // airlock -> ejecting -> orbiting -> homing
        airlockTimer: 0,
        ejectTimer:   0,
        launchDelay:  this.launchDelay[i] ?? i * 18,
        speed:  0,
        age:    0,
        index:  i,
        style,
        trail:  [],
        bayX:   wx,
        bayY:   wy,
        worldEjectAngle,
        visible: false,
        target,
      });

      this._spawnAirlockPuff(wx, wy, worldEjectAngle);
    }

    this._active    = true;
    this._idleTimer = 0;
  }

  /** Returns true while any drones are active. */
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

    this._updateBayParticles();
    this._updateThrustParticles();
    this._updateExplosions();
    this._updateDrones(delta);

    const allDone = this._drones.length === 0
      && this._explosions.length === 0
      && this._thrustParticles.length === 0
      && this._bayParticles.length === 0;

    if (allDone && this._active) {
      this._active = false;
      this.events.emit('allDepleted');
    }
  }

  /** Free all resources. */
  destroy() {
    this.events.destroy();
    this.gfx.destroy();
  }

  // ---------------------------------------------------------------------------
  // Private — drone logic
  // ---------------------------------------------------------------------------

  _updateDrones(delta) {
    for (let i = this._drones.length - 1; i >= 0; i--) {
      const d  = this._drones[i];
      const st = d.style;

      if (d.state === 'airlock') {
        // Wait for smoke to clear — drone hidden
        d.airlockTimer++;
        if (d.airlockTimer >= this.airlockDur) {
          d.state   = 'ejecting';
          d.visible = true;
          d.ejectTimer = 0;
          d.x = d.bayX;
          d.y = d.bayY;
        }

      } else if (d.state === 'ejecting') {
        // Drone flies out at full size from hatch — no scale tricks
        d.ejectTimer++;
        d.x += d.vx; d.y += d.vy;
        if (d.ejectTimer >= this.ejectDur) {
          d.state = 'orbiting';
          d.orbitAngle = Phaser.Math.Angle.Between(
            this.owner.x, this.owner.y, d.x, d.y
          );
        }

      } else if (d.state === 'orbiting') {
        d.launchDelay--;
        d.orbitAngle += this.orbitSpeed;
        d.x = this.owner.x + Math.cos(d.orbitAngle) * this.orbitRadius;
        d.y = this.owner.y + Math.sin(d.orbitAngle) * this.orbitRadius;
        d.angle = d.orbitAngle + Math.PI / 2;

        // Dashed tether line
        const nCtx = this.scene.sys.canvas.getContext('2d');
        nCtx.save();
        nCtx.beginPath();
        nCtx.moveTo(this.owner.x, this.owner.y);
        nCtx.lineTo(d.x, d.y);
        nCtx.strokeStyle = 'rgba(150,160,170,0.2)';
        nCtx.lineWidth = 0.8;
        nCtx.setLineDash([3, 4]);
        nCtx.stroke();
        nCtx.setLineDash([]);
        nCtx.restore();

        if (d.launchDelay <= 0) { d.state = 'homing'; d.speed = 0.5; }

      } else if (d.state === 'homing') {
        d.age++;

        // Steer toward target
        const targetAngle = Phaser.Math.Angle.Between(d.x, d.y, d.target.x, d.target.y);
        let diff = Phaser.Math.Angle.Wrap(targetAngle - d.angle);
        d.angle += Math.sign(diff) * Math.min(Math.abs(diff), this.turnRate);
        d.speed  = Math.min(d.speed + this.droneAccel, this.droneMaxSpeed);
        d.vx = Math.cos(d.angle) * d.speed;
        d.vy = Math.sin(d.angle) * d.speed;
        d.x += d.vx; d.y += d.vy;

        // Thrust particles
        if (Math.random() < 0.7) {
          this._thrustParticles.push({
            x:   d.x - Math.cos(d.angle) * 10,
            y:   d.y - Math.sin(d.angle) * 10,
            vx: -Math.cos(d.angle) * (Math.random()*1.5+0.5) + (Math.random()-0.5)*1.2,
            vy: -Math.sin(d.angle) * (Math.random()*1.5+0.5) + (Math.random()-0.5)*1.2,
            life: 1, size: Math.random()*2.5+1.2, col: st.thrustCol,
          });
        }

        // Trail
        d.trail.push({ x: d.x, y: d.y });
        if (d.trail.length > 14) d.trail.shift();
        d.trail.forEach((p, j) => {
          const s = j / d.trail.length;
          this.gfx.fillStyle(
            Phaser.Display.Color.GetColor(...st.trailCol.split(',').map(Number)),
            s * 0.28
          );
          this.gfx.fillCircle(p.x, p.y, 2 * s);
        });

        // Lock indicator pip
        if (d.age > 15) {
          const lx    = d.x + Math.cos(d.angle) * 20;
          const ly    = d.y + Math.sin(d.angle) * 20;
          const pulse = 0.35 + Math.sin(this.scene.time.now * 0.017) * 0.25;
          this.gfx.lineStyle(0.9,
            Phaser.Display.Color.GetColor(...st.engGlow.split(',').map(Number)),
            pulse
          );
          this.gfx.strokeCircle(lx, ly, 3.5);
        }

        // Hit check
        const dist = Phaser.Math.Distance.Between(d.x, d.y, d.target.x, d.target.y);
        if (dist < this.hitRadius) {
          this._spawnExplosion(d.target.x, d.target.y, st);
          this.events.emit('droneHit', { enemy: d.target, droneIndex: d.index });
          this._drones.splice(i, 1);
          continue;
        }

        // Timeout self-destruct
        if (d.age > this.droneTimeout) {
          this._spawnExplosion(d.x, d.y, st);
          this.events.emit('droneExpired', { droneIndex: d.index, x: d.x, y: d.y });
          this._drones.splice(i, 1);
          continue;
        }
      }

      if (d.visible) this._drawDroneSprite(d);
    }
  }

  // ---------------------------------------------------------------------------
  // Private — drawing
  // ---------------------------------------------------------------------------

  _drawDroneSprite(d) {
    const nCtx = this.scene.sys.canvas.getContext('2d');
    const st   = d.style;

    nCtx.save();
    nCtx.translate(d.x, d.y);
    nCtx.rotate(d.angle);

    // Engine glow
    nCtx.beginPath(); nCtx.arc(-9, 0, 4, 0, Math.PI*2);
    nCtx.fillStyle = `rgba(${st.engGlow},0.55)`; nCtx.fill();

    if (st.shape === 'scout')       this._drawScout(nCtx, st);
    else if (st.shape === 'heavy')  this._drawHeavy(nCtx, st);
    else                            this._drawRecon(nCtx, st);

    nCtx.restore();
  }

  _drawScout(c, st) {
    c.beginPath();
    c.moveTo(10,0); c.lineTo(3,-3); c.lineTo(-4,-2.5);
    c.lineTo(-8,0); c.lineTo(-4,2.5); c.lineTo(3,3); c.closePath();
    c.fillStyle=st.hullMid; c.fill(); c.strokeStyle=st.trim; c.lineWidth=0.7; c.stroke();
    c.beginPath(); c.moveTo(6,0); c.lineTo(-5,0);
    c.strokeStyle=st.hullDark; c.lineWidth=0.5; c.stroke();
    // Wings
    c.beginPath(); c.moveTo(0,-2.5); c.lineTo(-3,-9); c.lineTo(-7,-3); c.closePath();
    c.fillStyle=st.hullDark; c.fill(); c.strokeStyle=st.trim; c.lineWidth=0.5; c.stroke();
    c.beginPath(); c.moveTo(0,2.5); c.lineTo(-3,9); c.lineTo(-7,3); c.closePath();
    c.fillStyle=st.hullDark; c.fill(); c.strokeStyle=st.trim; c.lineWidth=0.5; c.stroke();
    // Sensor dome
    c.beginPath(); c.ellipse(5,0,2.5,1.8,0,0,Math.PI*2);
    c.fillStyle=st.hullLight; c.fill();
    // Rivets
    [[-1,-1.5],[-1,1.5],[3,-1],[3,1]].forEach(([rx,ry])=>{
      c.beginPath(); c.arc(rx,ry,0.7,0,Math.PI*2); c.fillStyle=st.rivet; c.fill();
    });
  }

  _drawHeavy(c, st) {
    c.beginPath();
    c.moveTo(7,0); c.lineTo(4,-4.5); c.lineTo(-2,-4);
    c.lineTo(-9,0); c.lineTo(-2,4); c.lineTo(4,4.5); c.closePath();
    c.fillStyle=st.hullMid; c.fill(); c.strokeStyle=st.trim; c.lineWidth=0.7; c.stroke();
    // Armor panels
    c.beginPath(); c.rect(-6,-3.5,8,3);
    c.fillStyle=st.hullDark; c.fill(); c.strokeStyle=st.trim; c.lineWidth=0.4; c.stroke();
    c.beginPath(); c.rect(-6,0.5,8,3);
    c.fillStyle=st.hullDark; c.fill(); c.strokeStyle=st.trim; c.lineWidth=0.4; c.stroke();
    // Stubby wings
    c.beginPath(); c.moveTo(-1,-4); c.lineTo(-1,-10); c.lineTo(-6,-4); c.closePath();
    c.fillStyle=st.hullMid; c.fill(); c.strokeStyle=st.trim; c.lineWidth=0.5; c.stroke();
    c.beginPath(); c.moveTo(-1,4); c.lineTo(-1,10); c.lineTo(-6,4); c.closePath();
    c.fillStyle=st.hullMid; c.fill(); c.strokeStyle=st.trim; c.lineWidth=0.5; c.stroke();
    // Sensor eye
    c.beginPath(); c.ellipse(4,0,2,1.5,0,0,Math.PI*2);
    c.fillStyle=`rgba(${st.engGlow},0.8)`; c.fill();
    [[-4,-2],[0,-2],[-4,2],[0,2]].forEach(([rx,ry])=>{
      c.beginPath(); c.arc(rx,ry,0.8,0,Math.PI*2); c.fillStyle=st.rivet; c.fill();
    });
  }

  _drawRecon(c, st) {
    c.beginPath();
    c.moveTo(12,0); c.lineTo(6,-2); c.lineTo(-6,-2.5);
    c.lineTo(-10,0); c.lineTo(-6,2.5); c.lineTo(6,2); c.closePath();
    c.fillStyle=st.hullMid; c.fill(); c.strokeStyle=st.trim; c.lineWidth=0.7; c.stroke();
    // Warning stripe
    c.beginPath(); c.rect(-2,-2,4,4);
    c.fillStyle='rgba(232,160,32,0.6)'; c.fill();
    // Antenna struts
    c.beginPath(); c.moveTo(2,-2.5); c.lineTo(2,-8); c.lineTo(-2,-8);
    c.strokeStyle=st.hullLight; c.lineWidth=0.8; c.stroke();
    c.beginPath(); c.moveTo(2,2.5); c.lineTo(2,8); c.lineTo(-2,8);
    c.strokeStyle=st.hullLight; c.lineWidth=0.8; c.stroke();
    // Sensor
    c.beginPath(); c.ellipse(8,0,2,1.2,0,0,Math.PI*2);
    c.fillStyle=st.hullLight; c.fill();
    [[-4,-1],[-4,1],[4,-1],[4,1]].forEach(([rx,ry])=>{
      c.beginPath(); c.arc(rx,ry,0.7,0,Math.PI*2); c.fillStyle=st.rivet; c.fill();
    });
  }

  // ---------------------------------------------------------------------------
  // Private — particles & explosions
  // ---------------------------------------------------------------------------

  _spawnAirlockPuff(bx, by, ejectAngle) {
    for (let k = 0; k < 18; k++) {
      const spread = ejectAngle + (Math.random() - 0.5) * 1.1;
      const spd    = Math.random() * 3.5 + 1.0;
      this._bayParticles.push({
        x: bx, y: by,
        vx: Math.cos(spread) * spd,
        vy: Math.sin(spread) * spd,
        life: 1,
        size: Math.random() * 4 + 1.5,
        type: Math.random() < 0.7 ? 'steam' : 'spark',
        decay: 0.028 + Math.random() * 0.018,
      });
    }
  }

  _updateBayParticles() {
    for (let i = this._bayParticles.length - 1; i >= 0; i--) {
      const p = this._bayParticles[i];
      p.life -= p.decay;
      if (p.life <= 0) { this._bayParticles.splice(i, 1); continue; }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.92; p.vy *= 0.92;
      if (p.type === 'steam') {
        // Billowing expanding cloud
        this.gfx.fillStyle(0xaab4be, p.life * 0.22);
        this.gfx.fillCircle(p.x, p.y, p.size * (1 + (1-p.life) * 1.8));
      } else {
        // Sharp spark
        this.gfx.fillStyle(0xd2e6ff, p.life * 0.75);
        this.gfx.fillCircle(p.x, p.y, p.size * p.life);
      }
    }
  }

  _updateThrustParticles() {
    for (let i = this._thrustParticles.length - 1; i >= 0; i--) {
      const p = this._thrustParticles[i];
      p.life -= 0.07;
      if (p.life <= 0) { this._thrustParticles.splice(i, 1); continue; }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.93; p.vy *= 0.93;
      this.gfx.fillStyle(
        Phaser.Display.Color.GetColor(...p.col.split(',').map(Number)),
        p.life * 0.55
      );
      this.gfx.fillCircle(p.x, p.y, p.size * p.life);
    }
  }

  _spawnExplosion(x, y, style) {
    this._explosions.push({
      x, y, life: 1, age: 0,
      rings: [
        { r: 0, speed: 3.2, maxR: 38, life: 1, delay: 0 },
        { r: 0, speed: 2.2, maxR: 26, life: 1, delay: 6 },
      ],
      particles: Array.from({ length: 16 }, () => ({
        angle:  Math.random() * Math.PI * 2,
        speed:  Math.random() * 4 + 1.5,
        size:   Math.random() * 3 + 1,
        orange: Math.random() < 0.6,
      })),
      engGlow: style?.engGlow ?? '255,160,60',
    });
  }

  _updateExplosions() {
    for (let i = this._explosions.length - 1; i >= 0; i--) {
      const e = this._explosions[i];
      e.age++; e.life -= 0.022;
      if (e.life <= 0) { this._explosions.splice(i, 1); continue; }

      // Fireball via native canvas for gradient
      const a = e.life < 0.3 ? e.life/0.3 : Math.max(0, 1-(e.age-14)/28);
      if (a > 0) {
        const fbR = Math.min(e.age * 2.5, 36);
        const nCtx = this.scene.sys.canvas.getContext('2d');
        nCtx.save();
        const fg = nCtx.createRadialGradient(e.x,e.y,0,e.x,e.y,fbR);
        fg.addColorStop(0,   `rgba(255,255,200,${a*0.9})`);
        fg.addColorStop(0.3, `rgba(${e.engGlow},${a*0.8})`);
        fg.addColorStop(0.7, `rgba(180,80,20,${a*0.5})`);
        fg.addColorStop(1,   'rgba(60,30,5,0)');
        nCtx.beginPath(); nCtx.arc(e.x,e.y,fbR,0,Math.PI*2);
        nCtx.fillStyle = fg; nCtx.fill();
        nCtx.restore();
      }

      // Shockwave rings
      const engColor = Phaser.Display.Color.GetColor(...e.engGlow.split(',').map(Number));
      e.rings.forEach(r => {
        if (r.delay > 0) { r.delay--; return; }
        r.r += r.speed; r.life -= 0.042;
        if (r.life <= 0) return;
        this.gfx.lineStyle(2, engColor, r.life * 0.5);
        this.gfx.strokeCircle(e.x, e.y, r.r);
      });

      // Particles
      e.particles.forEach(p => {
        const age = 1 - e.life;
        const px  = e.x + Math.cos(p.angle) * p.speed * age * 26;
        const py  = e.y + Math.sin(p.angle) * p.speed * age * 26;
        this.gfx.fillStyle(
          p.orange ? 0xff8c1e : 0xffe650,
          e.life * 0.8
        );
        this.gfx.fillCircle(px, py, p.size * (1 - age * 0.7));
      });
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

    this.weapon = new SeekerDrones(this, this.playerShip, {
      droneCount:    3,
      orbitRadius:   32,     // px orbit radius before launch
      droneMaxSpeed: 4.5,    // px/frame top speed
      turnRate:      0.052,  // radians/frame steering
      droneTimeout:  280,    // frames before self-destruct
      airlockDur:    18,     // frames of smoke before drone emerges
      ejectDur:      16,     // frames drone flies out of bay
      launchDelay:   [0, 18, 36], // stagger per drone in frames
      autoLoop:      false,

      // Bay positions in LOCAL ship space (ship facing right = angle 0)
      // Adjust lx/ly to match your ship sprite dimensions
      bayLocal: [
        { lx:  16, ly:  0,   ejectAngle:  0              }, // nose
        { lx:  -7, ly: -11,  ejectAngle: -Math.PI * 0.55  }, // left nacelle
        { lx:  -7, ly:  11,  ejectAngle:  Math.PI * 0.55  }, // right nacelle
      ],
    });

    // Drone hit enemy — apply damage
    this.weapon.events.on('droneHit', ({ enemy, droneIndex }) => {
      enemy.takeDamage(45);
      this.cameras.main.shake(150, 0.008);
    });

    // Drone self-destructed without hitting (ran out of time)
    this.weapon.events.on('droneExpired', ({ droneIndex, x, y }) => {
      // Optional: small explosion at expired position
    });

    // All drones gone — weapon ready to fire again
    this.weapon.events.on('allDepleted', () => {
      console.log('Drone bay reloading...');
    });

    this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
  }

  update(time, delta) {
    if (Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      // Find nearest enemy and fire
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
