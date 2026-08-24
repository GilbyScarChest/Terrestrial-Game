/**
 * DialogueProfileBuilder.ts
 *
 * Builds a DialogueProfile for a given NPC ship based on:
 *  - Their faction's base personality + opening lines
 *  - Current standing with the player
 *  - NPC's primary behavior (trade, explore, mine, hunt)
 *
 * A DialogueProfile is the data contract between the game logic and the
 * DialogueCard UI. Adding new dialogue is just adding entries here.
 *
 * Structure:
 *  - openingLine: What the NPC says when they first answer the hail
 *  - options: Array of DialogueOption, each with a condition that determines
 *             whether it appears in the current context
 */

import { NPCShip } from '../../entities/NPCShip';

// ── Types ────────────────────────────────────────────────────────────────────

export type StandingStatus = 'Allied' | 'Friendly' | 'Neutral' | 'Hostile' | 'Enemy';

export interface DialogueOption {
  id: string;
  label: string;                          // Button text the player sees
  /** NPC response text shown after player selects this option */
  npcResponse: string;
  /** Optional follow-up options after this response (for multi-step dialogue) */
  followUpOptions?: DialogueOption[];
  /**
   * Result payload emitted to CommsManager's event bus on selection.
   * e.g. { type: 'trade-initiated' } | { type: 'mission-accepted', data: {...} }
   */
  result?: { type: string; data?: Record<string, unknown> };
  /** If true, selecting this option closes the dialogue card */
  closesDialogue?: boolean;
}

export interface DialogueProfile {
  npcId: string;
  factionId: string;
  factionName: string;
  factionColor: string;
  standingStatus: StandingStatus;
  openingLine: string;
  options: DialogueOption[];
}

// ── Faction Opening Lines ────────────────────────────────────────────────────
// Keyed by factionId, then by standing band.
// Randomly picks one from the array for variety.

const OPENING_LINES: Record<string, Partial<Record<StandingStatus, string[]>>> = {
  bothashans: {
    Allied:   ["Peace be with you, friend. Bothasha's fields flourish because of allies like you.", "Welcome! The Bothashan Council speaks of you highly."],
    Friendly: ["Greetings, traveller. Safe skies to you.", "A friendly face in the void. How can we help?"],
    Neutral:  ["You have our attention. State your business.", "We heard your hail. What do you need?"],
    Hostile:  ["...We're listening. Make it quick.", "You have a lot of nerve hailing us. Speak."],
  },
  nubians: {
    Allied:   ["Ah — a comrade of the outer reaches! The charts we've shared have led us far.", "You again! Come, let's trade what we've discovered."],
    Friendly: ["Hailing received. Curious to see you out here.", "Navigator to navigator — well met."],
    Neutral:  ["Signal received. What do you want?", "We were mapping this region. State your purpose."],
    Hostile:  ["You have interrupted our survey. This had better be important."],
  },
  velyth: {
    Allied:   ["The Velyth acknowledge you. Few earn that right.", "Your deeds have not gone unnoticed. Speak."],
    Friendly: ["We grant you audience. You've proven yourself... adequate.", "You may speak. We are listening."],
    Neutral:  ["You hail us. Unusual. What do you seek, human?", "State your purpose or we end this transmission."],
    Hostile:  ["Your audacity is impressive. It will not save you.", "Speak quickly. Our patience is a finite resource."],
  },
  karnathi: {
    Allied:   ["Ah, our most valued trading partner! The Karnathi amber-markets speak your name fondly.", "Friend! We were hoping to cross your trajectory today."],
    Friendly: ["Good cycles to you. The markets have been kind lately?", "A welcome signal in a quiet system. Come to trade?"],
    Neutral:  ["Karnathi vessel Aethec-7 responding. What are you after?", "You've reached a Karnathi merchant. What can we offer?"],
    Hostile:  ["We're merchants, not fighters. What do you want?"],
  },
  sythene: {
    Friendly: ["...You actually hailed us. Curious.", "We could destroy you. Instead we're talking. Interesting."],
    Neutral:  ["You've got ten seconds before we reconsider this conversation.", "Speak. Fast."],
    Hostile:  ["This is your one warning. Why shouldn't we fire?"],
  },
  kryonids: {
    Allied:   ["The deep veins remember your kindness. We are glad you called.", "Crystal-friend. The excavation proceeds well, thanks to you."],
    Friendly: ["...Signal received. You are known to us.", "Kryonid Mining Collective responding. You helped us before."],
    Neutral:  ["Received. We are... not accustomed to conversation. State need.", "You hail us. Very well. We listen."],
    Hostile:  ["Communication is inefficient. What. Do. You. Want."],
  },
  goustaxians: {
    Allied:   ["Young traveller. The stars have brought you back to us. Sit. Speak.", "We have watched your journey with great interest. You grow wiser."],
    Friendly: ["The void is less empty with minds like yours in it. Greetings.", "Welcome, seeker. What wisdom do you seek today?"],
    Neutral:  ["...You called. We answered. There is intention behind all things.", "We observe you. We have wondered when you would reach out."],
    Hostile:  ["We sense turbulence between us. Let us speak of it honestly."],
  },
  okaffi: {
    Friendly: ["You live. We respect that. Speak.", "The Okaffi have seen your battles. Not bad."],
    Neutral:  ["Why do you call? We are not known for talk.", "You hail an Okaffi ship. Bold. Speak your purpose."],
    Hostile:  ["You have seconds before this becomes a different kind of conversation."],
  },
  vessians: {
    Allied:   ["Our best customer! The Vessia market has a new shipment just for you.", "Perfect timing — we just stocked something you'll want to see."],
    Friendly: ["Vessel to vessel, well met! Always open for business.", "A friendly frequency! Come, let's see what we can arrange."],
    Neutral:  ["Vessia Wanderers responding. We carry goods from seventeen systems. Looking to buy or sell?", "Signal received. We are always open for trade. What do you need?"],
    Hostile:  ["We are merchants. Whatever happened between us, let's keep this professional."],
  },
  slee: {
    Hostile:  ["You... call to us? Strange prey.", "The Slee do not talk. We take. But we are... curious."],
    Enemy:    ["You dare open this frequency? Your courage is noted. It changes nothing."],
  },
};

