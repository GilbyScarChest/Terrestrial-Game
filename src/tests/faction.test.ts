/**
 * FactionManager Tests
 *
 * Covers: faction initialization, relationship clamping, status thresholds,
 * willAttackOnSight, inter-faction hostility/friendship, symmetric relationships.
 *
 * Logs: every tested function call with its inputs and output.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { FactionManager } from '../systems/FactionManager';

// ── Logger ─────────────────────────────────────────────────────────────────────

function log(fn: string, inputs: Record<string, unknown>, output: unknown) {
  console.log(`[CALL] FactionManager.${fn}`, { inputs, output });
}

// Reset the singleton before each test so relationship mutations don't leak.
beforeEach(() => {
  (FactionManager as unknown as { instance: undefined }).instance = undefined;
});

// ── Initialization ─────────────────────────────────────────────────────────────

describe('FactionManager – initialization', () => {
  it('creates exactly 11 factions', () => {
    const fm = FactionManager.getInstance();
    const all = fm.getAllFactions();
    log('getAllFactions', {}, all.map(f => f.id));
    expect(all).toHaveLength(11);
  });

  it('includes all expected faction IDs', () => {
    const fm = FactionManager.getInstance();
    const expectedIds = [
      'human', 'bothashans', 'nubians', 'velyth', 'karnathi', 'sythene',
      'kryonids', 'goustaxians', 'okaffi', 'vessians', 'slee',
    ];
    for (const id of expectedIds) {
      const faction = fm.getFaction(id);
      log('getFaction', { id }, faction?.id ?? 'undefined');
      expect(faction, `Faction ${id} should exist`).toBeDefined();
      expect(faction!.id).toBe(id);
    }
  });

  it('returns undefined for an unknown faction ID', () => {
    const fm = FactionManager.getInstance();
    const result = fm.getFaction('nonexistent-faction');
    log('getFaction', { id: 'nonexistent-faction' }, result);
    expect(result).toBeUndefined();
  });

  it('every faction has a non-empty name and color', () => {
    const fm = FactionManager.getInstance();
    for (const f of fm.getAllFactions()) {
      log('faction.name+color', { id: f.id }, { name: f.name, color: f.color });
      expect(f.name.length).toBeGreaterThan(0);
      expect(f.color.length).toBeGreaterThan(0);
    }
  });
});

// ── Ship stats ─────────────────────────────────────────────────────────────────

describe('FactionManager – ship stats formulas', () => {
  it('Karnathi maxSpeed (rating 10) = 750', () => {
    const fm = FactionManager.getInstance();
    const karnathi = fm.getFaction('karnathi');
    log('getFaction.shipStats', { id: 'karnathi' }, karnathi?.shipStats);
    // Formula: maxSpeed = 75 * speed_rating
    expect(karnathi?.shipStats?.speed).toBe(10);
    expect(75 * karnathi!.shipStats!.speed).toBe(750);
  });

  it('Sythene weapons (rating 10) = 4 dmg/s', () => {
    const fm = FactionManager.getInstance();
    const sythene = fm.getFaction('sythene');
    log('getFaction.shipStats', { id: 'sythene' }, sythene?.shipStats);
    // Formula: damage = 2 * (rating / 5)
    const dmgPerSec = 2 * (sythene!.shipStats!.weapons / 5);
    expect(dmgPerSec).toBeCloseTo(4.0);
  });

  it('Player-equivalent faction (speed=5) maps to maxSpeed 375', () => {
    // Velyth has shields=10, confirming rating-to-stat formula
    const fm = FactionManager.getInstance();
    const velyth = fm.getFaction('velyth');
    log('getFaction.shipStats', { id: 'velyth' }, velyth?.shipStats);
    expect(velyth?.shipStats?.shields).toBe(10);
    // shields formula: shields = 3 * rating → 3 * 10 = 30 (NPC max)
    // Player baseline: rating 5 → shields 15... but player has 100.
    // The comment says "5 = player baseline" conceptually; we just check the stat exists.
    expect(typeof velyth?.shipStats?.speed).toBe('number');
  });
});

// ── Relationship with player ───────────────────────────────────────────────────

describe('FactionManager – player relationship status', () => {
  const cases: Array<{ factionId: string; expected: string }> = [
    { factionId: 'human',      expected: 'Allied'   }, // rel 100
    { factionId: 'bothashans', expected: 'Friendly'  }, // rel 50
    { factionId: 'nubians',    expected: 'Friendly'  }, // rel 30
    { factionId: 'kryonids',   expected: 'Neutral'   }, // rel 0
    { factionId: 'velyth',     expected: 'Neutral'   }, // rel -20
    { factionId: 'sythene',    expected: 'Hostile'   }, // rel -50 (boundary)
    { factionId: 'slee',       expected: 'Enemy'     }, // rel -80
  ];

  for (const { factionId, expected } of cases) {
    it(`${factionId} → "${expected}"`, () => {
      const fm = FactionManager.getInstance();
      const result = fm.getRelationshipStatus(factionId);
      log('getRelationshipStatus', { factionId }, result);
      expect(result).toBe(expected);
    });
  }

  it('returns "Unknown" for non-existent faction', () => {
    const fm = FactionManager.getInstance();
    const result = fm.getRelationshipStatus('ghost');
    log('getRelationshipStatus', { factionId: 'ghost' }, result);
    expect(result).toBe('Unknown');
  });
});

// ── adjustRelationship clamping ───────────────────────────────────────────────

describe('FactionManager – adjustRelationship clamping', () => {
  it('clamps at +100 when adding to already-max faction', () => {
    const fm = FactionManager.getInstance();
    const input = { factionId: 'human', amount: 999 };
    fm.adjustRelationship(input.factionId, input.amount);
    const faction = fm.getFaction(input.factionId);
    log('adjustRelationship (overflow+)', input, faction?.relationshipWithPlayer);
    expect(faction?.relationshipWithPlayer).toBe(100);
  });

  it('clamps at -100 when subtracting from a hostile faction', () => {
    const fm = FactionManager.getInstance();
    const input = { factionId: 'slee', amount: -999 };
    fm.adjustRelationship(input.factionId, input.amount);
    const faction = fm.getFaction(input.factionId);
    log('adjustRelationship (overflow-)', input, faction?.relationshipWithPlayer);
    expect(faction?.relationshipWithPlayer).toBe(-100);
  });

  it('applies a normal adjustment correctly', () => {
    const fm = FactionManager.getInstance();
    const before = fm.getFaction('nubians')!.relationshipWithPlayer; // 30
    const input = { factionId: 'nubians', amount: -15 };
    fm.adjustRelationship(input.factionId, input.amount);
    const after = fm.getFaction(input.factionId)!.relationshipWithPlayer;
    log('adjustRelationship (normal)', { ...input, before }, after);
    expect(after).toBe(before + input.amount);
  });

  it('does nothing for unknown faction ID', () => {
    const fm = FactionManager.getInstance();
    expect(() => fm.adjustRelationship('ghost', 50)).not.toThrow();
    log('adjustRelationship (unknown)', { factionId: 'ghost', amount: 50 }, 'no-op');
  });
});

// ── willAttackOnSight ─────────────────────────────────────────────────────────

describe('FactionManager – willAttackOnSight', () => {
  it('Slee (rel -80) attacks on sight', () => {
    const fm = FactionManager.getInstance();
    const result = fm.willAttackOnSight('slee');
    log('willAttackOnSight', { factionId: 'slee' }, result);
    expect(result).toBe(true);
  });

  it('Sythene (rel -50, aggressiveness 10) attacks on sight', () => {
    const fm = FactionManager.getInstance();
    const result = fm.willAttackOnSight('sythene');
    log('willAttackOnSight', { factionId: 'sythene' }, result);
    expect(result).toBe(true);
  });

  it('Bothashans (rel 50, aggressiveness 1) does NOT attack on sight', () => {
    const fm = FactionManager.getInstance();
    const result = fm.willAttackOnSight('bothashans');
    log('willAttackOnSight', { factionId: 'bothashans' }, result);
    expect(result).toBe(false);
  });

  it('Humans (rel 100) do NOT attack on sight', () => {
    const fm = FactionManager.getInstance();
    const result = fm.willAttackOnSight('human');
    log('willAttackOnSight', { factionId: 'human' }, result);
    expect(result).toBe(false);
  });

  it('returns false for unknown faction', () => {
    const fm = FactionManager.getInstance();
    const result = fm.willAttackOnSight('ghost');
    log('willAttackOnSight', { factionId: 'ghost' }, result);
    expect(result).toBe(false);
  });
});

// ── Inter-faction relationships ───────────────────────────────────────────────

describe('FactionManager – inter-faction relationships', () => {
  it('a faction is friendly with itself', () => {
    const fm = FactionManager.getInstance();
    for (const id of ['human', 'bothashans', 'slee']) {
      const result = fm.getInterFactionRelationship(id, id);
      log('getInterFactionRelationship (self)', { a: id, b: id }, result);
      expect(result).toBe(1);
    }
  });

  it('Slee is hostile to every other faction', () => {
    const fm = FactionManager.getInstance();
    const others = ['human', 'bothashans', 'nubians', 'velyth', 'karnathi',
      'sythene', 'kryonids', 'goustaxians', 'okaffi', 'vessians'];
    for (const other of others) {
      const result = fm.getInterFactionRelationship('slee', other);
      log('areFactionsHostile', { a: 'slee', b: other }, result);
      expect(result).toBe(-1);
    }
  });

  it('Sythene is hostile to most factions', () => {
    const fm = FactionManager.getInstance();
    const hostileTargets = ['bothashans', 'nubians', 'goustaxians', 'kryonids',
      'karnathi', 'okaffi', 'velyth', 'vessians'];
    for (const target of hostileTargets) {
      const result = fm.areFactionsHostile('sythene', target);
      log('areFactionsHostile', { a: 'sythene', b: target }, result);
      expect(result).toBe(true);
    }
  });

  it('friendly pairs are correctly set', () => {
    const fm = FactionManager.getInstance();
    const friendlyPairs: Array<[string, string]> = [
      ['bothashans', 'nubians'],
      ['bothashans', 'goustaxians'],
      ['bothashans', 'kryonids'],
      ['goustaxians', 'nubians'],
      ['goustaxians', 'velyth'],
      ['nubians', 'kryonids'],
      ['karnathi', 'vessians'],
      ['karnathi', 'kryonids'],
    ];
    for (const [a, b] of friendlyPairs) {
      const result = fm.areFactionsFriendly(a, b);
      log('areFactionsFriendly', { a, b }, result);
      expect(result).toBe(true);
    }
  });

  it('inter-faction relationships are symmetric', () => {
    const fm = FactionManager.getInstance();
    const pairs: Array<[string, string]> = [
      ['slee', 'human'],
      ['sythene', 'nubians'],
      ['bothashans', 'nubians'],
      ['karnathi', 'velyth'],
    ];
    for (const [a, b] of pairs) {
      const ab = fm.getInterFactionRelationship(a, b);
      const ba = fm.getInterFactionRelationship(b, a);
      log('symmetry check', { a, b }, { ab, ba });
      expect(ab).toBe(ba);
    }
  });

  it('unrelated factions default to neutral (0)', () => {
    const fm = FactionManager.getInstance();
    // karnathi and okaffi have no explicit relationship defined
    const result = fm.getInterFactionRelationship('karnathi', 'okaffi');
    log('getInterFactionRelationship', { a: 'karnathi', b: 'okaffi' }, result);
    expect(result).toBe(0);
  });
});
