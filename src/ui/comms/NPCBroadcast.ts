/**
 * NPCBroadcast.ts
 *
 * A lightweight, non-interactive screen-space message used for unsolicited
 * NPC communications — ally post-battle hails and contextual warnings.
 *
 * Unlike DialogueCard (which requires player interaction), NPCBroadcast
 * auto-dismisses after a short duration.
 *
 * Visual layout (anchored upper-center of screen):
 *   ┌─────────────────────────────────────────────┐
 *   │ [FACTION NAME] INCOMING TRANSMISSION        │
 *   │ "Message text here..."                      │
 *   └─────────────────────────────────────────────┘
 */

import Phaser from 'phaser';

const FONT_FAMILY     = '"Courier New", monospace';
const HEADER_SIZE     = '11px';
const MESSAGE_SIZE    = '13px';
const DISPLAY_MS      = 5500;   // How long the card is fully visible
const FADE_IN_MS      = 300;
const FADE_OUT_MS     = 600;
const MAX_WIDTH       = 440;
const PADDING         = 16;

export type BroadcastTone = 'ally' | 'warning' | 'neutral';

export class NPCBroadcast {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private dismissTimer: Phaser.Time.TimerEvent | null = null;

  constructor(scene: Phaser.Scene, factionName: string, message: string, tone: BroadcastTone = 'neutral') {
    this.scene = scene;

    // ── Color scheme by tone ───────────────────────────────────────────────
    const headerColor  = tone === 'ally' ? '#00FF88' : tone === 'warning' ? '#FFCC00' : '#88CCFF';
    const borderColor  = tone === 'ally' ? 0x00FF88  : tone === 'warning' ? 0xFFCC00  : 0x88CCFF;
    const bgColor      = 0x000A14;
    const bgAlpha      = 0.88;

    // ── Text objects ───────────────────────────────────────────────────────
    const header = scene.add.text(PADDING, PADDING, `${factionName.toUpperCase()} — INCOMING TRANSMISSION`, {
      fontFamily: FONT_FAMILY,
      fontSize: HEADER_SIZE,
      color: headerColor,
      alpha: 0.85,
    });

    const msgText = scene.add.text(PADDING, PADDING + 22, `"${message}"`, {
      fontFamily: FONT_FAMILY,
      fontSize: MESSAGE_SIZE,
      color: '#FFFFFF',
      wordWrap: { width: MAX_WIDTH - PADDING * 2 },
    });

    const cardWidth  = MAX_WIDTH;
    const cardHeight = PADDING + 22 + msgText.height + PADDING;

    // ── Background panel ───────────────────────────────────────────────────
    const bg = scene.add.rectangle(0, 0, cardWidth, cardHeight, bgColor, bgAlpha)
      .setOrigin(0, 0)
      .setStrokeStyle(1, borderColor, 0.7);

    // ── Container: upper-center of screen, fixed to camera ────────────────
    const cx = (scene.cameras.main.width - cardWidth) / 2;
    const cy = scene.cameras.main.height * 0.08;

    this.container = scene.add.container(cx, cy, [bg, header, msgText]);
    this.container.setScrollFactor(0);
    this.container.setDepth(210);
    this.container.setAlpha(0);

    // ── Animate in → hold → animate out ───────────────────────────────────
    scene.tweens.add({
      targets: this.container,
      alpha: 1,
      duration: FADE_IN_MS,
      ease: 'Sine.easeOut',
      onComplete: () => {
        this.dismissTimer = scene.time.delayedCall(DISPLAY_MS, () => this.dismiss());
      },
    });
  }

  /** Fade out and destroy early (e.g. if the scene shuts down). */
  public dismiss(): void {
    this.dismissTimer?.remove();
    this.dismissTimer = null;

    if (!this.container?.active) return;
    this.scene.tweens.add({
      targets: this.container,
      alpha: 0,
      duration: FADE_OUT_MS,
      ease: 'Sine.easeIn',
      onComplete: () => {
        this.container.destroy();
      },
    });
  }
}
