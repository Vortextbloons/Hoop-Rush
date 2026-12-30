import { Flame, Sparkles, Swords, Trophy } from '@lucide/svelte';
import type { MultiplayerGameKind } from '@hoop-rush/data-contracts';
import type { ModeDefinition } from './types';
import {
  capRushResumeLoader,
  classicResumeLoader,
  fullCourtResumeLoader,
  havocResumeLoader,
  rewriteResumeLoader,
  sandboxResumeLoader,
} from './resume';

export const modeCatalog: readonly ModeDefinition[] = [
  {
    id: 'rewrite',
    label: 'Rewrite',
    description:
      'Take over a real NBA team and coach its 82-game season and playoffs. Get graded against what really happened.',
    discovery: {
      homeOrder: 5,
      navigationOrder: 5,
      cta: 'Start a rewrite',
      accent: true,
      artwork: 'images/modes/rewrite.jpg',
      heroArtwork: 'images/heroes/rewrite.png',
      highlights: ['82-Game Season', 'Real History', 'Coach the Run'],
    },
    solo: { href: '/rewrite', warmPlayersIndex: true, loadResume: rewriteResumeLoader },
  },
  {
    id: 'classic',
    label: 'Classic',
    description: '5 rounds. Each assigns a franchise + decade. One reroll each, then build.',
    discovery: {
      homeOrder: 0,
      navigationOrder: 0,
      cta: 'Start classic',
      artwork: 'images/modes/classic.jpg',
      heroArtwork: 'images/heroes/classic.png',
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
    id: 'sandbox',
    label: 'Sandbox',
    description: 'Pick any 5 peak seasons, then play all 30 teams.',
    discovery: {
      homeOrder: 1,
      navigationOrder: 1,
      cta: 'Start sandbox',
      artwork: 'images/modes/sandbox.jpg',
      heroArtwork: 'images/heroes/sandbox.png',
      highlights: ['Any 5 Peak Seasons', 'All 30 Teams', 'No Rules'],
    },
    solo: {
      href: '/sandbox',
      warmPlayersIndex: true,
      history: { href: 'sandbox/history/' },
      loadResume: sandboxResumeLoader,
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
      heroArtwork: 'images/heroes/havoc.png',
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
      heroArtwork: 'images/heroes/cap-rush.png',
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
  {
    id: 'full-court',
    label: 'Full Court',
    description:
      'Regular or Sandbox: draft six to twelve historical players and put your bench to work across an 82-game season and four playoff rounds.',
    discovery: {
      homeOrder: 4,
      navigationOrder: 4,
      cta: 'Start Full Court',
      artwork: 'images/modes/full-court.jpg',
      heroArtwork: 'images/heroes/full-court.png',
      highlights: ['Deep Bench', '6–12 Players', 'Four Playoff Rounds'],
    },
    solo: {
      href: '/full-court',
      history: { href: 'full-court/history/' },
      loadResume: fullCourtResumeLoader,
    },
  },
  {
    id: 'draft-duel',
    label: 'Draft Duel',
    description:
      'Five rounds, eight cards, one pick each round. Both tables reveal together, then a best-of-seven broadcast settles it.',
    discovery: {},
    multiplayer: {
      gameKind: 'draft-duel',
      label: 'Draft Duel',
      routeId: '/draft-duel/room/[roomId]',
      formats: [
        {
          id: 'draft-duel',
          order: 3,
          name: 'Draft Duel',
          category: '5 rounds · Bo7',
          icon: Sparkles,
          image: '/images/multiplayer/draft-duel.jpg',
          format: 'Best of 7',
          description:
            'Five rounds, eight cards, one pick each round. Both tables reveal together, then a best-of-seven broadcast settles it.',
        },
      ],
      load: () =>
        import('../features/draft-duel/mode-adapter').then((module) => module.draftDuelModeAdapter),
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