// ── Option Pools ─────────────────────────────────────────────────────────────
// These are the possible dialogue options.
// Each has a `condition` checked at runtime to decide if it shows up.

interface RawOption {
  id: string;
  label: string;
  npcResponse: (factionName: string, standing: StandingStatus) => string;
  result?: { type: string; data?: Record<string, unknown> };
  closesDialogue?: boolean;
  /** Returns true if this option should appear given the current context */
  condition: (context: BuildContext) => boolean;
}

interface BuildContext {
  factionId: string;
  factionName: string;
  standing: StandingStatus;
  behaviorState: string;
  primaryBehavior: string;
  isTraderFaction: boolean;
  isCombatHail: boolean;
  isDesperatelyDamaged: boolean;
}

const TRADER_FACTION_IDS = ['karnathi', 'vessians'];

const OPTION_POOL: RawOption[] = [
  // ── Trade ─────────────────────────────────────────────────────────────────
  {
    id: 'trade',
    label: 'Request to trade',
    npcResponse: (_name, standing) => {
      if (standing === 'Allied' || standing === 'Friendly') {
        return `Of course! We always have goods available for trusted friends. Let's see what we can do for each other.`;
      }
      return `We carry goods. If you have something worth trading, we're listening. Don't waste our time.`;
    },
    result: { type: 'trade-initiated' },
    condition: ctx =>
      ctx.isTraderFaction && ctx.standing !== 'Enemy',
  },

  // ── Ask about the system ───────────────────────────────────────────────────
  {
    id: 'ask-system',
    label: 'Ask about this system',
    npcResponse: (_name, standing) => {
      const lines: Partial<Record<StandingStatus, string>> = {
        Allied:   `This system? We know it well. The outer asteroid belt has rich titanium deposits, and there's an anomalous signal near the third planet we've never been able to explain.`,
        Friendly: `Not much unusual here. Standard patrol routes, a few mining outposts. Watch out for Sythene near the belt though — they've been lurking.`,
        Neutral:  `We don't give out intelligence for free. But... this system is quieter than most. That's all you're getting.`,
        Hostile:  `You expect us to help you? Look at a star chart like everyone else.`,
      };
      return lines[standing] ?? `We have nothing to share with you about this system.`;
    },
    condition: ctx => ctx.standing !== 'Enemy',
  },

  // ── Ask about faction ──────────────────────────────────────────────────────
  {
    id: 'ask-faction',
    label: `Ask about their people`,
    npcResponse: (name, _standing) => {
      // Faction-specific lore responses are defined in faction_dialogue.ts
      // For now a placeholder — the full lore file comes in a later pass
      return `[Faction lore for ${name} will appear here — see faction_dialogue.ts]`;
    },
    condition: ctx => ctx.standing !== 'Enemy',
  },

  // ── Request safe passage ───────────────────────────────────────────────────
  {
    id: 'safe-passage',
    label: 'Request safe passage',
    npcResponse: (_name, standing) => {
      if (standing === 'Allied' || standing === 'Friendly') {
        return `You've never needed to ask. Fly safe.`;
      }
      if (standing === 'Neutral') {
        return `Stay on your current heading and don't deviate. We'll be watching.`;
      }
      return `Safe passage. From us. You really have no idea what you're dealing with, do you?`;
    },
    condition: ctx => ctx.standing !== 'Enemy',
  },

  // ── Negotiate (hostile encounter) ─────────────────────────────────────────
  {
    id: 'negotiate-hostile',
    label: 'Try to negotiate',
    npcResponse: (_name, _standing) => {
      return `You want to talk your way out of this? Interesting. What exactly are you offering?`;
    },
    result: { type: 'negotiation-opened' },
    condition: ctx =>
      ctx.standing === 'Hostile' || ctx.standing === 'Enemy' || ctx.behaviorState === 'attack',
  },

  // ── Apologize ─────────────────────────────────────────────────────────────
  {
    id: 'apologize',
    label: 'Apologize for past actions',
    npcResponse: (_name, standing) => {
      if (standing === 'Hostile') {
        return `Words are cheap out here. But... we acknowledge the gesture. Don't make us regret it.`;
      }
      return `An apology. Unexpected. We'll remember this, one way or another.`;
    },
    result: { type: 'standing-changed', data: { delta: 5 } },
    condition: ctx => ctx.standing === 'Hostile' || ctx.standing === 'Enemy',
  },

  // ── Request a mission ─────────────────────────────────────────────────────
  {
    id: 'request-mission',
    label: 'Ask if they need anything',
    npcResponse: (_name, standing) => {
      if (standing === 'Allied') {
        return `Actually, yes. There's a shipwreck at the edge of this system — we lost a cargo drone out there. If you can recover it, we'll make it worth your while.`;
      }
      if (standing === 'Friendly') {
        return `Hmm. There might be something. Check back with us once we've had a chance to assess you a bit more.`;
      }
      return `You want to work for us? Earn our trust first.`;
    },
    result: { type: 'mission-offered' },
    condition: ctx =>
      ctx.standing === 'Allied' || ctx.standing === 'Friendly',
  },

  // ── Goodbye ───────────────────────────────────────────────────────────────
  {
    id: 'goodbye',
    label: 'Farewell',
    npcResponse: (_name, standing) => {
      if (standing === 'Allied' || standing === 'Friendly') {
        return `Safe travels. The void is vast — watch yourself out there.`;
      }
      return `Closing frequency.`;
    },
    closesDialogue: true,
    condition: () => true, // Always available
  },
];

