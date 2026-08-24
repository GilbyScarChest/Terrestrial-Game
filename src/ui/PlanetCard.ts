import { Planet, PlanetCardData, Mission, CrewMember, NewsArticle, CargoSlot, ItemType } from '../types/game';
import { MarketSystem, MarketState } from '../systems/MarketSystem';
import { BarterSystem, BarterOffer } from '../systems/BarterSystem';
import { MARKET_CONFIGS, ITEM_INFO, ItemId, MarketType, MarketEntry, TRADE_VALUES } from '../data/EconomyConfig';
import { CraftingSystem } from '../systems/CraftingSystem';
import { InventorySystem } from '../systems/InventorySystem';
import { FactionManager } from '../systems/FactionManager';

export interface PlanetSpriteInfo {
  image: HTMLImageElement;
  frameSize: number;   // 100 for standard, 300 for Gas Giant Type 2
  frameCount: number;  // 150
  cols: number;        // 50
  fps: number;         // 12
  startFrame: number;  // current animation frame from Phaser
}

// ── CSS ───────────────────────────────────────────────────────────────────────

const STYLES = `
#pc-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.4s ease;
}
#pc-overlay.pc-visible {
  opacity: 1;
  pointer-events: all;
}
#pc-card {
  width: 90vw;
  height: 90vh;
  max-width: 1200px;
  background: rgba(0, 5, 15, 0.35);
  border: 1px solid rgba(0, 200, 255, 0.25);
  box-shadow: 0 0 40px rgba(0, 180, 255, 0.08), inset 0 0 60px rgba(0, 20, 50, 0.1);
  display: grid;
  grid-template-rows: auto 1fr auto;
  grid-template-columns: 1fr;
  font-family: 'Courier New', 'Lucida Console', monospace;
  color: #7ec8e3;
  overflow: hidden;
  transform: scale(0.97);
  transition: transform 0.4s ease;
}
#pc-overlay.pc-visible #pc-card {
  transform: scale(1.0);
}

/* ── Header ── */
#pc-header {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 20px;
  background: rgba(0, 15, 35, 0.55);
  border-bottom: 1px solid rgba(0, 200, 255, 0.2);
}
#pc-planet-name {
  font-size: 22px;
  font-weight: bold;
  color: #00cfff;
  text-shadow: 0 0 12px rgba(0, 207, 255, 0.6);
  letter-spacing: 2px;
  text-transform: uppercase;
}
.pc-faction-tag {
  font-size: 12px;
  color: #7ec8e3;
  background: rgba(0, 50, 80, 0.8);
  border: 1px solid rgba(0, 200, 255, 0.3);
  padding: 3px 10px;
  letter-spacing: 1px;
}
.pc-threat {
  font-size: 12px;
  padding: 3px 10px;
  border: 1px solid;
  letter-spacing: 1px;
  margin-left: auto;
}
.pc-threat.safe    { color: #44ff99; border-color: rgba(68, 255, 153, 0.5); }
.pc-threat.contested { color: #ffcc44; border-color: rgba(255, 204, 68, 0.5); }
.pc-threat.hostile { color: #ff4444; border-color: rgba(255, 68, 68, 0.5); }

/* ── Body ── */
#pc-body {
  display: grid;
  grid-template-columns: 18% 52% 30%;
  overflow: hidden;
  min-height: 0;
}

/* ── Left panel ── */
#pc-left {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 10px;
  background: transparent;
  border-right: 1px solid rgba(0, 200, 255, 0.12);
  overflow-y: auto;
}
.pc-action-btn {
  width: 100%;
  background: rgba(0, 30, 60, 0.7);
  border: 1px solid rgba(0, 200, 255, 0.2);
  color: #7ec8e3;
  font-family: inherit;
  font-size: 12px;
  padding: 10px 8px;
  text-align: left;
  cursor: pointer;
  letter-spacing: 1px;
  transition: background 0.2s, border-color 0.2s, color 0.2s;
  display: flex;
  align-items: center;
  gap: 8px;
}
.pc-action-btn:hover {
  background: rgba(0, 80, 120, 0.7);
  border-color: rgba(0, 200, 255, 0.5);
  color: #00cfff;
}
.pc-action-btn.active {
  background: rgba(0, 100, 160, 0.6);
  border-color: #00cfff;
  color: #00cfff;
  box-shadow: 0 0 8px rgba(0, 207, 255, 0.3);
}
.pc-action-btn:disabled {
  color: #3a6070;
  cursor: not-allowed;
  border-color: rgba(58, 96, 112, 0.3);
}
.pc-action-btn .btn-icon { font-size: 14px; }
.pc-left-divider {
  height: 1px;
  background: rgba(0, 200, 255, 0.12);
  margin: 4px 0;
}

/* ── Center panel ── */
#pc-center {
  display: flex;
  flex-direction: column;
  border-right: 1px solid rgba(0, 200, 255, 0.15);
  min-height: 0;
}
#pc-view-screen {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  background: rgba(0, 10, 28, 0.82);
  border-bottom: 1px solid rgba(0, 200, 255, 0.15);
  min-height: 0;
  scrollbar-width: thin;
  scrollbar-color: rgba(0, 200, 255, 0.3) transparent;
}
#pc-view-screen::-webkit-scrollbar { width: 6px; }
#pc-view-screen::-webkit-scrollbar-thumb { background: rgba(0, 200, 255, 0.3); border-radius: 3px; }

/* ── Planet default view ── */
.pc-planet-view {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 14px;
  padding: 20px;
}
#pc-planet-sprite {
  flex-shrink: 0;
}
#pc-planet-sprite canvas {
  display: block;
  image-rendering: auto;
}
.pc-planet-type-label {
  font-size: 13px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: #00cfff;
}
.pc-planet-flavor {
  font-size: 11px;
  color: #5a9ab5;
  text-align: center;
  max-width: 280px;
  line-height: 1.6;
}

/* ── Mission list ── */
.pc-mission-list { display: flex; flex-direction: column; gap: 8px; }
.pc-mission-row {
  background: rgba(0, 30, 60, 0.6);
  border: 1px solid rgba(0, 200, 255, 0.15);
  padding: 10px 12px;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.pc-mission-row:hover {
  border-color: rgba(0, 200, 255, 0.4);
  background: rgba(0, 50, 90, 0.6);
}
.pc-mission-title { font-size: 12px; color: #00cfff; }
.pc-mission-short { font-size: 10px; color: #5a9ab5; margin-top: 3px; }
.pc-mission-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.pc-mission-reward { font-size: 11px; color: #44ff99; white-space: nowrap; }
.pc-diff-dots { display: flex; gap: 3px; }
.pc-diff-dot { width: 7px; height: 7px; border-radius: 50%; background: rgba(0, 200, 255, 0.2); }
.pc-diff-dot.filled { background: #00cfff; }

/* ── Mission detail ── */
.pc-mission-detail { display: flex; flex-direction: column; gap: 14px; }
.pc-detail-back {
  font-size: 11px; color: #00cfff; cursor: pointer;
  display: inline-flex; align-items: center; gap: 6px;
}
.pc-detail-back:hover { text-decoration: underline; }
.pc-detail-title { font-size: 16px; color: #00cfff; font-weight: bold; letter-spacing: 1px; }
.pc-detail-body { font-size: 11px; color: #7ec8e3; line-height: 1.8; }
.pc-detail-reward {
  background: rgba(0, 60, 40, 0.5);
  border: 1px solid rgba(68, 255, 153, 0.3);
  padding: 8px 12px;
  font-size: 11px; color: #44ff99;
  display: flex; align-items: center; gap: 8px;
}
.pc-detail-accept {
  align-self: flex-start;
  background: rgba(0, 100, 60, 0.6);
  border: 1px solid rgba(68, 255, 153, 0.5);
  color: #44ff99;
  font-family: inherit;
  font-size: 12px;
  padding: 8px 20px;
  cursor: pointer;
  letter-spacing: 1px;
  transition: background 0.2s;
}
.pc-detail-accept:hover { background: rgba(0, 140, 80, 0.7); }

/* ── News ── */
.pc-news-list { display: flex; flex-direction: column; gap: 8px; }
.pc-news-row {
  background: rgba(0, 30, 60, 0.6);
  border: 1px solid rgba(0, 200, 255, 0.15);
  padding: 10px 12px;
  cursor: pointer;
  transition: border-color 0.2s, background 0.2s;
}
.pc-news-row:hover { border-color: rgba(0, 200, 255, 0.4); background: rgba(0, 50, 90, 0.6); }
.pc-news-headline { font-size: 12px; color: #00cfff; }
.pc-news-snippet { font-size: 10px; color: #5a9ab5; margin-top: 3px; }

/* ── News detail ── */
.pc-news-detail { display: flex; flex-direction: column; gap: 10px; }
.pc-news-detail-headline { font-size: 15px; color: #00cfff; font-weight: bold; }
.pc-news-detail-body { font-size: 11px; color: #7ec8e3; line-height: 1.8; }

/* ── Save & Rest ── */
.pc-save-view {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  height: 100%; gap: 16px;
}
.pc-save-icon { font-size: 48px; }
.pc-save-label { font-size: 13px; color: #00cfff; letter-spacing: 2px; text-transform: uppercase; }
.pc-save-desc { font-size: 11px; color: #5a9ab5; text-align: center; max-width: 260px; line-height: 1.6; }
.pc-save-btn {
  background: rgba(0, 80, 130, 0.6);
  border: 1px solid rgba(0, 200, 255, 0.5);
  color: #00cfff;
  font-family: inherit; font-size: 12px;
  padding: 10px 28px;
  cursor: pointer; letter-spacing: 2px;
  transition: background 0.2s;
}
.pc-save-btn:hover { background: rgba(0, 120, 180, 0.7); }
.pc-save-hostile {
  font-size: 11px; color: #ff4444; text-align: center; max-width: 260px;
  border: 1px solid rgba(255, 68, 68, 0.3);
  padding: 8px 16px;
  background: rgba(60, 0, 0, 0.3);
}

/* ── Crew section ── */
#pc-crew-section {
  padding: 10px 12px;
  background: rgba(0, 8, 20, 0.6);
}
.pc-crew-header {
  font-size: 10px; letter-spacing: 2px; text-transform: uppercase;
  color: #3a6070; margin-bottom: 8px;
}
.pc-crew-row {
  display: flex; gap: 8px; flex-wrap: nowrap; overflow-x: auto;
  scrollbar-width: thin; scrollbar-color: rgba(0,200,255,0.2) transparent;
}
.pc-crew-card {
  flex: 0 0 auto;
  width: 115px;
  background: rgba(0, 30, 60, 0.7);
  border: 1px solid rgba(0, 200, 255, 0.2);
  padding: 8px;
  display: flex; flex-direction: column; gap: 4px;
}
.pc-crew-card.empty {
  border-style: dashed;
  align-items: center; justify-content: center;
  height: 90px; color: #3a6070; font-size: 10px; text-align: center;
}
.pc-crew-portrait {
  width: 36px; height: 36px;
  border-radius: 50%;
  background: rgba(0, 80, 120, 0.5);
  border: 1px solid rgba(0, 200, 255, 0.3);
  display: flex; align-items: center; justify-content: center;
  font-size: 16px;
  margin-bottom: 2px;
}
.pc-crew-name { font-size: 10px; color: #00cfff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pc-crew-role { font-size: 9px; color: #5a9ab5; text-transform: uppercase; letter-spacing: 1px; }
.pc-crew-stat { font-size: 9px; color: #7ec8e3; }
.pc-crew-cost { font-size: 9px; color: #44ff99; margin-top: 2px; }
.pc-hire-btn {
  margin-top: 4px;
  background: rgba(0, 60, 100, 0.6);
  border: 1px solid rgba(0, 200, 255, 0.3);
  color: #7ec8e3; font-family: inherit; font-size: 9px;
  padding: 3px 0; cursor: pointer; letter-spacing: 1px; width: 100%;
  transition: background 0.15s;
}
.pc-hire-btn:hover { background: rgba(0, 100, 160, 0.7); color: #00cfff; }

/* ── Right panel — Market ── */
#pc-right {
  display: flex; flex-direction: column;
  padding: 14px 12px; gap: 8px;
  background: transparent;
  overflow-y: auto;
  scrollbar-width: thin; scrollbar-color: rgba(0,200,255,0.2) transparent;
}
.pc-market-header {
  font-size: 10px; letter-spacing: 2px; text-transform: uppercase;
  color: #3a6070; margin-bottom: 2px;
}
.pc-market-refresh-note {
  font-size: 9px; color: #2a5060; margin-bottom: 6px; font-style: italic;
}
.pc-market-item {
  background: rgba(0, 30, 60, 0.6);
  border: 1px solid rgba(0, 200, 255, 0.15);
  padding: 8px 10px;
}
.pc-market-item.tarian-only { border-color: rgba(221, 170, 34, 0.3); }
.pc-market-item-name {
  font-size: 12px; color: #00cfff;
  display: flex; align-items: center; gap: 6px;
}
.pc-tarian-badge {
  font-size: 8px; color: #ddaa22;
  border: 1px solid rgba(221,170,34,0.5);
  padding: 1px 4px; letter-spacing: 0.5px;
}
.pc-market-item-desc { font-size: 10px; color: #5a9ab5; margin-top: 2px; line-height: 1.4; }
.pc-market-item-footer {
  display: flex; justify-content: space-between; align-items: center; margin-top: 6px;
}
.pc-market-stock { font-size: 10px; color: #5a9ab5; }
.pc-market-stock.low { color: #ffcc44; }
.pc-market-stock.out { color: #ff4444; }
.pc-barter-btn, .pc-tarian-btn {
  background: rgba(0, 60, 40, 0.6);
  border: 1px solid rgba(68, 255, 153, 0.3);
  color: #44ff99; font-family: inherit; font-size: 10px;
  padding: 3px 10px; cursor: pointer; letter-spacing: 1px;
  transition: background 0.15s;
}
.pc-tarian-btn {
  border-color: rgba(221, 170, 34, 0.5);
  color: #ddaa22; background: rgba(40, 30, 0, 0.5);
}
.pc-barter-btn:hover:not(:disabled) { background: rgba(0, 100, 60, 0.7); }
.pc-tarian-btn:hover:not(:disabled) { background: rgba(60, 45, 0, 0.7); }
.pc-barter-btn:disabled, .pc-tarian-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.pc-market-no-context {
  font-size: 10px; color: #3a6070; text-align: center; padding: 16px 8px; line-height: 1.6;
}

/* ── Barter modal ── */
#pc-barter-modal-backdrop {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.65);
  z-index: 3000;
  display: flex; align-items: center; justify-content: center;
}
#pc-barter-modal {
  background: rgba(0, 15, 35, 0.97);
  border: 1px solid rgba(0, 200, 255, 0.4);
  box-shadow: 0 0 30px rgba(0,180,255,0.15);
  padding: 22px; min-width: 360px; max-width: 440px; max-height: 80vh; overflow-y: auto;
  font-family: 'Courier New', monospace; color: #7ec8e3;
}
.pc-barter-title { font-size: 14px; color: #00cfff; font-weight: bold; margin-bottom: 10px; letter-spacing: 1px; }
.pc-barter-acquiring { font-size: 11px; color: #7ec8e3; margin-bottom: 8px; }
.pc-barter-warning {
  font-size: 10px; color: #ffcc44;
  border: 1px solid rgba(255,204,68,0.3);
  background: rgba(60,50,0,0.3);
  padding: 5px 10px; margin-bottom: 10px; line-height: 1.5;
}
.pc-barter-offer-label {
  font-size: 10px; letter-spacing: 1px; text-transform: uppercase;
  color: #3a6070; margin-bottom: 6px;
  border-top: 1px solid rgba(0,200,255,0.1); padding-top: 8px;
}
.pc-barter-inventory { display: flex; flex-direction: column; gap: 3px; margin-bottom: 10px; }
.pc-barter-inv-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 4px 8px;
  background: rgba(0, 25, 50, 0.5);
  border: 1px solid rgba(0,200,255,0.08);
}
.pc-barter-inv-row.selected {
  border-color: rgba(0, 200, 255, 0.35);
  background: rgba(0, 50, 90, 0.5);
}
.pc-barter-inv-name { font-size: 11px; color: #7ec8e3; flex: 1; }
.pc-barter-inv-owned { font-size: 10px; color: #3a6070; margin: 0 8px; }
.pc-barter-inv-controls { display: flex; align-items: center; gap: 4px; }
.pc-barter-qty-btn {
  background: rgba(0,50,80,0.6); border: 1px solid rgba(0,200,255,0.2);
  color: #7ec8e3; font-family: inherit; font-size: 12px; line-height: 1;
  width: 22px; height: 22px; cursor: pointer;
  display: flex; align-items: center; justify-content: center; padding: 0;
}
.pc-barter-qty-btn:hover { background: rgba(0,80,120,0.7); color: #00cfff; }
.pc-barter-qty { font-size: 11px; color: #00cfff; min-width: 18px; text-align: center; }
.pc-barter-result { font-size: 10px; padding: 4px 0; min-height: 18px; }
.pc-barter-btns { display: flex; gap: 10px; margin-top: 12px; }
.pc-barter-confirm {
  flex: 1; background: rgba(0,80,60,0.7); border: 1px solid rgba(68,255,153,0.5);
  color: #44ff99; font-family: inherit; font-size: 12px; padding: 8px; cursor: pointer;
}
.pc-barter-confirm:disabled { opacity: 0.4; cursor: not-allowed; }
.pc-barter-confirm:not(:disabled):hover { background: rgba(0,120,80,0.8); }
.pc-barter-cancel-btn {
  flex: 1; background: rgba(30,10,0,0.4); border: 1px solid rgba(100,60,0,0.4);
  color: #886644; font-family: inherit; font-size: 12px; padding: 8px; cursor: pointer;
}
.pc-barter-cancel-btn:hover { background: rgba(50,20,0,0.6); color: #aa8855; }

/* ── Tarian modal ── */
#pc-tarian-modal-backdrop {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.65);
  z-index: 3000;
  display: flex; align-items: center; justify-content: center;
}
#pc-tarian-modal {
  background: rgba(0, 15, 35, 0.97);
  border: 1px solid rgba(221, 170, 34, 0.5);
  box-shadow: 0 0 30px rgba(221,170,34,0.08);
  padding: 22px; min-width: 300px; max-width: 380px;
  font-family: 'Courier New', monospace; color: #7ec8e3;
}
.pc-tarian-title { font-size: 14px; color: #ddaa22; font-weight: bold; margin-bottom: 10px; letter-spacing: 1px; }
.pc-tarian-acquiring { font-size: 11px; color: #7ec8e3; margin-bottom: 6px; }
.pc-tarian-cost { font-size: 13px; color: #ddaa22; margin: 8px 0; }
.pc-tarian-balance { font-size: 11px; margin-bottom: 10px; }
.pc-tarian-balance.sufficient { color: #44ff99; }
.pc-tarian-balance.insufficient { color: #ff4444; }
.pc-tarian-btns { display: flex; gap: 10px; margin-top: 12px; }
.pc-tarian-confirm {
  flex: 1; background: rgba(60,45,0,0.7); border: 1px solid rgba(221,170,34,0.6);
  color: #ddaa22; font-family: inherit; font-size: 12px; padding: 8px; cursor: pointer;
}
.pc-tarian-confirm:disabled { opacity: 0.4; cursor: not-allowed; }
.pc-tarian-confirm:not(:disabled):hover { background: rgba(90,70,0,0.8); }
.pc-tarian-cancel-btn {
  flex: 1; background: rgba(30,10,0,0.4); border: 1px solid rgba(100,60,0,0.4);
  color: #886644; font-family: inherit; font-size: 12px; padding: 8px; cursor: pointer;
}
.pc-tarian-cancel-btn:hover { background: rgba(50,20,0,0.6); }

/* ── Barter buy-quantity row ── */
.pc-barter-buy-row {
  display: flex; align-items: center; gap: 8px;
  padding: 6px 0 8px;
  border-bottom: 1px solid rgba(0,200,255,0.12);
  margin-bottom: 8px;
}
.pc-barter-buy-label { font-size: 10px; color: #5a9ab5; letter-spacing: 1px; text-transform: uppercase; flex: 1; }
.pc-barter-buy-controls { display: flex; align-items: center; gap: 4px; }
.pc-barter-buy-val { min-width: 28px; text-align: center; font-size: 13px; color: #00cfff; }
.pc-barter-buy-stock { font-size: 10px; color: #3a6070; }
/* ── Barter gradient meter ── */
.pc-barter-meter-wrap { margin: 10px 0 12px; }
.pc-barter-meter-track {
  position: relative; height: 14px; border-radius: 2px;
  background: linear-gradient(to right,
    #661100 0%, #cc3300 18%, #ff7700 36%,
    #ffcc00 48%, #66ee55 54%, #44ff99 72%, #00ffcc 100%
  );
}
.pc-barter-meter-cover {
  position: absolute; top: 0; right: 0; bottom: 0;
  background: rgba(0, 8, 20, 0.92);
  border-radius: 0 2px 2px 0;
  transition: width 0.22s ease;
  z-index: 1;
}
.pc-barter-meter-marker {
  position: absolute; top: -2px; bottom: -2px; left: 50%;
  width: 2px; background: rgba(255, 255, 255, 0.8);
  box-shadow: 0 0 5px rgba(255, 255, 255, 0.5);
  z-index: 2; transform: translateX(-1px);
}
.pc-barter-meter-hint {
  font-size: 9px; color: #3a6070; margin-top: 5px; letter-spacing: 0.3px;
}

/* ── Drop quantity modal ── */
#pc-drop-modal-backdrop {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.65);
  z-index: 6000;
  display: flex; align-items: center; justify-content: center;
}
#pc-drop-modal {
  background: rgba(0, 15, 35, 0.97);
  border: 1px solid rgba(255, 100, 80, 0.4);
  box-shadow: 0 0 30px rgba(255,80,60,0.1);
  padding: 22px; min-width: 240px; max-width: 320px;
  font-family: 'Courier New', monospace; color: #7ec8e3;
}
.pc-drop-title { font-size: 12px; color: #ff6655; letter-spacing: 2px; margin-bottom: 8px; text-align: center; }
.pc-drop-item { font-size: 14px; color: #00cfff; text-align: center; margin-bottom: 14px; }
.pc-drop-qty-row {
  display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 14px;
}
.pc-drop-qty-label { font-size: 11px; color: #7ec8e3; }
.pc-drop-qty-controls { display: flex; align-items: center; gap: 4px; }
.pc-drop-qty-btn {
  width: 24px; height: 24px;
  background: rgba(0,30,60,0.8); border: 1px solid rgba(0,200,255,0.25);
  color: #7ec8e3; font-family: inherit; font-size: 14px;
  cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0;
}
.pc-drop-qty-btn:hover { background: rgba(0,60,100,0.8); color: #00cfff; }
.pc-drop-qty-val { min-width: 32px; text-align: center; font-size: 14px; color: #ffffff; }
.pc-drop-qty-max { font-size: 10px; color: #3a6070; }
.pc-drop-btns { display: flex; gap: 10px; margin-top: 4px; }
.pc-drop-confirm {
  flex: 1; background: rgba(60,0,0,0.6); border: 1px solid rgba(255,100,80,0.45);
  color: #ff6655; font-family: inherit; font-size: 12px; padding: 8px; cursor: pointer;
}
.pc-drop-confirm:hover { background: rgba(100,0,0,0.7); }
.pc-drop-cancel {
  flex: 1; background: rgba(20,10,0,0.4); border: 1px solid rgba(100,60,0,0.4);
  color: #886644; font-family: inherit; font-size: 12px; padding: 8px; cursor: pointer;
}
.pc-drop-cancel:hover { background: rgba(40,20,0,0.6); color: #aa8855; }

/* ── Footer — Merchant ── */
#pc-footer {
  background: rgba(0, 10, 25, 0.55);
  border-top: 1px solid rgba(0, 200, 255, 0.18);
  padding: 12px 20px;
  display: flex; align-items: center; gap: 16px;
}
#pc-footer.hidden { display: none; }
.pc-merchant-portrait {
  width: 56px; height: 56px;
  flex-shrink: 0;
  border-radius: 50%;
  background: rgba(0, 60, 100, 0.6);
  border: 2px solid rgba(0, 200, 255, 0.4);
  display: flex; align-items: center; justify-content: center;
  font-size: 26px;
}
.pc-merchant-info { flex: 1; }
.pc-merchant-name { font-size: 13px; color: #00cfff; font-weight: bold; }
.pc-merchant-title { font-size: 10px; color: #5a9ab5; text-transform: uppercase; letter-spacing: 1px; }
.pc-merchant-pitch { font-size: 11px; color: #7ec8e3; margin-top: 4px; line-height: 1.5; font-style: italic; }
.pc-merchant-offer { font-size: 10px; color: #44ff99; margin-top: 4px; }
.pc-merchant-cost { font-size: 10px; color: #ffcc44; }
.pc-merchant-accept {
  background: rgba(0, 80, 60, 0.7);
  border: 1px solid rgba(68, 255, 153, 0.5);
  color: #44ff99; font-family: inherit; font-size: 11px;
  padding: 8px 16px; cursor: pointer; letter-spacing: 1px;
  white-space: nowrap; transition: background 0.15s;
  flex-shrink: 0;
}
.pc-merchant-accept:hover { background: rgba(0, 120, 80, 0.8); }

/* ── Hire modal ── */
#pc-hire-modal-backdrop {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.6);
  z-index: 3000;
  display: flex; align-items: center; justify-content: center;
}
#pc-hire-modal {
  background: rgba(0, 15, 35, 0.97);
  border: 1px solid rgba(0, 200, 255, 0.4);
  box-shadow: 0 0 30px rgba(0,180,255,0.2);
  padding: 24px; min-width: 300px; max-width: 420px;
  font-family: 'Courier New', monospace; color: #7ec8e3;
}
.pc-modal-title { font-size: 15px; color: #00cfff; font-weight: bold; margin-bottom: 12px; }
.pc-modal-stat { font-size: 11px; padding: 2px 0; display: flex; justify-content: space-between; }
.pc-modal-stat .val { color: #00cfff; }
.pc-modal-trait { font-size: 10px; color: #ffcc44; margin-top: 6px; }
.pc-modal-backstory { font-size: 10px; color: #5a9ab5; margin-top: 6px; font-style: italic; line-height: 1.5; }
.pc-modal-cost { font-size: 13px; color: #44ff99; margin: 12px 0; border-top: 1px solid rgba(0,200,255,0.15); padding-top: 12px; }
.pc-modal-btns { display: flex; gap: 10px; margin-top: 4px; }
.pc-modal-confirm {
  flex: 1; background: rgba(0,80,60,0.7); border: 1px solid rgba(68,255,153,0.5);
  color: #44ff99; font-family: inherit; font-size: 12px; padding: 8px; cursor: pointer;
}
.pc-modal-confirm:hover { background: rgba(0,120,80,0.8); }
.pc-modal-cancel {
  flex: 1; background: rgba(60,0,0,0.5); border: 1px solid rgba(255,68,68,0.3);
  color: #ff4444; font-family: inherit; font-size: 12px; padding: 8px; cursor: pointer;
}
.pc-modal-cancel:hover { background: rgba(80,0,0,0.7); }

/* ── Toast notification ── */
#pc-toast {
  position: fixed; bottom: 60px; left: 50%; transform: translateX(-50%);
  background: rgba(0, 30, 60, 0.95);
  border: 1px solid rgba(0, 200, 255, 0.4);
  color: #00cfff; font-family: 'Courier New', monospace;
  font-size: 12px; padding: 8px 24px; letter-spacing: 1px;
  z-index: 4000; opacity: 0; transition: opacity 0.3s ease;
  pointer-events: none;
}
#pc-toast.pc-toast-show { opacity: 1; }

/* ── Cargo Bay ── */
.pc-cargo-view {
  display: flex; flex-direction: column; gap: 12px; padding: 4px;
}
.pc-cargo-header-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 4px 0 8px; border-bottom: 1px solid rgba(0,200,255,0.15);
}
.pc-cargo-title {
  font-size: 13px; color: #00cfff; letter-spacing: 2px; text-transform: uppercase;
}
.pc-cargo-count { font-size: 11px; color: #5a9ab5; margin-left: 8px; }
.pc-cargo-upgrade-btn {
  background: rgba(0, 60, 100, 0.7); border: 1px solid rgba(0,200,255,0.35);
  color: #7ec8e3; font-family: inherit; font-size: 10px;
  padding: 5px 12px; cursor: pointer; letter-spacing: 1px;
  transition: background 0.15s, border-color 0.15s;
}
.pc-cargo-upgrade-btn:hover:not(:disabled) { background: rgba(0,100,160,0.8); border-color: rgba(0,200,255,0.6); color: #00cfff; }
.pc-cargo-upgrade-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.pc-cargo-upgrade-btn.maxed { color: #44ff99; border-color: rgba(68,255,153,0.4); background: rgba(0,40,30,0.5); cursor: default; }
.pc-cargo-upgrade-cost { font-size: 10px; color: #ffcc44; margin-left: 6px; }
.pc-cargo-grid {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px;
}
.pc-cargo-slot {
  width: 100%; aspect-ratio: 1;
  background: rgba(0, 20, 45, 0.7);
  border: 1px solid rgba(0, 200, 255, 0.2);
  position: relative; display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  cursor: default; transition: border-color 0.15s, background 0.15s;
  user-select: none;
}
.pc-cargo-slot.has-item { cursor: pointer; }
.pc-cargo-slot.has-item:hover {
  background: rgba(0, 50, 90, 0.8); border-color: rgba(0,200,255,0.45);
}
.pc-cargo-slot.empty {
  border-style: dashed; border-color: rgba(0,200,255,0.1); opacity: 0.5;
}
.pc-cargo-slot.drag-over {
  border-color: #00cfff; background: rgba(0,80,130,0.7);
  box-shadow: 0 0 8px rgba(0,207,255,0.3);
}
.pc-cargo-slot.dragging { opacity: 0.4; }
.pc-cargo-color-dot {
  width: 20px; height: 20px; border-radius: 50%;
  margin-bottom: 4px; flex-shrink: 0;
  box-shadow: 0 0 6px currentColor;
}
.pc-cargo-item-label {
  font-size: 9px; color: #7ec8e3; letter-spacing: 0.5px;
  text-align: center; line-height: 1.2; max-width: 90%; overflow: hidden;
  white-space: nowrap; text-overflow: ellipsis;
}
.pc-cargo-qty {
  position: absolute; bottom: 3px; right: 5px;
  font-size: 9px; color: #00cfff; font-weight: bold;
}
.pc-cargo-slot-menu {
  position: absolute; top: 100%; left: 0; z-index: 4500;
  background: rgba(0, 15, 35, 0.98); border: 1px solid rgba(0,200,255,0.4);
  min-width: 100px; box-shadow: 0 4px 16px rgba(0,0,0,0.6);
}
.pc-cargo-menu-btn {
  width: 100%; background: none; border: none; border-bottom: 1px solid rgba(0,200,255,0.1);
  color: #7ec8e3; font-family: inherit; font-size: 11px; padding: 7px 12px;
  text-align: left; cursor: pointer; letter-spacing: 0.5px;
  transition: background 0.1s, color 0.1s;
}
.pc-cargo-menu-btn:last-child { border-bottom: none; }
.pc-cargo-menu-btn:hover { background: rgba(0,60,100,0.8); color: #00cfff; }
.pc-cargo-menu-btn.danger:hover { background: rgba(80,0,0,0.7); color: #ff6655; }

/* Cargo tooltip */
#pc-cargo-tooltip {
  position: fixed; z-index: 5000; pointer-events: none;
  background: rgba(0, 12, 30, 0.97); border: 1px solid rgba(0,200,255,0.4);
  box-shadow: 0 4px 16px rgba(0,0,0,0.7);
  padding: 8px 12px; max-width: 220px; font-family: 'Courier New', monospace;
  opacity: 0; transition: opacity 0.15s ease;
}
#pc-cargo-tooltip.visible { opacity: 1; }
.pc-tooltip-title { font-size: 12px; color: #00cfff; font-weight: bold; margin-bottom: 3px; }
.pc-tooltip-desc { font-size: 10px; color: #5a9ab5; line-height: 1.5; }
.pc-tooltip-qty { font-size: 10px; color: #44ff99; margin-top: 4px; }

/* Crafting submenu */
.pc-craft-submenu {
  position: absolute; left: 105%; top: 0; z-index: 4800;
  background: rgba(0, 12, 30, 0.98); border: 1px solid rgba(0,200,255,0.4);
  box-shadow: 0 4px 20px rgba(0,0,0,0.7); min-width: 210px; max-width: 260px;
  font-family: 'Courier New', monospace;
}
.pc-craft-submenu-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 7px 10px; border-bottom: 1px solid rgba(0,200,255,0.2);
  font-size: 10px; color: #00cfff; letter-spacing: 1px; text-transform: uppercase;
}
.pc-craft-submenu-close {
  background: none; border: none; color: #5a9ab5; font-size: 14px;
  cursor: pointer; padding: 0 2px; line-height: 1;
}
.pc-craft-submenu-close:hover { color: #ff4444; }
.pc-craft-recipe {
  padding: 7px 10px; border-bottom: 1px solid rgba(0,200,255,0.1);
  transition: background 0.1s;
}
.pc-craft-recipe:last-child { border-bottom: none; }
.pc-craft-recipe.craftable { cursor: pointer; }
.pc-craft-recipe.craftable:hover { background: rgba(0,50,90,0.6); }
.pc-craft-recipe.uncraftable { opacity: 0.38; pointer-events: none; }
.pc-craft-recipe-output {
  font-size: 11px; color: #00cfff; margin-bottom: 4px;
  display: flex; align-items: center; justify-content: space-between;
}
.pc-craft-recipe-output .craft-btn {
  font-size: 9px; color: #44ff99; border: 1px solid rgba(68,255,153,0.4);
  padding: 1px 6px; background: rgba(0,40,30,0.6);
}
.pc-craft-ingredients {
  font-size: 9px; color: #5a9ab5; line-height: 1.6;
}
.pc-craft-ingredients span.have { color: #7ec8e3; }
.pc-craft-ingredients span.missing { color: #ff6644; }
`;


