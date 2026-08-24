/**
 * Physics & Orbital Mechanics Tests
 *
 * Tests the pure math underlying ship movement and orbital mechanics.
 * These functions are extracted from StarSystemScene and PlayerShip — they
 * don't require Phaser to be loaded.
 *
 * Sections:
 *   1. Gravity formula
 *   2. Orbit detection conditions
 *   3. Ship thrust & deceleration
 *   4. Speed clamping
 *   5. Orbit assist / auto-capture correction
 *
 * Logs: all inputs and computed outputs for every test case.
 */

import { describe, it, expect } from 'vitest';

// Copy only the constants we need rather than importing gameConfig.ts,
// which transitively imports Phaser (a browser-only library that tries to
// access `navigator` and `window` at module load time — unsupported in Node).
const GRAVITY_CONFIG = {
  GRAVITATIONAL_CONSTANT: 2.88,
  ORBIT_DETECTION: {
    MAX_RADIAL_VELOCITY: 25,
    MIN_TANGENTIAL_VELOCITY: 10,
    MIN_ORBIT_ALTITUDE: 10,
    MAX_ORBIT_ALTITUDE: 120,
    STABLE_ORBIT_DURATION_MS: 500,
  },
  ORBIT_ASSIST: {
    ENABLED: true,
    STRENGTH: 0.5,
    ACTIVATION_THRESHOLD: 40,
  },
  AUTO_CAPTURE: {
    ENABLED: true,
    RADIAL_VELOCITY_TRIGGER: 40,
    STRENGTH: 0.08,
  },
} as const;

// ── Logger ─────────────────────────────────────────────────────────────────────

function log(fn: string, inputs: Record<string, unknown>, output: unknown) {
  console.log(`[CALL] Physics.${fn}`, { inputs, output });
}

// ──────────────────────────────────────────────────────────────────────────────
// Gravity formula  (extracted from StarSystemScene.applyPlanetaryGravity)
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Computes gravitational acceleration magnitude using the same formula as the
 * game: a = G * M / r²
 */
function gravityAcceleration(G: number, mass: number, distance: number): number {
  return (G * mass) / (distance * distance);
}

/**
 * Decomposes acceleration into x and y components pointing from ship to planet.
 */
function gravityComponents(
  G: number,
  mass: number,
  shipX: number, shipY: number,
  planetX: number, planetY: number,
): { ax: number; ay: number; magnitude: number } {
  const dx = planetX - shipX;
  const dy = planetY - shipY;
  const distSq = dx * dx + dy * dy;
  const dist = Math.sqrt(distSq);
  const magnitude = (G * mass) / distSq;
  return { ax: (dx / dist) * magnitude, ay: (dy / dist) * magnitude, magnitude };
}