// ── Combat hail dialogue ─────────────────────────────────────────────────────
// Opening lines shown when the player hails an NPC that is actively attacking.

const COMBAT_OPENING_LINES: Record<string, string[]> = {
  bothashans:  ["You opened fire on us! Explain yourself — now.", "Why are you attacking?! We have no quarrel with you!"],
  nubians:     ["You dare attack us?! State your reason.", "We're returning fire — but we're listening. What is your reason for this?"],
  velyth:      ["You made a grave mistake firing on the Velyth. Speak.", "Explain yourself. Now. Before we finish this."],
  karnathi:    ["We're merchants — why are you shooting at us?!", "You're costing us money. What is your problem?"],
  kryonids:    ["You attack a Kryonid ship?! State your reason.", "You fire without provocation. Explain yourself!"],
  goustaxians: ["Why do you attack us, traveller? We would know your reason.", "We sense deep conflict in you. Why do you attack?"],
  okaffi:      ["You fire on the Okaffi?! Bold. State your case.", "A worthy opponent who wants to talk. Speak."],
  sythene:     ["...You opened fire and now you want to talk? Interesting.", "You dare hail us mid-battle? Speak. Fast."],
  _default:    ["You opened fire on us — now you want to talk?", "State your reason for this attack."],
};

// Opening lines when the NPC is desperate (shields=0, hull ≤ 33%)
const COMBAT_DESPERATE_OPENING_LINES: Record<string, string[]> = {
  bothashans:  ["...Our shields are gone. Will you... hear us out?", "...We're badly damaged. What do you want from us?"],
  nubians:     ["...Our shields are down. We're listening. Make your case.", "...We're outmatched. What do you want?"],
  velyth:      ["...We are weakened. Speak your words carefully.", "...The Velyth do not beg. But we will... listen."],
  karnathi:    ["...We're in bad shape! What do you want from us?!", "...Alright, alright! We'll talk! What is it?!"],
  kryonids:    ["...Our hull is breached. Fine. We hear you.", "...We are damaged. Speak your piece."],
  goustaxians: ["...Even in defeat, we seek understanding. Speak.", "...We are fading. But we still listen. Why do you attack?"],
  okaffi:      ["...You've bested us. The Okaffi respect strength. Speak.", "...We're down to our last hull plates. Fine. Talk."],
  sythene:     ["...Our shields are gone. We are... willing to hear you. For now.", "...You've surprised us. Fine. Speak quickly."],
  _default:    ["...We're badly damaged. Fine. Talk.", "...You've got us cornered. What do you want?"],
};

