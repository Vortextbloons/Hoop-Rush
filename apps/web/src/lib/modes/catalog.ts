import { Flame, Swords, Trophy } from '@lucide/svelte';
import type { MultiplayerGameKind } from '@hoop-rush/data-contracts';
import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
import type { ModeDefinition } from './types';
import {
  capRushResumeLoader,
  classicResumeLoader,
  havocResumeLoader,
  universeResumeLoader,
} from './resume';

export const modeCatalog: readonly ModeDefinition[] = [
  {
    id: 'franchise-universe',
    label: FRANCHISE_UNIVERSE_NAME,
    description:
      'Your franchise universe: run any team in any season, survive the Hot Seat clock, or draft a fantasy roster — each save lives in its own slot.',
    discovery: {
      homeOrder: 0,
      navigationOrder: 0,
      cta: `Enter ${FRANCHISE_UNIVERSE_NAME}`,
      artwork: 'images/modes/franchise-universe.png',
      heroArtwork: 'images/heroes/franchise-universe.jpg',
      highlights: ['Franchise', 'Hot Seat', 'Fantasy Draft'],
    },
    solo: {
      href: '/franchise-universe',
      warmPlayersIndex: true,
      loadResume: universeResumeLoader,
    },
  },
  {
    id: 'classic',
    label: 'Classic',
    description:
      '5 rounds. Each assigns a franchise + decade. One reroll each, then build — or jump in Sandbox-free with any five peak seasons.',
    discovery: {
      homeOrder: 1,
      navigationOrder: 1,
      cta: 'Start classic',
      artwork: 'images/modes/classic.jpg',
      heroArtwork: 'images/heroes/classic.webp',
      highlights: ['5-Round Draft', 'Franchise + Decade', 'Build Your Five'],
    },
    solo: {
      href: '/classic',
      warmPlayersIndex: true,
      history: { href: 'classic/history/' },
      loadResume: classicResumeLoader,
    },
    multiplayer: {
      gameKind: 'fixed-five',
      label: 'Season / Duel',
      routeId: '/multiplayer/room/[roomId]',
      formats: [
        {
          id: 'season',
          order: 1,
          name: 'Season',
          category: '82 games',
          icon: Swords,
          image: (settings) =>
            settings.sourceMode === 'sandbox'
              ? '/images/multiplayer/sandbox-season.jpg'
              : '/images/multiplayer/shared-season.jpg',
          format: '82 games',
          description:
            'Build your five and face the same 82-game schedule. Compare your records and settle the head-to-head matchups.',
        },
        {
          id: 'duel',
          order: 2,
          name: 'Duel',
          category: 'Best of 7',
          icon: Trophy,
          image: '/images/multiplayer/duel.jpg',
          format: 'Best of 7',
          description:
            'Two five-player lineups. One best-of-seven series. First to four wins takes the match.',
        },
      ],
      load: () =>
        import('../features/fixed-five/mode-adapter').then((module) => module.fixedFiveModeAdapter),
    },
  },
  {
    id: 'havoc',
    label: 'Hoop Havoc',
    description:
      'Draft five mutated freaks, run an automatic 82-game season, then replay it without powers to see what changed.',
    discovery: {
      homeOrder: 2,
      navigationOrder: 2,
      cta: 'Start Havoc',
      artwork: 'images/modes/havoc.jpg',
      heroArtwork: 'images/heroes/havoc.webp',
      highlights: ['Mutated Powers', 'Auto Season', 'Power-Off Rematch'],
    },
    solo: {
      href: '/havoc',
      history: { href: 'havoc/history/' },
      loadResume: havocResumeLoader,
    },
    multiplayer: {
      gameKind: 'havoc',
      label: 'Hoop Havoc',
      routeId: '/havoc/room/[roomId]',
      formats: [
        {
          id: 'havoc',
          order: 4,
          name: 'Hoop Havoc',
          category: '5 rounds · Bo7',
          icon: Flame,
          image: '/images/multiplayer/hoop-havoc.jpg',
          format: 'Best of 7',
          description:
            'Draft five mutated freaks, one per position, then let a best-of-seven broadcast decide whose powers survive.',
        },
      ],
      load: () =>
        import('../features/havoc-multiplayer/mode-adapter').then(
          (module) => module.havocModeAdapter,
        ),
    },
  },
  {
    id: 'cap-rush',
    label: 'Cap Rush',
    description:
      'Draft five historical seasons at exact positions, manage the apron, and build the lineup you would take into an 82-game run.',
    discovery: {
      homeOrder: 3,
      navigationOrder: 3,
      cta: 'Start Cap Rush',
      artwork: 'images/modes/cap-rush.jpg',
      heroArtwork: 'images/heroes/cap-rush.webp',
      highlights: ['Exact Positions', 'Mind the Apron', '82-Game Run'],
    },
    solo: {
      href: '/cap-rush',
      history: { href: 'cap-rush/history/' },
      loadResume: capRushResumeLoader,
    },
    multiplayer: {
      gameKind: 'cap-rush',
      label: 'Cap Rush',
      routeId: '/cap-rush/room/[roomId]',
      formats: [
        {
          id: 'cap-rush',
          order: 5,
          name: 'Cap Rush',
          category: '2 seats · 82 games',
          icon: Trophy,
          image: '/images/multiplayer/cap-rush.jpg',
          format: '82 games',
          description: 'Cap Clash and Cap Roulette.',
        },
      ],
      load: () =>
        import('../features/cap-rush-multiplayer/mode-adapter').then(
          (module) => module.capRushMultiplayerModeAdapter,
        ),
    },
  },
  // Hot Seat is no longer a standalone discovery — it lives inside Franchise
  // Universe as a variant. Its /hot-seat route redirects to the variant
  // (/franchise-universe?variant=hot-seat) as a deep link (no
  // home/navigation order). Rewrite and Full Court are removed entirely
  // (Rewrite's Historical successor variant was retired too; Full Court
  // lives on as the Franchise Universe Fantasy Draft variant).
  {
    id: 'hot-seat',
    label: 'Hot Seat',
    description:
      'Run a franchise on a four-season clock: manage the roster, survive the owner, and chase a title before the seat goes cold.',
    discovery: {
      cta: 'Take the seat',
      artwork: 'images/modes/franchise-universe.png',
      highlights: ['Four-Season Clock', 'Run the Front Office', 'Survive the Owner'],
    },
    solo: {
      href: '/hot-seat',
    },
  },
] satisfies readonly ModeDefinition[];