// ── Helpers ───────────────────────────────────────────────────────────────────

const ROLE_ICONS: Record<string, string> = {
  pilot: '✈', engineer: '⚙', tactical: '🎯',
  medic: '✚', communications: '📡', soldier: '⚔', scientist: '🔬',
};

const PLANET_TYPE_FLAVOR: Record<string, { label: string; color: string; flavor: string }> = {
  rocky: {
    label: 'Volcanic World',
    color: '#b84400',
    flavor: 'Extreme geothermal activity and a toxic atmosphere make this world inhospitable to most life — but rich in heavy metals.',
  },
  'gas-giant': {
    label: 'Gas Giant',
    color: '#5577aa',
    flavor: 'A massive world of swirling atmospheric bands. No solid surface exists — but the upper cloud layers teem with extractable resources.',
  },
  ice: {
    label: 'Ice World',
    color: '#88ccee',
    flavor: 'Locked in perpetual cold, this world\'s subsurface oceans may harbour extremophile life. The polar ice is rich in frozen volatiles.',
  },
  desert: {
    label: 'Desert World',
    color: '#cc8833',
    flavor: 'A dry, wind-scoured surface under a pale sun. Sparse but hardy organisms cling to the terminator line. Minerals abound.',
  },
};

function difficultyDots(level: number): string {
  let html = '<span class="pc-diff-dots">';
  for (let i = 1; i <= 5; i++) {
    html += `<span class="pc-diff-dot ${i <= level ? 'filled' : ''}"></span>`;
  }
  return html + '</span>';
}

