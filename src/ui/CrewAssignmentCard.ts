import Phaser from 'phaser';
import {
  ShipCrewMember,
  ShipCrewSpecialty,
  SeniorStaffPosition,
  SeniorStaffAssignments,
} from '../types/game';

// ── Constants ─────────────────────────────────────────────────────────────────

const POSITIONS: SeniorStaffPosition[] = [
  'Navigator',
  'Pilot',
  'Science Officer',
  'Comms Officer',
  'Tactical Officer',
  'First Officer',
  'Chief Medical Officer',
  'Chief Engineer',
  'Transporter Chief',
];

const POSITION_BONUS: Record<SeniorStaffPosition, { specialty: ShipCrewSpecialty; text: string }> = {
  'Navigator':             { specialty: 'Pilot',     text: '+10% autopilot speed' },
  'Pilot':                 { specialty: 'Pilot',     text: '+10% maneuverability' },
  'Science Officer':       { specialty: 'Scientist', text: 'Scan range +20%' },
  'Comms Officer':         { specialty: 'Linguist',  text: '+15% faction standing gains' },
  'Tactical Officer':      { specialty: 'Gunner',    text: '+10% weapon damage' },
  'First Officer':         { specialty: 'Soldier',   text: '+5% all combat stats' },
  'Chief Medical Officer': { specialty: 'Doctor',    text: 'Crew survive hits (3% mortality)' },
  'Chief Engineer':        { specialty: 'Engineer',  text: '+10% shield recharge rate' },
  'Transporter Chief':     { specialty: 'Engineer',  text: 'Salvage speed +20%' },
};

const SPECIALTY_ICONS: Record<ShipCrewSpecialty, string> = {
  Engineer:  '⚙',
  Scientist: '🔬',
  Pilot:     '✈',
  Soldier:   '⚔',
  Gunner:    '🎯',
  Linguist:  '📡',
  Medic:     '✚',
  Doctor:    '⚕',
};

const CAROUSEL_VISIBLE = 8;
const MAX_CREW_CAPACITY = 60;

// ── CSS ───────────────────────────────────────────────────────────────────────

