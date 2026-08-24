import { NPCGoal } from '../types/game';

/**
 * AI Goal System for procedurally generating and managing NPC goals
 * This is a foundation for future AI implementation
 */
export class AIGoalSystem {
  /**
   * Generate a random goal for an NPC based on faction traits.
   * If actionPriorities is provided (from the Faction definition), goals are
   * weighted by those priorities. Otherwise a context-based default is used.
   *
   * actionPriorities values are 1–4 (1 = most likely).
   * They map to NPCGoal types: attack→hunt, mining→mining,
   * exploration→exploration, trade→trade. "patrol" gets a static low weight.
   */
  public static generateGoal(
    _factionId: string,
    seed: number,
    systemContext: {
      hasGold: boolean;
      hasIron: boolean;
      hasTitanium: boolean;
      hasPlanets: boolean;
    },
    actionPriorities?: { mining: number; trade: number; exploration: number; attack: number }
  ): NPCGoal {
    const random = this.seededRandom(seed);
    let selectedGoal: NPCGoal['type'] = 'patrol';

    if (actionPriorities) {
      // Convert priority rank (1=best → weight 4) to cumulative weights
      const weights: { type: NPCGoal['type']; weight: number }[] = [
        { type: 'hunt',        weight: 5 - actionPriorities.attack },
        { type: 'mining',      weight: 5 - actionPriorities.mining },
        { type: 'exploration', weight: 5 - actionPriorities.exploration },
        { type: 'trade',       weight: 5 - actionPriorities.trade },
        { type: 'patrol',      weight: 1 }, // Always a small fallback chance
      ];

      // Suppress mining if no resources are present
      if (!systemContext.hasGold && !systemContext.hasIron && !systemContext.hasTitanium) {
        weights.find(w => w.type === 'mining')!.weight = 0;
      }

      const total = weights.reduce((sum, w) => sum + w.weight, 0);
      let cursor = random * total;
      for (const entry of weights) {
        cursor -= entry.weight;
        if (cursor <= 0) {
          selectedGoal = entry.type;
          break;
        }
      }
    } else {
      // Fallback: context-based default weighting (original behaviour)
      if (random < 0.4 && (systemContext.hasGold || systemContext.hasIron || systemContext.hasTitanium)) {
        selectedGoal = 'mining';
      } else if (random < 0.6) {
        selectedGoal = 'exploration';
      } else if (random < 0.75) {
        selectedGoal = 'patrol';
      } else if (random < 0.9) {
        selectedGoal = 'trade';
      } else {
        selectedGoal = 'hunt';
      }
    }

    return this.createGoal(selectedGoal, seed, systemContext);
  }

  /**
   * Create a specific goal with target and parameters
   */
  private static createGoal(
    type: NPCGoal['type'],
    seed: number,
    _context: any
  ): NPCGoal {
    let target = '';
    let priority = Math.floor(this.seededRandom(seed + 1) * 10) + 1;
    
    switch (type) {
      case 'mining':
        const resources = ['gold', 'iron', 'titanium'];
        target = resources[Math.floor(this.seededRandom(seed + 2) * resources.length)];
        priority = 7; // Mining is usually high priority
        break;
        
      case 'exploration':
        target = 'uncharted-region';
        priority = 5;
        break;
        
      case 'patrol':
        target = 'system-perimeter';
        priority = 4;
        break;
        
      case 'trade':
        target = 'trade-route';
        priority = 6;
        break;
        
      case 'hunt':
        target = 'hostile-targets';
        priority = 8;
        break;
    }
    
    return {
      type,
      target,
      priority,
      progress: 0,
    };
  }

  /**
   * Update goal progress based on NPC actions
   */
  public static updateGoalProgress(goal: NPCGoal, increment: number): boolean {
    goal.progress = Math.min(100, goal.progress + increment);
    return goal.progress >= 100;
  }

  /**
   * Check if player action conflicts with NPC goal
   */
  public static doesPlayerActionConflict(
    goal: NPCGoal,
    playerAction: {
      type: 'mining' | 'attacking' | 'approaching' | 'trading';
      target?: string;
    }
  ): boolean {
    // Mining conflict
    if (goal.type === 'mining' && playerAction.type === 'mining') {
      return goal.target === playerAction.target;
    }
    
    // Hunt goal - player becomes target if conditions are met
    if (goal.type === 'hunt' && playerAction.type === 'approaching') {
      return true;
    }
    
    // Patrol goal - attacking triggers response
    if (goal.type === 'patrol' && playerAction.type === 'attacking') {
      return true;
    }
    
    return false;
  }

  /**
   * Determine NPC response to player based on goal and relationship
   */
  public static determineNPCResponse(
    goal: NPCGoal,
    relationshipLevel: number,
    playerIsConflicting: boolean
  ): 'ignore' | 'warn' | 'attack' | 'assist' | 'trade' {
    // Allied NPCs assist
    if (relationshipLevel > 75) {
      return 'assist';
    }
    
    // Friendly NPCs trade or ignore
    if (relationshipLevel > 25) {
      return goal.type === 'trade' ? 'trade' : 'ignore';
    }
    
    // Neutral NPCs warn if conflicting
    if (relationshipLevel > -25) {
      return playerIsConflicting ? 'warn' : 'ignore';
    }
    
    // Hostile NPCs attack if conflicting or on hunt goal
    if (relationshipLevel > -75) {
      return playerIsConflicting || goal.type === 'hunt' ? 'attack' : 'warn';
    }
    
    // Enemies always attack
    return 'attack';
  }

  /**
   * Generate descriptive text for a goal
   */
  public static getGoalDescription(goal: NPCGoal): string {
    switch (goal.type) {
      case 'mining':
        return `Mining ${goal.target} from asteroids`;
      case 'exploration':
        return `Exploring the system`;
      case 'patrol':
        return `Patrolling the area`;
      case 'trade':
        return `Looking for trade opportunities`;
      case 'hunt':
        return `Hunting for targets`;
      default:
        return 'Unknown objective';
    }
  }

  /**
   * Seeded random for consistent goal generation
   */
  private static seededRandom(seed: number): number {
    const x = Math.sin(seed) * 10000;
    return x - Math.floor(x);
  }
}
