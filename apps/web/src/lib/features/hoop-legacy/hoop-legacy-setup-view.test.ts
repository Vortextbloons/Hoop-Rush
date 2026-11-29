import { describe, expect, test } from 'bun:test';
import {
  franchiseAbbreviation,
  playerExternalIdSchema,
  playerIdSchema,
  type HoopRushManifest,
} from '@hoop-rush/data-contracts';
import { buildManifest } from '@hoop-rush/test-fixtures';
import { render } from 'svelte/server';
import HoopLegacyUniverseSetupView from './HoopLegacyUniverseSetupView.svelte';
import {
  hoopLegacyEraSeasonCount,
  hoopLegacyEraSeasonRange,
  type HoopLegacyEraOptionView,
  type HoopLegacyEraTeamView,
} from './hoop-legacy-setup-view.js';

const MANIFEST = buildManifest();

function team(franchiseId: string): HoopLegacyEraTeamView {
  const slot = MANIFEST.modernFranchiseSlots.find((entry) => entry.franchiseId === franchiseId);
  if (slot === undefined) throw new Error(`missing fixture franchise ${franchiseId}`);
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

const ERAS: readonly HoopLegacyEraOptionView[] = [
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

function renderSetup(
  overrides: Partial<{
    selectedEraId: string | null;
    manifest: HoopRushManifest | null;
    busy: boolean;
    error: { message: string; recoverable: boolean } | null;
  }> = {},
): string {
  return render(HoopLegacyUniverseSetupView, {
    props: {
      eras: ERAS,
      selectedEraId: overrides.selectedEraId ?? null,
      manifest: overrides.manifest === undefined ? MANIFEST : overrides.manifest,
      busy: overrides.busy ?? false,
      error: overrides.error ?? null,
      onSelectEra: () => undefined,
      onContinue: () => undefined,
      onRetry: () => undefined,
      onBack: () => undefined,
    },
  }).body;
}

describe('HoopLegacyUniverseSetupView', () => {
  test('offers the four real starting eras with exact packaged season labels', () => {
    const body = renderSetup();

    expect(body).toContain('Choose your starting era');
    expect(body).toContain('1990s');
    expect(body).toContain('2000s');
    expect(body).toContain('2010s');
    expect(body).toContain('Modern');
    expect(body).toContain('1990-91');
    expect(body).toContain('1999-00');
    expect(body).toContain('2000-01');
    expect(body).toContain('2009-10');
    expect(body).toContain('2010-11');
    expect(body).toContain('2019-20');
    expect(body).toContain('2025-26');
    expect(body).toContain('10 seasons');
    expect(body).toContain('1 season');
  });

  test('shows real team marks and representative player headshots when supplied', () => {
    const body = renderSetup();

    expect(body).toContain(
      'Featured teams: Chicago Bulls, Los Angeles Lakers, New York Knicks, Utah Jazz',
    );
    expect(body).toContain('CHI');
    expect(body).toContain('Michael Jordan');
    expect(body).toContain('1990-91 · Scoring wing');
    expect(body).toContain('Victor Wembanyama');
    expect(body).toContain('2025-26 · Two-way unicorn');
  });

  test('marks the selected era and enables the next action', () => {
    const body = renderSetup({ selectedEraId: '1990s' });
    const continueButton = body.slice(
      body.lastIndexOf('<button', body.indexOf('Continue to player builder')),
    );

    expect(body).toContain('data-selected="true"');
    expect(body).toContain('checked');
    expect(body).toContain('Selected');
    expect(body).toContain('1990s universe');
    expect(body).toContain('Starts 1990-91');
    expect(continueButton).not.toContain('disabled');
  });

  test('requires a selection and keeps the reason visible', () => {
    const body = renderSetup();

    expect(body).toContain('No era selected');
    expect(body).toContain('Choose an era to continue.');
    const continueButton = body.slice(
      body.lastIndexOf('<button', body.indexOf('Continue to player builder')),
    );

    expect(continueButton).toContain('disabled');
  });

  test('disables an unavailable era and explains why', () => {
    const eras = ERAS.map((era) =>
      era.id === '2000s'
        ? { ...era, available: false, unavailableReason: 'The 2000s roster failed validation.' }
        : era,
    );
    const body = render(HoopLegacyUniverseSetupView, {
      props: {
        eras,
        selectedEraId: null,
        manifest: MANIFEST,
        onSelectEra: () => undefined,
        onContinue: () => undefined,
      },
    }).body;

    expect(body).toContain('Unavailable');
    expect(body).toContain('The 2000s roster failed validation.');
    expect(body).toContain('disabled');
  });

  test('announces busy setup and presents a recovery alert', () => {
    const busyBody = renderSetup({ selectedEraId: '2010s', busy: true });

    expect(busyBody).toContain('aria-busy="true"');
    expect(busyBody).toContain('Preparing the league snapshot');
    expect(busyBody).toContain('role="status"');

    const errorBody = renderSetup({
      selectedEraId: '2010s',
      error: { message: 'The 2010s roster package is missing.', recoverable: true },
    });

    expect(errorBody).toContain('role="alert"');
    expect(errorBody).toContain('The 2010s roster package is missing.');
    expect(errorBody).toContain('Try again');
  });

  test('summarizes season data without inventing labels', () => {
    expect(hoopLegacyEraSeasonCount(ERAS[0] as HoopLegacyEraOptionView)).toBe(10);
    expect(hoopLegacyEraSeasonRange(ERAS[0] as HoopLegacyEraOptionView)).toBe('1990-91 – 1999-00');
    expect(hoopLegacyEraSeasonRange(ERAS[3] as HoopLegacyEraOptionView)).toBe('2025-26');
  });
});