const STYLES = `
#ca-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 3000;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.3s ease;
}
#ca-overlay.ca-visible {
  opacity: 1;
  pointer-events: all;
}
#ca-card {
  width: 90vw;
  height: 90vh;
  max-width: 1200px;
  background: rgba(0, 5, 15, 0.92);
  border: 1px solid rgba(0, 200, 255, 0.3);
  box-shadow: 0 0 60px rgba(0, 180, 255, 0.12), inset 0 0 80px rgba(0, 20, 50, 0.15);
  display: flex;
  flex-direction: column;
  font-family: 'Courier New', 'Lucida Console', monospace;
  color: #7ec8e3;
  overflow: hidden;
}

/* ── Header ── */
#ca-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 20px;
  background: rgba(0, 15, 35, 0.7);
  border-bottom: 1px solid rgba(0, 200, 255, 0.2);
  flex-shrink: 0;
}
#ca-title {
  font-size: 18px;
  font-weight: bold;
  color: #00cfff;
  text-shadow: 0 0 12px rgba(0, 207, 255, 0.5);
  letter-spacing: 3px;
  text-transform: uppercase;
}
#ca-header-right {
  display: flex;
  align-items: center;
  gap: 20px;
}
#ca-crew-count {
  font-size: 12px;
  color: #5a9ab5;
  letter-spacing: 1px;
}
#ca-crew-count .ca-count-alive {
  color: #44ff99;
  font-weight: bold;
}
#ca-close-btn {
  background: rgba(0, 40, 80, 0.6);
  border: 1px solid rgba(0, 200, 255, 0.3);
  color: #7ec8e3;
  font-family: inherit;
  font-size: 13px;
  padding: 5px 14px;
  cursor: pointer;
  letter-spacing: 1px;
  transition: background 0.15s;
}
#ca-close-btn:hover { background: rgba(0, 80, 140, 0.7); color: #00cfff; }

/* ── Bridge section ──
   5 cols, 3 rows. Explicit 125px row heights so the bridge never grows
   when crew cards are inserted — carousel always has room below.
   Row 1: .   nav  .   pil  .    — nav above tac, pil above cmo
   Row 2: sci  tac  fo  cmo  com
   Row 3: .    .   cen  tra  .   — cen between tac/fo, tra between fo/cmo
── */
#ca-bridge {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: 1fr 1fr 1fr 1fr 1fr;
  grid-template-rows: 125px 125px 125px;
  grid-template-areas:
    ". nav . pil ."
    "sci tac fo cmo com"
    ". . cen tra .";
  gap: 10px;
  padding: 12px 24px 10px;
  align-items: stretch;
  justify-items: center;
  background: rgba(0, 8, 22, 0.5);
  border-bottom: 1px solid rgba(0, 200, 255, 0.15);
  transform: translateZ(0);
  contain: layout style;
}

/* ── Slot ── */
.ca-slot {
  width: 115px;
  height: 125px;
  background: rgba(0, 20, 50, 0.6);
  border: 1px dashed rgba(0, 200, 255, 0.25);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 5px;
  box-sizing: border-box;
  overflow: hidden;
  /* No CSS transition — transitions during drag cause significant frame lag */
}
.ca-slot.drag-over {
  border: 1px solid rgba(0, 200, 255, 0.9);
  box-shadow: 0 0 14px rgba(0, 200, 255, 0.35);
}
.ca-slot.bonus-active {
  border: 1px solid #00FF64;
  box-shadow: 0 0 12px rgba(0, 255, 100, 0.45);
}
.ca-slot-label {
  font-size: 8px;
  color: #3a6070;
  text-transform: uppercase;
  letter-spacing: 1px;
  text-align: center;
  margin-bottom: 3px;
  width: 100%;
  flex-shrink: 0;
  pointer-events: none;
}
.ca-slot-empty-hint {
  font-size: 9px;
  color: #2a4050;
  text-align: center;
  margin-top: 4px;
  pointer-events: none;
}
.ca-bonus-text {
  font-size: 7px;
  color: #00FF64;
  text-align: center;
  margin-top: 2px;
  line-height: 1.3;
  pointer-events: none;
}

/* Grid area assignments */
.ca-slot[data-pos="Navigator"]             { grid-area: nav; }
.ca-slot[data-pos="Pilot"]                 { grid-area: pil; }
.ca-slot[data-pos="Science Officer"]       { grid-area: sci; }
.ca-slot[data-pos="Comms Officer"]         { grid-area: com; }
.ca-slot[data-pos="Tactical Officer"]      { grid-area: tac; }
.ca-slot[data-pos="First Officer"]         { grid-area: fo; }
.ca-slot[data-pos="Chief Medical Officer"] { grid-area: cmo; }
.ca-slot[data-pos="Chief Engineer"]        { grid-area: cen; }
.ca-slot[data-pos="Transporter Chief"]     { grid-area: tra; }

/* ── Crew card — shared between bridge slots and carousel ── */
.ca-crew-card {
  width: 103px;
  background: rgba(0, 30, 60, 0.85);
  border: 1px solid rgba(0, 200, 255, 0.3);
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  cursor: grab;
  user-select: none;
  box-sizing: border-box;
  flex-shrink: 0;
  position: relative; /* needed for z-index on hover */
}
.ca-crew-card.deceased {
  filter: grayscale(100%);
  opacity: 0.55;
  cursor: default;
}
/* Carousel-only hover lift — card jumps up and scales like a hand of cards */
#ca-carousel-drop-zone .ca-crew-card {
  transition: transform 0.13s ease, box-shadow 0.13s ease;
}
#ca-carousel-drop-zone .ca-crew-card:hover {
  transform: translateY(-9px) scale(1.07);
  box-shadow: 0 10px 22px rgba(0, 180, 255, 0.35);
  z-index: 10;
}

/* All inner nodes are pointer-events:none so drag events don't cascade
   through children and trigger spurious enter/leave on parent slots */
.ca-crew-portrait {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: rgba(0, 80, 120, 0.5);
  border: 1px solid rgba(0, 200, 255, 0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  margin-bottom: 1px;
  align-self: center;
  pointer-events: none;
}
.ca-crew-name {
  font-size: 9px;
  color: #00cfff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: center;
  pointer-events: none;
}
.ca-crew-specialty {
  font-size: 8px;
  color: #5a9ab5;
  text-transform: uppercase;
  letter-spacing: 1px;
  text-align: center;
  pointer-events: none;
}
.ca-crew-rank {
  font-size: 8px;
  color: #7ec8e3;
  text-align: center;
  pointer-events: none;
}
.ca-deceased-label {
  font-size: 8px;
  color: #ff4444;
  text-align: center;
  margin-top: 1px;
  pointer-events: none;
}
.ca-laytorest-btn {
  margin-top: 3px;
  background: rgba(130, 0, 0, 0.88);
  border: 1px solid rgba(255, 90, 90, 0.8);
  color: #ffcccc;
  text-shadow: 0 0 6px rgba(255, 120, 120, 0.85);
  box-shadow: 0 0 8px rgba(220, 0, 0, 0.5), inset 0 0 6px rgba(180, 0, 0, 0.35);
  font-family: inherit;
  font-size: 8px;
  padding: 3px 0;
  cursor: pointer;
  letter-spacing: 0.5px;
  width: 100%;
  transition: background 0.15s, box-shadow 0.15s;
}
.ca-laytorest-btn:hover {
  background: rgba(190, 0, 0, 0.95);
  color: #fff0f0;
  box-shadow: 0 0 16px rgba(255, 60, 60, 0.65), inset 0 0 8px rgba(200, 0, 0, 0.45);
}

/* ── Carousel section ── */
#ca-carousel-section {
  flex: 1;
  min-height: 0; /* allow flex item to shrink below content size if needed */
  display: flex;
  flex-direction: column;
  padding: 10px 24px 12px;
  gap: 6px;
  background: rgba(0, 4, 12, 0.6);
  overflow: hidden;
}
/* Carousel header: title on left, page dots on right — inline, no extra row */
#ca-carousel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}
#ca-carousel-label {
  font-size: 10px;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #3a6070;
}
#ca-carousel-dots {
  font-size: 9px;
  color: #2a4050;
  letter-spacing: 4px;
  line-height: 1;
}
#ca-carousel-dots .ca-dot-active { color: #00cfff; }

#ca-carousel-row {
  display: flex;
  align-items: flex-end; /* align cards to bottom of row so they lift upward */
  gap: 10px;
  flex: 1;
  min-height: 0;
  /* Top padding gives lift-animation room so hovering cards aren't clipped */
  padding-top: 12px;
  overflow: visible;
}
.ca-arrow-btn {
  background: rgba(0, 40, 80, 0.6);
  border: 1px solid rgba(0, 200, 255, 0.25);
  color: #7ec8e3;
  font-family: inherit;
  font-size: 20px;
  width: 36px;
  height: 44px;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s;
  display: flex;
  align-items: center;
  justify-content: center;
}
.ca-arrow-btn:hover { background: rgba(0, 80, 140, 0.7); color: #00cfff; }
.ca-arrow-btn:disabled { opacity: 0.3; cursor: default; }
#ca-carousel-drop-zone {
  display: flex;
  gap: 8px;
  flex: 1;
  align-items: flex-end;
  overflow: visible; /* must be visible so hover-lift cards show above row top */
}
`;

