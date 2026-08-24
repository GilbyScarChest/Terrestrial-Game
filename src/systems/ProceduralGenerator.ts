import { StarSystem, SystemData, Planet, Asteroid, NPCShipData, Nebula, NebulaCloudLayer, Shipwreck, ItemType } from '../types/game';
import { AIGoalSystem } from './AIGoalSystem';
import { FactionManager } from './FactionManager';
import { PlanetCardGenerator } from '../data/PlanetCardGenerator';
import { DropSystem } from './DropSystem';

export class ProceduralGenerator {
  /** Stored when generateGalaxy() runs so system seeds include galaxy-level entropy. */
  private static currentGalaxySeed: number = Date.now();

  private static starNames = [
    'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta',
    'Iota', 'Kappa', 'Lambda', 'Mu', 'Nu', 'Xi', 'Omicron', 'Pi',
    'Rho', 'Sigma', 'Tau', 'Upsilon', 'Phi', 'Chi', 'Psi', 'Omega',
    'Proxima', 'Altair', 'Rigel', 'Betelgeuse', 'Vega', 'Antares',
    'Polaris', 'Sirius', 'Canopus', 'Arcturus', 'Capella', 'Aldebaran',
    'Spica', 'Pollux', 'Fomalhaut', 'Deneb', 'Regulus', 'Adhara'
  ];

  private static starSuffixes = [
    'Prime', 'Centauri', 'Major', 'Minor', 'Secundus', 'Tertius',
    'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'
  ];

  /**
   * Seeded random number generator
   */
  private static seededRandom(seed: number): number {
    const x = Math.sin(seed++) * 10000;
    return x - Math.floor(x);
  }

  /**
   * Generate galaxy with star systems
   */
  static generateGalaxy(numSystems: number = 75, galaxySeed?: number): StarSystem[] {
    // Use provided seed or generate a new random one
    const seed = galaxySeed !== undefined ? galaxySeed : Date.now() + Math.floor(Math.random() * 1000000);
    ProceduralGenerator.currentGalaxySeed = seed;
    console.log(`🌌 Generating galaxy with seed: ${seed}`);
    
    const systems: StarSystem[] = [];
    const mapSize = 4000;
    const minDistance = 200; // Minimum distance between stars to prevent overlap
    
    // Track used names to avoid duplicates
    const usedNames = new Set<string>();
    
    for (let i = 0; i < numSystems; i++) {
      let x: number, y: number;
      let positionAttempts = 0;
      const maxPositionAttempts = 100;
      
      // Keep trying to find a non-overlapping position
      do {
        const angle = this.seededRandom(seed + i * 7 + positionAttempts * 3) * Math.PI * 2;
        const distance = this.seededRandom(seed + i * 13 + positionAttempts * 5) * mapSize * 0.4 + mapSize * 0.1;
        
        // Create spiral galaxy pattern
        const spiralFactor = distance / (mapSize * 0.5);
        const spiralAngle = angle + spiralFactor * Math.PI * 4;
        
        x = Math.cos(spiralAngle) * distance;
        y = Math.sin(spiralAngle) * distance;
        
        positionAttempts++;
      } while (!this.isPositionValid(x, y, systems, minDistance) && positionAttempts < maxPositionAttempts);
      
      // If we couldn't find a valid position after many attempts, use the last generated one
      if (positionAttempts >= maxPositionAttempts) {
        console.warn(`⚠️ Could not find non-overlapping position for star ${i} after ${maxPositionAttempts} attempts`);
      }
      
      const starTypes: StarSystem['type'][] = ['red-dwarf', 'yellow-star', 'blue-giant', 'white-dwarf'];
      const typeIndex = Math.floor(this.seededRandom(seed + i * 19) * starTypes.length);
      
      // Generate unique name
      let name: string;
      let attempts = 0;
      do {
        const nameIndex = Math.floor(this.seededRandom(seed + i * 23 + attempts) * this.starNames.length);
        const suffixIndex = Math.floor(this.seededRandom(seed + i * 29 + attempts) * this.starSuffixes.length);
        name = `${this.starNames[nameIndex]} ${this.starSuffixes[suffixIndex]}`;
        attempts++;
      } while (usedNames.has(name) && attempts < 100);
      
      usedNames.add(name);
      
      systems.push({
        id: `star-${i}`,
        name,
        position: { x, y },
        type: starTypes[typeIndex],
        discovered: i === 0, // First system is discovered
        visited: i === 0, // Player starts at first system
        controllingFactionId: null, // filled in post-loop
        adjacentSystemIds: [],       // filled in post-loop
      });
    }
    
    // ── Phase A: Compute adjacency (5 nearest neighbors per system) ──────────
    const ADJACENCY_COUNT = 5;
    for (let i = 0; i < systems.length; i++) {
      const sys = systems[i];
      const distances = systems
        .filter((_, j) => j !== i)
        .map(s => ({
          id: s.id,
          dist: Math.hypot(s.position.x - sys.position.x, s.position.y - sys.position.y),
        }))
        .sort((a, b) => a.dist - b.dist);
      sys.adjacentSystemIds = distances.slice(0, ADJACENCY_COUNT).map(d => d.id);
    }

    // ── Phase B: Assign controlling factions (seeded, 25% neutral) ───────────
    const NON_HUMAN_FACTIONS = [
      'bothashans', 'nubians', 'velyth', 'karnathi', 'sythene',
      'kryonids', 'goustaxians', 'okaffi', 'vessians', 'slee',
    ];
    for (let i = 0; i < systems.length; i++) {
      if (i === 0) {
        systems[i].controllingFactionId = 'human'; // Player's home system
        continue;
      }
      const roll = this.seededRandom(seed + i * 41 + 99997);
      if (roll < 0.25) {
        systems[i].controllingFactionId = null; // Neutral system
      } else {
        const idx = Math.floor(this.seededRandom(seed + i * 53 + 88881) * NON_HUMAN_FACTIONS.length);
        systems[i].controllingFactionId = NON_HUMAN_FACTIONS[idx];
      }
    }

    return systems;
  }

