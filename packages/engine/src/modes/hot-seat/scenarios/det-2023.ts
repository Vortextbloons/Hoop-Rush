import { franchiseIdSchema, seasonKeySchema } from '@hoop-rush/data-contracts';
import type { HotSeatScenarioDefinition } from './types.ts';

const team = (value: string) => franchiseIdSchema.parse(value);

export const DET_2023_SCENARIO: HotSeatScenarioDefinition = {
  id: 'det-2023',
  title: 'Start With Nothing',
  premise:
    '2023: ownership wipes the slate. Detroit opens with twelve veteran-minimum strangers graded around 40 overall — no stars, no bad contracts, no owed picks. Spend the cap room, draft your way out, and win a playoff series in four years.',
  seasonYear: 2023,
  seasonKey: seasonKeySchema.parse('2023-24'),
  userTeamId: team('pistons'),
  clockYears: 4,
  mandate: {
    kind: 'win-playoff-series',
    label: 'Win a Playoff Series From Nothing',
    description:
      'Rebuild from a twelve-man 40-overall minimum-salary roster and win a playoff series inside the 4-year window.',
    targetWins: null,
    targetPlayoffs: null,
    targetTitles: null,
    targetSeriesWins: 1,
  },
  goal: { playoffSeriesWins: 1 },
  featuredPlayerNames: ['Eddie Brickman', 'Tommy Vance', 'Ray Kowalski', 'Hank Delaney'],
  rosterMoves: [],
  contractSpecs: [],
  pickObligations: [
    {
      kind: 'pick',
      draftYear: 2024,
      round: 1,
      originalTeamId: team('pistons'),
      ownerTeamId: team('pistons'),
      protection: 'unprotected',
      note: 'Detroit kept its own 2024 first — fully unprotected, no debt on the books.',
    },
    {
      kind: 'pick',
      draftYear: 2025,
      round: 1,
      originalTeamId: team('pistons'),
      ownerTeamId: team('pistons'),
      protection: 'unprotected',
      note: 'Detroit kept its own 2025 first unprotected.',
    },
  ],
  customUserRoster: { overallTarget: 40, rosterSize: 12 },
  dataNotes: [
    'The user roster is custom-made, not historical: the real 2023-24 Pistons are discarded and replaced with twelve seeded synthetic veterans at ~40 overall on one-year veteran-minimum contracts (see buildScenarioCustomUserRoster).',
    'The rest of the league is the real 2023-24 catalog; Detroit simply brought strangers to a gunfight.',
    'Clean sheet by design: every contract expires after year one, the payroll sits far below the cap line, and Detroit owes no picks — losing early is draft equity, not debt.',
  ],
};
