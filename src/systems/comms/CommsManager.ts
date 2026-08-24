/**
 * CommsManager.ts
 *
 * Central orchestrator for the NPC communications system.
 *
 * Responsibilities:
 *  - Receives a "hail request" from the right-click menu
 *  - Checks whether the NPC will respond (based on faction standing)
 *  - Triggers the HailAnimation sequence
 *  - On success, opens the DialogueCard with the correct dialogue profile
 *  - Exposes an event bus so other systems (trade, missions, etc.) can react
 *    to dialogue outcomes without being coupled to UI code
 *
 * Usage (from your StarSystemScene or wherever NPCs live):
 *
 *   this.commsManager = new CommsManager(this);
 *   // When the player right-clicks an NPC and selects "Hail":
 *   this.commsManager.hail(npcShip, playerShip);
 */

import Phaser from 'phaser';
import { NPCShip } from '../../entities/NPCShip';
import { PlayerShip } from '../../entities/PlayerShip';
import { FactionManager } from '../FactionManager';
import { HailAnimation } from '../../ui/comms/HailAnimation';
import { DialogueCard } from '../../ui/comms/DialogueCard';
import { buildDialogueProfile } from './DialogueProfileBuilder';

/** Standing threshold below which an NPC refuses to answer a hail. */
const HAIL_REFUSE_THRESHOLD = -50;

/** Distance (world units) beyond which an NPC won't bother stopping to chat. */
const HAIL_MAX_RANGE = 1200;

export type CommsEventType =
  | 'comms-opened'
  | 'comms-closed'
  | 'comms-refused'
  | 'trade-initiated'
  | 'mission-accepted'
  | 'standing-changed'
  | 'ceasefire-granted'
  | 'combat-escalated';

export interface CommsEvent {
  type: CommsEventType;
  npcId: string;
  factionId: string;
  data?: Record<string, unknown>;
}

/** Distance (world units) at which the approaching NPC stops and holds position. */
const APPROACH_STOP_RANGE = 250;

/** How quickly the NPC moves toward the player during the approach (timer tick ms). */
const APPROACH_TICK_MS = 50;

export class CommsManager {
  private scene: Phaser.Scene;
  private factionManager: FactionManager;
  private hailAnimation: HailAnimation | null = null;
  private dialogueCard: DialogueCard | null = null;
  private activeNPC: NPCShip | null = null;
  private activePlayer: PlayerShip | null = null;
  private isCommsOpen: boolean = false;
  private approachTimer: Phaser.Time.TimerEvent | null = null;

  // Simple internal event emitter — other systems subscribe here
  private listeners: Map<CommsEventType, ((e: CommsEvent) => void)[]> = new Map();

  constructor(scene: Phaser.Scene) {
    this.scene = scene;
    this.factionManager = FactionManager.getInstance();
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  /**
   * Attempt to open a comms channel with an NPC ship.
   * Call this when the player selects "Hail" from the right-click menu.
   */
  public hail(npc: NPCShip, player: PlayerShip): void {
    if (this.isCommsOpen) return; // Already in a conversation

    const distance = Phaser.Math.Distance.Between(player.x, player.y, npc.x, npc.y);
    const standing = this.factionManager.getFaction(npc.factionId)?.relationshipWithPlayer ?? 0;
    const status = this.factionManager.getRelationshipStatus(npc.factionId);

    // Pause the NPC's AI and fly them toward the player — this happens in
    // parallel with the "HAILING FREQUENCIES OPEN" animation so the approach
    // looks intentional rather than the NPC just freezing in place.
    this.activeNPC = npc;
    this.activePlayer = player;
    this.beginApproach(npc, player);

    // Show the hail animation regardless of outcome
    this.hailAnimation = new HailAnimation(this.scene);
    this.hailAnimation.play(() => {
      // Stop the approach — NPC holds whatever position they reached
      this.stopApproach();

      const willRespond = this.checkWillRespond(npc, standing, distance);

      if (!willRespond) {
        // Let the NPC go back to their business
        npc.resumeAI();
        this.activeNPC = null;
        this.hailAnimation?.showRefusal(npc.faction.name, () => {
          this.hailAnimation?.destroy();
          this.hailAnimation = null;
          this.emit({ type: 'comms-refused', npcId: npc.npcId, factionId: npc.factionId });
        });
        return;
      }

      // NPC accepts — they're already stopped; open the dialogue card
      this.openDialogueCard(npc, status);
    });
  }

  /**
   * Close the active comms channel (called by DialogueCard close button
   * or when the NPC is destroyed mid-conversation).
   */
  public closeComms(): void {
    this.stopApproach();

    this.dialogueCard?.destroy();
    this.dialogueCard = null;
    this.hailAnimation?.destroy();
    this.hailAnimation = null;

    // Unfreeze the player ship so they can fly again
    this.activePlayer?.unfreezeFromComms();
    this.activePlayer = null;

    if (this.activeNPC) {
      this.activeNPC.resumeAI();
      this.emit({
        type: 'comms-closed',
        npcId: this.activeNPC.npcId,
        factionId: this.activeNPC.factionId,
      });
      this.activeNPC = null;
    }

    this.isCommsOpen = false;
  }

  /** Returns true if a comms session is currently active. */
  public get isOpen(): boolean {
    return this.isCommsOpen;
  }

  // ── Event bus ───────────────────────────────────────────────────────────────

  public on(type: CommsEventType, cb: (e: CommsEvent) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type)!.push(cb);
  }

