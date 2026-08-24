
### Player
Default Primary: PhaserWeapon.js
Default Secondary: HomingMissile.js

### Bothashan
Primary: PhaserWeapon.js

### Goustaxian
Primary: ClusterBomb.js
Secondary: GravityWell.js

### Karnathi
Primary: RicochetBolt.js

### Karnathi Ship02
Primary: ThreeBeamSpray.js
Secondary: TetherMine.js

### Kryonid
Primary: ThreeBeamSpray.js

### Nubian
Primary: ThreeBoltBurst.js

### Okaffi
Primary: ThreeBoltBurst.js

### Slee
Primary: PhaserWeapon.js
Secondary: SeekerDrones.js

### Sythene
Primary: ThreeBoltBurst.js

### Velyth
Primary: SpreadFan.js

### Velyth Ship02
Primary: SpreadFan.js
Secondary: GravityAnchor.js

### Vessian
Primary: Volley.js
Secondary: HomingMissile.js

## Weapons Available To The Player As Ship Upgrades:
ClusterBomb.js
DarkMatterCannon.js
EMPBurst.js
FighterSquadron.js
GravityAnchor.js
GravityWell.js
IonCloud.js
RicochetBolt.js
ScatterShot.js
SeekerDrones.js
SplinterMissile.js
SpreadFan.js
TetherMine.js
ThreeBeamSpray.js
ThreeBoltBurst.js

## New Shield Functionality
HexShield.js

## Implementation Notes:
### PhaserWeapon.js
To fire the weapon — instantiate it once in create(), then call weapon.fire(targetEnemy) whenever you want it to trigger, and tick weapon.update(delta) every frame in update().

Key config options you can pass in to tune the feel. Make these export variables that can be easily tuned:

beamDuration / idleDuration — how long the beam fires and recharges
wobbleAmp / wobbleFreq / wobbleSpeed — controls how much the beam writhes
muzzleOffset — how far from the ship center the beam originates
colorOuter / colorMid / colorInner — RGB objects to recolor the beam for different factions
autoLoop: true — useful for testing; makes it fire → recharge → fire automatically

The example integration at the bottom of the file shows how to wire it into a scene.

### ThreeBoltBurst.js
The bolt lifecycle is handled cleanly with two despawn conditions checked every frame:

Max distance (boltMaxDist, default 500px) — the primary cull. Each bolt tracks distTravelled and is removed as soon as it exceeds the limit, well before it could wander off-screen
Hit detection — bolt is removed immediately on contact with the target

Both conditions splice the bolt out of the array instantly, so there's zero lingering processing. The key config option to tune in your game is boltMaxDist — set it to roughly the max engagement range you want for the weapon and any missed shots will cleanly vanish at that boundary. 

### ThreeBeamSpray.js
the damage mechanic works a bit differently than the other weapons since the beams are passive zones rather than direct hitters. The key method is getHitTargets(enemyList), which you call each frame and it returns whichever enemies are currently crossing a beam path. You then apply your own DOT logic to that list. The example at the bottom shows a clean pattern:
jsconst hitTargets = this.weapon.getHitTargets(this.enemies);
hitTargets.forEach(enemy => {
  enemy.takeDamage(5 * (delta / 1000)); // 5 DPS, delta-scaled
  this.weapon.spawnHitSparks(enemy.x, enemy.y);
});
This keeps the damage system decoupled from the weapon effect so you can tune DPS independently. 

### ClusterBomb.js
damage is handled via an event emitter rather than a polling method like the beam spray, since each sub-blast fires at a specific moment in time rather than being a continuous zone. The pattern looks like this:
jsweapon.events.on('explosion', ({ x, y, radius }) => {
  enemies.forEach(enemy => {
    const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
    if (dist <= radius) {
      const falloff = 1 - (dist / radius); // full damage at center, tapers at edge
      enemy.takeDamage(30 * falloff);
    }
  });
});
The falloff formula gives you nice area damage that's strongest at the blast center and weakens toward the edge — feels much more natural than flat radius damage. 

