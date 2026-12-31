import type { OffseasonMotivation, OffseasonWave, WirePersona } from '@hoop-rush/data-contracts';

/** Broadcast pitch dimensions, in the order the meeting room reads them. */
export const PITCH_DIMENSIONS = [
  { key: 'money', label: 'Money' },
  { key: 'role', label: 'Role & minutes' },
  { key: 'contender', label: 'Contender' },
  { key: 'loyalty', label: 'Loyalty' },
  { key: 'development', label: 'Development' },
  { key: 'city', label: 'City' },
] as const;
export type PitchDimensionKey = (typeof PITCH_DIMENSIONS)[number]['key'];

export function motivationLabel(motivation: OffseasonMotivation): string {
  switch (motivation) {
    case 'ring-chaser':
      return 'Ring chaser';
    case 'bag-chaser':
      return 'Money first';
    case 'spotlight-seeker':
      return 'Big role';
    case 'loyalist':
      return 'Loyalist';
  }
}

export function waveLabel(wave: OffseasonWave | null): string {
  switch (wave) {
    case 'wave-1-star':
      return 'Wave 1 · Stars';
    case 'wave-2-starter':
      return 'Wave 2 · Starters';
    case 'wave-3-roster-fill':
      return 'Wave 3 · Fill';
    default:
      return 'Complete';
  }
}

export function wirePersonaMeta(persona: WirePersona): {
  readonly label: string;
  readonly name: string;
  readonly handle: string;
  readonly initials: string;
  readonly color: string;
  readonly verified: boolean;
  readonly tagline: string;
} {
  switch (persona) {
    case 'insider':
      return {
        label: 'Insider',
        name: 'Front Office Wire',
        handle: '@FrontOfficeWire',
        initials: 'FO',
        color: '#38bdf8',
        verified: true,
        tagline: 'Insider intel & front-office buzz',
      };
    case 'hot-take':
      return {
        label: 'Debate Desk',
        name: 'Prime Time Takes',
        handle: '@PrimeTimeTakes',
        initials: 'DT',
        color: '#ef4444',
        verified: true,
        tagline: 'League debate, loud edition',
      };
    case 'stat-nerd':
      return {
        label: 'Analytics',
        name: 'Numbers Don’t Lie',
        handle: '@NumbersDontLie',
        initials: 'AN',
        color: '#a78bfa',
        verified: false,
        tagline: 'Analytics lab & surplus grades',
      };
    case 'petty-fan':
      return {
        label: 'Fan Pulse',
        name: 'Upper Deck Voice',
        handle: '@UpperDeckVoice',
        initials: 'FP',
        color: '#f59e0b',
        verified: false,
        tagline: 'Fan pulse from the cheap seats',
      };
    case 'player-quote':
      return {
        label: 'Locker Room',
        name: 'Inside the Tunnel',
        handle: '@InsideTheTunnel',
        initials: 'LR',
        color: '#22c55e',
        verified: true,
        tagline: 'Locker-room quotes, first',
      };
    case 'captain-obvious':
      return {
        label: 'Headline',
        name: 'League Desk',
        handle: '@LeagueDesk',
        initials: 'LD',
        color: '#94a3b8',
        verified: true,
        tagline: 'Headlines & league notices',
      };
  }
}

export function cleanWireText(text: string): string {
  return text
    .replace(/_([^_]+)_:/g, '$1:')
    .replace(/_([^_]+)_/g, '$1')
    .trim();
}
