import Phaser from 'phaser';
import { StarSystem } from '../types/game';
import { ProceduralGenerator } from '../systems/ProceduralGenerator';
import { FactionManager } from '../systems/FactionManager';

export class GalaxyMapScene extends Phaser.Scene {
  private stars: StarSystem[] = [];
  private starSprites: Map<string, Phaser.GameObjects.Graphics> = new Map();
  private selectedStar: StarSystem | null = null;
  private playerLocationMarker!: Phaser.GameObjects.Graphics;
  private currentStarId: string = 'star-0';
  private infoText!: Phaser.GameObjects.Text;
  private titleText!: Phaser.GameObjects.Text;
  private instructionsText!: Phaser.GameObjects.Text;
  private controls!: Phaser.Cameras.Controls.SmoothedKeyControl;
  private uiCamera!: Phaser.Cameras.Scene2D.Camera;
  private galaxySkyTile: Phaser.GameObjects.TileSprite | null = null;

  // Warp range + fog of war state
  private warpFuelActive: boolean = false;
  private revealedSystemIds: Set<string> = new Set();
  private reachableSystemIds: Set<string> = new Set();
  private fogTexture: Phaser.GameObjects.RenderTexture | null = null;
  
  constructor() {
    super({ key: 'GalaxyMapScene' });
  }

  preload() {
    if (!this.textures.exists('bg-galaxy')) {
      this.load.image('bg-galaxy', '/assets/bg-galaxy.png');
    }
  }

  create() {
    console.log('🌌 Galaxy Map Scene initialized');
    
    // Restore galaxy from registry if it exists, otherwise generate new one
    const savedStars = this.registry.get('galaxyStars');
    if (savedStars) {
      this.stars = savedStars;
      console.log('📍 Restored galaxy from save');
    } else {
      this.stars = ProceduralGenerator.generateGalaxy(75);
      this.registry.set('galaxyStars', this.stars);
      console.log('🌟 Generated new galaxy');
    }
    
    // Restore current location
    const savedLocation = this.registry.get('currentStarId');
    if (savedLocation) {
      this.currentStarId = savedLocation;
    }

    // Load warp fuel + fog-of-war state
    this.warpFuelActive = this.registry.get('warpFuelActive') ?? false;
    const savedRevealed: string[] = this.registry.get('revealedSystemIds') ?? [];
    this.revealedSystemIds = new Set(savedRevealed);

    // Compute which systems are reachable (1 hop default, 2 hops with warp fuel)
    this.reachableSystemIds = this.getReachableSystemIds(
      this.currentStarId,
      this.warpFuelActive ? 2 : 1
    );

    // Reveal current star + all reachable systems (persistent fog memory)
    this.revealedSystemIds.add(this.currentStarId);
    for (const id of this.reachableSystemIds) {
      this.revealedSystemIds.add(id);
    }
    this.registry.set('revealedSystemIds', Array.from(this.revealedSystemIds));

    // Setup main camera for game world
    this.cameras.main.setBounds(-5000, -5000, 10000, 10000);
    this.cameras.main.setZoom(0.3);
    
    // Create a separate UI camera that doesn't zoom
    this.uiCamera = this.cameras.add(0, 0, this.cameras.main.width, this.cameras.main.height);
    this.uiCamera.setScroll(0, 0);
    
    // Setup camera controls
    const cursors = this.input.keyboard!.createCursorKeys();
    const controlConfig = {
      camera: this.cameras.main,
      left: cursors.left,
      right: cursors.right,
      up: cursors.up,
      down: cursors.down,
      acceleration: 0.5,
      drag: 0.01,
      maxSpeed: 2.0
    };
    this.controls = new Phaser.Cameras.Controls.SmoothedKeyControl(controlConfig);
    
    // Draw background starfield
    this.createStarfield();

    // Draw fog of war overlay (above stars, below UI)
    this.drawFog();

    // Draw all star systems
    this.drawStars();

    // Create player location marker
    this.createPlayerMarker();

    // Setup UI (will be on the UI camera)
    this.createUI();

    // Setup input
    this.setupInput();

    // Center camera on current system
    const currentStar = this.stars.find(s => s.id === this.currentStarId) ?? this.stars[0];
    this.cameras.main.centerOn(currentStar.position.x, currentStar.position.y);
  }

