import Phaser from 'phaser';
import { StarSystem, Planet, Asteroid, Nebula, Shipwreck, ItemType, NPCSystemContext, NPCShipRef } from '../types/game';
import { PlayerShip } from '../entities/PlayerShip';
import { NPCShip } from '../entities/NPCShip';
import { GRAVITY_CONFIG } from '../config/gameConfig';
import { PlanetCard, PlanetCardContext, PlanetSpriteInfo } from '../ui/PlanetCard';
import { DropSystem } from '../systems/DropSystem';
import { CraftingSystem } from '../systems/CraftingSystem';
import { ITEM_INFO, ItemId, CRAFTING_RECIPES, TORPEDO_MAX_STACK } from '../data/EconomyConfig';
import { CommsManager } from '../systems/comms/CommsManager';
import { NPCContextMenu } from '../ui/comms/NPCContextMenu';
import { FactionManager } from '../systems/FactionManager';
import { CrewAssignmentCard } from '../ui/CrewAssignmentCard';
import { generateInitialCrew, mapCrewMemberToShipCrew } from '../data/CrewGenerator';
import { CrewMember, ShipCrewMember, SeniorStaffPosition, SeniorStaffAssignments } from '../types/game';
import { NPCBroadcast } from '../ui/comms/NPCBroadcast';

export class StarSystemScene extends Phaser.Scene {
  private starSystem!: StarSystem;
  private playerShip!: PlayerShip;
  private planets: Phaser.GameObjects.Sprite[] = [];
  private planetLabels: Phaser.GameObjects.Text[] = [];
  private asteroids: Phaser.GameObjects.Image[] = [];
  private planetSpriteKeys: string[] = [];
  /** Frame size (px) for each planet in the same order as planetSpriteKeys. 100 for standard, 300 for Gas Giant Type 2. */
  private planetFrameSizes: number[] = [];
  private orbitLineGraphics!: Phaser.GameObjects.Graphics;
  private starSprite: Phaser.GameObjects.Sprite | null = null;
  private asteroidsData: Asteroid[] = [];
  private npcShips: NPCShip[] = [];
  private npcSystemContext: NPCSystemContext | null = null;
  private pendingNPCRespawns: { factionId: string; respawnTime: number }[] = [];
  private pendingRaidTimer: Phaser.Time.TimerEvent | null = null;
  private raidFactionQueue: string[] = [];
  private destroyedAsteroids: { asteroid: Asteroid; respawnTime: number }[] = [];
  private infoText!: Phaser.GameObjects.Text;
  private statusText!: Phaser.GameObjects.Text;
  private cargoText!: Phaser.GameObjects.Text;
  private cargoGraphics!: Phaser.GameObjects.Graphics;
  private cargoSlotLabelTexts: Phaser.GameObjects.Text[] = [];
  private cargoSlotQtyTexts: Phaser.GameObjects.Text[] = [];
  private cargoTooltipBg!: Phaser.GameObjects.Graphics;
  private cargoTooltipTitle!: Phaser.GameObjects.Text;
  private cargoTooltipDesc!: Phaser.GameObjects.Text;
  private armoryText!: Phaser.GameObjects.Text;
  private armoryGraphics!: Phaser.GameObjects.Graphics;
  private armorySlotLabelTexts: Phaser.GameObjects.Text[] = [];
  private armorySlotQtyTexts: Phaser.GameObjects.Text[] = [];
  private armoryTooltipBg!: Phaser.GameObjects.Graphics;
  private armoryTooltipTitle!: Phaser.GameObjects.Text;
  private armoryTooltipDesc!: Phaser.GameObjects.Text;
  private autopilotButtonText!: Phaser.GameObjects.Text;
  private autopilotButton!: Phaser.GameObjects.Graphics;
  private autopilotTargetMarker!: Phaser.GameObjects.Graphics | null;
  private escKey!: Phaser.Input.Keyboard.Key;
  private spaceKey!: Phaser.Input.Keyboard.Key;
  private pKey!: Phaser.Input.Keyboard.Key;
  private tabKey!: Phaser.Input.Keyboard.Key;
  private cKey!: Phaser.Input.Keyboard.Key;
  private xKey!: Phaser.Input.Keyboard.Key;
  private zKey!: Phaser.Input.Keyboard.Key;
  private shiftKey!: Phaser.Input.Keyboard.Key;
  private mouseControlActive: boolean = false;
  private miningBeam!: Phaser.GameObjects.Graphics | null;
  private miningTarget!: Asteroid | null;
  private miningProgress: number = 0;
  private miningDuration: number = 0;
  private readonly miningRange: number = 150;

  // Shipwreck salvage
  private eKey!: Phaser.Input.Keyboard.Key;
  private shipwreckGraphicsMap: Map<string, Phaser.GameObjects.Graphics> = new Map();
  private shipwrecksData: Shipwreck[] = [];
  private salvageBeam: Phaser.GameObjects.Graphics | null = null;
  private salvageTarget: Shipwreck | null = null;
  private salvageProgress: number = 0;
  private salvageDuration: number = 0;
  private readonly salvageRange: number = 200;
  private lootedShipwrecks: Shipwreck[] = [];
  private destroyedShipwrecks: { wreck: Shipwreck; respawnTime: number }[] = [];

  // Inventory right-click context menu
  private contextMenu: {
    bg: Phaser.GameObjects.Graphics;
    buttons: Phaser.GameObjects.Text[];
    slotIndex: number;
    craftSubmenu: {
      bg: Phaser.GameObjects.Graphics;
      buttons: Phaser.GameObjects.Text[];
    } | null;
  } | null = null;
  /** Standalone craft submenu — tracked separately so it persists after the parent context menu closes. */
  private standaloneSubmenu: { bg: Phaser.GameObjects.Graphics; buttons: Phaser.GameObjects.Text[] } | null = null;
  /** Screen-space bounds of the current standalone submenu, used to detect clicks inside it. */
  private standaloneSubmenuRect: { x: number; y: number; w: number; h: number } | null = null;
  /**
   * Set to true by a menu button's pointerdown handler so the scene-level
   * pointerdown handler knows not to close the submenu that was just opened.
   * Game-object events fire before scene-level events in Phaser 3.
   */
  private menuClickHandledThisFrame = false;
  private notificationText: Phaser.GameObjects.Text | null = null;

  // Crew Assignments
  private crewAssignmentCard!: CrewAssignmentCard;
  private crewAssignmentButton!: Phaser.GameObjects.Text;
  private crewCasualtyLastCheck = -Infinity; // ms timestamp, prevents per-frame rolls

  // Weapons and Shields UI
  private weaponsAccordion!: { bg: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text; content: Phaser.GameObjects.Container; expanded: boolean; hitZone: Phaser.GameObjects.Zone };
  private shieldsAccordion!: { bg: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text; content: Phaser.GameObjects.Container; expanded: boolean; hitZone: Phaser.GameObjects.Zone };
  private redAlertButton!: { bg: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text; hitZone: Phaser.GameObjects.Zone };
  private weaponRangeGraphics!: Phaser.GameObjects.Graphics | null;
  private weaponRangeWasDrawn: boolean = false;
  private weaponBeamGraphics!: Phaser.GameObjects.Graphics | null;
  private shieldZonesGraphics: Phaser.GameObjects.Graphics | null = null;
  private shieldVizFrameSkip: number = 0;
  private reticleGraphics: Phaser.GameObjects.Graphics | null = null;
  private reticleWasDrawn: boolean = false;
  private reticleDistText: Phaser.GameObjects.Text | null = null;
  private readonly weaponRange: number = 200;
  private warpWarningText!: Phaser.GameObjects.Text | null;
  private gameOverContainer!: Phaser.GameObjects.Container | null;

  // Torpedo / missile system (homing missiles live inside PlayerShip)
  private weaponSlotBgs: Phaser.GameObjects.Graphics[] = [];
  private weaponAmmoTexts: (Phaser.GameObjects.Text | null)[] = [null, null, null];
  private key1!: Phaser.Input.Keyboard.Key;
  private key2!: Phaser.Input.Keyboard.Key;
  private key3!: Phaser.Input.Keyboard.Key;
  private readonly torpedoRange: number = 250;
  private readonly torpedoAOERadius: number = 150;
  private readonly torpedoDamage: number = 10;
  
  // System Map (minimap)
  private systemMapGraphics!: Phaser.GameObjects.Graphics;
  private systemMapTitle!: Phaser.GameObjects.Text;
  private systemMapViewRadius: number = 5357; // Default: 40% more zoomed than 7500
  private systemMapFrameSkip: number = 0;

  // Status UI dirty-check cache
  private lastStatusHull: number = -1;
  private lastStatusShields: number = -1;
  private lastStatusFuel: number = -1;
  private lastStatusSpeed: number = -1;

  // Cargo/Armory UI dirty-check: only redraw when PlayerShip version counters change
  private lastInventoryVersion: number = -1;
  private lastArmoryVersion: number = -1;
  private readonly systemMapZoomMin: number = 1500;
  private readonly systemMapZoomMax: number = 6000;
  private systemMapZoomInBtn!: Phaser.GameObjects.Text;
  private systemMapZoomOutBtn!: Phaser.GameObjects.Text;

  // Minimap autopilot click ripple
  private minimapAutopilotMarker: { worldX: number; worldY: number } | null = null;

  // Waypoint system
  private waypoint: { type: 'fixed' | 'planet'; worldX: number; worldY: number; planetId?: string } | null = null;
  private waypointMarkerGraphics!: Phaser.GameObjects.Graphics;
  private waypointEdgeGraphics!: Phaser.GameObjects.Graphics;
  private waypointWasDrawn: boolean = false;
  private readonly waypointClearRadius: number = 150;

  // Background parallax tile sprites
  private skyTile: Phaser.GameObjects.TileSprite | null = null;
  private parallaxTile: Phaser.GameObjects.TileSprite | null = null;

  // Nebula rendering and detection
  private nebulaGraphics!: Phaser.GameObjects.Graphics;
  private playerInNebula: boolean = false;

  // Orbital mechanics tracking
  private orbitStatusText!: Phaser.GameObjects.Text;
  private isInStableOrbit: boolean = false;
  private isAutoCaptureActive: boolean = false;
  private orbitStableTime: number = 0;
  private currentOrbitPlanet: Planet | null = null;
  private nearestPlanet: Planet | null = null;
  private nearestPlanetDistance: number = Infinity;

  // Comms system
  private commsManager!: CommsManager;
  private npcContextMenu!: NPCContextMenu;

  // Planet card overlay
  private planetCard!: PlanetCard;
  private orbitDwellTimer: number = 0;
  private readonly ORBIT_DWELL_TIME: number = 3000; // ms before card appears
  private planetCardActivePlanet: Planet | null = null;
  
  constructor() {
    super({ key: 'StarSystemScene' });
  }
  
  // ── Static asset manifests ──────────────────────────────────────────────

  private static readonly ASTEROID_FILES = [
    'Asteroid_01 - 2946642592.png',
    'Asteroid_02 - 3043140315.png',
    'Asteroid_03 - 4223395325.png',
    'Asteroid_04 - 3701908782.png',
    'Asteroid_05 - 8026903.png',
    'Asteroid_06 - 3887133085.png',
    'Asteroid_07 - 2056211329.png',
    'Asteroid_08 - 2544043590.png',
    'Asteroid_09 - 2177622851.png',
    'Asteroid_10 - 4006992024.png',
    'Asteroid_11 - 1513794243.png',
    'Asteroid_12 - 1291868695.png',
    'Asteroid_13 - 83956876.png',
    'Asteroid_14- 1995322095.png',
    'Asteroid_15 - 1273347442.png',
  ];

  private static readonly PLANET_FILES: Record<Planet['type'], { folder: string; files: string[] }> = {
    ice: {
      folder: 'dry',
      files: [
        'Ice World_01 - 754570365 - spritesheet.png',
        'Ice World_02 - 2681088052 - spritesheet.png',
        'Ice World_03 - 4204002435 - spritesheet.png',
        'Ice World_04 - 1731466380 - spritesheet.png',
        'Ice World_05 - 2473759987 - spritesheet.png',
      ],
    },
    rocky: {
      folder: 'dry',
      files: [
        'Lava World_01 - 2473759987 - spritesheet.png',
        'Lava World_02 - 2016244169 - spritesheet.png',
        'Lava World_03 - 145227970 - spritesheet.png',
        'Lava World_04 - 1713690311 - spritesheet.png',
        'Lava World_06 - 2926653264 - spritesheet.png',
        'Lava World_07 - 2924589326 - spritesheet.png',
        'Lava World_08 - 2924589326 - spritesheet.png',
        'No atmosphere_01 - 1119276824 - spritesheet.png',
        'No atmosphere_02 - 85370708 - spritesheet.png',
        'No atmosphere_03 - 125362688 - spritesheet.png',
        'No atmosphere_04 - 457514972 - spritesheet.png',
        'No atmosphere_05 - 1920527724 - spritesheet.png',
        'No atmosphere_06 - 1624293601 - spritesheet.png',
      ],
    },
    desert: {
      folder: 'dry',
      files: [
        'Terran Dry_01 - 1805745648 - spritesheet.png',
        'Terran Dry_02 - 3370934092 - spritesheet.png',
        'Terran Dry_03 - 1098139483 - spritesheet.png',
        'Terran Dry_04 - 2315867264 - spritesheet.png',
        'Terran Dry_05 - 8041649 - spritesheet.png',
        'Terran Dry_06 - 3967649137 - spritesheet.png',
        'Terran Dry_07 - 23378263 - spritesheet.png',
        'Terran Dry_08 - 1482316909 - spritesheet.png',
        'Terran Dry_09 - 1827078017 - spritesheet.png',
        'Terran Dry_10 - 1119276824 - spritesheet.png',
      ],
    },
    'gas-giant': {
      folder: 'gas-giants',
      files: [
        'Gas giant 1_01 - 1624293601 - spritesheet.png',
        'Gas giant 1_02 - 1509039146 - spritesheet.png',
        'Gas giant 1_03 - 1754652650 - spritesheet.png',
        'Gas giant 1_04 - 983958593 - spritesheet.png',
        'Gas giant 1_05 - 1541524145 - spritesheet.png',
        'Gas giant 1_06 - 320577870 - spritesheet.png',
        'Gas giant 1_07 - 3979265016 - spritesheet.png',
        'Gas giant 1_08 - 1079338138 - spritesheet.png',
        'Gas giant 1_09 - 3641144536 - spritesheet.png',
        'Gas giant 1_10 - 308032661 - spritesheet.png',
        'Gas giant 2_01 - 308032661 - spritesheet.png',
        'Gas giant 2_02 - 3985155414 - spritesheet.png',
        'Gas giant 2_03 - 3669346299 - spritesheet.png',
        'Gas giant 2_04 - 2355379703 - spritesheet.png',
        'Gas giant 2_05 - 2845840102 - spritesheet.png',
        'Gas giant 2_06 - 1502211641 - spritesheet.png',
        'Gas giant 2_07 - 258777959 - spritesheet.png',
        'Gas giant 2_08 - 2006914676 - spritesheet.png',
        'Gas giant 2_09 - 1066357830 - spritesheet.png',
        'Gas giant 2_10 - 754570365 - spritesheet.png',
      ],
    },
  };

  private static readonly STAR_FILES: Record<StarSystem['type'], string> = {
    'red-dwarf':   'RedStar - 524363281 - spritesheet.png',
    'yellow-star': 'YellowStar - 524363281 - spritesheet.png',
    'blue-giant':  'BlueStar - 524363281 - spritesheet.png',
    'white-dwarf': 'YellowStar - 524363281 - spritesheet.png', // closest visual match
  };

  // ── Preload ──────────────────────────────────────────────────────────────

  preload() {
    this.planetSpriteKeys = [];
    this.planetFrameSizes = [];

    // Existing ship / background assets
    if (!this.textures.exists('player-ship')) {
      this.load.image('player-ship', '/assets/ships/player-ship.png');
    }
    // NPC faction ship sprites.
    // key  = texture key used by NPCShip  (must match `${factionId}-ship`)
    // file = actual PNG filename in /assets/ships/
    // Some faction IDs are plural but the art files are singular — keep both in sync here.
    const npcShipAssets: Array<{ key: string; file: string }> = [
      { key: 'bothashans-ship',  file: 'bothashan-ship.png'  },
      { key: 'nubians-ship',     file: 'nubian-ship.png'     },
      { key: 'velyth-ship',      file: 'velyth-ship.png'     },
      { key: 'velyth-ship02',    file: 'velyth-ship02.png'   }, // rare variant
      { key: 'karnathi-ship',    file: 'karnathi-ship.png'   },
      { key: 'karnathi-ship02',  file: 'karnathi-ship02.png' }, // rare variant
      { key: 'sythene-ship',     file: 'sythene-ship.png'    },
      { key: 'kryonids-ship',    file: 'kryonid-ship.png'    },
      { key: 'goustaxians-ship', file: 'goustaxian-ship.png' },
      { key: 'okaffi-ship',      file: 'okaffi-ship.png'     },
      { key: 'vessians-ship',    file: 'vessian-ship.png'    },
      { key: 'slee-ship',        file: 'slee-ship.png'       },
    ];
    for (const { key, file } of npcShipAssets) {
      if (!this.textures.exists(key)) {
        this.load.image(key, `/assets/ships/${file}`);
      }
    }
    if (!this.textures.exists('bg-starsystem')) {
      this.load.image('bg-starsystem', '/assets/bg-starsystem.png');
    }
    if (!this.textures.exists('bg-starsystem-parallax')) {
      this.load.image('bg-starsystem-parallax', '/assets/bg-starsystem-parallax.png');
    }

    // Asteroid images (15 static PNGs, 100×100 each)
    StarSystemScene.ASTEROID_FILES.forEach((file, i) => {
      const key = `asteroid-img-${i + 1}`;
      if (!this.textures.exists(key)) {
        this.load.image(key, `/assets/asteroids/${file}`);
      }
    });

    // Star spritesheet (200×200 frames, 50 cols × 3 rows = 150 frames)
    const starKey = `star-${this.starSystem.type}`;
    if (!this.textures.exists(starKey)) {
      const file = StarSystemScene.STAR_FILES[this.starSystem.type];
      this.load.spritesheet(starKey, `/assets/stars/${file}`, {
        frameWidth: 200,
        frameHeight: 200,
      });
    }

    // Planet spritesheets — one per planet, chosen deterministically from seed
    if (this.starSystem.systemData?.planets) {
      const seed = this.starSystem.systemData.seed;
      this.starSystem.systemData.planets.forEach((planet, i) => {
        const { folder, files } = StarSystemScene.PLANET_FILES[planet.type];
        const variantIdx = (seed + i * 317) % files.length;
        const file = files[variantIdx];
        const key = `planet-${this.starSystem.id}-${i}`;
        this.planetSpriteKeys.push(key);

        // Gas Giant Type 2 spritesheets are 15000×900 px — 300×300 px per frame.
        // All other planet spritesheets are 5000×300 px — 100×100 px per frame.
        const frameSize = file.startsWith('Gas giant 2_') ? 300 : 100;
        this.planetFrameSizes.push(frameSize);

        // For Gas Giant Type 2 (300px frames), always invalidate any cached texture that
        // was loaded under the old 100×100 frame size so it gets reloaded correctly.
        if (frameSize === 300 && this.textures.exists(key)) {
          const srcWidth = (this.textures.get(key).source[0] as any)?.width ?? 0;
          if (srcWidth > 0 && srcWidth < 15000) {
            this.textures.remove(key);
          }
        }
        if (!this.textures.exists(key)) {
          this.load.spritesheet(key, `/assets/planets/${folder}/${file}`, {
            frameWidth:  frameSize,
            frameHeight: frameSize,
          });
        }
      });
    }
  }

  init(data: { starSystem: StarSystem; stars: StarSystem[] }) {
    this.starSystem = data.starSystem;
    
    // Save inventory and ship stats when scene shuts down (safety measure)
    this.events.once('shutdown', () => {
      if (this.playerShip) {
        this.registry.set('playerInventory', this.playerShip.inventory);
        this.registry.set('playerHull', this.playerShip.hull);
        this.registry.set('playerShields', this.playerShip.shields);
        this.registry.set('playerFuel', this.playerShip.fuel);
      }
      this.pendingRaidTimer?.remove();
      this.planetCard?.destroy();
      this.npcContextMenu?.destroy();
      this.commsManager?.closeComms();
    });
  }

  create() {
    console.log(`⭐ Entered ${this.starSystem.name} system`);
    
    // Clear arrays from previous system (important for scene reuse)
    this.planets = [];
    this.planetLabels = [];
    this.asteroids = [];
    this.asteroidsData = [];
    this.npcShips = [];
    this.npcSystemContext = null;
    this.pendingNPCRespawns = [];
    this.pendingRaidTimer = null;
    this.raidFactionQueue = [];
    this.destroyedAsteroids = [];
    this.miningTarget = null;
    this.miningProgress = 0;
    this.miningDuration = 0;
    this.waypoint = null;
    this.minimapAutopilotMarker = null;
    this.playerInNebula = false;
    // Reset UI slot arrays — createUI() pushes into these, so they must be
    // empty or indices 0-7 will point to destroyed objects from the previous system.
    this.cargoSlotLabelTexts = [];
    this.cargoSlotQtyTexts = [];
    this.armorySlotLabelTexts = [];
    this.armorySlotQtyTexts = [];
    // Reset reticle refs — stale non-null references would bypass lazy-init,
    // causing draw calls on a destroyed graphics object (invisible reticle).
    this.reticleGraphics = null;
    this.reticleDistText = null;
    this.reticleWasDrawn = false;
    this.mouseControlActive = false;
    // Force cargo/armory dirty-check to re-render on the first frame.
    this.lastInventoryVersion = -1;
    this.lastArmoryVersion = -1;
    
    // Setup world bounds - doubled to accommodate larger orbits
    this.physics.world.setBounds(-6000, -6000, 12000, 12000);
    
    // Draw background
    this.createBackground();

    // Create nebula graphics layer (rendered above background, below planets/asteroids)
    this.nebulaGraphics = this.add.graphics();
    this.nebulaGraphics.setDepth(-5);

    // Draw nebulas
    if (this.starSystem.systemData?.nebulas) {
      this.drawNebulas(this.starSystem.systemData.nebulas);
    }

    // Draw central star
    this.drawCentralStar();
    
    // Draw planets
    if (this.starSystem.systemData?.planets) {
      this.drawPlanets(this.starSystem.systemData.planets);
    }
    
    // Draw asteroids
    if (this.starSystem.systemData?.asteroids) {
      this.asteroidsData = this.starSystem.systemData.asteroids;
      this.drawAsteroids(this.asteroidsData);
    }
    
    // Create player ship — spawn to the left of the star so it fills the far-right of the viewport.
    // Star display radius = starSize * 5  (from scale formula: (size * 10) / 200 * 200 / 2)
    // Place the player 150 world units outside the star's left edge; at zoom 1 this puts
    // roughly 490 px (~38%) of the star visible on the right side of the 1280 px viewport.
    const starSize = this.getStarSize(this.starSystem.type);
    const starVisualRadius = starSize * 5;
    this.playerShip = new PlayerShip(this, -(starVisualRadius + 150), 0);
    
    // Single listener for NPC destruction (registered once, not per-NPC)
    this.events.on('npc-destroyed', (npc: NPCShip, ex: number, ey: number) => {
      this.handleNPCDestruction(npc, ex, ey);
    });

    // Ally assist: friendly NPC just destroyed an enemy that was attacking the player
    this.events.on('ally-assist-complete', (ally: NPCShip) => {
      this.handleAllyAssistComplete(ally);
    });

    // Contextual hail: passing NPC spontaneously addresses the player
    this.events.on('npc-context-hail', (payload: { npc: NPCShip; message: string; tone: 'ally' | 'warning' | 'neutral' }) => {
      new NPCBroadcast(this, payload.npc.faction.name, payload.message, payload.tone);
    });

    // Player took damage from any NPC weapon → shake camera, roll crew casualty,
    // dismiss planet card. Damage and shield visuals are already handled by the
    // weapon system / hex shield.
    this.events.on('player-damaged', (_payload: { amount: number; sourceX?: number; sourceY?: number; shieldHit: boolean }) => {
      this.cameras.main.shake(100, 0.003);
      this.rollCrewCasualty();
      if (this.planetCardActivePlanet !== null) {
        this.planetCardActivePlanet = null;
        this.orbitDwellTimer = 0;
        this.planetCard.hide();
        this.updateMouseControlState();
      }
    });

    // Set up comms system
    this.commsManager = new CommsManager(this);
    this.npcContextMenu = new NPCContextMenu(this, (action, npc) => {
      if (action === 'hail') {
        this.commsManager.hail(npc, this.playerShip);
      }
      if (action === 'target') {
        console.log('Target locked:', npc.factionId);
      }
      if (action === 'scan') {
        console.log('Scanning:', npc.factionId);
      }
    });
    this.commsManager.on('standing-changed', (e) => {
      const delta = (e.data?.delta as number) ?? 0;
      FactionManager.getInstance().adjustRelationship(e.factionId, delta);
    });

    // Spawn NPCs
    if (this.starSystem.systemData?.npcs) {
      this.spawnNPCs(this.starSystem.systemData.npcs);
    }
    this.setupRaidSystem();

    // Initialize shipwrecks
    if (this.starSystem.systemData?.shipwrecks) {
      this.shipwrecksData = this.starSystem.systemData.shipwrecks;
      this.initShipwrecks();
    }
    
    // Restore inventory from registry if it exists
    const savedInventory = this.registry.get('playerInventory');
    if (savedInventory) {
      this.playerShip.inventory = savedInventory;
    }
    
    // Restore ship stats (hull, shields, fuel) from registry if they exist
    const savedHull = this.registry.get('playerHull');
    const savedShields = this.registry.get('playerShields');
    const savedFuel = this.registry.get('playerFuel');
    if (savedHull !== undefined) {
      this.playerShip.hull = savedHull;
    }
    if (savedShields !== undefined) {
      this.playerShip.shields = savedShields;
    }
    if (savedFuel !== undefined) {
      this.playerShip.fuel = savedFuel;
    }
    
    // Enable collision with world bounds
    this.playerShip.setCollideWorldBounds(true);
    this.playerShip.setBounce(0.3); // Add slight bounce effect
    
    // Setup camera - doubled bounds to accommodate larger orbits
    this.cameras.main.setBounds(-6000, -6000, 12000, 12000);
    this.cameras.main.startFollow(this.playerShip, true, 0.1, 0.1);
    this.cameras.main.setZoom(1);
    
    // Setup UI
    this.createUI();
    
    // Setup input
    this.setupInput();

    // Disable browser context menu so right-click works for waypoints
    this.input.mouse?.disableContextMenu();

    // Waypoint graphics — world-space marker and screen-space edge indicator
    this.waypointMarkerGraphics = this.add.graphics();
    this.waypointMarkerGraphics.setDepth(90);
    this.waypointEdgeGraphics = this.add.graphics();
    this.waypointEdgeGraphics.setScrollFactor(0);
    this.waypointEdgeGraphics.setDepth(990);

    // Setup ESC key to return to galaxy map
    this.escKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
    
    // Setup spacebar for mining
    this.spaceKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    
    // Setup P key for orbit assist
    this.pKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.P);

