# Planet Card Feature — Design & Implementation Reference

## Overview

When the player's ship maintains a **stable orbit around a planet for ~3 seconds**, a full-screen overlay card fades in over the game canvas. The card is the primary hub for all planet-specific interactions: shopping, hiring crew, accepting missions, reading local news, saving progress, and engaging with a featured merchant or expert.

The card is **dismissed automatically** when the player moves their ship away from the planet. No close button is needed.

---

## Visual Style

**Theme:** Holographic sci-fi — translucent dark panels with glowing cyan/blue accents, soft inner glow on containers, subtle animated scan-line or pulse effects where appropriate.

**Palette:**
- Background overlay: `rgba(0, 10, 30, 0.88)`
- Panel backgrounds: `rgba(0, 30, 60, 0.75)` with `1px` border `rgba(0, 200, 255, 0.3)`
- Primary glow / accent: `#00cfff`
- Secondary text: `#7ec8e3`
- Dim/inactive text: `#3a6070`
- Danger / hostile: `#ff4444`
- Success / positive: `#44ff99`
- Font: monospace or a clean sci-fi font (e.g. `Share Tech Mono`, `Orbitron`)

**Animation:**
- Card fade-in: opacity `0 → 1` over `400ms`, with a subtle scale `0.97 → 1.0`
- Card fade-out: triggered when ship leaves orbit, reverse of above
- Panel borders pulse gently at low amplitude (optional CSS keyframe or Phaser tween)

---

## Layout

The card fills the majority of the canvas (e.g. 90% width, 90% height, centered). It is divided into **four zones**:

```
┌──────────────────────────────────────────────────────────┐
│  PLANET NAME & FACTION TAG (header bar)                  │
├────────────┬──────────────────────────┬──────────────────┤
│            │                          │                  │
│  LEFT      │     CENTER VIEW          │  RIGHT           │
│  PANEL     │     SCREEN               │  PANEL           │
│  (Actions) │     (main display area)  │  (Shop)          │
│            │                          │                  │
│            ├──────────────────────────┤                  │
│            │  CREW FOR HIRE (4 slots) │                  │
├────────────┴──────────────────────────┴──────────────────┤
│  FEATURED MERCHANT / EXPERT (full-width footer, optional) │
└──────────────────────────────────────────────────────────┘
```

### Proportions (approximate, relative to card width)
- Left panel: **18%**
- Center panel: **52%**
- Right panel: **30%**

---

## Zone Breakdown

### Header Bar
- Planet name (large, glowing)
- Faction tag badge (e.g. "Controlled by: Velthari Syndicate" or "Desolate — No Faction")
- Planet threat/safety indicator (icon + label: Safe / Contested / Hostile)

---

### Left Panel — Action Buttons

A vertical stack of buttons. Each is a full-width panel button with an icon and label.

#### 1. Save & Rest
- **Default state:** Active. Clicking triggers a save confirmation and brief "crew resting" animation.
- **Disabled state:** If the planet is controlled by a hostile faction toward the player. Button is greyed out with a lock icon and tooltip: *"Your crew is not welcome here."*

#### 2. Missions
- Clicking this populates the **Center View Screen** with a scrollable list of available planet missions (see Mission data schema below).
- Each mission in the list is a clickable row showing: mission title, difficulty indicator, and reward summary.
- Selecting a mission shows full details in the view screen and an "Accept Mission" button.

#### 3. Local News
- Clicking populates the **Center View Screen** with a list of news/gossip articles.
- Each article is a headline + short snippet. Clicking an article expands it in the view screen.
- Articles that reference a map location or mission include an **"[Mark on Map]"** button — clicking this pins the location and adds an entry to the Active Missions log.

#### 4. Active Mission Actions *(conditional)*
- This section only appears if the player has active missions that have a triggered action at this planet.
- Rendered as one or more contextual action buttons, e.g.:
  - *"You notice something suspicious — [Investigate]"*
  - *"Your target was spotted here — [Confront] / [Tail Them]"*
- These are generated dynamically from the active mission state.

---

### Center Panel — View Screen

**Default state:** Displays the planet image (a Phaser render or static art asset keyed to `planet.imageKey`).

**Dynamic states** (triggered by left panel buttons):
- **Missions selected:** Scrollable mission list → mission detail view on selection
- **Local News selected:** Article list → article detail on selection
- **Merchant interaction:** Merchant dialogue / offer details
- **Active Mission Action:** Contextual dialogue, choices, outcome display

The view screen should have a subtle inner glow border and support both text-heavy layouts (news, missions) and image/graphic layouts (planet view, mission art).

#### Crew For Hire (below view screen, within center panel)

