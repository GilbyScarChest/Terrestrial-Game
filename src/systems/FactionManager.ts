import { Faction } from '../types/game';

/**
 * Manages all factions in the game and their relationships with the player
 */
export class FactionManager {
  private static instance: FactionManager;
  private factions: Map<string, Faction> = new Map();

  /**
   * Inter-faction relationships: -1 = hostile, 0 = neutral, 1 = friendly.
   * Key is always the alphabetically sorted pair "factionA:factionB".
   */
  private interFactionRelationships: Map<string, number> = new Map();
  
  private constructor() {
    this.initializeFactions();
  }

  public static getInstance(): FactionManager {
    if (!FactionManager.instance) {
      FactionManager.instance = new FactionManager();
    }
    return FactionManager.instance;
  }

  /**
   * Initialize all factions with their base traits.
   *
   * Ship stats use a 0-10 scale:
   *   speed:   5 = player baseline. Formula: maxSpeed = 75 * rating
   *   shields: 5 = player baseline. Formula: shields = 3 * rating
   *   weapons: 10 = 4 dmg/s. Formula: damage = 2 * (rating / 5)  [dmg/s]
   *   weaponRange: multiplier on base 200 units (1.0 = same as base)
   *   weaponRechargeRate: multiplier on 2000ms (1.0 = same; 2.0 = twice as slow)
   *
   * Source values from NPC_INFO.md are noted in comments for easy adjustment.
   */
  private initializeFactions() {
    // Human faction (player)
    this.addFaction({
      id: 'human',
      name: 'Humans',
      color: '#00FF00',
      relationshipWithPlayer: 100,
      traits: { aggressiveness: 5, tradeFocus: 7, expansionist: 6, technology: 8 },
    });

    // ── Bothashans ──────────────────────────────────────────────────────────────
    // Speed: 0.1x faster | Shields: 25% weaker | Weapons: 1 dmg/s
    // Range: 0.1x smaller | Recharge: same | Spawn: High
    this.addFaction({
      id: 'bothashans',
      name: 'Bothashans',
      color: '#5599FF', // Cool blue — diplomatic
      relationshipWithPlayer: 50,
      homeworld: 'Bothasha',
      economy: 'Agricultural',
      shipStats: {
        weapons: 3,           // 1 dmg/s
        shields: 4,           // 25% weaker than player
        speed: 6,             // 0.1x faster than player
        weaponRange: 0.9,     // 0.1x smaller range
        weaponRechargeRate: 1.0,
      },
      actionPriorities: { trade: 1, exploration: 2, mining: 3, attack: 4 },
      traits: { aggressiveness: 1, tradeFocus: 9, expansionist: 3, technology: 3 },
    });

    // ── Nubians ─────────────────────────────────────────────────────────────────
    // Speed: 0.1x faster | Shields: 50% weaker | Weapons: 1.5 dmg/s
    // Range: same | Recharge: same | Spawn: Medium
    this.addFaction({
      id: 'nubians',
      name: 'Nubians',
      color: '#33CC88', // Teal-green — explorers
      relationshipWithPlayer: 30,
      homeworld: 'Euthaxia',
      economy: 'Technical',
      shipStats: {
        weapons: 4,           // 1.5 dmg/s
        shields: 3,           // 50% weaker than player
        speed: 6,             // 0.1x faster than player
        weaponRange: 1.0,
        weaponRechargeRate: 1.0,
      },
      actionPriorities: { exploration: 1, mining: 2, trade: 3, attack: 4 },
      traits: { aggressiveness: 2, tradeFocus: 5, expansionist: 8, technology: 6 },
    });

    // ── Velyth ──────────────────────────────────────────────────────────────────
    // Speed: 1.4x faster | Shields: 2x stronger | Weapons: 2 dmg/s
    // Range: 0.2x larger | Recharge: same | Spawn: Low
    this.addFaction({
      id: 'velyth',
      name: 'Velyth',
      color: '#CC44AA', // Deep violet — warrior monks
      relationshipWithPlayer: -20,
      homeworld: 'Taria',
      economy: 'Post Scarcity',
      shipStats: {
        weapons: 5,           // 2 dmg/s
        shields: 10,          // 2x stronger than player
        speed: 7,             // 1.4x faster than player
        weaponRange: 1.2,     // 0.2x larger range
        weaponRechargeRate: 1.0,
      },
      actionPriorities: { mining: 1, attack: 2, trade: 3, exploration: 4 },
      traits: { aggressiveness: 7, tradeFocus: 3, expansionist: 4, technology: 10 },
    });

    // ── Karnathi ────────────────────────────────────────────────────────────────
    // Speed: 2x faster | Shields: same | Weapons: 0.8 dmg/s
    // Range: same | Recharge: 0.5x slower | Spawn: High
    this.addFaction({
      id: 'karnathi',
      name: 'Karnathi',
      color: '#FF9900', // Amber — mysterious traders
      relationshipWithPlayer: 40,
      homeworld: 'Aetheci',
      economy: 'Technical',
      shipStats: {
        weapons: 2,           // 0.8 dmg/s
        shields: 5,           // Same as player
        speed: 10,            // 2x faster than player
        weaponRange: 1.0,
        weaponRechargeRate: 2.0, // 0.5x slower recharge
      },
      actionPriorities: { trade: 1, exploration: 2, attack: 3, mining: 4 },
      traits: { aggressiveness: 2, tradeFocus: 9, expansionist: 5, technology: 5 },
    });

    // ── Sythene ─────────────────────────────────────────────────────────────────
    // Speed: 1.4x faster | Shields: 2.5x weaker | Weapons: 4 dmg/s
    // Range: same | Recharge: same | Spawn: Medium
    this.addFaction({
      id: 'sythene',
      name: 'Sythene',
      color: '#FF4400', // Red-orange — aggressive
      relationshipWithPlayer: -50,
      homeworld: 'Rosibah',
      economy: 'Agricultural',
      shipStats: {
        weapons: 10,          // 4 dmg/s — glass cannon
        shields: 2,           // 2.5x weaker than player
        speed: 7,             // 1.4x faster than player
        weaponRange: 1.0,
        weaponRechargeRate: 1.0,
      },
      actionPriorities: { attack: 1, mining: 2, exploration: 3, trade: 4 },
      traits: { aggressiveness: 10, tradeFocus: 1, expansionist: 7, technology: 8 },
    });

    // ── Kryonids ────────────────────────────────────────────────────────────────
    // Speed: 0.5x slower | Shields: 1.5x stronger | Weapons: 0.5 dmg/s
    // Range: same | Recharge: 1.5x faster | Spawn: High
    this.addFaction({
      id: 'kryonids',
      name: 'Kryonids',
      color: '#00BBFF', // Ice blue — miners
      relationshipWithPlayer: 0,
      homeworld: 'Pliass',
      economy: 'Technical',
      shipStats: {
        weapons: 1,           // 0.5 dmg/s
        shields: 8,           // 1.5x stronger than player
        speed: 3,             // 0.5x slower than player
        weaponRange: 1.0,
        weaponRechargeRate: 0.67, // 1.5x faster recharge
      },
      actionPriorities: { mining: 1, trade: 2, exploration: 3, attack: 4 },
      traits: { aggressiveness: 3, tradeFocus: 5, expansionist: 2, technology: 3 },
    });

    // ── Goustaxians ─────────────────────────────────────────────────────────────
    // Speed: 0.7x slower | Shields: 2x stronger | Weapons: 2 dmg/s
    // Range: 1.5x larger | Recharge: 1.2x faster | Spawn: Very Low
    this.addFaction({
      id: 'goustaxians',
      name: 'Goustaxians',
      color: '#FFDD00', // Gold — ancient and wise
      relationshipWithPlayer: 10,
      homeworld: 'Goustax',
      economy: 'Post Scarcity',
      shipStats: {
        weapons: 5,           // 2 dmg/s
        shields: 10,          // 2x stronger than player
        speed: 4,             // 0.7x slower than player
        weaponRange: 1.5,     // 1.5x larger range
        weaponRechargeRate: 0.83, // 1.2x faster recharge
      },
      actionPriorities: { mining: 1, trade: 2, exploration: 3, attack: 4 },
      traits: { aggressiveness: 3, tradeFocus: 7, expansionist: 2, technology: 10 },
    });

    // ── Okaffi ──────────────────────────────────────────────────────────────────
    // Speed: 0.5x slower | Shields: 50% weaker | Weapons: 3 dmg/s
    // Range: same | Recharge: same | Spawn: Medium
    this.addFaction({
      id: 'okaffi',
      name: 'Okaffi',
      color: '#CC2200', // Dark red — warlike nomads
      relationshipWithPlayer: 0,
      homeworld: 'Okaf',
      economy: 'Hunting/Pillaging',
      shipStats: {
        weapons: 8,           // 3 dmg/s
        shields: 3,           // 50% weaker than player
        speed: 3,             // 0.5x slower than player
        weaponRange: 1.0,
        weaponRechargeRate: 1.0,
      },
      actionPriorities: { exploration: 1, attack: 2, trade: 3, mining: 4 },
      traits: { aggressiveness: 8, tradeFocus: 2, expansionist: 7, technology: 6 },
    });

    // ── Vessians ─────────────────────────────────────────────────────────────────
    // Speed: 0.7x slower | Shields: ~20% weaker | Weapons: 3 dmg/s
    // Range: 2x larger | Recharge: same | Spawn: Low
    this.addFaction({
      id: 'vessians',
      name: 'Vessians',
      color: '#88FF44', // Yellow-green — wandering merchants
      relationshipWithPlayer: 20,
      homeworld: 'Vesso',
      economy: 'Market',
      shipStats: {
        weapons: 8,           // 3 dmg/s
        shields: 4,           // ~20% weaker than player
        speed: 4,             // 0.7x slower than player
        weaponRange: 2.0,     // 2x larger range — fire from afar
        weaponRechargeRate: 1.0,
      },
      actionPriorities: { trade: 1, exploration: 2, mining: 3, attack: 4 },
      traits: { aggressiveness: 3, tradeFocus: 10, expansionist: 5, technology: 6 },
    });

    // ── Slee ────────────────────────────────────────────────────────────────────
    // Speed: 0.5x slower | Shields: ~20% weaker | Weapons: 3.5 dmg/s
    // Range: 1.4x larger | Recharge: 1.2x faster | Spawn: Low
    this.addFaction({
      id: 'slee',
      name: 'Slee',
      color: '#442200', // Dark brown — savage hunters
      relationshipWithPlayer: -80,
      homeworld: 'Xoefa',
      economy: 'Scavenging',
      shipStats: {
        weapons: 9,           // 3.5 dmg/s
        shields: 4,           // ~20% weaker than player
        speed: 3,             // 0.5x slower than player
        weaponRange: 1.4,     // 1.4x larger range
        weaponRechargeRate: 0.83, // 1.2x faster recharge
      },
      actionPriorities: { attack: 1, exploration: 2, mining: 3, trade: 4 },
      traits: { aggressiveness: 10, tradeFocus: 1, expansionist: 5, technology: 9 },
    });

    this.initializeInterFactionRelationships();
  }

