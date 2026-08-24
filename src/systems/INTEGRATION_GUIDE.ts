// @ts-nocheck — documentation-only file, not compiled into the game
/**
 * COMMS SYSTEM — INTEGRATION GUIDE
 * =================================
 *
 * How to wire the comms system into your StarSystemScene (or wherever
 * your NPC ships live). This is not a runnable file — it's a reference
 * showing the exact additions you need to make to your existing scene.
 *
 * FILES TO CREATE (copy to your src/ tree):
 *  src/systems/comms/CommsManager.ts
 *  src/systems/comms/DialogueProfileBuilder.ts
 *  src/ui/comms/HailAnimation.ts
 *  src/ui/comms/DialogueCard.ts
 *  src/ui/comms/NPCContextMenu.ts
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * STEP 1 — Add imports to your StarSystemScene
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { CommsManager } from '../systems/comms/CommsManager';
import { NPCContextMenu } from '../ui/comms/NPCContextMenu';

// ─────────────────────────────────────────────────────────────────────────────
// STEP 2 — Add properties to your scene class
// ─────────────────────────────────────────────────────────────────────────────

class StarSystemScene /* extends your base */ {
  private commsManager!: CommsManager;
  private npcContextMenu!: NPCContextMenu;

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 3 — Initialise in create()
  // ─────────────────────────────────────────────────────────────────────────
  create() {
    // ... your existing create() code ...

    // Set up comms
    this.commsManager = new CommsManager(this);
    this.npcContextMenu = new NPCContextMenu(this, (action, npc) => {
      if (action === 'hail') {
        this.commsManager.hail(npc, this.player); // swap 'this.player' for your PlayerShip ref
      }
      if (action === 'target') {
        // Wire to your targeting system when ready
        console.log('Target locked:', npc.factionId);
      }
      if (action === 'scan') {
        // Wire to a scan UI when ready
        console.log('Scanning:', npc.factionId);
      }
    });

    // Optional: listen for comms events from other systems
    this.commsManager.on('trade-initiated', (e) => {
      // Open your trade UI here, passing e.npcId to look up the trader profile
      console.log('Trade initiated with', e.factionId);
    });

    this.commsManager.on('standing-changed', (e) => {
      const delta = (e.data?.delta as number) ?? 0;
      FactionManager.getInstance().adjustRelationship(e.factionId, delta);
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 4 — Register each NPC when spawned
  // ─────────────────────────────────────────────────────────────────────────
  spawnNPC(/* your existing spawn params */) {
    // ... your existing spawn logic that creates an NPCShip ...
    const npc = new NPCShip(this, x, y, factionId, npcId);

    // Register with the context menu system
    this.npcContextMenu.register(npc);

    // When an NPC is destroyed mid-conversation, close comms cleanly
    npc.on('destroy', () => {
      this.npcContextMenu.unregister(npc);
      if (this.commsManager.isOpen) {
        this.commsManager.closeComms();
      }
    });

    return npc;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // STEP 5 — Clean up on scene shutdown
  // ─────────────────────────────────────────────────────────────────────────
  shutdown() {
    // ... your existing shutdown code ...
    this.npcContextMenu.destroy();
    this.commsManager.closeComms();
  }
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * IMPORTANT NOTE ON npc.setInteractive()
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * NPCContextMenu calls npc.setInteractive() when you register each NPC.
 * This works automatically if your NPCShip has a texture (which it does —
 * you set sprites in applyFactionSprite()). Phaser uses the texture bounds
 * as the hit area.
 *
 * If you notice click detection feeling imprecise for small ships vs. large
 * capital ships, you can override the hit area per ship size:
 *
 *   npc.setInteractive(new Phaser.Geom.Circle(0, 0, 30), Phaser.Geom.Circle.Contains);
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FOLDER STRUCTURE SUGGESTION
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  src/
 *    systems/
 *      comms/
 *        CommsManager.ts
 *        DialogueProfileBuilder.ts
 *      FactionManager.ts  (existing)
 *      InventorySystem.ts (existing)
 *    ui/
 *      comms/
 *        HailAnimation.ts
 *        DialogueCard.ts
 *        NPCContextMenu.ts
 *    entities/
 *      NPCShip.ts    (existing)
 *      PlayerShip.ts (existing)
 */