A horizontal row of **up to 4 crew member cards**. Each card shows:
- Crew member portrait (icon or sprite)
- Name
- Role (e.g. Engineer, Pilot, Gunner, Medic)
- Key stat preview (e.g. "Piloting: 7")
- Hire cost (coins and/or resources)
- **[Hire]** button → triggers a confirmation modal:
  - Shows full crew member stats
  - Confirms cost
  - **[Confirm Hire]** / **[Cancel]**
  - If player is at max crew (`MAX_CREW_SIZE = 12`), button is disabled with tooltip: *"Crew is full."*

Empty slots render as dim placeholder cards: *"No crew available."*

---

### Right Panel — Shop

Displays **3–6 items for sale**, specific to the planet. Each item is a card with:
- Item icon
- Item name
- Short description
- Price (coins, resources, or a mix — rendered as icon + quantity)
- **[Buy]** button → deducts cost if player can afford it, adds item to inventory

**Fuel** should be present on most planets (weight this heavily in generation logic).

Prices and availability are defined per-planet in data. See planet data note below.

---

### Footer — Featured Merchant / Expert *(0 or 1 per visit)*

A full-width banner panel at the bottom of the card. **May be empty** — if `planet.featuredMerchant` is `null`, this zone is hidden and the layout adjusts upward.

When present, displays:
- Portrait / avatar of the merchant or expert
- Name and title (e.g. *"Darro Feln — Master Hull Engineer"*)
- Short pitch text (1–2 sentences describing their offer)
- Offer details:
  - Service provided (e.g. "Repairs hull to 100%")
  - Cost — can be **coins/resources OR a favor (side-mission)**
- **[Accept Offer]** button
  - If cost is a favor: accepting adds a new mission to the player's active missions and flags it as merchant-linked
  - If cost is items/coins: triggers standard purchase confirmation

---

## Trigger & Dismissal Logic (Phaser)

```js
// Pseudocode — adapt to your existing ship/orbit system

const ORBIT_DWELL_TIME = 3000; // ms before card appears
let orbitTimer = null;
let cardVisible = false;

function onShipEntersOrbit(planet) {
  orbitTimer = setTimeout(() => {
    showPlanetCard(planet);
  }, ORBIT_DWELL_TIME);
}

function onShipLeavesOrbit() {
  clearTimeout(orbitTimer);
  if (cardVisible) {
    hidePlanetCard(); // triggers fade-out tween
  }
}

function showPlanetCard(planet) {
  cardVisible = true;
  // Fade in DOM overlay or Phaser DOM element
  // Populate all zones with planet data
}

function hidePlanetCard() {
  cardVisible = false;
  // Fade out, then remove/hide element
}
```

---

## Data Schemas

### `Mission`

```ts
interface Mission {
  id: string;                        // unique identifier
  title: string;                     // e.g. "The Beast Is Destroying The Settlement"
  description: string;               // full mission briefing text
  shortDescription: string;          // 1-line summary for list view
  type: MissionType;                 // see enum below
  difficulty: 1 | 2 | 3 | 4 | 5;   // affects outcomes and rewards
  status: MissionStatus;
  originPlanetId: string;            // planet where mission was accepted
  
  requirements?: MissionRequirement[]; // items/crew/resources needed to attempt
  reward: MissionReward;
  
  // For crew-commitment missions (e.g. beast fight)
  crewCommitment?: {
    minCrew: number;
    maxCrew: number;
    // Resolution logic hooks — implement separately
    // outcome is determined by committed crew rank/experience + RNG
  };

  // For resource-gathering missions
  gatherRequirements?: {
    resourceId: string;
    quantity: number;
  }[];

  // For missions triggered by a merchant favor
  merchantLinked?: boolean;
  merchantId?: string;               // references FeaturedMerchant.id

  // For missions with planet-specific triggered actions
  planetActions?: {
    [planetId: string]: MissionPlanetAction[];
  };
}

type MissionType =
  | 'resource_gather'    // collect and deliver resources
  | 'crew_combat'        // commit crew to fight
  | 'escort'             // follow/protect across planets
  | 'investigation'      // triggered actions across planets
  | 'craft_and_deliver'  // gather + craft + deliver
  | 'favor'              // merchant-linked side mission
  | 'story';             // narrative mission, custom resolution

type MissionStatus =
  | 'available'
  | 'active'
  | 'completed'
  | 'failed';

interface MissionRequirement {
  type: 'item' | 'resource' | 'crew_rank';
  id?: string;           // item or resource id
  minRank?: number;      // for crew_rank type
  quantity?: number;
}

interface MissionReward {
  coins?: number;
  resources?: { resourceId: string; quantity: number }[];
  items?: string[];          // item ids
  reputationGain?: {
    factionId: string;
    amount: number;          // positive or negative
  }[];
  crewUnlock?: string;       // crew member id made available
}

interface MissionPlanetAction {
  label: string;             // e.g. "Investigate the suspicious cargo"
  actionId: string;          // unique key for resolution logic
  choices?: {
    label: string;           // e.g. "Confront", "Tail Them"
    actionId: string;
  }[];
}
```