// NPC cease fire responses keyed by faction
const CEASEFIRE_RESPONSES: Record<string, string[]> = {
  bothashans:  ["...You've made your point. The Bothashan people don't seek unnecessary bloodshed. Stand down.", "...Fine. Leave. But know that we'll be watching you."],
  nubians:     ["...We're explorers, not executioners. This ends here. But we won't forget this.", "...Alright. This stops now. Don't make us regret it."],
  velyth:      ["You've earned a temporary stay. Leave this sector. We will not be so merciful a second time.", "...Your words have merit. Leave. Now."],
  karnathi:    ["Conflict is bad for business. You want out? Fine. Go.", "...A reasonable argument. The Karnathi prefer trade over bloodshed anyway."],
  kryonids:    ["...The stone is not moved by words. But this time we listen. Go — don't test us again.", "...Sufficient. Leave our territory and this ends here."],
  goustaxians: ["We see the wisdom in stepping back. Be gone. May we not meet this way again.", "...You speak with clarity. We will disengage. This time."],
  okaffi:      ["You have heart. The Okaffi respect that. Leave now, while you still can.", "...The Okaffi do not give mercy twice. Go."],
  sythene:     ["...Fine. You've bought yourself time. Get out of our range.", "...Hmm. We'll allow it. For now."],
  _default:    ["...Fine. This ends here. Leave.", "...You've made your case. Go. Now."],
};

// NPC escalation responses (cease fire denied) keyed by faction
const ESCALATION_RESPONSES: Record<string, string[]> = {
  bothashans:  ["Your words ring hollow. This is on you!", "Enough talking. Prepare yourself!"],
  nubians:     ["Save it. You had your chance.", "We're done listening. Fire!"],
  velyth:      ["Excuses are beneath us. You die here.", "Your words change nothing. Charge!"],
  karnathi:    ["Too little, too late.", "Talking time is over."],
  kryonids:    ["The stone is not moved by words. Face our wrath!", "We don't believe you. Fight!"],
  goustaxians: ["We see through your words. They ring hollow. Defend yourself.", "Your wisdom has failed you."],
  okaffi:      ["The Okaffi are not so easily swayed! Fight to the death!", "Pretty words. Not enough. Charge!"],
  sythene:     ["You think words will save you? Pathetic.", "Ten seconds are up. You've earned this."],
  _default:    ["Words mean nothing out here. You're done talking.", "Too late. Fight!"],
};