  update(time: number, delta: number) {
    // Update camera controls
    this.controls.update(delta);

    // Subtle parallax drift on the skybox as the camera pans
    if (this.galaxySkyTile) {
      this.galaxySkyTile.tilePositionX = this.cameras.main.scrollX * 0.04;
      this.galaxySkyTile.tilePositionY = this.cameras.main.scrollY * 0.04;
    }
    
    // Update player marker pulse effect
    if (this.playerLocationMarker) {
      const pulse = Math.sin(time / 300) * 0.2 + 1;
      this.playerLocationMarker.setScale(pulse);
    }
    
    // Update selected star highlight
    if (this.selectedStar) {
      const sprite = this.starSprites.get(this.selectedStar.id);
      if (sprite) {
        const highlight = Math.sin(time / 200) * 0.3 + 1;
        sprite.setScale(highlight);
      }
    }
  }

  private createStarfield() {
    const w = this.cameras.main.width;
    const h = this.cameras.main.height;

    // Tiled skybox — stays on cameras.main (NOT uiCamera, which draws on top of everything).
    // screen_x = halfWidth + worldX * zoom, so position (0,0) maps to the screen center.
    // Size the sprite to cover the viewport at the minimum allowed zoom (0.2) so it never
    // leaves gaps regardless of how far out the player zooms.
    // tileScale is fixed (not zoom-dependent) to avoid pixelation when zoomed in.
    if (this.textures.exists('bg-galaxy')) {
      const minZoom = 0.08; // well below the actual clamp min (0.2) — guarantees full coverage
      this.galaxySkyTile = this.add.tileSprite(
        0, 0,
        w / minZoom,  // covers viewport at minimum zoom level with generous headroom
        h / minZoom,
        'bg-galaxy'
      );
      this.galaxySkyTile.setScrollFactor(0);
      this.galaxySkyTile.setDepth(-100);
      this.galaxySkyTile.setTileScale(1.5); // fixed scale — avoids pixelation across zoom range
      this.uiCamera.ignore(this.galaxySkyTile);  // keep off the uiCamera (it renders on top)
    }

    // Procedural foreground dots drawn in world space for subtle parallax
    const graphics = this.add.graphics();
    graphics.setDepth(-1);
    this.uiCamera.ignore(graphics);

    for (let i = 0; i < 500; i++) {
      const x = (Math.random() - 0.5) * 10000;
      const y = (Math.random() - 0.5) * 10000;
      const brightness = Math.random() * 0.5 + 0.5;
      graphics.fillStyle(0xFFFFFF, brightness * 0.25);
      graphics.fillCircle(x, y, 1);
    }
  }

  private drawStars() {
    this.stars.forEach(star => {
      const graphics = this.add.graphics();
      const color = this.getStarColor(star.type);
      const size = this.getStarSize(star.type);
      
      graphics.setPosition(star.position.x, star.position.y);
      
      // Draw glow
      graphics.fillStyle(color, 0.2);
      graphics.fillCircle(0, 0, size * 3);
      
      // Draw star - brighter if visited
      graphics.fillStyle(color, star.visited ? 1.0 : 0.4);
      graphics.fillCircle(0, 0, size);

      // Draw faction control ring if system is controlled
      if (star.controllingFactionId) {
        const faction = FactionManager.getInstance().getFaction(star.controllingFactionId);
        if (faction) {
          const ringColor = parseInt(faction.color.replace('#', ''), 16);
          graphics.lineStyle(2, ringColor, 0.8);
          graphics.strokeCircle(0, 0, size + 4);
        }
      }

      // Draw reachable indicator ring (cyan, shows jumpable systems)
      if (this.reachableSystemIds.has(star.id)) {
        graphics.lineStyle(2, 0x00DDDD, 0.55);
        graphics.strokeCircle(0, 0, size * 4.5);
      }

      // Only revealed systems are interactive and show their name
      const isRevealed = this.revealedSystemIds.has(star.id);
      if (isRevealed) {
        graphics.setInteractive(
          new Phaser.Geom.Circle(0, 0, size * 3),
          Phaser.Geom.Circle.Contains
        );
        graphics.on('pointerover', () => this.onStarHover(star));
        graphics.on('pointerout', () => this.onStarOut(star));
        graphics.on('pointerdown', () => this.onStarClick(star));
      }

      this.starSprites.set(star.id, graphics);

      // UI camera ignores star graphics
      this.uiCamera.ignore(graphics);

      // Draw star name only if visited and not behind fog
      if (star.visited && isRevealed) {
        const text = this.add.text(star.position.x, star.position.y + size + 15, star.name, {
          fontSize: '24px',
          color: '#ffffff',
          stroke: '#000000',
          strokeThickness: 4,
        });
        text.setOrigin(0.5);
        this.uiCamera.ignore(text);
      }
    });
  }

