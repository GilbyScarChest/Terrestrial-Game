import Phaser from 'phaser';
import { Ship, BASELINE_SHIP_MOVEMENT, UPGRADED_ENGINE_TUNE } from './Ship';
import { NPCGoal, NPCShipData, Faction, NPCSystemContext } from '../types/game';
import { FactionManager } from '../systems/FactionManager';
import { PlayerShip } from './PlayerShip';
import HexShield from './weapons/HexShield';
import { ShipWeaponSystem, DamageTarget } from './weapons/ShipWeaponSystem';
import { getFactionLoadout } from './weapons/WeaponRegistry';

type BehaviorState = 'patrol' | 'pursue' | 'attack' | 'navigating' | 'idle_at_poi' | 'mining';
type PrimaryBehavior = 'trade' | 'explore' | 'mine' | 'hunt' | 'patrol';

/** A point of interest the NPC is currently heading toward or occupying. */
interface BehaviorTarget {
  x: number;
  y: number;
  id: string;
  type: 'asteroid' | 'planet' | 'nebula' | 'shipwreck' | 'waypoint';
}

export class NPCShip extends Ship {
  public factionId: string;
  public faction: Faction;
  public goal: NPCGoal | null;
  public npcId: string;

  // ── Personality ────────────────────────────────────────────────────────────
  private primaryBehavior: PrimaryBehavior = 'patrol';
  /** High-aggression non-hostile factions approach the player menacingly. */
  private readonly isMenacingFaction: boolean = false;
  /** Hostile-on-sight factions (Sythene, Slee) that prefer isolated ambushes. */
  private readonly isAmbushFaction: boolean = false;

  // ── AI state ───────────────────────────────────────────────────────────────
  private behaviorState: BehaviorState = 'patrol';
  private patrolCenter: { x: number; y: number };
  private patrolAngle: number = 0;
  private patrolRadius: number = 300;
  private isProvoked: boolean = false;
  /** When true, updateAI() is a no-op — used during comms conversations. */
  private isAIPaused: boolean = false;
  /** True if this ship was spawned as a raider from an adjacent hostile system. */
  public isRaider: boolean = false;
  /** The NPC this ship is currently fighting (null = not in NPC-vs-NPC combat). */
  public npcCombatTarget: NPCShip | null = null;
  /** True when this NPC engaged an enemy to help the player fight them. */
  private isAllyAssisting: boolean = false;
  /** NPC IDs this ship has rolled against and decided NOT to engage in neutral systems. */
  private neutralIgnoreSet: Set<string> = new Set();
  /** Cached singleton — avoids repeated static lookups in the hot AI path. */
  private readonly fm: FactionManager = FactionManager.getInstance();
  /** Countdown (ms) before next NPC-vs-NPC scan. Throttles O(N²) scan to ~2Hz. */
  private npcScanCooldown: number = 0;
  /** Countdown (ms) before this NPC may fire another contextual hail at the player. */
  private contextHailCooldown: number = 15000; // 15 s grace on spawn
  /** Minimum standing required for this NPC to spontaneously assist the player. */
  private static readonly ALLY_ASSIST_STANDING = 25;

  // ── Ranging ────────────────────────────────────────────────────────────────
  private detectionRange: number = 800;
  private attackRange: number = 200;

  // ── Behaviour target (POI navigation) ─────────────────────────────────────
  private systemContext: NPCSystemContext | null = null;
  private behaviorTarget: BehaviorTarget | null = null;
  private lastVisitedTargetId: string | null = null;
  /** All asteroid IDs this miner has already visited this session. */
  private visitedAsteroidIds: Set<string> = new Set();
  /** Number of POIs visited (used by explore/trade for mission-complete tracking). */
  private visitedPoiCount: number = 0;
  /** Elapsed time in system (ms) — used by hunt/patrol to decide when to depart. */
  private missionTimer: number = 0;
  /** How many POI visits (explore/trade) or ms (hunt/patrol) before departing. */
  private missionCompleteThreshold: number = 0;
  /** True once this NPC has finished its mission and should be despawned. */
  private _readyToDespawn: boolean = false;
  /** Set before calling destroy() on a peaceful departure to suppress the explosion. */
  private isDeparting: boolean = false;
  /** Timer counting DOWN while the NPC is idle at a POI or mining (ms). */
  private idleTimer: number = 0;
  /** Mining target world position (non-null only during 'mining' state). */
  private miningTargetPos: { x: number; y: number } | null = null;
  /** Floating world-space label showing current behaviour (for testing/debug). */
  private behaviorLabel: Phaser.GameObjects.Text | null = null;
  
  // Weapon system
  private weaponSlots: { weapon: any }[] = [];
  private isFiringWeapon: boolean = false;
  /** Hull at construction time — used to calculate the 33% desperate threshold. */
  private initialHull: number = 100;
  private weaponFiringTime: number = 0;
  private weaponTarget: any = null;
  /** True if this NPC is using its ship02 sprite variant (drives weapon loadout). */
  public isShip02Variant: boolean = false;
  /** Per-faction weapon visuals + damage application. */
  public weaponSystem: ShipWeaponSystem | null = null;
  /** Hex shield bubble for this NPC. */
  public hexShield: HexShield | null = null;
  /** Per-frame countdown before this NPC may fire its secondary weapon again. */
  private secondaryFireCooldown: number = 0;
  /** Cached last-known target position — used to detect fleeing targets. */
  private lastTargetDist: number = 0;

