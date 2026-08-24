/**
 * NPCContextMenu.ts
 *
 * A right-click context menu that appears when the player right-clicks
 * an NPC ship in the StarSystemScene.
 *
 * Renders as a Phaser canvas UI (no HTML elements) to match the rest
 * of the game's UI approach.
 *
 * Usage:
 *
 *   // In your StarSystemScene, after you have npcShips registered:
 *   this.npcContextMenu = new NPCContextMenu(this, (action, npc) => {
 *     if (action === 'hail') this.commsManager.hail(npc, this.player);
 *     if (action === 'target') this.targeting.setTarget(npc);
 *   });
 *
 *   // Register each NPC ship so it listens for right-clicks:
 *   this.npcContextMenu.register(npcShip);
 *
 *   // In your scene's update loop or shutdown:
 *   this.npcContextMenu.destroy();
 */

import Phaser from 'phaser';
import { NPCShip } from '../../entities/NPCShip';
import { FactionManager } from '../../systems/FactionManager';

export type NPCContextAction = 'hail' | 'target' | 'scan';

interface MenuItem {
  id: NPCContextAction;
  label: string;
  /** Return false to render the item greyed out */
  enabled?: (npc: NPCShip, standing: string) => boolean;
}

// ── Menu item definitions ─────────────────────────────────────────────────────
const MENU_ITEMS: MenuItem[] = [
  {
    id: 'hail',
    label: '📡  Hail ship',
    enabled: (_npc, standing) => standing !== 'Enemy',
  },
  {
    id: 'target',
    label: '🎯  Lock target',
  },
  {
    id: 'scan',
    label: '🔍  Scan ship',
    enabled: (_npc, standing) => standing !== 'Enemy',
  },
];

// ── Visual constants ──────────────────────────────────────────────────────────
const ITEM_HEIGHT   = 34;
const MENU_WIDTH    = 160;
const FONT_FAMILY   = '"Courier New", monospace';
const BG_COLOR      = 0x020D0A;
const BORDER_COLOR  = 0x00FF88;
const TEXT_COLOR    = '#00FF88';
const DIM_COLOR     = '#335544';
const HOVER_BG      = 0x003320;

export class NPCContextMenu {
  private scene: Phaser.Scene;
  private factionManager: FactionManager;
  private container: Phaser.GameObjects.Container | null = null;
  private registeredNPCs: NPCShip[] = [];
  private onAction: (action: NPCContextAction, npc: NPCShip) => void;
  private dismissListener: ((pointer: Phaser.Input.Pointer) => void) | null = null;
  private moveListener: ((pointer: Phaser.Input.Pointer) => void) | null = null;