  private createPlayerMarker() {
    const currentStar = this.stars.find(s => s.id === this.currentStarId);
    if (!currentStar) return;
    
    this.playerLocationMarker = this.add.graphics();
    this.playerLocationMarker.setPosition(currentStar.position.x, currentStar.position.y);
    this.playerLocationMarker.lineStyle(4, 0x00FF00, 1);
    this.playerLocationMarker.strokeCircle(0, 0, 50);
    this.playerLocationMarker.lineStyle(2, 0x00FF00, 1);
    this.playerLocationMarker.strokeCircle(0, 0, 60);
    this.playerLocationMarker.setDepth(100);
    
    // UI camera ignores player marker
    this.uiCamera.ignore(this.playerLocationMarker);
  }

  private createUI() {
    // Title - fixed position, not affected by camera
    this.titleText = this.add.text(20, 20, 'GALAXY MAP', {
      fontSize: '36px',
      color: '#00FF00',
      fontFamily: 'Courier New',
      stroke: '#000000',
      strokeThickness: 4,
    });
    this.titleText.setDepth(2000);
    // Main camera ignores UI - only UI camera sees it
    this.cameras.main.ignore(this.titleText);
    
    // Info panel - fixed position
    this.infoText = this.add.text(20, 70, this.getInfoText(), {
      fontSize: '18px',
      color: '#FFFFFF',
      fontFamily: 'Courier New',
      backgroundColor: '#000000',
      padding: { x: 10, y: 10 },
    });
    this.infoText.setDepth(2000);
    this.cameras.main.ignore(this.infoText);
    
    // Instructions - fixed position at bottom
    this.instructionsText = this.add.text(20, this.cameras.main.height - 100, 
      'ARROW KEYS: Pan camera | MOUSE WHEEL: Zoom | MIDDLE MOUSE: Drag\nCLICK STAR: Warp to system | ENTER: Enter current system\nR: Generate new galaxy', {
      fontSize: '14px',
      color: '#888888',
      fontFamily: 'Courier New',
      backgroundColor: '#000000',
      padding: { x: 10, y: 5 },
    });
    this.instructionsText.setDepth(2000);
    this.cameras.main.ignore(this.instructionsText);
  }

