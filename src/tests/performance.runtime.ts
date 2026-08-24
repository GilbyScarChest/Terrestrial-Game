/**
 * Performance & Latency Runtime Tests
 *
 * Runs entirely in the browser — no Vitest required.
 * Call window.runPerformanceTests() from the browser console to execute.
 *
 * Measures:
 *   - Latency of key game subsystems
 *   - Memory consumption before/after expensive operations
 *   - Animation frame timing (FPS health)
 *   - Input event logging (keyboard, mouse)
 *   - Output logging from core game functions
 *
 * Usage:
 *   1. Start the game (npm run dev)
 *   2. Open browser console
 *   3. Type: runPerformanceTests()
 *
 * All results are also exported to window.__perfReport for inspection.
 */

import { ProceduralGenerator } from '../systems/ProceduralGenerator';
import { FactionManager } from '../systems/FactionManager';
import { DropSystem } from '../systems/DropSystem';
import { CraftingSystem } from '../systems/CraftingSystem';
import { InventorySystem } from '../systems/InventorySystem';
import { AIGoalSystem } from '../systems/AIGoalSystem';
import { GRAVITY_CONFIG } from '../config/gameConfig';
import type { CargoSlot } from '../types/game';
import type { ItemId } from '../data/EconomyConfig';

// ── Types ──────────────────────────────────────────────────────────────────────

interface PerfMeasurement {
  label: string;
  ms: number;
  input?: unknown;
  output?: unknown;
}

interface MemSnapshot {
  label: string;
  heapUsedMB: number | null;
  heapTotalMB: number | null;
}

interface PerfReport {
  timestamp: string;
  measurements: PerfMeasurement[];
  memSnapshots: MemSnapshot[];
  frameTimings: number[];
  inputLog: InputEvent[];
  outputLog: OutputEvent[];
  summary: Record<string, unknown>;
}

interface InputEvent {
  ts: number;
  type: 'key' | 'mouse';
  key?: string;
  mouseX?: number;
  mouseY?: number;
  button?: number;
}

interface OutputEvent {
  ts: number;
  fn: string;
  input: unknown;
  output: unknown;
}

// ── Global report ─────────────────────────────────────────────────────────────

const report: PerfReport = {
  timestamp: new Date().toISOString(),
  measurements: [],
  memSnapshots: [],
  frameTimings: [],
  inputLog: [],
  outputLog: [],
  summary: {},
};

// ── Helpers ────────────────────────────────────────────────────────────────────

function getMemory(): { heapUsedMB: number | null; heapTotalMB: number | null } {
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
  if (!mem) return { heapUsedMB: null, heapTotalMB: null };
  return {
    heapUsedMB: +(mem.usedJSHeapSize / 1024 / 1024).toFixed(2),
    heapTotalMB: +(mem.totalJSHeapSize / 1024 / 1024).toFixed(2),
  };
}

function snapMem(label: string): void {
  const snap: MemSnapshot = { label, ...getMemory() };
  report.memSnapshots.push(snap);
  if (snap.heapUsedMB !== null) {
    console.log(`[MEM] ${label}: ${snap.heapUsedMB} MB used / ${snap.heapTotalMB} MB total`);
  } else {
    console.log(`[MEM] ${label}: performance.memory not available (use Chrome for memory data)`);
  }
}

function measure<T>(label: string, input: unknown, fn: () => T): T {
  const t0 = performance.now();
  const result = fn();
  const ms = +(performance.now() - t0).toFixed(3);
  report.measurements.push({ label, ms, input, output: summarize(result) });
  report.outputLog.push({ ts: Date.now(), fn: label, input, output: summarize(result) });
  console.log(`[PERF] ${label}: ${ms}ms`, { input, output: summarize(result) });
  return result;
}

function summarize(value: unknown): unknown {
  if (Array.isArray(value)) return `Array(${value.length})`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length <= 5) return value;
    return `{${keys.slice(0, 5).join(', ')}, ...}`;
  }
  return value;
}

function logInput(event: InputEvent): void {
  report.inputLog.push(event);
  console.log('[INPUT]', event);
}

// ── Input listener install ────────────────────────────────────────────────────

let inputListenersInstalled = false;

