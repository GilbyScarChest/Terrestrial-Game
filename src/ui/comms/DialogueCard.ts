/**
 * DialogueCard.ts
 *
 * The main comms UI card that appears when an NPC answers a hail.
 * Rendered entirely on the Phaser canvas using GameObjects.
 *
 * Layout (screen-space, fixed to camera):
 *
 *  ┌──────────────────────────────────────────┐
 *  │  [FACTION NAME]          [standing badge] │  ← header bar
 *  ├──────────────────────────────────────────┤
 *  │                                          │
 *  │  NPC dialogue text (typewriter effect)   │  ← dialogue area
 *  │                                          │
 *  ├──────────────────────────────────────────┤
 *  │  [ Option 1 ]  [ Option 2 ]  [ Option 3 ]│  ← player options
 *  │  [ Option 4 ]                     [ ✕ ]  │
 *  └──────────────────────────────────────────┘
 *
 * The card is positioned at the bottom-centre of the screen,
 * similar to dialogue cards in Mass Effect / Starfield.
 */

import Phaser from 'phaser';
import { DialogueProfile, DialogueOption } from '../../systems/comms/DialogueProfileBuilder';

// ── Layout constants ─────────────────────────────────────────────────────────
const CARD_WIDTH       = 680;
const CARD_HEIGHT      = 280;
const PADDING          = 20;
const HEADER_HEIGHT    = 38;
const OPTIONS_HEIGHT   = 100;

// ── Visual style ─────────────────────────────────────────────────────────────
const BG_COLOR         = 0x020D0A;      // Very dark green-black
const BG_ALPHA         = 0.92;
const BORDER_COLOR     = 0x00FF88;
const BORDER_ALPHA     = 0.7;
const HEADER_BG        = 0x001A0D;
const FONT_FAMILY      = '"Courier New", monospace';
const TEXT_COLOR       = '#CCFFEE';
const HEADER_COLOR     = '#00FF88';
const OPTION_BG        = 0x001A0D;
const OPTION_HOVER_BG  = 0x003320;
const OPTION_BORDER    = 0x00FF88;
const OPTION_TEXT      = '#00FF88';
const STANDING_COLORS: Record<string, string> = {
  Allied:   '#00FF88',
  Friendly: '#88FFCC',
  Neutral:  '#AAAAAA',
  Hostile:  '#FF8800',
  Enemy:    '#FF2200',
};

// ── Callbacks ─────────────────────────────────────────────────────────────────
export interface DialogueCardCallbacks {
  onClose: () => void;
  onOptionSelected?: (optionId: string, result?: { type: string; data?: Record<string, unknown> }) => void;
}

export class DialogueCard {
  private scene: Phaser.Scene;
  private container: Phaser.GameObjects.Container;
  private dialogueText: Phaser.GameObjects.Text;
  private typewriterTimer: Phaser.Time.TimerEvent | null = null;
  private optionButtons: Phaser.GameObjects.Container[] = [];
  private callbacks: DialogueCardCallbacks;
  private profile: DialogueProfile;
  private btnMoveListener: ((pointer: Phaser.Input.Pointer) => void) | null = null;
  private btnClickListener: ((pointer: Phaser.Input.Pointer) => void) | null = null;

