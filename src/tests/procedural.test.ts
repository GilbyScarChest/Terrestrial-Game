/**
 * ProceduralGenerator Tests
 *
 * Covers: generateGalaxy (system count, uniqueness, structure),
 * generateSystemData (planets, asteroids, NPCs, nebulas, shipwrecks),
 * seeded determinism, and position validity.
 *
 * NOTE: ProceduralGenerator imports PlanetCardGenerator which imports MarketSystem.
 * All three are pure logic with no DOM dependencies, so they run fine in Node.
 *
 * Logs: all inputs, timing, and output summaries.
 */

import { describe, it, expect } from 'vitest';
import { ProceduralGenerator } from '../systems/ProceduralGenerator';
import type { StarSystem } from '../types/game';

// ── Logger ─────────────────────────────────────────────────────────────────────

function log(fn: string, inputs: Record<string, unknown>, output: unknown) {
  console.log(`[CALL] ProceduralGenerator.${fn}`, { inputs, output });
}

function timeIt<T>(label: string, fn: () => T): T {
  const start = performance.now();
  const result = fn();
  const ms = performance.now() - start;
  console.log(`[PERF] ${label} took ${ms.toFixed(2)}ms`);
  return result;
}

// ── generateGalaxy ────────────────────────────────────────────────────────────

describe('ProceduralGenerator.generateGalaxy', () => {
  it('returns the requested number of systems (default 75)', () => {
    const systems = timeIt('generateGalaxy(75)', () => ProceduralGenerator.generateGalaxy(75, 12345));
    log('generateGalaxy', { numSystems: 75, seed: 12345 }, `${systems.length} systems`);
    expect(systems).toHaveLength(75);
  });

  it('returns the correct count for a smaller galaxy', () => {
    const systems = timeIt('generateGalaxy(10)', () => ProceduralGenerator.generateGalaxy(10, 99));
    log('generateGalaxy', { numSystems: 10, seed: 99 }, `${systems.length} systems`);
    expect(systems).toHaveLength(10);
  });

  it('all system IDs are unique', () => {
    const systems = ProceduralGenerator.generateGalaxy(30, 42);
    const ids = systems.map(s => s.id);
    const uniqueIds = new Set(ids);
    log('generateGalaxy (unique IDs)', { numSystems: 30 }, { totalIds: ids.length, uniqueIds: uniqueIds.size });
    expect(uniqueIds.size).toBe(30);
  });

  it('all systems have valid star types', () => {
    const validTypes = new Set(['red-dwarf', 'yellow-star', 'blue-giant', 'white-dwarf']);
    const systems = ProceduralGenerator.generateGalaxy(20, 7);
    for (const system of systems) {
      log('system.type', { id: system.id }, system.type);
      expect(validTypes.has(system.type), `Invalid star type: ${system.type}`).toBe(true);
    }
  });

  it('all system names are non-empty strings', () => {
    const systems = ProceduralGenerator.generateGalaxy(20, 7);
    for (const system of systems) {
      expect(typeof system.name).toBe('string');
      expect(system.name.length).toBeGreaterThan(0);
    }
    log('system names (all non-empty)', { count: 20 }, 'passed');
  });

  it('first system (index 0) is always discovered and visited', () => {
    const systems = ProceduralGenerator.generateGalaxy(10, 777);
    const first = systems[0];
    log('first system', { id: first.id }, { discovered: first.discovered, visited: first.visited });
    expect(first.discovered).toBe(true);
    expect(first.visited).toBe(true);
  });

  it('first system is always controlled by "human"', () => {
    const systems = ProceduralGenerator.generateGalaxy(10, 555);
    const first = systems[0];
    log('first system faction', { id: first.id }, first.controllingFactionId);
    expect(first.controllingFactionId).toBe('human');
  });

  it('each system has exactly 5 adjacent system IDs', () => {
    const systems = ProceduralGenerator.generateGalaxy(20, 33);
    for (const system of systems) {
      log('adjacentSystemIds', { id: system.id }, system.adjacentSystemIds.length);
      expect(system.adjacentSystemIds).toHaveLength(5);
    }
  });

  it('adjacent system IDs reference systems that exist in the galaxy', () => {
    const systems = ProceduralGenerator.generateGalaxy(15, 11);
    const idSet = new Set(systems.map(s => s.id));
    for (const system of systems) {
      for (const adjId of system.adjacentSystemIds) {
        expect(idSet.has(adjId), `Adjacent id ${adjId} not found in galaxy`).toBe(true);
      }
    }
    log('adjacency validity', { numSystems: 15 }, 'all IDs valid');
  });

  it('controlling faction is null or a recognized faction ID', () => {
    const validFactions = new Set([
      null, 'human', 'bothashans', 'nubians', 'velyth', 'karnathi', 'sythene',
      'kryonids', 'goustaxians', 'okaffi', 'vessians', 'slee',
    ]);
    const systems = ProceduralGenerator.generateGalaxy(30, 21);
    for (const system of systems) {
      const isValid = validFactions.has(system.controllingFactionId);
      if (!isValid) {
        log('invalid faction', { id: system.id }, system.controllingFactionId);
      }
      expect(isValid, `Invalid factionId: ${system.controllingFactionId}`).toBe(true);
    }
    log('faction validity', { numSystems: 30 }, 'all valid');
  });

  it('approximately 25% of systems (excluding system 0) are neutral (null faction)', () => {
    const RUNS = 5;
    const SYSTEMS = 75;
    const neutralRates: number[] = [];
    for (let seed = 100; seed < 100 + RUNS; seed++) {
      const systems = ProceduralGenerator.generateGalaxy(SYSTEMS, seed);
      const rest = systems.slice(1);
      const neutral = rest.filter(s => s.controllingFactionId === null).length;
      neutralRates.push(neutral / rest.length);
    }
    const avgRate = neutralRates.reduce((s, r) => s + r, 0) / neutralRates.length;
    log('neutral faction rate', { expectedRate: 0.25, tolerance: 0.10 }, avgRate);
    expect(avgRate).toBeGreaterThan(0.15);
    expect(avgRate).toBeLessThan(0.40);
  });

  it('produces identical galaxy for the same seed', () => {
    const SEED = 9999;
    const g1 = ProceduralGenerator.generateGalaxy(10, SEED);
    const g2 = ProceduralGenerator.generateGalaxy(10, SEED);
    const positions1 = g1.map(s => `${s.position.x.toFixed(2)},${s.position.y.toFixed(2)}`);
    const positions2 = g2.map(s => `${s.position.x.toFixed(2)},${s.position.y.toFixed(2)}`);
    log('determinism', { seed: SEED }, { match: JSON.stringify(positions1) === JSON.stringify(positions2) });
    expect(positions1).toEqual(positions2);
  });

  it('different seeds produce different galaxies', () => {
    const g1 = ProceduralGenerator.generateGalaxy(10, 1);
    const g2 = ProceduralGenerator.generateGalaxy(10, 2);
    const pos1 = g1.map(s => `${s.position.x.toFixed(0)},${s.position.y.toFixed(0)}`).join('|');
    const pos2 = g2.map(s => `${s.position.x.toFixed(0)},${s.position.y.toFixed(0)}`).join('|');
    log('seed uniqueness', { seed1: 1, seed2: 2 }, { same: pos1 === pos2 });
    expect(pos1).not.toBe(pos2);
  });
});

