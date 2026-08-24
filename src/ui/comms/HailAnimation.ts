/**
 * HailAnimation.ts
 *
 * Renders the "Hailing frequencies open" flashing text animation
 * and the NPC refusal message as Phaser GameObjects drawn on the canvas.
 *
 * Lives in screen space (fixed to camera) by using setScrollFactor(0).
 *
 * Timeline:
 *  1. "HAILING FREQUENCIES OPEN" appears letter by letter (typewriter, ~800ms)
 *  2. Text flashes 3× (on/off at 400ms intervals)
 *  3. onComplete callback fires — CommsManager decides what happens next
 *  4. If refused: text changes to refusal line, fades out, onRefusalDone fires
 */

import Phaser from 'phaser';

const HAIL_COLOR       = '#00FF88';   // Green comms colour — classic sci-fi
const REFUSAL_COLOR    = '#FF4444';   // Red for rejection
const FONT_FAMILY      = '"Courier New", monospace';
const FONT_SIZE        = '18px';
const FLASH_COUNT      = 3;
const FLASH_INTERVAL   = 350;         // ms per flash half-cycle
const TYPEWRITER_DELAY = 40;          // ms per character

export class HailAnimation {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private textObj: Phaser.GameObjects.Text;
  private bgRect: Phaser.GameObjects.Rectangle;
  private flashTween: Phaser.Tweens.Tween | null = null;
  private typewriterTimer: Phaser.Time.TimerEvent | null = null;

  constructor(scene: Phaser.Scene) {
    this.scene = scene;

    const cx = scene.cameras.main.width / 2;
    const cy = scene.cameras.main.height * 0.35; // Upper-centre feels right for comms

    // Semi-transparent backing panel
    this.bgRect = scene.add.rectangle(0, 0, 420, 48, 0x001A0D, 0.85)
      .setStrokeStyle(1, 0x00FF88, 0.6);

    // Main text object
    this.textObj = scene.add.text(0, 0, '', {
      fontFamily: FONT_FAMILY,
      fontSize: FONT_SIZE,
      color: HAIL_COLOR,
      align: 'center',
    }).setOrigin(0.5, 0.5);

    // Group them into a container fixed to the camera
    this.container = scene.add.container(cx, cy, [this.bgRect, this.textObj]);
    this.container.setScrollFactor(0);
    this.container.setDepth(200); // Above most game UI
    this.container.setAlpha(0);
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  /**
   * Play the full hail animation.
   * @param onComplete Fires after the flash sequence ends — CommsManager
   *                   calls this to decide if the NPC responds.
   */
  public play(onComplete: () => void): void {
    const fullText = 'HAILING FREQUENCIES OPEN';

    // Fade the container in
    this.scene.tweens.add({
      targets: this.container,
      alpha: 1,
      duration: 200,
      onComplete: () => this.typewrite(fullText, () => this.flash(onComplete)),
    });
  }

  /**
   * Show a refusal message then fade out.
   * Call this after play()'s onComplete fires if the NPC won't respond.
   */
  public showRefusal(factionName: string, onDone: () => void): void {
    const refusalLines = [
      `${factionName.toUpperCase()} SHIP IS NOT RESPONDING`,
      'NO RESPONSE ON ANY FREQUENCY',
      `${factionName.toUpperCase()} DISREGARDS YOUR HAIL`,
    ];
    const line = refusalLines[Math.floor(Math.random() * refusalLines.length)];

    this.flashTween?.stop();

    this.textObj.setText(line);
    this.textObj.setColor(REFUSAL_COLOR);

    // Resize backing rect to fit new text
    this.bgRect.setSize(this.textObj.width + 40, 48);

    // Hold for a beat, then fade out
    this.scene.time.delayedCall(1400, () => {
      this.scene.tweens.add({
        targets: this.container,
        alpha: 0,
        duration: 400,
        onComplete: onDone,
      });
    });
  }

  /** Remove all GameObjects from the scene. */
  public destroy(): void {
    this.flashTween?.stop();
    this.typewriterTimer?.remove();
    this.container.destroy();
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /** Typewriter effect — reveals one character at a time. */
  private typewrite(fullText: string, onDone: () => void): void {
    let charIndex = 0;

    this.typewriterTimer = this.scene.time.addEvent({
      delay: TYPEWRITER_DELAY,
      repeat: fullText.length - 1,
      callback: () => {
        charIndex++;
        this.textObj.setText(fullText.slice(0, charIndex));
        // Resize backing rect dynamically
        this.bgRect.setSize(Math.max(this.textObj.width + 40, 280), 48);

        if (charIndex >= fullText.length) {
          this.typewriterTimer = null;
          // Small pause before flashing
          this.scene.time.delayedCall(300, onDone);
        }
      },
    });
  }

  /**
   * Flash the text on/off FLASH_COUNT times, then call onComplete.
   * Uses a simple timer loop rather than a tween for precise on/off control.
   */
  private flash(onComplete: () => void): void {
    let flashes = 0;
    const maxFlashes = FLASH_COUNT * 2; // Each "flash" = one hide + one show

    const toggle = this.scene.time.addEvent({
      delay: FLASH_INTERVAL,
      repeat: maxFlashes - 1,
      callback: () => {
        flashes++;
        this.textObj.setVisible(flashes % 2 === 0);

        if (flashes >= maxFlashes) {
          this.textObj.setVisible(true);
          // Short pause then hand off to CommsManager
          this.scene.time.delayedCall(200, onComplete);
        }
      },
    });

    // Hold reference so we can cancel if destroyed early
    this.flashTween = null; // Not a tween but stored for cleanup parity
    // Store the timer event for cleanup
    (this as any)._flashTimer = toggle;
  }
}
