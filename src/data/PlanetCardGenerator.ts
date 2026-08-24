import {
  Planet,
  PlanetCardData,
  Mission,
  CrewMember,
  FeaturedMerchant,
  NewsArticle,
  MissionType,
  CrewRole,
  MerchantServiceType,
} from '../types/game';
import { MarketSystem } from '../systems/MarketSystem';
import { MarketType } from '../data/EconomyConfig';

// ── Seeded random helpers ─────────────────────────────────────────────────────

function hashStr(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function seededRandom(seed: number): number {
  const x = Math.sin(seed + 1) * 10000;
  return x - Math.floor(x);
}

function seededInt(seed: number, min: number, max: number): number {
  return Math.floor(seededRandom(seed) * (max - min + 1)) + min;
}

function seededPick<T>(seed: number, arr: T[]): T {
  return arr[seededInt(seed, 0, arr.length - 1)];
}

// ── Static content pools ──────────────────────────────────────────────────────

const FACTION_IDS = [
  'bothashans', 'nubians', 'velyth', 'karnathi', 'sythene',
  'kryonids', 'goustaxians', 'okaffi', 'vessians', 'slee', 'human',
];

const FACTION_NAMES: Record<string, string> = {
  bothashans: 'Bothashans',
  nubians:    'Nubians',
  velyth:     'Velyth',
  karnathi:   'Karnathi',
  sythene:    'Sythene',
  kryonids:   'Kryonids',
  goustaxians:'Goustaxians',
  okaffi:     'Okaffi',
  vessians:   'Vessians',
  slee:       'Slee',
  human:      'Humans',
};

// Factions the player starts with a hostile relationship (-ve / aggressive)
const HOSTILE_FACTIONS = new Set(['karnathi', 'sythene', 'kryonids', 'okaffi']);

// ── Mission content ───────────────────────────────────────────────────────────

interface MissionTemplate {
  title: string;
  shortDescription: string;
  description: string;
  type: MissionType;
  difficulty: 1 | 2 | 3 | 4 | 5;
  coinsReward: number;
  planetTypes?: Array<Planet['type']>;
}

const MISSION_TEMPLATES: MissionTemplate[] = [
  {
    title: 'The Beast Is Destroying The Settlement',
    shortDescription: 'Commit your crew to repel a rampaging creature.',
    description:
      'A massive creature descended from the highlands three days ago and has been tearing through the outer settlements. The locals are desperate — they need experienced fighters willing to put their lives on the line. Commit your best crew members to the hunt.',
    type: 'crew_combat',
    difficulty: 3,
    coinsReward: 800,
    planetTypes: ['rocky', 'desert', 'ice'],
  },
  {
    title: 'Emergency Ore Delivery',
    shortDescription: 'Collect and deliver a cargo of raw ore to the refinery.',
    description:
      'The orbital refinery is running dry. They need 50 units of raw ore delivered within the next cycle or production halts completely. The ore fields are marked — this is a straightforward hauling job, but time is short.',
    type: 'resource_gather',
    difficulty: 1,
    coinsReward: 320,
  },
  {
    title: 'Missing Crew Investigation',
    shortDescription: 'Uncover the fate of a lost survey team.',
    description:
      'A survey team went silent six days ago while exploring the far side of this world. Their last transmission mentioned "lights underground." Investigate the area and report back — or bring someone home.',
    type: 'investigation',
    difficulty: 2,
    coinsReward: 550,
  },
  {
    title: 'Retrieve the Stolen Cargo',
    shortDescription: 'A pirate faction seized a shipment — recover it.',
    description:
      'Raiders ambushed a convoy in the outer belt and made off with a shipment of medical supplies destined for the colony. The cargo was tagged. Track it down and bring it back — by any means necessary.',
    type: 'escort',
    difficulty: 3,
    coinsReward: 750,
  },
  {
    title: 'Ice Core Extraction',
    shortDescription: 'Drill and extract deep-ice samples from the polar cap.',
    description:
      'Scientists here want samples from deep beneath the polar ice — cores that could reveal the planet\'s thermal history. They\'ll supply the equipment. You provide the ship and crew to haul it out.',
    type: 'resource_gather',
    difficulty: 2,
    coinsReward: 480,
    planetTypes: ['ice'],
  },
  {
    title: 'Atmospheric Venting Protocol',
    shortDescription: 'Help vent dangerous gas build-up from a deep mine.',
    description:
      'The deep geothermal mine is experiencing dangerous pressure build-up. Miners are trapped in lower levels. The venting procedure requires a ship with the right atmospheric equipment to draw excess gas away from the surface.',
    type: 'crew_combat',
    difficulty: 2,
    coinsReward: 600,
    planetTypes: ['rocky', 'desert'],
  },
  {
    title: 'Data Broker\'s Request',
    shortDescription: 'Deliver a secure data capsule to a distant contact.',
    description:
      'A data broker operating out of this station needs a discreet courier. The capsule is encrypted — you don\'t know what\'s in it, and they\'re paying specifically for that. No questions asked means better pay.',
    type: 'escort',
    difficulty: 1,
    coinsReward: 400,
  },
  {
    title: 'Gas Cloud Sampling Run',
    shortDescription: 'Fly through the gas giant\'s upper atmosphere to collect samples.',
    description:
      'A research consortium is paying well for samples from deep inside the gas layers. The turbulence is extreme and navigation is treacherous, but the samples are worth a fortune to the right buyer.',
    type: 'investigation',
    difficulty: 4,
    coinsReward: 1100,
    planetTypes: ['gas-giant'],
  },
  {
    title: 'Escort the Refugee Ship',
    shortDescription: 'Protect a civilian transport through contested space.',
    description:
      'A refugee transport is making for safe harbor but must pass through a patrol zone. They\'ve hired your ship for protection. Keep them alive — the pay is decent, but the moral weight is heavier.',
    type: 'escort',
    difficulty: 3,
    coinsReward: 900,
  },
  {
    title: 'Crack the Rogue AI',
    shortDescription: 'Locate and neutralize a malfunctioning automated defense system.',
    description:
      'A defense AI left over from the colonial wars went rogue last week. It has taken over an old fortification and is targeting anything that moves in the sector. Someone needs to shut it down before it escalates.',
    type: 'crew_combat',
    difficulty: 4,
    coinsReward: 1200,
  },
  {
    title: 'Craft the Stabilizer Array',
    shortDescription: 'Gather components and assemble a planetary relay device.',
    description:
      'The local communications relay has degraded beyond repair. To build a replacement, you\'ll need to gather titanium plating, ship components, and power cells from the surrounding system — then bring them here for assembly.',
    type: 'craft_and_deliver',
    difficulty: 3,
    coinsReward: 850,
  },
  {
    title: 'The Long Haul',
    shortDescription: 'Deliver a massive cargo shipment across multiple systems.',
    description:
      'A merchant consortium has bulk cargo that needs moving — slowly, carefully, and without incident. The pay reflects the time commitment. Don\'t expect this to be quick.',
    type: 'resource_gather',
    difficulty: 2,
    coinsReward: 700,
  },
];

// ── Crew content ──────────────────────────────────────────────────────────────

export const CREW_FIRST_NAMES = [
  'Kael', 'Vira', 'Darro', 'Sela', 'Tyran', 'Mara', 'Orin', 'Zeth',
  'Fenn', 'Lyra', 'Bosk', 'Tessa', 'Corvan', 'Nixa', 'Aldren', 'Pell',
  'Yuna', 'Grath', 'Syla', 'Herek', 'Tova', 'Wren', 'Cass', 'Dex',
  'Isla', 'Maren', 'Jorn', 'Fala', 'Sven', 'Rika',
];

export const CREW_LAST_NAMES = [
  'Feln', 'Voss', 'Orrik', 'Thane', 'Mora', 'Skarl', 'Vael', 'Tyr',
  'Shan', 'Drak', 'Lorn', 'Kel', 'Renn', 'Vayne', 'Sorn', 'Axel',
  'Brinn', 'Kade', 'Nara', 'Vaal',
];

const CREW_TRAITS = [
  'Lucky', 'Reckless', 'Calm Under Fire', 'Night Owl', 'Tech Savvy',
  'Natural Leader', 'Overcautious', 'Battle Hardened', 'Meditative',
  'Quick Learner', 'Stubborn', 'Sharp-eyed', 'Risk Taker', 'By-the-Book',
];

const CREW_BACKSTORIES: Record<CrewRole, string[]> = {
  pilot: [
    'Former courier pilot who knows every shortcut in the sector.',
    'Ex-military test pilot with a penchant for pushing ships past their limits.',
    'Grew up on a freighter and has been flying ever since.',
  ],
  engineer: [
    'Spent a decade repairing station reactors before going independent.',
    'Self-taught mechanic who can fix almost anything with salvage and wire.',
    'Former shipyard technician. Knows exactly how things break — and why.',
  ],
  tactical: [
    'Veteran of three faction conflicts. Doesn\'t talk about it much.',
    'Former corporate security contractor with a complicated past.',
    'Ex-bounty hunter who retired after one job too many.',
  ],
  medic: [
    'Field surgeon from a humanitarian mission that went badly wrong.',
    'Was the only doctor on a remote mining colony for six years.',
    'Trained in emergency trauma. Carries a small photo she won\'t explain.',
  ],
  communications: [
    'Cracked enemy encryption for a faction that no longer exists.',
    'Freelance signals analyst. Friendly, but always listening.',
    'Former diplomatic liaison. Speaks four languages and reads body language well.',
  ],
  soldier: [
    'Mustered out after the last conflict. Looking for honest work.',
    'Spent years as a station security officer. Done with politics.',
    'Mercenary who made a promise to go legit. Mostly kept it.',
  ],
  scientist: [
    'Xenobiologist who followed a research trail into deep space.',
    'Former university researcher, now chasing discoveries on their own terms.',
    'Brilliant but erratic. Best in the field, difficult at the dinner table.',
  ],
};

// ── Merchant content ──────────────────────────────────────────────────────────

interface MerchantTemplate {
  name: string;
  title: string;
  pitchText: string;
  serviceType: MerchantServiceType;
  serviceDescription: string;
  effect: { stat?: string; amount?: number; percentRepair?: number };
  costCoins: number;
}

const MERCHANT_TEMPLATES: MerchantTemplate[] = [
  {
    name: 'Darro Feln',
    title: 'Master Hull Engineer',
    pitchText: 'Your hull has seen better days. Thirty minutes and the right alloy and I\'ll have you running at full structural integrity.',
    serviceType: 'hull_repair',
    serviceDescription: 'Repairs hull to 100%',
    effect: { stat: 'hull', percentRepair: 1.0 },
    costCoins: 600,
  },
  {
    name: 'Vira Osk',
    title: 'Sensor Calibration Specialist',
    pitchText: 'Half your sensors are drifting. I\'ve got the calibration rig right here — twenty minutes and you\'ll see twice as far.',
    serviceType: 'stat_upgrade',
    serviceDescription: 'Upgrades sensor range by +2 units',
    effect: { stat: 'sensors', amount: 2 },
    costCoins: 750,
  },
  {
    name: 'Corvan Thane',
    title: 'Black Market Arms Dealer',
    pitchText: 'I have something very special in the back room. You\'re not going to find this anywhere else in the sector — and you\'re going to want it.',
    serviceType: 'item_trade',
    serviceDescription: 'Offers a rare weapon upgrade',
    effect: { stat: 'weapons', amount: 1 },
    costCoins: 1200,
  },
  {
    name: 'Sela Vael',
    title: 'Combat Trainer',
    pitchText: 'I can see your crew needs work. One session with me and your worst fighter will be twice the asset. Ship doesn\'t win battles — people do.',
    serviceType: 'crew_training',
    serviceDescription: 'Promotes one crew member by +1 rank',
    effect: { stat: 'crew_rank', amount: 1 },
    costCoins: 900,
  },
  {
    name: 'Orrik Skarl',
    title: 'Deep Space Intelligence Broker',
    pitchText: 'I know things. Where the patrols aren\'t, where the resources are. For the right price, I can put you exactly where you need to be.',
    serviceType: 'intel',
    serviceDescription: 'Reveals a hidden asteroid field or mission location',
    effect: { stat: 'map_reveal', amount: 1 },
    costCoins: 400,
  },
  {
    name: 'Mara Brinn',
    title: 'Drive Core Engineer',
    pitchText: 'Your engine efficiency is suffering. I can recalibrate the drive core — you\'ll burn less fuel for the same thrust. Worth every credit.',
    serviceType: 'stat_upgrade',
    serviceDescription: 'Improves fuel efficiency by 15%',
    effect: { stat: 'fuel_efficiency', amount: 15 },
    costCoins: 550,
  },
];

// ── News content ──────────────────────────────────────────────────────────────

interface NewsTemplate {
  headline: string;
  snippet: string;
  fullText: string;
  planetTypes?: Array<Planet['type']>;
  factionIds?: string[];
}

const NEWS_TEMPLATES: NewsTemplate[] = [
  {
    headline: 'Trade Routes Disrupted by Pirate Activity',
    snippet: 'Three freighters reported missing in the outer belt this cycle.',
    fullText:
      'Three commercial freighters operating in the outer belt have gone silent over the past eight days. Station control believes the disappearances are connected to increased raider activity near the debris field. Convoys are advised to travel in groups and avoid the red-flagged sectors until further notice. Bounties have been posted.',
  },
  {
    headline: 'Strange Signals Detected in Deep Orbit',
    snippet: 'Automated relay picks up repeating transmission of unknown origin.',
    fullText:
      'A survey relay station at the system\'s edge has been picking up a repeating signal for eleven days. The transmission doesn\'t match any known communication protocol and appears to originate from outside the system\'s boundary. Scientists are divided on whether it\'s natural interference or something more significant.',
  },
  {
    headline: 'Local Governor Announces Expansion Plans',
    snippet: 'New docking bays and refinery capacity slated for next quarter.',
    fullText:
      'The station administrator announced a major infrastructure expansion today, citing record trade volume and growing population pressure. New docking facilities will add eight berths, and the refinery is slated for a 40% capacity upgrade. Critics argue the announcement is timed to boost approval ratings ahead of the colonial council elections.',
  },
  {
    headline: 'Fuel Reserves Running Low — Rationing Possible',
    snippet: 'Refinery malfunction has cut output by a third.',
    fullText:
      'A critical failure in one of the primary refineries has reduced fuel production significantly. Station management is downplaying the severity, but traders are already reporting spot prices up 22% from last week. Pilots are advised to refuel when possible. Rationing protocols may take effect within the next forty-eight hours.',
  },
  {
    headline: 'Rogue AI Incident Resolved — Mostly',
    snippet: 'Defense system disabled after forty hours of lockdown.',
    fullText:
      'After a forty-hour standoff, station security managed to isolate and partially disable the automated defense system that went rogue during the software upgrade. The system is now in a locked-down state, but engineers warn that a full purge will take weeks. Sections of the station remain sealed.',
  },
  {
    headline: 'New Crew Exchange Post Opens at Docking Level',
    snippet: 'Independent spacers looking for work can now register here.',
    fullText:
      'A new crew exchange post has opened at docking level three, offering a formal registry for independent spacers seeking berths and captains looking for skilled hands. The service charges a small placement fee and verifies basic qualifications. Station management hopes it will reduce the grey-market crew hiring that\'s been causing incidents.',
  },
  {
    headline: 'Xenobiology Survey Team Returns With Unusual Samples',
    snippet: 'Team claims to have found evidence of a previously unknown organism.',
    fullText:
      'A xenobiology survey team has returned from the planet\'s northern highlands with what they describe as compelling evidence of a complex multi-cellular organism never previously catalogued. The discovery is significant — the local environment was thought to be too hostile for complex life. The samples have been sent to the regional science authority for verification.',
    planetTypes: ['rocky', 'ice', 'desert'],
  },
  {
    headline: 'Faction Dispute Over Mining Rights Escalates',
    snippet: 'Armed vessels from two factions spotted in contested ore field.',
    fullText:
      'Tensions over mining rights in the contested outer belt have escalated sharply, with armed vessels from competing factions reported patrolling the same sector. No shots have been fired yet, but the situation is being described as volatile. Independent miners are being warned to stay out of the disputed zone until a resolution is reached.',
  },
  {
    headline: 'Station Medic Performs Groundbreaking Field Surgery',
    snippet: 'Crew member survives procedure that would have been impossible a decade ago.',
    fullText:
      'The station\'s chief medic successfully completed an emergency neuro-repair procedure using only what was available in the medical bay — a combination of salvaged equipment and improvised technique. The patient, a crew member from an independent freighter, is expected to make a full recovery. The medic has been nominated for a regional citation.',
  },
  {
    headline: 'Rumor: Hidden Cache From Colonial Era Wars Found Nearby',
    snippet: 'An old signal has traders speculating about buried treasure.',
    fullText:
      'Traders have been buzzing about an old transmission that recently surfaced — coordinates and a short message in a colonial-era encryption format. Some believe it points to a supply cache from the last faction war, buried deep in the planet\'s lower continent. Nobody has confirmed the find, and the coordinates have been kept off the public registry.',
    planetTypes: ['rocky', 'desert'],
  },
  {
    headline: 'New Gas Extraction Method Promises Cheaper Fuel',
    snippet: 'Startup\'s prototype harvester exceeds expectations in first trial.',
    fullText:
      'A startup operating out of the gas giant\'s upper atmospheric stations announced their prototype harvester exceeded all efficiency targets in its first live trial. If the technology scales, fuel costs across the sector could drop by as much as 30%. Established fuel producers are watching the development nervously.',
    planetTypes: ['gas-giant'],
  },
  {
    headline: 'Security Sweep Nets Contraband — And Raises Questions',
    snippet: 'Station security found more than they were looking for.',
    fullText:
      'A routine security sweep of an incoming freighter turned up a significant quantity of contraband — not just the illegal goods, but also a collection of forged transit papers sophisticated enough to fool most automated systems. The crew is in custody but not talking. Investigators suspect a larger smuggling operation with ties to multiple stations.',
  },
];


// ── Main generator ────────────────────────────────────────────────────────────

export class PlanetCardGenerator {
  static generate(planet: Planet): PlanetCardData {
    const base = hashStr(planet.id);

    // Faction assignment
    const factionRoll = seededRandom(base + 1);
    let factionId: string | null;
    if (factionRoll < 0.28) {
      factionId = null; // Desolate / no controlling faction
    } else {
      factionId = seededPick(base + 2, FACTION_IDS);
    }

    const factionName = factionId ? (FACTION_NAMES[factionId] ?? factionId) : null;
    const isHostile = factionId ? HOSTILE_FACTIONS.has(factionId) : false;

    let threat: 'Safe' | 'Contested' | 'Hostile';
    let isSafe: boolean;
    if (factionId === null) {
      threat = 'Contested';
      isSafe = true; // Desolate planets are neutral — player is welcome
    } else if (isHostile) {
      threat = 'Hostile';
      isSafe = false;
    } else {
      // Some non-hostile factions are contested but still safe to rest at
      const relationRoll = seededRandom(base + 3);
      threat = relationRoll < 0.25 ? 'Contested' : 'Safe';
      isSafe = true;
    }

    return {
      factionId,
      factionName,
      isSafe,
      threat,
      marketType:       this.determineMarketType(planet, factionId),
      missions:         this.generateMissions(planet, base),
      crewForHire:      this.generateCrew(planet, base),
      featuredMerchant: this.generateMerchant(planet, base),
      news:             this.generateNews(planet, base),
    };
  }

  // ── Market type ─────────────────────────────────────────────────────────────

  private static determineMarketType(planet: Planet, factionId: string | null): MarketType {
    return MarketSystem.getMarketTypeForPlanet(planet.type, factionId);
  }

  // ── Missions ────────────────────────────────────────────────────────────────

  private static generateMissions(planet: Planet, base: number): Mission[] {
    // Filter templates compatible with this planet type
    const compatible = MISSION_TEMPLATES.filter(
      t => !t.planetTypes || t.planetTypes.includes(planet.type),
    );
    const generic = MISSION_TEMPLATES.filter(t => !t.planetTypes);

    // Mix compatible + generic, deduplicated
    const pool = [...new Set([...compatible, ...generic])];

    const numMissions = seededInt(base + 20, 2, 4);
    const selected: Mission[] = [];
    const usedIndices = new Set<number>();

    for (let i = 0; i < numMissions; i++) {
      let idx: number;
      let attempts = 0;
      do {
        idx = seededInt(base + 21 + i * 7 + attempts, 0, pool.length - 1);
        attempts++;
      } while (usedIndices.has(idx) && attempts < 20);

      usedIndices.add(idx);
      const template = pool[idx];

      selected.push({
        id:               `${planet.id}-mission-${i}`,
        title:            template.title,
        description:      template.description,
        shortDescription: template.shortDescription,
        type:             template.type,
        difficulty:       template.difficulty,
        status:           'available',
        originPlanetId:   planet.id,
        reward: {
          coins: template.coinsReward + seededInt(base + 22 + i, -50, 100),
        },
      });
    }

    return selected;
  }

  // ── Crew ────────────────────────────────────────────────────────────────────

  private static generateCrew(planet: Planet, base: number): CrewMember[] {
    const numCrew = seededInt(base + 30, 0, 4);
    const roles: CrewRole[] = [
      'pilot', 'engineer', 'tactical', 'medic',
      'communications', 'soldier', 'scientist',
    ];
    const usedRoles = new Set<CrewRole>();
    const crew: CrewMember[] = [];

    for (let i = 0; i < numCrew; i++) {
      const firstName = seededPick(base + 31 + i * 3, CREW_FIRST_NAMES);
      const lastName  = seededPick(base + 32 + i * 3, CREW_LAST_NAMES);
      const availableRoles = roles.filter(r => !usedRoles.has(r));
      if (availableRoles.length === 0) break;

      const role = seededPick(base + 33 + i * 3, availableRoles) as CrewRole;
      usedRoles.add(role);

      const rank = seededInt(base + 34 + i, 1, 4) as 1 | 2 | 3 | 4;
      const backstories = CREW_BACKSTORIES[role];
      const backstory = seededPick(base + 35 + i, backstories);
      const trait = seededPick(base + 36 + i, CREW_TRAITS);

      crew.push({
        id:         `${planet.id}-crew-${i}`,
        name:       `${firstName} ${lastName}`,
        role,
        stats: {
          piloting:    seededInt(base + 37 + i, 1, 10),
          combat:      seededInt(base + 38 + i, 1, 10),
          engineering: seededInt(base + 39 + i, 1, 10),
          medicine:    seededInt(base + 40 + i, 1, 10),
          navigation:  seededInt(base + 41 + i, 1, 10),
        },
        rank,
        experience:  seededInt(base + 42 + i, 0, rank * 100),
        hireCost:    { coins: (rank * 200) + seededInt(base + 43 + i, -50, 100) },
        backstory,
        trait,
      });
    }

    return crew;
  }

  // ── Featured merchant ───────────────────────────────────────────────────────

  private static generateMerchant(planet: Planet, base: number): FeaturedMerchant | null {
    // ~45% chance of a merchant
    if (seededRandom(base + 50) > 0.45) return null;

    const template = seededPick(base + 51, MERCHANT_TEMPLATES);

    return {
      id:           `${planet.id}-merchant`,
      name:         template.name,
      title:        template.title,
      pitchText:    template.pitchText,
      service: {
        type:        template.serviceType,
        description: template.serviceDescription,
        effect:      { ...template.effect },
      },
      cost: {
        type:  'currency',
        coins: template.costCoins + seededInt(base + 52, -100, 200),
      },
    };
  }

  // ── News ────────────────────────────────────────────────────────────────────

  private static generateNews(planet: Planet, base: number): NewsArticle[] {
    // Filter news relevant to this planet type
    const compatible = NEWS_TEMPLATES.filter(
      t => !t.planetTypes || t.planetTypes.includes(planet.type),
    );

    const numArticles = seededInt(base + 60, 3, 5);
    const selected: NewsArticle[] = [];
    const usedIndices = new Set<number>();

    for (let i = 0; i < numArticles; i++) {
      let idx: number;
      let attempts = 0;
      do {
        idx = seededInt(base + 61 + i * 5 + attempts, 0, compatible.length - 1);
        attempts++;
      } while (usedIndices.has(idx) && attempts < 20);
      usedIndices.add(idx);

      const template = compatible[idx];
      selected.push({
        id:       `${planet.id}-news-${i}`,
        headline: template.headline,
        snippet:  template.snippet,
        fullText: template.fullText,
      });
    }

    return selected;
  }
}