  /**
   * Check if a position is valid (not too close to existing stars)
   */
  private static isPositionValid(x: number, y: number, existingSystems: StarSystem[], minDistance: number): boolean {
    for (const system of existingSystems) {
      const dx = x - system.position.x;
      const dy = y - system.position.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance < minDistance) {
        return false; // Too close to an existing star
      }
    }
    return true; // Position is valid
  }

  /**
   * Generate system details when player visits
   */
  static generateSystemData(starId: string, _starType: StarSystem['type'], controllingFactionId: string | null = null): SystemData {
    // Combine galaxy seed with star hash so every new galaxy has unique system content
    const seed = (this.hashString(starId) + this.currentGalaxySeed) >>> 0;
    
    // Generate planets
    const numPlanets = Math.floor(this.seededRandom(seed) * 4) + 1; // 1-5 planets
    const planets: Planet[] = [];
    
    for (let i = 0; i < numPlanets; i++) {
      const planetSeed = seed + i * 100;
      const orbitRadius = (800 + i * 600) * 2; // Doubled orbit radius and spacing
      const angle = this.seededRandom(planetSeed) * Math.PI * 2;
      
      const planetTypes: Planet['type'][] = ['rocky', 'gas-giant', 'ice', 'desert'];
      const typeIndex = Math.floor(this.seededRandom(planetSeed + 1) * planetTypes.length);
      const planetType = planetTypes[typeIndex];
      const planetRadius = (this.seededRandom(planetSeed + 2) * 40 + 30) * 2; // Doubled planet size
      
      // Calculate mass based on radius and type
      // Gas giants have 2x mass multiplier, rocky/desert have 1x, ice has 0.8x
      let massMultiplier = 1;
      if (planetType === 'gas-giant') massMultiplier = 2;
      else if (planetType === 'ice') massMultiplier = 0.8;
      
      // Mass is proportional to radius cubed (volume) for more realistic gravity
      const mass = Math.pow(planetRadius / 100, 3) * massMultiplier * 50000;
      
      const planetObj: Planet = {
        id: `${starId}-planet-${i}`,
        name: `Planet ${String.fromCharCode(65 + i)}`, // A, B, C, etc.
        position: {
          x: Math.cos(angle) * orbitRadius,
          y: Math.sin(angle) * orbitRadius,
        },
        radius: planetRadius,
        color: this.getPlanetColor(planetType),
        orbitRadius,
        orbitSpeed: (this.seededRandom(planetSeed + 3) * 0.0003 + 0.0001) * 0.075, // 92.5% slower (50% of previous speed, 7.5% of original)
        type: planetType,
        mass: mass,
      };
      planetObj.cardData = PlanetCardGenerator.generate(planetObj);
      planets.push(planetObj);
    }
    
    // Generate asteroids
    const numAsteroids = Math.floor(this.seededRandom(seed + 1000) * 30) + 20; // 20-50 asteroids
    const asteroids: Asteroid[] = [];
    
    for (let i = 0; i < numAsteroids; i++) {
      const asteroidSeed = seed + 2000 + i;
      // Distribute asteroids across three zones: inner, mid, and deep space
      const zonePick = this.seededRandom(asteroidSeed + 10);
      let distance: number;
      if (zonePick < 0.35) {
        // Inner zone: 400–1800 (near star / inner planets)
        distance = this.seededRandom(asteroidSeed) * 1400 + 400;
      } else if (zonePick < 0.65) {
        // Mid zone: 2000–4000 (asteroid belt region)
        distance = this.seededRandom(asteroidSeed) * 2000 + 2000;
      } else {
        // Deep space: 4500–5700 (scattered far from star, within world bounds ±6000)
        distance = this.seededRandom(asteroidSeed) * 1200 + 4500;
      }
      const angle = this.seededRandom(asteroidSeed + 1) * Math.PI * 2;
      
      // All 7 mineable resource types + empty; weights tuned to match drop table rarity
      const resourceTypes: Asteroid['resourceType'][] = [
        'hydrogen', 'iron', 'copper', 'titanium', 'carbon', 'gold', 'kelesium', 'empty',
      ];
      const resourceWeights = [0.10, 0.10, 0.08, 0.07, 0.07, 0.03, 0.01, 0.54];
      const resourceType = this.weightedRandom(resourceTypes, resourceWeights, asteroidSeed + 2);
      
      asteroids.push({
        id: `${starId}-asteroid-${i}`,
        position: {
          x: Math.cos(angle) * distance,
          y: Math.sin(angle) * distance,
        },
        radius: this.seededRandom(asteroidSeed + 3) * 15 + 10,
        resourceType,
        resourceAmount: resourceType === 'empty' ? 0 : Math.floor(this.seededRandom(asteroidSeed + 4) * 100) + 50,
        health: 6,
        maxHealth: 6,
      });
    }
    
    // Generate NPCs
    const npcs = this.generateNPCs(seed, starId, planets, asteroids, controllingFactionId);

    // Generate nebulas
    const nebulas = this.generateNebulas(seed, starId, planets);

    // Generate shipwrecks
    const shipwrecks = this.generateShipwrecks(seed, starId);

    return {
      seed,
      planets,
      asteroids,
      npcs,
      nebulas,
      shipwrecks,
    };
  }
  
  /**
   * Generate NPC ships for a system.
   *
   * Each faction entry defines:
   *   seedOffset  – unique offset to avoid cross-faction seed collisions
   *   chance      – probability [0,1] that any ships from this faction appear
   *   minShips    – minimum ships if faction does appear
   *   maxShips    – maximum ships if faction does appear
   *
   * Seed layout per faction (seedOffset = S):
   *   seed + S        → should-spawn roll
   *   seed + S + 1    → num-ships roll
   *   seed + S + 100 + i*3 → per-ship position/goal seeds (i = ship index)
   *
   * NOTE: Sythene uses seedOffset 5000 (legacy, matches existing saved games).
   * All other factions start at 6000 in steps of 100.
   */
  private static generateNPCs(seed: number, starId: string, planets: Planet[], asteroids: Asteroid[], controllingFactionId: string | null): NPCShipData[] {
    const npcs: NPCShipData[] = [];

    const systemContext = {
      hasGold:     asteroids.some(a => a.resourceType === 'gold'),
      hasIron:     asteroids.some(a => a.resourceType === 'iron'),
      hasTitanium: asteroids.some(a => a.resourceType === 'titanium'),
      hasRareResource: asteroids.some(a => a.resourceType === 'kelesium' || a.resourceType === 'gold'),
      hasPlanets:  planets.length > 0,
    };

    // ── Faction spawn config ──────────────────────────────────────────────────
    // Adjust chance, minShips, maxShips here to tune how often each faction appears.
    const factionConfigs: Array<{
      id: string;
      seedOffset: number;
      chance: number;
      minShips: number;
      maxShips: number;
    }> = [
      { id: 'sythene',     seedOffset: 5000, chance: 0.30, minShips: 2, maxShips: 3 }, // medium, always in groups
      { id: 'bothashans',  seedOffset: 6000, chance: 0.40, minShips: 1, maxShips: 2 }, // high
      { id: 'nubians',     seedOffset: 6100, chance: 0.25, minShips: 1, maxShips: 2 }, // medium
      { id: 'velyth',      seedOffset: 6200, chance: 0.15, minShips: 1, maxShips: 2 }, // low
      { id: 'karnathi',    seedOffset: 6300, chance: 0.40, minShips: 1, maxShips: 2 }, // high
      { id: 'kryonids',    seedOffset: 6400, chance: 0.40, minShips: 1, maxShips: 3 }, // high, often in groups near asteroids
      { id: 'goustaxians', seedOffset: 6500, chance: 0.05, minShips: 1, maxShips: 1 }, // very low, always alone
      { id: 'okaffi',      seedOffset: 6600, chance: 0.25, minShips: 1, maxShips: 3 }, // medium, war bands
      { id: 'vessians',    seedOffset: 6700, chance: 0.15, minShips: 1, maxShips: 1 }, // low, lone trader
      { id: 'slee',        seedOffset: 6800, chance: 0.15, minShips: 1, maxShips: 2 }, // low but terrifying
    ];

    const factionManager = FactionManager.getInstance();

    const fm = FactionManager.getInstance();

    for (const config of factionConfigs) {
      // Determine effective spawn parameters based on system control
      let effectiveChance = config.chance;
      let effectiveMin    = config.minShips;
      let effectiveMax    = config.maxShips;

      if (controllingFactionId !== null) {
        if (config.id === controllingFactionId) {
          // Controlling faction always spawns in force
          effectiveChance = 1.0;
          effectiveMin    = 3;
          effectiveMax    = 5;
        } else if (fm.areFactionsHostile(controllingFactionId, config.id)) {
          continue; // Hostile factions don't enter this system
        } else if (!fm.areFactionsFriendly(controllingFactionId, config.id)) {
          effectiveChance = config.chance * 0.5; // Neutral factions: half normal chance
        }
        // Friendly factions: unchanged chance (they wander freely)
      }

      const shouldSpawn = this.seededRandom(seed + config.seedOffset) < effectiveChance;
      if (!shouldSpawn) continue;

      const range = effectiveMax - effectiveMin + 1;
      const numShips = Math.floor(this.seededRandom(seed + config.seedOffset + 1) * range) + effectiveMin;

      const faction = factionManager.getFaction(config.id);
      const actionPriorities = faction?.actionPriorities;

      for (let i = 0; i < numShips; i++) {
        const npcSeed = seed + config.seedOffset + 100 + i * 3;

        const distance = this.seededRandom(npcSeed)     * 4500 + 500; // 500–5000 units (full system spread)
        const angle    = this.seededRandom(npcSeed + 1) * Math.PI * 2;
        const position = {
          x: Math.cos(angle) * distance,
          y: Math.sin(angle) * distance,
        };

        const goal = AIGoalSystem.generateGoal(config.id, npcSeed + 2, systemContext, actionPriorities);

        npcs.push({
          id: `${starId}-npc-${config.id}-${i}`,
          factionId: config.id,
          position,
          goal,
        });
      }

      console.log(`🚀 Spawned ${numShips} ${config.id} ship(s) in ${starId}`);
    }

    return npcs;
  }

  /**
   * Generate nebulas for a star system.
   * Deep-space nebulas (outside outermost planet orbit) are common;
   * inner-system nebulas (within planet orbits) are rare.
   */
  private static generateNebulas(seed: number, starId: string, _planets: Planet[]): Nebula[] {
    const nebulas: Nebula[] = [];

    // Palette of vibrant nebula colors
    const nebulaColors = [
      0x9B59FF, // violet
      0xFF6B9B, // rose
      0x59B8FF, // sky blue
      0xFF9B3D, // amber
      0x3DFFA0, // teal
      0xFF3D7F, // magenta
      0x3DB8FF, // azure
      0xFFD700, // gold
      0xC459FF, // purple
      0x59FFCB, // cyan-green
    ];

    // Number of nebulas: 1–3 with decreasing probability
    const nebulaCountRoll = this.seededRandom(seed + 8000);
    const numNebulas = nebulaCountRoll < 0.55 ? 1 : nebulaCountRoll < 0.85 ? 2 : 3;


    for (let i = 0; i < numNebulas; i++) {
      const ns = seed + 8100 + i * 200;

      // 85% deep-space (beyond 2000 units), 15% inner-system
      // Distances are bounded so all nebulas stay within the ±6000 world limits.
      const isDeepSpace = this.seededRandom(ns) < 0.85;

      let distance: number;
      if (isDeepSpace) {
        // Deep space: 2500–5500 units from star
        distance = 2500 + this.seededRandom(ns + 1) * 3000;
      } else {
        // Inner system: 400–2000 units from star
        distance = 400 + this.seededRandom(ns + 1) * 1600;
      }

      const angle = this.seededRandom(ns + 2) * Math.PI * 2;
      const x = Math.cos(angle) * distance;
      const y = Math.sin(angle) * distance;

      // Nebula size: medium 500–1000, large 1000–2200
      const sizeTier = this.seededRandom(ns + 3);
      const baseRadius = sizeTier < 0.5
        ? 500 + this.seededRandom(ns + 4) * 500    // medium
        : 1000 + this.seededRandom(ns + 4) * 1200; // large

      const radiusX = baseRadius * (0.7 + this.seededRandom(ns + 5) * 0.6);
      const radiusY = baseRadius * (0.7 + this.seededRandom(ns + 6) * 0.6);
      const rotation = this.seededRandom(ns + 7) * Math.PI * 2;

      const colorIndex = Math.floor(this.seededRandom(ns + 8) * nebulaColors.length);
      const color = nebulaColors[colorIndex];

      // Build 4–6 overlapping cloud layers for a volumetric look
      const numLayers = 4 + Math.floor(this.seededRandom(ns + 9) * 3);
      const layers: NebulaCloudLayer[] = [];
      for (let l = 0; l < numLayers; l++) {
        const ls = ns + 50 + l * 13;
        layers.push({
          offsetX: (this.seededRandom(ls)     - 0.5) * radiusX * 0.5,
          offsetY: (this.seededRandom(ls + 1) - 0.5) * radiusY * 0.5,
          radiusX: radiusX * (0.4 + this.seededRandom(ls + 2) * 0.7),
          radiusY: radiusY * (0.4 + this.seededRandom(ls + 3) * 0.7),
          rotation: rotation + (this.seededRandom(ls + 4) - 0.5) * 0.8,
          alpha:    0.04 + this.seededRandom(ls + 5) * 0.07,
        });
      }

      nebulas.push({
        id: `${starId}-nebula-${i}`,
        x, y,
        radiusX, radiusY, rotation, color,
        layers,
      });
    }

    return nebulas;
  }

  /**
   * Get planet color based on type
   */
  private static getPlanetColor(type: Planet['type']): number {
    switch (type) {
      case 'rocky': return 0x8B7355;
      case 'gas-giant': return 0xFFA500;
      case 'ice': return 0xADD8E6;
      case 'desert': return 0xDEB887;
      default: return 0x808080;
    }
  }

  /**
   * Weighted random selection
   */
  private static weightedRandom<T>(items: T[], weights: number[], seed: number): T {
    const totalWeight = weights.reduce((sum, w) => sum + w, 0);
    let random = this.seededRandom(seed) * totalWeight;
    
    for (let i = 0; i < items.length; i++) {
      random -= weights[i];
      if (random <= 0) return items[i];
    }
    
    return items[items.length - 1];
  }

  /**
   * Hash string to number for seeding
   */
  private static hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return Math.abs(hash);
  }

  static generateShipwrecks(seed: number, starId: string): Shipwreck[] {
    const shipwrecks: Shipwreck[] = [];
    const wreckSeed = seed + 9000;

    // 1-3 shipwrecks per system
    const numWrecks = Math.floor(this.seededRandom(wreckSeed) * 3) + 1;

    for (let i = 0; i < numWrecks; i++) {
      const ws = wreckSeed + i * 200;
      const distance = this.seededRandom(ws + 1) * 4400 + 600; // 600–5000 units from star
      const angle = this.seededRandom(ws + 2) * Math.PI * 2;
      const rotation = this.seededRandom(ws + 3) * Math.PI * 2;

      // Seed the RNG for this wreck so loot is deterministic per system seed
      let rngOffset = ws + 4;
      const seededRng = () => this.seededRandom(rngOffset++);

      // Use DropSystem with seeded RNG for consistent loot on every system visit
      const drops = DropSystem.rollShipwreckLootSeeded(seededRng);
      const loot: Array<{ type: ItemType; quantity: number }> = drops.map(d => ({
        type: d.id as ItemType,
        quantity: d.quantity,
      }));

      shipwrecks.push({
        id: `${starId}-wreck-${i}`,
        position: {
          x: Math.cos(angle) * distance,
          y: Math.sin(angle) * distance,
        },
        rotation,
        looted: false,
        loot,
      });
    }

    return shipwrecks;
  }
}
