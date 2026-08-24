/**
 * AIGoalSystem Tests
 *
 * Covers: generateGoal (valid types, priority weighting, mining suppression),
 * updateGoalProgress (clamping, completion signal), doesPlayerActionConflict,
 * determineNPCResponse (all relationship levels), getGoalDescription.
 *
 * Logs: every function call with its inputs and output.
 */

import { describe, it, expect } from 'vitest';
import { AIGoalSystem } from '../systems/AIGoalSystem';
import type { NPCGoal } from '../types/game';

// ── Logger ─────────────────────────────────────────────────────────────────────

function log(fn: string, inputs: Record<string, unknown>, output: unknown) {
  console.log(`[CALL] AIGoalSystem.${fn}`, { inputs, output });
}

// ── Helpers ────────────────────────────────────────────────────────────────────

const VALID_GOAL_TYPES: NPCGoal['type'][] = ['mining', 'exploration', 'patrol', 'trade', 'hunt'];

const RICH_CONTEXT = { hasGold: true, hasIron: true, hasTitanium: true, hasPlanets: true };
const EMPTY_CONTEXT = { hasGold: false, hasIron: false, hasTitanium: false, hasPlanets: false };

// ── generateGoal ──────────────────────────────────────────────────────────────

describe('AIGoalSystem.generateGoal – valid output types', () => {
  it('always returns a valid NPCGoal type (no actionPriorities)', () => {
    for (let seed = 0; seed < 100; seed++) {
      const goal = AIGoalSystem.generateGoal('sythene', seed, RICH_CONTEXT);
      log('generateGoal (no priorities)', { seed, context: RICH_CONTEXT }, goal);
      expect(VALID_GOAL_TYPES).toContain(goal.type);
    }
  });

  it('always returns a valid NPCGoal type (with actionPriorities)', () => {
    const priorities = { trade: 1, exploration: 2, mining: 3, attack: 4 };
    for (let seed = 0; seed < 100; seed++) {
      const goal = AIGoalSystem.generateGoal('bothashans', seed, RICH_CONTEXT, priorities);
      log('generateGoal (with priorities)', { seed, priorities }, goal);
      expect(VALID_GOAL_TYPES).toContain(goal.type);
    }
  });

  it('returned goal has progress = 0', () => {
    const goal = AIGoalSystem.generateGoal('nubians', 0, RICH_CONTEXT);
    log('generateGoal (progress)', {}, goal.progress);
    expect(goal.progress).toBe(0);
  });

  it('returned goal has a non-empty target string', () => {
    for (let seed = 0; seed < 50; seed++) {
      const goal = AIGoalSystem.generateGoal('kryonids', seed, RICH_CONTEXT);
      expect(goal.target.length).toBeGreaterThan(0);
    }
    log('generateGoal (target non-empty)', { seeds: '0-49' }, 'passed');
  });

  it('returned goal has priority between 1 and 10', () => {
    for (let seed = 0; seed < 50; seed++) {
      const goal = AIGoalSystem.generateGoal('velyth', seed, RICH_CONTEXT);
      expect(goal.priority).toBeGreaterThanOrEqual(1);
      expect(goal.priority).toBeLessThanOrEqual(10);
    }
    log('generateGoal (priority range)', { seeds: '0-49' }, 'passed');
  });
});

describe('AIGoalSystem.generateGoal – mining suppression', () => {
  it('does not generate mining goals when no resources are present', () => {
    const priorities = { mining: 1, trade: 2, exploration: 3, attack: 4 }; // mining highest
    const miningCount = Array.from({ length: 200 }, (_, s) =>
      AIGoalSystem.generateGoal('kryonids', s, EMPTY_CONTEXT, priorities),
    ).filter(g => g.type === 'mining').length;

    log('generateGoal (mining suppressed)', { context: EMPTY_CONTEXT, runs: 200 }, { miningCount });
    expect(miningCount).toBe(0);
  });

  it('can generate mining goals when resources are present', () => {
    const priorities = { mining: 1, trade: 4, exploration: 4, attack: 4 };
    let found = false;
    for (let seed = 0; seed < 200; seed++) {
      const goal = AIGoalSystem.generateGoal('kryonids', seed, RICH_CONTEXT, priorities);
      if (goal.type === 'mining') { found = true; break; }
    }
    log('generateGoal (mining available)', { context: RICH_CONTEXT }, { found });
    expect(found).toBe(true);
  });
});