function installInputListeners(): void {
  if (inputListenersInstalled) return;
  inputListenersInstalled = true;

  window.addEventListener('keydown', (e) => {
    logInput({ ts: Date.now(), type: 'key', key: e.code });
  });

  window.addEventListener('mousemove', (e) => {
    // Throttle to 10 events/s to keep log manageable
    const now = Date.now();
    const last = report.inputLog[report.inputLog.length - 1];
    if (!last || now - last.ts > 100) {
      logInput({ ts: now, type: 'mouse', mouseX: e.clientX, mouseY: e.clientY });
    }
  });

  window.addEventListener('mousedown', (e) => {
    logInput({ ts: Date.now(), type: 'mouse', mouseX: e.clientX, mouseY: e.clientY, button: e.button });
  });

  console.log('[INFO] Input listeners installed — all keyboard and mouse events will be logged.');
}

// ── Frame timing test ─────────────────────────────────────────────────────────

function measureFrameTiming(durationMs: number = 2000): Promise<void> {
  return new Promise((resolve) => {
    console.log(`[PERF] Measuring frame timing for ${durationMs}ms...`);
    const times: number[] = [];
    let last = performance.now();
    let totalElapsed = 0;

    function frame() {
      const now = performance.now();
      const dt = now - last;
      times.push(dt);
      totalElapsed += dt;
      last = now;

      if (totalElapsed < durationMs) {
        requestAnimationFrame(frame);
      } else {
        report.frameTimings = times;
        const avgMs = times.reduce((s, t) => s + t, 0) / times.length;
        const avgFPS = 1000 / avgMs;
        const maxMs = Math.max(...times);
        const minMs = Math.min(...times);
        const frameDrops = times.filter(t => t > 33.33).length; // <30 FPS threshold

        console.log(`[PERF] Frame timing results:`);
        console.log(`  Frames sampled: ${times.length}`);
        console.log(`  Avg frame time: ${avgMs.toFixed(2)}ms (${avgFPS.toFixed(1)} FPS)`);
        console.log(`  Min: ${minMs.toFixed(2)}ms  Max: ${maxMs.toFixed(2)}ms`);
        console.log(`  Frame drops (>33ms): ${frameDrops} (${((frameDrops / times.length) * 100).toFixed(1)}%)`);

        report.summary.frameAvgMs = +avgMs.toFixed(2);
        report.summary.frameAvgFPS = +avgFPS.toFixed(1);
        report.summary.frameDrops = frameDrops;

        resolve();
      }
    }

    requestAnimationFrame(frame);
  });
}

// ── ProceduralGenerator latency ───────────────────────────────────────────────

function testProceduralGeneration(): void {
  console.log('\n=== [TEST] Procedural Generation Latency ===');
  snapMem('before-galaxy-gen');

  measure('ProceduralGenerator.generateGalaxy(75)', { numSystems: 75 }, () => {
    return ProceduralGenerator.generateGalaxy(75);
  });

  snapMem('after-galaxy-gen');

  const systems = ProceduralGenerator.generateGalaxy(5, 12345);
  for (const system of systems) {
    measure(`ProceduralGenerator.generateSystemData(${system.id})`, { starId: system.id, type: system.type }, () => {
      return ProceduralGenerator.generateSystemData(system.id, system.type, system.controllingFactionId);
    });
  }

  snapMem('after-system-gen');
}

// ── FactionManager latency ────────────────────────────────────────────────────

function testFactionManager(): void {
  console.log('\n=== [TEST] FactionManager Latency ===');

  // Singleton already exists — test queries
  const fm = FactionManager.getInstance();

  measure('FactionManager.getAllFactions', {}, () => fm.getAllFactions());

  const factions = fm.getAllFactions();
  for (const f of factions) {
    measure(`FactionManager.getRelationshipStatus(${f.id})`, { factionId: f.id }, () => {
      return fm.getRelationshipStatus(f.id);
    });
    measure(`FactionManager.willAttackOnSight(${f.id})`, { factionId: f.id }, () => {
      return fm.willAttackOnSight(f.id);
    });
  }

  // Inter-faction checks — N²
  const ids = factions.map(f => f.id);
  const start = performance.now();
  let checks = 0;
  for (const a of ids) {
    for (const b of ids) {
      fm.areFactionsHostile(a, b);
      checks++;
    }
  }
  const elapsed = +(performance.now() - start).toFixed(3);
  console.log(`[PERF] FactionManager.areFactionsHostile (${checks} checks): ${elapsed}ms`);
  report.measurements.push({ label: `areFactionsHostile(all-pairs, ${checks})`, ms: elapsed });
}

// ── DropSystem latency ────────────────────────────────────────────────────────