  public off(type: CommsEventType, cb: (e: CommsEvent) => void): void {
    const arr = this.listeners.get(type);
    if (arr) this.listeners.set(type, arr.filter(l => l !== cb));
  }

  private emit(event: CommsEvent): void {
    this.listeners.get(event.type)?.forEach(cb => cb(event));
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  private checkWillRespond(npc: NPCShip, standing: number, distance: number): boolean {
    // Too far away
    if (distance > HAIL_MAX_RANGE) return false;

    const state = npc.getBehaviorState();

    // ── Attacking NPC: special combat-hail rules ─────────────────────────────
    if (state === 'attack') {
      // Slee never accept hails under any circumstances
      if (npc.factionId === 'slee') return false;

      if (npc.isDesperatelyDamaged()) {
        // Desperate Sythene have a 40% chance of being willing to talk
        if (npc.factionId === 'sythene') return Math.random() < 0.40;
        // All other factions accept when desperate, regardless of standing
        return true;
      }

      // Non-desperate Sythene: never respond to a hail mid-combat
      if (npc.factionId === 'sythene') return false;

      // Non-desperate others: require sufficient standing
      if (standing < HAIL_REFUSE_THRESHOLD) return false;

      return true;
    }

    // ── Peacetime / non-attack states ────────────────────────────────────────
    // Below standing threshold — they flat-out ignore you
    if (standing < HAIL_REFUSE_THRESHOLD) return false;

    // Aggressive factions have a chance to refuse even at neutral standing
    const aggressiveness = npc.faction.traits.aggressiveness ?? 0;
    if (aggressiveness >= 8 && standing < 0) return false;

    return true;
  }

  /**
   * Pause the NPC's AI and fly them toward the player every APPROACH_TICK_MS.
   * The timer self-cancels once the NPC is within APPROACH_STOP_RANGE.
   * Called at the start of hail() so the approach happens during the animation.
   */
  private beginApproach(npc: NPCShip, player: PlayerShip): void {
    npc.pauseAI();

    this.approachTimer = this.scene.time.addEvent({
      delay: APPROACH_TICK_MS,
      loop: true,
      callback: () => {
        const dist = Phaser.Math.Distance.Between(npc.x, npc.y, player.x, player.y);
        if (dist <= APPROACH_STOP_RANGE) {
          this.stopApproach(); // Close enough — hold position
          return;
        }
        npc.flyToward(player.x, player.y, APPROACH_TICK_MS);
      },
    });
  }

  /** Stop the approach timer and zero the NPC's velocity. */
  private stopApproach(): void {
    if (this.approachTimer) {
      this.approachTimer.remove();
      this.approachTimer = null;
    }
    if (this.activeNPC) {
      const body = this.activeNPC.body as Phaser.Physics.Arcade.Body;
      if (body) {
        body.setVelocity(0, 0);
        body.setAcceleration(0, 0);
      }
    }
  }

  private openDialogueCard(npc: NPCShip, standingStatus: string): void {
    this.isCommsOpen = true;

    // Freeze the player in place and face them toward the NPC
    this.activePlayer?.freezeForComms(npc.x, npc.y);

    // Combat hails use a different dialogue profile with explanation options
    const isCombatHail = npc.getBehaviorState() === 'attack';
    const profile = buildDialogueProfile(npc, standingStatus, isCombatHail);

    this.dialogueCard = new DialogueCard(this.scene, profile, {
      onClose: () => this.closeComms(),
      onOptionSelected: (_optionId, result) => {
        if (result?.type === 'ceasefire-granted') {
          // Clear the NPC's provoked state now — when resumeAI() is called on
          // closeComms() they will return to peacetime behavior instead of combat.
          this.activeNPC?.grantCeasefire();
        }
        // Bubble all results out to interested systems via event bus
        if (result?.type) {
          this.emit({
            type: result.type as CommsEventType,
            npcId: npc.npcId,
            factionId: npc.factionId,
            data: result.data,
          });
        }
      },
    });

    this.hailAnimation?.destroy();
    this.hailAnimation = null;

    this.emit({ type: 'comms-opened', npcId: npc.npcId, factionId: npc.factionId });
  }
}