  private factionPairKey(a: string, b: string): string {
    return [a, b].sort().join(':');
  }

  private initializeInterFactionRelationships() {
    const hostile = (a: string, b: string) =>
      this.interFactionRelationships.set(this.factionPairKey(a, b), -1);
    const friendly = (a: string, b: string) =>
      this.interFactionRelationships.set(this.factionPairKey(a, b), 1);

    // Slee is hostile to all other factions (savage hunters)
    for (const f of ['human','bothashans','nubians','velyth','karnathi','sythene',
                      'kryonids','goustaxians','okaffi','vessians']) {
      hostile('slee', f);
    }

    // Sythene hostilities (aggressive glass cannons)
    for (const f of ['bothashans','nubians','goustaxians','kryonids','karnathi','okaffi','velyth','vessians']) {
      hostile('sythene', f);
    }

    // Okaffi hostilities (warlike nomads — conflict with peacefuls and resource competitors)
    hostile('okaffi', 'bothashans');
    hostile('okaffi', 'goustaxians');
    hostile('okaffi', 'kryonids');

    // Velyth <-> Karnathi (warrior monks distrust mysterious traders)
    hostile('velyth', 'karnathi');

    // Friendly pairs
    friendly('bothashans', 'nubians');    // diplomatic + explorers
    friendly('bothashans', 'goustaxians'); // both peaceful
    friendly('bothashans', 'kryonids');   // agricultural + miners
    friendly('goustaxians', 'nubians');   // wisdom + exploration
    friendly('goustaxians', 'velyth');    // philosophical alignment
    friendly('nubians', 'kryonids');      // explorers map for miners
    friendly('karnathi', 'vessians');     // complementary traders
    friendly('karnathi', 'kryonids');     // traders + miners economic partnership
  }