### HomingMissile.js
The missile sprite is drawn by manually rotating local coordinates into world space each frame, since Phaser's Graphics API doesn't support canvas-style save/rotate/restore for path drawing. The r(lx, ly) helper handles that transform cleanly and you can use the same pattern if you ever need to adjust the shape.
Like the Cluster Bomb, damage fires through an event emitter at the moment of detonation:
jsweapon.events.on('detonate', ({ x, y, radius }) => {
  enemies.forEach(enemy => {
    const dist = Phaser.Math.Distance.Between(x, y, enemy.x, enemy.y);
    if (dist <= radius) {
      const falloff = 1 - (dist / radius);
      enemy.takeDamage(50 * falloff);
    }
  });
});

### GravityWell.js
The gravity pull is intentionally decoupled from the visual — applyPull(enemyList) returns force vectors each frame that you apply to your own enemy velocity system, rather than the weapon moving enemies directly. This keeps it compatible with whatever physics setup your game already uses:
jsconst pulls = this.weapon.applyPull(this.enemies);
pulls.forEach(({ enemy, dx, dy }) => {
  vel.vx += dx;
  vel.vy += dy;
});
There's also a note in the spinning orb section — the animated ring ellipses are drawn via the native canvas context directly since Phaser's Graphics API doesn't expose save/rotate/restore for path drawing. That's the same pattern used in the Homing Missile sprite. 

### TetherMine.js
the mine's drift needs to know which enemy to track, so after calling checkTethers() each frame you pass the nearest tethered enemy back in:
jsconst tethered = this.weapon.checkTethers(this.enemies);
this.weapon._nearestEnemyRef = tethered[0] ?? null;
This keeps the physics decoupled — your game owns enemy positions, the weapon just reads them. The checkTethers() return value is also where you apply your per-frame shield drain. 

### SpreadFan.js
the damage system here is a bit unique compared to the other weapons. Because the fan has a natural rise and fall in intensity, the hit event passes both alpha and spreadFrac so you can scale damage to match the visual:
jsweapon.events.on('hit', ({ enemy, alpha, spreadFrac }) => {
  const damageScale = alpha * (1 - spreadFrac * 0.5);
  enemy.takeDamage(40 * damageScale * (delta / 1000));
});
This means enemies take full damage during the bright peak of the fan and progressively less as the beams spread thin and fade — which feels natural and fair to the player being hit by it.

### RicochetBolt.js
The weapon needs to know what to bounce off, so you register collidables explicitly before firing:
jsthis.asteroids.forEach(a => this.weapon.addBounceObject({ x: a.x, y: a.y, radius: a.radius }));
Screen edge bouncing is always active automatically. The hit event also passes bounces so you can do bonus damage for skillful ricochets — a nice mechanical reward for good positioning:
jsweapon.events.on('hit', ({ enemy, bounces }) => {
  const bonus = 1 + bounces * 0.25; // +25% per bounce
  enemy.takeDamage(20 * bonus);
});

### DarkMatterCannon.js
The API is slightly different from the other weapons since this one is hold-to-charge. Your game loop should call startCharge() while the button is held and release() when it's let go:
jsif (fireKey.isDown)   weapon.startCharge(nearestEnemy);
if (fireKey.justUp)   weapon.release(nearestEnemy);
weapon.update(delta);
The gravity wake is exposed as an event so your physics system can apply it independently — the example shows how to determine which side of the flight path an object is on and push it outward. Screen shake is also exposed via getShakeOffset() so you can apply it to your camera rather than having the weapon touch the camera directly.

### ScatterShot.js
the script uses the real in-game distances (400px primary, 220px fragments) rather than the reduced preview distances. Fragment hit detection is handled via checkFragHits(enemyList) called each frame, which lets you apply damage independently per fragment:
jsweapon.events.on('primaryHit', ({ enemy }) => enemy.takeDamage(35));
weapon.events.on('fragHit',    ({ enemy }) => enemy.takeDamage(8));
That gives you a nice damage spread — a lucky direct hit does full primary damage, while a glancing scatter still chips away with fragments.

### Volley.js
bolts are pre-calculated at fire() time with a scheduled spawn frame, then _trySpawnQueued() releases each one in sequence every frame. This means the aim angle is locked at fire time (no drift if the target moves mid-volley), and the muzzle flash and bolt always share the exact same spawn coordinates.
The boltHit event also includes boltIndex so you can implement the naval broadside fantasy of center bolts doing slightly more damage:
jsweapon.events.on('boltHit', ({ enemy, boltIndex }) => {
  const center      = (weapon.boltCount - 1) / 2;
  const centerBonus = 1 - Math.abs(boltIndex - center) / center * 0.3;
  enemy.takeDamage(12 * centerBonus);
});

