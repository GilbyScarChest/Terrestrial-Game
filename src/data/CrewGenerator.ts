import { CrewMember, CrewRank, ShipCrewMember, ShipCrewSpecialty } from '../types/game';
import { CREW_FIRST_NAMES, CREW_LAST_NAMES } from './PlanetCardGenerator';

const SPECIALTY_DISTRIBUTION: ShipCrewSpecialty[] = [
  ...Array(10).fill('Engineer'),
  ...Array(10).fill('Scientist'),
  ...Array(8).fill('Pilot'),
  ...Array(7).fill('Soldier'),
  ...Array(5).fill('Gunner'),
  ...Array(5).fill('Linguist'),
  ...Array(3).fill('Medic'),
  ...Array(2).fill('Doctor'),
];

export function generateInitialCrew(): ShipCrewMember[] {
  const shuffled = [...SPECIALTY_DISTRIBUTION].sort(() => Math.random() - 0.5);
  const timestamp = Date.now();
  return shuffled.map((specialty, i) => ({
    id: `crew-${i}-${timestamp}`,
    name: randomName(),
    specialty,
    rank: 'Crewman' as const,
    status: 'active' as const,
  }));
}

function randomName(): string {
  const first = CREW_FIRST_NAMES[Math.floor(Math.random() * CREW_FIRST_NAMES.length)];
  const last = CREW_LAST_NAMES[Math.floor(Math.random() * CREW_LAST_NAMES.length)];
  return `${first} ${last}`;
}

// ── Planet-hire conversion ────────────────────────────────────────────────────

const ROLE_TO_SPECIALTY: Record<string, ShipCrewSpecialty> = {
  pilot:          'Pilot',
  engineer:       'Engineer',
  tactical:       'Gunner',
  medic:          'Medic',
  communications: 'Linguist',
  soldier:        'Soldier',
  scientist:      'Scientist',
};

const RANK_NAMES: Readonly<Record<number, CrewRank>> = {
  1: 'Crewman',
  2: 'Ensign',
  3: 'Lieutenant',
  4: 'Lt. Commander',
};

/**
 * Convert a planet-card CrewMember (with numeric rank and role) into a
 * ShipCrewMember suitable for the crew roster and Crew Assignment card.
 * The original stats are preserved so passive ship bonuses can be computed.
 */
export function mapCrewMemberToShipCrew(cm: CrewMember): ShipCrewMember {
  // Rank-4 medics are experienced enough to serve as Doctors
  const specialty: ShipCrewSpecialty =
    cm.role === 'medic' && cm.rank === 4
      ? 'Doctor'
      : (ROLE_TO_SPECIALTY[cm.role] ?? 'Soldier');

  return {
    id:        `hired-${cm.id}-${Date.now()}`,
    name:      cm.name,
    specialty,
    rank:      RANK_NAMES[cm.rank] ?? 'Crewman',
    status:    'active',
    stats:     { ...cm.stats },
  };
}