  private setupInput() {
    // Mouse wheel zoom
    this.input.on('wheel', (_pointer: any, _gameObjects: any, _deltaX: number, deltaY: number) => {
      const zoomAmount = deltaY > 0 ? -0.05 : 0.05;
      const newZoom = Phaser.Math.Clamp(this.cameras.main.zoom + zoomAmount, 0.2, 1.5);
      this.cameras.main.setZoom(newZoom);
    });
    
    // Middle mouse button drag
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (pointer.isDown && pointer.middleButtonDown()) {
        this.cameras.main.scrollX -= (pointer.x - pointer.prevPosition.x) / this.cameras.main.zoom;
        this.cameras.main.scrollY -= (pointer.y - pointer.prevPosition.y) / this.cameras.main.zoom;
      }
    });
    
    // Enter key to enter current system
    const enterKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER);
    enterKey.on('down', () => {
      const currentStar = this.stars.find(s => s.id === this.currentStarId);
      if (currentStar) {
        this.enterStarSystem(currentStar);
      }
    });
    
    // R key to regenerate galaxy (for testing/new game)
    const rKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    rKey.on('down', () => {
      if (confirm('Generate a new galaxy? This will reset all progress.')) {
        this.regenerateGalaxy();
      }
    });
  }

  private onStarHover(star: StarSystem) {
    if (this.selectedStar?.id !== star.id) {
      this.selectedStar = star;
      this.infoText.setText(this.getInfoText());
    }
  }

  private onStarOut(star: StarSystem) {
    if (this.selectedStar?.id === star.id) {
      this.selectedStar = null;
      this.infoText.setText(this.getInfoText());
      
      const sprite = this.starSprites.get(star.id);
      if (sprite) {
        sprite.setScale(1);
      }
    }
  }

  private onStarClick(star: StarSystem) {
    if (star.id === this.currentStarId) {
      this.enterStarSystem(star);
    } else if (this.reachableSystemIds.has(star.id)) {
      this.warpToSystem(star);
    } else {
      const msg = this.warpFuelActive
        ? 'Beyond extended warp range — too far to reach'
        : 'Out of jump range — use Warp Fuel to extend range';
      this.showMapNotification(msg);
    }
  }

  private warpToSystem(star: StarSystem) {
    console.log(`🚀 Warping to ${star.name}`);

    // Consume warp fuel on jump
    if (this.warpFuelActive) {
      this.warpFuelActive = false;
      this.registry.set('warpFuelActive', false);
    }

    // Mark as discovered and visited
    star.discovered = true;
    star.visited = true;

    // Update current location
    this.currentStarId = star.id;

    // Move player marker
    this.playerLocationMarker.setPosition(star.position.x, star.position.y);

    // Enter the system
    this.enterStarSystem(star);
  }

  private enterStarSystem(star: StarSystem) {
    console.log(`📍 Entering ${star.name} system`);
    
    // Generate system data if not already generated
    if (!star.systemData) {
      star.systemData = ProceduralGenerator.generateSystemData(star.id, star.type, star.controllingFactionId);
    }
    
    // Save galaxy state before leaving
    this.registry.set('galaxyStars', this.stars);
    this.registry.set('currentStarId', this.currentStarId);
    
    // Switch to star system scene
    this.scene.start('StarSystemScene', { 
      starSystem: star,
      stars: this.stars 
    });
  }

  private getInfoText(): string {
    const warpLine = this.warpFuelActive ? '⛽ WARP FUEL ACTIVE — Extended range' : '';

    if (this.selectedStar) {
      const isCurrentStar = this.selectedStar.id === this.currentStarId;
      const isReachable = this.reachableSystemIds.has(this.selectedStar.id);

      const status = isCurrentStar
        ? 'CURRENT LOCATION'
        : this.selectedStar.visited
          ? 'VISITED'
          : 'UNVISITED';

      const rangeStatus = isCurrentStar ? '' : isReachable ? '✓ In jump range' : '✗ Out of jump range';
      const action = isCurrentStar
        ? 'Click to enter system'
        : isReachable
          ? 'Click to warp'
          : 'Use Warp Fuel to reach this system';

      const fm = FactionManager.getInstance();
      const factionName = this.selectedStar.controllingFactionId
        ? fm.getFaction(this.selectedStar.controllingFactionId)?.name ?? 'Unknown'
        : 'Neutral';

      return [
        warpLine,
        `Star: ${this.selectedStar.name}`,
        `Type: ${this.selectedStar.type.toUpperCase()}`,
        `Controlled by: ${factionName}`,
        `Status: ${status}`,
        rangeStatus,
        action,
      ].filter(l => l !== '').join('\n');
    }

    const currentStar = this.stars.find(s => s.id === this.currentStarId);
    return [
      warpLine,
      `Current Location: ${currentStar?.name || 'Unknown'}`,
      `Systems Discovered: ${this.stars.filter(s => s.visited).length}/${this.stars.length}`,
      '',
      'Hover over a star for details',
    ].filter(l => l !== '').join('\n');
  }

  private getStarColor(type: StarSystem['type']): number {
    switch (type) {
      case 'red-dwarf': return 0xFF4444;
      case 'yellow-star': return 0xFFFF44;
      case 'blue-giant': return 0x4444FF;
      case 'white-dwarf': return 0xFFFFFF;
      default: return 0xFFFFFF;
    }
  }

  private getStarSize(type: StarSystem['type']): number {
    switch (type) {
      case 'red-dwarf': return 20;
      case 'yellow-star': return 25;
      case 'blue-giant': return 35;
      case 'white-dwarf': return 18;
      default: return 25;
    }
  }

  private regenerateGalaxy() {
    console.log('🔄 Regenerating galaxy...');

    this.registry.remove('galaxyStars');
    this.registry.remove('currentStarId');
    this.registry.remove('warpFuelActive');
    this.registry.remove('revealedSystemIds');

    this.scene.restart();
  }

  // ── Fog of war ────────────────────────────────────────────────────────────

  /**
   * Draws a black fog overlay with erased holes for the current jump range
   * circle and small memory patches for all previously revealed systems.
   */
  private drawFog(): void {
    const currentStar = this.stars.find(s => s.id === this.currentStarId);
    if (!currentStar) return;

    const RT_SIZE = 2048;
    const WORLD_SIZE = 10000;
    const WORLD_ORIGIN = -5000;
    const SCALE = WORLD_SIZE / RT_SIZE; // world units per RT pixel

    this.fogTexture = this.add.renderTexture(WORLD_ORIGIN, WORLD_ORIGIN, RT_SIZE, RT_SIZE);
    this.fogTexture.setOrigin(0, 0);
    this.fogTexture.setScale(SCALE, SCALE);
    this.fogTexture.fill(0x000000, 0.92);
    this.fogTexture.setDepth(10);
    this.uiCamera.ignore(this.fogTexture);

    // Convert world → RT pixel coords
    const toRT = (wx: number, wy: number) => ({
      x: (wx - WORLD_ORIGIN) / SCALE,
      y: (wy - WORLD_ORIGIN) / SCALE,
    });

    const eraser = this.make.graphics({ add: false });
    eraser.fillStyle(0xffffff, 1);

    // 1. Large circle at current star — sized to show closest 3 (or 5 with warp fuel)
    const maxVisible = this.warpFuelActive ? 5 : 3;
    const revealRadius = this.computeRevealRadius(currentStar, this.reachableSystemIds, maxVisible);
    eraser.fillCircle(0, 0, revealRadius / SCALE);
    const cur = toRT(currentStar.position.x, currentStar.position.y);
    this.fogTexture.erase(eraser, cur.x, cur.y);

    // 2. Small memory patches for every previously revealed system
    const MEMORY_RT_RADIUS = 200 / SCALE; // 200 world-unit radius in RT pixels
    eraser.clear();
    eraser.fillStyle(0xffffff, 1);
    eraser.fillCircle(0, 0, MEMORY_RT_RADIUS);
    for (const id of this.revealedSystemIds) {
      if (id === this.currentStarId) continue; // already covered above
      const sys = this.stars.find(s => s.id === id);
      if (!sys) continue;
      const pos = toRT(sys.position.x, sys.position.y);
      this.fogTexture.erase(eraser, pos.x, pos.y);
    }

    eraser.destroy();
  }

  // ── Range helpers ─────────────────────────────────────────────────────────

  /**
   * BFS up to `hops` hops from startId using adjacentSystemIds.
   * Returns a Set of reachable system IDs (not including startId itself).
   */
  private getReachableSystemIds(startId: string, hops: number): Set<string> {
    const reachable = new Set<string>();
    let frontier = [startId];

    for (let hop = 0; hop < hops; hop++) {
      const next: string[] = [];
      for (const id of frontier) {
        const sys = this.stars.find(s => s.id === id);
        if (!sys) continue;
        for (const adjId of sys.adjacentSystemIds) {
          if (!reachable.has(adjId) && adjId !== startId) {
            reachable.add(adjId);
            next.push(adjId);
          }
        }
      }
      frontier = next;
    }

    return reachable;
  }

  /**
   * Returns the radius of the fog reveal circle — the distance from
   * currentStar to its farthest reachable system, plus padding.
   */
  private computeRevealRadius(currentStar: StarSystem, reachableIds: Set<string>, maxVisible: number = 3): number {
    const distances: number[] = [];
    for (const id of reachableIds) {
      const sys = this.stars.find(s => s.id === id);
      if (!sys) continue;
      distances.push(Math.hypot(
        sys.position.x - currentStar.position.x,
        sys.position.y - currentStar.position.y
      ));
    }
    if (distances.length === 0) return 300;
    distances.sort((a, b) => a - b);
    // Use the Nth closest distance as the cutoff (capped at available count)
    const cutoff = distances[Math.min(maxVisible - 1, distances.length - 1)];
    return cutoff + 180; // padding so the cutoff star sits comfortably inside the hole
  }

  // ── UI helpers ────────────────────────────────────────────────────────────

  /** Displays a brief fade-out notification on the galaxy map screen. */
  private showMapNotification(message: string): void {
    const w = this.cameras.main.width;
    const h = this.cameras.main.height;

    const text = this.add.text(w / 2, h - 140, message, {
      fontSize: '18px',
      color: '#FF8888',
      fontFamily: 'Courier New',
      backgroundColor: '#000000',
      padding: { x: 12, y: 6 },
    });
    text.setScrollFactor(0);
    text.setDepth(3000);
    text.setOrigin(0.5, 0);
    this.cameras.main.ignore(text);

    this.tweens.add({
      targets: text,
      alpha: 0,
      delay: 2000,
      duration: 500,
      onComplete: () => text.destroy(),
    });
  }
}