### IonCloud.js
The slow mechanic is intentionally decoupled — getSlowedEnemies(enemyList) returns which enemies are in the cloud, and you apply the velocity reduction in your own physics step. This keeps it compatible with whatever physics system you're using:
jsconst slowed = weapon.getSlowedEnemies(this.enemies);
slowed.forEach(enemy => {
  enemy.body.velocity.x *= weapon.slowFactor; // 0.12 = 88% reduction
  enemy.body.velocity.y *= weapon.slowFactor;
  enemy.takeDamage(5 * (delta / 1000));
  weapon.drawSlowEffect(enemy.x, enemy.y);
  if (Math.random() < 0.4) weapon.spawnSlowSparks(enemy.x, enemy.y);
});
The drawSlowEffect() method handles the electrical tendrils, hull rings, and glow — call it separately each frame for any slowed enemy.

### SeekerDrones.js
The bay positions are defined in local ship space and rotated by this.owner.rotation at fire time, so they'll work correctly no matter what direction your ship is facing. The bayLocal config is the key thing to tune to match your actual ship sprite dimensions — lx/ly are pixel offsets from the ship center, with the ship assumed to face right at angle 0.
The drone sprites are drawn via the native canvas context directly rather than Phaser Graphics since they need translate/rotate for their geometry. That's the same pattern used in a few of the other weapon scripts. 

### EMPBurst.js
the disable effect has two parts that need to work together:
js// In your update loop, each frame:
this.enemies.forEach(enemy => {
  if (this.weapon.isTargetDisabled(enemy)) {
    enemy.body?.setVelocity(0, 0);  // your physics lockout
    enemy.canShoot = false;          // your AI lockout
    this.weapon.drawDisableEffect(enemy.x, enemy.y); // visual effect
  }
});
The weapon handles the visual and timing — your game handles what "disabled" actually means for your enemy AI. This keeps it flexible so you can decide whether disabled enemies keep drifting, fully freeze, lose shields, etc.

### GravityAnchor.js
the tether force needs to be applied to your enemy's physics body each frame:
jsif (weapon.isAnchored(enemy)) {
  const pull = weapon.applyTether(enemy, { x: vel.x, y: vel.y });
  if (pull) {
    vel.x += pull.dvx;
    vel.y += pull.dvy;
    vel.x *= weapon.damping;      // heavy damping
    vel.y *= weapon.damping;
    // Hard speed cap while tethered
    const spd = Math.sqrt(vel.x**2 + vel.y**2);
    if (spd > weapon.maxEnemySpeed) {
      vel.x = (vel.x/spd) * weapon.maxEnemySpeed;
      vel.y = (vel.y/spd) * weapon.maxEnemySpeed;
    }
    enemy.body.setVelocity(vel.x, vel.y);
  }
  weapon.drawTetherEffect(enemy.x, enemy.y);
}

### SplinterMissile.js
Each fragment fires its own fragHit event so you can apply damage independently per fragment. The fragIndex lets you vary damage if you want — e.g. the center fragment (index 1) could deal slightly more since it has the most direct line:
jsweapon.events.on('fragHit', ({ enemy, fragIndex }) => {
  const centerBonus = fragIndex === 1 ? 1.15 : 1.0;
  enemy.takeDamage(30 * centerBonus);
});
The split event is also a great hook for a camera shake and audio cue since it's the most dramatic moment of the weapon.

### FighterSquadron.js
The key integration point is the checkEnemyBolt method — rather than the weapon managing enemy projectiles itself, you route your existing enemy bolts through it each frame:
jsenemy.bolts?.forEach(bolt => {
  const hitIdx = this.weapon.checkEnemyBolt(bolt.x, bolt.y, 1);
  if (hitIdx >= 0) bolt.destroy(); // bolt consumed on hit
});
This keeps the weapon decoupled from your enemy AI and lets you control damage per shot. The three RTB safety nets are all in the exported code — dock radius check, wide ship-center pickup, and the hard 300-frame timeout — so no fighter should ever get permanently stuck.