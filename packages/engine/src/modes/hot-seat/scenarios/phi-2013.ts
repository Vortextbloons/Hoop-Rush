import { franchiseIdSchema, seasonKeySchema } from '@hoop-rush/data-contracts';
import type { HotSeatScenarioDefinition } from './types.ts';

const team = (value: string) => franchiseIdSchema.parse(value);

export const PHI_2013_SCENARIO: HotSeatScenarioDefinition = {
  id: 'phi-2013',
  title: 'The Process',
  premise:
    '2013: the teardown starts. Stockpile picks, develop Michael Carter-Williams and Nerlens Noel, and turn draft capital into a playoff series win inside four years.',
  seasonYear: 2013,
  seasonKey: seasonKeySchema.parse('2013-14'),
  userTeamId: team('sixers'),
  clockYears: 4,
  mandate: {
    kind: 'win-playoff-series',
    label: 'Win a Playoff Series Through the Draft',
    description:
      'Stockpile picks, develop the young core, and win a playoff series inside the 4-year window.',
    targetWins: null,
    targetPlayoffs: null,
    targetTitles: null,
    targetSeriesWins: 1,
  },
  goal: { playoffSeriesWins: 1 },
  featuredPlayerNames: ['Michael Carter-Williams', 'Nerlens Noel', 'Thaddeus Young', 'Evan Turner'],
  rosterMoves: [
    {
      kind: 'move-player',
      playerName: 'Evan Turner',
      fromTeamId: team('pacers'),
      toTeamId: team('sixers'),
      note: 'Raw season data assigns Turner to Indiana (February 2014 trade); opening-night 2013-14 he is a Sixer.',
    },
    {
      kind: 'move-player',
      playerName: 'Spencer Hawes',
      fromTeamId: team('cavaliers'),
      toTeamId: team('sixers'),
      note: 'Raw season data assigns Hawes to Cleveland (February 2014 trade); opening-night 2013-14 he is a Sixer.',
    },
  ],
  contractSpecs: [
    {
      playerName: 'Michael Carter-Williams',
      salaryDollars: 2_185_000,
      yearsRemaining: 4,
      optionType: 'team',
      rookieScale: true,
      birdRights: false,
    },
    {
      playerName: 'Nerlens Noel',
      salaryDollars: 3_033_000,
      yearsRemaining: 4,
      optionType: 'team',
      rookieScale: true,
      birdRights: false,
    },
    {
      playerName: 'Thaddeus Young',
      salaryDollars: 8_850_000,
      yearsRemaining: 2,
      optionType: 'player',
      rookieScale: false,
      birdRights: true,
    },
    {
      playerName: 'Evan Turner',
      salaryDollars: 6_679_000,
      yearsRemaining: 1,
      optionType: 'team',
      rookieScale: true,
      birdRights: false,
    },
    {
      playerName: 'Spencer Hawes',
      salaryDollars: 6_600_000,
      yearsRemaining: 1,
      optionType: 'none',
      rookieScale: false,
      birdRights: true,
    },
    {
      playerName: 'Jason Richardson',
      salaryDollars: 6_900_000,
      yearsRemaining: 2,
      optionType: 'player',
      rookieScale: false,
      birdRights: false,
    },
  ],
  pickObligations: [
    {
      kind: 'pick',
      draftYear: 2014,
      round: 1,
      originalTeamId: team('kings'),
      ownerTeamId: team('sixers'),
      protection: 'lottery',
      note: 'Sacramento owed Philadelphia a top-10 protected first (collapsed to the lottery band; protection rolled forward in reality).',
    },
    {
      kind: 'pick',
      draftYear: 2015,
      round: 1,
      originalTeamId: team('lakers'),
      ownerTeamId: team('sixers'),
      protection: 'lottery',
      note: 'Los Angeles owed Philadelphia a top-14 protected first (Bynum trade chain; rolled forward in reality).',
    },
    {
      kind: 'pick',
      draftYear: 2014,
      round: 1,
      originalTeamId: team('sixers'),
      ownerTeamId: team('sixers'),
      protection: 'unprotected',
      note: 'Philadelphia kept its own 2014 first unprotected.',
    },
  ],
  dataNotes: [
    'Starting roster is the real 2013-14 Sixers. Noel is included from the catalog raw roster even though he redshirted the real season with a knee injury; expect him available immediately here.',
    'Philadelphia own picks are unprotected, preserving the incentive to lose early and draft high.',
    'Contract specs cover the real core; remaining roster salaries are era-band approximations.',
  ],
};