describe('AIGoalSystem.generateGoal – priority weighting', () => {
  it('attack-biased faction generates more hunt goals than patrol goals', () => {
    const priorities = { attack: 1, mining: 4, exploration: 4, trade: 4 };
    let huntCount = 0;
    let patrolCount = 0;
    for (let seed = 0; seed < 500; seed++) {
      const goal = AIGoalSystem.generateGoal('sythene', seed, RICH_CONTEXT, priorities);
      if (goal.type === 'hunt') huntCount++;
      if (goal.type === 'patrol') patrolCount++;
    }
    log('generateGoal (hunt vs patrol)', { priorities, runs: 500 }, { huntCount, patrolCount });
    expect(huntCount).toBeGreaterThan(patrolCount);
  });

  it('trade-biased faction generates more trade goals when trade priority=1', () => {
    const priorities = { trade: 1, mining: 4, exploration: 4, attack: 4 };
    let tradeCount = 0;
    let huntCount = 0;
    for (let seed = 0; seed < 500; seed++) {
      const goal = AIGoalSystem.generateGoal('bothashans', seed, RICH_CONTEXT, priorities);
      if (goal.type === 'trade') tradeCount++;
      if (goal.type === 'hunt') huntCount++;
    }
    log('generateGoal (trade bias)', { priorities, runs: 500 }, { tradeCount, huntCount });
    expect(tradeCount).toBeGreaterThan(huntCount);
  });
});

// ── updateGoalProgress ────────────────────────────────────────────────────────

describe('AIGoalSystem.updateGoalProgress', () => {
  function makeGoal(progress = 0): NPCGoal {
    return { type: 'patrol', target: 'system-perimeter', priority: 4, progress };
  }

  it('increments progress by the given amount', () => {
    const goal = makeGoal(0);
    const done = AIGoalSystem.updateGoalProgress(goal, 30);
    log('updateGoalProgress', { initial: 0, increment: 30 }, { progress: goal.progress, done });
    expect(goal.progress).toBe(30);
    expect(done).toBe(false);
  });

  it('clamps progress at 100', () => {
    const goal = makeGoal(90);
    AIGoalSystem.updateGoalProgress(goal, 50);
    log('updateGoalProgress (clamp)', { initial: 90, increment: 50 }, goal.progress);
    expect(goal.progress).toBe(100);
  });

  it('returns true when progress reaches exactly 100', () => {
    const goal = makeGoal(70);
    const done = AIGoalSystem.updateGoalProgress(goal, 30);
    log('updateGoalProgress (complete)', { initial: 70, increment: 30 }, { progress: goal.progress, done });
    expect(done).toBe(true);
  });

  it('returns true when progress exceeds 100 (and is clamped)', () => {
    const goal = makeGoal(50);
    const done = AIGoalSystem.updateGoalProgress(goal, 999);
    log('updateGoalProgress (overflow)', { initial: 50, increment: 999 }, { progress: goal.progress, done });
    expect(done).toBe(true);
    expect(goal.progress).toBe(100);
  });

  it('returns false when progress is below 100', () => {
    const goal = makeGoal(0);
    const done = AIGoalSystem.updateGoalProgress(goal, 99);
    log('updateGoalProgress (incomplete)', { initial: 0, increment: 99 }, { progress: goal.progress, done });
    expect(done).toBe(false);
  });
});

// ── doesPlayerActionConflict ──────────────────────────────────────────────────