// ── Class ─────────────────────────────────────────────────────────────────────

export class CrewAssignmentCard {
  private overlay!: HTMLDivElement;
  private isVisible = false;
  get visible(): boolean { return this.isVisible; }
  private carouselOffset = 0;
  /** Bridge slot currently under the drag cursor. Updated only when it changes. */
  private currentDragSlot: HTMLElement | null = null;
  /** True when a requestAnimationFrame is already queued for dragover DOM work. */
  private dragRafPending = false;
  /** Latest dragover event.target — read inside the queued rAF callback. */
  private dragoverTarget: HTMLElement | null = null;
  /** Whether this card called scene.pause() — ensures symmetric resume. */
  private pausedScene = false;

  constructor(
    private readonly phaserScene: Phaser.Scene,
    private getCrewRoster: () => ShipCrewMember[],
    private getSeniorStaff: () => SeniorStaffAssignments,
    private onAssign: (pos: SeniorStaffPosition, crewId: string) => void,
    private onUnassign: (pos: SeniorStaffPosition) => void,
    private onLayToRest: (crewId: string) => void,
  ) {
    this.injectStyles();
    this.buildDOM();
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  show(): void {
    if (this.isVisible) return; // already open — avoid double-pausing the scene
    this.carouselOffset = 0;
    this.render();
    this.overlay.classList.add('ca-visible');
    this.isVisible = true;
    // Pause the game scene so the card gets full CPU budget — HTML DOM events
    // are independent of Phaser's loop and continue to work while paused.
    this.phaserScene.scene.pause();
    this.pausedScene = true;
  }

  hide(): void {
    this.overlay.classList.remove('ca-visible');
    this.isVisible = false;
    if (this.pausedScene) {
      this.phaserScene.scene.resume();
      this.pausedScene = false;
    }
  }

  toggle(): void {
    if (this.isVisible) { this.hide(); } else { this.show(); }
  }

  refresh(): void {
    if (this.isVisible) this.render();
  }

  // ── DOM Construction ────────────────────────────────────────────────────────

  private injectStyles(): void {
    if (document.getElementById('ca-styles')) return;
    const style = document.createElement('style');
    style.id = 'ca-styles';
    style.textContent = STYLES;
    document.head.appendChild(style);
  }

  private buildDOM(): void {
    this.overlay = document.createElement('div');
    this.overlay.id = 'ca-overlay';
    this.overlay.innerHTML = this.buildShell();
    document.body.appendChild(this.overlay);

    this.overlay.querySelector('#ca-close-btn')!.addEventListener('click', () => this.hide());
    this.overlay.querySelector('#ca-arrow-left')!.addEventListener('click', () => this.shiftCarousel(-1));
    this.overlay.querySelector('#ca-arrow-right')!.addEventListener('click', () => this.shiftCarousel(1));

    this.setupDragListeners();
  }

  private buildShell(): string {
    const slots = POSITIONS.map(pos => `
      <div class="ca-slot" data-pos="${pos}">
        <div class="ca-slot-label">${pos}</div>
        <div class="ca-slot-empty-hint">— empty —</div>
      </div>
    `).join('');

    return `
      <div id="ca-card">
        <div id="ca-header">
          <div id="ca-title">⬡ Crew Assignments</div>
          <div id="ca-header-right">
            <div id="ca-crew-count">Crew: <span class="ca-count-alive">50</span> / ${MAX_CREW_CAPACITY}</div>
            <button id="ca-close-btn">[Close]</button>
          </div>
        </div>
        <div id="ca-bridge">${slots}</div>
        <div id="ca-carousel-section">
          <div id="ca-carousel-header">
            <span id="ca-carousel-label">— Crew Roster —</span>
            <div id="ca-carousel-dots"></div>
          </div>
          <div id="ca-carousel-row">
            <button class="ca-arrow-btn" id="ca-arrow-left">&#9664;</button>
            <div id="ca-carousel-drop-zone"></div>
            <button class="ca-arrow-btn" id="ca-arrow-right">&#9654;</button>
          </div>
        </div>
      </div>
    `;
  }

  // ── Drag & Drop — event delegation, set up once ─────────────────────────────

  private setupDragListeners(): void {
    const bridge = this.overlay.querySelector<HTMLElement>('#ca-bridge')!;
    const carouselSection = this.overlay.querySelector<HTMLElement>('#ca-carousel-section')!;

    // dragover fires at pointer-move rate (~60–120 Hz).
    // e.preventDefault() + dropEffect must be set immediately (controls drop cursor).
    // All DOM work (closest() traversal + class toggle) is deferred to the next
    // animation frame via rAF, capped at display refresh rate, and only applied
    // when the hovered slot actually changes — minimising layout/style recalcs.
    bridge.addEventListener('dragover', e => {
      e.preventDefault();
      (e as DragEvent).dataTransfer!.dropEffect = 'move';
      this.dragoverTarget = e.target as HTMLElement;
      if (!this.dragRafPending) {
        this.dragRafPending = true;
        requestAnimationFrame(() => {
          this.dragRafPending = false;
          const slot = this.dragoverTarget?.closest<HTMLElement>('.ca-slot') ?? null;
          if (slot !== this.currentDragSlot) {
            if (this.currentDragSlot) this.currentDragSlot.classList.remove('drag-over');
            this.currentDragSlot = slot;
            if (slot) slot.classList.add('drag-over');
          }
        });
      }
    });

    // Only clear the highlight when the cursor leaves the bridge entirely.
    bridge.addEventListener('dragleave', e => {
      if (!bridge.contains(e.relatedTarget as Node)) {
        if (this.currentDragSlot) this.currentDragSlot.classList.remove('drag-over');
        this.currentDragSlot = null;
      }
    });

    bridge.addEventListener('drop', e => {
      e.preventDefault();
      const slot = this.currentDragSlot ?? (e.target as HTMLElement).closest<HTMLElement>('.ca-slot');
      if (this.currentDragSlot) this.currentDragSlot.classList.remove('drag-over');
      this.currentDragSlot = null;
      if (!slot) return;

      const pos = slot.dataset.pos as SeniorStaffPosition;
      const raw = (e as DragEvent).dataTransfer?.getData('text/plain') ?? '';
      const parts = raw.split('::');
      const crewId = parts[0];
      const sourceType = parts[1];
      const sourcePos = parts.slice(2).join('::'); // multi-word names preserved

      if (!crewId) return;

      // If moving from another bridge slot, free the source slot first
      if (sourceType === 'bridge' && sourcePos && sourcePos !== pos) {
        this.onUnassign(sourcePos as SeniorStaffPosition);
      }

      // Evict whoever was already sitting in the target slot
      const current = this.getSeniorStaff();
      if (current[pos] && current[pos] !== crewId) {
        this.onUnassign(pos);
      }

      this.onAssign(pos, crewId);
      this.render();
    });

    // Carousel section: accept drops from bridge slots (returns crew to roster)
    carouselSection.addEventListener('dragover', e => {
      const onSlot = (e.target as HTMLElement).closest('.ca-slot');
      if (!onSlot) e.preventDefault();
    });
    carouselSection.addEventListener('drop', e => {
      e.preventDefault();
      const raw = (e as DragEvent).dataTransfer?.getData('text/plain') ?? '';
      const parts = raw.split('::');
      const sourceType = parts[1];
      const sourcePos = parts.slice(2).join('::');
      if (sourceType === 'bridge' && sourcePos) {
        this.onUnassign(sourcePos as SeniorStaffPosition);
        this.render();
      }
    });
  }

  // ── Rendering ───────────────────────────────────────────────────────────────

  private render(): void {
    const crew = this.getCrewRoster();
    const staff = this.getSeniorStaff();
    const assignedIds = new Set(Object.values(staff).filter(Boolean) as string[]);

    // Crew counter
    const aliveCount = crew.filter(c => c.status === 'active').length;
    const countEl = this.overlay.querySelector('#ca-crew-count');
    if (countEl) countEl.innerHTML = `Crew: <span class="ca-count-alive">${aliveCount}</span> / ${MAX_CREW_CAPACITY}`;

    // Bridge slots
    POSITIONS.forEach(pos => {
      const slot = this.overlay.querySelector<HTMLElement>(`.ca-slot[data-pos="${pos}"]`);
      if (!slot) return;

      const assignedId = staff[pos];
      const assignedCrew = assignedId ? crew.find(c => c.id === assignedId) : undefined;
      const bonus = POSITION_BONUS[pos];
      const hasBonus = !!assignedCrew && assignedCrew.specialty === bonus.specialty;

      slot.innerHTML = `<div class="ca-slot-label">${pos}</div>`;
      slot.classList.remove('bonus-active', 'drag-over');

      if (assignedCrew) {
        slot.classList.toggle('bonus-active', hasBonus);
        slot.appendChild(this.buildCard(assignedCrew, 'bridge', pos));
        if (hasBonus) {
          const bt = document.createElement('div');
          bt.className = 'ca-bonus-text';
          bt.textContent = bonus.text;
          slot.appendChild(bt);
        }
      } else {
        const hint = document.createElement('div');
        hint.className = 'ca-slot-empty-hint';
        hint.textContent = '— empty —';
        slot.appendChild(hint);
      }
    });

    // Carousel
    const carouselCrew = crew.filter(c => !assignedIds.has(c.id));
    const total = carouselCrew.length;
    this.carouselOffset = Math.max(0, Math.min(this.carouselOffset, Math.max(0, total - CAROUSEL_VISIBLE)));
    const visible = carouselCrew.slice(this.carouselOffset, this.carouselOffset + CAROUSEL_VISIBLE);

    const dropZone = this.overlay.querySelector<HTMLElement>('#ca-carousel-drop-zone')!;
    dropZone.innerHTML = '';
    visible.forEach(c => dropZone.appendChild(this.buildCard(c, 'carousel')));
    for (let i = visible.length; i < CAROUSEL_VISIBLE; i++) {
      const ph = document.createElement('div');
      ph.style.cssText = 'width:103px;flex-shrink:0;';
      dropZone.appendChild(ph);
    }

    // Arrow states
    const leftBtn = this.overlay.querySelector<HTMLButtonElement>('#ca-arrow-left')!;
    const rightBtn = this.overlay.querySelector<HTMLButtonElement>('#ca-arrow-right')!;
    leftBtn.disabled = this.carouselOffset === 0;
    rightBtn.disabled = total <= CAROUSEL_VISIBLE || this.carouselOffset >= total - CAROUSEL_VISIBLE;

    // Page dots — inline with the carousel header label
    const totalPages = Math.max(1, Math.ceil(total / CAROUSEL_VISIBLE));
    const currentPage = Math.floor(this.carouselOffset / CAROUSEL_VISIBLE);
    const dotsEl = this.overlay.querySelector<HTMLElement>('#ca-carousel-dots')!;
    dotsEl.innerHTML = Array.from({ length: totalPages }, (_, i) =>
      `<span class="${i === currentPage ? 'ca-dot-active' : ''}">●</span>`
    ).join(' ');
  }

  // ── Card element builder ────────────────────────────────────────────────────

  private buildCard(
    crew: ShipCrewMember,
    source: 'carousel' | 'bridge',
    pos?: SeniorStaffPosition,
  ): HTMLDivElement {
    const card = document.createElement('div');
    card.className = `ca-crew-card${crew.status === 'deceased' ? ' deceased' : ''}`;
    card.dataset.crewId = crew.id;

    const icon = SPECIALTY_ICONS[crew.specialty] ?? '★';
    card.innerHTML = `
      <div class="ca-crew-portrait">${icon}</div>
      <div class="ca-crew-name" title="${esc(crew.name)}">${esc(crew.name)}</div>
      <div class="ca-crew-specialty">${esc(crew.specialty)}</div>
      <div class="ca-crew-rank">${esc(crew.rank)}</div>
      ${crew.status === 'deceased' ? `
        <div class="ca-deceased-label">† KIA</div>
        <button class="ca-laytorest-btn">[Lay To Rest]</button>
      ` : ''}
    `;

    if (crew.status === 'deceased') {
      card.querySelector<HTMLButtonElement>('.ca-laytorest-btn')!.addEventListener('click', e => {
        e.stopPropagation();
        this.hide();
        this.onLayToRest(crew.id);
      });
    }

    if (crew.status === 'active') {
      card.draggable = true;
      card.addEventListener('dragstart', e => {
        const payload = source === 'bridge' && pos
          ? `${crew.id}::bridge::${pos}`
          : `${crew.id}::carousel`;
        e.dataTransfer!.setData('text/plain', payload);
        e.dataTransfer!.effectAllowed = 'move';
        // Replace the default ghost (browser snapshot of the full card, including
        // expensive filter/box-shadow recalc) with a tiny text label. This
        // eliminates the main source of drag-start jank.
        const ghost = document.createElement('div');
        ghost.style.cssText = [
          'position:fixed', 'top:-9999px', 'left:0',
          'background:rgba(0,30,60,0.92)',
          'border:1px solid rgba(0,200,255,0.55)',
          'color:#00cfff',
          'font-family:Courier New,monospace',
          'font-size:10px',
          'padding:4px 10px',
          'pointer-events:none',
          'white-space:nowrap',
          'z-index:99999',
        ].join(';');
        ghost.textContent = `${SPECIALTY_ICONS[crew.specialty] ?? '★'} ${crew.name}`;
        document.body.appendChild(ghost);
        e.dataTransfer!.setDragImage(ghost, 30, 10);
        requestAnimationFrame(() => ghost.remove());
      });
    }

    return card;
  }

  // ── Carousel navigation ─────────────────────────────────────────────────────

  private shiftCarousel(delta: number): void {
    const crew = this.getCrewRoster();
    const staff = this.getSeniorStaff();
    const assignedIds = new Set(Object.values(staff).filter(Boolean) as string[]);
    const total = crew.filter(c => !assignedIds.has(c.id)).length;
    const maxOffset = Math.max(0, total - CAROUSEL_VISIBLE);
    this.carouselOffset = Math.max(0, Math.min(this.carouselOffset + delta * CAROUSEL_VISIBLE, maxOffset));
    this.render();
  }
}

// ── Utility ───────────────────────────────────────────────────────────────────

function esc(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
