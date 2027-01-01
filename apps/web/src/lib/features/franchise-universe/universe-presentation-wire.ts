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

export interface WireAccount {
  readonly name: string;
  readonly handle: string;
  readonly initials: string;
  readonly color: string;
  readonly verified: boolean;
}

/**
 * Thirty recognizable accounts across the six voices. Each persona's first
 * entry is its canonical long-running account; the rest rotate in by a
 * stable hash of the post, so the same story always shows the same author
 * while different stories surface different voices (and writing habits are
 * carried by the template text per persona).
 */
const WIRE_ACCOUNT_POOLS: Readonly<Record<WirePersona, readonly WireAccount[]>> = {
  insider: [
    { name: 'Front Office Wire', handle: '@FrontOfficeWire', initials: 'FO', color: '#38bdf8', verified: true },
    { name: 'Bea on the Beat', handle: '@BeaOnTheBeat', initials: 'BB', color: '#7dd3fc', verified: true },
    { name: 'League Moves', handle: '@LeagueMoves', initials: 'LM', color: '#60a5fa', verified: false },
    { name: 'The Morning Notebook', handle: '@MorningNotebook', initials: 'MN', color: '#93c5fd', verified: true },
    { name: 'Desk Wire', handle: '@TheDeskWire', initials: 'DW', color: '#38bdf8', verified: false },
  ],
  'hot-take': [
    { name: 'Prime Time Takes', handle: '@PrimeTimeTakes', initials: 'DT', color: '#ef4444', verified: true },
    { name: 'Debate Dan', handle: '@DebateDanRadio', initials: 'DD', color: '#f97316', verified: false },
    { name: 'Ex-Player Takes', handle: '@ExPlayerTakes', initials: 'EP', color: '#fb7185', verified: true },
    { name: 'The Podcast Cut', handle: '@PodcastCut', initials: 'PC', color: '#e879f9', verified: false },
    { name: 'Loudest Take', handle: '@LoudestTake', initials: 'LT', color: '#f43f5e', verified: false },
  ],
  'stat-nerd': [
    { name: 'Numbers Don’t Lie', handle: '@NumbersDontLie', initials: 'AN', color: '#a78bfa', verified: false },
    { name: 'Basketball Numbers', handle: '@BasketballNumbers', initials: 'BN', color: '#818cf8', verified: true },
    { name: 'Agate Index', handle: '@AgateIndex', initials: 'AI', color: '#c4b5fd', verified: false },
    { name: 'Chart Watcher', handle: '@ChartWatcher', initials: 'CW', color: '#a5b4fc', verified: false },
    { name: 'Denominator Check', handle: '@DenominatorCheck', initials: 'DC', color: '#8b5cf6', verified: false },
  ],
  'petty-fan': [
    { name: 'Upper Deck Voice', handle: '@UpperDeckVoice', initials: 'FP', color: '#f59e0b', verified: false },
    { name: 'Section 312', handle: '@Section312', initials: '312', color: '#fbbf24', verified: false },
    { name: 'Homer Vision', handle: '@HomerVision', initials: 'HV', color: '#f97316', verified: false },
    { name: 'Season Ticket Since ’09', handle: '@Since09', initials: '09', color: '#eab308', verified: false },
    { name: 'Rival Fan Radio', handle: '@RivalFanRadio', initials: 'RF', color: '#fb923c', verified: false },
  ],
  'player-quote': [
    { name: 'Inside the Tunnel', handle: '@InsideTheTunnel', initials: 'LR', color: '#22c55e', verified: true },
    { name: 'Locker Room Relay', handle: '@LockerRelay', initials: 'LR', color: '#4ade80', verified: false },
    { name: 'Veteran Voice', handle: '@VetVoiceNotes', initials: 'VV', color: '#86efac', verified: true },
    { name: 'Rookie Diaries', handle: '@RookieDiaries', initials: 'RD', color: '#34d399', verified: false },
    { name: 'Cryptic Watch', handle: '@CrypticWatch', initials: 'CW', color: '#a3e635', verified: false },
  ],
  'captain-obvious': [
    { name: 'League Desk', handle: '@LeagueDesk', initials: 'LD', color: '#94a3b8', verified: true },
    { name: 'Captain Obvious', handle: '@CaptainObvious', initials: 'CO', color: '#cbd5e1', verified: true },
    { name: 'Legend Notes', handle: '@LegendNotes', initials: 'LN', color: '#e2e8f0', verified: false },
    { name: 'Mr. Obvious Hoops', handle: '@MrObviousHoops', initials: 'MO', color: '#94a3b8', verified: false },
    { name: 'Positive Spin Dept', handle: '@PositiveSpinDept', initials: 'PS', color: '#7dd3fc', verified: false },
  ],
};

export function wireAccountForPost(post: {
  readonly persona: WirePersona;
  readonly sparkId: string | null;
  readonly headline: string;
}): WireAccount {
  const pool = WIRE_ACCOUNT_POOLS[post.persona];
  const seed = `${post.persona}|${post.sparkId ?? ''}|${post.headline}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return pool[(hash >>> 0) % pool.length] ?? pool[0] ?? wirePersonaMeta(post.persona);
}

export function cleanWireText(text: string): string {
  return text
    .replace(/_([^_]+)_:/g, '$1:')
    .replace(/_([^_]+)_/g, '$1')
    .trim();
}