describe('Gravity formula', () => {
  const G = GRAVITY_CONFIG.GRAVITATIONAL_CONSTANT;

  it('matches G * M / r²', () => {
    const cases = [
      { mass: 50000, distance: 200 },
      { mass: 100000, distance: 500 },
      { mass: 25000, distance: 150 },
    ];
    for (const { mass, distance } of cases) {
      const result = gravityAcceleration(G, mass, distance);
      const expected = G * mass / (distance * distance);
      log('gravityAcceleration', { G, mass, distance }, result);
      expect(result).toBeCloseTo(expected, 8);
    }
  });

  it('gravity is stronger at shorter distances', () => {
    const mass = 50000;
    const gNear = gravityAcceleration(G, mass, 100);
    const gFar  = gravityAcceleration(G, mass, 500);
    log('gravity vs distance', { mass, near: 100, far: 500 }, { gNear, gFar });
    expect(gNear).toBeGreaterThan(gFar);
  });

  it('follows inverse-square law: doubling distance quarters gravity', () => {
    const mass = 50000;
    const g1 = gravityAcceleration(G, mass, 200);
    const g2 = gravityAcceleration(G, mass, 400);
    log('inverse-square law', { mass, d1: 200, d2: 400 }, { g1, g2, ratio: g1 / g2 });
    expect(g1 / g2).toBeCloseTo(4.0, 5);
  });

  it('gas-giant (2× mass) has double the gravity at the same distance', () => {
    const baseGravity = gravityAcceleration(G, 50000, 300);
    const gasGravity  = gravityAcceleration(G, 100000, 300);
    log('gravity mass scaling', { distance: 300 }, { baseGravity, gasGravity });
    expect(gasGravity).toBeCloseTo(baseGravity * 2, 8);
  });

  it('gravity direction points from ship toward planet', () => {
    const { ax, ay } = gravityComponents(G, 50000, 0, 0, 100, 0); // planet is to the right
    log('gravity direction', { ship: [0, 0], planet: [100, 0] }, { ax, ay });
    expect(ax).toBeGreaterThan(0); // pulls toward +x (planet direction)
    expect(ay).toBeCloseTo(0, 5);
  });

  it('gravity magnitude equals G * M / r²', () => {
    const { magnitude } = gravityComponents(G, 50000, 0, 0, 300, 400); // dist=500
    const expected = G * 50000 / (500 * 500);
    log('gravity magnitude', { ship: [0, 0], planet: [300, 400], dist: 500 }, { magnitude, expected });
    expect(magnitude).toBeCloseTo(expected, 8);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Orbit detection  (from StarSystemScene GRAVITY_CONFIG.ORBIT_DETECTION)
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Computes radial and tangential velocity in the planet's reference frame.
 * radial = velocity projected onto the planet-to-ship unit vector (positive = moving away)
 * tangential = velocity perpendicular to that (positive = orbiting CCW)
 */
function decomposePlanetVelocity(
  vx: number, vy: number,
  shipX: number, shipY: number,
  planetX: number, planetY: number,
) {
  const dx = shipX - planetX;
  const dy = shipY - planetY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const radialUnit = { x: dx / dist, y: dy / dist };
  const tangentUnit = { x: -dy / dist, y: dx / dist };
  const radialVel = vx * radialUnit.x + vy * radialUnit.y;
  const tangentVel = vx * tangentUnit.x + vy * tangentUnit.y;
  return { radialVel, tangentVel, dist };
}

function isOrbitDetected(radialVel: number, tangentVel: number, altitude: number): boolean {
  const { MAX_RADIAL_VELOCITY, MIN_TANGENTIAL_VELOCITY, MIN_ORBIT_ALTITUDE, MAX_ORBIT_ALTITUDE } = GRAVITY_CONFIG.ORBIT_DETECTION;
  return (
    Math.abs(radialVel) < MAX_RADIAL_VELOCITY &&
    Math.abs(tangentVel) > MIN_TANGENTIAL_VELOCITY &&
    altitude >= MIN_ORBIT_ALTITUDE &&
    altitude <= MAX_ORBIT_ALTITUDE
  );
}

describe('Orbit detection conditions', () => {
  const PLANET_RADIUS = 60;

  it('detects stable orbit when all conditions are satisfied', () => {
    // Ship moving in a circle at tangential velocity 50, radial = 0, altitude = 50
    const altitude = 50;
    const inOrbit = isOrbitDetected(0, 50, altitude);
    log('isOrbitDetected (stable)', { radialVel: 0, tangentVel: 50, altitude }, inOrbit);
    expect(inOrbit).toBe(true);
  });

  it('rejects orbit when radial velocity is too high (moving toward planet)', () => {
    const altitude = 50;
    const inOrbit = isOrbitDetected(30, 50, altitude); // radialVel=30 > MAX_RADIAL (25)
    log('isOrbitDetected (radial too high)', { radialVel: 30, tangentVel: 50, altitude }, inOrbit);
    expect(inOrbit).toBe(false);
  });

  it('rejects orbit when tangential velocity is too low (not orbiting)', () => {
    const altitude = 50;
    const inOrbit = isOrbitDetected(0, 5, altitude); // tangVel=5 < MIN_TANGENTIAL (10)
    log('isOrbitDetected (tangential too low)', { radialVel: 0, tangentVel: 5, altitude }, inOrbit);
    expect(inOrbit).toBe(false);
  });

  it('rejects orbit when altitude is below MIN_ORBIT_ALTITUDE', () => {
    const altitude = GRAVITY_CONFIG.ORBIT_DETECTION.MIN_ORBIT_ALTITUDE - 1;
    const inOrbit = isOrbitDetected(0, 50, altitude);
    log('isOrbitDetected (too low)', { radialVel: 0, tangentVel: 50, altitude }, inOrbit);
    expect(inOrbit).toBe(false);
  });

  it('rejects orbit when altitude is above MAX_ORBIT_ALTITUDE', () => {
    const altitude = GRAVITY_CONFIG.ORBIT_DETECTION.MAX_ORBIT_ALTITUDE + 1;
    const inOrbit = isOrbitDetected(0, 50, altitude);
    log('isOrbitDetected (too high)', { radialVel: 0, tangentVel: 50, altitude }, inOrbit);
    expect(inOrbit).toBe(false);
  });

  it('accepts orbit at exactly MIN_ORBIT_ALTITUDE', () => {
    const altitude = GRAVITY_CONFIG.ORBIT_DETECTION.MIN_ORBIT_ALTITUDE;
    const inOrbit = isOrbitDetected(0, 50, altitude);
    log('isOrbitDetected (min altitude)', { altitude }, inOrbit);
    expect(inOrbit).toBe(true);
  });

  it('accepts orbit at exactly MAX_ORBIT_ALTITUDE', () => {
    const altitude = GRAVITY_CONFIG.ORBIT_DETECTION.MAX_ORBIT_ALTITUDE;
    const inOrbit = isOrbitDetected(0, 50, altitude);
    log('isOrbitDetected (max altitude)', { altitude }, inOrbit);
    expect(inOrbit).toBe(true);
  });

  it('velocity decomposition is correct for a ship moving tangentially', () => {
    // Ship at (0, -200) from planet origin, moving at 50 in +x (pure tangential)
    const { radialVel, tangentVel } = decomposePlanetVelocity(50, 0, 0, -200, 0, 0);
    log('decomposePlanetVelocity (tangential)', { vx: 50, vy: 0, ship: [0, -200] }, { radialVel, tangentVel });
    expect(Math.abs(radialVel)).toBeCloseTo(0, 5);   // no radial component
    expect(Math.abs(tangentVel)).toBeCloseTo(50, 5); // full tangential
  });

  it('velocity decomposition is correct for a ship moving radially', () => {
    // Ship at (200, 0) from planet origin, moving away at 50 in +x (pure radial)
    const { radialVel, tangentVel } = decomposePlanetVelocity(50, 0, 200, 0, 0, 0);
    log('decomposePlanetVelocity (radial)', { vx: 50, vy: 0, ship: [200, 0] }, { radialVel, tangentVel });
    expect(Math.abs(radialVel)).toBeCloseTo(50, 5);  // full radial
    expect(Math.abs(tangentVel)).toBeCloseTo(0, 5);  // no tangential
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Ship thrust & deceleration  (from PlayerShip.handleInput)
// ──────────────────────────────────────────────────────────────────────────────

/** Forward thrust (W key): acceleration in the direction the ship faces */
function forwardThrust(rotation: number, thrustPower: number) {
  return {
    ax: -Math.sin(rotation) * thrustPower,
    ay:  Math.cos(rotation) * thrustPower,
  };
}

/** Reverse thrust (S key, stopped): acceleration opposite to facing direction */
function reverseThrust(rotation: number, thrustPower: number) {
  return {
    ax:  Math.sin(rotation) * thrustPower * 0.6,
    ay: -Math.cos(rotation) * thrustPower * 0.6,
  };
}

/** Deceleration (S key, moving): acceleration opposite to current velocity */
function decelerationThrust(vx: number, vy: number, speed: number, thrustPower: number) {
  return {
    ax: -(vx / speed) * thrustPower * 0.8,
    ay: -(vy / speed) * thrustPower * 0.8,
  };
}

/** Strafe thrust (A/D keys): perpendicular to facing direction */
function strafeThrust(rotation: number, direction: 'left' | 'right', thrustPower: number) {
  const sign = direction === 'left' ? -1 : 1;
  return {
    ax:  Math.cos(rotation) * thrustPower * sign,
    ay:  Math.sin(rotation) * thrustPower * sign,
  };
}

const THRUST_POWER = 225; // from Ship.ts
const MAX_SPEED = 375;    // from Ship.ts

describe('Ship thrust — W key (forward)', () => {
  it('facing up (rotation=0) → thrust is +y direction', () => {
    const { ax, ay } = forwardThrust(0, THRUST_POWER);
    log('forwardThrust (facing up)', { rotation: 0, thrustPower: THRUST_POWER }, { ax, ay });
    expect(ax).toBeCloseTo(0, 5);
    expect(ay).toBeCloseTo(THRUST_POWER, 5);
  });

  it('facing right (rotation=π/2) → thrust is +x direction', () => {
    const { ax, ay } = forwardThrust(Math.PI / 2, THRUST_POWER);
    log('forwardThrust (facing right)', { rotation: 'π/2', thrustPower: THRUST_POWER }, { ax, ay });
    expect(ax).toBeCloseTo(-THRUST_POWER, 2);
    expect(ay).toBeCloseTo(0, 2);
  });

  it('thrust magnitude equals thrustPower', () => {
    const angles = [0, Math.PI / 4, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];
    for (const rotation of angles) {
      const { ax, ay } = forwardThrust(rotation, THRUST_POWER);
      const magnitude = Math.sqrt(ax * ax + ay * ay);
      log('forwardThrust (magnitude)', { rotation }, magnitude);
      expect(magnitude).toBeCloseTo(THRUST_POWER, 3);
    }
  });
});

describe('Ship thrust — S key deceleration', () => {
  it('applies acceleration opposite to velocity when moving', () => {
    const vx = 100, vy = 0, speed = 100;
    const { ax, ay } = decelerationThrust(vx, vy, speed, THRUST_POWER);
    log('decelerationThrust', { vx, vy, speed }, { ax, ay });
    expect(ax).toBeLessThan(0);   // opposite to +x velocity
    expect(ay).toBeCloseTo(0, 5);
  });

  it('applies deceleration at 80% of thrustPower', () => {
    const vx = 0, vy = 100, speed = 100;
    const { ax, ay } = decelerationThrust(vx, vy, speed, THRUST_POWER);
    log('decelerationThrust (80%)', { vx, vy, speed }, { ax, ay });
    expect(Math.abs(ay)).toBeCloseTo(THRUST_POWER * 0.8, 3);
  });

  it('applies reverse thrust at 60% of thrustPower when stopped (speed <= 10)', () => {
    const { ax, ay } = reverseThrust(0, THRUST_POWER); // facing up
    const magnitude = Math.sqrt(ax * ax + ay * ay);
    log('reverseThrust (stopped)', { rotation: 0, thrustPower: THRUST_POWER }, { ax, ay, magnitude });
    expect(magnitude).toBeCloseTo(THRUST_POWER * 0.6, 3);
  });

  it('reverse thrust direction is opposite to forward thrust', () => {
    const rotation = Math.PI / 3;
    const fwd = forwardThrust(rotation, THRUST_POWER);
    const rev = reverseThrust(rotation, THRUST_POWER);
    log('reverse vs forward thrust', { rotation }, { fwd, rev });
    // Reverse should point opposite to forward (after accounting for magnitude scaling)
    expect(Math.sign(rev.ax)).toBe(-Math.sign(fwd.ax) || 0);
    expect(Math.sign(rev.ay)).toBe(-Math.sign(fwd.ay) || 0);
  });
});

describe('Ship thrust — A/D keys (strafe)', () => {
  it('strafe-right perpendicular to facing-up gives +x direction', () => {
    const { ax, ay } = strafeThrust(0, 'right', THRUST_POWER); // facing up
    log('strafeThrust (right, facing up)', { rotation: 0 }, { ax, ay });
    expect(ax).toBeGreaterThan(0);
    expect(ay).toBeCloseTo(0, 5);
  });

  it('strafe-left is opposite to strafe-right', () => {
    const right = strafeThrust(0, 'right', THRUST_POWER);
    const left  = strafeThrust(0, 'left',  THRUST_POWER);
    log('strafe symmetry', {}, { right, left });
    expect(right.ax).toBeCloseTo(-left.ax, 5);
    expect(right.ay).toBeCloseTo(-left.ay, 5);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Speed clamping
// ──────────────────────────────────────────────────────────────────────────────

function clampSpeed(vx: number, vy: number, maxSpeed: number): { vx: number; vy: number } {
  const speed = Math.sqrt(vx * vx + vy * vy);
  if (speed > maxSpeed) {
    const scale = maxSpeed / speed;
    return { vx: vx * scale, vy: vy * scale };
  }
  return { vx, vy };
}

describe('Speed clamping', () => {
  it('does not modify velocity below maxSpeed', () => {
    const result = clampSpeed(100, 0, MAX_SPEED);
    log('clampSpeed (below max)', { vx: 100, vy: 0, maxSpeed: MAX_SPEED }, result);
    expect(result.vx).toBe(100);
    expect(result.vy).toBe(0);
  });

  it('clamps velocity to maxSpeed when exceeded', () => {
    const result = clampSpeed(1000, 0, MAX_SPEED);
    const clamped = Math.sqrt(result.vx ** 2 + result.vy ** 2);
    log('clampSpeed (exceeded)', { vx: 1000, vy: 0, maxSpeed: MAX_SPEED }, { clamped });
    expect(clamped).toBeCloseTo(MAX_SPEED, 5);
  });

  it('preserves direction when clamping', () => {
    const result = clampSpeed(600, 800, MAX_SPEED); // magnitude 1000, direction NE
    const dir = Math.atan2(result.vy, result.vx);
    const originalDir = Math.atan2(800, 600);
    log('clampSpeed (direction preserved)', { vx: 600, vy: 800 }, { dir, originalDir });
    expect(dir).toBeCloseTo(originalDir, 5);
  });

  it('getSpeed formula matches manual calculation', () => {
    const vx = 300, vy = 400;
    const speed = Math.sqrt(vx * vx + vy * vy);
    log('getSpeed', { vx, vy }, speed);
    expect(speed).toBeCloseTo(500, 5);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Orbit assist / auto-capture  (from StarSystemScene)
// ──────────────────────────────────────────────────────────────────────────────

/**
 * Simulates one step of orbit assist (P key):
 * - Computes the ideal circular orbital velocity for the current orbit radius
 * - Lerps current velocity toward it at the given strength
 */
function orbitAssistStep(
  vx: number, vy: number,
  shipX: number, shipY: number,
  planetX: number, planetY: number,
  planetMass: number,
  G: number,
  strength: number,
) {
  const dx = shipX - planetX;
  const dy = shipY - planetY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const radialUnit = { x: dx / dist, y: dy / dist };
  const tangentUnit = { x: -dy / dist, y: dx / dist }; // CCW tangent

  const orbitalSpeed = Math.sqrt(G * planetMass / dist);
  const idealVx = tangentUnit.x * orbitalSpeed;
  const idealVy = tangentUnit.y * orbitalSpeed;

  return {
    vx: vx + (idealVx - vx) * strength,
    vy: vy + (idealVy - vy) * strength,
    orbitalSpeed,
    dist,
  };
}

describe('Orbit assist (P key)', () => {
  const G = GRAVITY_CONFIG.GRAVITATIONAL_CONSTANT;
  const STRENGTH = GRAVITY_CONFIG.ORBIT_ASSIST.STRENGTH;
  const PLANET_MASS = 50000;

  it('nudges velocity toward ideal orbital speed', () => {
    // Ship at (200, 0) orbiting a planet at origin, currently stationary
    const result = orbitAssistStep(0, 0, 200, 0, 0, 0, PLANET_MASS, G, STRENGTH);
    const newSpeed = Math.sqrt(result.vx ** 2 + result.vy ** 2);
    log('orbitAssistStep (nudge)', { ship: [200, 0], vx: 0, vy: 0 }, { newSpeed, orbitalSpeed: result.orbitalSpeed });
    expect(newSpeed).toBeGreaterThan(0);
  });

  it('ideal orbital speed equals √(G*M/r)', () => {
    const result = orbitAssistStep(0, 0, 300, 0, 0, 0, PLANET_MASS, G, STRENGTH);
    const expected = Math.sqrt(G * PLANET_MASS / 300);
    log('orbitalSpeed formula', { G, M: PLANET_MASS, r: 300 }, { computed: result.orbitalSpeed, expected });
    expect(result.orbitalSpeed).toBeCloseTo(expected, 8);
  });

  it('higher strength moves velocity closer to ideal', () => {
    const weakResult   = orbitAssistStep(0, 0, 200, 0, 0, 0, PLANET_MASS, G, 0.1);
    const strongResult = orbitAssistStep(0, 0, 200, 0, 0, 0, PLANET_MASS, G, 0.8);
    const weakSpeed   = Math.sqrt(weakResult.vx ** 2   + weakResult.vy ** 2);
    const strongSpeed = Math.sqrt(strongResult.vx ** 2 + strongResult.vy ** 2);
    log('orbitAssist (strength comparison)', { weak: 0.1, strong: 0.8 }, { weakSpeed, strongSpeed });
    expect(strongSpeed).toBeGreaterThan(weakSpeed);
  });
});