  constructor(
    scene: Phaser.Scene,
    onAction: (action: NPCContextAction, npc: NPCShip) => void,
  ) {
    this.scene = scene;
    this.factionManager = FactionManager.getInstance();
    this.onAction = onAction;
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  /** True while the menu is visible on screen. */
  public get isOpen(): boolean {
    return this.container !== null;
  }

  /**
   * Register an NPC ship so that right-clicking on it opens this menu.
   * Call this whenever a new NPC is spawned into the scene.
   */
  public register(npc: NPCShip): void {
    npc.setInteractive();

    npc.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown()) {
        this.open(npc, pointer.x, pointer.y);
      }
    });

    this.registeredNPCs.push(npc);
  }

  /**
   * Unregister an NPC (e.g. when it is destroyed).
   */
  public unregister(npc: NPCShip): void {
    this.registeredNPCs = this.registeredNPCs.filter(n => n !== npc);
    // Phaser cleans up listeners when the object is destroyed
  }

  /**
   * Open the context menu at screen coordinates (x, y) for a specific NPC.
   */
  public open(npc: NPCShip, screenX: number, screenY: number): void {
    this.close(); // Dismiss any existing menu first

    const standing = this.factionManager.getRelationshipStatus(npc.factionId);

    // Filter to items that apply + determine enabled state
    const items = MENU_ITEMS.map(item => ({
      ...item,
      isEnabled: item.enabled ? item.enabled(npc, standing) : true,
    }));

    const menuH = items.length * ITEM_HEIGHT + 8;

    // Clamp menu position so it doesn't go off-screen
    const sw = this.scene.cameras.main.width;
    const sh = this.scene.cameras.main.height;
    const mx = Math.min(screenX, sw - MENU_WIDTH - 4);
    const my = Math.min(screenY, sh - menuH - 4);

    // ── Background ────────────────────────────────────────────────────────────
    const bg = this.scene.add.rectangle(
      MENU_WIDTH / 2,
      menuH / 2,
      MENU_WIDTH,
      menuH,
      BG_COLOR,
      0.95,
    ).setStrokeStyle(1, BORDER_COLOR, 0.7);

    // ── Header label (faction name) ───────────────────────────────────────────
    const factionColor = parseInt((npc.faction?.color ?? '#00FF88').replace('#', '0x'));
    const header = this.scene.add.text(MENU_WIDTH / 2, 10, npc.faction?.name ?? 'Unknown', {
      fontFamily: FONT_FAMILY,
      fontSize: '9px',
      color: npc.faction?.color ?? '#00FF88',
      fontStyle: 'bold',
    }).setOrigin(0.5, 0);

    const headerLine = this.scene.add.rectangle(
      MENU_WIDTH / 2, ITEM_HEIGHT - 2,
      MENU_WIDTH - 16, 1,
      factionColor, 0.5,
    );

    const gameObjects: Phaser.GameObjects.GameObject[] = [bg, header, headerLine];

    // ── Menu items ────────────────────────────────────────────────────────────
    // We do NOT call setInteractive() on items inside the container.
    // Phaser hit-tests game objects in world-space, but setScrollFactor(0)
    // makes the container render in screen-space. When the camera has scrolled,
    // the visual position and the hit area diverge, so clicks never register.
    // Instead we track each button's bounds in absolute screen-space and do our
    // own hit testing in scene-level pointer handlers (pointer.x/y = screen).
    type ButtonData = {
      action: NPCContextAction;
      itemBg: Phaser.GameObjects.Rectangle;
      itemText: Phaser.GameObjects.Text;
      defaultColor: string;
      left: number; top: number; right: number; bottom: number;
    };
    const buttons: ButtonData[] = [];

    items.forEach((item, i) => {
      const itemY = ITEM_HEIGHT + i * ITEM_HEIGHT + 4;
      const color = item.isEnabled ? TEXT_COLOR : DIM_COLOR;

      const itemBg = this.scene.add.rectangle(
        MENU_WIDTH / 2, itemY + ITEM_HEIGHT / 2,
        MENU_WIDTH - 4, ITEM_HEIGHT - 2,
        BG_COLOR, 1,
      );

      const itemText = this.scene.add.text(12, itemY + ITEM_HEIGHT / 2, item.label, {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color,
      }).setOrigin(0, 0.5);

      if (item.isEnabled) {
        // Rectangle has default origin (0.5, 0.5), so in screen-space:
        //   left  = mx + MENU_WIDTH/2 − (MENU_WIDTH−4)/2 = mx + 2
        //   top   = my + itemY + ITEM_HEIGHT/2 − (ITEM_HEIGHT−2)/2 = my + itemY + 1
        buttons.push({
          action: item.id,
          itemBg,
          itemText,
          defaultColor: color,
          left:   mx + 2,
          top:    my + itemY + 1,
          right:  mx + MENU_WIDTH - 2,
          bottom: my + itemY + ITEM_HEIGHT - 1,
        });
      }

      gameObjects.push(itemBg, itemText);
    });

    // ── Container ─────────────────────────────────────────────────────────────
    this.container = this.scene.add.container(mx, my, gameObjects);
    this.container.setScrollFactor(0);
    this.container.setDepth(300); // On top of everything, including dialogue card

    // Fade in quickly
    this.container.setAlpha(0);
    this.scene.tweens.add({
      targets: this.container,
      alpha: 1,
      duration: 80,
    });

    // ── Scene-level input (screen-space hit testing) ───────────────────────────
    let hoveredButton: ButtonData | null = null;

    this.moveListener = (pointer: Phaser.Input.Pointer) => {
      const hit = buttons.find(b =>
        pointer.x >= b.left && pointer.x <= b.right &&
        pointer.y >= b.top  && pointer.y <= b.bottom
      ) ?? null;

      if (hit !== hoveredButton) {
        if (hoveredButton) {
          hoveredButton.itemBg.setFillStyle(BG_COLOR, 1);
          hoveredButton.itemText.setColor(hoveredButton.defaultColor);
        }
        if (hit) {
          hit.itemBg.setFillStyle(HOVER_BG, 1);
          hit.itemText.setColor('#FFFFFF');
          this.scene.game.canvas.style.cursor = 'pointer';
        } else {
          this.scene.game.canvas.style.cursor = '';
        }
        hoveredButton = hit;
      }
    };
    this.scene.input.on('pointermove', this.moveListener);

    // Deferred to next frame — prevents same-cycle close when the right-click
    // that opened this menu also fires on scene.input in the same event cycle.
    this.dismissListener = (pointer: Phaser.Input.Pointer) => {
      const hit = buttons.find(b =>
        pointer.x >= b.left && pointer.x <= b.right &&
        pointer.y >= b.top  && pointer.y <= b.bottom
      ) ?? null;
      this.close();
      if (hit) {
        this.onAction(hit.action, npc);
      }
    };
    this.scene.time.delayedCall(0, () => {
      if (this.container) {
        this.scene.input.once('pointerdown', this.dismissListener!);
      }
    });
  }

  /** Close and destroy the currently open menu. */
  public close(): void {
    if (this.container) {
      this.container.destroy();
      this.container = null;
    }
    if (this.dismissListener) {
      this.scene.input.off('pointerdown', this.dismissListener);
      this.dismissListener = null;
    }
    if (this.moveListener) {
      this.scene.input.off('pointermove', this.moveListener);
      this.moveListener = null;
      this.scene.game.canvas.style.cursor = '';
    }
  }

  /** Full cleanup — call from scene shutdown. */
  public destroy(): void {
    this.close();
    for (const npc of this.registeredNPCs) {
      npc.removeAllListeners('pointerdown');
    }
    this.registeredNPCs = [];
  }
}