function testDropSystem(): void {
  console.log('\n=== [TEST] DropSystem Latency ===');

  const RUNS = 1000;
  const miningStart = performance.now();
  for (let i = 0; i < RUNS; i++) DropSystem.rollMiningYield();
  const miningMs = +(performance.now() - miningStart).toFixed(3);
  console.log(`[PERF] DropSystem.rollMiningYield ×${RUNS}: ${miningMs}ms (${(miningMs / RUNS).toFixed(4)}ms each)`);
  report.measurements.push({ label: `rollMiningYield×${RUNS}`, ms: miningMs });

  const wreckStart = performance.now();
  for (let i = 0; i < RUNS; i++) DropSystem.rollShipwreckLoot();
  const wreckMs = +(performance.now() - wreckStart).toFixed(3);
  console.log(`[PERF] DropSystem.rollShipwreckLoot ×${RUNS}: ${wreckMs}ms (${(wreckMs / RUNS).toFixed(4)}ms each)`);
  report.measurements.push({ label: `rollShipwreckLoot×${RUNS}`, ms: wreckMs });
}

// ── CraftingSystem latency ────────────────────────────────────────────────────

function testCraftingSystem(): void {
  console.log('\n=== [TEST] CraftingSystem Latency ===');

  function makeSlot(resourceType: ItemId, quantity: number): CargoSlot {
    return { item: { resourceType, quantity } };
  }
  function emptySlot(): CargoSlot { return { item: null }; }

  const inventory: CargoSlot[] = [
    makeSlot('iron', 10), makeSlot('titanium', 10),
    makeSlot('hydrogen', 10), makeSlot('carbon', 10),
    emptySlot(), emptySlot(), emptySlot(), emptySlot(),
  ];

  const RUNS = 10000;
  const start = performance.now();
  for (let i = 0; i < RUNS; i++) {
    CraftingSystem.getCraftableRecipes(inventory);
  }
  const ms = +(performance.now() - start).toFixed(3);
  console.log(`[PERF] CraftingSystem.getCraftableRecipes ×${RUNS}: ${ms}ms (${(ms / RUNS).toFixed(5)}ms each)`);
  report.measurements.push({ label: `getCraftableRecipes×${RUNS}`, ms, input: 'fixed-inventory' });
}

// ── InventorySystem latency ───────────────────────────────────────────────────

function testInventorySystem(): void {
  console.log('\n=== [TEST] InventorySystem Latency ===');

  const inventory: CargoSlot[] = Array(8).fill(null).map((_, i) => ({
    item: { resourceType: ['iron', 'copper', 'gold', 'kelesium', 'hydrogen', 'carbon', 'titanium', 'hull_plating'][i] as ItemId, quantity: i + 1 },
  }));

  const RUNS = 50000;
  const start = performance.now();
  for (let i = 0; i < RUNS; i++) {
    InventorySystem.getQuantity(inventory, 'gold');
    InventorySystem.calculateInventoryTV(inventory);
  }
  const ms = +(performance.now() - start).toFixed(3);
  console.log(`[PERF] InventorySystem (getQuantity + calculateTV) ×${RUNS}: ${ms}ms`);
  report.measurements.push({ label: `InventorySystem×${RUNS}`, ms });
}

// ── AIGoalSystem latency ──────────────────────────────────────────────────────

function testAIGoalSystem(): void {
  console.log('\n=== [TEST] AIGoalSystem Latency ===');

  const context = { hasGold: true, hasIron: true, hasTitanium: true, hasPlanets: true };
  const priorities = { trade: 1, exploration: 2, mining: 3, attack: 4 };

  const RUNS = 5000;
  const start = performance.now();
  for (let i = 0; i < RUNS; i++) {
    AIGoalSystem.generateGoal('bothashans', i, context, priorities);
  }
  const ms = +(performance.now() - start).toFixed(3);
  console.log(`[PERF] AIGoalSystem.generateGoal ×${RUNS}: ${ms}ms (${(ms / RUNS).toFixed(5)}ms each)`);
  report.measurements.push({ label: `generateGoal×${RUNS}`, ms });
}

// ── Orbital mechanics latency ─────────────────────────────────────────────────