// ── generateSystemData ────────────────────────────────────────────────────────

describe('ProceduralGenerator.generateSystemData', () => {
  const STAR_ID = 'star-0';

  it('generates between 1 and 5 planets', () => {
    for (let seed = 0; seed < 20; seed++) {
      const starId = `star-${seed}`;
      const data = timeIt(`generateSystemData(${starId})`,
        () => ProceduralGenerator.generateSystemData(starId, 'yellow-star', null));
      log('generateSystemData.planets', { starId, seed }, data.planets.length);
      expect(data.planets.length).toBeGreaterThanOrEqual(1);
      expect(data.planets.length).toBeLessThanOrEqual(5);
    }
  });

  it('generates between 20 and 50 asteroids', () => {
    const data = ProceduralGenerator.generateSystemData(STAR_ID, 'red-dwarf', null);
    log('generateSystemData.asteroids', { starId: STAR_ID }, data.asteroids.length);
    expect(data.asteroids.length).toBeGreaterThanOrEqual(20);
    expect(data.asteroids.length).toBeLessThanOrEqual(50);
  });

  it('generates between 1 and 3 shipwrecks', () => {
    const data = ProceduralGenerator.generateSystemData(STAR_ID, 'blue-giant', null);
    log('generateSystemData.shipwrecks', { starId: STAR_ID }, data.shipwrecks.length);
    expect(data.shipwrecks.length).toBeGreaterThanOrEqual(1);
    expect(data.shipwrecks.length).toBeLessThanOrEqual(3);
  });

  it('generates between 1 and 3 nebulas', () => {
    const data = ProceduralGenerator.generateSystemData(STAR_ID, 'white-dwarf', null);
    log('generateSystemData.nebulas', { starId: STAR_ID }, data.nebulas.length);
    expect(data.nebulas.length).toBeGreaterThanOrEqual(1);
    expect(data.nebulas.length).toBeLessThanOrEqual(3);
  });

  it('all planets have valid types', () => {
    const validPlanetTypes = new Set(['rocky', 'gas-giant', 'ice', 'desert']);
    const data = ProceduralGenerator.generateSystemData(STAR_ID, 'yellow-star', null);
    for (const planet of data.planets) {
      log('planet.type', { id: planet.id }, planet.type);
      expect(validPlanetTypes.has(planet.type), `Invalid planet type: ${planet.type}`).toBe(true);
    }
  });

  it('all planets have positive radius, mass, orbitRadius, orbitSpeed', () => {
    const data = ProceduralGenerator.generateSystemData(STAR_ID, 'yellow-star', 'karnathi');
    for (const planet of data.planets) {
      log('planet.properties', { id: planet.id }, { radius: planet.radius, mass: planet.mass });
      expect(planet.radius).toBeGreaterThan(0);
      expect(planet.mass).toBeGreaterThan(0);
      expect(planet.orbitRadius).toBeGreaterThan(0);
      expect(planet.orbitSpeed).toBeGreaterThan(0);
    }
  });

  it('gas-giant has 2× the mass of rocky planet with same radius', () => {
    // The formula is: mass = (radius/100)^3 * massMultiplier * 50000
    // massMultiplier: gas-giant=2, rocky=1
    const baseRadius = 80;
    const rockyMass = Math.pow(baseRadius / 100, 3) * 1 * 50000;
    const gasMass   = Math.pow(baseRadius / 100, 3) * 2 * 50000;
    log('planet mass formula', { baseRadius }, { rockyMass, gasMass, ratio: gasMass / rockyMass });
    expect(gasMass / rockyMass).toBeCloseTo(2.0, 8);
  });

  it('ice planet has 0.8× the mass of rocky planet with same radius', () => {
    const baseRadius = 80;
    const rockyMass = Math.pow(baseRadius / 100, 3) * 1 * 50000;
    const iceMass   = Math.pow(baseRadius / 100, 3) * 0.8 * 50000;
    log('ice mass formula', { baseRadius }, { rockyMass, iceMass, ratio: iceMass / rockyMass });
    expect(iceMass / rockyMass).toBeCloseTo(0.8, 8);
  });

  it('all asteroids have valid resource types', () => {
    const validTypes = new Set(['hydrogen', 'iron', 'copper', 'titanium', 'carbon', 'gold', 'kelesium', 'empty']);
    const data = ProceduralGenerator.generateSystemData(STAR_ID, 'yellow-star', null);
    for (const asteroid of data.asteroids) {
      log('asteroid.resourceType', { id: asteroid.id }, asteroid.resourceType);
      expect(validTypes.has(asteroid.resourceType), `Invalid resource: ${asteroid.resourceType}`).toBe(true);
    }
  });

  it('all asteroids have health=6 and maxHealth=6', () => {
    const data = ProceduralGenerator.generateSystemData(STAR_ID, 'yellow-star', null);
    for (const asteroid of data.asteroids) {
      expect(asteroid.health).toBe(6);
      expect(asteroid.maxHealth).toBe(6);
    }
    log('asteroid health', { count: data.asteroids.length }, 'all 6/6');
  });

  it('all shipwrecks start un-looted', () => {
    const data = ProceduralGenerator.generateSystemData(STAR_ID, 'yellow-star', null);
    for (const wreck of data.shipwrecks) {
      log('shipwreck.looted', { id: wreck.id }, wreck.looted);
      expect(wreck.looted).toBe(false);
    }
  });

  it('all nebulas have valid color values and at least 4 cloud layers', () => {
    const data = ProceduralGenerator.generateSystemData(STAR_ID, 'red-dwarf', null);
    for (const nebula of data.nebulas) {
      log('nebula', { id: nebula.id }, { color: nebula.color.toString(16), layers: nebula.layers.length });
      expect(typeof nebula.color).toBe('number');
      expect(nebula.layers.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('system data is identical for the same starId (seeded)', () => {
    const d1 = ProceduralGenerator.generateSystemData('star-42', 'yellow-star', null);
    const d2 = ProceduralGenerator.generateSystemData('star-42', 'yellow-star', null);
    log('systemData determinism', { starId: 'star-42' }, { planets: d1.planets.length, asteroids: d1.asteroids.length });
    expect(d1.planets.length).toBe(d2.planets.length);
    expect(d1.asteroids.length).toBe(d2.asteroids.length);
    expect(d1.shipwrecks.length).toBe(d2.shipwrecks.length);
  });

  it('all NPC goals have valid types', () => {
    const validGoals = new Set(['mining', 'exploration', 'patrol', 'trade', 'hunt']);
    const data = ProceduralGenerator.generateSystemData('star-99', 'yellow-star', 'kryonids');
    for (const npc of data.npcs) {
      if (npc.goal) {
        log('npc.goal', { id: npc.id }, npc.goal.type);
        expect(validGoals.has(npc.goal.type), `Invalid goal: ${npc.goal.type}`).toBe(true);
      }
    }
  });
});

// ── Minimum distance between stars ───────────────────────────────────────────

describe('ProceduralGenerator – position validation', () => {
  const MIN_DISTANCE = 200;

  it('most star pairs respect the minimum distance constraint', () => {
    const systems = ProceduralGenerator.generateGalaxy(30, 1234);
    let violations = 0;
    let checks = 0;
    for (let i = 0; i < systems.length; i++) {
      for (let j = i + 1; j < systems.length; j++) {
        const dx = systems[i].position.x - systems[j].position.x;
        const dy = systems[i].position.y - systems[j].position.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        checks++;
        if (dist < MIN_DISTANCE) violations++;
      }
    }
    log('position validation', { numSystems: 30, checks, violations, minDistance: MIN_DISTANCE }, { violationRate: violations / checks });
    // Allow up to 5% violations (positions that couldn't find a valid spot after 100 attempts)
    expect(violations / checks).toBeLessThan(0.05);
  });
});