export function homeModes(catalog: readonly ModeDefinition<string>[] = modeCatalog) {
  return catalog
    .filter((mode) => mode.solo && mode.discovery.homeOrder !== undefined)
    .sort((a, b) => (a.discovery.homeOrder ?? Infinity) - (b.discovery.homeOrder ?? Infinity));
}
export function modeNavigation(catalog: readonly ModeDefinition<string>[] = modeCatalog) {
  return catalog
    .filter((mode) => mode.solo && mode.discovery.navigationOrder !== undefined)
    .sort(
      (a, b) =>
        (a.discovery.navigationOrder ?? Infinity) - (b.discovery.navigationOrder ?? Infinity),
    );
}
export function multiplayerFormats(catalog: readonly ModeDefinition<string>[] = modeCatalog) {
  return catalog
    .flatMap((mode) => mode.multiplayer?.formats.map((format) => ({ ...format, mode })) ?? [])
    .sort((a, b) => a.order - b.order);
}
export function multiplayerMode(
  kind: MultiplayerGameKind,
  catalog: readonly ModeDefinition<string>[] = modeCatalog,
) {
  const mode = catalog.find((entry) => entry.multiplayer?.gameKind === kind);
  if (!mode?.multiplayer) throw new Error(`Unregistered multiplayer mode: ${kind}`);
  return mode.multiplayer;
}