  // ── Cloaking system ───────────────────────────────────────────────────────
  private readonly hasCloakingDevice: boolean;
  public isCloaked: boolean = false;
  private cloakState: 'ready' | 'active' | 'charging' = 'ready';
  private cloakTimer: number = 0;
  private cloakFadeTween: Phaser.Tweens.Tween | null = null;
  private static readonly CLOAK_DURATION = 8000;   // 8 s active
  private static readonly CLOAK_RECHARGE = 20000;  // 20 s recharge
  private static readonly CLOAK_FADE_MS  = 900;    // fade in/out duration
  
  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    factionId: string,
    npcId: string,
    goal: NPCGoal | null = null
  ) {
    // Get faction to determine ship color
    const factionManager = FactionManager.getInstance();
    const faction = factionManager.getFaction(factionId);
    const color = faction ? parseInt(faction.color.replace('#', '0x')) : 0xFF0000;
    
    super(scene, x, y, color);
    
    this.factionId = factionId;
    this.npcId = npcId;
    this.faction = faction!;
    this.goal = goal;
    this.patrolCenter = { x, y };

    // Determine primary behaviour from faction action priorities
    this.primaryBehavior = this.determinePrimaryBehavior(factionManager);

    // High-aggression non-hostile factions stalk the player menacingly
    this.isMenacingFaction =
      (this.faction?.traits.aggressiveness ?? 0) >= 8 &&
      !factionManager.willAttackOnSight(factionId);

    // Hostile-on-sight factions that prefer isolated ambushes (Sythene, Slee)
    this.isAmbushFaction = factionManager.willAttackOnSight(factionId);

    // Factions equipped with cloaking devices
    this.hasCloakingDevice = factionId === 'slee' || factionId === 'okaffi' || factionId === 'goustaxians';

    // Use faction-specific sprite if available
    this.applyFactionSprite();

    // Apply faction-based stats
    this.applyFactionStats();

    // Initialize weapon
    this.initializeWeapons();

    // Floating behavior label (white text with black outline, in world space)
    this.behaviorLabel = scene.add.text(x, y - 40, '', {
      fontSize: '10px',
      color: '#FFFFFF',
      stroke: '#000000',
      strokeThickness: 2,
      align: 'center',
    }).setOrigin(0.5, 1).setDepth(100);

    // Compute how many POI visits (or ms for patrol/hunt) before this NPC departs
    this.missionCompleteThreshold = this.computeMissionThreshold();
  }
  
  private applyFactionSprite() {
    const primaryKey = `${this.factionId}-ship`;
    const variantKey = `${this.factionId}-ship02`;

    // Use alternate skin ~15% of the time if one exists (deterministic per npcId)
    const useVariant =
      this.scene.textures.exists(variantKey) && this.deterministicRandom() < 0.15;
    const spriteKey = useVariant ? variantKey : primaryKey;
    this.isShip02Variant = useVariant;

    if (this.scene.textures.exists(spriteKey)) {
      this.setTexture(spriteKey);
      this.setOrigin(0.5, 0.5);
      // Capital ships render 3× larger than standard ships
      const CAPITAL_SHIP_KEYS = new Set(['slee-ship', 'vessians-ship', 'karnathi-ship02', 'goustaxians-ship']);
      const displaySize = CAPITAL_SHIP_KEYS.has(spriteKey) ? 144 : 48;
      this.setDisplaySize(displaySize, displaySize);
    }
    // Otherwise use the default ship graphic created by parent constructor
  }

  /** Simple deterministic hash of npcId → value in [0, 1) for variant selection. */
  private deterministicRandom(): number {
    let h = 0;
    for (let i = 0; i < this.npcId.length; i++) {
      h = Math.imul(31, h) + this.npcId.charCodeAt(i) | 0;
    }
    return Math.abs(h % 100) / 100;
  }
  
  private applyFactionStats() {
    if (!this.faction.shipStats) return;

    const stats = this.faction.shipStats;

    // Speed: 75 * rating  (rating 5 ≈ player baseline)
    this.maxSpeed   = 75 * stats.speed;
    // Thrust scales with speed; `engineFeelMult` aligns with upgraded player engine tune
    const engineFeelMult = UPGRADED_ENGINE_TUNE.thrustPower / BASELINE_SHIP_MOVEMENT.thrustPower;
    this.thrustPower = 45 * stats.speed * engineFeelMult;
    this.setMaxVelocity(this.maxSpeed);
    this.setDrag(UPGRADED_ENGINE_TUNE.npcDrag);

    // Shields: 3 * rating  (rating 5 ≈ player baseline)
    this.shields = 3 * stats.shields;
    // Hull matches shield scale (shields and hull share the same rating)
    this.hull    = 1.5 * stats.shields;
    this.initialHull = this.hull;

    // Weapon attack range: base 200 units scaled by weaponRange multiplier
    const baseAttackRange = 200;
    this.attackRange    = baseAttackRange * (stats.weaponRange ?? 1.0);
    this.detectionRange = this.attackRange * 4; // Detection is always 4× attack range

    console.log(
      `🤖 ${this.faction.name}: speed=${this.maxSpeed.toFixed(0)} ` +
      `shields=${this.shields.toFixed(0)} hull=${this.hull.toFixed(0)} ` +
      `range=${this.attackRange.toFixed(0)}`
    );
  }
  
  private initializeWeapons() {
    if (!this.faction.shipStats) return;

    const stats = this.faction.shipStats;

    // Damage formula: baseDamage * (rating / 5) — keeps the legacy slot around
    // so existing UI/recharge bars continue to read from it.
    const baseDamage = 2;
    const damage = baseDamage * (stats.weapons / 5);

    // Recharge: base 2000 ms, scaled by weaponRechargeRate (higher = slower)
    const baseRecharge = 2000;
    const rechargeDuration = baseRecharge * (stats.weaponRechargeRate ?? 1.0);

    this.weaponSlots.push({
      weapon: {
        name: 'Laser Cannon',
        type: 'laser',
        damage,
        volleyDuration: 1500,        // 1.5 s volley
        rechargeDuration,
        currentRecharge: rechargeDuration, // Start fully charged
      },
    });

    // ── New weapon + shield effects ──────────────────────────────────────────
    // Look up the faction's assigned weapon loadout (primary + optional secondary)
    // and instantiate the weapon classes via ShipWeaponSystem. Damage is scaled
    // by faction weapons rating so balance matches the legacy model.
    const loadout = getFactionLoadout(this.factionId, this.isShip02Variant);
    if (loadout) {
      const damageMult = stats.weapons / 5;
      const rangeMult  = stats.weaponRange ?? 1.0;
      const cdMult     = stats.weaponRechargeRate ?? 1.0;

      this.weaponSystem = new ShipWeaponSystem(this.scene, this);
      this.weaponSystem.setPrimary({
        type: loadout.primary,
        damageMultiplier:  damageMult,
        rangeMultiplier:   rangeMult,
        cooldownMultiplier: cdMult,
      });
      if (loadout.secondary) {
        this.weaponSystem.setSecondary({
          type: loadout.secondary,
          damageMultiplier:  damageMult,
          rangeMultiplier:   rangeMult,
          cooldownMultiplier: cdMult,
        });
      }

      // Override effective AI attack range with the primary weapon's own range
      // (scripts bring their own notion of engagement range — e.g. RicochetBolt 600).
      this.attackRange    = this.weaponSystem.primary?.range ?? this.attackRange;
      this.detectionRange = this.attackRange * 4;
    }

    // Hex shield — sized to the ship's visual
    const w: any = this as any;
    const displayW = w.displayWidth ?? 48;
    const shieldR = Math.max(32, Math.min(90, displayW * 0.55));
    this.hexShield = new HexShield(this.scene, this, {
      shieldRadius: shieldR,
    });
    // NPCs spawn with shields already up — suppress the "power on" pulse so
    // every NPC doesn't light up the second it enters the scene.
    (this.hexShield as any)._lastActive = true;
  }

  /**
   * Ship-side hook called by the ShipWeaponSystem for damage events.
   * Normalises the call to the existing takeDamage pipeline.
   */
  public applyIncomingDamage(amount: number, sourceX?: number, sourceY?: number): void {
    const hadShields = this.shields > 0;
    this.takeDamage(amount);
    if (hadShields) {
      this.hexShield?.hit(sourceX ?? this.x, sourceY ?? this.y);
    }
  }
  
  // ── Context & personality setup ────────────────────────────────────────────

  /** Called by StarSystemScene after spawning to give the NPC world awareness. */
  public setSystemContext(ctx: NPCSystemContext) {
    this.systemContext = ctx;
    // Kick off behaviour immediately
    this.pickNextTarget();
  }

  /**
   * Derive the NPC's primary peacetime activity from faction action priorities.
   * Hostile factions always return 'hunt' (combat is handled elsewhere).
   */
  private determinePrimaryBehavior(fm: FactionManager): PrimaryBehavior {
    if (fm.willAttackOnSight(this.factionId)) return 'hunt';

    const p = this.faction?.actionPriorities;
    if (!p) return 'patrol';

    // Sort priorities ascending (1 = most likely), skip 'attack' for non-hostile
    const ranked: Array<{ type: PrimaryBehavior; rank: number }> = [
      { type: 'mine',    rank: p.mining      },
      { type: 'explore', rank: p.exploration },
      { type: 'trade',   rank: p.trade       },
      { type: 'patrol',  rank: p.attack + 10 }, // attack priority → patrol for non-hostile
    ];
    ranked.sort((a, b) => a.rank - b.rank);
    return ranked[0].type;
  }

  /** How many POI visits (explore/trade) or ms elapsed (hunt/patrol) before departing. */
  private computeMissionThreshold(): number {
    const h = this.deterministicRandom();
    switch (this.primaryBehavior) {
      case 'mine':    return 0;                          // governed by visitedAsteroidIds exhaustion
      case 'explore': return 4 + Math.floor(h * 3);     // visit 4–6 POIs then depart
      case 'trade':   return 3 + Math.floor(h * 2);     // visit 3–4 planets then depart
      case 'hunt':    return 300000 + h * 120000;        // 5–7 min of hunting
      default:        return 240000 + h * 120000;        // 4–6 min of patrol
    }
  }

  /**
   * Count NPC ships that are not this ship and not this faction within [range].
   * Used by ambush factions to detect whether an area is too crowded to attack.
   */
  private countNearbyForeignShips(range: number): number {
    const ships = this.systemContext?.otherShips;
    if (!ships) return 0;
    let count = 0;
    for (const s of ships) {
      if (s.isCloaked) continue; // Cloaked ships are undetectable
      if (s.npcId !== this.npcId &&
          s.factionId !== this.factionId &&
          Math.hypot(s.x - this.x, s.y - this.y) < range) {
        count++;
      }
    }
    return count;
  }

  // ── Target selection ───────────────────────────────────────────────────────

  /** Release the current claim and choose the next destination. */
  private pickNextTarget() {
    this.releaseCurrentTarget();

    if (!this.systemContext) {
      this.behaviorState = 'patrol';
      return;
    }

    switch (this.primaryBehavior) {
      case 'mine':    this.pickMiningTarget();   break;
      case 'explore': this.pickExploreTarget();  break;
      case 'trade':   this.pickTradeTarget();    break;
      default:        this.pickWaypointTarget(); break;
    }
  }

  private pickMiningTarget() {
    const ctx = this.systemContext!;
    const available = ctx.asteroids.filter(a =>
      !this.visitedAsteroidIds.has(a.id) &&
      (!ctx.claimedTargets.has(a.id) || ctx.claimedTargets.get(a.id) === this.npcId)
    );
    if (available.length === 0) {
      // All asteroids visited — mission complete, depart the system
      this._readyToDespawn = true;
      this.pickWaypointTarget();
      return;
    }

    // Prefer nearest unclaimed asteroid
    const target = available.reduce((best, a) => {
      const dBest = Math.hypot(best.position.x - this.x, best.position.y - this.y);
      const dA    = Math.hypot(a.position.x    - this.x, a.position.y    - this.y);
      return dA < dBest ? a : best;
    });
    this.claimAndNavigateTo({ id: target.id, x: target.position.x, y: target.position.y, type: 'asteroid' });
  }

  private pickExploreTarget() {
    const ctx = this.systemContext!;
    const pois: BehaviorTarget[] = [
      ...ctx.planets.map(p   => ({ id: p.id, x: p.position.x, y: p.position.y, type: 'planet'   as const })),
      ...ctx.asteroids.map(a => ({ id: a.id, x: a.position.x, y: a.position.y, type: 'asteroid' as const })),
      ...ctx.nebulas.map(n   => ({ id: n.id, x: n.x,          y: n.y,          type: 'nebula'   as const })),
      ...ctx.shipwrecks.map(s=> ({ id: s.id, x: s.position.x, y: s.position.y, type: 'shipwreck'as const })),
    ];
    const available = pois.filter(p =>
      p.id !== this.lastVisitedTargetId &&
      (!ctx.claimedTargets.has(p.id) || ctx.claimedTargets.get(p.id) === this.npcId)
    );
    const pool = available.length > 0 ? available : pois;
    if (pool.length === 0) { this.pickWaypointTarget(); return; }

    // Explorers pick randomly so they spread out
    const target = pool[Math.floor(Math.random() * pool.length)];
    this.claimAndNavigateTo(target);
  }

  private pickTradeTarget() {
    const ctx = this.systemContext!;
    if (ctx.planets.length === 0) { this.pickWaypointTarget(); return; }

    // Pick a different planet to "visit" (orbit ring stop)
    const candidates = ctx.planets.filter(p =>
      p.id !== this.lastVisitedTargetId &&
      (!ctx.claimedTargets.has(p.id) || ctx.claimedTargets.get(p.id) === this.npcId)
    );
    const planet = (candidates.length > 0 ? candidates : ctx.planets)[
      Math.floor(Math.random() * (candidates.length > 0 ? candidates.length : ctx.planets.length))
    ];
    // Navigate to a random point on the planet's orbit ring
    const angle = Math.random() * Math.PI * 2;
    const tx = Math.cos(angle) * planet.orbitRadius;
    const ty = Math.sin(angle) * planet.orbitRadius;
    this.claimAndNavigateTo({ id: planet.id, x: tx, y: ty, type: 'planet' });
  }

  private pickWaypointTarget() {
    // Ambush factions generate several candidates and pick the most isolated one.
    // They avoid areas where more than 2 non-allied ships are already present.
    const CROWD_CHECK_RANGE = 900;
    const CROWD_LIMIT       = 2;
    const attempts          = this.isAmbushFaction ? 6 : 1;

    let bestX = 0, bestY = 0, bestCount = Infinity;
    for (let i = 0; i < attempts; i++) {
      const angle    = Math.random() * Math.PI * 2;
      const distance = 600 + Math.random() * 3000;
      const tx = Math.cos(angle) * distance;
      const ty = Math.sin(angle) * distance;

      let foreignCount = 0;
      if (this.isAmbushFaction && this.systemContext?.otherShips) {
        for (const s of this.systemContext.otherShips) {
          if (s.factionId !== this.factionId &&
              Math.hypot(s.x - tx, s.y - ty) < CROWD_CHECK_RANGE) {
            foreignCount++;
          }
        }
      }

      // Prefer emptier spots; stop early if below the crowd limit
      if (foreignCount < bestCount) {
        bestCount = foreignCount;
        bestX = tx;
        bestY = ty;
        if (bestCount <= CROWD_LIMIT) break;
      }
    }

    this.behaviorTarget = { id: `wp-${Math.floor(bestX)}-${Math.floor(bestY)}`, x: bestX, y: bestY, type: 'waypoint' };
    this.behaviorState  = 'navigating';
  }

  private claimAndNavigateTo(target: BehaviorTarget) {
    this.systemContext!.claimedTargets.set(target.id, this.npcId);
    this.behaviorTarget = target;
    this.behaviorState  = 'navigating';
  }

  private releaseCurrentTarget() {
    if (this.behaviorTarget && this.systemContext) {
      const owner = this.systemContext.claimedTargets.get(this.behaviorTarget.id);
      if (owner === this.npcId) {
        this.systemContext.claimedTargets.delete(this.behaviorTarget.id);
      }
    }
    this.miningTargetPos = null;
    this.behaviorTarget  = null;
  }

  // ── Idle duration helpers ──────────────────────────────────────────────────

  /** Returns idle time in ms, using a deterministic hash of npcId for variety. */
  private getIdleDuration(type: BehaviorTarget['type']): number {
    const h = this.deterministicRandom(); // 0–1
    switch (type) {
      case 'asteroid': return 10000 + h * 10000; // 10–20 s mining
      case 'planet':   return 4000 + h * 4000;  // 4–8 s trade stop
      case 'waypoint': return 1000 + h * 2000;  // 1–3 s brief pause
      default:         return 3000 + h * 3000;  // 3–6 s observe
    }
  }

  // ── Behaviour state executors ──────────────────────────────────────────────

  private executeNavigating(delta: number) {
    if (!this.behaviorTarget) { this.pickNextTarget(); return; }

    const arrivalThreshold = this.behaviorTarget.type === 'asteroid' ? 80 : 130;
    const dx = this.behaviorTarget.x - this.x;
    const dy = this.behaviorTarget.y - this.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= arrivalThreshold) {
      // Arrived — transition to appropriate dwell state
      this.lastVisitedTargetId = this.behaviorTarget.id;

      // Track visited asteroids so miners never revisit them
      if (this.behaviorTarget.type === 'asteroid') {
        this.visitedAsteroidIds.add(this.behaviorTarget.id);
      }

      // Count POI arrivals for explore/trade mission completion
      if (this.primaryBehavior === 'explore' || this.primaryBehavior === 'trade') {
        this.visitedPoiCount++;
        if (this.visitedPoiCount >= this.missionCompleteThreshold) {
          this._readyToDespawn = true;
        }
      }

      this.idleTimer = this.getIdleDuration(this.behaviorTarget.type);

      if (this.behaviorTarget.type === 'asteroid' && this.primaryBehavior === 'mine') {
        this.miningTargetPos = { x: this.behaviorTarget.x, y: this.behaviorTarget.y };
        this.behaviorState   = 'mining';
      } else {
        this.behaviorState = 'idle_at_poi';
      }
      // Stop moving — clear both velocity and acceleration (autopilot uses velocity)
      this.setVelocity(0, 0);
      this.setAcceleration(0, 0);
    } else {
      this.autopilotToPoint(this.behaviorTarget.x, this.behaviorTarget.y, 0.7, delta);
    }
  }

  private executeIdleAtPOI(delta: number) {
    this.idleTimer -= delta;
    this.setVelocity(0, 0);
    this.setAcceleration(0, 0);
    if (this.idleTimer <= 0) this.pickNextTarget();
  }

  private executeMining(delta: number) {
    this.idleTimer -= delta;
    this.setVelocity(0, 0);
    this.setAcceleration(0, 0);
    if (this.idleTimer <= 0) this.pickNextTarget();
  }

  private executeMenacing(playerShip: PlayerShip, delta: number) {
    const dx   = playerShip.x - this.x;
    const dy   = playerShip.y - this.y;
    const dist = Math.hypot(dx, dy);

    const STOP_DIST = 400; // stay this far away
    if (dist > STOP_DIST) {
      this.autopilotToPoint(playerShip.x, playerShip.y, 0.7, delta);
    } else {
      // Hold position and face player — direct rotation, no angular momentum
      this.setVelocity(0, 0);
      this.setAcceleration(0, 0);
      this.setAngularVelocity(0);
      const targetAngle = Math.atan2(dy, dx) + Math.PI / 2;
      const angleDiff = Phaser.Math.Angle.Wrap(targetAngle - this.rotation);
      const maxRotStep = 0.003 * delta;
      this.rotation += Math.abs(angleDiff) > maxRotStep
        ? Math.sign(angleDiff) * maxRotStep
        : angleDiff;
    }
  }

  // ── Behaviour label ────────────────────────────────────────────────────────

  private getBehaviorLabelText(): string {
    switch (this.behaviorState) {
      case 'attack':  return this.npcCombatTarget ? `VS [${this.npcCombatTarget.factionId}]` : 'ATTACKING!';
      case 'pursue':  return this.npcCombatTarget ? `CHASING [${this.npcCombatTarget.factionId}]` : 'Pursuing target...';
      case 'mining':  return 'Mining...';
      case 'navigating':
        switch (this.primaryBehavior) {
          case 'mine':    return 'Searching for resources...';
          case 'explore': return 'Exploring...';
          case 'trade':   return 'On trade route...';
          case 'hunt':    return 'Hunting...';
          default:        return 'On patrol...';
        }
      case 'idle_at_poi': {
        const targetType = this.behaviorTarget?.type;
        if (this.primaryBehavior === 'explore') {
          if (targetType === 'planet')    return 'Cataloging...';
          if (targetType === 'nebula')    return 'Scanning nebula...';
          if (targetType === 'shipwreck') return 'Investigating wreck...';
          return 'Scanning...';
        }
        if (this.primaryBehavior === 'trade') return 'Trading...';
        return 'Observing...';
      }
      default:
        return 'Patrolling...';
    }
  }

  private updateBehaviorLabel() {
    if (!this.behaviorLabel) return;
    this.behaviorLabel.setPosition(this.x, this.y - 40);
    this.behaviorLabel.setText(this.getBehaviorLabelText());
  }

  // ── Public queries (used by StarSystemScene) ───────────────────────────────

  public isCurrentlyMining(): boolean {
    return this.behaviorState === 'mining' && this.miningTargetPos !== null;
  }

  public getMiningTarget(): { x: number; y: number } | null {
    return this.miningTargetPos;
  }

  /** Force this NPC into combat stance — used when the player poaches their asteroid. */
  public provoke(): void {
    this.isProvoked = true;
  }

  /**
   * True when this NPC has completed its mission and should be removed from the system.
   * Never returns true while in active combat so fighters aren't yanked mid-battle.
   */
  public readyToDespawn(): boolean {
    if (this.behaviorState === 'attack' || this.behaviorState === 'pursue') return false;
    return this._readyToDespawn;
  }

  /**
   * Peacefully remove this NPC: release any claimed POI and suppress the destruction
   * explosion so the scene can clean up and schedule a respawn instead.
   */
  public despawn(): void {
    this.isDeparting = true;
    // Release claimed POI so other NPCs can use it
    if (this.behaviorTarget && this.systemContext) {
      const owner = this.systemContext.claimedTargets.get(this.behaviorTarget.id);
      if (owner === this.npcId) {
        this.systemContext.claimedTargets.delete(this.behaviorTarget.id);
      }
    }
    // Explicitly destroy the behavior label here — onDestroyed() is only triggered
    // by takeDamage() (hull → 0), not by Phaser's destroy(), so we must clean up manually.
    this.behaviorLabel?.destroy();
    this.behaviorLabel = null;
  }

  // ── Comms / conversation control ────────────────────────────────────────────

  /** Freeze AI so the NPC holds position during a comms conversation. */
  public pauseAI(): void {
    this.isAIPaused = true;
    // Cancel active weapon fire immediately — an NPC in a Hail must not deal damage.
    if (this.isFiringWeapon) {
      const weapon = this.weaponSlots[0]?.weapon;
      if (weapon) weapon.currentRecharge = 0;
      this.isFiringWeapon = false;
      this.weaponTarget = null;
      this.weaponFiringTime = 0;
    }
  }

  /** Restore normal AI after a comms conversation ends. */
  public resumeAI(): void {
    this.isAIPaused = false;
  }

  /**
   * Returns true when this NPC has lost all shields and hull has dropped to
   * 33% or below — the threshold at which most factions will accept a Hail
   * regardless of standing.
   */
  public isDesperatelyDamaged(): boolean {
    return this.shields <= 0 && this.hull <= this.initialHull * 0.33;
  }

  /**
   * Grant a cease fire: clear provoked state and return to peacetime patrol.
   * Called by CommsManager when the player's combat explanation succeeds.
   */
  public grantCeasefire(): void {
    this.isProvoked = false;
    this.behaviorState = 'patrol';
    this.npcCombatTarget = null;
    this.isAllyAssisting = false;
    this.weaponTarget = null;
    this.isFiringWeapon = false;
    const weapon = this.weaponSlots[0]?.weapon;
    if (weapon) weapon.currentRecharge = 0;
  }

  /**
   * Move toward a world-space point at 60% top speed using smooth autopilot.
   * Intended for use by CommsManager while AI is paused — updateAI() won't
   * override the velocity because it returns early when isAIPaused is true.
   */
  public flyToward(targetX: number, targetY: number, delta: number): void {
    this.autopilotToPoint(targetX, targetY, 0.6, delta);
  }

  /** Mark this ship as a raider — it will treat controlling-faction NPCs as hostile. */
  public setRaiderMode(val: boolean): void {
    this.isRaider = val;
  }

  /** Find the nearest NPC this ship should fight, based on inter-faction relationships. */
  private findNearestHostileNPC(): NPCShip | null {
    const ships = this.systemContext?.otherShips;
    const controlling = this.systemContext?.controllingFactionId ?? null;
    if (!ships) return null;

    const fm = this.fm;
    let nearestDist = this.detectionRange;
    let nearest: NPCShip | null = null;

    for (const ref of ships) {
      if (ref.npcId === this.npcId) continue;
      if (this.neutralIgnoreSet.has(ref.npcId)) continue;
      if (ref.isCloaked) continue; // Cannot detect cloaked ships

      let shouldFight = false;
      if (this.isRaider) {
        // Raiders target the controlling faction's ships
        if (controlling && ref.factionId === controlling) shouldFight = true;
      } else {
        // Standard NPCs fight based on inter-faction relationships
        if (fm.areFactionsHostile(this.factionId, ref.factionId)) shouldFight = true;
        // Also engage raiders from hostile factions entering this system
        if (ref.isRaider && fm.areFactionsHostile(this.factionId, ref.factionId)) shouldFight = true;
      }

      if (!shouldFight) continue;

      const dist = Math.hypot(ref.x - this.x, ref.y - this.y);
      if (dist < nearestDist) {
        // Cast back to NPCShip — otherShips is always the live npcShips array
        nearestDist = dist;
        nearest = ref as unknown as NPCShip;
      }
    }
    return nearest;
  }

  /**
   * Find an enemy NPC that is actively threatening the player and is also
   * hostile to this NPC's faction — used for ally-assist detection.
   *
   * Returns the nearest qualifying target within detection range, or null.
   */
  private findAllyAssistTarget(playerShip: PlayerShip): NPCShip | null {
    const ships = this.systemContext?.otherShips;
    if (!ships) return null;

    const fm = this.fm;
    // Only consider enemies that are within range of the player (i.e. posing a threat)
    const PLAYER_THREAT_RADIUS = 800;

    let nearest: NPCShip | null = null;
    let nearestDist = this.detectionRange;

    for (const ref of ships) {
      if (ref.npcId === this.npcId) continue;
      if (ref.isCloaked) continue; // Cannot detect cloaked ships
      // Must be hostile to both this faction and the player
      if (!fm.areFactionsHostile(this.factionId, ref.factionId)) continue;
      if (!fm.willAttackOnSight(ref.factionId)) continue;
      // Must be near the player and threatening them (attack or pursue state)
      const state = ref.getBehaviorState();
      if (state !== 'attack' && state !== 'pursue') continue;
      const distToPlayer = Math.hypot(ref.x - playerShip.x, ref.y - playerShip.y);
      if (distToPlayer > PLAYER_THREAT_RADIUS) continue;
      // Must be within this NPC's detection range
      const distToRef = Math.hypot(ref.x - this.x, ref.y - this.y);
      if (distToRef < nearestDist) {
        nearestDist = distToRef;
        nearest = ref as unknown as NPCShip;
      }
    }
    return nearest;
  }

  /**
   * Check whether this NPC should fire an unsolicited contextual hail at the
   * player. Called during peacetime at 2-second intervals.
   *
   * Conditions checked:
   *  1. Player has weapons or shields active without a nearby hostile threat.
   *  2. Kryonid miner: player is hovering over their claimed asteroid.
   */
  private checkContextHail(playerShip: PlayerShip, distToPlayer: number): void {
    const fm = this.fm;

    // ── Weapons / shields active without a nearby threat ──────────────────
    if (playerShip.weaponsActive || playerShip.shieldsActive) {
      // Make sure there actually IS no hostile ship nearby — if there is,
      // the player's caution is reasonable and we leave them alone.
      const ships = this.systemContext?.otherShips ?? [];
      const nearbyThreat = ships.some(s =>
        s.npcId !== this.npcId &&
        fm.willAttackOnSight(s.factionId) &&
        Math.hypot(s.x - playerShip.x, s.y - playerShip.y) < 700
      );

      if (!nearbyThreat) {
        const what =
          playerShip.weaponsActive && playerShip.shieldsActive ? 'weapons and shields' :
          playerShip.weaponsActive ? 'weapons' : 'shields';

        const messages = [
          `Captain, there's no need for your ${what} here. Please stand down — you're among friends.`,
          `We've noticed your ${what} are active. There's no threat nearby. Is everything alright?`,
          `Why do you have your ${what} active out here? Lower them — this is peaceful space.`,
        ];
        const message = messages[Math.floor(Math.random() * messages.length)];
        this.scene.events.emit('npc-context-hail', {
          npc: this,
          message,
          tone: 'warning',
        });
        // Long cooldown — don't spam the same warning
        this.contextHailCooldown = 90000;
        return;
      }
    }

    // ── Kryonid mining territory warning ──────────────────────────────────
    if (
      this.factionId === 'kryonids' &&
      this.behaviorState === 'mining' &&
      this.miningTargetPos !== null
    ) {
      const playerNearMine =
        Math.hypot(playerShip.x - this.miningTargetPos.x, playerShip.y - this.miningTargetPos.y) < 250;

      if (playerNearMine && distToPlayer < 500) {
        const messages = [
          `Back away from our asteroid! This claim is Kryonid territory. Leave now or face the consequences.`,
          `Stay clear of our mining operation, outsider. That asteroid is ours — move along.`,
          `You're hovering over our claim. Get away from our asteroid or we will be forced to defend it.`,
        ];
        const message = messages[Math.floor(Math.random() * messages.length)];
        this.scene.events.emit('npc-context-hail', {
          npc: this,
          message,
          tone: 'warning',
        });
        // Moderate cooldown — they'll warn again if player lingers
        this.contextHailCooldown = 45000;
        return;
      }
    }

    // No condition triggered — check again in a few seconds
    this.contextHailCooldown = 4000;
  }

  /**
   * Update AI behavior.
   *
   * Hostile-on-sight factions (Sythene, Slee) always pursue and attack.
   * All other factions patrol peacefully and only fight back if hit by the player
   * (isProvoked = true, set via takeDamage override).
   */
  public updateAI(delta: number, playerShip: PlayerShip) {
    // During a comms conversation the NPC should hold position.
    if (this.isAIPaused) {
      this.setVelocity(0, 0);
      this.setAcceleration(0, 0);
      return;
    }

    const dx   = playerShip.x - this.x;
    const dy   = playerShip.y - this.y;
    const dist = Math.hypot(dx, dy);

    // Update cloaking device timers and evaluate faction-specific cloak triggers
    this.updateCloakSystem(delta, playerShip);

    // While cloaked: suppress all combat AI and weapons; allow faction movement
    if (this.isCloaked) {
      if (this.isFiringWeapon) this.cancelFiring();

      if (this.factionId === 'okaffi') {
        // Okaffi stalks the player while cloaked for a surprise strike
        this.executePursue(playerShip);
      } else if (this.factionId === 'goustaxians') {
        // Goustaxians flee away from the player while cloaked
        if (dist > 0) {
          const fleeX = this.x + ((this.x - playerShip.x) / dist) * 500;
          const fleeY = this.y + ((this.y - playerShip.y) / dist) * 500;
          this.autopilotToPoint(fleeX, fleeY, 0.7, delta);
        }
      } else {
        // Slee: hold position or continue navigating — waiting for prey to come to them
        if (this.behaviorState === 'navigating') this.executeNavigating(delta);
        else this.executePatrol(delta);
      }

      this.updateWeapons(delta); // Keep recharge ticking
      return;
    }

    // Menacing factions (e.g. Okaffi) interpret drawn weapons as a hostile act.
    // Check before isHostile so the attack begins on this frame, not the next.
    if (this.isMenacingFaction && !this.isProvoked && dist < 1200 && playerShip.weaponsActive) {
      this.isProvoked = true;
    }

    const fm       = this.fm;
    const isHostile = fm.willAttackOnSight(this.factionId) || this.isProvoked;

    // ── 1. Hostile override (combat) ───────────────────────────────────────
    if (isHostile) {
      // Ambush factions (Sythene, Slee) won't initiate attacks near non-allied NPCs.
      // If provoked (player shot first) they fight back regardless of witnesses.
      const AMBUSH_INHIBIT_RANGE = 900;
      const isInhibited = this.isAmbushFaction && !this.isProvoked &&
                          this.countNearbyForeignShips(AMBUSH_INHIBIT_RANGE) > 0;

      if (!isInhibited) {
        if (dist <= this.attackRange) {
          this.behaviorState = 'attack';
        } else if (dist <= this.detectionRange) {
          this.behaviorState = 'pursue';
        } else if (this.behaviorState === 'pursue' || this.behaviorState === 'attack') {
          // Lost the player — start roaming
          if (this.systemContext) this.pickNextTarget();
          else this.behaviorState = 'patrol';
        }

        // Bootstrap: hunter is idle with no roaming destination — pick one
        if (this.behaviorState !== 'attack' && this.behaviorState !== 'pursue' &&
            this.behaviorState !== 'navigating' && this.systemContext) {
          this.pickNextTarget();
        }

        switch (this.behaviorState) {
          case 'attack':      this.executeAttack(playerShip);    break;
          case 'pursue':      this.executePursue(playerShip);    break;
          case 'navigating':  this.executeNavigating(delta);     break;
          case 'idle_at_poi': this.executeIdleAtPOI(delta);      break;
          default:            this.executePatrol(delta);         break;
        }
        this.updateWeapons(delta);
        this.updateBehaviorLabel();
        return;
      }

      // Inhibited — disengage if currently in combat and fall through to peacetime
      if (this.behaviorState === 'attack' || this.behaviorState === 'pursue') {
        if (this.systemContext) this.pickNextTarget();
        else this.behaviorState = 'patrol';
      }
    }

    // ── 1.5  NPC-vs-NPC combat + ally assist ───────────────────────────────
    // Clear stale combat target if it was destroyed
    if (this.npcCombatTarget && !this.npcCombatTarget.active) {
      if (this.isAllyAssisting) {
        // We killed an enemy while assisting the player — notify the scene
        this.isAllyAssisting = false;
        this.scene.events.emit('ally-assist-complete', this);
      }
      this.npcCombatTarget = null;
    }

    if (this.behaviorState !== 'attack' && this.behaviorState !== 'pursue') {
      // Throttle: scan for hostile NPCs at ~2Hz instead of 60Hz (97% reduction)
      this.npcScanCooldown -= delta;
      let hostileNPC: NPCShip | null = null;
      let pendingAllyAssist = false;
      if (this.npcScanCooldown <= 0) {
        this.npcScanCooldown = 500;
        hostileNPC = this.findNearestHostileNPC();

        // Ally assist: if no regular combat target found, check whether the player
        // needs help against a nearby mutual enemy (requires friendly standing).
        if (!hostileNPC && !isHostile) {
          const standing = this.fm.getFaction(this.factionId)?.relationshipWithPlayer ?? 0;
          if (standing >= NPCShip.ALLY_ASSIST_STANDING) {
            const assistTarget = this.findAllyAssistTarget(playerShip);
            if (assistTarget) {
              hostileNPC = assistTarget;
              pendingAllyAssist = true;
            }
          }
        }
      }
      if (hostileNPC) {
        // Ally-assist targets skip the neutral-system 75% ignore roll so
        // friendly ships reliably come to the player's aid.
        if (!pendingAllyAssist) {
          const isNeutralSys = (this.systemContext?.controllingFactionId ?? null) === null;
          // In neutral systems: 25% chance to engage on first encounter
          if (isNeutralSys && !this.neutralIgnoreSet.has(hostileNPC.npcId)) {
            if (Math.random() < 0.75) {
              this.neutralIgnoreSet.add(hostileNPC.npcId);
            }
          }
        }
        if (!this.neutralIgnoreSet.has(hostileNPC.npcId)) {
          this.npcCombatTarget = hostileNPC;
          if (pendingAllyAssist) {
            this.isAllyAssisting = true;
          }
          const distToTarget = Math.hypot(hostileNPC.x - this.x, hostileNPC.y - this.y);
          this.behaviorState = distToTarget <= this.attackRange ? 'attack' : 'pursue';
          this.executeNPCAttack(hostileNPC);
          this.updateWeapons(delta);
          this.updateBehaviorLabel();
          return;
        }
      } else if (this.npcCombatTarget) {
        // Lost NPC target — resume peacetime
        this.isAllyAssisting = false;
        this.npcCombatTarget = null;
        if (this.systemContext) this.pickNextTarget();
        else this.behaviorState = 'patrol';
      }
    }

    // ── 2. Menacing override (approach but don't shoot) ────────────────────
    const MENACE_RANGE = 1200;
    if (this.isMenacingFaction && dist < MENACE_RANGE) {
      this.executeMenacing(playerShip, delta);
      this.updateWeapons(delta);
      this.updateBehaviorLabel();
      return;
    }

    // ── 2.5  Contextual hails ──────────────────────────────────────────────
    // Only peaceful NPCs hail the player with tips/warnings. Hostile or
    // inhibited-hostile ships skip this entirely.
    this.contextHailCooldown -= delta;
    if (!isHostile && this.contextHailCooldown <= 0 && dist < 900) {
      this.checkContextHail(playerShip, dist);
    }

    // ── 3. Peacetime behaviour ─────────────────────────────────────────────
    // Advance mission timer for patrol/hunt so they eventually depart the system
    if (this.primaryBehavior === 'hunt' || this.primaryBehavior === 'patrol') {
      this.missionTimer += delta;
      if (this.missionTimer >= this.missionCompleteThreshold) {
        this._readyToDespawn = true;
      }
    }

    // Bootstrap: if no target is set yet and context is available, pick one
    if (!this.behaviorTarget && this.systemContext &&
        this.behaviorState !== 'navigating' &&
        this.behaviorState !== 'idle_at_poi' &&
        this.behaviorState !== 'mining') {
      this.pickNextTarget();
    }

    switch (this.behaviorState) {
      case 'navigating':  this.executeNavigating(delta); break;
      case 'idle_at_poi': this.executeIdleAtPOI(delta);  break;
      case 'mining':      this.executeMining(delta);     break;
      default:            this.executePatrol(delta);     break;
    }

    this.updateWeapons(delta);
    this.updateBehaviorLabel();
  }
  
  private executePatrol(delta: number) {
    // Fly in a circle around patrol center
    this.patrolAngle += 0.001 * delta;

    const targetX = this.patrolCenter.x + Math.cos(this.patrolAngle) * this.patrolRadius;
    const targetY = this.patrolCenter.y + Math.sin(this.patrolAngle) * this.patrolRadius;

    this.autopilotToPoint(targetX, targetY, 0.5, delta);
  }
  
  private executePursue(target: PlayerShip) {
    this.navigateToPoint(target.x, target.y, 1.0);
  }

  private executeAttack(target: PlayerShip) {
    // Aggressively fly at the player at full speed
    this.navigateToPoint(target.x, target.y, 1.0); // Full thrust, reckless
    
    // Check if target is still in range
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    // Cancel firing if out of range
    if (distance > this.attackRange && this.isFiringWeapon) {
      this.cancelFiring();
    }
    
    // Try to fire weapon if not already firing and in range/arc
    if (!this.isFiringWeapon && distance <= this.attackRange && this.isTargetInWeaponArc(target)) {
      this.startFiringWeapon(target);
    }

    // Situational secondary fire (GravityWell when fleeing, HomingMissile at long range, etc.)
    this.trySituationalSecondary(target, distance, this.scene.game.loop.delta);
  }
  
  private executeNPCAttack(target: NPCShip): void {
    this.navigateToPoint(target.x, target.y, 1.0);
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const distance = Math.hypot(dx, dy);

    if (distance > this.attackRange && this.isFiringWeapon) {
      this.cancelFiring();
    }

    // Arc check (30° half-angle) — mirrors isTargetInWeaponArc but for any target position
    if (!this.isFiringWeapon && distance <= this.attackRange) {
      const angleToTarget = Math.atan2(dy, dx);
      const shipForward = this.rotation - Math.PI / 2;
      const diff = Phaser.Math.Angle.Wrap(angleToTarget - shipForward);
      if (Math.abs(diff) <= Math.PI / 6) {
        this.startFiringWeapon(target);
      }
    }

    // Situational secondary weapons also apply in NPC-vs-NPC combat
    this.trySituationalSecondary(target, distance, this.scene.game.loop.delta);
  }

  /**
   * Smooth direct-velocity navigation used for peacetime movement.
   * Rotates and moves without thrust/inertia so ships don't slide or bank.
   * Combat methods (`executePursue`, `executeAttack`) still use `navigateToPoint`.
   */
  private autopilotToPoint(targetX: number, targetY: number, speedMult: number, delta: number) {
    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const dist = Math.hypot(dx, dy);

    if (dist < 10) {
      this.setVelocity(0, 0);
      this.setAcceleration(0, 0);
      return;
    }

    // Rotate directly toward target — no angular momentum
    const targetAngle = Math.atan2(dy, dx) + Math.PI / 2;
    const angleDiff = Phaser.Math.Angle.Wrap(targetAngle - this.rotation);

    // Comfortable peacetime rotation rate (~180 deg/sec)
    const maxRotStep = 0.003 * delta;
    this.rotation += Math.abs(angleDiff) > maxRotStep
      ? Math.sign(angleDiff) * maxRotStep
      : angleDiff;

    // Set velocity directly — no thrust or sliding
    this.setAcceleration(0, 0);
    this.setAngularVelocity(0);
    const speed = this.maxSpeed * speedMult;
    this.setVelocity(
      Math.sin(this.rotation) * speed,
      -Math.cos(this.rotation) * speed
    );
  }

  private navigateToPoint(targetX: number, targetY: number, thrustMultiplier: number) {
    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    if (distance < 10) return; // Close enough
    
    // Calculate desired angle
    const targetAngle = Math.atan2(dy, dx) + Math.PI / 2;
    
    const angleDiff = Phaser.Math.Angle.Wrap(targetAngle - this.rotation);

    // Rotate toward target - faster rotation for aggressive behavior
    if (Math.abs(angleDiff) > 0.1) {
      const rotationDirection = angleDiff > 0 ? 1 : -1;
      this.setAngularVelocity(rotationDirection * this.rotationSpeed * 120); // Faster rotation
    } else {
      this.setAngularVelocity(0);
    }
    
    // Apply thrust even if not perfectly aligned - more reckless
    // Sythene are aggressive and don't wait for perfect alignment
    if (Math.abs(angleDiff) < Math.PI / 2) { // Wider angle tolerance
      const thrustX = Math.sin(this.rotation) * this.thrustPower * thrustMultiplier;
      const thrustY = -Math.cos(this.rotation) * this.thrustPower * thrustMultiplier;
      this.setAcceleration(thrustX, thrustY);
    } else {
      // Still apply some thrust even when rotating
      const thrustX = Math.sin(this.rotation) * this.thrustPower * thrustMultiplier * 0.5;
      const thrustY = -Math.cos(this.rotation) * this.thrustPower * thrustMultiplier * 0.5;
      this.setAcceleration(thrustX, thrustY);
    }
  }
  
  private isTargetInWeaponArc(target: PlayerShip): boolean {
    const dx = target.x - this.x;
    const dy = target.y - this.y;
    const angleToTarget = Math.atan2(dy, dx);
    const shipForward = this.rotation - Math.PI / 2;
    
    const angleDiff = Phaser.Math.Angle.Wrap(angleToTarget - shipForward);

    // 60 degree front arc
    return Math.abs(angleDiff) <= (60 * Math.PI / 180) / 2;
  }
  
  private startFiringWeapon(target: any): boolean {
    const weapon = this.weaponSlots[0]?.weapon;
    if (!weapon) return false;
    
    if (weapon.currentRecharge >= weapon.rechargeDuration) {
      this.weaponTarget = target;
      this.isFiringWeapon = true;
      this.weaponFiringTime = 0;
      this.weaponSystem?.firePrimary(target as DamageTarget);
      return true;
    }
    
    return false;
  }
  
  private cancelFiring() {
    const weapon = this.weaponSlots[0]?.weapon;
    if (weapon) {
      weapon.currentRecharge = 0; // Start recharge immediately
    }
    this.isFiringWeapon = false;
    this.weaponTarget = null;
    this.weaponFiringTime = 0;
    this.weaponSystem?.stopAll();
  }

  /**
   * Consider firing the NPC's secondary weapon situationally.
   * Each faction has a trigger condition for its secondary weapon:
   *   - Goustaxian  GravityWell   : when target is fleeing (distance increasing)
   *   - Karnathi02  TetherMine    : when NPC hull below 50%
   *   - Slee        SeekerDrones  : when target is at long range (> 60% attack range)
   *   - Vessians    HomingMissile : when target is at long range (> 50%)
   *   - Velyth02    GravityAnchor : when target is fleeing
   */
  private trySituationalSecondary(target: any, distToTarget: number, delta: number): void {
    const ws = this.weaponSystem;
    if (!ws || !ws.secondary) return;
    this.secondaryFireCooldown = Math.max(0, this.secondaryFireCooldown - delta);
    if (this.secondaryFireCooldown > 0) return;
    if (!ws.canFire(ws.secondary)) return;

    const secondaryType = ws.secondary.meta.type;
    let shouldFire = false;

    const fleeingThreshold = 20; // positive = target moving away this frame
    const fleeing = distToTarget > this.lastTargetDist + fleeingThreshold;

    switch (this.factionId) {
      case 'goustaxians':
        if (secondaryType === 'GravityWell' && fleeing) shouldFire = true;
        break;
      case 'karnathi':
        if (this.isShip02Variant && secondaryType === 'TetherMine' &&
            this.hull <= this.initialHull * 0.5) {
          shouldFire = true;
        }
        break;
      case 'slee':
        if (secondaryType === 'SeekerDrones' && distToTarget > this.attackRange * 0.6) {
          shouldFire = true;
        }
        break;
      case 'vessians':
        if (secondaryType === 'HomingMissile' && distToTarget > this.attackRange * 0.5) {
          shouldFire = true;
        }
        break;
      case 'velyth':
        if (this.isShip02Variant && secondaryType === 'GravityAnchor' && fleeing) {
          shouldFire = true;
        }
        break;
    }

    if (shouldFire && ws.fireSecondary(target as DamageTarget)) {
      // Hold off for at least 2 seconds before checking again
      this.secondaryFireCooldown = Math.max(2000, ws.secondary.cooldown * 0.25);
    }
    this.lastTargetDist = distToTarget;
  }

  // ── Cloaking device ───────────────────────────────────────────────────────

  private activateCloak(): void {
    this.isCloaked = true;
    this.cloakState = 'active';
    this.cloakTimer = NPCShip.CLOAK_DURATION;
    this.behaviorLabel?.setVisible(false);
    if (this.isFiringWeapon) this.cancelFiring();
    this.fadeToAlpha(0);
  }

  private deactivateCloak(): void {
    this.isCloaked = false;
    this.cloakState = 'charging';
    this.cloakTimer = NPCShip.CLOAK_RECHARGE;
    this.fadeToAlpha(1, () => {
      this.behaviorLabel?.setVisible(true);
    });
  }

  /**
   * Smoothly fade the ship sprite (and its behavior label) to the target alpha
   * over CLOAK_FADE_MS. Any in-progress fade is killed so back-to-back
   * cloak/uncloak calls don't fight each other.
   */
  private fadeToAlpha(targetAlpha: number, onComplete?: () => void): void {
    if (this.cloakFadeTween) {
      this.cloakFadeTween.stop();
      this.cloakFadeTween = null;
    }
    const targets: any[] = [this];
    if (this.behaviorLabel) targets.push(this.behaviorLabel);
    this.cloakFadeTween = this.scene.tweens.add({
      targets,
      alpha: targetAlpha,
      duration: NPCShip.CLOAK_FADE_MS,
      ease: 'Sine.InOut',
      onComplete: () => {
        this.cloakFadeTween = null;
        onComplete?.();
      },
    });
  }

  /**
   * Tick cloak timers and evaluate faction-specific cloak triggers.
   * Called once per frame at the top of updateAI(), before any combat logic.
   */
  private updateCloakSystem(delta: number, playerShip: PlayerShip): void {
    if (!this.hasCloakingDevice) return;

    // Advance the active/charging countdown
    if (this.cloakTimer > 0) {
      this.cloakTimer -= delta;
      if (this.cloakTimer <= 0) {
        if (this.cloakState === 'active') {
          this.deactivateCloak(); // Cloak expired → start charging
        } else if (this.cloakState === 'charging') {
          this.cloakState = 'ready';
          this.cloakTimer = 0;
        }
      }
    }

    const distToPlayer = Math.hypot(playerShip.x - this.x, playerShip.y - this.y);

    switch (this.factionId) {
      case 'slee':        this.updateSleeCloakLogic(distToPlayer);       break;
      case 'okaffi':      this.updateOkaffiCloakLogic();                  break;
      case 'goustaxians': this.updateGoustaxianCloakLogic(distToPlayer);  break;
    }
  }

  /**
   * Slee: ambush hunters that cloak when prey enters detection range, then
   * hold position until the player is alone and within strike range.
   */
  private updateSleeCloakLogic(distToPlayer: number): void {
    if (this.isCloaked) {
      // Uncloak only when the player is in attack range and the area is clear of witnesses
      if (distToPlayer <= this.attackRange && this.countNearbyForeignShips(900) === 0) {
        this.deactivateCloak();
      }
      return;
    }

    if (this.cloakState !== 'ready' || this.isProvoked) return;

    // Cloak when the player enters detection range
    if (distToPlayer <= this.detectionRange) {
      this.activateCloak();
      return;
    }

    // Also cloak when a hostile NPC enters detection range
    const ships = this.systemContext?.otherShips;
    if (ships) {
      for (const ref of ships) {
        if (ref.npcId === this.npcId || ref.isCloaked) continue;
        if (!this.fm.areFactionsHostile(this.factionId, ref.factionId)) continue;
        if (Math.hypot(ref.x - this.x, ref.y - this.y) <= this.detectionRange) {
          this.activateCloak();
          break;
        }
      }
    }
  }

  /**
   * Okaffi: combat disruptors that randomly cloak during active fights to
   * reposition and then strike without warning when the timer expires.
   */
  private updateOkaffiCloakLogic(): void {
    if (this.isCloaked) return; // Uncloak handled by 8 s timer in updateCloakSystem

    const isInCombat = this.isProvoked &&
      (this.behaviorState === 'attack' || this.behaviorState === 'pursue');
    if (this.cloakState !== 'ready' || !isInCombat) return;

    // ~0.3% per frame → roughly one cloak event per 5-6 s of sustained combat at 60 fps
    if (Math.random() < 0.003) {
      this.activateCloak();
    }
  }

  /**
   * Goustaxians: evasive cloakers that hide from players who haven't earned
   * their trust (standing < 75). They flee while cloaked and uncloak when safe.
   */
  private updateGoustaxianCloakLogic(distToPlayer: number): void {
    const standing = this.fm.getFaction('goustaxians')?.relationshipWithPlayer ?? 0;

    if (this.isCloaked) {
      // Uncloak when the player is safely out of range or the player's standing is high
      if (distToPlayer > this.detectionRange * 1.5 || standing >= 75) {
        this.deactivateCloak();
      }
      return;
    }

    if (this.cloakState !== 'ready') return;
    if (standing >= 75) return; // Player is trusted — remain visible

    if (distToPlayer <= this.detectionRange) {
      this.activateCloak();
    }
  }

  private updateWeapons(delta: number) {
    // Update recharge
    for (const slot of this.weaponSlots) {
      if (slot.weapon && slot.weapon.currentRecharge < slot.weapon.rechargeDuration) {
        slot.weapon.currentRecharge = Math.min(
          slot.weapon.rechargeDuration,
          slot.weapon.currentRecharge + delta
        );
      }
    }

    // Cannot fire while cloaked — cancel any queued fire, but DO NOT early-out
    // of this method. We still need to tick the weapon system so any in-flight
    // projectiles (e.g. ThreeBoltBurst bolts) keep moving while their owner is
    // invisible; otherwise they hang frozen in space until uncloak.
    if (this.isCloaked && this.isFiringWeapon) {
      this.cancelFiring();
    }

    // Update firing
    if (this.isFiringWeapon && this.weaponTarget) {
      const weapon = this.weaponSlots[0]?.weapon;
      if (!weapon) return;

      this.weaponFiringTime += delta;

      if (this.weaponFiringTime >= weapon.volleyDuration) {
        // Volley complete - start recharging
        weapon.currentRecharge = 0;
        this.isFiringWeapon = false;
        this.weaponTarget = null;
        this.weaponFiringTime = 0;
        this.weaponSystem?.stopAll();
      }
    }

    // ── Tick the new weapon system + hex shield ──────────────────────────────
    // Keep the enemy list aligned with the current combat target so area/DOT
    // weapons have something to damage.
    if (this.weaponSystem) {
      const list: DamageTarget[] = [];
      if (this.weaponTarget && (this.weaponTarget as any).active !== false) {
        list.push(this.weaponTarget as DamageTarget);
      } else if (this.npcCombatTarget && this.npcCombatTarget.active) {
        list.push(this.npcCombatTarget as unknown as DamageTarget);
      }
      this.weaponSystem.enemyList = list;
      this.weaponSystem.update(delta);
    }
    // Drive the ambient hex shield ring while the NPC still has shield energy.
    (this.hexShield as any)?.setActive?.(this.shields > 0);
    this.hexShield?.update(delta);
  }
  
  /**
   * Mark this NPC as provoked so it fights back even if not hostile-on-sight.
   * Extra args (sourceX/sourceY) trigger the hex shield ripple when present.
   */
  public override takeDamage(amount: number, sourceX?: number, sourceY?: number) {
    const hadShields = this.shields > 0;
    super.takeDamage(amount);
    this.isProvoked = true;
    if (hadShields && this.hexShield && sourceX !== undefined && sourceY !== undefined) {
      this.hexShield.hit(sourceX, sourceY);
    }
  }

  /** Attack range in world units (used by StarSystemScene for beam/damage checks). */
  public getAttackRange(): number {
    return this.attackRange;
  }

  public getWeaponDamageThisFrame(delta: number): number {
    if (!this.isFiringWeapon) return 0;
    
    const weapon = this.weaponSlots[0]?.weapon;
    if (!weapon) return 0;
    
    // Damage per second * delta in seconds
    return (weapon.damage * delta) / 1000;
  }
  
  public isCurrentlyFiring(): boolean {
    return this.isFiringWeapon && this.weaponTarget !== null;
  }
  
  public getCurrentTarget(): any {
    return this.weaponTarget;
  }
  
  public getBehaviorState(): BehaviorState {
    return this.behaviorState;
  }
  
  /**
   * Get NPC data for saving
   */
  public toData(): NPCShipData {
    const body = this.body as Phaser.Physics.Arcade.Body;
    
    return {
      id: this.npcId,
      factionId: this.factionId,
      position: { x: this.x, y: this.y },
      velocity: body ? { x: body.velocity.x, y: body.velocity.y } : undefined,
      rotation: this.rotation,
      health: this.hull,
      shields: this.shields,
      goal: this.goal || undefined,
      behaviorState: this.behaviorState,
    };
  }
  
  /**
   * Restore NPC from saved data
   */
  public fromData(data: NPCShipData) {
    if (data.velocity) {
      this.setVelocity(data.velocity.x, data.velocity.y);
    }
    if (data.rotation !== undefined) {
      this.setRotation(data.rotation);
    }
    if (data.health !== undefined) {
      this.hull = data.health;
    }
    if (data.shields !== undefined) {
      this.shields = data.shields;
    }
    if (data.behaviorState) {
      const validStates: BehaviorState[] = ['patrol', 'pursue', 'attack'];
      this.behaviorState = validStates.includes(data.behaviorState as BehaviorState)
        ? (data.behaviorState as BehaviorState)
        : 'patrol';
    }
  }
  
  protected onDestroyed() {
    super.onDestroyed();

    // Stop any in-flight cloak fade so it doesn't fire callbacks on a dead sprite
    if (this.cloakFadeTween) {
      this.cloakFadeTween.stop();
      this.cloakFadeTween = null;
    }

    // Clean up world-space label
    this.behaviorLabel?.destroy();
    this.behaviorLabel = null;

    // Tear down weapon + shield resources
    this.weaponSystem?.destroy();
    this.weaponSystem = null;
    this.hexShield?.destroy();
    this.hexShield = null;

    // Hide ship and stop physics
    this.setVisible(false);
    this.setActive(false);

    if (this.isDeparting) {
      // Peaceful departure — no explosion, no camera shake
      return;
    }

    console.log(`💥 ${this.faction.name} ship destroyed!`);
    this.scene.cameras.main.shake(300, 0.008);
    this.scene.events.emit('npc-destroyed', this, this.x, this.y);
  }
}
