<script lang="ts">
  import { page } from '$app/state';
  import {
    franchiseAbbreviation,
    playerExternalIdSchema,
    playerIdSchema,
  } from '@hoop-rush/data-contracts';
  import { buildManifest } from '@hoop-rush/test-fixtures';
  import HoopLegacyRookieBuilderView from '#lib/features/hoop-legacy/HoopLegacyRookieBuilderView.svelte';
  import HoopLegacyUniverseSetupView from '#lib/features/hoop-legacy/HoopLegacyUniverseSetupView.svelte';
  import type {
    HoopLegacyBuilderViewProps,
    HoopLegacyRatingKey,
    HoopLegacyRatingView,
  } from '#lib/features/hoop-legacy/hoop-legacy-builder-view.js';
  import type {
    HoopLegacyEraOptionView,
    HoopLegacyEraTeamView,
  } from '#lib/features/hoop-legacy/hoop-legacy-setup-view.js';

  const manifest = buildManifest();

  function team(franchiseId: string): HoopLegacyEraTeamView {
    const slot = manifest.modernFranchiseSlots.find((entry) => entry.franchiseId === franchiseId);
    if (slot === undefined) throw new Error(`missing ${franchiseId}`);
    return {
      franchiseId,
      teamExternalId: slot.teamExternalId,
      label: slot.displayName,
      abbreviation: franchiseAbbreviation(franchiseId),
    };
  }

  function face(playerId: string, playerExternalId: string, bbref: string) {
    return {
      playerId: playerIdSchema.parse(playerId),
      playerExternalId: playerExternalIdSchema.parse(playerExternalId),
      altIds: { bbref, nbaHeadshotAvailable: true },
    };
  }

  const eras: HoopLegacyEraOptionView[] = [
    {
      id: '1990s',
      label: '1990s',
      startingSeasonLabel: '1990-91',
      seasonLabels: [
        '1990-91',
        '1991-92',
        '1992-93',
        '1993-94',
        '1994-95',
        '1995-96',
        '1996-97',
        '1997-98',
        '1998-99',
        '1999-00',
      ],
      description: 'Hand-checking, post play, and a loaded draft class.',
      teams: [team('bulls'), team('lakers'), team('knicks'), team('jazz')],
      player: {
        ...face('p-893', '893', 'jordami01'),
        displayName: 'Michael Jordan',
        seasonLabel: '1990-91',
        note: 'Scoring wing',
      },
    },
    {
      id: '2000s',
      label: '2000s',
      startingSeasonLabel: '2000-01',
      seasonLabels: [
        '2000-01',
        '2001-02',
        '2002-03',
        '2003-04',
        '2004-05',
        '2005-06',
        '2006-07',
        '2007-08',
        '2008-09',
        '2009-10',
      ],
      description: 'Iso scoring, big-man anchors, and a slower half court.',
      teams: [team('lakers'), team('spurs'), team('pistons'), team('heat')],
      player: {
        ...face('p-406', '406', 'onealsh01'),
        displayName: "Shaquille O'Neal",
        seasonLabel: '2000-01',
        note: 'Interior anchor',
      },
    },
    {
      id: '2010s',
      label: '2010s',
      startingSeasonLabel: '2010-11',
      seasonLabels: [
        '2010-11',
        '2011-12',
        '2012-13',
        '2013-14',
        '2014-15',
        '2015-16',
        '2016-17',
        '2017-18',
        '2018-19',
        '2019-20',
      ],
      description: 'Spacing, switching, and the rise of the three-point wing.',
      teams: [team('heat'), team('warriors'), team('cavaliers'), team('spurs')],
      player: {
        ...face('p-977', '977', 'bryanko01'),
        displayName: 'Kobe Bryant',
        seasonLabel: '2010-11',
        note: 'Shot creator',
      },
    },
    {
      id: '2020s',
      label: 'Modern',
      startingSeasonLabel: '2025-26',
      seasonLabels: ['2025-26'],
      description: 'The latest supported roster and league profile.',
      teams: [team('celtics'), team('thunder'), team('nuggets'), team('spurs')],
      player: {
        ...face('p-1641705', '1641705', 'wembavi01'),
        displayName: 'Victor Wembanyama',
        seasonLabel: '2025-26',
        note: 'Two-way unicorn',
      },
    },
  ];

  const labels: Record<HoopLegacyRatingKey, string> = {
    insideScoring: 'Inside scoring',
    closeShot: 'Close shot',
    midrange: 'Midrange',
    threePoint: 'Three-point',
    freeThrow: 'Free throw',
    ballHandling: 'Ball handling',
    passing: 'Passing',
    offensiveIq: 'Offensive IQ',
    perimeterDefense: 'Perimeter defense',
    steal: 'Steal',
    interiorDefense: 'Interior defense',
    block: 'Block',
    defensiveIq: 'Defensive IQ',
    speed: 'Speed',
    strength: 'Strength',
    vertical: 'Vertical',
    offensiveRebound: 'Offensive rebound',
    defensiveRebound: 'Defensive rebound',
  };

  function rating(key: HoopLegacyRatingKey, value: number): HoopLegacyRatingView {
    return { key, label: labels[key], value, cost: 1, canIncrease: true, canDecrease: true };
  }

  const builderProps: HoopLegacyBuilderViewProps = {
    stage: 'game',
    identity: {
      firstName: 'Malachi',
      lastName: 'Rivers',
      displayName: 'Malachi Rivers',
      age: 19,
      positionLabel: 'SG / PG',
      overall: 78,
      archetypeLabel: 'Scoring creator',
      badgeLabel: 'Lottery project',
    },
    portrait: { src: null, alt: null, initials: 'MR', jerseyNumber: null },
    body: {
      selectedPositionId: 'SG',
      positions: [
        { id: 'PG', label: 'Point guard', available: true },
        { id: 'SG', label: 'Shooting guard', available: true },
        { id: 'SF', label: 'Small forward', available: true },
        { id: 'PF', label: 'Power forward', available: true },
        { id: 'C', label: 'Center', available: true },
      ],
      measurements: [
        {
          id: 'heightInches',
          label: 'Height',
          valueLabel: '6\'6" (1.98 m)',
          input: { value: 78, min: 72, max: 90, step: 1, unit: 'in' },
        },
        {
          id: 'weightLbs',
          label: 'Weight',
          valueLabel: '198 lbs (90 kg)',
          input: { value: 198, min: 160, max: 300, step: 1, unit: 'lb' },
        },
        { id: 'wingspanInches', label: 'Wingspan', valueLabel: '6\'10" (2.08 m)' },
      ],
      bodyTypeLabel: 'Lean athletic',
    },
    budget: {
      remaining: 24,
      total: 120,
      spent: 96,
      ratingCap: 99,
      ratingRange: { min: 25, max: 99 },
      note: 'Each rating point costs one build point. No single rating can pass the cap, and the full build is capped at 120 points.',
    },
    ratingGroups: [
      {
        id: 'scoring',
        label: 'Scoring',
        spent: 34,
        cap: 40,
        ratings: [
          rating('insideScoring', 74),
          rating('closeShot', 76),
          rating('midrange', 80),
          rating('threePoint', 82),
          rating('freeThrow', 77),
        ],
      },
      {
        id: 'playmaking',
        label: 'Playmaking',
        spent: 16,
        cap: 24,
        ratings: [rating('ballHandling', 78), rating('passing', 75), rating('offensiveIq', 76)],
      },
      {
        id: 'defense',
        label: 'Defense',
        spent: 14,
        cap: 30,
        ratings: [
          rating('perimeterDefense', 71),
          rating('steal', 69),
          rating('interiorDefense', 62),
          rating('block', 58),
          rating('defensiveIq', 68),
        ],
      },
      {
        id: 'physical',
        label: 'Physical & glass',
        spent: 24,
        cap: 24,
        ratings: [
          rating('speed', 82),
          rating('strength', 70),
          rating('vertical', 78),
          rating('offensiveRebound', 60),
          rating('defensiveRebound', 64),
        ],
      },
    ],
    scouting: {
      status: 'live',
      statusLabel: 'Live',
      draftRange: { low: 8, high: 14 },
      potentialRange: { low: 86, high: 94 },
      strengths: ['Self-created scoring', 'Perimeter shooting'],
      weaknesses: ['Interior defense'],
      comparisons: [
        {
          face: face('p-201935', '201935', 'hardeja01'),
          displayName: 'James Harden',
          seasonLabel: '2017-18',
          archetypeLabel: 'Scoring creator',
          note: 'Deep range and a strong handle.',
        },
        {
          face: face('p-2037', '2037', 'crawfja01'),
          displayName: 'Jamal Crawford',
          seasonLabel: '2013-14',
          archetypeLabel: 'Shot creator',
          note: 'Offensive fluidity and clutch shot-making.',
        },
      ],
      outlook:
        'Dynamic combo guard with high-level scoring potential and shot creation. Projects as a top-14 pick with All-Star upside if the defensive impact improves.',
      updatedLabel: 'Updated after the latest rating change',
    },
    validation: { valid: true, issues: [] },
    tradeoff: {
      title: 'Tradeoff: shooting investment',
      message:
        'Increasing shooting ratings consumes more of the remaining budget, leaving fewer points for defense, rebounding, and physicals.',
    },
    busy: false,
    error: null,
    leagueLabel: '1990s · 1990-91',
    manifest,
    onStageChange: () => undefined,
    onIdentityChange: () => undefined,
    onPositionChange: () => undefined,
    onMeasurementChange: () => undefined,
    onRatingChange: () => undefined,
    onResetStage: () => undefined,
    onResetBuild: () => undefined,
    onComplete: () => undefined,
    onRetry: () => undefined,
    onRetryScouting: () => undefined,
  };

  const view = $derived(page.url.searchParams.get('view') ?? 'builder');
  const selectedEraId = $derived(page.url.searchParams.get('selected') ?? '1990s');
  const stage = $derived(
    page.url.searchParams.get('stage') as 'player' | 'body' | 'game' | 'future' | null,
  );
  const props = $derived(stage === null ? builderProps : { ...builderProps, stage });
</script>

{#if view === 'setup'}
  <HoopLegacyUniverseSetupView
    {eras}
    selectedEraId={selectedEraId === 'none' ? null : selectedEraId}
    {manifest}
    onSelectEra={() => undefined}
    onContinue={() => undefined}
    onRetry={() => undefined}
    onBack={() => undefined}
  />
{:else}
  <HoopLegacyRookieBuilderView {...props} />
{/if}