---

### `FeaturedMerchant`

```ts
interface FeaturedMerchant {
  id: string;
  name: string;
  title: string;             // e.g. "Master Hull Engineer"
  portraitKey: string;       // Phaser texture key for portrait sprite/image
  pitchText: string;         // 1-2 sentence description of offer

  service: MerchantService;
  cost: MerchantCost;
}

interface MerchantService {
  type: MerchantServiceType;
  description: string;       // human-readable summary
  // Specific effect values — used by the service resolution system
  effect: {
    stat?: string;           // e.g. 'hull', 'sensors', 'maneuverability'
    amount?: number;         // flat boost or repair amount
    percentRepair?: number;  // e.g. 1.0 = full repair
  };
}

type MerchantServiceType =
  | 'hull_repair'
  | 'stat_upgrade'           // sensors, maneuverability, weapons, etc.
  | 'item_trade'             // rare item exchange
  | 'crew_training'          // boosts a crew member's rank
  | 'intel'                  // reveals map location or mission
  | 'custom';                // story-driven, resolved separately

interface MerchantCost {
  type: 'currency' | 'resources' | 'items' | 'favor' | 'mixed';
  coins?: number;
  resources?: { resourceId: string; quantity: number }[];
  items?: string[];          // item ids required
  // If type === 'favor': accepting creates a new Mission
  favorMission?: Mission;
}
```

---

### `CrewMember`

```ts
interface CrewMember {
  id: string;
  name: string;
  role: CrewRole;
  portraitKey: string;       // Phaser texture key

  // Core stats (1–10 scale)
  stats: {
    piloting: number;
    combat: number;
    engineering: number;
    medicine: number;
    navigation: number;
  };

  rank: number;              // 1–5; affects mission outcomes
  experience: number;        // XP points, used to calculate rank-ups
  
  hireCost: HireCost;
  
  // Flavor
  backstory?: string;        // short optional bio shown in hire modal
  trait?: string;            // single personality/special trait, e.g. "Lucky", "Reckless"
}

type CrewRole =
  | 'pilot'
  | 'engineer'
  | 'tactical'
  | 'medic'
  | 'communications'
  | 'soldier'
  | 'scientist';

interface HireCost {
  coins?: number;
  resources?: { resourceId: string; quantity: number }[];
  items?: string[];
}

// Global constant
const MAX_CREW_SIZE = 12;
```

---

## Planet Data Note

Planet shop inventory, available missions, crew for hire, and the featured merchant are **not defined in these schemas** — they live in each planet's own data object (`Planet`). The schemas above define the *shapes* of those values. A full `Planet` schema (including faction, shop items, imageKey, etc.) should be defined in a separate data architecture doc.

For prototyping, each planet object should include:

```ts
{
  id: string;
  name: string;
  imageKey: string;
  factionId: string | null;      // null = desolate
  isSafe: boolean;               // determines if Save & Rest is enabled
  shopItems: ShopItem[];         // 3–6 items, fuel weighted heavily
  availableMissions: Mission[];
  crewForHire: CrewMember[];     // up to 4
  featuredMerchant: FeaturedMerchant | null;
  localNews: NewsArticle[];
}
```

---

## Implementation Notes for Claude Code

1. **Render the card as a Phaser DOM Element** (`scene.add.dom(...)`) or an HTML overlay div managed outside the canvas — either works, but DOM gives easier text layout for the news/mission views.
2. **Fade in/out** using a Phaser tween on the DOM element's alpha, or CSS `transition: opacity 400ms ease`.
3. **Orbit detection** should use a proximity radius check on the ship's position each frame, with a debounce timer before the card triggers.
4. **Left panel buttons** act as tab selectors — only one is active at a time. Active state: bright cyan border + icon glow. Default view (no tab selected) shows the planet image in the center view screen.
5. **The center view screen** is a scrollable container for long content (mission lists, news articles) and a fixed-size display for graphics/dialogue.
6. **Crew hire confirmation modal** should appear above the card (z-index above), fade in independently.
7. **Active Mission Actions** in the left panel should be populated by filtering `activeMissions` for any mission that has a `planetAction` entry matching the current `planet.id`.
8. **Merchant favor missions** — when a player accepts a favor-based merchant offer, call a `MissionManager.addMission(merchant.cost.favorMission)` and mark it as `merchantLinked: true`. The merchant panel should then update to show "Favor Accepted — Complete your mission to claim the reward."