describe('AIGoalSystem.doesPlayerActionConflict', () => {
  it('mining vs mining on the same target → conflict', () => {
    const goal: NPCGoal = { type: 'mining', target: 'gold', priority: 7, progress: 0 };
    const action = { type: 'mining' as const, target: 'gold' };
    const result = AIGoalSystem.doesPlayerActionConflict(goal, action);
    log('doesPlayerActionConflict', { goal, action }, result);
    expect(result).toBe(true);
  });

  it('mining vs mining on different targets → no conflict', () => {
    const goal: NPCGoal = { type: 'mining', target: 'gold', priority: 7, progress: 0 };
    const action = { type: 'mining' as const, target: 'iron' };
    const result = AIGoalSystem.doesPlayerActionConflict(goal, action);
    log('doesPlayerActionConflict', { goal, action }, result);
    expect(result).toBe(false);
  });

  it('hunt goal + player approaching → conflict', () => {
    const goal: NPCGoal = { type: 'hunt', target: 'hostile-targets', priority: 8, progress: 0 };
    const action = { type: 'approaching' as const };
    const result = AIGoalSystem.doesPlayerActionConflict(goal, action);
    log('doesPlayerActionConflict', { goal, action }, result);
    expect(result).toBe(true);
  });

  it('patrol goal + player attacking → conflict', () => {
    const goal: NPCGoal = { type: 'patrol', target: 'system-perimeter', priority: 4, progress: 0 };
    const action = { type: 'attacking' as const };
    const result = AIGoalSystem.doesPlayerActionConflict(goal, action);
    log('doesPlayerActionConflict', { goal, action }, result);
    expect(result).toBe(true);
  });

  it('trade goal + player mining → no conflict', () => {
    const goal: NPCGoal = { type: 'trade', target: 'trade-route', priority: 6, progress: 0 };
    const action = { type: 'mining' as const, target: 'iron' };
    const result = AIGoalSystem.doesPlayerActionConflict(goal, action);
    log('doesPlayerActionConflict', { goal, action }, result);
    expect(result).toBe(false);
  });

  it('exploration goal + player trading → no conflict', () => {
    const goal: NPCGoal = { type: 'exploration', target: 'uncharted-region', priority: 5, progress: 0 };
    const action = { type: 'trading' as const };
    const result = AIGoalSystem.doesPlayerActionConflict(goal, action);
    log('doesPlayerActionConflict', { goal, action }, result);
    expect(result).toBe(false);
  });
});

// ── determineNPCResponse ──────────────────────────────────────────────────────

describe('AIGoalSystem.determineNPCResponse', () => {
  const neutralGoal: NPCGoal = { type: 'patrol', target: 'system-perimeter', priority: 4, progress: 0 };
  const tradeGoal: NPCGoal   = { type: 'trade',  target: 'trade-route',      priority: 6, progress: 0 };
  const huntGoal: NPCGoal    = { type: 'hunt',   target: 'hostile-targets',  priority: 8, progress: 0 };

  // Input: [goal, relationship, isConflicting] → expected response
  const cases: Array<[NPCGoal, number, boolean, string]> = [
    [neutralGoal, 100, false, 'assist'],   // Allied
    [tradeGoal,   80,  false, 'assist'],   // Allied (trade NPC still assists)
    [tradeGoal,   50,  false, 'trade'],    // Friendly + trade goal → trade
    [neutralGoal, 50,  false, 'ignore'],   // Friendly + non-trade goal → ignore
    [neutralGoal, 0,   false, 'ignore'],   // Neutral, no conflict
    [neutralGoal, 0,   true,  'warn'],     // Neutral, conflicting
    [huntGoal,   -50,  false, 'attack'],   // Hostile + hunt
    [huntGoal,   -60,  true,  'attack'],   // Hostile + hunt + conflicting
    [neutralGoal,-60,  false, 'warn'],     // Hostile (rel > -75) + no conflict + no hunt
    [neutralGoal,-100, false, 'attack'],   // Enemy always attacks
    [neutralGoal,-100, true,  'attack'],   // Enemy always attacks
  ];

  for (const [goal, rel, conflicting, expected] of cases) {
    it(`rel=${rel}, goal=${goal.type}, conflict=${conflicting} → "${expected}"`, () => {
      const result = AIGoalSystem.determineNPCResponse(goal, rel, conflicting);
      log('determineNPCResponse', { goal: goal.type, relationshipLevel: rel, playerIsConflicting: conflicting }, result);
      expect(result).toBe(expected);
    });
  }
});

// ── getGoalDescription ────────────────────────────────────────────────────────

describe('AIGoalSystem.getGoalDescription', () => {
  const goalTypes: NPCGoal['type'][] = ['mining', 'exploration', 'patrol', 'trade', 'hunt'];

  for (const type of goalTypes) {
    it(`returns a non-empty string for goal type "${type}"`, () => {
      const goal: NPCGoal = { type, target: 'test-target', priority: 5, progress: 0 };
      const desc = AIGoalSystem.getGoalDescription(goal);
      log('getGoalDescription', { goal }, desc);
      expect(typeof desc).toBe('string');
      expect(desc.length).toBeGreaterThan(0);
    });
  }
});