// ── Combat success roll ───────────────────────────────────────────────────────

function rollCeasefireSuccess(
  standing: StandingStatus,
  isDesperatelyDamaged: boolean,
  optionBonus: number,
): boolean {
  const BASE: Record<StandingStatus, number> = {
    Allied:   0.85,
    Friendly: 0.65,
    Neutral:  0.45,
    Hostile:  0.25,
    Enemy:    0.12,
  };
  let chance = BASE[standing] + optionBonus;
  if (isDesperatelyDamaged) chance += 0.25;
  chance = Math.max(0.05, Math.min(0.95, chance));
  return Math.random() < chance;
}

// ── Combat explanation option builder ────────────────────────────────────────

function buildCombatExplanationOptions(context: BuildContext): DialogueOption[] {
  const { factionId, standing, isDesperatelyDamaged } = context;

  function makeOption(id: string, label: string, bonus: number): DialogueOption {
    const success = rollCeasefireSuccess(standing, isDesperatelyDamaged, bonus);
    const responsePool = success
      ? (CEASEFIRE_RESPONSES[factionId]   ?? CEASEFIRE_RESPONSES._default)
      : (ESCALATION_RESPONSES[factionId] ?? ESCALATION_RESPONSES._default);
    return {
      id,
      label,
      npcResponse: responsePool[Math.floor(Math.random() * responsePool.length)],
      result: { type: success ? 'ceasefire-granted' : 'combat-escalated' },
      closesDialogue: true,
    };
  }

  return [
    makeOption('combat-passing-through', 'I was just passing through',   0),
    makeOption('combat-misunderstanding', 'This was a misunderstanding', 0.05),
    makeOption('combat-will-leave',       "I'll leave immediately",      0.05),
  ];
}

// ── Builder ──────────────────────────────────────────────────────────────────

export function buildDialogueProfile(
  npc: NPCShip,
  standingStatus: string,
  isCombatHail: boolean = false,
): DialogueProfile {
  const standing = standingStatus as StandingStatus;
  const factionName = npc.faction?.name ?? npc.factionId;
  const factionColor = npc.faction?.color ?? '#00FF88';
  const desperate = isCombatHail && npc.isDesperatelyDamaged();

  // Pick an appropriate opening line
  let openingLine: string;
  if (isCombatHail) {
    const pool = desperate
      ? (COMBAT_DESPERATE_OPENING_LINES[npc.factionId] ?? COMBAT_DESPERATE_OPENING_LINES._default)
      : (COMBAT_OPENING_LINES[npc.factionId]           ?? COMBAT_OPENING_LINES._default);
    openingLine = pool[Math.floor(Math.random() * pool.length)];
  } else {
    const lines =
      OPENING_LINES[npc.factionId]?.[standing] ??
      OPENING_LINES[npc.factionId]?.['Neutral'] ??
      [`${factionName} ship responding. State your purpose.`];
    openingLine = lines[Math.floor(Math.random() * lines.length)];
  }

  const context: BuildContext = {
    factionId: npc.factionId,
    factionName,
    standing,
    behaviorState: npc.getBehaviorState(),
    primaryBehavior: '', // TODO: expose primaryBehavior from NPCShip if needed
    isTraderFaction: TRADER_FACTION_IDS.includes(npc.factionId),
    isCombatHail,
    isDesperatelyDamaged: desperate,
  };

  // Combat hails get their own option set; peacetime hails use the normal pool
  const options: DialogueOption[] = isCombatHail
    ? buildCombatExplanationOptions(context)
    : OPTION_POOL
        .filter(opt => opt.condition(context))
        .map(opt => ({
          id: opt.id,
          label: opt.label,
          npcResponse: opt.npcResponse(factionName, standing),
          result: opt.result,
          closesDialogue: opt.closesDialogue,
        }));

  return {
    npcId: npc.npcId,
    factionId: npc.factionId,
    factionName,
    factionColor,
    standingStatus: standing,
    openingLine,
    options,
  };
}