  constructor(
    scene: Phaser.Scene,
    profile: DialogueProfile,
    callbacks: DialogueCardCallbacks,
  ) {
    this.scene = scene;
    this.profile = profile;
    this.callbacks = callbacks;

    const sw = scene.cameras.main.width;
    const sh = scene.cameras.main.height;

    // Position card at bottom-centre, with a small margin from the bottom
    const cx = sw / 2;
    const cy = sh - CARD_HEIGHT / 2 - 24;

    // ── Background panel ──────────────────────────────────────────────────────
    const bg = scene.add.rectangle(0, 0, CARD_WIDTH, CARD_HEIGHT, BG_COLOR, BG_ALPHA)
      .setStrokeStyle(1.5, BORDER_COLOR, BORDER_ALPHA);

    // ── Header bar ────────────────────────────────────────────────────────────
    const headerBg = scene.add.rectangle(
      0,
      -CARD_HEIGHT / 2 + HEADER_HEIGHT / 2,
      CARD_WIDTH,
      HEADER_HEIGHT,
      HEADER_BG,
      1,
    );

    // Parse faction color for header accent line
    const factionHex = parseInt(profile.factionColor.replace('#', '0x'));
    const headerAccent = scene.add.rectangle(
      0,
      -CARD_HEIGHT / 2 + HEADER_HEIGHT,
      CARD_WIDTH,
      1.5,
      factionHex,
      0.8,
    );

    const factionLabel = scene.add.text(
      -CARD_WIDTH / 2 + PADDING,
      -CARD_HEIGHT / 2 + HEADER_HEIGHT / 2,
      profile.factionName.toUpperCase(),
      {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: HEADER_COLOR,
        fontStyle: 'bold',
      },
    ).setOrigin(0, 0.5);

    const standingColor = STANDING_COLORS[profile.standingStatus] ?? '#AAAAAA';
    const standingBadge = scene.add.text(
      CARD_WIDTH / 2 - PADDING,
      -CARD_HEIGHT / 2 + HEADER_HEIGHT / 2,
      `◆ ${profile.standingStatus.toUpperCase()}`,
      {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: standingColor,
      },
    ).setOrigin(1, 0.5);

    // ── Dialogue area ─────────────────────────────────────────────────────────
    const dialogueY = -CARD_HEIGHT / 2 + HEADER_HEIGHT + PADDING;

    this.dialogueText = scene.add.text(
      -CARD_WIDTH / 2 + PADDING,
      dialogueY,
      '',
      {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: TEXT_COLOR,
        wordWrap: { width: CARD_WIDTH - PADDING * 2 },
        lineSpacing: 4,
      },
    ).setOrigin(0, 0);

    // ── Separator line ────────────────────────────────────────────────────────
    const sepY = CARD_HEIGHT / 2 - OPTIONS_HEIGHT - PADDING / 2;
    const separator = scene.add.rectangle(0, sepY, CARD_WIDTH - PADDING * 2, 1, BORDER_COLOR, 0.3);

    // ── Assemble container ────────────────────────────────────────────────────
    this.container = scene.add.container(cx, cy, [
      bg,
      headerBg,
      headerAccent,
      factionLabel,
      standingBadge,
      this.dialogueText,
      separator,
    ]);
    this.container.setScrollFactor(0);
    this.container.setDepth(190);
    this.container.setAlpha(0);

    // Slide up and fade in
    this.container.y += 30;
    scene.tweens.add({
      targets: this.container,
      alpha: 1,
      y: cy,
      duration: 300,
      ease: 'Quad.out',
      onComplete: () => {
        // Show opening line then present options
        this.showDialogue(profile.openingLine, () => {
          this.renderOptions(profile.options);
        });
      },
    });
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  /**
   * Display new NPC dialogue text (typewriter effect) then run onDone.
   * Used both for the opening line and for option responses.
   */
  public showDialogue(text: string, onDone?: () => void): void {
    this.clearOptions();
    this.typewriterTimer?.remove();
    this.dialogueText.setText('');

    let charIndex = 0;

    this.typewriterTimer = this.scene.time.addEvent({
      delay: 22,
      repeat: text.length - 1,
      callback: () => {
        charIndex++;
        this.dialogueText.setText(text.slice(0, charIndex));
        if (charIndex >= text.length) {
          this.typewriterTimer = null;
          if (onDone) this.scene.time.delayedCall(150, onDone);
        }
      },
    });
  }

  /** Remove all GameObjects from the scene. */
  public destroy(): void {
    this.typewriterTimer?.remove();
    this.clearOptions();

    this.scene.tweens.add({
      targets: this.container,
      alpha: 0,
      y: this.container.y + 20,
      duration: 250,
      ease: 'Quad.in',
      onComplete: () => this.container.destroy(),
    });
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /**
   * Render the player's dialogue options as clickable buttons
   * in the lower section of the card.
   */
  private renderOptions(options: DialogueOption[]): void {
    this.clearOptions();
    const buttonW = (CARD_WIDTH - PADDING * 2 - 8) / 2 - 4; // 2-column layout
    const buttonH = 32;
    const colGap = 8;
    const rowGap = 6;

    // Screen-space bounds for each button — used for manual hit testing.
    // setInteractive() on children of a setScrollFactor(0) container is broken
    // when the camera has scrolled: hit areas are world-space but rendering is
    // screen-space. We use pointer.x/y (always screen-space) instead.
    type BtnData = {
      option: DialogueOption;
      btnBg: Phaser.GameObjects.Rectangle;
      btnText: Phaser.GameObjects.Text;
      left: number; top: number; right: number; bottom: number;
    };
    const btnData: BtnData[] = [];

    // Lay out buttons in a 2-column grid, anchored to the BOTTOM of the card.
    // by = center of button in container-local coordinates (card center = 0,0).
    // Expanding: CARD_HEIGHT/2 - OPTIONS_HEIGHT + PADDING/2 + buttonH/2 + row*(buttonH+rowGap)
    // For row 0 this gives +66, which is well below the dialogue text area (-82 to ~+20).
    options.forEach((option, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);

      const bx = -CARD_WIDTH / 2 + PADDING + col * (buttonW + colGap) + buttonW / 2;
      const by = CARD_HEIGHT / 2 - OPTIONS_HEIGHT + PADDING / 2 + buttonH / 2 + row * (buttonH + rowGap);

      const btnBg = this.scene.add.rectangle(bx, by, buttonW, buttonH, OPTION_BG, 1)
        .setStrokeStyle(1, OPTION_BORDER, 0.5);

      const btnText = this.scene.add.text(bx, by, option.label, {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: OPTION_TEXT,
        wordWrap: { width: buttonW - 12 },
        align: 'center',
      }).setOrigin(0.5, 0.5);

      const btnContainer = this.scene.add.container(0, 0, [btnBg, btnText]);

      // Container is at (cx, cy) in screen space (setScrollFactor(0)); btnBg
      // is at container-local (bx, by) with center origin, so screen bounds:
      btnData.push({
        option,
        btnBg,
        btnText,
        left:   this.container.x + bx - buttonW / 2,
        right:  this.container.x + bx + buttonW / 2,
        top:    this.container.y + by - buttonH / 2,
        bottom: this.container.y + by + buttonH / 2,
      });

      this.container.add(btnContainer);
      this.optionButtons.push(btnContainer);
    });

    // ── Scene-level pointer handlers ──────────────────────────────────────────
    let hoveredBtn: BtnData | null = null;

    this.btnMoveListener = (pointer: Phaser.Input.Pointer) => {
      const hit = btnData.find(b =>
        pointer.x >= b.left && pointer.x <= b.right &&
        pointer.y >= b.top  && pointer.y <= b.bottom
      ) ?? null;

      if (hit !== hoveredBtn) {
        if (hoveredBtn) {
          hoveredBtn.btnBg.setFillStyle(OPTION_BG, 1);
          hoveredBtn.btnBg.setStrokeStyle(1, OPTION_BORDER, 0.5);
          hoveredBtn.btnText.setColor(OPTION_TEXT);
        }
        if (hit) {
          hit.btnBg.setFillStyle(OPTION_HOVER_BG, 1);
          hit.btnBg.setStrokeStyle(1, OPTION_BORDER, 1.0);
          hit.btnText.setColor('#FFFFFF');
          this.scene.game.canvas.style.cursor = 'pointer';
        } else {
          this.scene.game.canvas.style.cursor = '';
        }
        hoveredBtn = hit;
      }
    };
    this.scene.input.on('pointermove', this.btnMoveListener);

    this.btnClickListener = (pointer: Phaser.Input.Pointer) => {
      const hit = btnData.find(b =>
        pointer.x >= b.left && pointer.x <= b.right &&
        pointer.y >= b.top  && pointer.y <= b.bottom
      ) ?? null;
      if (hit) {
        this.selectOption(hit.option);
      }
    };
    this.scene.input.on('pointerdown', this.btnClickListener);

    // Fade options in
    this.optionButtons.forEach((btn, i) => {
      btn.setAlpha(0);
      this.scene.tweens.add({
        targets: btn,
        alpha: 1,
        duration: 150,
        delay: i * 40,
      });
    });
  }

  /** Handle player selecting a dialogue option. */
  private selectOption(option: DialogueOption): void {
    // Dim buttons while NPC is responding
    this.clearOptions();

    // Show the NPC's response
    this.showDialogue(option.npcResponse, () => {
      if (option.closesDialogue) {
        this.callbacks.onClose();
        return;
      }

      // If the option has follow-up options, show those; otherwise show base options
      const nextOptions = option.followUpOptions ?? this.profile.options;
      this.renderOptions(nextOptions);
    });

    // Emit result to CommsManager
    if (option.result) {
      this.callbacks.onOptionSelected?.(option.id, option.result);
    }
  }

  /** Remove all option buttons from the container. */
  private clearOptions(): void {
    for (const btn of this.optionButtons) {
      this.container.remove(btn, true);
    }
    this.optionButtons = [];

    if (this.btnMoveListener) {
      this.scene.input.off('pointermove', this.btnMoveListener);
      this.btnMoveListener = null;
      this.scene.game.canvas.style.cursor = '';
    }
    if (this.btnClickListener) {
      this.scene.input.off('pointerdown', this.btnClickListener);
      this.btnClickListener = null;
    }
  }
}