function escapeTags(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ── Cargo Bay helpers ─────────────────────────────────────────────────────────

interface UpgradeCost { gold: number; titanium: number }

/**
 * Returns the cost to expand from `currentSlots` to `currentSlots + 1`,
 * or null if already at the 20-slot cap.
 *
 * Upgrade index = currentSlots - 8 (0-based).
 *   Index 0  → 2 Gold
 *   Index 1  → 2 Gold + 10 Titanium
 *   Index 2+ → previous costs × 1.2, rounded up
 */
function getCargoUpgradeCost(currentSlots: number): UpgradeCost | null {
  if (currentSlots >= 20) return null;
  const index = currentSlots - 8;
  if (index < 0) return null;
  if (index === 0) return { gold: 2, titanium: 0 };
  if (index === 1) return { gold: 2, titanium: 10 };
  // Iteratively compute from index 1 onward
  let g = 2, t = 10;
  for (let i = 2; i <= index; i++) {
    g = Math.ceil(g * 1.2);
    t = Math.ceil(t * 1.2);
  }
  return { gold: g, titanium: t };
}

// ── PlanetCard ────────────────────────────────────────────────────────────────

/** Callbacks the scene provides so PlanetCard can read/modify player inventory. */
export interface PlanetCardContext {
  getInventory: () => CargoSlot[];
  removeFromInventory: (type: ItemType, qty: number) => boolean;
  addToInventory: (type: ItemType, qty: number) => boolean;
  onHireCrew?: (crew: CrewMember) => void;
  getMaxCargoSlots?: () => number;
  expandCargoSlot?: () => boolean;
  swapInventorySlots?: (a: number, b: number) => void;
}

export class PlanetCard {
  private overlay: HTMLDivElement | null = null;
  private toast: HTMLDivElement | null = null;
  private toastTimeout: number | null = null;
  private currentPlanet: Planet | null = null;
  private spriteAnimRafId: number | null = null;
  private static stylesInjected = false;

  /** Set by show() — provides inventory access for barter transactions. */
  private currentContext: PlanetCardContext | null = null;
  /** Market states keyed by planet ID — persist across card opens within a session. */
  private marketStates: Map<string, MarketState> = new Map();
  /** Current item quantities the player is offering in the barter modal. */
  private barterOffer: Map<string, number> = new Map();
  /** How many of the target item the player wants to acquire in the barter modal. */
  private barterBuyQty: number = 1;
  /** The currently active left-panel tab (for refreshing after inventory mutations). */
  private activeTab: string = '';
  /** Source slot index while a cargo drag is in progress. */
  private cargoDragSource: number = -1;

  constructor() {
    PlanetCard.injectStyles();
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  show(planet: Planet, spriteInfo?: PlanetSpriteInfo, context?: PlanetCardContext): void {
    if (this.currentPlanet === planet && this.overlay) return;
    this.currentPlanet = planet;
    this.currentContext = context ?? null;

    this.stopSpriteAnimation();
    if (this.overlay) this.overlay.remove();

    this.overlay = document.createElement('div');
    this.overlay.id = 'pc-overlay';
    this.overlay.innerHTML = this.buildCard(planet);
    document.body.appendChild(this.overlay);

    this.setupEventListeners(planet);
    if (spriteInfo) this.startSpriteAnimation(spriteInfo);

    // Trigger fade-in on next frame
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        this.overlay?.classList.add('pc-visible');
      });
    });
  }

  hide(): void {
    if (!this.overlay) return;
    this.stopSpriteAnimation();
    this.overlay.classList.remove('pc-visible');
    const el = this.overlay;
    this.overlay = null;
    this.currentPlanet = null;
    setTimeout(() => el.remove(), 450);
  }

  destroy(): void {
    this.hide();
    this.toast?.remove();
    this.toast = null;
    document.getElementById('pc-cargo-tooltip')?.remove();
  }

  // ── Sprite animation ────────────────────────────────────────────────────────

  private startSpriteAnimation(info: PlanetSpriteInfo): void {
    const container = this.overlay?.querySelector<HTMLDivElement>('#pc-planet-sprite');
    if (!container) return;

    // Display size: standard frames → 200px, ringed gas giants (300px frame) → 260px
    const displaySize = info.frameSize === 300 ? 260 : 200;
    container.style.width  = `${displaySize}px`;
    container.style.height = `${displaySize}px`;

    // Draw frames directly onto a canvas — avoids CSS url() issues with
    // spaced filenames and works regardless of WebGL texture state.
    const canvas = document.createElement('canvas');
    canvas.width  = displaySize;
    canvas.height = displaySize;
    container.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = info.startFrame;
    const frameDuration = 1000 / info.fps;
    let lastFrameTime = 0;

    const tick = (timestamp: number) => {
      if (timestamp - lastFrameTime >= frameDuration) {
        const col = frame % info.cols;
        const row = Math.floor(frame / info.cols);
        ctx.clearRect(0, 0, displaySize, displaySize);
        ctx.drawImage(
          info.image,
          col * info.frameSize, row * info.frameSize,
          info.frameSize, info.frameSize,
          0, 0,
          displaySize, displaySize,
        );
        frame = (frame + 1) % info.frameCount;
        lastFrameTime = timestamp;
      }
      this.spriteAnimRafId = requestAnimationFrame(tick);
    };
    this.spriteAnimRafId = requestAnimationFrame(tick);
  }

  private stopSpriteAnimation(): void {
    if (this.spriteAnimRafId !== null) {
      cancelAnimationFrame(this.spriteAnimRafId);
      this.spriteAnimRafId = null;
    }
  }

  // ── Card HTML ───────────────────────────────────────────────────────────────

  private buildCard(planet: Planet): string {
    const data = planet.cardData!;
    const typeInfo = PLANET_TYPE_FLAVOR[planet.type] ?? PLANET_TYPE_FLAVOR.rocky;
    const threatClass = data.threat.toLowerCase();
    const factionLabel = data.factionId
      ? `Controlled by: ${escapeTags(data.factionName ?? data.factionId)}`
      : 'Desolate — No Faction';
    const market = this.getOrCreateMarket(planet.id, data.marketType);

    return `
    <div id="pc-card">
      <div id="pc-header">
        <div id="pc-planet-name">${escapeTags(planet.name)}</div>
        <div class="pc-faction-tag">${escapeTags(factionLabel)}</div>
        <div class="pc-threat ${threatClass}">⬡ ${data.threat.toUpperCase()}</div>
      </div>

      <div id="pc-body">
        ${this.buildLeftPanel(data)}
        ${this.buildCenterPanel(planet, typeInfo)}
        ${this.buildRightPanel(data, market)}
      </div>

      ${this.buildFooter(data)}
    </div>`;
  }

  private buildLeftPanel(data: PlanetCardData): string {
    const disabledAttr = data.isSafe ? '' : 'disabled';
    const disabledTitle = data.isSafe ? '' : 'title="Your crew is not welcome here."';

    return `
    <div id="pc-left">
      <button class="pc-action-btn" data-tab="save" ${disabledAttr} ${disabledTitle}>
        <span class="btn-icon">💾</span>Save &amp; Rest
      </button>
      <button class="pc-action-btn" data-tab="missions">
        <span class="btn-icon">📋</span>Missions (${data.missions.length})
      </button>
      <button class="pc-action-btn" data-tab="news">
        <span class="btn-icon">📰</span>Local News
      </button>
      <button class="pc-action-btn" data-tab="cargo">
        <span class="btn-icon">📦</span>Cargo Bay
      </button>
    </div>`;
  }

  private buildCenterPanel(
    planet: Planet,
    typeInfo: { label: string; color: string; flavor: string },
  ): string {
    const data = planet.cardData!;
    const crewHtml = this.buildCrewSection(data);

    return `
    <div id="pc-center">
      <div id="pc-view-screen">
        ${this.buildDefaultView(planet, typeInfo)}
      </div>
      <div id="pc-crew-section">
        <div class="pc-crew-header">Crew For Hire</div>
        <div class="pc-crew-row">
          ${crewHtml}
        </div>
      </div>
    </div>`;
  }

  private buildDefaultView(
    _planet: Planet,
    typeInfo: { label: string; color: string; flavor: string },
  ): string {
    return `
    <div class="pc-planet-view">
      <div id="pc-planet-sprite"></div>
      <div class="pc-planet-type-label">${escapeTags(typeInfo.label)}</div>
      <div class="pc-planet-flavor">${escapeTags(typeInfo.flavor)}</div>
    </div>`;
  }

  private buildRightPanel(_data: PlanetCardData, market: MarketState): string {
    const config = MARKET_CONFIGS[market.type];
    const allItems = config.entries.map(entry => ({
      entry,
      currentStock: market.stock.get(entry.itemId) ?? 0,
    }));

    const noContextNote = !this.currentContext
      ? `<div class="pc-market-no-context">Approach a planet to access its market.</div>`
      : '';

    const itemsHtml = allItems.map(({ entry, currentStock }) =>
      this.buildMarketItem(entry, currentStock),
    ).join('');

    return `
    <div id="pc-right">
      <div class="pc-market-header">⬡ ${escapeTags(config.name)}</div>
      <div class="pc-market-refresh-note">Stock refreshes over time.</div>
      ${noContextNote}
      ${itemsHtml}
    </div>`;
  }

  private buildMarketItem(entry: MarketEntry, currentStock: number): string {
    const info = ITEM_INFO[entry.itemId];
    const isTarianOnly = entry.tarianOnly === true;
    const isOut = currentStock <= 0;
    const isLow = !isOut && currentStock <= 2;
    const stockClass = isOut ? 'out' : (isLow ? 'low' : '');
    const stockText = isOut ? 'Out of stock' : `In stock: ${currentStock}`;

    let btnHtml: string;
    if (isOut || !this.currentContext) {
      const cls = isTarianOnly ? 'pc-tarian-btn' : 'pc-barter-btn';
      btnHtml = `<button class="${cls}" disabled>${isTarianOnly ? '[◈ Tarian]' : '[Barter]'}</button>`;
    } else if (isTarianOnly) {
      btnHtml = `<button class="pc-tarian-btn" data-tarian-item="${escapeTags(entry.itemId)}">[◈ Tarian]</button>`;
    } else {
      btnHtml = `<button class="pc-barter-btn" data-barter-item="${escapeTags(entry.itemId)}">[Barter]</button>`;
    }

    return `
    <div class="pc-market-item${isTarianOnly ? ' tarian-only' : ''}">
      <div class="pc-market-item-name">
        ${escapeTags(info?.title ?? entry.itemId)}
        ${isTarianOnly ? '<span class="pc-tarian-badge">◈ TARIAN</span>' : ''}
      </div>
      <div class="pc-market-item-desc">${escapeTags(info?.description ?? '')}</div>
      <div class="pc-market-item-footer">
        <div class="pc-market-stock ${stockClass}">${stockText}</div>
        ${btnHtml}
      </div>
    </div>`;
  }

  private buildCrewSection(data: PlanetCardData): string {
    const slots = 4;
    let html = '';
    for (let i = 0; i < slots; i++) {
      const crew = data.crewForHire[i];
      if (crew) {
        const topStat = Object.entries(crew.stats).sort((a, b) => b[1] - a[1])[0];
        const icon = ROLE_ICONS[crew.role] ?? '★';
        const useTarian = crew.rank >= 3;
        const itemCount = Math.ceil(crew.hireCost.coins / 100);
        const costLabel = useTarian
          ? `${itemCount} Tarian Coin${itemCount !== 1 ? 's' : ''}`
          : `${itemCount} Gold`;
        html += `
        <div class="pc-crew-card" data-crew-id="${escapeTags(crew.id)}">
          <div class="pc-crew-portrait">${icon}</div>
          <div class="pc-crew-name" title="${escapeTags(crew.name)}">${escapeTags(crew.name)}</div>
          <div class="pc-crew-role">${escapeTags(crew.role)}</div>
          <div class="pc-crew-stat">${escapeTags(topStat[0])}: ${topStat[1]}</div>
          <div class="pc-crew-cost">${escapeTags(costLabel)}</div>
          <button class="pc-hire-btn" data-crew-id="${escapeTags(crew.id)}">[Hire]</button>
        </div>`;
      } else {
        html += `<div class="pc-crew-card empty">No crew<br>available</div>`;
      }
    }
    return html;
  }

  /** Rebuild the `.pc-crew-row` in-place after a hire. No full re-render needed. */
  private rerenderCrewRow(data: PlanetCardData): void {
    if (!this.overlay) return;
    const row = this.overlay.querySelector<HTMLElement>('.pc-crew-row');
    if (row) row.innerHTML = this.buildCrewSection(data);
  }

  private buildFooter(data: PlanetCardData): string {
    if (!data.featuredMerchant) {
      return `<div id="pc-footer" class="hidden"></div>`;
    }
    const m = data.featuredMerchant;
    const costStr = m.cost.coins !== undefined ? `◈ ${m.cost.coins} cr` : 'Favor required';
    return `
    <div id="pc-footer">
      <div class="pc-merchant-portrait">🧑‍🔧</div>
      <div class="pc-merchant-info">
        <div class="pc-merchant-name">${escapeTags(m.name)}</div>
        <div class="pc-merchant-title">${escapeTags(m.title)}</div>
        <div class="pc-merchant-pitch">"${escapeTags(m.pitchText)}"</div>
        <div class="pc-merchant-offer">${escapeTags(m.service.description)}</div>
        <div class="pc-merchant-cost">Cost: ${escapeTags(costStr)}</div>
      </div>
      <button class="pc-merchant-accept">[Accept Offer]</button>
    </div>`;
  }

  // ── Tab content builders ────────────────────────────────────────────────────

  private buildMissionList(missions: Mission[]): string {
    if (missions.length === 0) {
      return `<div style="color:#3a6070;font-size:12px;padding:20px;text-align:center;">No missions available.</div>`;
    }
    const rows = missions.map((m, i) =>
      `<div class="pc-mission-row" data-mission-idx="${i}">
        <div>
          <div class="pc-mission-title">${escapeTags(m.title)}</div>
          <div class="pc-mission-short">${escapeTags(m.shortDescription)}</div>
        </div>
        <div class="pc-mission-meta">
          ${difficultyDots(m.difficulty)}
          <div class="pc-mission-reward">◈ ${m.reward.coins ?? 0} cr</div>
        </div>
      </div>`).join('');
    return `<div class="pc-mission-list">${rows}</div>`;
  }

  private buildMissionDetail(mission: Mission): string {
    return `
    <div class="pc-mission-detail">
      <div class="pc-detail-back" data-action="back-missions">← Missions</div>
      <div class="pc-detail-title">${escapeTags(mission.title)}</div>
      <div>Type: ${difficultyDots(mission.difficulty)} &nbsp; Difficulty ${mission.difficulty}/5</div>
      <div class="pc-detail-body">${escapeTags(mission.description)}</div>
      <div class="pc-detail-reward">⬡ REWARD: ◈ ${mission.reward.coins ?? 0} credits</div>
      <button class="pc-detail-accept" data-mission-id="${escapeTags(mission.id)}">[Accept Mission]</button>
    </div>`;
  }

  private buildNewsList(news: NewsArticle[]): string {
    if (news.length === 0) {
      return `<div style="color:#3a6070;font-size:12px;padding:20px;text-align:center;">No local news available.</div>`;
    }
    const rows = news.map((n, i) =>
      `<div class="pc-news-row" data-news-idx="${i}">
        <div class="pc-news-headline">${escapeTags(n.headline)}</div>
        <div class="pc-news-snippet">${escapeTags(n.snippet)}</div>
      </div>`).join('');
    return `<div class="pc-news-list">${rows}</div>`;
  }

  private buildNewsDetail(article: NewsArticle): string {
    return `
    <div class="pc-news-detail">
      <div class="pc-detail-back" data-action="back-news">← Local News</div>
      <div class="pc-news-detail-headline">${escapeTags(article.headline)}</div>
      <div class="pc-news-detail-body">${escapeTags(article.fullText)}</div>
    </div>`;
  }

  private buildSaveView(isSafe: boolean): string {
    if (!isSafe) {
      return `
      <div class="pc-save-view">
        <div class="pc-save-icon">🔒</div>
        <div class="pc-save-label">Access Denied</div>
        <div class="pc-save-hostile">Your crew is not welcome here. Find friendlier territory to rest.</div>
      </div>`;
    }
    return `
    <div class="pc-save-view">
      <div class="pc-save-icon">💾</div>
      <div class="pc-save-label">Save &amp; Rest</div>
      <div class="pc-save-desc">Your crew takes a moment to rest. Progress is saved and minor wear-and-tear is reduced.</div>
      <button class="pc-save-btn" data-action="do-save">[Save Progress]</button>
    </div>`;
  }

  private buildCargoBayView(): string {
    const ctx = this.currentContext;
    const inventory = ctx?.getInventory() ?? [];
    const maxSlots = ctx?.getMaxCargoSlots?.() ?? inventory.length;
    const usedSlots = inventory.filter(s => s.item !== null).length;
    const upgradeCost = getCargoUpgradeCost(maxSlots);

    // Upgrade bar
    let upgradeHtml: string;
    if (!ctx) {
      upgradeHtml = `<div class="pc-cargo-upgrade-btn maxed" style="cursor:default;">Approach planet to manage cargo</div>`;
    } else if (!upgradeCost) {
      upgradeHtml = `<div class="pc-cargo-upgrade-btn maxed">MAX CAPACITY</div>`;
    } else {
      const costParts: string[] = [`${upgradeCost.gold}× Gold`];
      if (upgradeCost.titanium > 0) costParts.push(`${upgradeCost.titanium}× Titanium`);
      const hasGold = InventorySystem.getQuantity(inventory, 'gold') >= upgradeCost.gold;
      const hasTitanium = upgradeCost.titanium === 0 || InventorySystem.getQuantity(inventory, 'titanium') >= upgradeCost.titanium;
      const canAfford = hasGold && hasTitanium;
      upgradeHtml = `
        <button class="pc-cargo-upgrade-btn" data-action="cargo-upgrade" ${canAfford ? '' : 'disabled'}>
          + Expand Slot
        </button>
        <span class="pc-cargo-upgrade-cost">${costParts.join(' + ')}</span>`;
    }

    // Slot grid
    const slotsHtml = inventory.map((slot, i) => {
      if (!slot.item) {
        return `<div class="pc-cargo-slot empty" data-slot-index="${i}"></div>`;
      }
      const info = ITEM_INFO[slot.item.resourceType as ItemId];
      const color = info ? `#${info.color.toString(16).padStart(6, '0')}` : '#7ec8e3';
      const label = info?.label ?? slot.item.resourceType;
      return `
        <div class="pc-cargo-slot has-item" data-slot-index="${i}" draggable="true"
             data-item-id="${slot.item.resourceType}">
          <div class="pc-cargo-color-dot" style="background:${color};color:${color};"></div>
          <div class="pc-cargo-item-label">${escapeTags(label)}</div>
          <div class="pc-cargo-qty">×${slot.item.quantity}</div>
        </div>`;
    }).join('');

    return `
    <div class="pc-cargo-view">
      <div class="pc-cargo-header-row">
        <span>
          <span class="pc-cargo-title">Cargo Bay</span>
          <span class="pc-cargo-count">${usedSlots}/${maxSlots} slots</span>
        </span>
        <span style="display:flex;align-items:center;gap:6px;">
          ${upgradeHtml}
        </span>
      </div>
      <div class="pc-cargo-grid" id="pc-cargo-grid">
        ${slotsHtml}
      </div>
    </div>`;
  }

  private refreshCargoView(): void {
    if (!this.overlay || this.activeTab !== 'cargo') return;
    const viewScreen = this.overlay.querySelector<HTMLDivElement>('#pc-view-screen');
    if (!viewScreen) return;
    viewScreen.innerHTML = this.buildCargoBayView();
    this.setupCargoBayDragDrop(viewScreen);
    this.setupCargoHoverTooltip(viewScreen);
  }

  private openCargoSlotMenu(slotIndex: number, slotEl: HTMLElement): void {
    const inventory = this.currentContext?.getInventory() ?? [];
    const slot = inventory[slotIndex];
    if (!slot?.item) return;

    const menu = document.createElement('div');
    menu.className = 'pc-cargo-slot-menu';
    menu.innerHTML = `
      <button class="pc-cargo-menu-btn" data-action="cargo-craft" data-slot-index="${slotIndex}">Craft</button>
      <button class="pc-cargo-menu-btn danger" data-action="cargo-drop-open" data-slot-index="${slotIndex}">Drop</button>`;
    slotEl.style.position = 'relative';
    slotEl.appendChild(menu);
  }

  private openDropModal(slotIndex: number): void {
    document.getElementById('pc-drop-modal-backdrop')?.remove();
    const inventory = this.currentContext?.getInventory() ?? [];
    const slot = inventory[slotIndex];
    if (!slot?.item) return;

    const itemId = slot.item.resourceType as ItemId;
    const maxQty = slot.item.quantity;
    const info = ITEM_INFO[itemId];

    const backdrop = document.createElement('div');
    backdrop.id = 'pc-drop-modal-backdrop';
    backdrop.innerHTML = `
    <div id="pc-drop-modal">
      <div class="pc-drop-title">DROP CARGO</div>
      <div class="pc-drop-item">${escapeTags(info?.title ?? itemId)}</div>
      <div class="pc-drop-qty-row">
        <span class="pc-drop-qty-label">Quantity</span>
        <div class="pc-drop-qty-controls">
          <button class="pc-drop-qty-btn" id="pc-drop-dec">−</button>
          <span class="pc-drop-qty-val" id="pc-drop-qty">1</span>
          <button class="pc-drop-qty-btn" id="pc-drop-inc">+</button>
        </div>
        <span class="pc-drop-qty-max">(max ${maxQty})</span>
      </div>
      <div class="pc-drop-btns">
        <button class="pc-drop-confirm" id="pc-drop-confirm">[Drop 1]</button>
        <button class="pc-drop-cancel" id="pc-drop-cancel">[Cancel]</button>
      </div>
    </div>`;
    document.body.appendChild(backdrop);

    let dropQty = 1;
    backdrop.addEventListener('click', (e: Event) => {
      const target = e.target as HTMLElement;
      if (target === backdrop || target.id === 'pc-drop-cancel') {
        backdrop.remove();
        return;
      }
      if (target.id === 'pc-drop-dec' || target.id === 'pc-drop-inc') {
        const delta = target.id === 'pc-drop-inc' ? 1 : -1;
        dropQty = Math.max(1, Math.min(maxQty, dropQty + delta));
        const qtyEl = backdrop.querySelector<HTMLElement>('#pc-drop-qty');
        if (qtyEl) qtyEl.textContent = String(dropQty);
        const confirmEl = backdrop.querySelector<HTMLElement>('#pc-drop-confirm');
        if (confirmEl) confirmEl.textContent = `[Drop ${dropQty}]`;
        return;
      }
      if (target.id === 'pc-drop-confirm') {
        this.currentContext?.removeFromInventory(slot.item!.resourceType, dropQty);
        const label = info?.title ?? itemId;
        this.showToast(`Dropped ${dropQty > 1 ? `${dropQty}× ` : ''}${label}.`);
        backdrop.remove();
        this.refreshCargoView();
        return;
      }
    });
  }

  private openCraftingSubmenu(slotIndex: number): void {
    const inventory = this.currentContext?.getInventory() ?? [];
    const slot = inventory[slotIndex];
    if (!slot?.item) return;
    const itemId = slot.item.resourceType as ItemId;

    const allRecipes = CraftingSystem.getAllRecipesUsingItem(itemId);
    if (allRecipes.length === 0) {
      this.showToast('No recipes use this item.');
      return;
    }

    const recipesHtml = allRecipes.map(recipe => {
      const canCraft = InventorySystem.hasIngredients(inventory, recipe.ingredients);
      const outInfo = ITEM_INFO[recipe.output];
      const ingredientsHtml = recipe.ingredients.map(ing => {
        const ingInfo = ITEM_INFO[ing.id];
        const have = InventorySystem.getQuantity(inventory, ing.id);
        const ok = have >= ing.quantity;
        return `<span class="${ok ? 'have' : 'missing'}">${ingInfo?.label ?? ing.id} ×${ing.quantity}</span>`;
      }).join(', ');

      return `
      <div class="pc-craft-recipe ${canCraft ? 'craftable' : 'uncraftable'}"
           ${canCraft ? `data-action="cargo-do-craft" data-recipe-output="${recipe.output}"` : ''}>
        <div class="pc-craft-recipe-output">
          <span>${outInfo?.title ?? recipe.output}</span>
          ${canCraft ? '<span class="craft-btn">[Craft]</span>' : ''}
        </div>
        <div class="pc-craft-ingredients">${ingredientsHtml}</div>
      </div>`;
    }).join('');

    const submenu = document.createElement('div');
    submenu.className = 'pc-craft-submenu';
    submenu.innerHTML = `
      <div class="pc-craft-submenu-header">
        <span>Recipes</span>
        <button class="pc-craft-submenu-close" data-action="cargo-close-craft">✕</button>
      </div>
      ${recipesHtml}`;

    const slotEl = this.overlay?.querySelector<HTMLElement>(`.pc-cargo-slot[data-slot-index="${slotIndex}"]`);
    if (slotEl) {
      slotEl.style.position = 'relative';
      slotEl.appendChild(submenu);
    }
  }

  private setupCargoBayDragDrop(container: HTMLElement): void {
    container.addEventListener('dragstart', (e: DragEvent) => {
      const slot = (e.target as HTMLElement).closest<HTMLElement>('.pc-cargo-slot.has-item');
      if (!slot) return;
      this.cargoDragSource = parseInt(slot.dataset.slotIndex!, 10);
      slot.classList.add('dragging');
      e.dataTransfer?.setData('text/plain', String(this.cargoDragSource));
    });

    container.addEventListener('dragend', (e: DragEvent) => {
      const slot = (e.target as HTMLElement).closest<HTMLElement>('.pc-cargo-slot');
      slot?.classList.remove('dragging');
      container.querySelectorAll('.pc-cargo-slot.drag-over').forEach(el => el.classList.remove('drag-over'));
      this.cargoDragSource = -1;
    });

    container.addEventListener('dragover', (e: DragEvent) => {
      const slot = (e.target as HTMLElement).closest<HTMLElement>('.pc-cargo-slot');
      if (!slot) return;
      e.preventDefault();
      container.querySelectorAll('.pc-cargo-slot.drag-over').forEach(el => el.classList.remove('drag-over'));
      slot.classList.add('drag-over');
    });

    container.addEventListener('dragleave', (e: DragEvent) => {
      const slot = (e.target as HTMLElement).closest<HTMLElement>('.pc-cargo-slot');
      slot?.classList.remove('drag-over');
    });

    container.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      const destSlot = (e.target as HTMLElement).closest<HTMLElement>('.pc-cargo-slot');
      if (!destSlot) return;
      destSlot.classList.remove('drag-over');
      const destIndex = parseInt(destSlot.dataset.slotIndex!, 10);
      if (this.cargoDragSource < 0 || this.cargoDragSource === destIndex) return;
      this.currentContext?.swapInventorySlots?.(this.cargoDragSource, destIndex);
      this.refreshCargoView();
    });
  }

  private setupCargoHoverTooltip(container: HTMLElement): void {
    let tooltip = document.getElementById('pc-cargo-tooltip') as HTMLDivElement | null;
    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.id = 'pc-cargo-tooltip';
      document.body.appendChild(tooltip);
    }
    const tip = tooltip;

    container.addEventListener('mousemove', (e: MouseEvent) => {
      const slot = (e.target as HTMLElement).closest<HTMLElement>('.pc-cargo-slot.has-item');
      if (!slot) {
        tip.classList.remove('visible');
        return;
      }
      const itemId = slot.dataset.itemId as ItemId | undefined;
      if (!itemId) { tip.classList.remove('visible'); return; }
      const info = ITEM_INFO[itemId];
      const inventory = this.currentContext?.getInventory() ?? [];
      const qty = InventorySystem.getQuantity(inventory, itemId);
      tip.innerHTML = `
        <div class="pc-tooltip-title">${escapeTags(info?.title ?? itemId)}</div>
        <div class="pc-tooltip-desc">${escapeTags(info?.description ?? '')}</div>
        <div class="pc-tooltip-qty">Quantity: ${qty}</div>`;
      tip.style.left = `${e.clientX + 14}px`;
      tip.style.top  = `${e.clientY - 8}px`;
      tip.classList.add('visible');
    });

    container.addEventListener('mouseleave', () => {
      tip.classList.remove('visible');
    });
  }

  // ── Event wiring ────────────────────────────────────────────────────────────

  private setupEventListeners(planet: Planet): void {
    const overlay = this.overlay;
    if (!overlay) return;
    const data = planet.cardData!;

    overlay.addEventListener('click', (e: Event) => {
      const target = e.target as HTMLElement;

      // Tab buttons
      const tabBtn = target.closest<HTMLButtonElement>('.pc-action-btn[data-tab]');
      if (tabBtn && !tabBtn.disabled) {
        const tab = tabBtn.dataset.tab!;
        this.switchTab(tab, data, overlay);
        return;
      }

      // Mission row
      const missionRow = target.closest<HTMLElement>('.pc-mission-row[data-mission-idx]');
      if (missionRow) {
        const idx = parseInt(missionRow.dataset.missionIdx!, 10);
        this.showMissionDetail(data.missions[idx], overlay);
        return;
      }

      // News row
      const newsRow = target.closest<HTMLElement>('.pc-news-row[data-news-idx]');
      if (newsRow) {
        const idx = parseInt(newsRow.dataset.newsIdx!, 10);
        this.showNewsDetail(data.news[idx], overlay);
        return;
      }

      // Cargo slot click (not a menu button — open the slot context menu)
      const cargoSlot = target.closest<HTMLElement>('.pc-cargo-slot.has-item');
      if (cargoSlot && !target.closest('[data-action]') && !target.closest('.pc-cargo-slot-menu') && !target.closest('.pc-craft-submenu')) {
        // Close any open menus first
        overlay.querySelector('.pc-cargo-slot-menu')?.remove();
        overlay.querySelector('.pc-craft-submenu')?.remove();
        const slotIndex = parseInt(cargoSlot.dataset.slotIndex!, 10);
        this.openCargoSlotMenu(slotIndex, cargoSlot);
        return;
      }

      // Clicking anywhere else closes menus
      if (!target.closest('.pc-cargo-slot-menu') && !target.closest('.pc-craft-submenu')) {
        overlay.querySelector('.pc-cargo-slot-menu')?.remove();
        overlay.querySelector('.pc-craft-submenu')?.remove();
      }

      // Back buttons + cargo bay actions
      const backEl = target.closest<HTMLElement>('[data-action]');
      if (backEl) {
        const action = backEl.dataset.action!;
        if (action === 'back-missions') { this.switchTab('missions', data, overlay); return; }
        if (action === 'back-news')     { this.switchTab('news', data, overlay); return; }
        if (action === 'do-save')       { this.doSave(); return; }

        // ── Cargo Bay actions ──────────────────────────────────────────
        if (action === 'cargo-menu') {
          const slotIndex = parseInt(backEl.dataset.slotIndex!, 10);
          this.openCargoSlotMenu(slotIndex, backEl as HTMLElement);
          return;
        }
        if (action === 'cargo-close-menu') {
          this.overlay?.querySelector('.pc-cargo-slot-menu')?.remove();
          return;
        }
        if (action === 'cargo-drop-open') {
          const slotIndex = parseInt(backEl.dataset.slotIndex!, 10);
          this.overlay?.querySelector('.pc-cargo-slot-menu')?.remove();
          this.openDropModal(slotIndex);
          return;
        }
        if (action === 'cargo-craft') {
          const slotIndex = parseInt(backEl.dataset.slotIndex!, 10);
          this.overlay?.querySelector('.pc-cargo-slot-menu')?.remove();
          this.openCraftingSubmenu(slotIndex);
          return;
        }
        if (action === 'cargo-close-craft') {
          this.overlay?.querySelector('.pc-craft-submenu')?.remove();
          return;
        }
        if (action === 'cargo-do-craft') {
          const recipeOutput = backEl.dataset.recipeOutput as ItemId;
          const ctx = this.currentContext;
          if (!ctx) return;
          const result = CraftingSystem.craft(
            ctx.getInventory(),
            recipeOutput,
            (type, qty) => ctx.removeFromInventory(type, qty),
            (type, qty) => ctx.addToInventory(type, qty),
          );
          this.overlay?.querySelector('.pc-craft-submenu')?.remove();
          if (result.success) {
            const outInfo = ITEM_INFO[recipeOutput];
            this.showToast(`Crafted: ${outInfo?.title ?? recipeOutput}`);
          } else {
            this.showToast(result.reason ?? 'Crafting failed.');
          }
          this.refreshCargoView();
          return;
        }
        if (action === 'cargo-upgrade') {
          const ctx = this.currentContext;
          if (!ctx) return;
          const maxSlots = ctx.getMaxCargoSlots?.() ?? 8;
          const cost = getCargoUpgradeCost(maxSlots);
          if (!cost) { this.showToast('Cargo bay is already at maximum capacity.'); return; }
          const inv = ctx.getInventory();
          const hasGold = InventorySystem.getQuantity(inv, 'gold') >= cost.gold;
          const hasTitanium = cost.titanium === 0 || InventorySystem.getQuantity(inv, 'titanium') >= cost.titanium;
          if (!hasGold || !hasTitanium) {
            const parts: string[] = [`${cost.gold}× Gold`];
            if (cost.titanium > 0) parts.push(`${cost.titanium}× Titanium`);
            this.showToast(`Need: ${parts.join(' + ')}`);
            return;
          }
          if (cost.gold > 0) ctx.removeFromInventory('gold', cost.gold);
          if (cost.titanium > 0) ctx.removeFromInventory('titanium', cost.titanium);
          ctx.expandCargoSlot?.();
          const newMax = ctx.getMaxCargoSlots?.() ?? maxSlots + 1;
          this.showToast(`Cargo bay expanded to ${newMax} slots.`);
          this.refreshCargoView();
          return;
        }
      }

      // Accept mission
      const acceptMission = target.closest<HTMLElement>('.pc-detail-accept[data-mission-id]');
      if (acceptMission) {
        this.showToast('Mission accepted. Check your mission log.');
        return;
      }

      // Barter button
      const barterBtn = target.closest<HTMLElement>('.pc-barter-btn[data-barter-item]');
      if (barterBtn && this.currentPlanet) {
        const itemId = barterBtn.dataset.barterItem as ItemId;
        const market = this.getOrCreateMarket(this.currentPlanet.id, data.marketType);
        const entry = MARKET_CONFIGS[market.type].entries.find(e => e.itemId === itemId);
        if (entry) this.openBarterModal(itemId, entry, market);
        return;
      }

      // Tarian button
      const tarianBtn = target.closest<HTMLElement>('.pc-tarian-btn[data-tarian-item]');
      if (tarianBtn && this.currentPlanet) {
        const itemId = tarianBtn.dataset.tarianItem as ItemId;
        const market = this.getOrCreateMarket(this.currentPlanet.id, data.marketType);
        const entry = MARKET_CONFIGS[market.type].entries.find(e => e.itemId === itemId);
        if (entry) this.openTarianModal(itemId, entry, market);
        return;
      }

      // Hire button
      const hireBtn = target.closest<HTMLElement>('.pc-hire-btn[data-crew-id]');
      if (hireBtn) {
        const crewId = hireBtn.dataset.crewId!;
        const crew = data.crewForHire.find(c => c.id === crewId);
        if (crew) this.showHireModal(crew);
        return;
      }

      // Merchant accept
      const merchantAccept = target.closest<HTMLElement>('.pc-merchant-accept');
      if (merchantAccept && data.featuredMerchant) {
        const m = data.featuredMerchant;
        const cost = m.cost.coins !== undefined ? `◈ ${m.cost.coins} credits` : 'a favor';
        this.showToast(`${m.name} — Service accepted for ${cost}. Economy system coming soon.`);
        return;
      }
    });
  }

  private switchTab(tab: string, data: PlanetCardData, overlay: HTMLDivElement): void {
    const viewScreen = overlay.querySelector<HTMLDivElement>('#pc-view-screen');
    if (!viewScreen) return;

    this.activeTab = tab;

    // Update button states
    overlay.querySelectorAll<HTMLElement>('.pc-action-btn[data-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });

    if (tab === 'missions') {
      viewScreen.innerHTML = this.buildMissionList(data.missions);
    } else if (tab === 'news') {
      viewScreen.innerHTML = this.buildNewsList(data.news);
    } else if (tab === 'save') {
      viewScreen.innerHTML = this.buildSaveView(data.isSafe);
    } else if (tab === 'cargo') {
      viewScreen.innerHTML = this.buildCargoBayView();
      this.setupCargoBayDragDrop(viewScreen);
      this.setupCargoHoverTooltip(viewScreen);
    }
  }

  private showMissionDetail(mission: Mission, overlay: HTMLDivElement): void {
    const viewScreen = overlay.querySelector<HTMLDivElement>('#pc-view-screen');
    if (!viewScreen) return;
    viewScreen.innerHTML = this.buildMissionDetail(mission);
  }

  private showNewsDetail(article: NewsArticle, overlay: HTMLDivElement): void {
    const viewScreen = overlay.querySelector<HTMLDivElement>('#pc-view-screen');
    if (!viewScreen) return;
    viewScreen.innerHTML = this.buildNewsDetail(article);
  }

  private doSave(): void {
    this.showToast('Progress saved. Your crew rests briefly.');
  }

  // ── Hire modal ──────────────────────────────────────────────────────────────

  private showHireModal(crew: CrewMember): void {
    const existing = document.getElementById('pc-hire-modal-backdrop');
    if (existing) existing.remove();

    const useTarian  = crew.rank >= 3;
    const itemType   = useTarian ? 'tarian_coins' : 'gold';
    const itemCount  = Math.ceil(crew.hireCost.coins / 100);
    const itemLabel  = useTarian ? 'Tarian Coins' : 'Gold';
    const rarityNote = useTarian ? ' <span style="color:#c8a030;font-size:9px;">(rare)</span>' : '';

    const statsHtml = Object.entries(crew.stats)
      .map(([k, v]) => `<div class="pc-modal-stat"><span>${k}</span><span class="val">${v}/10</span></div>`)
      .join('');

    const modal = document.createElement('div');
    modal.id = 'pc-hire-modal-backdrop';
    modal.innerHTML = `
    <div id="pc-hire-modal">
      <div class="pc-modal-title">${escapeTags(crew.name)}</div>
      <div style="font-size:11px;color:#5a9ab5;margin-bottom:8px;">${escapeTags(crew.role.toUpperCase())} — Rank ${crew.rank}</div>
      ${statsHtml}
      ${crew.trait ? `<div class="pc-modal-trait">Trait: ${escapeTags(crew.trait)}</div>` : ''}
      ${crew.backstory ? `<div class="pc-modal-backstory">${escapeTags(crew.backstory)}</div>` : ''}
      <div class="pc-modal-cost">Hire cost: ${itemCount} × ${escapeTags(itemLabel)}${rarityNote}</div>
      <div class="pc-modal-btns">
        <button class="pc-modal-confirm" data-action="hire-confirm">[Confirm Hire]</button>
        <button class="pc-modal-cancel" data-action="hire-cancel">[Cancel]</button>
      </div>
    </div>`;

    document.body.appendChild(modal);

    // ESC key closes the modal — prevents the game feeling "frozen" if the
    // player hits ESC while the hire dialog is open.
    const escHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        modal.remove();
        document.removeEventListener('keydown', escHandler);
      }
    };
    document.addEventListener('keydown', escHandler);

    modal.addEventListener('click', (e: Event) => {
      const target = e.target as HTMLElement;
      const action = target.closest<HTMLElement>('[data-action]')?.dataset.action;

      if (action === 'hire-confirm') {
        document.removeEventListener('keydown', escHandler);
        const ctx = this.currentContext;
        if (!ctx) {
          modal.remove();
          this.showToast('No ship context — cannot hire.');
          return;
        }

        // Check inventory for the required currency item
        const inventorySlot = ctx.getInventory().find(
          s => s.item?.resourceType === itemType && (s.item.quantity ?? 0) >= itemCount,
        );
        if (!inventorySlot) {
          this.showToast(`Not enough ${itemLabel} to hire ${crew.name}.`);
          modal.remove();
          return;
        }

        // Deduct currency and execute hire
        ctx.removeFromInventory(itemType as ItemType, itemCount);
        ctx.onHireCrew?.(crew);

        // Remove from planet's crew-for-hire list and refresh the card section
        const planet = this.currentPlanet;
        if (planet?.cardData) {
          const idx = planet.cardData.crewForHire.findIndex(c => c.id === crew.id);
          if (idx !== -1) planet.cardData.crewForHire.splice(idx, 1);
          this.rerenderCrewRow(planet.cardData);
        }

        modal.remove();
        this.showToast(`${crew.name} has joined your crew.`);

      } else if (action === 'hire-cancel' || target === modal) {
        document.removeEventListener('keydown', escHandler);
        modal.remove();
      }
    });
  }

  // ── Market helpers ──────────────────────────────────────────────────────────

  private getOrCreateMarket(planetId: string, marketType: MarketType): MarketState {
    if (!this.marketStates.has(planetId)) {
      this.marketStates.set(planetId, MarketSystem.createMarket(marketType));
    }
    const market = this.marketStates.get(planetId)!;
    MarketSystem.maybeRefresh(market);
    return market;
  }

  private refreshRightPanel(): void {
    if (!this.overlay || !this.currentPlanet) return;
    const data = this.currentPlanet.cardData!;
    const market = this.getOrCreateMarket(this.currentPlanet.id, data.marketType);
    const rightPanel = this.overlay.querySelector<HTMLElement>('#pc-right');
    if (rightPanel) rightPanel.outerHTML = this.buildRightPanel(data, market);
  }

  // ── Barter modal ─────────────────────────────────────────────────────────────

  private openBarterModal(itemId: ItemId, entry: MarketEntry, market: MarketState): void {
    document.getElementById('pc-barter-modal-backdrop')?.remove();
    this.barterOffer = new Map();
    this.barterBuyQty = 1;

    const unitAskTV = Math.round(TRADE_VALUES[itemId] * entry.priceMultiplier);
    const maxStock = market.stock.get(itemId) ?? 0;
    const marketType = market.type;
    const config = MARKET_CONFIGS[marketType];
    const isBlackMarket = config.minOfferTVPerItem !== undefined;
    const info = ITEM_INFO[itemId];

    let inventoryHtml = '';
    if (this.currentContext) {
      const ownedItems = this.currentContext.getInventory()
        .filter(s => s.item && s.item.quantity > 0)
        .map(s => s.item!);
      if (ownedItems.length === 0) {
        inventoryHtml = '<div style="color:#3a6070;font-size:10px;padding:4px 0;font-style:italic;">Your cargo is empty.</div>';
      } else {
        for (const item of ownedItems) {
          const iid = item.resourceType as ItemId;
          const iinfo = ITEM_INFO[iid];
          inventoryHtml += `
          <div class="pc-barter-inv-row" data-offer-id="${escapeTags(iid)}">
            <span class="pc-barter-inv-name">${escapeTags(iinfo?.title ?? iid)}</span>
            <span class="pc-barter-inv-owned">×${item.quantity}</span>
            <div class="pc-barter-inv-controls">
              <button class="pc-barter-qty-btn" data-offer-dec="${escapeTags(iid)}">−</button>
              <span class="pc-barter-qty" id="pc-barter-qty-${escapeTags(iid)}">0</span>
              <button class="pc-barter-qty-btn" data-offer-inc="${escapeTags(iid)}">+</button>
            </div>
          </div>`;
        }
      }
    }

    const backdrop = document.createElement('div');
    backdrop.id = 'pc-barter-modal-backdrop';
    backdrop.innerHTML = `
    <div id="pc-barter-modal">
      <div class="pc-barter-title">⬡ BARTER TRADE</div>
      <div class="pc-barter-acquiring">Acquiring: <span style="color:#00cfff">${escapeTags(info?.title ?? itemId)}</span></div>
      <div class="pc-barter-buy-row">
        <span class="pc-barter-buy-label">Quantity</span>
        <div class="pc-barter-buy-controls">
          <button class="pc-barter-qty-btn" id="pc-barter-buy-dec">−</button>
          <span class="pc-barter-buy-val" id="pc-barter-buy-qty">1</span>
          <button class="pc-barter-qty-btn" id="pc-barter-buy-inc">+</button>
        </div>
        <span class="pc-barter-buy-stock">${maxStock} in stock</span>
      </div>
      ${isBlackMarket ? `<div class="pc-barter-warning">⚠ Black Market: Only high-value goods accepted — no raw resources.</div>` : ''}
      <div class="pc-barter-meter-wrap">
        <div class="pc-barter-meter-track">
          <div class="pc-barter-meter-cover" id="pc-barter-meter-cover" style="width:100%"></div>
          <div class="pc-barter-meter-marker"></div>
        </div>
        <div class="pc-barter-meter-hint">Offer goods to fill the meter into the <span style="color:#44ff99">green zone</span></div>
      </div>
      <div class="pc-barter-offer-label">Your offer</div>
      <div class="pc-barter-inventory">${inventoryHtml}</div>
      <div class="pc-barter-result" id="pc-barter-result"></div>
      <div class="pc-barter-btns">
        <button class="pc-barter-confirm" id="pc-barter-confirm" disabled>[Confirm Trade]</button>
        <button class="pc-barter-cancel-btn" id="pc-barter-cancel">[Cancel]</button>
      </div>
    </div>`;
    document.body.appendChild(backdrop);

    backdrop.addEventListener('click', (e: Event) => {
      const target = e.target as HTMLElement;

      if (target === backdrop || target.id === 'pc-barter-cancel') {
        backdrop.remove();
        return;
      }
      if (target.id === 'pc-barter-buy-dec' || target.id === 'pc-barter-buy-inc') {
        const delta = target.id === 'pc-barter-buy-inc' ? 1 : -1;
        this.barterBuyQty = Math.max(1, Math.min(maxStock, this.barterBuyQty + delta));
        const qtyEl = backdrop.querySelector<HTMLElement>('#pc-barter-buy-qty');
        if (qtyEl) qtyEl.textContent = String(this.barterBuyQty);
        this.updateBarterTotals(backdrop, unitAskTV * this.barterBuyQty, marketType);
        return;
      }
      if (target.id === 'pc-barter-confirm') {
        this.executeBarter(itemId, entry, market, unitAskTV * this.barterBuyQty, marketType, backdrop, this.barterBuyQty);
        return;
      }
      const incBtn = target.closest<HTMLElement>('[data-offer-inc]');
      if (incBtn) {
        this.adjustOffer(incBtn.dataset.offerInc as ItemId, 1, backdrop, unitAskTV * this.barterBuyQty, marketType);
        return;
      }
      const decBtn = target.closest<HTMLElement>('[data-offer-dec]');
      if (decBtn) {
        this.adjustOffer(decBtn.dataset.offerDec as ItemId, -1, backdrop, unitAskTV * this.barterBuyQty, marketType);
        return;
      }
    });
  }

  private adjustOffer(itemId: ItemId, delta: number, modal: HTMLElement, askTV: number, marketType: MarketType): void {
    if (!this.currentContext) return;
    const slot = this.currentContext.getInventory().find(s => s.item?.resourceType === itemId);
    const maxQty = slot?.item?.quantity ?? 0;
    const current = this.barterOffer.get(itemId) ?? 0;
    const newQty = Math.max(0, Math.min(maxQty, current + delta));

    if (newQty === 0) this.barterOffer.delete(itemId);
    else this.barterOffer.set(itemId, newQty);

    const qtyEl = modal.querySelector<HTMLElement>(`#pc-barter-qty-${itemId}`);
    if (qtyEl) qtyEl.textContent = String(newQty);
    const row = modal.querySelector<HTMLElement>(`[data-offer-id="${itemId}"]`);
    if (row) row.classList.toggle('selected', newQty > 0);

    this.updateBarterTotals(modal, askTV, marketType);
  }

  private updateBarterTotals(modal: HTMLElement, askTV: number, marketType: MarketType): void {
    const offer: BarterOffer = {
      items: Array.from(this.barterOffer.entries()).map(([id, quantity]) => ({ id: id as ItemId, quantity })),
    };
    const result = BarterSystem.evaluateOffer(offer, askTV, marketType);

    const coverEl = modal.querySelector<HTMLElement>('#pc-barter-meter-cover');
    const resultEl = modal.querySelector<HTMLElement>('#pc-barter-result');
    const confirmEl = modal.querySelector<HTMLButtonElement>('#pc-barter-confirm');

    // Drive the gradient meter: cover shrinks from right as offer TV grows.
    // Full bar revealed at 2× ask; threshold marker sits at 50% (= 1× ask).
    if (coverEl && askTV > 0) {
      const revealRatio = Math.min(result.offeredTV / (askTV * 2), 1);
      coverEl.style.width = `${(1 - revealRatio) * 100}%`;
    }

    if (resultEl) {
      if (result.accepted) {
        if (result.surplusTV > 0) {
          resultEl.textContent = 'Generous offer — faction relations will improve.';
          resultEl.style.color = '#44ff99';
        } else {
          resultEl.textContent = 'Minimum offer — faction relations will decline slightly.';
          resultEl.style.color = '#ffcc44';
        }
      } else if (offer.items.length > 0 && !result.reason?.includes('Black Market')) {
        resultEl.textContent = 'Offer insufficient — add more items.';
        resultEl.style.color = '#ff6644';
      } else if (result.reason?.includes('Black Market') || result.reason?.includes("won't accept")) {
        resultEl.textContent = 'Rejected: Black Market requires higher-value goods.';
        resultEl.style.color = '#ffcc44';
      } else {
        resultEl.textContent = '';
      }
    }
    if (confirmEl) confirmEl.disabled = !result.accepted;
  }

  private executeBarter(
    itemId: ItemId,
    _entry: MarketEntry,
    market: MarketState,
    askTV: number,
    marketType: MarketType,
    modal: HTMLElement,
    buyQty: number = 1,
  ): void {
    if (!this.currentContext) return;
    const offer: BarterOffer = {
      items: Array.from(this.barterOffer.entries()).map(([id, quantity]) => ({ id: id as ItemId, quantity })),
    };
    const result = BarterSystem.evaluateOffer(offer, askTV, marketType);
    if (!result.accepted) return;

    const availableStock = market.stock.get(itemId) ?? 0;
    if (availableStock < buyQty) {
      this.showToast('Not enough stock.');
      modal.remove();
      return;
    }

    // Deduct offered items
    for (const item of offer.items) {
      if (!this.currentContext.removeFromInventory(item.id as ItemType, item.quantity)) {
        this.showToast('Trade failed — inventory error.');
        modal.remove();
        return;
      }
    }
    // Add purchased items
    if (!this.currentContext.addToInventory(itemId as ItemType, buyQty)) {
      // Cargo full — rollback
      for (const item of offer.items) this.currentContext.addToInventory(item.id as ItemType, item.quantity);
      this.showToast('Cargo bay is full.');
      modal.remove();
      return;
    }

    market.stock.set(itemId, availableStock - buyQty);
    modal.remove();
    this.refreshRightPanel();

    const itemLabel = `${buyQty > 1 ? `${buyQty}× ` : ''}${ITEM_INFO[itemId]?.title ?? itemId}`;
    const factionId = this.currentPlanet?.cardData?.factionId ?? null;
    const factionName = this.currentPlanet?.cardData?.factionName ?? null;

    if (factionId) {
      if (result.surplusTV > 0) {
        FactionManager.getInstance().adjustRelationship(factionId, 2);
        this.showToast(`Acquired: ${itemLabel}. Relations with ${factionName ?? factionId} improved.`);
      } else {
        FactionManager.getInstance().adjustRelationship(factionId, -2);
        this.showToast(`Acquired: ${itemLabel}. Minimum offer noted by ${factionName ?? factionId}.`);
      }
    } else {
      this.showToast(`Acquired: ${itemLabel}`);
    }
  }

  // ── Tarian modal ─────────────────────────────────────────────────────────────

  private openTarianModal(itemId: ItemId, entry: MarketEntry, market: MarketState): void {
    document.getElementById('pc-tarian-modal-backdrop')?.remove();

    const tarianCost = Math.round(TRADE_VALUES[itemId] * entry.priceMultiplier);
    const ownedTarian = this.currentContext
      ? (this.currentContext.getInventory().find(s => s.item?.resourceType === 'tarian_coins')?.item?.quantity ?? 0)
      : 0;
    const info = ITEM_INFO[itemId];
    const canAfford = ownedTarian >= tarianCost;

    const backdrop = document.createElement('div');
    backdrop.id = 'pc-tarian-modal-backdrop';
    backdrop.innerHTML = `
    <div id="pc-tarian-modal">
      <div class="pc-tarian-title">◈ TARIAN EXCHANGE</div>
      <div class="pc-tarian-acquiring">Acquiring: <span style="color:#ddaa22">${escapeTags(info?.title ?? itemId)}</span></div>
      <div class="pc-tarian-cost">Cost: ◈ ${tarianCost} Tarian Coins</div>
      <div class="pc-tarian-balance ${canAfford ? 'sufficient' : 'insufficient'}">
        Your balance: ◈ ${ownedTarian} Tarian Coins${!canAfford ? ` (need ${tarianCost - ownedTarian} more)` : ''}
      </div>
      <div class="pc-tarian-btns">
        <button class="pc-tarian-confirm" ${canAfford ? '' : 'disabled'}>[Purchase]</button>
        <button class="pc-tarian-cancel-btn">[Cancel]</button>
      </div>
    </div>`;
    document.body.appendChild(backdrop);

    backdrop.addEventListener('click', (e: Event) => {
      const target = e.target as HTMLElement;
      if (target === backdrop || target.classList.contains('pc-tarian-cancel-btn')) {
        backdrop.remove();
        return;
      }
      if (target.classList.contains('pc-tarian-confirm') && !target.hasAttribute('disabled')) {
        this.executeTarianPurchase(itemId, tarianCost, market, backdrop);
      }
    });
  }

  private executeTarianPurchase(itemId: ItemId, tarianCost: number, market: MarketState, modal: HTMLElement): void {
    if (!this.currentContext) return;

    if (!this.currentContext.removeFromInventory('tarian_coins' as ItemType, tarianCost)) {
      this.showToast('Insufficient Tarian Coins.');
      modal.remove();
      return;
    }
    if (!this.currentContext.addToInventory(itemId as ItemType, 1)) {
      // Rollback
      this.currentContext.addToInventory('tarian_coins' as ItemType, tarianCost);
      this.showToast('Cargo bay is full.');
      modal.remove();
      return;
    }

    market.stock.set(itemId, (market.stock.get(itemId) ?? 1) - 1);
    modal.remove();
    this.refreshRightPanel();
    this.showToast(`Acquired: ${ITEM_INFO[itemId]?.title ?? itemId}`);
  }

  // ── Toast notification ──────────────────────────────────────────────────────

  private showToast(message: string): void {
    if (!this.toast) {
      this.toast = document.createElement('div');
      this.toast.id = 'pc-toast';
      document.body.appendChild(this.toast);
    }
    this.toast.textContent = message;
    this.toast.classList.add('pc-toast-show');

    if (this.toastTimeout !== null) clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      this.toast?.classList.remove('pc-toast-show');
      this.toastTimeout = null;
    }, 3000);
  }

  // ── Style injection ─────────────────────────────────────────────────────────

  private static injectStyles(): void {
    if (PlanetCard.stylesInjected) return;
    PlanetCard.stylesInjected = true;
    const style = document.createElement('style');
    style.id = 'planet-card-styles';
    style.textContent = STYLES;
    document.head.appendChild(style);
  }
}