    // Setup E key for salvaging shipwrecks
    this.eKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.E);

    // Setup Tab for Manual/Autopilot toggle, C for Crew Assignments
    // X = weapons, Z = shields, Shift = red alert
    this.tabKey   = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.TAB);
    this.cKey     = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.C);
    this.xKey     = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.X);
    this.zKey     = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.Z);
    this.shiftKey = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT);
    // Prevent browser from stealing Tab (default focus-cycling behaviour)
    this.input.keyboard!.addCapture([Phaser.Input.Keyboard.KeyCodes.TAB]);

    // Number keys 1/2/3 to switch active weapon slot
    this.key1 = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.ONE);
    this.key2 = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.TWO);
    this.key3 = this.input.keyboard!.addKey(Phaser.Input.Keyboard.KeyCodes.THREE);

    // Initialize mining beam graphics
    this.miningBeam = null;

    // Initialize weapon and shield graphics
    this.weaponRangeGraphics = null;
    this.weaponBeamGraphics = null;
    this.warpWarningText = null;
    this.gameOverContainer = null;

    // Initialize planet card overlay
    this.planetCard = new PlanetCard();
    this.orbitDwellTimer = 0;
    this.planetCardActivePlanet = null;
    
    // Listen for player destruction
    this.events.on('player-destroyed', () => {
      this.handlePlayerDeath();
    });
  }

  private applyPlanetaryGravity(delta: number) {
    if (!this.starSystem.systemData?.planets) {
      this.playerShip.lastFrameTotalGravity = 0;
      return;
    }
    
    // Get gravitational constant from config for easy tuning
    const G = GRAVITY_CONFIG.GRAVITATIONAL_CONSTANT;
    
    // Calculate gravitational force from each planet
    let totalGravityX = 0;
    let totalGravityY = 0;
    let nearestPlanet: Planet | null = null;
    let nearestPlanetDistance = Infinity;
    
    for (const planet of this.starSystem.systemData.planets) {
      // Calculate distance between ship and planet
      const dx = planet.position.x - this.playerShip.x;
      const dy = planet.position.y - this.playerShip.y;
      const distanceSquared = dx * dx + dy * dy;
      const distance = Math.sqrt(distanceSquared);
      
      // Track nearest planet for orbit detection
      if (distance < nearestPlanetDistance) {
        nearestPlanetDistance = distance;
        nearestPlanet = planet;
      }
      
      // Avoid division by zero and extremely close encounters
      if (distance < planet.radius) {
        // Ship is inside the planet - apply no gravity (or could apply collision)
        continue;
      }
      
      // Calculate gravitational acceleration: a = G * M / r^2
      // Compute inverse distance once; multiply instead of dividing twice
      const invDistance = 1.0 / distance;
      const gravityMagnitude = (G * planet.mass) / distanceSquared;
      const gravityX = dx * invDistance * gravityMagnitude;
      const gravityY = dy * invDistance * gravityMagnitude;
      
      totalGravityX += gravityX;
      totalGravityY += gravityY;
    }
    
    // Store nearest planet for UI and orbit assist
    this.nearestPlanet = nearestPlanet;
    this.nearestPlanetDistance = nearestPlanetDistance;
    
    // Debug logging if enabled
    if (GRAVITY_CONFIG.DEBUG_LOGGING) {
      const gravityStrength = Math.sqrt(totalGravityX * totalGravityX + totalGravityY * totalGravityY);
      if (gravityStrength > GRAVITY_CONFIG.DEBUG_LOG_THRESHOLD && nearestPlanet) {
        console.log(`🌍 Gravity: ${gravityStrength.toFixed(1)} | Nearest: ${nearestPlanet.name} (${nearestPlanetDistance.toFixed(0)} units)`);
      }
    }
    
    // Detect stable orbit
    this.detectStableOrbit(nearestPlanet, nearestPlanetDistance, delta);
    
    const gMag = Math.hypot(totalGravityX, totalGravityY);
    this.playerShip.lastFrameTotalGravity = gMag;
    
    // Apply gravitational acceleration to ship
    // We need to add to existing acceleration, not replace it
    const body = this.playerShip.body as Phaser.Physics.Arcade.Body;
    if (body) {
      body.setAcceleration(
        body.acceleration.x + totalGravityX,
        body.acceleration.y + totalGravityY
      );
    }
  }

  private detectStableOrbit(nearestPlanet: Planet | null, distance: number, delta: number) {
    if (!nearestPlanet) {
      this.isInStableOrbit = false;
      this.orbitStableTime = 0;
      this.currentOrbitPlanet = null;
      return;
    }
    
    const config = GRAVITY_CONFIG.ORBIT_DETECTION;
    const assistConfig = GRAVITY_CONFIG.ORBIT_ASSIST;
    const body = this.playerShip.body as Phaser.Physics.Arcade.Body;
    
    // Calculate planet's velocity (since planets orbit the star)
    // Planet velocity = angular_velocity * radius, perpendicular to radius from star
    // CRITICAL: orbitSpeed is in rad/ms (used with time in ms), but physics uses units/sec
    // So we multiply by 1000 to convert rad/ms to rad/s
    const planetAngle = Math.atan2(nearestPlanet.position.y, nearestPlanet.position.x);
    const angularVelocity = nearestPlanet.orbitSpeed * 1000; // Convert from rad/ms to rad/s
    const planetVx = -Math.sin(planetAngle) * nearestPlanet.orbitRadius * angularVelocity;
    const planetVy = Math.cos(planetAngle) * nearestPlanet.orbitRadius * angularVelocity;
    
    // Calculate RELATIVE velocity (ship velocity minus planet velocity)
    // This is the ship's velocity in the planet's reference frame
    const relativeVx = body.velocity.x - planetVx;
    const relativeVy = body.velocity.y - planetVy;
    
    // Direction from ship to planet (normalized)
    const dx = nearestPlanet.position.x - this.playerShip.x;
    const dy = nearestPlanet.position.y - this.playerShip.y;
    const radialX = dx / distance;
    const radialY = dy / distance;
    
    // Radial velocity (towards/away from planet) in planet's reference frame
    // Positive = moving toward planet, Negative = moving away
    const radialVelocity = relativeVx * radialX + relativeVy * radialY;
    
    // Tangential direction (perpendicular to radial, counter-clockwise)
    const tangentialX = -radialY;
    const tangentialY = radialX;
    
    // Tangential velocity in planet's reference frame
    // Positive = counter-clockwise orbit, Negative = clockwise
    const tangentialVelocity = relativeVx * tangentialX + relativeVy * tangentialY;
    
    // Calculate ideal orbital speed for both assist modes
    const G = GRAVITY_CONFIG.GRAVITATIONAL_CONSTANT;
    const idealOrbitalSpeed = Math.sqrt((G * nearestPlanet.mass) / distance);
    const currentTangentialSpeed = Math.abs(tangentialVelocity);
    
    // Check if within auto-capture range (based on altitude above planet surface)
    const altitude = distance - nearestPlanet.radius;
    const isInCaptureRange = altitude >= config.MIN_ORBIT_ALTITUDE && altitude <= config.MAX_ORBIT_ALTITUDE;
    
    // AUTO CAPTURE: Automatically stabilize when entering orbital range with low radial velocity
    // DISABLE when autopilot is active
    const autoCaptureConfig = GRAVITY_CONFIG.AUTO_CAPTURE;
    const autoCaptureTriggered = autoCaptureConfig.ENABLED && 
                                isInCaptureRange && 
                                Math.abs(radialVelocity) < autoCaptureConfig.RADIAL_VELOCITY_TRIGGER &&
                                !this.playerShip.isAutopilotEnabled; // Don't capture during autopilot
    
    // MANUAL ASSIST: When P key is held (works at any distance)
    // DISABLE when autopilot is active
    const isManualAssistActive = assistConfig.ENABLED && 
                                  this.pKey.isDown && 
                                  !this.playerShip.isAutopilotEnabled; // Don't assist during autopilot
    
    // Store auto-capture state for UI
    this.isAutoCaptureActive = autoCaptureTriggered && !isManualAssistActive;
    
    // Apply orbit stabilization if either mode is active
    if (isManualAssistActive || autoCaptureTriggered) {
      // Use different strength based on mode
      const assistStrength = isManualAssistActive ? assistConfig.STRENGTH : autoCaptureConfig.STRENGTH;
      const assistType = isManualAssistActive ? 'MANUAL (P)' : 'AUTO';
      
      // Determine orbital direction (preserve current direction if moving, else counter-clockwise)
      let orbitalDirection = 1; // Default: counter-clockwise
      if (currentTangentialSpeed > 5) {
        // Ship has significant tangential motion - preserve direction
        orbitalDirection = Math.sign(tangentialVelocity);
      }
      
      // Calculate TARGET velocity = Planet velocity + Orbital velocity around planet
      // This creates the spiral pattern: ship follows planet while also orbiting it
      const targetVx = planetVx + idealOrbitalSpeed * tangentialX * orbitalDirection;
      const targetVy = planetVy + idealOrbitalSpeed * tangentialY * orbitalDirection;
      
      // Smoothly interpolate toward target velocity
      // Manual assist is faster/stronger than auto-capture
      const velocityDiffX = targetVx - body.velocity.x;
      const velocityDiffY = targetVy - body.velocity.y;
      
      body.velocity.x += velocityDiffX * assistStrength;
      body.velocity.y += velocityDiffY * assistStrength;
      
      // Debug logging
      if (GRAVITY_CONFIG.DEBUG_LOGGING) {
        const shipSpeed = Math.sqrt(body.velocity.x * body.velocity.x + body.velocity.y * body.velocity.y);
        const planetSpeed = Math.sqrt(planetVx * planetVx + planetVy * planetVy);
        console.log(`🔵 Orbit ${assistType} | Distance: ${distance.toFixed(0)} | Planet: ${nearestPlanet.name}`);
        console.log(`   Ideal Orbital: ${idealOrbitalSpeed.toFixed(1)} | Relative Tangential: ${currentTangentialSpeed.toFixed(1)} | Radial: ${radialVelocity.toFixed(1)}`);
        console.log(`   Ship Speed: ${shipSpeed.toFixed(1)} | Planet Speed: ${planetSpeed.toFixed(1)} | Planet Vel: (${planetVx.toFixed(1)}, ${planetVy.toFixed(1)})`);
        console.log(`   Target Vel: (${targetVx.toFixed(1)}, ${targetVy.toFixed(1)}) | Current Vel: (${body.velocity.x.toFixed(1)}, ${body.velocity.y.toFixed(1)})`);
      }
    }
    
    // Check orbit stability conditions (reuse distance checks from above)
    const isRadialStable = Math.abs(radialVelocity) < config.MAX_RADIAL_VELOCITY;
    const isTangentialSufficient = Math.abs(tangentialVelocity) > config.MIN_TANGENTIAL_VELOCITY;
    
    // Debug logging for orbit status
    if (GRAVITY_CONFIG.DEBUG_LOGGING && !isInCaptureRange && altitude > 0 && altitude < config.MAX_ORBIT_ALTITUDE * 2) {
      console.log(`⚠️ Outside orbit range: Altitude ${altitude.toFixed(0)} (need ${config.MIN_ORBIT_ALTITUDE}-${config.MAX_ORBIT_ALTITUDE}) | Planet: ${nearestPlanet.name}`);
    }
    
    if (isRadialStable && isTangentialSufficient && isInCaptureRange) {
      // In stable orbit
      this.orbitStableTime += delta;
      this.currentOrbitPlanet = nearestPlanet;
      
      if (this.orbitStableTime >= config.STABLE_ORBIT_DURATION_MS) {
        this.isInStableOrbit = true;
      }
    } else {
      // Not in stable orbit
      this.isInStableOrbit = false;
      this.orbitStableTime = 0;
      this.currentOrbitPlanet = null;
    }
  }

  update(time: number, delta: number) {
    // If game over, don't update anything
    if (this.gameOverContainer) {
      return;
    }

    // Handle Tab / C mode-toggle keys
    this.handleModeKeys();

    // Keep cursor state in sync with current mode & card visibility
    this.updateMouseControlState();

    // Update player ship (sets thrust acceleration)
    this.playerShip.update(time, delta);
    
    // Apply planetary gravity AFTER ship thrust (adds to acceleration)
    // Skip gravity during autopilot or comms freeze to prevent interference
    if (!this.playerShip.isAutopilotEnabled && !this.playerShip.isCommsFrozen && !this.playerShip.isSettlingForComms) {
      this.applyPlanetaryGravity(delta);
    }
    
    // Update NPCs
    this.updateNPCs(time, delta);
    
    // Handle NPC combat
    this.handleNPCCombat(delta);
    
    // Update status UI
    this.updateStatusUI();
    
    // Update orbit status UI
    this.updateOrbitStatusUI();

    // Update planet card dwell timer (show/hide card on stable orbit)
    this.updatePlanetCardDwellTimer(delta);
    
    // Update cargo bay UI
    this.updateCargoBayUI();

    // Update cargo tooltip (hover card)
    this.updateCargoTooltip();

    // Update armory UI
    this.updateArmoryUI();
    this.updateArmoryTooltip();

    // Update autopilot button
    this.updateAutopilotButton();
    
    // Update autopilot target marker
    this.updateAutopilotMarker();
    
    // Animate planets in orbit
    this.updatePlanetOrbits(time);

    // Drive parallax layers — each scrolls at a different fraction of the camera
    if (this.skyTile) {
      this.skyTile.tilePositionX = this.cameras.main.scrollX * 0.15;
      this.skyTile.tilePositionY = this.cameras.main.scrollY * 0.15;
    }
    if (this.parallaxTile) {
      this.parallaxTile.tilePositionX = this.cameras.main.scrollX * 0.40;
      this.parallaxTile.tilePositionY = this.cameras.main.scrollY * 0.40;
    }

    // Detect whether player is inside a nebula (disables minimap)
    this.playerInNebula = this.checkPlayerInNebula();

    // Update system map minimap at ~15fps (every 4 frames) — imperceptible at minimap scale
    if (++this.systemMapFrameSkip >= 8) {
      this.systemMapFrameSkip = 0;
      this.updateSystemMap();
    }

    // Update waypoint marker and edge indicator
    this.updateWaypointVisuals();

    // Handle mining (only if weapons are not active)
    if (!this.playerShip.weaponsActive) {
      this.handleMining(delta);
    }
    
    // Handle weapons
    this.handleWeapons(delta);
    
    // Update elastic reticle (Manual mode mouse indicator)
    this.updateReticle();

    // Update weapon range visualization
    this.updateWeaponRangeVisualization();
    
    // Update shield visualization
    this.updateShieldVisualization();
    
    // Update warp warning
    this.updateWarpWarning();
    
    // Update red alert button
    this.updateRedAlertButton();
    
    // Check for asteroid respawns
    this.checkAsteroidRespawns(time);

    // Check for NPC respawns (departed ships re-entering the system)
    this.checkNPCRespawns(time);

    // Handle shipwreck salvage
    this.handleSalvage(delta);

    // Check looted wrecks for off-screen despawn
    this.checkLootedShipwreckDespawns();

    // Check for shipwreck respawns
    this.checkShipwreckRespawns(time);

    // Check for ESC key to return to galaxy map
    if (Phaser.Input.Keyboard.JustDown(this.escKey)) {
      this.attemptWarp();
    }
  }

  private createBackground() {
    const w = this.cameras.main.width;
    const h = this.cameras.main.height;

    // Deep skybox — slowest parallax layer.
    if (this.textures.exists('bg-starsystem')) {
      this.skyTile = this.add.tileSprite(w / 2, h / 2, w, h, 'bg-starsystem');
      this.skyTile.setScrollFactor(0);
      this.skyTile.setDepth(-100);
      this.skyTile.setTileScale(3, 3);
    }

    // Mid parallax layer — SCREEN blend mode makes stars/highlights significantly brighter
    // while leaving the dark background unaffected, creating vivid star depth.
    if (this.textures.exists('bg-starsystem-parallax')) {
      this.parallaxTile = this.add.tileSprite(w / 2, h / 2, w, h, 'bg-starsystem-parallax');
      this.parallaxTile.setScrollFactor(0);
      this.parallaxTile.setDepth(-90);
      this.parallaxTile.setBlendMode(Phaser.BlendModes.SCREEN);
      this.parallaxTile.setTileScale(1.8, 1.8);
    }

  }

  private drawNebulas(nebulas: Nebula[]) {
    const g = this.nebulaGraphics;
    g.clear();

    for (const nebula of nebulas) {
      // Render layers back-to-front for a soft volumetric cloud look
      for (const layer of nebula.layers) {
        g.fillStyle(nebula.color, layer.alpha);
        g.fillEllipse(
          nebula.x + layer.offsetX,
          nebula.y + layer.offsetY,
          layer.radiusX * 2,
          layer.radiusY * 2,
          64,
        );
      }

      // Subtle brighter core
      g.fillStyle(nebula.color, 0.06);
      g.fillEllipse(nebula.x, nebula.y, nebula.radiusX * 0.9, nebula.radiusY * 0.9, 64);
    }
  }

  /** Returns true if the player ship centre is inside any nebula ellipse. */
  private checkPlayerInNebula(): boolean {
    if (!this.starSystem.systemData?.nebulas) return false;
    const px = this.playerShip.x;
    const py = this.playerShip.y;

    for (const nebula of this.starSystem.systemData.nebulas) {
      const dx = px - nebula.x;
      const dy = py - nebula.y;
      const nx = dx / nebula.radiusX;
      const ny = dy / nebula.radiusY;
      if (nx * nx + ny * ny <= 1.0) {
        return true;
      }
    }
    return false;
  }

  private drawCentralStar() {
    const starKey = `star-${this.starSystem.type}`;
    const animKey = `star-anim-${this.starSystem.type}`;

    if (this.anims.exists(animKey)) {
      this.anims.remove(animKey);
    }
    this.anims.create({
      key: animKey,
      frames: this.anims.generateFrameNumbers(starKey, { start: 0, end: -1 }),
      frameRate: 12,
      repeat: -1,
    });

    // Scale the 200×200 sprite frame to match the star's intended world-unit diameter
    const size = this.getStarSize(this.starSystem.type);
    const scale = (size * 10) / 200; // 5× larger

    this.starSprite = this.add.sprite(0, 0, starKey);
    this.starSprite.setScale(scale);
    this.starSprite.setDepth(-50);
    this.starSprite.play(animKey);
  }

  private drawPlanets(planets: Planet[]) {
    // Single graphics object for all static orbit rings (drawn once)
    this.orbitLineGraphics = this.add.graphics();
    this.orbitLineGraphics.setDepth(-15);

    planets.forEach((planet, index) => {
      // Orbit ring
      this.orbitLineGraphics.lineStyle(1, 0x444444, 0.3);
      this.orbitLineGraphics.strokeCircle(0, 0, planet.orbitRadius);

      // Animated planet sprite (100×100 standard, 300×300 for Gas Giant Type 2 ringed planets)
      const key      = this.planetSpriteKeys[index] ?? `planet-${this.starSystem.id}-${index}`;
      const animKey  = `planet-anim-${key}`;
      const frameSize = this.planetFrameSizes[index] ?? 100;

      if (this.anims.exists(animKey)) {
        this.anims.remove(animKey);
      }
      this.anims.create({
        key: animKey,
        frames: this.anims.generateFrameNumbers(key, { start: 0, end: -1 }),
        frameRate: 12,
        repeat: -1,
      });

      // setDisplaySize decouples display from source frame dimensions.
      // For standard planets (100px frame) display = planet diameter.
      // For ringed planets (300px frame) we scale up 3× so the ring system
      // is rendered at the full intended size (ring extends ~1× planet.radius beyond the body).
      const displayDiam = planet.radius * 2 * (frameSize / 100);

      const sprite = this.add.sprite(planet.position.x, planet.position.y, key);
      sprite.setDisplaySize(displayDiam, displayDiam);
      sprite.setDepth(-10);
      sprite.play(animKey);
      this.planets.push(sprite);

      // Planet label
      const label = this.add.text(
        planet.position.x,
        planet.position.y + planet.radius + 10,
        planet.name,
        {
          fontSize: '14px',
          color: '#FFFFFF',
          stroke: '#000000',
          strokeThickness: 3,
        }
      );
      label.setOrigin(0.5);
      label.setDepth(10);
      this.planetLabels.push(label);
    });
  }

  private drawAsteroids(asteroids: Asteroid[]) {
    asteroids.forEach(asteroid => {
      this.asteroids.push(this.createAsteroidImage(asteroid));
    });
  }

  private createAsteroidImage(asteroid: Asteroid): Phaser.GameObjects.Image {
    const idx = Math.floor(Math.random() * StarSystemScene.ASTEROID_FILES.length);
    const key = `asteroid-img-${idx + 1}`;
    const img = this.add.image(asteroid.position.x, asteroid.position.y, key);
    img.setScale((asteroid.radius * 2) / 100 * 2);
    img.setRotation(Math.random() * Math.PI * 2);
    img.setDepth(0);
    return img;
  }

  private createUI() {
    // System info
    this.infoText = this.add.text(20, 20, this.getSystemInfo(), {
      fontSize: '20px',
      color: '#FFFFFF',
      fontFamily: 'Courier New',
      backgroundColor: '#000000',
      padding: { x: 10, y: 10 },
    });
    this.infoText.setScrollFactor(0);
    this.infoText.setDepth(1000);
    
    // Cargo Bay (positioned below system info)
    const cargoY = this.infoText.y + this.infoText.height + 20;
    this.createCargoBayUI(cargoY);
    this.createArmoryUI(cargoY);
    
    // Weapons and Shields accordions (positioned below cargo bay)
    const accordionY = cargoY + 250; // Adjust based on cargo bay height
    this.createWeaponsShieldsUI(accordionY);
    
    // Red Alert button (positioned above weapons tab on left edge)
    this.createRedAlertButton();
    
    // Ship status
    this.statusText = this.add.text(
      this.cameras.main.width - 20,
      20,
      '',
      {
        fontSize: '18px',
        color: '#00FF00',
        fontFamily: 'Courier New',
        backgroundColor: '#000000',
        padding: { x: 10, y: 10 },
        align: 'right',
      }
    );
    this.statusText.setOrigin(1, 0);
    this.statusText.setScrollFactor(0);
    this.statusText.setDepth(1000);
    
    // Orbit status indicator (below ship status - created after statusText updates)
    // Position will be set dynamically in updateOrbitStatusUI to avoid overlap
    this.orbitStatusText = this.add.text(
      this.cameras.main.width - 20,
      250, // Temporary position, will be adjusted dynamically
      '',
      {
        fontSize: '18px',
        color: '#FF0000',
        fontFamily: 'Courier New',
        backgroundColor: '#330000',
        padding: { x: 10, y: 10 },
        align: 'right',
      }
    );
    this.orbitStatusText.setOrigin(1, 0);
    this.orbitStatusText.setScrollFactor(0);
    this.orbitStatusText.setDepth(1000);
    // Always visible, showing orbit assist status
    
    // Instructions (locked to bottom of screen)
    const instructions = this.add.text(
      20,
      0, // Will be set dynamically
      'WASD / ARROWS: Control ship | S/↓: Decelerate | SPACE: Fire/Mine | P: Orbit Assist | ESC: Galaxy Map',
      {
        fontSize: '16px',
        color: '#888888',
        fontFamily: 'Courier New',
        backgroundColor: '#000000',
        padding: { x: 10, y: 5 },
      }
    );
    instructions.setScrollFactor(0);
    instructions.setDepth(1000);
    instructions.setY(this.cameras.main.height - instructions.height - 10);

    // Autopilot toggle button
    this.createAutopilotButton();

    // Crew Assignments
    this.initCrewRoster();
    this.createCrewAssignmentCard();
    this.createCrewAssignmentButton();

    // System map (minimap) in lower-right corner
    this.createSystemMap();

    // Set initial cursor state — Manual mode starts with cursor hidden
    this.updateMouseControlState();
  }

  private createAutopilotButton() {
    const buttonX = this.cameras.main.width - 20;
    const buttonY = 250;
    // Button background
    this.autopilotButton = this.add.graphics();
    this.autopilotButton.setScrollFactor(0);
    this.autopilotButton.setDepth(1000);
    
    // Button text
    this.autopilotButtonText = this.add.text(
      buttonX,
      buttonY,
      '⚙ MANUAL',
      {
        fontSize: '18px',
        color: '#FFFFFF',
        fontFamily: 'Courier New',
        backgroundColor: '#333333',
        padding: { x: 15, y: 10 },
      }
    );
    this.autopilotButtonText.setOrigin(1, 0);
    this.autopilotButtonText.setScrollFactor(0);
    this.autopilotButtonText.setDepth(1001);
    this.autopilotButtonText.setInteractive({ useHandCursor: true });

    // Button click handler
    this.autopilotButtonText.on('pointerdown', () => {
      this.playerShip.toggleAutopilot();
      this.updateAutopilotButton();
      this.updateMouseControlState();
    });

    this.autopilotButtonText.on('pointerover', () => {
      this.autopilotButtonText.setStyle({ backgroundColor: '#444444' });
    });

    this.autopilotButtonText.on('pointerout', () => {
      this.autopilotButtonText.setStyle({ 
        backgroundColor: this.playerShip.isAutopilotEnabled ? '#004400' : '#333333'
      });
    });
  }

  private updateAutopilotButton() {
    if (this.playerShip.isAutopilotEnabled) {
      this.autopilotButtonText.setText('🤖 AUTOPILOT');
      this.autopilotButtonText.setStyle({ backgroundColor: '#004400', color: '#00FF00' });
    } else {
      this.autopilotButtonText.setText('⚙ MANUAL');
      this.autopilotButtonText.setStyle({ backgroundColor: '#333333', color: '#FFFFFF' });
    }
  }

  // ── Mouse-control (cursor capture) ────────────────────────────────────────

  private enableMouseControl(): void {
    this.mouseControlActive = true;
    this.game.canvas.style.cursor = 'none';
  }

  private disableMouseControl(): void {
    this.mouseControlActive = false;
    this.game.canvas.style.cursor = 'default';
  }

  /** Recalculate whether the cursor should be hidden based on current state. */
  private updateMouseControlState(): void {
    const manual      = !this.playerShip.isAutopilotEnabled;
    const planetOpen  = this.planetCardActivePlanet !== null;
    const crewOpen    = this.crewAssignmentCard.visible;
    const contextOpen = this.npcContextMenu?.isOpen ?? false;
    const commsOpen   = this.commsManager?.isOpen   ?? false;
    if (manual && !planetOpen && !crewOpen && !contextOpen && !commsOpen) {
      this.enableMouseControl();
    } else {
      this.disableMouseControl();
    }
  }

  /** Poll mode-toggle keys — called once per update() frame. */
  private handleModeKeys(): void {
    if (Phaser.Input.Keyboard.JustDown(this.tabKey)) {
      this.playerShip.toggleAutopilot();
      this.updateAutopilotButton();
      this.updateMouseControlState();
    }
    if (Phaser.Input.Keyboard.JustDown(this.cKey)) {
      this.crewAssignmentCard.toggle();
      this.updateMouseControlState();
    }
    if (Phaser.Input.Keyboard.JustDown(this.xKey)) {
      this.toggleWeaponsAccordion();
    }
    if (Phaser.Input.Keyboard.JustDown(this.zKey)) {
      this.toggleShieldsAccordion();
    }
    if (Phaser.Input.Keyboard.JustDown(this.shiftKey)) {
      this.toggleRedAlert();
    }
  }

  // ── Crew Assignments ──────────────────────────────────────────────────────

  private initCrewRoster(): void {
    if (!this.registry.get('shipCrew')) {
      this.registry.set('shipCrew', generateInitialCrew());
    }
    if (!this.registry.get('seniorStaff')) {
      this.registry.set('seniorStaff', {});
    }
    // Restore passive bonuses from any hired crew that survived a scene transition
    this.recomputeCrewPassiveBonuses();
  }

  private createCrewAssignmentCard(): void {
    this.crewAssignmentCard = new CrewAssignmentCard(
      this,
      () => this.registry.get('shipCrew') ?? [],
      () => this.registry.get('seniorStaff') ?? {},
      (pos: SeniorStaffPosition, crewId: string) => {
        const crew: ShipCrewMember[] = this.registry.get('shipCrew') ?? [];
        const staffAssignments: SeniorStaffAssignments = this.registry.get('seniorStaff') ?? {};
        // Unassign previous holder of this position if any
        const prevId = staffAssignments[pos];
        if (prevId) {
          const prev = crew.find(c => c.id === prevId);
          if (prev) delete prev.assignedPosition;
        }
        staffAssignments[pos] = crewId;
        const member = crew.find(c => c.id === crewId);
        if (member) member.assignedPosition = pos;
        this.registry.set('seniorStaff', staffAssignments);
        this.registry.set('shipCrew', crew);
      },
      (pos: SeniorStaffPosition) => {
        const crew: ShipCrewMember[] = this.registry.get('shipCrew') ?? [];
        const staffAssignments: SeniorStaffAssignments = this.registry.get('seniorStaff') ?? {};
        const prevId = staffAssignments[pos];
        if (prevId) {
          const prev = crew.find(c => c.id === prevId);
          if (prev) delete prev.assignedPosition;
        }
        delete staffAssignments[pos];
        this.registry.set('seniorStaff', staffAssignments);
        this.registry.set('shipCrew', crew);
      },
      (crewId: string) => {
        const crew: ShipCrewMember[] = this.registry.get('shipCrew') ?? [];
        const index = crew.findIndex(c => c.id === crewId);
        if (index !== -1) crew.splice(index, 1);
        this.registry.set('shipCrew', crew);
        this.triggerLayToRestAnimation();
      },
    );
  }

  private createCrewAssignmentButton(): void {
    const buttonX = this.cameras.main.width - 20;
    const buttonY = 305;
    this.crewAssignmentButton = this.add.text(buttonX, buttonY, '👥 CREW', {
      fontSize: '18px',
      color: '#FFFFFF',
      fontFamily: 'Courier New',
      backgroundColor: '#333333',
      padding: { x: 15, y: 10 },
    });
    this.crewAssignmentButton.setOrigin(1, 0);
    this.crewAssignmentButton.setScrollFactor(0);
    this.crewAssignmentButton.setDepth(1001);
    this.crewAssignmentButton.setInteractive({ useHandCursor: true });
    this.crewAssignmentButton.on('pointerdown', () => {
      this.crewAssignmentCard.toggle();
      this.updateMouseControlState();
    });
    this.crewAssignmentButton.on('pointerover', () => {
      this.crewAssignmentButton.setStyle({ backgroundColor: '#444444' });
    });
    this.crewAssignmentButton.on('pointerout', () => {
      this.crewAssignmentButton.setStyle({ backgroundColor: '#333333' });
    });
  }

  // ── Crew hiring ─────────────────────────────────────────────────────────────

  /** Called by PlanetCard when the player successfully hires a crew member. */
  private handleCrewHire(crewMember: CrewMember): void {
    const roster: ShipCrewMember[] = this.registry.get('shipCrew') ?? [];
    roster.push(mapCrewMemberToShipCrew(crewMember));
    this.registry.set('shipCrew', roster);
    this.crewAssignmentCard?.refresh();
    this.recomputeCrewPassiveBonuses();
  }

  /**
   * Sums combat/engineering/piloting stats across all active crew with stats
   * (hired crew only; auto-generated crew have no stats field) and writes the
   * resulting multipliers onto the PlayerShip.  Each stat point = +1% bonus.
   * Must be called after any roster change: hire, death, or scene restart.
   */
  private recomputeCrewPassiveBonuses(): void {
    if (!this.playerShip) return;
    const crew: ShipCrewMember[] = this.registry.get('shipCrew') ?? [];
    let combatTotal = 0, engineeringTotal = 0, pilotingTotal = 0;
    crew.filter(c => c.status === 'active' && c.stats).forEach(c => {
      combatTotal      += c.stats!.combat;
      engineeringTotal += c.stats!.engineering;
      pilotingTotal    += c.stats!.piloting;
    });
    this.playerShip.crewWeaponMultiplier         = 1 + combatTotal / 100;
    this.playerShip.crewShieldRechargeMultiplier = 1 + engineeringTotal / 100;
    this.playerShip.crewSpeedMultiplier          = 1 + pilotingTotal / 100;
  }

  private rollCrewCasualty(): void {
    // Throttle: only one check per 2 seconds of sustained fire
    const now = Date.now();
    if (now - this.crewCasualtyLastCheck < 2000) return;
    this.crewCasualtyLastCheck = now;

    const crew: ShipCrewMember[] = this.registry.get('shipCrew') ?? [];
    const activeCrew = crew.filter(c => c.status === 'active');
    if (activeCrew.length === 0) return;

    // Check if CMO is a Doctor (reduces casualty chance)
    const staffAssignments: SeniorStaffAssignments = this.registry.get('seniorStaff') ?? {};
    const cmoId = staffAssignments['Chief Medical Officer'];
    const cmoCrew = cmoId ? activeCrew.find(c => c.id === cmoId) : undefined;
    const hasMedicalOfficer = cmoCrew?.specialty === 'Doctor';

    const shieldsActive = this.playerShip.shieldsActive && this.playerShip.shields > 0;

    // Casualty chance: normal 15%/5%, Doctor CMO 5%/3%
    const chance = hasMedicalOfficer
      ? (shieldsActive ? 0.03 : 0.05)
      : (shieldsActive ? 0.05 : 0.15);

    if (Math.random() >= chance) return;

    const victim = activeCrew[Math.floor(Math.random() * activeCrew.length)];

    if (hasMedicalOfficer) {
      // Injured — crew survives but has a 3% chance of dying a few seconds later
      const injuredMsg = victim.assignedPosition
        ? `⚠ ${victim.name} (${victim.assignedPosition}) was injured in action!`
        : '⚠ 1 Crew Member Injured';
      this.showNotification(injuredMsg);
      if (Math.random() < 0.03) {
        this.time.delayedCall(3000 + Math.random() * 4000, () => {
          this.killCrewMember(victim.id, true);
        });
      }
    } else {
      this.killCrewMember(victim.id, false);
    }
  }

  private killCrewMember(crewId: string, fromInjuries: boolean): void {
    const crew: ShipCrewMember[] = this.registry.get('shipCrew') ?? [];
    const member = crew.find(c => c.id === crewId);
    if (!member || member.status === 'deceased') return;

    member.status = 'deceased';
    member.diedAt = new Date().toISOString();

    const wasSeniorOfficer = !!member.assignedPosition;
    const positionHeld = member.assignedPosition;

    if (member.assignedPosition) {
      const staffAssignments: SeniorStaffAssignments = this.registry.get('seniorStaff') ?? {};
      delete staffAssignments[member.assignedPosition];
      delete member.assignedPosition;
      this.registry.set('seniorStaff', staffAssignments);
    }

    this.registry.set('shipCrew', crew);
    this.crewAssignmentCard?.refresh();
    this.recomputeCrewPassiveBonuses();
    const nameDisplay = wasSeniorOfficer ? `${member.name} (${positionHeld})` : '1 Crew Member';
    this.showNotification(`💀 ${nameDisplay} has died${fromInjuries ? ' from injuries' : ''}.`);
  }

  private triggerLayToRestAnimation(): void {
    const cx = this.cameras.main.width / 2;
    const cy = this.cameras.main.height / 2;

    const pod = this.add.graphics();
    pod.setScrollFactor(0);
    pod.setDepth(2000);
    pod.fillStyle(0xFFFFFF, 1);
    pod.fillRect(-4, -2, 8, 4);
    pod.x = cx;
    pod.y = cy;

    this.tweens.add({
      targets: pod,
      x: this.cameras.main.width + 60,
      y: cy - 80,
      duration: 2200,
      ease: 'Cubic.easeIn',
      onComplete: () => pod.destroy(),
    });
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  private setupInput() {
    // Mouse click for autopilot navigation and waypoint setting
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      // Right-click: check cargo slots first, then NPC context menu, then minimap waypoint
      if (pointer.rightButtonDown()) {
        const slotIndex = this.getCargoSlotAtScreenPoint(pointer.x, pointer.y);
        if (slotIndex >= 0) {
          this.showContextMenu(slotIndex, pointer.x, pointer.y);
          return;
        }
        this.closeContextMenu();
        // NPC game-object 'pointerdown' fires before this scene handler, so if
        // an NPC was right-clicked, the NPC context menu is already open here.
        // Skip waypoint placement so we don't accidentally set a waypoint on the NPC.
        if (this.npcContextMenu?.isOpen) return;
        this.handleMinimapRightClick(pointer);
        return;
      }

      // Left click: close any open context menu or standalone submenu,
      // but only if the click was outside the menu bounds and wasn't
      // already handled by a menu button's own pointerdown handler.
      if (pointer.leftButtonDown() && (this.contextMenu || this.standaloneSubmenu)) {
        if (this.menuClickHandledThisFrame) {
          // A menu button already handled this click — don't also close the submenu.
          this.menuClickHandledThisFrame = false;
        } else {
          const r = this.standaloneSubmenuRect;
          const insideSubmenu = r !== null &&
            pointer.x >= r.x && pointer.x <= r.x + r.w &&
            pointer.y >= r.y && pointer.y <= r.y + r.h;
          if (!insideSubmenu) {
            this.closeContextMenu();
          }
        }
        // Fall through to allow normal autopilot/waypoint processing
      }

      // Left-click fires phasers in Manual mode (when mouse control is active)
      if (pointer.leftButtonDown() && !this.playerShip.isAutopilotEnabled && this.playerShip.weaponsActive) {
        const hitObjects = this.input.hitTestPointer(pointer);
        const clickedUI = hitObjects.some(obj =>
          obj === this.autopilotButtonText || obj === this.crewAssignmentButton
        );
        if (!clickedUI) {
          const target = this.findTargetInWeaponRange();
          if (target) this.playerShip.startFiringWeapon(target);
          return; // don't fall through to waypoint logic
        }
      }

      // Only respond to left click and when in autopilot mode
      if (pointer.leftButtonDown() && this.playerShip.isAutopilotEnabled) {
        // Check if the click landed on any UI element that should not set a waypoint
        const hitObjects = this.input.hitTestPointer(pointer);
        const clickedOnUI = hitObjects.some(obj =>
          obj === this.autopilotButtonText ||
          obj === this.crewAssignmentButton ||
          obj === this.systemMapZoomInBtn ||
          obj === this.systemMapZoomOutBtn ||
          obj === this.weaponsAccordion?.hitZone ||
          obj === this.shieldsAccordion?.hitZone ||
          obj === this.redAlertButton?.hitZone
        );
        const clickedCargo = this.getCargoSlotAtScreenPoint(pointer.x, pointer.y) >= 0;
        if (clickedOnUI || clickedCargo) return;

        // Minimap layout constants (must match createSystemMap / updateSystemMap)
        const screenW = this.cameras.main.width;
        const screenH = this.cameras.main.height;
        const mapSize = 200;
        const leftPad = 12;
        const titleH = 22;
        const gapW = 4;
        const zoomW = 18;
        const rightPad = 8;
        const panelW = leftPad + mapSize + gapW + zoomW + rightPad;
        const panelH = titleH + leftPad + mapSize + leftPad;
        const panelX = screenW - panelW - 15;
        const panelY = screenH - panelH - 46;
        const mapX = panelX + leftPad;
        const mapY = panelY + titleH + leftPad;

        let worldX: number;
        let worldY: number;

        if (pointer.x >= mapX && pointer.x <= mapX + mapSize &&
            pointer.y >= mapY && pointer.y <= mapY + mapSize) {
          // Click was on the minimap — convert map-screen coords to world coords
          const mapHalf = mapSize / 2;
          const mapCX = mapX + mapHalf;
          const mapCY = mapY + mapHalf;
          const scale = mapHalf / this.systemMapViewRadius;
          worldX = (pointer.x - mapCX) / scale;
          worldY = (pointer.y - mapCY) / scale;
          // Store for ripple effect
          this.minimapAutopilotMarker = { worldX, worldY };
        } else {
          // Regular click anywhere in the game world — no minimap ripple
          this.minimapAutopilotMarker = null;
          worldX = pointer.worldX;
          worldY = pointer.worldY;
        }

        // Set autopilot target
        this.playerShip.setAutopilotTarget(worldX, worldY);

        // Create or update target marker
        this.createAutopilotTargetMarker(worldX, worldY);
      }
    });
  }

  private createAutopilotTargetMarker(x: number, y: number) {
    // Remove old marker if exists
    if (this.autopilotTargetMarker) {
      this.autopilotTargetMarker.destroy();
    }

    // Create new marker
    this.autopilotTargetMarker = this.add.graphics();
    this.autopilotTargetMarker.lineStyle(3, 0x00FF00, 1);
    this.autopilotTargetMarker.strokeCircle(x, y, 30);
    this.autopilotTargetMarker.strokeCircle(x, y, 40);
    
    // Draw crosshair
    this.autopilotTargetMarker.lineBetween(x - 50, y, x - 35, y);
    this.autopilotTargetMarker.lineBetween(x + 35, y, x + 50, y);
    this.autopilotTargetMarker.lineBetween(x, y - 50, x, y - 35);
    this.autopilotTargetMarker.lineBetween(x, y + 35, x, y + 50);
    
    this.autopilotTargetMarker.setDepth(100);
  }

  private updateAutopilotMarker() {
    // Remove marker if autopilot is disabled or no target
    if (this.autopilotTargetMarker && (!this.playerShip.isAutopilotEnabled || !(this.playerShip as any).autopilotTarget)) {
      this.autopilotTargetMarker.destroy();
      this.autopilotTargetMarker = null;
    }
  }

  private updateStatusUI() {
    const speed      = Math.round(this.playerShip.getSpeed());
    const hullActual = this.playerShip.hull;
    const hullPercent = Math.round((hullActual / 25) * 100); // 25 max hull = 100%
    const shields    = Math.round(this.playerShip.shields);
    const fuel       = Math.round(this.playerShip.fuel);

    // Skip rebuild when nothing has changed (~95% of frames during normal flight)
    if (speed === this.lastStatusSpeed && hullPercent === this.lastStatusHull &&
        shields === this.lastStatusShields && fuel === this.lastStatusFuel) return;

    this.lastStatusSpeed   = speed;
    this.lastStatusHull    = hullPercent;
    this.lastStatusShields = shields;
    this.lastStatusFuel    = fuel;

    this.statusText.setText([
      'SHIP STATUS',
      '―――――――――――',
      `Hull:    ${this.createBar(hullPercent)}`,
      `Shields: ${this.createBar(shields)}`,
      `Fuel:    ${this.createBar(fuel)}`,
      `Speed:   ${speed} m/s`,
    ].join('\n'));
  }

  private createBar(value: number): string {
    const barLength = 10;
    const filled = Math.round((value / 100) * barLength);
    return `[${'='.repeat(filled)}${' '.repeat(barLength - filled)}] ${value}%`;
  }

  private updateOrbitStatusUI() {
    this.orbitStatusText.setVisible(true);
    
    // Position below the ship status text to avoid overlap
    const statusTextBottom = this.statusText.y + this.statusText.height;
    this.orbitStatusText.setY(statusTextBottom + 20);
    
    // Check if orbit assist is active (P key held and near a planet)
    const assistConfig = GRAVITY_CONFIG.ORBIT_ASSIST;
    const isManualAssistActive = this.pKey.isDown && assistConfig.ENABLED && this.nearestPlanet;
    
    // Calculate altitude (distance from planet surface)
    const altitude = this.nearestPlanet 
      ? this.nearestPlanetDistance - this.nearestPlanet.radius 
      : Infinity;
    
    // Format altitude text (shows distance above planet surface)
    const altitudeText = this.nearestPlanet && altitude < Infinity
      ? (altitude < 1000 
          ? `${Math.round(altitude)} units`
          : `${(altitude / 1000).toFixed(1)}k units`)
      : 'N/A';
    
    if (this.isInStableOrbit && this.nearestPlanet) {
      // Stable orbit achieved!
      this.orbitStatusText.setText([
        '✅ STABLE ORBIT',
        '――――――――――――――',
        `Orbiting: ${this.nearestPlanet.name}`,
        `Altitude: ${altitudeText}`,
      ].join('\n'));
      this.orbitStatusText.setStyle({
        fontSize: '18px',
        color: '#00FF00',
        fontFamily: 'Courier New',
        backgroundColor: '#003300',
        padding: { x: 10, y: 10 },
        align: 'right',
      });
      this.orbitStatusText.setAlpha(1);
    } else if (isManualAssistActive && this.nearestPlanet) {
      // Manual orbit assist engaged (P key)
      this.orbitStatusText.setText([
        '🛰️ ORBIT ASSIST (P)',
        '――――――――――――――――',
        `Target: ${this.nearestPlanet.name}`,
        `Altitude: ${altitudeText}`,
      ].join('\n'));
      this.orbitStatusText.setStyle({
        fontSize: '18px',
        color: '#00FFFF',
        fontFamily: 'Courier New',
        backgroundColor: '#003333',
        padding: { x: 10, y: 10 },
        align: 'right',
      });
      // Pulsing effect for active assist
      const pulseAlpha = 0.8 + Math.sin(Date.now() * 0.003) * 0.2;
      this.orbitStatusText.setAlpha(pulseAlpha);
    } else if (this.isAutoCaptureActive && this.nearestPlanet) {
      // Auto-capture engaged
      this.orbitStatusText.setText([
        '🔄 AUTO-CAPTURE',
        '―――――――――――――――',
        `Capturing: ${this.nearestPlanet.name}`,
        `Altitude: ${altitudeText}`,
      ].join('\n'));
      this.orbitStatusText.setStyle({
        fontSize: '18px',
        color: '#FFFF00',
        fontFamily: 'Courier New',
        backgroundColor: '#333300',
        padding: { x: 10, y: 10 },
        align: 'right',
      });
      // Pulsing effect
      const pulseAlpha = 0.8 + Math.sin(Date.now() * 0.005) * 0.2;
      this.orbitStatusText.setAlpha(pulseAlpha);
    } else {
      // Not in orbit - show nearest planet info if available
      const nearbyInfo = this.nearestPlanet && altitude < 500
        ? `Nearest: ${this.nearestPlanet.name} (alt: ${altitudeText})`
        : 'Approach a planet to orbit';
      
      this.orbitStatusText.setText([
        '❌ NOT IN ORBIT',
        '―――――――――――――――',
        nearbyInfo,
        'Hold P for manual assist',
      ].join('\n'));
      this.orbitStatusText.setStyle({
        fontSize: '18px',
        color: '#FF6666',
        fontFamily: 'Courier New',
        backgroundColor: '#330000',
        padding: { x: 10, y: 10 },
        align: 'right',
      });
      this.orbitStatusText.setAlpha(1);
    }
  }

  private updatePlanetOrbits(time: number) {
    if (!this.starSystem.systemData?.planets) return;

    this.starSystem.systemData.planets.forEach((planet, index) => {
      const angle = time * planet.orbitSpeed;
      planet.position.x = Math.cos(angle) * planet.orbitRadius;
      planet.position.y = Math.sin(angle) * planet.orbitRadius;

      // Move sprite to updated orbital position (no redraw needed)
      const sprite = this.planets[index];
      if (sprite) {
        sprite.setPosition(planet.position.x, planet.position.y);
      }

      // Update label to follow planet
      const label = this.planetLabels[index];
      if (label) {
        label.setPosition(planet.position.x, planet.position.y + planet.radius + 10);
      }
    });
  }

  private createCargoBayUI(yPosition: number) {
    // Cargo Bay background and grid
    this.cargoGraphics = this.add.graphics();
    this.cargoGraphics.setScrollFactor(0);
    this.cargoGraphics.setDepth(1000);

    // Cargo Bay text
    this.cargoText = this.add.text(20, yPosition, '', {
      fontSize: '16px',
      color: '#FFFFFF',
      fontFamily: 'Courier New',
      backgroundColor: '#000000',
      padding: { x: 10, y: 10 },
    });
    this.cargoText.setScrollFactor(0);
    this.cargoText.setDepth(1001);

    // Pre-create 8 slot label and quantity texts (updated each frame, never recreated)
    for (let i = 0; i < 8; i++) {
      const label = this.add.text(0, 0, '', {
        fontSize: '8px',
        color: '#BBBBBB',
        fontFamily: 'Courier New',
      });
      label.setOrigin(0.5, 0);
      label.setScrollFactor(0);
      label.setDepth(1002);
      label.setVisible(false);
      this.cargoSlotLabelTexts.push(label);

      const qty = this.add.text(0, 0, '', {
        fontSize: '11px',
        color: '#FFE566',
        fontFamily: 'Courier New',
        fontStyle: 'bold',
        stroke: '#000000',
        strokeThickness: 3,
      });
      qty.setOrigin(0.5, 0.5);
      qty.setScrollFactor(0);
      qty.setDepth(1002);
      qty.setVisible(false);
      this.cargoSlotQtyTexts.push(qty);
    }

    // Tooltip card — created once, repositioned and shown on hover
    this.cargoTooltipBg = this.add.graphics();
    this.cargoTooltipBg.setScrollFactor(0);
    this.cargoTooltipBg.setDepth(1010);
    this.cargoTooltipBg.setVisible(false);

    this.cargoTooltipTitle = this.add.text(0, 0, '', {
      fontSize: '12px',
      color: '#FFFFFF',
      fontFamily: 'Courier New',
    });
    this.cargoTooltipTitle.setScrollFactor(0);
    this.cargoTooltipTitle.setDepth(1011);
    this.cargoTooltipTitle.setVisible(false);

    this.cargoTooltipDesc = this.add.text(0, 0, '', {
      fontSize: '10px',
      color: '#AAAAAA',
      fontFamily: 'Courier New',
      wordWrap: { width: 144 },
    });
    this.cargoTooltipDesc.setScrollFactor(0);
    this.cargoTooltipDesc.setDepth(1011);
    this.cargoTooltipDesc.setVisible(false);

    this.updateCargoBayUI();
  }

  // ── Armory UI ─────────────────────────────────────────────────────────────

  private createArmoryUI(yPosition: number) {
    // Armory column sits to the right of the 2-column cargo grid.
    // Cargo: startX=30, 2 cols × (40px slot + 5px gap) − 5px trailing gap = 85px wide, right edge=115
    // Armory: 8px gap → startX=123
    const armoryStartX = 123;
    const slotSize = 40;

    this.armoryGraphics = this.add.graphics();
    this.armoryGraphics.setScrollFactor(0);
    this.armoryGraphics.setDepth(1000);

    // Small "ARMORY" label above the column
    this.armoryText = this.add.text(armoryStartX + slotSize / 2, yPosition + 10, 'ARMORY', {
      fontSize: '9px',
      color: '#888888',
      fontFamily: 'Courier New',
    });
    this.armoryText.setOrigin(0.5, 0);
    this.armoryText.setScrollFactor(0);
    this.armoryText.setDepth(1001);

    // Pre-create 3 label and qty texts for the armory slots
    for (let i = 0; i < 3; i++) {
      const label = this.add.text(0, 0, '', {
        fontSize: '8px',
        color: '#BBBBBB',
        fontFamily: 'Courier New',
      });
      label.setOrigin(0.5, 0);
      label.setScrollFactor(0);
      label.setDepth(1002);
      label.setVisible(false);
      this.armorySlotLabelTexts.push(label);

      const qty = this.add.text(0, 0, '', {
        fontSize: '11px',
        color: '#FFE566',
        fontFamily: 'Courier New',
        fontStyle: 'bold',
        stroke: '#000000',
        strokeThickness: 3,
      });
      qty.setOrigin(0.5, 0.5);
      qty.setScrollFactor(0);
      qty.setDepth(1002);
      qty.setVisible(false);
      this.armorySlotQtyTexts.push(qty);
    }

    // Tooltip card
    this.armoryTooltipBg = this.add.graphics();
    this.armoryTooltipBg.setScrollFactor(0);
    this.armoryTooltipBg.setDepth(1010);
    this.armoryTooltipBg.setVisible(false);

    this.armoryTooltipTitle = this.add.text(0, 0, '', {
      fontSize: '12px',
      color: '#FFFFFF',
      fontFamily: 'Courier New',
    });
    this.armoryTooltipTitle.setScrollFactor(0);
    this.armoryTooltipTitle.setDepth(1011);
    this.armoryTooltipTitle.setVisible(false);

    this.armoryTooltipDesc = this.add.text(0, 0, '', {
      fontSize: '10px',
      color: '#AAAAAA',
      fontFamily: 'Courier New',
      wordWrap: { width: 144 },
    });
    this.armoryTooltipDesc.setScrollFactor(0);
    this.armoryTooltipDesc.setDepth(1011);
    this.armoryTooltipDesc.setVisible(false);

    this.updateArmoryUI();
  }

  private updateArmoryUI() {
    if (this.playerShip.armoryVersion === this.lastArmoryVersion) return;
    this.lastArmoryVersion = this.playerShip.armoryVersion;
    const armory = this.playerShip.getArmory();
    const armoryStartX = 123;
    const slotSize = 40;
    const padding = 5;
    const startY = this.cargoText.y + 65;

    this.armoryGraphics.clear();

    for (let i = 0; i < 3; i++) {
      const x = armoryStartX;
      const y = startY + i * (slotSize + padding);

      // Background — slightly darker than cargo (0x222222)
      this.armoryGraphics.fillStyle(0x191919, 1);
      this.armoryGraphics.fillRect(x, y, slotSize, slotSize);

      // Border — slightly darker than cargo (0x444444)
      this.armoryGraphics.lineStyle(2, 0x333333, 1);
      this.armoryGraphics.strokeRect(x, y, slotSize, slotSize);

      const slot = armory[i];
      const labelText = this.armorySlotLabelTexts[i];
      const qtyText = this.armorySlotQtyTexts[i];

      if (slot && slot.item) {
        const item = slot.item;
        const color = ITEM_INFO[item.resourceType as ItemId]?.color ?? 0x808080;
        const info = this.getItemInfo(item.resourceType);

        this.armoryGraphics.fillStyle(color, 1);
        this.armoryGraphics.fillCircle(x + slotSize / 2, y + 22, 8);

        labelText.setPosition(x + slotSize / 2, y + 4);
        labelText.setText(info.label);
        labelText.setVisible(true);

        qtyText.setPosition(x + slotSize / 2, y + slotSize - 7);
        qtyText.setText(`x${item.quantity}`);
        qtyText.setVisible(true);
      } else {
        labelText.setVisible(false);
        qtyText.setVisible(false);
      }
    }
  }

  private updateArmoryTooltip() {
    const armory = this.playerShip.getArmory();
    const armoryStartX = 123;
    const slotSize = 40;
    const padding = 5;
    const startY = this.cargoText.y + 65;

    const px = this.input.activePointer.x;
    const py = this.input.activePointer.y;

    let hoveredIndex = -1;
    for (let i = 0; i < 3; i++) {
      const x = armoryStartX;
      const y = startY + i * (slotSize + padding);
      if (px >= x && px <= x + slotSize && py >= y && py <= y + slotSize) {
        hoveredIndex = i;
        break;
      }
    }

    const slot = hoveredIndex >= 0 ? armory[hoveredIndex] : null;

    if (!slot || !slot.item) {
      this.armoryTooltipBg.setVisible(false);
      this.armoryTooltipTitle.setVisible(false);
      this.armoryTooltipDesc.setVisible(false);
      return;
    }

    const info = this.getItemInfo(slot.item.resourceType);
    const tooltipW = 160;
    const tooltipH = 84;
    const tooltipPad = 8;

    // Tooltip to the right of the armory column
    const tx = armoryStartX + slotSize + 6;
    let ty = startY + hoveredIndex * (slotSize + padding);

    const screenH = this.cameras.main.height;
    if (ty + tooltipH > screenH - 8) ty = screenH - tooltipH - 8;

    this.armoryTooltipBg.clear();
    this.armoryTooltipBg.fillStyle(0x111122, 0.93);
    this.armoryTooltipBg.fillRect(tx, ty, tooltipW, tooltipH);
    this.armoryTooltipBg.lineStyle(1, 0x4466AA, 0.9);
    this.armoryTooltipBg.strokeRect(tx, ty, tooltipW, tooltipH);
    this.armoryTooltipBg.setVisible(true);

    this.armoryTooltipTitle.setPosition(tx + tooltipPad, ty + tooltipPad);
    this.armoryTooltipTitle.setText(info.title);
    this.armoryTooltipTitle.setVisible(true);

    this.armoryTooltipDesc.setPosition(tx + tooltipPad, ty + tooltipPad + 18);
    this.armoryTooltipDesc.setText(`${info.description}\nQty: ${slot.item.quantity}`);
    this.armoryTooltipDesc.setVisible(true);
  }

  private updatePlanetCardDwellTimer(delta: number): void {
    const inOrbit = this.isInStableOrbit &&
                    this.currentOrbitPlanet !== null &&
                    !this.playerShip.isAutopilotEnabled;

    if (inOrbit && this.currentOrbitPlanet) {
      this.orbitDwellTimer += delta;

      // Show card once dwell time is met and we haven't shown it for this planet yet
      if (
        this.orbitDwellTimer >= this.ORBIT_DWELL_TIME &&
        this.planetCardActivePlanet !== this.currentOrbitPlanet &&
        this.currentOrbitPlanet.cardData
      ) {
        this.planetCardActivePlanet = this.currentOrbitPlanet;
        const playerCtx: PlanetCardContext | undefined = this.playerShip
          ? {
              getInventory:        () => this.playerShip!.inventory,
              removeFromInventory: (type, qty) => this.playerShip!.removeFromInventory(type, qty),
              addToInventory:      (type, qty) => this.playerShip!.addToInventory(type, qty),
              onHireCrew:          (crew)       => this.handleCrewHire(crew),
              getMaxCargoSlots:    () => this.playerShip!.maxCargoSlots,
              expandCargoSlot:     () => this.playerShip!.expandCargoSlot(),
              swapInventorySlots:  (a, b) => this.playerShip!.swapInventorySlots(a, b),
            }
          : undefined;
        this.planetCard.show(
          this.currentOrbitPlanet,
          this.getPlanetSpriteInfo(this.currentOrbitPlanet),
          playerCtx,
        );
        this.updateMouseControlState();
      }
    } else {
      // Left orbit — reset timer and hide card
      this.orbitDwellTimer = 0;
      if (this.planetCardActivePlanet !== null) {
        this.planetCardActivePlanet = null;
        this.planetCard.hide();
        this.updateMouseControlState();
      }
    }
  }

  private getPlanetSpriteInfo(planet: Planet): PlanetSpriteInfo | undefined {
    const planets = this.starSystem.systemData?.planets;
    if (!planets) return undefined;

    const idx = planets.indexOf(planet);
    if (idx < 0 || idx >= this.planets.length) return undefined;

    const key = this.planetSpriteKeys[idx];
    const frameSize = this.planetFrameSizes[idx] ?? 100;
    if (!key) return undefined;

    const texture = this.textures.get(key);
    const source = texture?.source?.[0];
    if (!source?.image) return undefined;

    const image = source.image as HTMLImageElement;
    const frameName = this.planets[idx].frame.name;
    const startFrame = typeof frameName === 'number'
      ? frameName
      : parseInt(String(frameName), 10) || 0;

    return { image, frameSize, frameCount: 150, cols: 50, fps: 12, startFrame };
  }

  private updateCargoBayUI() {
    if (this.playerShip.inventoryVersion === this.lastInventoryVersion) return;
    this.lastInventoryVersion = this.playerShip.inventoryVersion;
    const inventory = this.playerShip.getInventory();
    const slotSize = 40;
    const padding = 5;
    const columns = 2;
    const rows = 4;

    this.cargoGraphics.clear();

    let displayText = 'CARGO BAY\n';
    displayText += '―――――――――\n';

    const startX = 30;
    const startY = this.cargoText.y + 65;

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const index = row * columns + col;
        const x = startX + col * (slotSize + padding);
        const y = startY + row * (slotSize + padding);

        // Slot background
        this.cargoGraphics.fillStyle(0x222222, 1);
        this.cargoGraphics.fillRect(x, y, slotSize, slotSize);

        // Slot border
        this.cargoGraphics.lineStyle(2, 0x444444, 1);
        this.cargoGraphics.strokeRect(x, y, slotSize, slotSize);

        const slot = inventory[index];
        const labelText = this.cargoSlotLabelTexts[index];
        const qtyText = this.cargoSlotQtyTexts[index];

        if (slot && slot.item) {
          const item = slot.item;
          const info = this.getItemInfo(item.resourceType);
          // Pull color from ITEM_INFO; fall back to neutral grey for unknowns
          const color = ITEM_INFO[item.resourceType as ItemId]?.color ?? 0x808080;

          // Icon circle (shifted up slightly to leave room for label + qty)
          this.cargoGraphics.fillStyle(color, 1);
          this.cargoGraphics.fillCircle(x + slotSize / 2, y + 22, 8);

          // Label at top of slot
          labelText.setPosition(x + slotSize / 2, y + 4);
          labelText.setText(info.label);
          labelText.setVisible(true);

          // Quantity at bottom of slot
          qtyText.setPosition(x + slotSize / 2, y + slotSize - 7);
          qtyText.setText(`x${item.quantity}`);
          qtyText.setVisible(true);
        } else {
          labelText.setVisible(false);
          qtyText.setVisible(false);
        }
      }
    }

    this.cargoText.setText(displayText);
  }

  private getItemInfo(type: ItemType): { label: string; title: string; description: string } {
    const info = ITEM_INFO[type as ItemId];
    if (info) return { label: info.label, title: info.title, description: info.description };
    // Fallback for any unknown future items
    return { label: String(type), title: String(type), description: '' };
  }

  private updateCargoTooltip() {
    const inventory = this.playerShip.getInventory();
    const slotSize = 40;
    const padding = 5;
    const columns = 2;
    const startX = 30;
    const startY = this.cargoText.y + 65;

    const px = this.input.activePointer.x;
    const py = this.input.activePointer.y;

    // Find which slot (if any) the pointer is over
    let hoveredIndex = -1;
    for (let i = 0; i < 8; i++) {
      const col = i % columns;
      const row = Math.floor(i / columns);
      const x = startX + col * (slotSize + padding);
      const y = startY + row * (slotSize + padding);
      if (px >= x && px <= x + slotSize && py >= y && py <= y + slotSize) {
        hoveredIndex = i;
        break;
      }
    }

    const slot = hoveredIndex >= 0 ? inventory[hoveredIndex] : null;

    if (!slot || !slot.item) {
      this.cargoTooltipBg.setVisible(false);
      this.cargoTooltipTitle.setVisible(false);
      this.cargoTooltipDesc.setVisible(false);
      return;
    }

    const info = this.getItemInfo(slot.item.resourceType);
    const tooltipW = 160;
    const tooltipPad = 8;

    // Position tooltip to the right of the armory column (which sits right of cargo)
    // Armory startX=123, slotSize=40 → right edge=163, +6 gap
    const tx = 169;
    const row = Math.floor(hoveredIndex / columns);
    let ty = startY + row * (slotSize + padding);

    // Clamp so it doesn't go off the bottom of the screen
    const screenH = this.cameras.main.height;
    const tooltipH = 84;
    if (ty + tooltipH > screenH - 8) ty = screenH - tooltipH - 8;

    // Draw background
    this.cargoTooltipBg.clear();
    this.cargoTooltipBg.fillStyle(0x111122, 0.93);
    this.cargoTooltipBg.fillRect(tx, ty, tooltipW, tooltipH);
    this.cargoTooltipBg.lineStyle(1, 0x4466AA, 0.9);
    this.cargoTooltipBg.strokeRect(tx, ty, tooltipW, tooltipH);
    this.cargoTooltipBg.setVisible(true);

    this.cargoTooltipTitle.setPosition(tx + tooltipPad, ty + tooltipPad);
    this.cargoTooltipTitle.setText(info.title);
    this.cargoTooltipTitle.setVisible(true);

    this.cargoTooltipDesc.setPosition(tx + tooltipPad, ty + tooltipPad + 18);
    this.cargoTooltipDesc.setText(`${info.description}\nQty: ${slot.item.quantity}`);
    this.cargoTooltipDesc.setVisible(true);
  }

  private handleMining(delta: number) {
    // Check if spacebar is held down (works in both manual and autopilot mode)
    if (this.spaceKey.isDown) {
      // Find nearest asteroid within range
      if (!this.miningTarget) {
        this.miningTarget = this.findNearestAsteroid();
        if (this.miningTarget) {
          // Start mining - set random duration between 3 and 5 seconds
          this.miningDuration = 3000 + Math.random() * 2000;
          this.miningProgress = 0;

          // If an NPC has claimed this asteroid, they will attack the player for poaching
          const claimingNpcId = this.npcSystemContext?.claimedTargets.get(this.miningTarget.id);
          if (claimingNpcId) {
            const claimant = this.npcShips.find(n => n.npcId === claimingNpcId);
            if (claimant) claimant.provoke();
          }
        }
      }
      
      // Continue mining
      if (this.miningTarget) {
        // Check if still in range
        const distance = Phaser.Math.Distance.Between(
          this.playerShip.x,
          this.playerShip.y,
          this.miningTarget.position.x,
          this.miningTarget.position.y
        );
        
        if (distance <= this.miningRange) {
          this.miningProgress += delta;
          this.drawMiningBeam(this.miningTarget);
          
          // Check if mining is complete
          if (this.miningProgress >= this.miningDuration) {
            this.completeMining(this.miningTarget);
          }
        } else {
          // Out of range, cancel mining
          this.cancelMining();
        }
      }
    } else {
      // Spacebar released, cancel mining
      if (this.miningTarget) {
        this.cancelMining();
      }
    }
  }

  private findNearestAsteroid(): Asteroid | null {
    let nearest: Asteroid | null = null;
    let nearestDistance = this.miningRange;
    
    for (const asteroid of this.asteroidsData) {
      const distance = Phaser.Math.Distance.Between(
        this.playerShip.x,
        this.playerShip.y,
        asteroid.position.x,
        asteroid.position.y
      );
      
      if (distance <= nearestDistance) {
        nearest = asteroid;
        nearestDistance = distance;
      }
    }
    
    return nearest;
  }

  private drawMiningBeam(asteroid: Asteroid) {
    // Create the graphics object once; reuse it every frame (destroy+create each frame causes freezes)
    if (!this.miningBeam) {
      this.miningBeam = this.add.graphics();
      this.miningBeam.setDepth(50);
    }
    this.miningBeam.clear();
    
    // Calculate beam progress (0 to 1)
    const progress = Math.min(1, this.miningProgress / this.miningDuration);
    
    // Draw beam line
    const beamColor = 0x00FFFF;
    const beamAlpha = 0.6 + 0.4 * Math.sin(Date.now() * 0.01); // Pulsing effect
    this.miningBeam.lineStyle(3, beamColor, beamAlpha);
    this.miningBeam.lineBetween(
      this.playerShip.x,
      this.playerShip.y,
      asteroid.position.x,
      asteroid.position.y
    );
    
    // Draw progress indicator
    const progressBarWidth = 60;
    const progressBarHeight = 8;
    const progressX = asteroid.position.x - progressBarWidth / 2;
    const progressY = asteroid.position.y - asteroid.radius - 20;
    
    // Progress bar background
    this.miningBeam.fillStyle(0x000000, 0.7);
    this.miningBeam.fillRect(progressX, progressY, progressBarWidth, progressBarHeight);
    
    // Progress bar fill
    this.miningBeam.fillStyle(0x00FFFF, 1);
    this.miningBeam.fillRect(progressX, progressY, progressBarWidth * progress, progressBarHeight);
    
    // Progress bar border
    this.miningBeam.lineStyle(1, 0xFFFFFF, 1);
    this.miningBeam.strokeRect(progressX, progressY, progressBarWidth, progressBarHeight);
  }

  private completeMining(asteroid: Asteroid) {
    const drops = DropSystem.rollMiningYield();
    let anyAdded = false;
    let cargFull = false;

    for (const drop of drops) {
      const success = this.playerShip.addToInventory(drop.id as ItemType, drop.quantity);
      if (success) {
        console.log(`⛏️ Mined ${drop.quantity}x ${drop.id}!`);
        anyAdded = true;
      } else {
        cargFull = true;
      }
    }

    if (cargFull && !anyAdded) {
      this.showNotification('⚠️ Cargo bay full!');
    } else if (drops.length > 0) {
      const summary = drops.map(d => `${d.quantity}x ${ITEM_INFO[d.id as ItemId]?.title ?? d.id}`).join(', ');
      this.showNotification(`⛏️ ${summary}`);
    }

    // Create explosion effect
    this.createAsteroidExplosion(asteroid);

    // Remove asteroid from game
    this.destroyAsteroid(asteroid);

    // Clean up mining state
    this.cancelMining();
  }

  private createAsteroidExplosion(asteroid: Asteroid) {
    this.cameras.main.shake(200, 0.005);

    const x = asteroid.position.x;
    const y = asteroid.position.y;

    // Central flash
    const flash = this.add.graphics();
    flash.setDepth(150);
    flash.fillStyle(0xFFFFAA, 1);
    flash.fillCircle(0, 0, 18);
    flash.setPosition(x, y);
    this.tweens.add({
      targets: flash,
      scaleX: 3,
      scaleY: 3,
      alpha: 0,
      duration: 280,
      onComplete: () => flash.destroy(),
    });

    // Debris fragments flying outward
    const numFragments = 14;
    for (let i = 0; i < numFragments; i++) {
      const angle = (i / numFragments) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const dist  = 55 + Math.random() * 80;
      const size  = 1.5 + Math.random() * 3;
      const color = Math.random() < 0.5 ? 0xFFAA00 : 0xFF6600;

      const frag = this.add.graphics();
      frag.setDepth(149);
      frag.fillStyle(color, 1);
      frag.fillCircle(0, 0, size);
      frag.setPosition(x, y);

      this.tweens.add({
        targets: frag,
        x: x + Math.cos(angle) * dist,
        y: y + Math.sin(angle) * dist,
        alpha: 0,
        duration: 550 + Math.random() * 250,
        ease: 'Power1',
        onComplete: () => frag.destroy(),
      });
    }
  }

  private destroyAsteroid(asteroid: Asteroid) {
    // Find and remove the asteroid graphics
    const index = this.asteroidsData.indexOf(asteroid);
    if (index > -1) {
      // Remove graphics
      if (this.asteroids[index]) {
        this.asteroids[index].destroy();
        this.asteroids.splice(index, 1);
      }
      
      // Remove data
      this.asteroidsData.splice(index, 1);
      
      // Schedule respawn (2-10 minutes)
      const respawnDelay = (120000 + Math.random() * 480000); // 2-10 minutes in milliseconds
      const respawnTime = this.time.now + respawnDelay;
      
      // Store for respawn
      this.destroyedAsteroids.push({
        asteroid: { ...asteroid }, // Clone the asteroid data
        respawnTime: respawnTime
      });
      
      console.log(`⏰ Asteroid will respawn in ${(respawnDelay / 60000).toFixed(1)} minutes`);
      
      // Also remove from system data
      if (this.starSystem.systemData?.asteroids) {
        const systemIndex = this.starSystem.systemData.asteroids.indexOf(asteroid);
        if (systemIndex > -1) {
          this.starSystem.systemData.asteroids.splice(systemIndex, 1);
        }
      }
    }
  }

  private cancelMining() {
    this.miningTarget = null;
    this.miningProgress = 0;
    this.miningDuration = 0;
    
    if (this.miningBeam) {
      this.miningBeam.destroy();
      this.miningBeam = null;
    }
  }

  private spawnNPCs(npcData: any[]) {
    // Build the shared context so all NPCs can navigate to POIs and avoid each other.
    // Arrays are live references — asteroid destruction/respawn is reflected automatically.
    this.npcSystemContext = {
      asteroids:      this.asteroidsData,
      planets:        this.starSystem.systemData?.planets   ?? [],
      nebulas:        this.starSystem.systemData?.nebulas    ?? [],
      shipwrecks:     this.starSystem.systemData?.shipwrecks ?? [],
      claimedTargets: new Map(),
      // Live reference — positions read directly from ship objects each frame.
      otherShips:     this.npcShips as unknown as NPCShipRef[],
      controllingFactionId: this.starSystem.controllingFactionId,
    };

    for (const data of npcData) {
      try {
        const npc = new NPCShip(
          this,
          data.position.x,
          data.position.y,
          data.factionId,
          data.id,
          data.goal
        );

        // Restore saved state if available
        if (data.velocity || data.rotation !== undefined || data.health !== undefined) {
          npc.fromData(data);
        }

        // Give the NPC awareness of the system so it can navigate to POIs
        npc.setSystemContext(this.npcSystemContext);

        this.npcShips.push(npc);

        // Register with comms system
        this.npcContextMenu.register(npc);
        npc.once('destroy', () => {
          this.npcContextMenu.unregister(npc);
          if (this.commsManager.isOpen) {
            this.commsManager.closeComms();
          }
        });
      } catch (error) {
        console.error('Failed to spawn NPC:', error);
      }
    }

    console.log(`👾 Spawned ${this.npcShips.length} NPC(s) in system`);
  }
  
  private updateNPCs(time: number, delta: number) {
    for (let i = this.npcShips.length - 1; i >= 0; i--) {
      const npc = this.npcShips[i];
      npc.update(time, delta);
      npc.updateAI(delta, this.playerShip);

      if (npc.readyToDespawn()) {
        this.handleNPCDespawn(npc, time);
      }
    }
  }
  
  private handleNPCCombat(_delta: number) {
    // Visuals + damage are now owned by each NPC's ShipWeaponSystem, ticked from
    // NPCShip.updateWeapons(). This hook remains only to react to side-effects
    // (camera shake, crew casualty, planet card dismissal) via the
    // 'player-damaged' event wired in setupPlayerDamageReactions().
  }
  
  private handleNPCDestruction(npc: NPCShip, explodeX: number, explodeY: number) {
    // Create explosion effect before removing
    this.createNPCExplosion(explodeX, explodeY);
    
    // Remove from array
    const index = this.npcShips.indexOf(npc);
    if (index > -1) {
      this.npcShips.splice(index, 1);
    }
    
    // Remove from system data
    if (this.starSystem.systemData?.npcs) {
      const dataIndex = this.starSystem.systemData.npcs.findIndex(n => n.id === npc.npcId);
      if (dataIndex > -1) {
        this.starSystem.systemData.npcs.splice(dataIndex, 1);
      }
    }
    
    // Destroy the NPC object after a short delay (let explosion start first)
    this.time.delayedCall(100, () => {
      npc.destroy();
    });
    
    // Update system info to reflect new NPC count
    this.updateSystemInfoDisplay();
    
    console.log(`💀 NPC destroyed: ${npc.faction.name} | Remaining NPCs: ${this.npcShips.length}`);
  }

  /**
   * Called when a friendly NPC destroyed an enemy that was threatening the player.
   * Shows a post-battle hail and improves the player's standing with that faction.
   */
  private handleAllyAssistComplete(ally: NPCShip): void {
    const fm = FactionManager.getInstance();

    // Improve standing with the ally's faction
    const standingGain = 8;
    fm.adjustRelationship(ally.factionId, standingGain);

    // Pick a victory message appropriate to the faction's personality
    const messages: Record<string, string[]> = {
      bothashans: [
        `We couldn't stand by while they threatened you, Captain. Peaceful space is worth defending.`,
        `Those aggressors won't trouble anyone else today. You have the Bothashans' solidarity.`,
      ],
      nubians: [
        `Good fight out there. We Nubians look out for our friends among the stars.`,
        `You're not alone out here, Captain. We had your back.`,
      ],
      velyth: [
        `Honor demanded we intervene. The strong protect those who share our values.`,
        `Well fought, Captain. Our code does not permit us to watch allies fall.`,
      ],
      karnathi: [
        `Safe trade routes benefit us all. Those aggressors were bad for business — and for you.`,
        `The Karnathi protect those who deal with us in good faith. You're welcome.`,
      ],
      kryonids: [
        `They were causing trouble for our mining operations too. Better for everyone they're gone.`,
        `We may be miners, but we know how to fight when we have to. Glad we could help.`,
      ],
      goustaxians: [
        `Balance has been restored, traveler. The ancient order demands we shield the innocent.`,
        `Even across the ages, the Goustaxians know a worthy ally when they see one.`,
      ],
      okaffi: [
        `You fight well, Captain. The strong protect one another out here — that is the way.`,
        `We respect strength. You've earned the Okaffi's regard today.`,
      ],
      nubians2: [],
      vessians: [
        `Threats to good trading partners are threats to the Vessian network. We handle them.`,
        `Consider that a favor, Captain. The Vessians are always watching out for friends.`,
      ],
    };

    const factionMessages = messages[ally.factionId] ?? [
      `We're glad we could assist you, Captain. Safe travels out there.`,
      `That enemy won't bother you again. You have our thanks for fighting alongside us.`,
    ];

    const message = factionMessages[Math.floor(Math.random() * factionMessages.length)];

    // Short delay so the hail appears after the explosion settles
    this.time.delayedCall(800, () => {
      new NPCBroadcast(this, ally.faction.name, message, 'ally');
    });

    console.log(`🤝 ${ally.faction.name} assisted player — standing +${standingGain}`);
  }

  /** Called when an NPC has completed its mission and wants to leave the system. */
  private handleNPCDespawn(npc: NPCShip, currentTime: number) {
    // Prepare for peaceful removal (suppresses explosion in onDestroyed)
    npc.despawn();

    // Remove from active ship list
    const idx = this.npcShips.indexOf(npc);
    if (idx > -1) this.npcShips.splice(idx, 1);

    // Destroy the Phaser object
    npc.destroy();

    // Schedule a respawn 60–120 s later
    const delay = 60000 + Math.random() * 60000;
    this.pendingNPCRespawns.push({ factionId: npc.factionId, respawnTime: currentTime + delay });

    this.updateSystemInfoDisplay();
    console.log(`🚀 NPC ${npc.factionId} departed — respawning in ${(delay / 1000).toFixed(0)} s`);
  }

  /** Check whether any departed NPCs are due to re-enter the system. */
  private checkNPCRespawns(currentTime: number) {
    for (let i = this.pendingNPCRespawns.length - 1; i >= 0; i--) {
      const pending = this.pendingNPCRespawns[i];
      if (currentTime >= pending.respawnTime) {
        this.pendingNPCRespawns.splice(i, 1);
        this.respawnNPC(pending.factionId);
      }
    }
  }

  /** Spawn a fresh NPC ship for the given faction, entering from the system edge. */
  private respawnNPC(factionId: string) {
    if (!this.npcSystemContext) return;

    // Enter from a random point near the system edge
    const angle = Math.random() * Math.PI * 2;
    const dist  = 3500 + Math.random() * 1500; // 3500–5000 units from center
    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist;

    const npcId = `respawn-${factionId}-${Date.now()}`;
    try {
      const npc = new NPCShip(this, x, y, factionId, npcId, null);
      npc.setSystemContext(this.npcSystemContext);
      this.npcShips.push(npc);

      // Register with comms system
      this.npcContextMenu.register(npc);
      npc.once('destroy', () => {
        this.npcContextMenu.unregister(npc);
        if (this.commsManager.isOpen) {
          this.commsManager.closeComms();
        }
      });

      this.updateSystemInfoDisplay();
      console.log(`👾 NPC ${factionId} re-entered system at distance ${dist.toFixed(0)}`);
    } catch (err) {
      console.error('Failed to respawn NPC:', err);
    }
  }

  /** Set up periodic raids from adjacent hostile-controlled systems. */
  private setupRaidSystem(): void {
    const controlling = this.starSystem.controllingFactionId;
    if (!controlling) return; // Neutral systems don't have organized defenders

    const allStars: StarSystem[] = this.registry.get('galaxyStars') ?? [];
    if (allStars.length === 0) return;

    const fm = FactionManager.getInstance();
    const hostileFactions: string[] = [];

    for (const adjId of (this.starSystem.adjacentSystemIds ?? [])) {
      const adjStar = allStars.find(s => s.id === adjId);
      const adjFaction = adjStar?.controllingFactionId;
      if (adjFaction && fm.areFactionsHostile(controlling, adjFaction) && !hostileFactions.includes(adjFaction)) {
        hostileFactions.push(adjFaction);
      }
    }

    if (hostileFactions.length === 0) return;
    this.raidFactionQueue = hostileFactions;

    const firstDelay = 90000 + Math.random() * 60000;
    this.pendingRaidTimer = this.time.delayedCall(firstDelay, () => this.triggerRaid());
    console.log(`⚔️ Raid system active in ${this.starSystem.name}: [${hostileFactions.join(', ')}], first raid in ${(firstDelay / 1000).toFixed(0)}s`);
  }

  private triggerRaid(): void {
    if (this.raidFactionQueue.length === 0) return;
    const factionId = this.raidFactionQueue[Math.floor(Math.random() * this.raidFactionQueue.length)];
    this.spawnRaid(factionId);
    const nextDelay = 120000 + Math.random() * 60000;
    this.pendingRaidTimer = this.time.delayedCall(nextDelay, () => this.triggerRaid());
    console.log(`🚨 Raid triggered by ${factionId} in ${this.starSystem.name}. Next in ${(nextDelay / 1000).toFixed(0)}s`);
  }

  private spawnRaid(factionId: string): void {
    if (!this.npcSystemContext) return;
    const count = 2 + Math.floor(Math.random() * 2); // 2-3 ships
    const angle = Math.random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const dist = 4000 + Math.random() * 1000;
      const spread = (Math.random() - 0.5) * 0.3;
      const x = Math.cos(angle + spread) * dist;
      const y = Math.sin(angle + spread) * dist;
      const npcId = `raid-${factionId}-${Date.now()}-${i}`;
      try {
        const npc = new NPCShip(this, x, y, factionId, npcId, null);
        npc.setSystemContext(this.npcSystemContext);
        npc.setRaiderMode(true);
        this.npcShips.push(npc);
        this.npcContextMenu.register(npc);
        npc.once('destroy', () => {
          this.npcContextMenu.unregister(npc);
          if (this.commsManager.isOpen) this.commsManager.closeComms();
        });
      } catch (err) {
        console.error('Failed to spawn raider:', err);
      }
    }
    this.updateSystemInfoDisplay();
    console.log(`👾 ${count} raiders (${factionId}) entered ${this.starSystem.name}`);
  }

  private createNPCExplosion(x: number, y: number) {
    // Wave 1: immediate large flash
    const flash = this.add.graphics();
    flash.setDepth(150);
    flash.fillStyle(0xFFFF88, 1);
    flash.fillCircle(0, 0, 24);
    flash.setPosition(x, y);
    this.tweens.add({
      targets: flash,
      scaleX: 4,
      scaleY: 4,
      alpha: 0,
      duration: 350,
      onComplete: () => flash.destroy(),
    });

    // Wave 2: delayed secondary flash
    this.time.delayedCall(150, () => {
      const flash2 = this.add.graphics();
      flash2.setDepth(150);
      flash2.fillStyle(0xFF4400, 1);
      flash2.fillCircle(0, 0, 16);
      flash2.setPosition(x, y);
      this.tweens.add({
        targets: flash2,
        scaleX: 3,
        scaleY: 3,
        alpha: 0,
        duration: 400,
        onComplete: () => flash2.destroy(),
      });
    });

    // Debris fragments
    const numFragments = 20;
    for (let i = 0; i < numFragments; i++) {
      const angle = (i / numFragments) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const dist  = 80 + Math.random() * 120;
      const size  = 2 + Math.random() * 4;
      const colors = [0xFF0000, 0xFF4400, 0xFF8800, 0xFFFF00];
      const color  = colors[Math.floor(Math.random() * colors.length)];
      const delay  = Math.random() * 100;

      this.time.delayedCall(delay, () => {
        const frag = this.add.graphics();
        frag.setDepth(149);
        frag.fillStyle(color, 1);
        frag.fillCircle(0, 0, size);
        frag.setPosition(x, y);
        this.tweens.add({
          targets: frag,
          x: x + Math.cos(angle) * dist,
          y: y + Math.sin(angle) * dist,
          alpha: 0,
          duration: 700 + Math.random() * 400,
          ease: 'Power1',
          onComplete: () => frag.destroy(),
        });
      });
    }
  }
  
  private saveNPCStates() {
    if (!this.starSystem.systemData) return;
    
    // Update NPC data in system
    this.starSystem.systemData.npcs = this.npcShips.map(npc => npc.toData());
  }

  private getSystemInfo(): string {
    const planetCount = this.starSystem.systemData?.planets.length || 0;
    const asteroidCount = this.starSystem.systemData?.asteroids.length || 0;
    const npcCount = this.npcShips.length;
    
    return [
      this.starSystem.name,
      `Type: ${this.starSystem.type}`,
      `Planets: ${planetCount}`,
      `Asteroids: ${asteroidCount}`,
      `NPCs: ${npcCount}`,
    ].join('\n');
  }
  
  private updateSystemInfoDisplay() {
    // Update the info text with current counts
    if (this.infoText) {
      this.infoText.setText(this.getSystemInfo());
    }
  }

  private returnToGalaxyMap() {
    console.log('📍 Returning to galaxy map');
    
    // Save inventory and ship stats to registry before leaving
    this.registry.set('playerInventory', this.playerShip.inventory);
    this.registry.set('playerHull', this.playerShip.hull);
    this.registry.set('playerShields', this.playerShip.shields);
    this.registry.set('playerFuel', this.playerShip.fuel);
    
    // Save NPC states
    this.saveNPCStates();
    
    this.scene.start('GalaxyMapScene');
  }

  private createSystemMap() {
    const screenW = this.cameras.main.width;
    const screenH = this.cameras.main.height;

    // Layout constants (must match updateSystemMap)
    const mapSize = 200;
    const leftPad = 12;
    const titleH = 22;
    const gapW = 4;      // gap between map and zoom strip
    const zoomW = 18;    // zoom strip width
    const rightPad = 8;
    const panelW = leftPad + mapSize + gapW + zoomW + rightPad; // 242
    const panelH = titleH + leftPad + mapSize + leftPad;        // 246

    const panelX = screenW - panelW - 15;
    const panelY = screenH - panelH - 46;
    const mapX = panelX + leftPad;
    const mapY = panelY + titleH + leftPad;
    const zoomStripX = mapX + mapSize + gapW;
    const zoomCX = zoomStripX + zoomW / 2;

    this.systemMapTitle = this.add.text(
      panelX + leftPad,
      panelY + 5,
      'SYSTEM MAP',
      {
        fontSize: '13px',
        color: '#44CC44',
        fontFamily: 'Courier New',
      }
    );
    this.systemMapTitle.setScrollFactor(0);
    this.systemMapTitle.setDepth(1001);

    // Zoom in (+) button — top of zoom strip
    this.systemMapZoomInBtn = this.add.text(zoomCX, mapY + 2, '+', {
      fontSize: '14px',
      color: '#44CC44',
      fontFamily: 'Courier New',
      backgroundColor: '#112211',
      padding: { x: 4, y: 1 },
    });
    this.systemMapZoomInBtn.setOrigin(0.5, 0);
    this.systemMapZoomInBtn.setScrollFactor(0);
    this.systemMapZoomInBtn.setDepth(1002);
    this.systemMapZoomInBtn.setInteractive({ useHandCursor: true });
    this.systemMapZoomInBtn.on('pointerdown', () => {
      this.systemMapViewRadius = Math.max(this.systemMapZoomMin, this.systemMapViewRadius / 1.4);
    });
    this.systemMapZoomInBtn.on('pointerover', () => this.systemMapZoomInBtn.setStyle({ backgroundColor: '#224422' }));
    this.systemMapZoomInBtn.on('pointerout',  () => this.systemMapZoomInBtn.setStyle({ backgroundColor: '#112211' }));

    // Zoom out (−) button — bottom of zoom strip
    this.systemMapZoomOutBtn = this.add.text(zoomCX, mapY + mapSize - 2, '−', {
      fontSize: '14px',
      color: '#44CC44',
      fontFamily: 'Courier New',
      backgroundColor: '#112211',
      padding: { x: 4, y: 1 },
    });
    this.systemMapZoomOutBtn.setOrigin(0.5, 1);
    this.systemMapZoomOutBtn.setScrollFactor(0);
    this.systemMapZoomOutBtn.setDepth(1002);
    this.systemMapZoomOutBtn.setInteractive({ useHandCursor: true });
    this.systemMapZoomOutBtn.on('pointerdown', () => {
      this.systemMapViewRadius = Math.min(this.systemMapZoomMax, this.systemMapViewRadius * 1.4);
    });
    this.systemMapZoomOutBtn.on('pointerover', () => this.systemMapZoomOutBtn.setStyle({ backgroundColor: '#224422' }));
    this.systemMapZoomOutBtn.on('pointerout',  () => this.systemMapZoomOutBtn.setStyle({ backgroundColor: '#112211' }));

    this.systemMapGraphics = this.add.graphics();
    this.systemMapGraphics.setScrollFactor(0);
    this.systemMapGraphics.setDepth(1000);
  }

  private updateSystemMap() {
    const g = this.systemMapGraphics;
    g.clear();

    const screenW = this.cameras.main.width;
    const screenH = this.cameras.main.height;

    // Layout constants — must match createSystemMap
    const mapSize = 200;
    const leftPad = 12;
    const titleH = 22;
    const gapW = 4;
    const zoomW = 18;
    const rightPad = 8;
    const panelW = leftPad + mapSize + gapW + zoomW + rightPad; // 242
    const panelH = titleH + leftPad + mapSize + leftPad;        // 246

    const panelX = screenW - panelW - 15;
    const panelY = screenH - panelH - 46;
    const mapX = panelX + leftPad;
    const mapY = panelY + titleH + leftPad;
    const mapHalf = mapSize / 2;
    const mapCX = mapX + mapHalf;
    const mapCY = mapY + mapHalf;

    // Zoom strip geometry
    const zoomStripX = mapX + mapSize + gapW;
    const zoomCX = zoomStripX + zoomW / 2;

    // Scale from world units to map pixels (uses current zoom radius)
    const viewRadius = this.systemMapViewRadius;
    const scale = mapHalf / viewRadius;

    const toMap = (wx: number, wy: number) => ({
      x: mapCX + wx * scale,
      y: mapCY + wy * scale,
    });

    const inMap = (mx: number, my: number) =>
      mx >= mapX && mx <= mapX + mapSize &&
      my >= mapY && my <= mapY + mapSize;

    // ── Panel background ──────────────────────────────────────────────────
    g.fillStyle(0x000000, 0.82);
    g.fillRect(panelX, panelY, panelW, panelH);
    g.lineStyle(1, 0x226622, 1);
    g.strokeRect(panelX, panelY, panelW, panelH);

    // ── Map area background ───────────────────────────────────────────────
    g.fillStyle(0x000810, 1);
    g.fillRect(mapX, mapY, mapSize, mapSize);
    g.lineStyle(1, 0x113311, 1);
    g.strokeRect(mapX, mapY, mapSize, mapSize);

    // ── Nebula interference — replace map contents with static noise ──────
    if (this.playerInNebula) {
      // Draw subtle scan-line noise to suggest EM interference
      const noiseAlpha = 0.12 + 0.08 * Math.sin(Date.now() * 0.003);
      for (let row = 0; row < mapSize; row += 4) {
        const lineAlpha = noiseAlpha * (0.4 + Math.random() * 0.6);
        g.fillStyle(0x44AA44, lineAlpha);
        g.fillRect(mapX, mapY + row, mapSize, 2);
      }

      // Pulsing "SIGNAL BLOCKED" label centred in the map area
      const blockPulse = 0.7 + 0.3 * Math.sin(Date.now() * 0.004);
      g.fillStyle(0x33AA33, blockPulse * 0.25);
      g.fillRect(mapX + 20, mapCY - 10, mapSize - 40, 20);
      g.lineStyle(1, 0x33AA33, blockPulse * 0.6);
      g.strokeRect(mapX + 20, mapCY - 10, mapSize - 40, 20);

      // Show title text change is handled by the title object; update it here
      this.systemMapTitle.setText('SIGNAL BLOCKED');
      this.systemMapTitle.setStyle({ color: `rgba(100,200,100,${blockPulse.toFixed(2)})` });

      // Skip the rest of the map rendering
      return;
    }

    // Restore title if we were previously inside a nebula
    this.systemMapTitle.setText('SYSTEM MAP');
    this.systemMapTitle.setStyle({ color: '#44CC44' });

    // ── Nebulas (drawn before zoom strip so glow stays behind all UI chrome) ──
    if (this.starSystem.systemData?.nebulas) {
      for (const nebula of this.starSystem.systemData.nebulas) {
        const mp = toMap(nebula.x, nebula.y);
        const rx = nebula.radiusX * scale;
        const ry = nebula.radiusY * scale;
        // Only render if the ellipse overlaps the visible map area
        if (mp.x + rx < mapX || mp.x - rx > mapX + mapSize ||
            mp.y + ry < mapY || mp.y - ry > mapY + mapSize) continue;

        // Outer diffuse glow
        g.fillStyle(nebula.color, 0.18);
        g.fillEllipse(mp.x, mp.y, rx * 2.8, ry * 2.8, 32);
        // Inner brighter body
        g.fillStyle(nebula.color, 0.38);
        g.fillEllipse(mp.x, mp.y, rx * 1.4, ry * 1.4, 32);
        // Visible centre dot so small/distant nebulas are still legible
        g.fillStyle(nebula.color, 0.85);
        g.fillCircle(mp.x, mp.y, 2.5);
      }
    }

    // ── Clip nebula overflow with fully-opaque cover rects ────────────────
    // Alpha 1.0 ensures any ellipse glow that bled outside the map rect is
    // completely hidden. The zoom strip and borders are redrawn on top.
    g.fillStyle(0x000000, 1);
    g.fillRect(panelX, panelY, leftPad, panelH);                            // left pad
    g.fillRect(mapX + mapSize, panelY, panelW - leftPad - mapSize, panelH); // right side (gap + zoom strip + pad)
    g.fillRect(mapX, panelY, mapSize, titleH + leftPad);                    // title bar
    g.fillRect(mapX, mapY + mapSize, mapSize, leftPad);                     // bottom pad

    // ── Zoom strip (drawn after cover rects so it's never obscured) ───────
    g.fillStyle(0x080f08, 1);
    g.fillRect(zoomStripX, mapY, zoomW, mapSize);
    g.lineStyle(1, 0x224422, 0.8);
    g.strokeRect(zoomStripX, mapY, zoomW, mapSize);

    // Zoom rail (thin vertical line between the two buttons)
    const btnH = 18; // approximate height of each button
    const railTop = mapY + btnH + 4;
    const railBot = mapY + mapSize - btnH - 4;
    g.lineStyle(1, 0x335533, 1);
    g.lineBetween(zoomCX, railTop, zoomCX, railBot);

    // Zoom indicator — position on rail (log scale: zoomed-in = top, out = bottom)
    const t = Math.log(viewRadius / this.systemMapZoomMin) /
              Math.log(this.systemMapZoomMax / this.systemMapZoomMin);
    const indicatorY = railTop + t * (railBot - railTop);
    g.fillStyle(0x44FF44, 1);
    g.fillCircle(zoomCX, indicatorY, 3);
    g.lineStyle(1, 0x44FF44, 0.6);
    g.strokeCircle(zoomCX, indicatorY, 5);

    // ── Redraw panel and map borders on top of everything ─────────────────
    g.lineStyle(1, 0x226622, 1);
    g.strokeRect(panelX, panelY, panelW, panelH);
    g.lineStyle(1, 0x113311, 1);
    g.strokeRect(mapX, mapY, mapSize, mapSize);

    // ── Planet orbit rings ────────────────────────────────────────────────
    if (this.starSystem.systemData?.planets) {
      g.lineStyle(1, 0x1a3a1a, 0.7);
      for (const planet of this.starSystem.systemData.planets) {
        const orbitR = planet.orbitRadius * scale;
        if (orbitR <= mapHalf + 2) {
          g.strokeCircle(mapCX, mapCY, orbitR);
        }
      }
    }

    // ── Asteroids ─────────────────────────────────────────────────────────
    g.fillStyle(0x9B8365, 0.85);
    for (const asteroid of this.asteroidsData) {
      const mp = toMap(asteroid.position.x, asteroid.position.y);
      if (inMap(mp.x, mp.y)) {
        g.fillCircle(mp.x, mp.y, 1.5);
      }
    }

    // ── Central star ──────────────────────────────────────────────────────
    const starColor = this.getStarColor(this.starSystem.type);
    g.fillStyle(starColor, 0.25);
    g.fillCircle(mapCX, mapCY, 18); // outer halo
    g.fillStyle(starColor, 0.45);
    g.fillCircle(mapCX, mapCY, 12); // mid glow
    g.fillStyle(starColor, 0.9);
    g.fillCircle(mapCX, mapCY, 8);  // bright ring
    g.fillStyle(0xFFFFFF, 0.95);
    g.fillCircle(mapCX, mapCY, 4);  // white core

    // ── Planets ───────────────────────────────────────────────────────────
    if (this.starSystem.systemData?.planets) {
      for (const planet of this.starSystem.systemData.planets) {
        const mp = toMap(planet.position.x, planet.position.y);
        if (inMap(mp.x, mp.y)) {
          const r = Math.max(2.5, Math.min(5, planet.radius * scale));
          g.fillStyle(planet.color, 0.35);
          g.fillCircle(mp.x, mp.y, r * 1.8);
          g.fillStyle(planet.color, 1);
          g.fillCircle(mp.x, mp.y, r);
        }
      }
    }

    // ── NPC ships (red triangles) ─────────────────────────────────────────
    for (const npc of this.npcShips) {
      if (npc.isCloaked) continue; // Cloaked ships are hidden from the minimap
      const mp = toMap(npc.x, npc.y);
      if (inMap(mp.x, mp.y)) {
        const npcAngle = npc.rotation - Math.PI / 2;
        const tipX = mp.x + Math.cos(npcAngle) * 4;
        const tipY = mp.y + Math.sin(npcAngle) * 4;
        const leftX = mp.x + Math.cos(npcAngle + (Math.PI * 2) / 3) * 3;
        const leftY = mp.y + Math.sin(npcAngle + (Math.PI * 2) / 3) * 3;
        const rightX = mp.x + Math.cos(npcAngle - (Math.PI * 2) / 3) * 3;
        const rightY = mp.y + Math.sin(npcAngle - (Math.PI * 2) / 3) * 3;
        g.fillStyle(0xFF3333, 0.9);
        g.fillTriangle(tipX, tipY, leftX, leftY, rightX, rightY);
      }
    }

    // ── Player ship (white triangle + pulsing dot) ────────────────────────
    const pmp = toMap(this.playerShip.x, this.playerShip.y);
    if (inMap(pmp.x, pmp.y)) {
      const pAngle = this.playerShip.rotation - Math.PI / 2;
      const tipX = pmp.x + Math.cos(pAngle) * 5;
      const tipY = pmp.y + Math.sin(pAngle) * 5;
      const leftX = pmp.x + Math.cos(pAngle + (Math.PI * 2) / 3) * 3.5;
      const leftY = pmp.y + Math.sin(pAngle + (Math.PI * 2) / 3) * 3.5;
      const rightX = pmp.x + Math.cos(pAngle - (Math.PI * 2) / 3) * 3.5;
      const rightY = pmp.y + Math.sin(pAngle - (Math.PI * 2) / 3) * 3.5;
      g.fillStyle(0xFFFFFF, 1);
      g.fillTriangle(tipX, tipY, leftX, leftY, rightX, rightY);

      const pulse = 0.6 + 0.4 * Math.sin(Date.now() * 0.006);
      g.fillStyle(0x00FF44, pulse);
      g.fillCircle(pmp.x, pmp.y, 2);
    }

    // ── Minimap autopilot ripple ──────────────────────────────────────────
    // Clear the ripple once the autopilot target has been reached / cancelled
    if (this.minimapAutopilotMarker &&
        (!this.playerShip.isAutopilotEnabled || !(this.playerShip as any).autopilotTarget)) {
      this.minimapAutopilotMarker = null;
    }

    if (this.minimapAutopilotMarker) {
      const rmp = toMap(this.minimapAutopilotMarker.worldX, this.minimapAutopilotMarker.worldY);
      if (inMap(rmp.x, rmp.y)) {
        const rippleCount = 3;
        const ripplePeriod = 1100; // ms per full cycle
        const minR = 2;
        const maxR = 11;
        for (let i = 0; i < rippleCount; i++) {
          const phase = ((Date.now() + i * (ripplePeriod / rippleCount)) % ripplePeriod) / ripplePeriod;
          const r = minR + phase * (maxR - minR);
          const alpha = (1 - phase) * 0.9;
          g.lineStyle(1.5, 0x00FF44, alpha);
          g.strokeCircle(rmp.x, rmp.y, r);
        }
        // Solid centre dot
        g.fillStyle(0x00FF44, 0.95);
        g.fillCircle(rmp.x, rmp.y, 2);
      }
    }

    // ── Waypoint marker on minimap ────────────────────────────────────────
    if (this.waypoint) {
      const wpX = this.waypoint.worldX;
      const wpY = this.waypoint.worldY;
      const wmp = toMap(wpX, wpY);
      const wpPulse = 0.65 + 0.35 * Math.sin(Date.now() * 0.004);

      if (inMap(wmp.x, wmp.y)) {
        // Diamond shape
        const s = 5;
        g.lineStyle(2, 0xFFAA00, wpPulse);
        g.lineBetween(wmp.x,     wmp.y - s, wmp.x + s, wmp.y);
        g.lineBetween(wmp.x + s, wmp.y,     wmp.x,     wmp.y + s);
        g.lineBetween(wmp.x,     wmp.y + s, wmp.x - s, wmp.y);
        g.lineBetween(wmp.x - s, wmp.y,     wmp.x,     wmp.y - s);
        g.fillStyle(0xFFAA00, wpPulse);
        g.fillCircle(wmp.x, wmp.y, 2);
      } else {
        // Waypoint is outside the current zoom view — show a tiny arrow on the map edge
        const edgeDX = wmp.x - mapCX;
        const edgeDY = wmp.y - mapCY;
        const absEdX = Math.abs(edgeDX);
        const absEdY = Math.abs(edgeDY);
        const edgeHalf = mapHalf - 5;
        const edgeT = Math.min(
          absEdX > 0 ? edgeHalf / absEdX : Infinity,
          absEdY > 0 ? edgeHalf / absEdY : Infinity,
        );
        const ex = mapCX + edgeDX * edgeT;
        const ey = mapCY + edgeDY * edgeT;
        const angle = Math.atan2(edgeDY, edgeDX);
        const as = 4;
        g.fillStyle(0xFFAA00, wpPulse);
        g.fillTriangle(
          ex + Math.cos(angle) * as,               ey + Math.sin(angle) * as,
          ex + Math.cos(angle + (Math.PI * 2) / 3) * as, ey + Math.sin(angle + (Math.PI * 2) / 3) * as,
          ex + Math.cos(angle - (Math.PI * 2) / 3) * as, ey + Math.sin(angle - (Math.PI * 2) / 3) * as,
        );
      }
    }
  }

  // ── Waypoint system ────────────────────────────────────────────────────

  private handleMinimapRightClick(pointer: Phaser.Input.Pointer) {
    if (this.gameOverContainer) return;

    // Minimap layout constants (must match createSystemMap / updateSystemMap)
    const screenW = this.cameras.main.width;
    const screenH = this.cameras.main.height;
    const mapSize = 200;
    const leftPad = 12;
    const titleH = 22;
    const gapW = 4;
    const zoomW = 18;
    const rightPad = 8;
    const panelW = leftPad + mapSize + gapW + zoomW + rightPad;
    const panelH = titleH + leftPad + mapSize + leftPad;
    const panelX = screenW - panelW - 15;
    const panelY = screenH - panelH - 46;
    const mapX = panelX + leftPad;
    const mapY = panelY + titleH + leftPad;

    // Bail out if the click wasn't inside the map area
    if (pointer.x < mapX || pointer.x > mapX + mapSize ||
        pointer.y < mapY || pointer.y > mapY + mapSize) return;

    const mapHalf = mapSize / 2;
    const mapCX = mapX + mapHalf;
    const mapCY = mapY + mapHalf;
    const scale = mapHalf / this.systemMapViewRadius;

    // Convert click from map-screen coords to world coords
    const worldX = (pointer.x - mapCX) / scale;
    const worldY = (pointer.y - mapCY) / scale;

    // Check whether the click lands on a planet (attach waypoint to it)
    if (this.starSystem.systemData?.planets) {
      for (const planet of this.starSystem.systemData.planets) {
        const mpX = mapCX + planet.position.x * scale;
        const mpY = mapCY + planet.position.y * scale;
        const dist = Math.hypot(pointer.x - mpX, pointer.y - mpY);
        // Hit area: rendered planet radius + a generous 6 px buffer
        const hitRadius = Math.max(8, Math.max(2.5, Math.min(5, planet.radius * scale)) + 6);
        if (dist <= hitRadius) {
          this.setWaypoint('planet', planet.position.x, planet.position.y, planet.id);
          return;
        }
      }
    }

    // Otherwise place a fixed waypoint at the clicked world position
    this.setWaypoint('fixed', worldX, worldY);
  }

  private setWaypoint(type: 'fixed' | 'planet', worldX: number, worldY: number, planetId?: string) {
    // Replaces any existing waypoint
    this.waypoint = { type, worldX, worldY, planetId };
  }

  private updateWaypointVisuals() {
    if (!this.waypoint) {
      // Only clear once after the waypoint disappears
      if (this.waypointWasDrawn) {
        this.waypointMarkerGraphics.clear();
        this.waypointEdgeGraphics.clear();
        this.waypointWasDrawn = false;
      }
      return;
    }

    this.waypointMarkerGraphics.clear();
    this.waypointEdgeGraphics.clear();
    this.waypointWasDrawn = true;

    // Resolve the current world position of the waypoint
    let wx = this.waypoint.worldX;
    let wy = this.waypoint.worldY;

    if (this.waypoint.type === 'planet' && this.waypoint.planetId) {
      const planet = this.starSystem.systemData?.planets?.find(p => p.id === this.waypoint!.planetId);
      if (!planet) {
        // Planet gone — clear waypoint
        this.waypoint = null;
        return;
      }
      wx = planet.position.x;
      wy = planet.position.y;
      // Keep cached position in sync (used by minimap drawing)
      this.waypoint.worldX = wx;
      this.waypoint.worldY = wy;
    }

    // Clear waypoint when the ship reaches it
    if (Math.hypot(this.playerShip.x - wx, this.playerShip.y - wy) <= this.waypointClearRadius) {
      this.waypoint = null;
      return;
    }

    const pulse = 0.65 + 0.35 * Math.sin(Date.now() * 0.004);

    // ── World-space marker at the waypoint location ───────────────────────
    const gw = this.waypointMarkerGraphics;
    const outerR = 22;
    const innerR = 15;

    gw.lineStyle(2, 0xFFAA00, pulse);
    gw.strokeCircle(wx, wy, outerR);

    gw.lineStyle(1, 0xFFAA00, 0.75);
    gw.lineBetween(wx - outerR - 10, wy, wx - innerR, wy);
    gw.lineBetween(wx + innerR,      wy, wx + outerR + 10, wy);
    gw.lineBetween(wx, wy - outerR - 10, wx, wy - innerR);
    gw.lineBetween(wx, wy + innerR,      wx, wy + outerR + 10);

    gw.fillStyle(0xFFAA00, pulse);
    gw.fillCircle(wx, wy, 3);

    // ── Screen-edge indicator (only when waypoint is off-screen) ──────────
    const cam = this.cameras.main;
    const screenW = cam.width;
    const screenH = cam.height;

    // World → screen (zoom = 1 in this scene)
    const screenX = (wx - cam.scrollX) * cam.zoom;
    const screenY = (wy - cam.scrollY) * cam.zoom;

    // If visible, the world marker is enough — no edge arrow needed
    if (screenX >= 0 && screenX <= screenW && screenY >= 0 && screenY <= screenH) return;

    // Direction from screen centre to waypoint screen position
    const cx = screenW / 2;
    const cy = screenH / 2;
    const dx = screenX - cx;
    const dy = screenY - cy;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    if (absX < 0.5 && absY < 0.5) return;

    // Clamp direction vector to the inset rectangle (margin from each edge)
    const margin = 36;
    const halfW = cx - margin;
    const halfH = cy - margin;
    const tScale = Math.min(
      absX > 0 ? halfW / absX : Infinity,
      absY > 0 ? halfH / absY : Infinity,
    );

    const arrowX = cx + dx * tScale;
    const arrowY = cy + dy * tScale;
    const angle = Math.atan2(dy, dx);
    const arrowSize = 11;

    const ge = this.waypointEdgeGraphics;
    // Dark backing disc
    ge.fillStyle(0x000000, 0.55);
    ge.fillCircle(arrowX, arrowY, arrowSize + 6);
    ge.lineStyle(1, 0xFFAA00, pulse * 0.65);
    ge.strokeCircle(arrowX, arrowY, arrowSize + 6);
    // Arrow triangle pointing toward the waypoint
    ge.fillStyle(0xFFAA00, pulse);
    ge.fillTriangle(
      arrowX + Math.cos(angle) * arrowSize,
      arrowY + Math.sin(angle) * arrowSize,
      arrowX + Math.cos(angle + (Math.PI * 2) / 3) * (arrowSize * 0.7),
      arrowY + Math.sin(angle + (Math.PI * 2) / 3) * (arrowSize * 0.7),
      arrowX + Math.cos(angle - (Math.PI * 2) / 3) * (arrowSize * 0.7),
      arrowY + Math.sin(angle - (Math.PI * 2) / 3) * (arrowSize * 0.7),
    );
  }

  // ── End waypoint system ────────────────────────────────────────────────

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
      case 'red-dwarf': return 160; // Doubled from 80
      case 'yellow-star': return 200; // Doubled from 100
      case 'blue-giant': return 280; // Doubled from 140
      case 'white-dwarf': return 120; // Doubled from 60
      default: return 200;
    }
  }
  
  private createWeaponsShieldsUI(yPosition: number) {
    const tabWidth = 32;
    const tabHeight = 130;
    const redAlertHeight = 35;
    const spacing = 5;

    // Weapons Tab: just below the Red Alert button on the left edge
    const weaponsY = yPosition + redAlertHeight + spacing;
    this.weaponsAccordion = this.createAccordion(
      0,
      weaponsY,
      tabWidth,
      tabHeight,
      'WEAPONS',
      () => this.toggleWeaponsAccordion()
    );

    // Shields Tab: just below the Weapons tab
    const shieldsY = weaponsY + tabHeight + spacing;
    this.shieldsAccordion = this.createAccordion(
      0,
      shieldsY,
      tabWidth,
      tabHeight,
      'SHIELDS',
      () => this.toggleShieldsAccordion()
    );

    // Create weapon slots content
    this.createWeaponSlotsContent();

    // Create shield diagram content
    this.createShieldDiagramContent();
  }
  
  private createAccordion(
    x: number,
    y: number,
    width: number,
    height: number,
    title: string,
    onClick: () => void
  ): { bg: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text; content: Phaser.GameObjects.Container; expanded: boolean; hitZone: Phaser.GameObjects.Zone } {
    const bg = this.add.graphics();
    bg.setScrollFactor(0);
    bg.setDepth(1000);

    // Side tab: narrow vertical strip pinned to left edge
    const hitZone = this.add.zone(x + width / 2, y + height / 2, width, height);
    hitZone.setScrollFactor(0);
    hitZone.setInteractive({ useHandCursor: true });
    hitZone.setDepth(999);

    const text = this.add.text(x + width / 2, y + height / 2, title, {
      fontSize: '14px',
      color: '#666666',
      fontFamily: 'Courier New',
    });
    text.setOrigin(0.5);
    text.setScrollFactor(0);
    text.setDepth(1001);
    text.setAngle(-90); // Rotate 90° counter-clockwise for left-side tab

    // Content panel: to the right of the tab strip, starts hidden
    const contentWidth = 240;
    const content = this.add.container(x + width, y);
    content.setScrollFactor(0);
    content.setDepth(1001);
    content.setVisible(false);

    // Dark background panel behind the content
    const contentBg = this.add.graphics();
    contentBg.fillStyle(0x111111, 0.95);
    contentBg.lineStyle(1, 0x333333, 1);
    contentBg.fillRect(0, 0, contentWidth, height);
    contentBg.strokeRect(0, 0, contentWidth, height);
    content.add(contentBg);

    // Store position metadata for background redraws and slide animation
    (text as any).accordionX = x;
    (text as any).accordionY = y;
    (text as any).accordionWidth = width;
    (text as any).accordionHeight = height;
    (text as any).contentWidth = contentWidth;
    (hitZone as any).accordionText = text;

    hitZone.on('pointerdown', onClick);

    hitZone.on('pointerover', () => {
      text.setStyle({ color: '#AAAAAA' });
    });

    hitZone.on('pointerout', () => {
      if (title === 'WEAPONS') {
        const color = this.weaponsAccordion?.expanded ? '#00FF00' : '#666666';
        text.setStyle({ color });
      } else if (title === 'SHIELDS') {
        const color = this.shieldsAccordion?.expanded ? '#00FFFF' : '#666666';
        text.setStyle({ color });
      }
    });

    this.drawAccordionBackground(bg, x, y, width, height, false);

    return { bg, text, content, expanded: false, hitZone };
  }
  
  private drawAccordionBackground(graphics: Phaser.GameObjects.Graphics, x: number, y: number, width: number, height: number, active: boolean) {
    graphics.clear();
    
    if (active) {
      graphics.fillStyle(0x003300, 0.9);
      graphics.lineStyle(2, 0x00FF00, 1);
    } else {
      graphics.fillStyle(0x222222, 0.9);
      graphics.lineStyle(2, 0x444444, 1);
    }
    
    graphics.fillRect(x, y, width, height);
    graphics.strokeRect(x, y, width, height);
  }
  
  private toggleWeaponsAccordion() {
    this.weaponsAccordion.expanded = !this.weaponsAccordion.expanded;

    const tabWidth = (this.weaponsAccordion.text as any).accordionWidth;
    const contentWidth = (this.weaponsAccordion.text as any).contentWidth ?? 240;

    if (this.weaponsAccordion.expanded) {
      // Activate weapons
      this.playerShip.toggleWeapons();
      this.weaponsAccordion.text.setStyle({ color: '#00FF00' });
      this.drawAccordionBackground(
        this.weaponsAccordion.bg,
        (this.weaponsAccordion.text as any).accordionX,
        (this.weaponsAccordion.text as any).accordionY,
        (this.weaponsAccordion.text as any).accordionWidth,
        (this.weaponsAccordion.text as any).accordionHeight,
        true
      );
      // Slide content panel in from the left edge
      this.tweens.killTweensOf(this.weaponsAccordion.content);
      this.weaponsAccordion.content.setX(tabWidth - contentWidth);
      this.weaponsAccordion.content.setVisible(true);
      this.tweens.add({
        targets: this.weaponsAccordion.content,
        x: tabWidth,
        duration: 200,
        ease: 'Power2.Out',
      });
    } else {
      // Deactivate weapons
      if (this.playerShip.weaponsActive) {
        this.playerShip.toggleWeapons();
      }
      this.weaponsAccordion.text.setStyle({ color: '#666666' });
      this.drawAccordionBackground(
        this.weaponsAccordion.bg,
        (this.weaponsAccordion.text as any).accordionX,
        (this.weaponsAccordion.text as any).accordionY,
        (this.weaponsAccordion.text as any).accordionWidth,
        (this.weaponsAccordion.text as any).accordionHeight,
        false
      );
      // Slide content panel back out to the left
      this.tweens.killTweensOf(this.weaponsAccordion.content);
      this.tweens.add({
        targets: this.weaponsAccordion.content,
        x: tabWidth - contentWidth,
        duration: 200,
        ease: 'Power2.In',
        onComplete: () => { this.weaponsAccordion.content.setVisible(false); },
      });
    }
  }
  
  private toggleShieldsAccordion() {
    this.shieldsAccordion.expanded = !this.shieldsAccordion.expanded;

    const tabWidth = (this.shieldsAccordion.text as any).accordionWidth;
    const contentWidth = (this.shieldsAccordion.text as any).contentWidth ?? 240;

    if (this.shieldsAccordion.expanded) {
      // Activate shields
      this.playerShip.toggleShields();
      this.shieldsAccordion.text.setStyle({ color: '#00FFFF' });
      this.drawAccordionBackground(
        this.shieldsAccordion.bg,
        (this.shieldsAccordion.text as any).accordionX,
        (this.shieldsAccordion.text as any).accordionY,
        (this.shieldsAccordion.text as any).accordionWidth,
        (this.shieldsAccordion.text as any).accordionHeight,
        true
      );
      // HexShield ambient ring now provides the "shields up" visual cue —
      // driven by playerShip.shieldsActive in PlayerShip.update().
      // Slide content panel in from the left edge
      this.tweens.killTweensOf(this.shieldsAccordion.content);
      this.shieldsAccordion.content.setX(tabWidth - contentWidth);
      this.shieldsAccordion.content.setVisible(true);
      this.tweens.add({
        targets: this.shieldsAccordion.content,
        x: tabWidth,
        duration: 200,
        ease: 'Power2.Out',
      });
    } else {
      // Deactivate shields
      if (this.playerShip.shieldsActive) {
        this.playerShip.toggleShields();
      }
      this.shieldsAccordion.text.setStyle({ color: '#666666' });
      this.drawAccordionBackground(
        this.shieldsAccordion.bg,
        (this.shieldsAccordion.text as any).accordionX,
        (this.shieldsAccordion.text as any).accordionY,
        (this.shieldsAccordion.text as any).accordionWidth,
        (this.shieldsAccordion.text as any).accordionHeight,
        false
      );
      // Slide content panel back out to the left
      this.tweens.killTweensOf(this.shieldsAccordion.content);
      this.tweens.add({
        targets: this.shieldsAccordion.content,
        x: tabWidth - contentWidth,
        duration: 200,
        ease: 'Power2.In',
        onComplete: () => { this.shieldsAccordion.content.setVisible(false); },
      });
    }
  }
  
  private createWeaponSlotsContent() {
    const slotSize = 70;
    const spacing = 5;
    const startX = 10;
    const startY = 10;

    // Reset slot tracking arrays
    this.weaponSlotBgs = [];
    this.weaponAmmoTexts = [null, null, null];

    for (let i = 0; i < 3; i++) {
      const slotX = startX + i * (slotSize + spacing);
      const isActive = i === this.playerShip.activeWeaponSlot;
      const borderColor = isActive ? 0x00FF00 : 0x444444;

      // Slot background — stored so we can update border on slot switch
      const slotBg = this.add.graphics();
      slotBg.fillStyle(0x111111, 1);
      slotBg.lineStyle(2, borderColor, 1);
      slotBg.fillRect(slotX, startY, slotSize, slotSize + 15);
      slotBg.strokeRect(slotX, startY, slotSize, slotSize + 15);
      this.weaponsAccordion.content.add(slotBg);
      this.weaponSlotBgs[i] = slotBg;

      // Number key label in top-left corner of slot
      const keyLabel = this.add.text(slotX + 4, startY + 3, String(i + 1), {
        fontSize: '9px',
        color: '#888888',
        fontFamily: 'Courier New',
      });
      this.weaponsAccordion.content.add(keyLabel);

      const weapon = this.playerShip.weaponSlots[i]?.weapon;
      if (weapon) {
        if (weapon.type === 'phaser') {
          // Phaser icon: red circle
          const icon = this.add.graphics();
          icon.fillStyle(0xFF0000, 1);
          icon.fillCircle(slotX + slotSize / 2, startY + 26, 12);
          this.weaponsAccordion.content.add(icon);

          const nameText = this.add.text(slotX + slotSize / 2, startY + 45, 'PHASER', {
            fontSize: '10px',
            color: '#FFFFFF',
            fontFamily: 'Courier New',
          });
          nameText.setOrigin(0.5);
          this.weaponsAccordion.content.add(nameText);
        } else if (weapon.type === 'torpedo') {
          // Torpedo icon: cyan capsule shape
          const icon = this.add.graphics();
          icon.fillStyle(0x00FFFF, 0.9);
          icon.fillRoundedRect(slotX + slotSize / 2 - 5, startY + 14, 10, 22, 4);
          icon.fillStyle(0xFF6600, 0.8);
          icon.fillCircle(slotX + slotSize / 2, startY + 36, 4);
          this.weaponsAccordion.content.add(icon);

          const nameText = this.add.text(slotX + slotSize / 2, startY + 45, 'TORPEDO', {
            fontSize: '9px',
            color: '#00FFFF',
            fontFamily: 'Courier New',
          });
          nameText.setOrigin(0.5);
          this.weaponsAccordion.content.add(nameText);

          // Ammo count (updated each frame)
          const ammoCount = this.playerShip.getTorpedoCount();
          const ammoText = this.add.text(slotX + slotSize / 2, startY + 57, `${ammoCount}/${TORPEDO_MAX_STACK}`, {
            fontSize: '9px',
            color: ammoCount > 0 ? '#AAFFAA' : '#FF4444',
            fontFamily: 'Courier New',
          });
          ammoText.setOrigin(0.5);
          this.weaponsAccordion.content.add(ammoText);
          this.weaponAmmoTexts[i] = ammoText;
        }

        // Recharge bar background
        const rechargeBarBg = this.add.graphics();
        rechargeBarBg.fillStyle(0x000000, 1);
        rechargeBarBg.fillRect(slotX + 5, startY + slotSize + 2, slotSize - 10, 8);
        this.weaponsAccordion.content.add(rechargeBarBg);

        // Recharge bar (updated in update loop via weaponIndex tag)
        const rechargeBar = this.add.graphics();
        (rechargeBar as any).weaponIndex = i;
        (rechargeBar as any).barX = slotX + 5;
        (rechargeBar as any).barY = startY + slotSize + 2;
        (rechargeBar as any).barWidth = slotSize - 10;
        this.weaponsAccordion.content.add(rechargeBar);
      }
    }
  }

  /** Redraw weapon slot borders to reflect the currently active slot. Also refreshes torpedo ammo text. */
  private updateWeaponSlotHighlight() {
    const slotSize = 70;
    const spacing = 5;
    const startX = 10;
    const startY = 10;

    for (let i = 0; i < this.weaponSlotBgs.length; i++) {
      const bg = this.weaponSlotBgs[i];
      if (!bg) continue;
      const slotX = startX + i * (slotSize + spacing);
      const isActive = i === this.playerShip.activeWeaponSlot;
      bg.clear();
      bg.fillStyle(0x111111, 1);
      bg.lineStyle(2, isActive ? 0x00FF00 : 0x444444, 1);
      bg.fillRect(slotX, startY, slotSize, slotSize + 15);
      bg.strokeRect(slotX, startY, slotSize, slotSize + 15);
    }

    // Update torpedo ammo text
    const ammoText = this.weaponAmmoTexts[1];
    if (ammoText) {
      const count = this.playerShip.getTorpedoCount();
      ammoText.setText(`${count}/${TORPEDO_MAX_STACK}`);
      ammoText.setStyle({ color: count > 0 ? '#AAFFAA' : '#FF4444' });
    }
  }
  
  private createShieldDiagramContent() {
    // Center the diagram within the accordion width (240px)
    const accordionWidth = 240;
    const centerX = accordionWidth / 2; // Center horizontally in accordion
    const centerY = 80;
    const shipRadius = 20;
    const shieldRadius = 35;
    
    // Ship outline
    const shipGraphics = this.add.graphics();
    shipGraphics.lineStyle(2, 0x00FF00, 1);
    shipGraphics.strokeCircle(centerX, centerY, shipRadius);
    this.shieldsAccordion.content.add(shipGraphics);
    
    // Shield zones (will be updated in update loop) — cache the reference
    this.shieldZonesGraphics = this.add.graphics();
    (this.shieldZonesGraphics as any).centerX = centerX;
    (this.shieldZonesGraphics as any).centerY = centerY;
    (this.shieldZonesGraphics as any).shieldRadius = shieldRadius;
    this.shieldsAccordion.content.add(this.shieldZonesGraphics);
  }
  
  // Legacy cyan shield bubble removed — HexShield now handles both the
  // "shields powered" ambient ring and the hit ripple on player and NPC ships.

  private updateReticle(): void {
    // Lazy-create persistent objects (avoids per-frame alloc)
    if (!this.reticleGraphics) {
      this.reticleGraphics = this.add.graphics();
      this.reticleGraphics.setDepth(95);
    }
    if (!this.reticleDistText) {
      this.reticleDistText = this.add.text(0, 0, '', {
        fontSize: '13px',
        color: '#00FF00',
        fontFamily: 'Courier New',
        stroke: '#001400',
        strokeThickness: 4,
      });
      this.reticleDistText.setOrigin(0.5, 0.5);
      this.reticleDistText.setDepth(96);
    }

    // Nothing to draw if autopilot is on or mouse isn't captured
    if (this.playerShip.isAutopilotEnabled || !this.mouseControlActive) {
      if (this.reticleWasDrawn) {
        this.reticleGraphics.clear();
        this.reticleDistText.setVisible(false);
        this.reticleWasDrawn = false;
      }
      return;
    }

    this.reticleGraphics.clear();
    this.reticleDistText.setVisible(false);
    this.reticleWasDrawn = true;

    const pointer = this.input.activePointer;
    // Derive world position from SCREEN coords each frame so the reticle tracks
    // correctly even when the ship moves and the mouse hasn't physically moved.
    const worldPt = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
    const px = worldPt.x;
    const py = worldPt.y;

    // ── Weapons-active: simple red crosshair at cursor ────────────────────────
    if (this.playerShip.weaponsActive) {
      const arm = 14, gap = 5;
      this.reticleGraphics.lineStyle(2, 0xFF2020, 0.9);
      this.reticleGraphics.lineBetween(px - arm, py, px - gap, py);
      this.reticleGraphics.lineBetween(px + gap, py, px + arm, py);
      this.reticleGraphics.lineBetween(px, py - arm, px, py - gap);
      this.reticleGraphics.lineBetween(px, py + gap, px, py + arm);
      this.reticleGraphics.strokeCircle(px, py, gap + 1);
      return;
    }

    // ── Manual mode: green cursor at pointer ─────────────────────────────────
    this.reticleGraphics.lineStyle(2, 0x00FF00, 0.85);
    this.reticleGraphics.strokeCircle(px, py, 9);
    const gap = 4, tick = 7;
    this.reticleGraphics.lineBetween(px,           py - 9 - gap, px,           py - 9 - gap - tick);
    this.reticleGraphics.lineBetween(px,           py + 9 + gap, px,           py + 9 + gap + tick);
    this.reticleGraphics.lineBetween(px - 9 - gap, py,           px - 9 - gap - tick, py);
    this.reticleGraphics.lineBetween(px + 9 + gap, py,           px + 9 + gap + tick, py);
  }

  private updateWeaponRangeVisualization() {
    // Lazy-create once and reuse — clear each frame instead of destroy/recreate
    if (!this.weaponRangeGraphics) {
      this.weaponRangeGraphics = this.add.graphics();
      this.weaponRangeGraphics.setDepth(50);
    }

    if (!this.playerShip.weaponsActive) {
      // Only clear if we actually drew something last frame
      if (this.weaponRangeWasDrawn) {
        this.weaponRangeGraphics.clear();
        this.weaponRangeWasDrawn = false;
      }
      return;
    }
    this.weaponRangeGraphics.clear();
    this.weaponRangeWasDrawn = true;

    const shipRotation = this.playerShip.rotation;

    if (this.playerShip.activeWeaponSlot === 1) {
      // ── Torpedo side arcs (left and right, 60° each, cyan) ──────────────────
      this.weaponRangeGraphics.lineStyle(2, 0xFF0033, 1.0);
      this.weaponRangeGraphics.fillStyle(0xFF0033, 0.22);

      const halfArc = (60 * Math.PI / 180) / 2;
      // ship forward = shipRotation - π/2
      // left perpendicular  = forward - π/2 = shipRotation - π
      // right perpendicular = forward + π/2 = shipRotation
      const sideArcCenters = [
        shipRotation - Math.PI, // left
        shipRotation,            // right
      ];

      for (const center of sideArcCenters) {
        this.weaponRangeGraphics.beginPath();
        this.weaponRangeGraphics.moveTo(this.playerShip.x, this.playerShip.y);
        this.weaponRangeGraphics.arc(
          this.playerShip.x,
          this.playerShip.y,
          this.torpedoRange,
          center - halfArc,
          center + halfArc,
          false
        );
        this.weaponRangeGraphics.closePath();
        this.weaponRangeGraphics.fillPath();
        this.weaponRangeGraphics.strokePath();
      }
    } else {
      // ── Phaser arcs (front 60° + back 20°, red) ─────────────────────────────
      // Elastic arc offset — front arc drifts up to ±15° toward the mouse cursor.
      const pointer  = this.input.activePointer;
      const worldPt  = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const mdx = worldPt.x - this.playerShip.x;
      const mdy = worldPt.y - this.playerShip.y;
      const mouseAngle = Math.atan2(mdx, -mdy);
      let arcDiff = mouseAngle - shipRotation;
      while (arcDiff >  Math.PI) arcDiff -= Math.PI * 2;
      while (arcDiff < -Math.PI) arcDiff += Math.PI * 2;
      const MAX_ARC_OFFSET = 15 * Math.PI / 180;
      const arcOffset = Phaser.Math.Clamp(arcDiff, -MAX_ARC_OFFSET, MAX_ARC_OFFSET);

      // Front weapon range (60 degrees)
      this.weaponRangeGraphics.lineStyle(2, 0xFF0033, 1.0);
      this.weaponRangeGraphics.fillStyle(0xFF0033, 0.22);

      const frontStartAngle = shipRotation - Math.PI / 2 - (60 * Math.PI / 180) / 2 + arcOffset;
      const frontEndAngle   = shipRotation - Math.PI / 2 + (60 * Math.PI / 180) / 2 + arcOffset;

      this.weaponRangeGraphics.beginPath();
      this.weaponRangeGraphics.moveTo(this.playerShip.x, this.playerShip.y);
      this.weaponRangeGraphics.arc(
        this.playerShip.x,
        this.playerShip.y,
        this.weaponRange,
        frontStartAngle,
        frontEndAngle,
        false
      );
      this.weaponRangeGraphics.closePath();
      this.weaponRangeGraphics.fillPath();
      this.weaponRangeGraphics.strokePath();

      // Back weapon range (20 degrees)
      const backStartAngle = shipRotation + Math.PI / 2 - (20 * Math.PI / 180) / 2;
      const backEndAngle   = shipRotation + Math.PI / 2 + (20 * Math.PI / 180) / 2;

      this.weaponRangeGraphics.beginPath();
      this.weaponRangeGraphics.moveTo(this.playerShip.x, this.playerShip.y);
      this.weaponRangeGraphics.arc(
        this.playerShip.x,
        this.playerShip.y,
        this.weaponRange,
        backStartAngle,
        backEndAngle,
        false
      );
      this.weaponRangeGraphics.closePath();
      this.weaponRangeGraphics.fillPath();
      this.weaponRangeGraphics.strokePath();
    }
  }
  
  private handleWeapons(delta: number) {
    // Number key weapon slot switching (works even when weapons inactive, so player can pre-select)
    if (Phaser.Input.Keyboard.JustDown(this.key1)) {
      const prev = this.playerShip.activeWeaponSlot;
      this.playerShip.setActiveWeaponSlot(0);
      if (prev !== 0 && this.weaponsAccordion.expanded) this.updateWeaponSlotHighlight();
    } else if (Phaser.Input.Keyboard.JustDown(this.key2)) {
      const prev = this.playerShip.activeWeaponSlot;
      this.playerShip.setActiveWeaponSlot(1);
      if (prev !== 1 && this.weaponsAccordion.expanded) this.updateWeaponSlotHighlight();
    } else if (Phaser.Input.Keyboard.JustDown(this.key3)) {
      const prev = this.playerShip.activeWeaponSlot;
      this.playerShip.setActiveWeaponSlot(2);
      if (prev !== 2 && this.weaponsAccordion.expanded) this.updateWeaponSlotHighlight();
    }

    // Always update live torpedoes regardless of weapon state
    this.updateTorpedoes(delta);

    if (!this.playerShip.weaponsActive) {
      // Clean up weapon beam if weapons are deactivated
      if (this.weaponBeamGraphics) {
        this.weaponBeamGraphics.destroy();
        this.weaponBeamGraphics = null;
      }
      return;
    }

    // Spacebar fires torpedo when slot 1 is active
    if (this.playerShip.activeWeaponSlot === 1 && Phaser.Input.Keyboard.JustDown(this.spaceKey)) {
      this.tryFireTorpedo();
    }

    // Update weapon slots UI (recharge bars)
    if (this.weaponsAccordion.expanded) {
      this.weaponsAccordion.content.each((child: any) => {
        if (child.weaponIndex !== undefined) {
          const weapon = this.playerShip.weaponSlots[child.weaponIndex]?.weapon;
          if (weapon) {
            child.clear();
            const progress = weapon.currentRecharge / weapon.rechargeDuration;
            child.fillStyle(0x00FF00, 1);
            child.fillRect(child.barX, child.barY, child.barWidth * progress, 8);
          }
        }
      });
      // Keep torpedo ammo count fresh
      this.updateWeaponSlotHighlight();
    }
    
    // Update weapon firing
    const stillFiring = this.playerShip.updateWeaponFiring(delta);
    
    if (stillFiring && this.playerShip.weaponTarget) {
      const target = this.playerShip.weaponTarget;

      // Cancel beam immediately if the target has cloaked
      if (target instanceof NPCShip && target.isCloaked) {
        const weapon = this.playerShip.weaponSlots[this.playerShip.activeWeaponSlot]?.weapon;
        if (weapon) weapon.currentRecharge = 0;
        this.playerShip.weaponTarget = null;
        if (this.weaponBeamGraphics) {
          this.weaponBeamGraphics.destroy();
          this.weaponBeamGraphics = null;
        }
      } else {
        // Check if target is still in range
        let targetX: number, targetY: number;
        if (target instanceof NPCShip) {
          targetX = target.x;
          targetY = target.y;
        } else {
          targetX = target.position.x;
          targetY = target.position.y;
        }

        const dx = targetX - this.playerShip.x;
        const dy = targetY - this.playerShip.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        // Cancel firing if out of range
        if (distance > this.weaponRange) {
          // Force stop firing by completing the volley
          const weapon = this.playerShip.weaponSlots[0]?.weapon;
          if (weapon) {
            weapon.currentRecharge = 0; // Start recharge immediately
          }
          this.playerShip.weaponTarget = null;

          if (this.weaponBeamGraphics) {
            this.weaponBeamGraphics.destroy();
            this.weaponBeamGraphics = null;
          }
        } else {
          // Still in range - draw beam and apply damage
          this.drawWeaponBeam(target);

          // Apply damage
          const damage = this.playerShip.getWeaponDamageThisFrame(delta);
          if (damage > 0) {
            // Handle NPC target
            if (target instanceof NPCShip) {
              // Pass player position so the NPC's HexShield ripples on hit.
              target.takeDamage(damage, this.playerShip.x, this.playerShip.y);

              // NPC's onDestroyed will handle removal via event
              if (target.hull <= 0) {
                this.playerShip.weaponTarget = null;
              }
            }
            // Handle asteroid target
            else if (target.health !== undefined) {
              target.health -= damage;
              target.health = Math.max(0, target.health);

              if (target.health === 0) {
                this.createAsteroidExplosion(target);
                this.destroyAsteroid(target);
                this.playerShip.weaponTarget = null;
              }
            }
          }
        }
      }
    } else {
      // Not firing — firing is triggered by left-click (see setupInput)
      // Clean up beam graphics
      if (this.weaponBeamGraphics) {
        this.weaponBeamGraphics.destroy();
        this.weaponBeamGraphics = null;
      }
    }
  }
  
  // ── Torpedo System ────────────────────────────────────────────────────────

  /** Find the closest NPC within the left or right 60° torpedo arc. */
  private findTorpedoTargetInRange(): NPCShip | null {
    const shipRotation = this.playerShip.rotation;
    const shipForward = shipRotation - Math.PI / 2;
    const leftCenter  = shipForward - Math.PI / 2; // perpendicular left
    const rightCenter = shipForward + Math.PI / 2; // perpendicular right
    const halfArc = Math.PI / 6; // 30° = 60° total per side

    let closest: NPCShip | null = null;
    let closestDist = this.torpedoRange;

    for (const npc of this.npcShips) {
      if (npc.hull <= 0) continue;
      if (npc.isCloaked) continue; // Torpedoes cannot lock on to cloaked ships
      const dx = npc.x - this.playerShip.x;
      const dy = npc.y - this.playerShip.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > this.torpedoRange) continue;

      const angleToNPC = Math.atan2(dy, dx);

      for (const center of [leftCenter, rightCenter]) {
        let diff = angleToNPC - center;
        while (diff >  Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        if (Math.abs(diff) <= halfArc && dist < closestDist) {
          closest = npc;
          closestDist = dist;
        }
      }
    }
    return closest;
  }

  /** Attempt to fire one torpedo if recharged, ammo available, and a target is in arc. */
  private tryFireTorpedo() {
    if (this.playerShip.getTorpedoCount() <= 0) {
      this.showNotification('No torpedoes!');
      return;
    }
    const torpedoWeapon = this.playerShip.weaponSlots[1]?.weapon;
    if (!torpedoWeapon || torpedoWeapon.currentRecharge < torpedoWeapon.rechargeDuration) return;

    const target = this.findTorpedoTargetInRange();
    if (!target) return; // no valid target in side arcs

    this.fireTorpedo(target);
  }

  /**
   * Launch a homing missile at the given NPC target. Uses the new HomingMissile
   * weapon class for visuals + physics; scene listens for the 'detonate' event
   * to apply AOE damage (which also handles the friendly-fire standing penalty).
   */
  private fireTorpedo(target: NPCShip) {
    if (!this.playerShip.consumeTorpedo()) return;

    // Reset torpedo launcher recharge
    const torpedoWeapon = this.playerShip.weaponSlots[1]?.weapon;
    if (torpedoWeapon) torpedoWeapon.currentRecharge = 0;

    const missile: any = this.playerShip.spawnHomingMissile(target);
    if (missile && missile.events) {
      missile.events.once('detonate', (payload: { x: number; y: number; radius: number }) => {
        this.applyTorpedoExplosion(payload.x, payload.y, payload.radius, this.torpedoDamage);
      });
    }

    // Refresh ammo display
    if (this.weaponsAccordion.expanded) this.updateWeaponSlotHighlight();
  }

  /**
   * Apply AOE damage + friendly-fire reputation penalty at the explosion site.
   * Used by HomingMissile detonations launched by the player.
   */
  private applyTorpedoExplosion(ex: number, ey: number, _radius: number, _peakDamage: number) {
    const factionManager = FactionManager.getInstance();
    for (const npc of this.npcShips) {
      if (npc.hull <= 0) continue;
      const ddx = npc.x - ex;
      const ddy = npc.y - ey;
      const dist = Math.sqrt(ddx * ddx + ddy * ddy);
      if (dist > this.torpedoAOERadius) continue;

      const wasFriendly = !factionManager.willAttackOnSight(npc.factionId);
      // Preserve legacy balance: full damage at centre, fall-off is not used
      npc.takeDamage(this.torpedoDamage, ex, ey);

      if (wasFriendly) {
        factionManager.adjustRelationship(npc.factionId, -5);
        npc.provoke();
        const factionName = factionManager.getFaction(npc.factionId)?.name ?? npc.factionId;
        this.showNotification(`Friendly fire! ${factionName} reputation decreased.`);
      }
    }
    this.cameras.main.shake(150, 0.005);
  }

  /**
   * Legacy torpedo update hook — kept as a no-op so existing call sites
   * (in the weapon update loop) don't break. All missile movement + hit
   * detection now lives in HomingMissile.update() via PlayerShip.
   */
  private updateTorpedoes(_delta: number) {
    // Intentionally empty — HomingMissiles update themselves via PlayerShip.
  }

  private findTargetInWeaponRange(): Asteroid | NPCShip | null {
    const shipRotation = this.playerShip.rotation;
    let closestTarget: Asteroid | NPCShip | null = null;
    let closestDistance = this.weaponRange;
    
    // Check NPCs first (priority targets)
    for (const npc of this.npcShips) {
      if (npc.isCloaked) continue; // Cannot manually target a cloaked ship
      const dx = npc.x - this.playerShip.x;
      const dy = npc.y - this.playerShip.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance > this.weaponRange) continue;
      
      // Calculate angle to NPC
      let angleToTarget = Math.atan2(dy, dx);
      
      // Calculate ship's forward direction
      const shipForward = shipRotation - Math.PI / 2;
      
      // Normalize angles to -PI to PI
      let angleDiff = angleToTarget - shipForward;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      
      // Check if in front weapon range (60 degrees = 30 degrees each side)
      if (Math.abs(angleDiff) <= (60 * Math.PI / 180) / 2 && distance < closestDistance) {
        closestTarget = npc;
        closestDistance = distance;
      }
      
      // Check if in back weapon range (20 degrees = 10 degrees each side)
      const backDiff = Math.abs(angleDiff) - Math.PI;
      if (Math.abs(backDiff) <= (20 * Math.PI / 180) / 2 && distance < closestDistance) {
        closestTarget = npc;
        closestDistance = distance;
      }
    }
    
    // If no NPC found, check asteroids
    if (!closestTarget) {
      for (const asteroid of this.asteroidsData) {
        const dx = asteroid.position.x - this.playerShip.x;
        const dy = asteroid.position.y - this.playerShip.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        
        if (distance > this.weaponRange) continue;
        
        // Calculate angle to asteroid
        let angleToAsteroid = Math.atan2(dy, dx);
        
        // Calculate ship's forward direction
        const shipForward = shipRotation - Math.PI / 2;
        
        // Normalize angles to -PI to PI
        let angleDiff = angleToAsteroid - shipForward;
        while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
        while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
        
        // Check if in front weapon range (60 degrees = 30 degrees each side)
        if (Math.abs(angleDiff) <= (60 * Math.PI / 180) / 2 && distance < closestDistance) {
          closestTarget = asteroid;
          closestDistance = distance;
        }
        
        // Check if in back weapon range (20 degrees = 10 degrees each side)
        const backDiff = Math.abs(angleDiff) - Math.PI;
        if (Math.abs(backDiff) <= (20 * Math.PI / 180) / 2 && distance < closestDistance) {
          closestTarget = asteroid;
          closestDistance = distance;
        }
      }
    }
    
    return closestTarget;
  }
  
  private drawWeaponBeam(target: Asteroid | NPCShip) {
    // Reuse the graphics object; clear previous frame's drawing instead of
    // destroy+create each frame, which avoids per-frame GPU buffer churn.
    // The red beam itself is now rendered by PhaserWeapon; this method only
    // draws the target's shield/hull bars.
    if (this.weaponBeamGraphics) {
      this.weaponBeamGraphics.clear();
    } else {
      this.weaponBeamGraphics = this.add.graphics();
      this.weaponBeamGraphics.setDepth(100);
    }

    // Determine target position
    let targetX: number, targetY: number, targetRadius: number;
    let health: number, maxHealth: number;
    let shields: number = 0, maxShields: number = 0;
    let isNPC = false;
    
    if (target instanceof NPCShip) {
      targetX = target.x;
      targetY = target.y;
      targetRadius = 24; // Ship size
      health = target.hull;
      shields = target.shields;
      // Use actual max values based on faction stats
      maxShields = 3 * ((target.faction.shipStats?.shields || 5));
      maxHealth = 1.5 * ((target.faction.shipStats?.shields || 5));
      isNPC = true;
    } else {
      targetX = target.position.x;
      targetY = target.position.y;
      targetRadius = target.radius;
      health = target.health;
      maxHealth = target.maxHealth;
    }

    // Draw health bars above target
    const barWidth = 50;
    const barHeight = 6;
    const barSpacing = 2;
    const barX = targetX - barWidth / 2;
    let currentY = targetY - targetRadius - 25;
    
    // Draw shield bar if NPC
    if (isNPC && maxShields > 0) {
      // Shield bar background
      this.weaponBeamGraphics.fillStyle(0x000000, 0.7);
      this.weaponBeamGraphics.fillRect(barX, currentY, barWidth, barHeight);
      
      // Shield bar fill (blue/cyan)
      const shieldPercent = shields / maxShields;
      this.weaponBeamGraphics.fillStyle(shieldPercent > 0.3 ? 0x00FFFF : 0x0088FF, 1);
      this.weaponBeamGraphics.fillRect(barX, currentY, barWidth * shieldPercent, barHeight);
      
      // Shield bar border
      this.weaponBeamGraphics.lineStyle(1, 0xFFFFFF, 1);
      this.weaponBeamGraphics.strokeRect(barX, currentY, barWidth, barHeight);
      
      currentY += barHeight + barSpacing;
    }
    
    // Draw hull/health bar
    this.weaponBeamGraphics.fillStyle(0x000000, 0.7);
    this.weaponBeamGraphics.fillRect(barX, currentY, barWidth, barHeight);
    
    const healthPercent = health / maxHealth;
    this.weaponBeamGraphics.fillStyle(healthPercent > 0.3 ? 0x00FF00 : 0xFF0000, 1);
    this.weaponBeamGraphics.fillRect(barX, currentY, barWidth * healthPercent, barHeight);
    
    this.weaponBeamGraphics.lineStyle(1, 0xFFFFFF, 1);
    this.weaponBeamGraphics.strokeRect(barX, currentY, barWidth, barHeight);
  }
  
  private updateShieldVisualization() {
    if (!this.shieldsAccordion?.expanded || !this.shieldZonesGraphics) return;

    // Rate-limit to every 3 frames (~20 fps) — the 35px diagram needs no higher update rate
    if (++this.shieldVizFrameSkip < 3) return;
    this.shieldVizFrameSkip = 0;

    const g = this.shieldZonesGraphics as any;
    g.clear();

    const zones = this.playerShip.shieldDamageZones;
    const angleStep = (Math.PI * 2) / zones.length;

    for (let i = 0; i < zones.length; i++) {
      const zone = zones[i];
      const startAngle = zone.angle - angleStep / 2;
      const endAngle   = zone.angle + angleStep / 2;

      let color = 0x00FFFF;
      let alpha = 0.5;
      if (zone.damage > 66) {
        color = 0xFF0000; alpha = 0.9;
      } else if (zone.damage > 33) {
        color = 0xFFFF00; alpha = 0.7;
      } else if (zone.damage > 0) {
        color = 0x88FFFF; alpha = 0.6;
      }

      g.fillStyle(color, alpha);
      g.lineStyle(2, color, 1);
      g.beginPath();
      g.moveTo(g.centerX, g.centerY);
      g.arc(g.centerX, g.centerY, g.shieldRadius, startAngle, endAngle, false);
      g.closePath();
      g.fillPath();
      g.strokePath();
    }
  }
  
  private attemptWarp() {
    const warpCheck = this.playerShip.canWarp();
    
    if (warpCheck.canWarp) {
      this.returnToGalaxyMap();
    } else {
      // Show warning message
      this.showWarpWarning(warpCheck.reason || 'Cannot warp');
    }
  }
  
  private showWarpWarning(message: string) {
    if (this.warpWarningText) {
      this.warpWarningText.destroy();
    }
    
    this.warpWarningText = this.add.text(
      this.cameras.main.width / 2,
      this.cameras.main.height / 2,
      `⚠️ ${message}`,
      {
        fontSize: '24px',
        color: '#FF0000',
        fontFamily: 'Courier New',
        backgroundColor: '#000000',
        padding: { x: 20, y: 10 },
      }
    );
    this.warpWarningText.setOrigin(0.5);
    this.warpWarningText.setScrollFactor(0);
    this.warpWarningText.setDepth(2000);
    
    // Fade out after 2 seconds
    this.time.delayedCall(2000, () => {
      if (this.warpWarningText) {
        this.warpWarningText.destroy();
        this.warpWarningText = null;
      }
    });
  }
  
  private updateWarpWarning() {
    // Warning is handled by showWarpWarning and auto-fades
  }
  
  private handlePlayerDeath() {
    console.log('🎮 GAME OVER');

    // Restore cursor so game-over UI is accessible
    this.disableMouseControl();

    // Create massive explosion for player
    this.createPlayerExplosion();
    
    // Show game over screen after short delay
    this.time.delayedCall(1500, () => {
      this.showGameOverScreen();
    });
  }
  
  private createPlayerExplosion() {
    const explosionX = this.playerShip.x;
    const explosionY = this.playerShip.y;
    
    // Create multiple explosion waves
    for (let wave = 0; wave < 3; wave++) {
      this.time.delayedCall(wave * 200, () => {
        const explosionGraphics = this.add.graphics();
        explosionGraphics.fillStyle(0xFF8800, 1);
        explosionGraphics.fillCircle(2, 2, 2);
        explosionGraphics.generateTexture(`player-explosion-${wave}`, 4, 4);
        explosionGraphics.destroy();
        
        try {
          const explosion = this.add.particles(explosionX, explosionY, `player-explosion-${wave}`, {
            speed: { min: 150 + wave * 50, max: 300 + wave * 100 },
            angle: { min: 0, max: 360 },
            scale: { start: 2.5, end: 0 },
            alpha: { start: 1, end: 0 },
            lifespan: 1500,
            quantity: 40,
            emitting: false,
            tint: [0xFF0000, 0xFF8800, 0xFFFF00],
          });
          
          explosion.explode();
          
          this.time.delayedCall(2000, () => {
            explosion.destroy();
          });
        } catch (e) {
          console.warn('Could not create player explosion:', e);
        }
      });
    }
    
    // Hide player ship
    this.playerShip.setVisible(false);
  }
  
  private showGameOverScreen() {
    // Create dark overlay
    const overlay = this.add.graphics();
    overlay.fillStyle(0x000000, 0.8);
    overlay.fillRect(0, 0, this.cameras.main.width, this.cameras.main.height);
    overlay.setScrollFactor(0);
    overlay.setDepth(2000);
    
    // Create container
    this.gameOverContainer = this.add.container(0, 0);
    this.gameOverContainer.setDepth(2001);
    this.gameOverContainer.setScrollFactor(0);
    
    // Add overlay to container
    this.gameOverContainer.add(overlay);
    
    // Game Over text
    const gameOverText = this.add.text(
      this.cameras.main.width / 2,
      this.cameras.main.height / 2 - 100,
      'GAME OVER',
      {
        fontSize: '72px',
        color: '#FF0000',
        fontFamily: 'Courier New',
        fontStyle: 'bold',
      }
    );
    gameOverText.setOrigin(0.5);
    this.gameOverContainer.add(gameOverText);
    
    // Subtitle
    const subtitleText = this.add.text(
      this.cameras.main.width / 2,
      this.cameras.main.height / 2 - 20,
      'Your ship has been destroyed',
      {
        fontSize: '24px',
        color: '#FFFFFF',
        fontFamily: 'Courier New',
      }
    );
    subtitleText.setOrigin(0.5);
    this.gameOverContainer.add(subtitleText);
    
    // New Game button
    const buttonBg = this.add.graphics();
    buttonBg.fillStyle(0x333333, 1);
    buttonBg.lineStyle(2, 0xFF0000, 1);
    buttonBg.fillRoundedRect(
      this.cameras.main.width / 2 - 150,
      this.cameras.main.height / 2 + 50,
      300,
      60,
      10
    );
    buttonBg.strokeRoundedRect(
      this.cameras.main.width / 2 - 150,
      this.cameras.main.height / 2 + 50,
      300,
      60,
      10
    );
    this.gameOverContainer.add(buttonBg);
    
    const buttonText = this.add.text(
      this.cameras.main.width / 2,
      this.cameras.main.height / 2 + 80,
      'START NEW GAME',
      {
        fontSize: '24px',
        color: '#FFFFFF',
        fontFamily: 'Courier New',
      }
    );
    buttonText.setOrigin(0.5);
    buttonText.setInteractive({ useHandCursor: true });
    this.gameOverContainer.add(buttonText);
    
    // Button hover effects
    buttonText.on('pointerover', () => {
      buttonText.setStyle({ color: '#FF0000' });
    });
    
    buttonText.on('pointerout', () => {
      buttonText.setStyle({ color: '#FFFFFF' });
    });
    
    // Button click - restart game
    buttonText.on('pointerdown', () => {
      this.restartGame();
    });
    
    // Also make the button zone interactive
    const buttonZone = this.add.zone(
      this.cameras.main.width / 2,
      this.cameras.main.height / 2 + 80,
      300,
      60
    );
    buttonZone.setInteractive({ useHandCursor: true });
    buttonZone.on('pointerdown', () => {
      this.restartGame();
    });
    this.gameOverContainer.add(buttonZone);
  }
  
  private restartGame() {
    console.log('🔄 Restarting game...');
    
    // Clear registry data
    this.registry.set('playerInventory', undefined);
    this.registry.set('playerHull', undefined);
    this.registry.set('playerShields', undefined);
    this.registry.set('playerFuel', undefined);
    
    // Stop all events
    this.events.removeAllListeners();
    
    // Destroy game over container
    if (this.gameOverContainer) {
      this.gameOverContainer.destroy(true);
      this.gameOverContainer = null;
    }
    
    // Stop current scene and start galaxy map
    this.scene.stop('StarSystemScene');
    this.scene.start('GalaxyMapScene');
  }
  
  private createRedAlertButton() {
    const redAlertWidth = 120;
    const redAlertHeight = 35;
    const spacing = 5;

    // Horizontal button stacked just above the Weapons tab
    const weaponsY = (this.weaponsAccordion.text as any).accordionY;
    const redAlertX = 0;
    const redAlertY = weaponsY - redAlertHeight - spacing;

    const bg = this.add.graphics();
    bg.setScrollFactor(0);
    bg.setDepth(1000);

    const hitZone = this.add.zone(redAlertX + redAlertWidth / 2, redAlertY + redAlertHeight / 2, redAlertWidth, redAlertHeight);
    hitZone.setScrollFactor(0);
    hitZone.setInteractive({ useHandCursor: true });
    hitZone.setDepth(999);

    const text = this.add.text(redAlertX + redAlertWidth / 2, redAlertY + redAlertHeight / 2, 'RED ALERT', {
      fontSize: '14px',
      color: '#666666',
      fontFamily: 'Courier New',
    });
    text.setOrigin(0.5);
    text.setScrollFactor(0);
    text.setDepth(1001);

    // Store position for drawing
    (text as any).buttonX = redAlertX;
    (text as any).buttonY = redAlertY;
    (text as any).buttonWidth = redAlertWidth;
    (text as any).buttonHeight = redAlertHeight;

    // Click handler
    hitZone.on('pointerdown', () => {
      this.toggleRedAlert();
    });

    hitZone.on('pointerover', () => {
      text.setStyle({ color: '#AAAAAA' });
    });

    hitZone.on('pointerout', () => {
      const isActive = this.playerShip.weaponsActive && this.playerShip.shieldsActive;
      text.setStyle({ color: isActive ? '#FF0000' : '#666666' });
    });

    this.drawRedAlertBackground(bg, redAlertX, redAlertY, redAlertWidth, redAlertHeight, false);

    this.redAlertButton = { bg, text, hitZone };
  }
  
  private drawRedAlertBackground(graphics: Phaser.GameObjects.Graphics, x: number, y: number, width: number, height: number, active: boolean) {
    graphics.clear();
    
    if (active) {
      graphics.fillStyle(0x330000, 0.9);
      graphics.lineStyle(2, 0xFF0000, 1);
    } else {
      graphics.fillStyle(0x222222, 0.9);
      graphics.lineStyle(2, 0x444444, 1);
    }
    
    graphics.fillRect(x, y, width, height);
    graphics.strokeRect(x, y, width, height);
  }
  
  private toggleRedAlert() {
    const bothActive = this.playerShip.weaponsActive && this.playerShip.shieldsActive;

    if (bothActive) {
      // Turn both off
      if (this.playerShip.weaponsActive) {
        this.playerShip.toggleWeapons();
        this.weaponsAccordion.expanded = false;
        this.weaponsAccordion.text.setStyle({ color: '#666666' });
        this.drawAccordionBackground(
          this.weaponsAccordion.bg,
          (this.weaponsAccordion.text as any).accordionX,
          (this.weaponsAccordion.text as any).accordionY,
          (this.weaponsAccordion.text as any).accordionWidth,
          (this.weaponsAccordion.text as any).accordionHeight,
          false
        );
        const wTabWidth = (this.weaponsAccordion.text as any).accordionWidth;
        const wContentWidth = (this.weaponsAccordion.text as any).contentWidth ?? 240;
        this.tweens.killTweensOf(this.weaponsAccordion.content);
        this.tweens.add({
          targets: this.weaponsAccordion.content,
          x: wTabWidth - wContentWidth,
          duration: 200,
          ease: 'Power2.In',
          onComplete: () => { this.weaponsAccordion.content.setVisible(false); },
        });
      }

      if (this.playerShip.shieldsActive) {
        this.playerShip.toggleShields();
        this.shieldsAccordion.expanded = false;
        this.shieldsAccordion.text.setStyle({ color: '#666666' });
        this.drawAccordionBackground(
          this.shieldsAccordion.bg,
          (this.shieldsAccordion.text as any).accordionX,
          (this.shieldsAccordion.text as any).accordionY,
          (this.shieldsAccordion.text as any).accordionWidth,
          (this.shieldsAccordion.text as any).accordionHeight,
          false
        );
        const sTabWidth = (this.shieldsAccordion.text as any).accordionWidth;
        const sContentWidth = (this.shieldsAccordion.text as any).contentWidth ?? 240;
        this.tweens.killTweensOf(this.shieldsAccordion.content);
        this.tweens.add({
          targets: this.shieldsAccordion.content,
          x: sTabWidth - sContentWidth,
          duration: 200,
          ease: 'Power2.In',
          onComplete: () => { this.shieldsAccordion.content.setVisible(false); },
        });
      }
    } else {
      // Turn both on
      if (!this.playerShip.weaponsActive) {
        this.playerShip.toggleWeapons();
        this.weaponsAccordion.expanded = true;
        this.weaponsAccordion.text.setStyle({ color: '#00FF00' });
        this.drawAccordionBackground(
          this.weaponsAccordion.bg,
          (this.weaponsAccordion.text as any).accordionX,
          (this.weaponsAccordion.text as any).accordionY,
          (this.weaponsAccordion.text as any).accordionWidth,
          (this.weaponsAccordion.text as any).accordionHeight,
          true
        );
        const wTabWidth = (this.weaponsAccordion.text as any).accordionWidth;
        const wContentWidth = (this.weaponsAccordion.text as any).contentWidth ?? 240;
        this.tweens.killTweensOf(this.weaponsAccordion.content);
        this.weaponsAccordion.content.setX(wTabWidth - wContentWidth);
        this.weaponsAccordion.content.setVisible(true);
        this.tweens.add({
          targets: this.weaponsAccordion.content,
          x: wTabWidth,
          duration: 200,
          ease: 'Power2.Out',
        });
      }

      if (!this.playerShip.shieldsActive) {
        this.playerShip.toggleShields();
        this.shieldsAccordion.expanded = true;
        this.shieldsAccordion.text.setStyle({ color: '#00FFFF' });
        this.drawAccordionBackground(
          this.shieldsAccordion.bg,
          (this.shieldsAccordion.text as any).accordionX,
          (this.shieldsAccordion.text as any).accordionY,
          (this.shieldsAccordion.text as any).accordionWidth,
          (this.shieldsAccordion.text as any).accordionHeight,
          true
        );
        const sTabWidth = (this.shieldsAccordion.text as any).accordionWidth;
        const sContentWidth = (this.shieldsAccordion.text as any).contentWidth ?? 240;
        this.tweens.killTweensOf(this.shieldsAccordion.content);
        this.shieldsAccordion.content.setX(sTabWidth - sContentWidth);
        this.shieldsAccordion.content.setVisible(true);
        this.tweens.add({
          targets: this.shieldsAccordion.content,
          x: sTabWidth,
          duration: 200,
          ease: 'Power2.Out',
        });

        // HexShield ambient ring handles the "shields up" visual.
      }
    }
  }
  
  private updateRedAlertButton() {
    if (!this.redAlertButton) return;
    
    const bothActive = this.playerShip.weaponsActive && this.playerShip.shieldsActive;
    
    if (bothActive) {
      this.redAlertButton.text.setStyle({ color: '#FF0000' });
      this.drawRedAlertBackground(
        this.redAlertButton.bg,
        (this.redAlertButton.text as any).buttonX,
        (this.redAlertButton.text as any).buttonY,
        (this.redAlertButton.text as any).buttonWidth,
        (this.redAlertButton.text as any).buttonHeight,
        true
      );
    } else {
      this.redAlertButton.text.setStyle({ color: '#666666' });
      this.drawRedAlertBackground(
        this.redAlertButton.bg,
        (this.redAlertButton.text as any).buttonX,
        (this.redAlertButton.text as any).buttonY,
        (this.redAlertButton.text as any).buttonWidth,
        (this.redAlertButton.text as any).buttonHeight,
        false
      );
    }
  }
  
  private checkAsteroidRespawns(currentTime: number) {
    // Check if any asteroids are ready to respawn
    for (let i = this.destroyedAsteroids.length - 1; i >= 0; i--) {
      const entry = this.destroyedAsteroids[i];
      
      if (currentTime >= entry.respawnTime) {
        // Respawn the asteroid at a random location
        this.respawnAsteroid(entry.asteroid);
        
        // Remove from destroyed list
        this.destroyedAsteroids.splice(i, 1);
      }
    }
  }
  
  private respawnAsteroid(originalAsteroid: Asteroid) {
    // Generate new random position
    const distance = Math.random() * 2000 + 500; // 500-2500 units from star
    const angle = Math.random() * Math.PI * 2;
    
    const newAsteroid: Asteroid = {
      id: originalAsteroid.id + '-respawn-' + Date.now(),
      position: {
        x: Math.cos(angle) * distance,
        y: Math.sin(angle) * distance,
      },
      radius: originalAsteroid.radius,
      resourceType: originalAsteroid.resourceType,
      resourceAmount: originalAsteroid.resourceAmount,
      health: originalAsteroid.maxHealth,
      maxHealth: originalAsteroid.maxHealth,
    };
    
    // Add to data
    this.asteroidsData.push(newAsteroid);
    
    // Add to system data
    if (this.starSystem.systemData?.asteroids) {
      this.starSystem.systemData.asteroids.push(newAsteroid);
    }
    
    // Draw the asteroid sprite
    this.asteroids.push(this.createAsteroidImage(newAsteroid));
    
    console.log(`♻️ Asteroid respawned at (${newAsteroid.position.x.toFixed(0)}, ${newAsteroid.position.y.toFixed(0)})`);

    // Update system info
    this.updateSystemInfoDisplay();
  }

  // ─── Shipwreck methods ────────────────────────────────────────────────────

  private initShipwrecks() {
    for (const wreck of this.shipwrecksData) {
      if (!wreck.looted) {
        this.drawShipwreckGraphic(wreck);
      }
    }
  }

  private drawShipwreckGraphic(wreck: Shipwreck): Phaser.GameObjects.Graphics {
    const g = this.add.graphics();
    const cx = wreck.position.x;
    const cy = wreck.position.y;
    const rot = wreck.rotation;

    // Helper: rotate a point around (cx, cy)
    const rx = (px: number, py: number) => {
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      return { x: cx + cos * px - sin * py, y: cy + sin * px + cos * py };
    };

    // Faint glow
    g.fillStyle(0x4488AA, 0.07);
    g.fillCircle(cx, cy, 50);

    // Main hull — elongated irregular hexagon, dark steel-blue-gray
    g.fillStyle(0x445566, 1);
    g.lineStyle(1, 0x667788, 0.9);
    const hullPts = [
      rx(-26,  -8), rx(-18, -12), rx( 10, -10),
      rx( 26,  -4), rx( 20,  10), rx(-14,  12), rx(-26,   4),
    ];
    g.beginPath();
    g.moveTo(hullPts[0].x, hullPts[0].y);
    for (let i = 1; i < hullPts.length; i++) g.lineTo(hullPts[i].x, hullPts[i].y);
    g.closePath();
    g.fillPath();
    g.strokePath();

    // Fractured break line across the middle
    g.lineStyle(2, 0x223344, 1);
    const b0 = rx(-2, -13); const b1 = rx( 3, -4);
    const b2 = rx(-1,   5); const b3 = rx( 4,  13);
    g.beginPath();
    g.moveTo(b0.x, b0.y);
    g.lineTo(b1.x, b1.y);
    g.lineTo(b2.x, b2.y);
    g.lineTo(b3.x, b3.y);
    g.strokePath();

    // Engine pod (rear section, darker)
    g.fillStyle(0x334455, 1);
    g.lineStyle(1, 0x556677, 0.8);
    const podPts = [
      rx(-28,  -5), rx(-18,  -7), rx(-16,   7), rx(-26,   6),
    ];
    g.beginPath();
    g.moveTo(podPts[0].x, podPts[0].y);
    for (let i = 1; i < podPts.length; i++) g.lineTo(podPts[i].x, podPts[i].y);
    g.closePath();
    g.fillPath();
    g.strokePath();

    // Damage/burn splotches (amber-orange)
    g.fillStyle(0xCC7733, 0.45);
    const s0 = rx( 8,  -3); g.fillCircle(s0.x, s0.y, 5);
    const s1 = rx(-8,   6); g.fillCircle(s1.x, s1.y, 4);
    const s2 = rx(16,   3); g.fillCircle(s2.x, s2.y, 3);

    // Cockpit remnant (dim circle near front)
    g.fillStyle(0x223344, 0.9);
    g.lineStyle(1, 0x445566, 0.7);
    const cp = rx(16, -2);
    g.fillCircle(cp.x, cp.y, 5);
    g.strokeCircle(cp.x, cp.y, 5);

    g.setDepth(30);
    this.shipwreckGraphicsMap.set(wreck.id, g);
    return g;
  }

  private handleSalvage(delta: number) {
    if (this.eKey.isDown) {
      if (!this.salvageTarget) {
        this.salvageTarget = this.findNearestShipwreck();
        if (this.salvageTarget) {
          this.salvageDuration = 4000 + Math.random() * 2000;
          this.salvageProgress = 0;
        }
      }

      if (this.salvageTarget) {
        const distance = Phaser.Math.Distance.Between(
          this.playerShip.x, this.playerShip.y,
          this.salvageTarget.position.x, this.salvageTarget.position.y
        );

        if (distance <= this.salvageRange) {
          this.salvageProgress += delta;
          this.drawSalvageBeam(this.salvageTarget);

          if (this.salvageProgress >= this.salvageDuration) {
            this.completeSalvage(this.salvageTarget);
          }
        } else {
          this.cancelSalvage();
        }
      }
    } else {
      if (this.salvageTarget) {
        this.cancelSalvage();
      }
    }
  }

  private findNearestShipwreck(): Shipwreck | null {
    let nearest: Shipwreck | null = null;
    let nearestDistance = this.salvageRange;

    for (const wreck of this.shipwrecksData) {
      if (wreck.looted) continue;
      const distance = Phaser.Math.Distance.Between(
        this.playerShip.x, this.playerShip.y,
        wreck.position.x, wreck.position.y
      );
      if (distance <= nearestDistance) {
        nearest = wreck;
        nearestDistance = distance;
      }
    }

    return nearest;
  }

  private drawSalvageBeam(wreck: Shipwreck) {
    if (this.salvageBeam) {
      this.salvageBeam.destroy();
    }

    this.salvageBeam = this.add.graphics();
    this.salvageBeam.setDepth(50);

    const progress = Math.min(1, this.salvageProgress / this.salvageDuration);
    const beamAlpha = 0.5 + 0.5 * Math.sin(Date.now() * 0.008);

    // Amber beam
    this.salvageBeam.lineStyle(3, 0xFF8800, beamAlpha);
    this.salvageBeam.lineBetween(
      this.playerShip.x, this.playerShip.y,
      wreck.position.x, wreck.position.y
    );

    // Progress bar above wreck
    const barWidth = 60;
    const barHeight = 8;
    const barX = wreck.position.x - barWidth / 2;
    const barY = wreck.position.y - 40;

    this.salvageBeam.fillStyle(0x000000, 0.7);
    this.salvageBeam.fillRect(barX, barY, barWidth, barHeight);

    this.salvageBeam.fillStyle(0xFF8800, 1);
    this.salvageBeam.fillRect(barX, barY, barWidth * progress, barHeight);

    this.salvageBeam.lineStyle(1, 0xFFFFFF, 1);
    this.salvageBeam.strokeRect(barX, barY, barWidth, barHeight);
  }

  private completeSalvage(wreck: Shipwreck) {
    // Loot is pre-rolled at generation time; re-roll on respawn via DropSystem
    for (const item of wreck.loot) {
      const success = this.playerShip.addToInventory(item.type, item.quantity);
      if (success) {
        const title = ITEM_INFO[item.type as ItemId]?.title ?? item.type;
        console.log(`🔧 Salvaged ${item.quantity}x ${title}!`);
      } else {
        console.log('⚠️ Cargo bay full — could not store ' + item.type);
      }
    }

    wreck.looted = true;

    // Remove from active list; move to looted list so it fades out when off-screen
    const idx = this.shipwrecksData.indexOf(wreck);
    if (idx !== -1) this.shipwrecksData.splice(idx, 1);
    this.lootedShipwrecks.push(wreck);

    if (this.salvageBeam) {
      this.salvageBeam.destroy();
      this.salvageBeam = null;
    }
    this.salvageTarget = null;
    this.salvageProgress = 0;
    this.salvageDuration = 0;

    const lootSummary = wreck.loot
      .map(l => `${l.quantity}x ${ITEM_INFO[l.type as ItemId]?.title ?? l.type}`)
      .join(', ');
    this.showNotification(`🔧 Salvaged: ${lootSummary}`);
    console.log(`🚀 Shipwreck ${wreck.id} fully salvaged.`);
  }

  private cancelSalvage() {
    if (this.salvageBeam) {
      this.salvageBeam.destroy();
      this.salvageBeam = null;
    }
    this.salvageTarget = null;
    this.salvageProgress = 0;
    this.salvageDuration = 0;
  }

  private checkLootedShipwreckDespawns() {
    const cam = this.cameras.main;
    const buffer = 100;
    const left   = cam.worldView.x - buffer;
    const right  = cam.worldView.x + cam.worldView.width + buffer;
    const top    = cam.worldView.y - buffer;
    const bottom = cam.worldView.y + cam.worldView.height + buffer;

    for (let i = this.lootedShipwrecks.length - 1; i >= 0; i--) {
      const wreck = this.lootedShipwrecks[i];
      const wx = wreck.position.x;
      const wy = wreck.position.y;

      const offScreen = wx < left || wx > right || wy < top || wy > bottom;
      if (offScreen) {
        // Destroy graphics
        const g = this.shipwreckGraphicsMap.get(wreck.id);
        if (g) {
          g.destroy();
          this.shipwreckGraphicsMap.delete(wreck.id);
        }

        this.lootedShipwrecks.splice(i, 1);

        // Schedule respawn in 6–10 minutes
        const respawnDelay = 360000 + Math.random() * 240000;
        this.destroyedShipwrecks.push({ wreck, respawnTime: this.time.now + respawnDelay });

        console.log(`💀 Wreck ${wreck.id} despawned — respawning in ${(respawnDelay / 60000).toFixed(1)} min`);
      }
    }
  }

  private checkShipwreckRespawns(currentTime: number) {
    for (let i = this.destroyedShipwrecks.length - 1; i >= 0; i--) {
      const entry = this.destroyedShipwrecks[i];
      if (currentTime >= entry.respawnTime) {
        this.respawnShipwreck(entry.wreck);
        this.destroyedShipwrecks.splice(i, 1);
      }
    }
  }

  private respawnShipwreck(original: Shipwreck) {
    const distance = Math.random() * 4400 + 600;
    const angle = Math.random() * Math.PI * 2;
    const rotation = Math.random() * Math.PI * 2;

    // Re-roll loot
    // Re-roll loot using the full shipwreck drop table
    const drops = DropSystem.rollShipwreckLoot();
    const loot: Array<{ type: ItemType; quantity: number }> = drops.map(d => ({
      type: d.id as ItemType,
      quantity: d.quantity,
    }));

    const newWreck: Shipwreck = {
      id: original.id,
      position: { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance },
      rotation,
      looted: false,
      loot,
    };

    this.shipwrecksData.push(newWreck);
    this.drawShipwreckGraphic(newWreck);

    console.log(`♻️ Shipwreck ${newWreck.id} respawned at (${newWreck.position.x.toFixed(0)}, ${newWreck.position.y.toFixed(0)})`);
  }

  // ── Inventory Context Menu ─────────────────────────────────────────────────

  /**
   * Returns the cargo slot index (0-7) under the given screen-space point,
   * or -1 if no slot is at that position.
   */
  private getCargoSlotAtScreenPoint(px: number, py: number): number {
    const slotSize = 40;
    const padding = 5;
    const columns = 2;
    const startX = 30;
    const startY = this.cargoText.y + 65;

    for (let i = 0; i < 8; i++) {
      const col = i % columns;
      const row = Math.floor(i / columns);
      const x = startX + col * (slotSize + padding);
      const y = startY + row * (slotSize + padding);
      if (px >= x && px <= x + slotSize && py >= y && py <= y + slotSize) {
        return i;
      }
    }
    return -1;
  }

  /**
   * Show the right-click context menu for a cargo slot.
   * Options: Use | Drop | Craft
   */
  private showContextMenu(slotIndex: number, screenX: number, screenY: number) {
    this.closeContextMenu();

    const inventory = this.playerShip.getInventory();
    const slot = inventory[slotIndex];
    if (!slot || !slot.item) return;

    const bgW = 110;
    const btnH = 22;
    const pad = 6;
    const options = ['Use', 'Drop', 'Craft'];
    const totalH = pad + options.length * (btnH + 2) + pad;

    // Clamp so the menu doesn't go off-screen
    const screenW = this.cameras.main.width;
    const screenH = this.cameras.main.height;
    let mx = screenX + 4;
    let my = screenY;
    if (mx + bgW > screenW - 4) mx = screenX - bgW - 4;
    if (my + totalH > screenH - 4) my = screenH - totalH - 4;

    const bg = this.add.graphics();
    bg.setScrollFactor(0);
    bg.setDepth(1200);
    bg.fillStyle(0x111122, 0.96);
    bg.fillRect(mx, my, bgW, totalH);
    bg.lineStyle(1, 0x4466AA, 1);
    bg.strokeRect(mx, my, bgW, totalH);

    const buttons: Phaser.GameObjects.Text[] = [];

    options.forEach((label, i) => {
      const btnY = my + pad + i * (btnH + 2);
      const btn = this.add.text(mx + pad, btnY, label, {
        fontSize: '13px',
        color: '#DDDDFF',
        fontFamily: 'Courier New',
        fixedWidth: bgW - pad * 2,
        backgroundColor: undefined,
      });
      btn.setScrollFactor(0);
      btn.setDepth(1201);
      btn.setInteractive({ useHandCursor: true });

      btn.on('pointerover', () => btn.setStyle({ color: '#FFFFFF', backgroundColor: '#2244AA' }));
      btn.on('pointerout',  () => btn.setStyle({ color: '#DDDDFF', backgroundColor: undefined }));
      btn.on('pointerdown', () => {
        // Craft opens a standaloneSubmenu — set flag so the scene-level
        // pointerdown handler doesn't immediately close it.
        if (label === 'Craft') this.menuClickHandledThisFrame = true;
        this.closeContextMenu();
        if (label === 'Use')   this.handleUseItem(slotIndex);
        if (label === 'Drop')  this.openDropOverlay(slotIndex);
        if (label === 'Craft') this.handleCraftMenu(slotIndex, mx + bgW + 2, my);
      });

      buttons.push(btn);
    });

    this.contextMenu = { bg, buttons, slotIndex, craftSubmenu: null };
  }

  /** Dismiss the context menu and any open craft submenu. */
  private closeContextMenu() {
    this.standaloneSubmenuRect = null;
    if (this.standaloneSubmenu) {
      this.standaloneSubmenu.bg.destroy();
      for (const btn of this.standaloneSubmenu.buttons) btn.destroy();
      this.standaloneSubmenu = null;
    }
    if (!this.contextMenu) return;
    this.contextMenu.bg.destroy();
    for (const btn of this.contextMenu.buttons) btn.destroy();
    if (this.contextMenu.craftSubmenu) {
      this.contextMenu.craftSubmenu.bg.destroy();
      for (const btn of this.contextMenu.craftSubmenu.buttons) btn.destroy();
    }
    this.contextMenu = null;
  }

  /**
   * "Use" action: consume one unit of the item and apply its effect.
   * TODO: "If multiple, ask how many" — currently uses/drops 1 at a time.
   */
  private handleUseItem(slotIndex: number) {
    const inventory = this.playerShip.getInventory();
    const slot = inventory[slotIndex];
    if (!slot || !slot.item) return;

    const itemId = slot.item.resourceType as ItemId;
    const recipe = CRAFTING_RECIPES.find(r => r.output === itemId);
    const effect = recipe?.effect;

    if (!effect || effect.type === 'ingredient_only') {
      // Resources and ingredient-only items cannot be consumed directly
      const resourceTypes: ItemId[] = ['hydrogen', 'iron', 'copper', 'titanium', 'carbon', 'gold', 'kelesium'];
      if (resourceTypes.includes(itemId)) {
        this.showNotification(`${ITEM_INFO[itemId]?.title} is a raw resource. Use it in crafting.`);
      } else {
        this.showNotification(`${ITEM_INFO[itemId]?.title} is a crafting ingredient.`);
      }
      return;
    }

    // Apply effect
    switch (effect.type) {
      case 'repair_hull': {
        const repairAmt = Math.floor(this.playerShip.getMaxHull() * effect.fraction);
        this.playerShip.hull = Math.min(this.playerShip.getMaxHull(), this.playerShip.hull + repairAmt);
        this.playerShip.removeFromInventory(itemId as ItemType, 1);
        this.showNotification(`🔧 Hull repaired +${repairAmt} HP`);
        break;
      }
      case 'refuel': {
        const refuelAmt = 100 * effect.fraction; // fuel tank is 0-100
        this.playerShip.fuel = Math.min(100, this.playerShip.fuel + refuelAmt);
        this.playerShip.removeFromInventory(itemId as ItemType, 1);
        this.showNotification(`⛽ Fuel +${refuelAmt.toFixed(0)}%`);
        break;
      }
      case 'heal_crew': {
        // Crew system not yet implemented — stub notification
        this.playerShip.removeFromInventory(itemId as ItemType, 1);
        this.showNotification(`💊 Medical supplies used (crew system coming soon)`);
        break;
      }
      case 'upgrade_weapon_range': {
        this.playerShip.weaponRangeMultiplier += effect.amount;
        this.playerShip.removeFromInventory(itemId as ItemType, 1);
        const pct = (this.playerShip.weaponRangeMultiplier * 100).toFixed(0);
        this.showNotification(`🎯 Weapon range → ${pct}% (was boosted +${(effect.amount * 100).toFixed(0)}%)`);
        break;
      }
      case 'upgrade_shield_power': {
        this.playerShip.shieldPowerMultiplier += effect.amount;
        this.playerShip.removeFromInventory(itemId as ItemType, 1);
        const pct = (this.playerShip.shieldPowerMultiplier * 100).toFixed(0);
        this.showNotification(`🛡 Shield power → ${pct}% (boosted +${(effect.amount * 100).toFixed(0)}%)`);
        break;
      }
      case 'upgrade_shield_recharge': {
        this.playerShip.shieldRechargeMultiplier += effect.amount;
        this.playerShip.removeFromInventory(itemId as ItemType, 1);
        const pct = (this.playerShip.shieldRechargeMultiplier * 100).toFixed(0);
        this.showNotification(`⚡ Shield recharge → ${pct}% (boosted +${(effect.amount * 100).toFixed(0)}%)`);
        break;
      }
      case 'extend_warp': {
        if (this.registry.get('warpFuelActive') === true) {
          this.showNotification('⛽ Warp Fuel already active — no stacking allowed');
          break;
        }
        this.playerShip.removeFromInventory(itemId as ItemType, 1);
        this.registry.set('warpFuelActive', true);
        this.showNotification('🚀 Warp Fuel activated — next jump extends to 2 hops');
        break;
      }
    }
  }

  /**
   * "Drop" action: show a centered HTML overlay with a typed quantity input.
   * Uses DOM so it sits outside Phaser's input system and supports keyboard entry.
   */
  private openDropOverlay(slotIndex: number): void {
    document.getElementById('ss-drop-overlay')?.remove();

    const inventory = this.playerShip.getInventory();
    const slot = inventory[slotIndex];
    if (!slot?.item) return;

    const itemId = slot.item.resourceType as ItemId;
    const maxQty = slot.item.quantity;
    const title = ITEM_INFO[itemId]?.title ?? String(itemId);

    // ── backdrop ──────────────────────────────────────────────────────────────
    const backdrop = document.createElement('div');
    backdrop.id = 'ss-drop-overlay';
    Object.assign(backdrop.style, {
      position: 'fixed', inset: '0',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(0,0,0,0.55)',
      zIndex: '9000',
      pointerEvents: 'all',
    });

    // ── panel ─────────────────────────────────────────────────────────────────
    const panel = document.createElement('div');
    Object.assign(panel.style, {
      background: 'rgba(8,14,24,0.97)',
      border: '1px solid rgba(204,68,68,0.85)',
      boxShadow: '0 0 24px rgba(200,60,50,0.15)',
      padding: '20px 22px',
      minWidth: '230px',
      fontFamily: '"Courier New", monospace',
      color: '#7ec8e3',
    });
    panel.innerHTML = `
      <div style="font-size:10px;color:#ff6655;letter-spacing:2px;margin-bottom:8px;text-transform:uppercase;">Drop Cargo</div>
      <div style="font-size:14px;color:#00cfff;margin-bottom:14px;">${title}</div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:14px;">
        <span style="font-size:11px;color:#5a9ab5;flex:1;">Quantity</span>
        <button id="ss-drop-dec" style="width:26px;height:26px;background:rgba(0,30,60,0.8);border:1px solid rgba(0,200,255,0.25);color:#7ec8e3;font-size:16px;cursor:pointer;padding:0;line-height:1;font-family:inherit;">−</button>
        <input id="ss-drop-input" type="text" inputmode="numeric" value="1"
          style="width:50px;height:26px;text-align:center;background:rgba(0,20,50,0.9);border:1px solid rgba(0,200,255,0.3);color:#fff;font-family:inherit;font-size:13px;padding:0 4px;" />
        <button id="ss-drop-inc" style="width:26px;height:26px;background:rgba(0,30,60,0.8);border:1px solid rgba(0,200,255,0.25);color:#7ec8e3;font-size:16px;cursor:pointer;padding:0;line-height:1;font-family:inherit;">+</button>
        <span style="font-size:10px;color:#3a6070;">(max&nbsp;${maxQty})</span>
      </div>
      <div style="display:flex;gap:8px;">
        <button id="ss-drop-confirm" style="flex:1;background:rgba(60,0,0,0.7);border:1px solid rgba(255,100,80,0.5);color:#ff6655;font-family:inherit;font-size:12px;padding:8px;cursor:pointer;">[Drop]</button>
        <button id="ss-drop-cancel" style="flex:1;background:rgba(20,10,0,0.4);border:1px solid rgba(100,60,0,0.4);color:#886644;font-family:inherit;font-size:12px;padding:8px;cursor:pointer;">[Cancel]</button>
      </div>`;

    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);

    const input     = backdrop.querySelector<HTMLInputElement>('#ss-drop-input')!;
    const decBtn    = backdrop.querySelector<HTMLButtonElement>('#ss-drop-dec')!;
    const incBtn    = backdrop.querySelector<HTMLButtonElement>('#ss-drop-inc')!;
    const confirmBtn = backdrop.querySelector<HTMLButtonElement>('#ss-drop-confirm')!;
    const cancelBtn = backdrop.querySelector<HTMLButtonElement>('#ss-drop-cancel')!;

    const clamp  = (v: number) => Math.max(1, Math.min(maxQty, isNaN(v) ? 1 : v));
    const getVal = () => clamp(parseInt(input.value, 10));

    input.addEventListener('blur',    () => { input.value = String(getVal()); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmBtn.click(); if (e.key === 'Escape') cancelBtn.click(); });
    decBtn.addEventListener('click',  () => { input.value = String(clamp(getVal() - 1)); });
    incBtn.addEventListener('click',  () => { input.value = String(clamp(getVal() + 1)); });

    confirmBtn.addEventListener('click', () => {
      const qty = getVal();
      this.playerShip.removeFromInventory(itemId as ItemType, qty);
      this.showNotification(`🗑 Dropped ${qty}× ${title}`);
      backdrop.remove();
    });
    cancelBtn.addEventListener('click', () => backdrop.remove());
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.remove(); });

    input.focus();
    input.select();
  }

  /**
   * "Craft" action: show a submenu listing ALL recipes that use the selected
   * item as an ingredient. Craftable recipes are interactive; unavailable ones
   * are greyed out and show which ingredients are missing. Closes when the
   * player clicks outside the menu.
   */
  private handleCraftMenu(slotIndex: number, mx: number, my: number) {
    const inventory = this.playerShip.getInventory();
    const slot = inventory[slotIndex];
    if (!slot || !slot.item) return;

    const itemId = slot.item.resourceType as ItemId;
    const allRecipes = CraftingSystem.getAllRecipesUsingItem(itemId);

    if (allRecipes.length === 0) {
      this.showNotification(`${ITEM_INFO[itemId]?.title ?? itemId} has no crafting recipes.`);
      return;
    }

    // Each recipe row: output title line + ingredients line (2 text rows)
    const rowH = 36;
    const bgW = 180;
    const pad = 6;
    const totalH = pad + allRecipes.length * rowH + pad;
    const screenH = this.cameras.main.height;
    const screenW = this.cameras.main.width;
    let subX = mx;
    let subY = my;
    if (subX + bgW > screenW - 4) subX = screenW - bgW - 4;
    if (subY + totalH > screenH - 4) subY = screenH - totalH - 4;

    const bg = this.add.graphics();
    bg.setScrollFactor(0);
    bg.setDepth(1202);
    bg.fillStyle(0x080e18, 0.97);
    bg.fillRect(subX, subY, bgW, totalH);
    bg.lineStyle(1, 0x0090cc, 0.8);
    bg.strokeRect(subX, subY, bgW, totalH);

    const buttons: Phaser.GameObjects.Text[] = [];

    allRecipes.forEach((recipe, i) => {
      const outputId  = recipe.output as ItemId;
      const canCraft  = CRAFTING_RECIPES.length > 0 &&
        recipe.ingredients.every(ing => {
          const have = inventory.find(s => s.item?.resourceType === ing.id)?.item?.quantity ?? 0;
          return have >= ing.quantity;
        });
      const outputTitle = ITEM_INFO[outputId]?.title ?? String(recipe.output);
      const rowY = subY + pad + i * rowH;

      // Output title row
      const titleColor = canCraft ? '#00cfff' : '#3a6070';
      const prefix = canCraft ? '▶ ' : '✕ ';
      const titleBtn = this.add.text(subX + pad, rowY, `${prefix}${outputTitle}`, {
        fontSize: '12px',
        color: titleColor,
        fontFamily: 'Courier New',
        fixedWidth: bgW - pad * 2,
      });
      titleBtn.setScrollFactor(0);
      titleBtn.setDepth(1203);

      // Ingredients row
      const ingParts = recipe.ingredients.map(ing => {
        const have = inventory.find(s => s.item?.resourceType === ing.id)?.item?.quantity ?? 0;
        const label = ITEM_INFO[ing.id as ItemId]?.label ?? ing.id;
        return `${label}×${ing.quantity}${have >= ing.quantity ? '' : '!'}`;
      });
      const ingColor = canCraft ? '#446655' : '#3a3a3a';
      const ingBtn = this.add.text(subX + pad, rowY + 16, ingParts.join('  '), {
        fontSize: '10px',
        color: ingColor,
        fontFamily: 'Courier New',
        fixedWidth: bgW - pad * 2,
      });
      ingBtn.setScrollFactor(0);
      ingBtn.setDepth(1203);

      if (canCraft) {
        titleBtn.setInteractive({ useHandCursor: true });
        titleBtn.on('pointerover', () => {
          titleBtn.setStyle({ color: '#ffffff', backgroundColor: '#001e3a' });
          ingBtn.setStyle({ color: '#7ec8e3' });
        });
        titleBtn.on('pointerout', () => {
          titleBtn.setStyle({ color: titleColor, backgroundColor: undefined });
          ingBtn.setStyle({ color: ingColor });
        });
        titleBtn.on('pointerdown', () => {
          this.closeContextMenu();
          this.executeCraft(recipe.output as ItemId);
        });
      }

      buttons.push(titleBtn, ingBtn);
    });

    this.standaloneSubmenuRect = { x: subX, y: subY, w: bgW, h: totalH };
    this.standaloneSubmenu = { bg, buttons };
  }

  /** Execute a crafting recipe and apply its effect if it produces a usable item. */
  private executeCraft(outputId: ItemId) {
    const result = CraftingSystem.craft(
      this.playerShip.getInventory(),
      outputId,
      (id, qty) => this.playerShip.removeFromInventory(id, qty),
      (id, qty) => this.playerShip.addToInventory(id, qty),
    );

    if (!result.success) {
      this.showNotification(`❌ Craft failed: ${result.reason}`);
      return;
    }

    const title = ITEM_INFO[outputId]?.title ?? String(outputId);
    this.showNotification(`⚙️ Crafted 1x ${title}`);
  }

  /**
   * Show a temporary notification text at the top of the screen.
   * Auto-fades after 2.5 seconds.
   */
  private showNotification(message: string) {
    if (this.notificationText) {
      this.notificationText.destroy();
      this.notificationText = null;
    }

    const screenW = this.cameras.main.width;
    const text = this.add.text(screenW / 2, 60, message, {
      fontSize: '14px',
      color: '#FFFFFF',
      fontFamily: 'Courier New',
      backgroundColor: '#000000CC',
      padding: { x: 12, y: 6 },
      align: 'center',
    });
    text.setOrigin(0.5, 0);
    text.setScrollFactor(0);
    text.setDepth(1300);
    text.setAlpha(1);
    this.notificationText = text;

    // Fade out after 2 seconds, destroy after fade
    this.tweens.add({
      targets: text,
      alpha: 0,
      delay: 2000,
      duration: 500,
      onComplete: () => {
        text.destroy();
        if (this.notificationText === text) this.notificationText = null;
      },
    });
  }
}