function testOrbitalMechanics(): void {
  console.log('\n=== [TEST] Orbital Mechanics Latency ===');

  const G = GRAVITY_CONFIG.GRAVITATIONAL_CONSTANT;
  const PLANETS = 5;
  const RUNS = 60000; // simulate 1000 seconds at 60 FPS

  const planets = Array.from({ length: PLANETS }, (_, i) => ({
    x: Math.cos((i / PLANETS) * Math.PI * 2) * (800 + i * 600),
    y: Math.sin((i / PLANETS) * Math.PI * 2) * (800 + i * 600),
    mass: 50000 * (i + 1),
    radius: 60 + i * 20,
  }));

  let shipX = 500, shipY = 0, shipVx = 0, shipVy = 50;
  const start = performance.now();

  for (let frame = 0; frame < RUNS; frame++) {
    const dt = 1 / 60;
    for (const planet of planets) {
      const dx = planet.x - shipX;
      const dy = planet.y - shipY;
      const distSq = dx * dx + dy * dy;
      const dist = Math.sqrt(distSq);
      const acc = (G * planet.mass) / distSq;
      shipVx += (dx / dist) * acc * dt;
      shipVy += (dy / dist) * acc * dt;
    }
    shipX += shipVx * dt;
    shipY += shipVy * dt;
  }

  const ms = +(performance.now() - start).toFixed(3);
  const perFrame = (ms / RUNS).toFixed(4);
  console.log(`[PERF] Orbital gravity loop (${PLANETS} planets, ${RUNS} frames): ${ms}ms (${perFrame}ms/frame)`);
  console.log(`  Final ship position: (${shipX.toFixed(0)}, ${shipY.toFixed(0)})`);
  report.measurements.push({ label: `orbitalGravity(${PLANETS}planets,${RUNS}frames)`, ms });
  report.summary.gravityLoopMsPerFrame = +perFrame;
}

// ── Memory leak detector ──────────────────────────────────────────────────────

function testMemoryLeak(): void {
  console.log('\n=== [TEST] Memory Leak Check ===');
  snapMem('before-stress');

  // Stress-test object allocation patterns used in the game
  for (let i = 0; i < 10000; i++) {
    DropSystem.rollMiningYield();
    DropSystem.rollShipwreckLoot();
  }

  // Force GC hint (doesn't guarantee GC but encourages it)
  setTimeout(() => {
    snapMem('after-stress');
    const before = report.memSnapshots.find(s => s.label === 'before-stress');
    const after  = report.memSnapshots.find(s => s.label === 'after-stress');
    if (before?.heapUsedMB !== null && after?.heapUsedMB !== null && before && after) {
      const delta = (after.heapUsedMB ?? 0) - (before.heapUsedMB ?? 0);
      const warning = Math.abs(delta) > 10;
      console.log(`[MEM] Heap delta after 20,000 drop rolls: ${delta > 0 ? '+' : ''}${delta?.toFixed(2)} MB${warning ? ' ⚠️ LARGE DELTA' : ' ✓'}`);
      report.summary.memoryDeltaMB = delta;
    }
  }, 500);
}

// ── Print report summary ──────────────────────────────────────────────────────

function printSummary(): void {
  console.log('\n=== PERFORMANCE REPORT SUMMARY ===');

  const slow = report.measurements.filter(m => m.ms > 16.67); // over one frame
  if (slow.length > 0) {
    console.warn('[⚠️] Operations slower than one frame (16.67ms):');
    for (const m of slow) {
      console.warn(`  ${m.label}: ${m.ms}ms`);
    }
  } else {
    console.log('[✓] All operations completed within one frame budget');
  }

  console.log('\n[RESULTS]');
  for (const m of report.measurements) {
    const icon = m.ms < 1 ? '✓' : m.ms < 16.67 ? '⚡' : '⚠️';
    console.log(`  ${icon} ${m.label}: ${m.ms}ms`);
  }

  console.log('\n[MEMORY SNAPSHOTS]');
  for (const snap of report.memSnapshots) {
    if (snap.heapUsedMB !== null) {
      console.log(`  ${snap.label}: ${snap.heapUsedMB} MB`);
    }
  }

  console.log('\n[INPUT LOG] Total events:', report.inputLog.length);
  console.log('[OUTPUT LOG] Total calls:', report.outputLog.length);

  // Make report globally accessible
  (window as unknown as Record<string, unknown>).__perfReport = report;
  console.log('\n[INFO] Full report available at: window.__perfReport');
}

// ── Main entry point ──────────────────────────────────────────────────────────

export async function runPerformanceTests(): Promise<PerfReport> {
  console.log('\n=== TERRESTRIAL GAME — RUNTIME PERFORMANCE TESTS ===\n');
  console.log(`[INFO] Started at: ${new Date().toLocaleTimeString()}`);

  installInputListeners();

  // Sync subsystem tests
  testProceduralGeneration();
  testFactionManager();
  testDropSystem();
  testCraftingSystem();
  testInventorySystem();
  testAIGoalSystem();
  testOrbitalMechanics();
  testMemoryLeak();

  // Frame timing requires rAF — run last
  await measureFrameTiming(2000);

  printSummary();

  return report;
}

// Register globally so it can be called from the browser console
if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).runPerformanceTests = runPerformanceTests;
  console.log('[INFO] Performance tests loaded. Run window.runPerformanceTests() in the console.');
}