  private addFaction(faction: Faction) {
    this.factions.set(faction.id, faction);
  }

  public getFaction(id: string): Faction | undefined {
    return this.factions.get(id);
  }

  public getAllFactions(): Faction[] {
    return Array.from(this.factions.values());
  }

  /**
   * Adjust relationship with a faction based on player actions
   */
  public adjustRelationship(factionId: string, amount: number) {
    const faction = this.factions.get(factionId);
    if (faction) {
      faction.relationshipWithPlayer = Math.max(
        -100,
        Math.min(100, faction.relationshipWithPlayer + amount)
      );
      
      console.log(`Relationship with ${faction.name}: ${faction.relationshipWithPlayer}`);
    }
  }

  /**
   * Get relationship status as a string
   */
  public getRelationshipStatus(factionId: string): string {
    const faction = this.factions.get(factionId);
    if (!faction) return 'Unknown';
    
    const rel = faction.relationshipWithPlayer;
    if (rel > 75) return 'Allied';
    if (rel > 25) return 'Friendly';
    if (rel > -25) return 'Neutral';
    if (rel > -75) return 'Hostile';
    return 'Enemy';
  }

  /**
   * Check if a faction will attack the player on sight
   */
  public willAttackOnSight(factionId: string): boolean {
    const faction = this.factions.get(factionId);
    if (!faction) return false;
    
    // Aggressive factions attack if relationship is poor
    return (
      faction.relationshipWithPlayer < -50 ||
      (faction.traits.aggressiveness > 7 && faction.relationshipWithPlayer < 0)
    );
  }

  /**
   * Returns -1 (hostile), 0 (neutral), or 1 (friendly) for a pair of factions.
   * The result is symmetric — order of arguments doesn't matter.
   */
  public getInterFactionRelationship(factionId1: string, factionId2: string): number {
    if (factionId1 === factionId2) return 1;
    return this.interFactionRelationships.get(this.factionPairKey(factionId1, factionId2)) ?? 0;
  }

  public areFactionsHostile(factionId1: string, factionId2: string): boolean {
    return this.getInterFactionRelationship(factionId1, factionId2) === -1;
  }

  public areFactionsFriendly(factionId1: string, factionId2: string): boolean {
    return this.getInterFactionRelationship(factionId1, factionId2) === 1;
  }

  /**
   * Save faction states to localStorage
   */
  public save(): void {
    const data = Array.from(this.factions.values());
    localStorage.setItem('factionData', JSON.stringify(data));
  }

  /**
   * Load faction states from localStorage
   */
  public load(): void {
    const data = localStorage.getItem('factionData');
    if (data) {
      const factions: Faction[] = JSON.parse(data);
      factions.forEach(faction => {
        this.factions.set(faction.id, faction);
      });
    }
  }
}
