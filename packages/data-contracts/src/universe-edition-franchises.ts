import { z } from 'zod';
export const universeEditionConferenceSchema = z.enum(['east', 'west']);
export type UniverseEditionConference = z.infer<typeof universeEditionConferenceSchema>;

export const universeEditionFranchiseSchema = z
  .object({
    franchiseId: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9][a-z0-9._:-]*$/),
    displayName: z.string().min(1).max(96),
    abbreviation: z.string().min(1).max(8),
    conference: universeEditionConferenceSchema,
  })
  .strict();
export type UniverseEditionFranchise = z.infer<typeof universeEditionFranchiseSchema>;

const FRANCHISES: readonly UniverseEditionFranchise[] = [
  { franchiseId: 'celtics', displayName: 'Boston Celtics', abbreviation: 'BOS', conference: 'east' },
  { franchiseId: 'nets', displayName: 'Brooklyn Nets', abbreviation: 'BKN', conference: 'east' },
  { franchiseId: 'knicks', displayName: 'New York Knicks', abbreviation: 'NYK', conference: 'east' },
  { franchiseId: 'sixers', displayName: 'Philadelphia 76ers', abbreviation: 'PHI', conference: 'east' },
  { franchiseId: 'raptors', displayName: 'Toronto Raptors', abbreviation: 'TOR', conference: 'east' },
  { franchiseId: 'bulls', displayName: 'Chicago Bulls', abbreviation: 'CHI', conference: 'east' },
  { franchiseId: 'cavaliers', displayName: 'Cleveland Cavaliers', abbreviation: 'CLE', conference: 'east' },
  { franchiseId: 'pistons', displayName: 'Detroit Pistons', abbreviation: 'DET', conference: 'east' },
  { franchiseId: 'pacers', displayName: 'Indiana Pacers', abbreviation: 'IND', conference: 'east' },
  { franchiseId: 'bucks', displayName: 'Milwaukee Bucks', abbreviation: 'MIL', conference: 'east' },
  { franchiseId: 'hawks', displayName: 'Atlanta Hawks', abbreviation: 'ATL', conference: 'east' },
  { franchiseId: 'hornets', displayName: 'Charlotte Hornets', abbreviation: 'CHA', conference: 'east' },
  { franchiseId: 'heat', displayName: 'Miami Heat', abbreviation: 'MIA', conference: 'east' },
  { franchiseId: 'magic', displayName: 'Orlando Magic', abbreviation: 'ORL', conference: 'east' },
  { franchiseId: 'wizards', displayName: 'Washington Wizards', abbreviation: 'WAS', conference: 'east' },
  { franchiseId: 'nuggets', displayName: 'Denver Nuggets', abbreviation: 'DEN', conference: 'west' },
  { franchiseId: 'timberwolves', displayName: 'Minnesota Timberwolves', abbreviation: 'MIN', conference: 'west' },
  { franchiseId: 'thunder', displayName: 'Oklahoma City Thunder', abbreviation: 'OKC', conference: 'west' },
  { franchiseId: 'blazers', displayName: 'Portland Trail Blazers', abbreviation: 'POR', conference: 'west' },
  { franchiseId: 'jazz', displayName: 'Utah Jazz', abbreviation: 'UTA', conference: 'west' },
  { franchiseId: 'warriors', displayName: 'Golden State Warriors', abbreviation: 'GSW', conference: 'west' },
  { franchiseId: 'clippers', displayName: 'LA Clippers', abbreviation: 'LAC', conference: 'west' },
  { franchiseId: 'lakers', displayName: 'Los Angeles Lakers', abbreviation: 'LAL', conference: 'west' },
  { franchiseId: 'suns', displayName: 'Phoenix Suns', abbreviation: 'PHX', conference: 'west' },
  { franchiseId: 'kings', displayName: 'Sacramento Kings', abbreviation: 'SAC', conference: 'west' },
  { franchiseId: 'mavericks', displayName: 'Dallas Mavericks', abbreviation: 'DAL', conference: 'west' },
  { franchiseId: 'rockets', displayName: 'Houston Rockets', abbreviation: 'HOU', conference: 'west' },
  { franchiseId: 'grizzlies', displayName: 'Memphis Grizzlies', abbreviation: 'MEM', conference: 'west' },
  { franchiseId: 'pelicans', displayName: 'New Orleans Pelicans', abbreviation: 'NOP', conference: 'west' },
  { franchiseId: 'spurs', displayName: 'San Antonio Spurs', abbreviation: 'SAS', conference: 'west' },
];

export const UNIVERSE_EDITION_FRANCHISES: readonly UniverseEditionFranchise[] = Object.freeze(
  FRANCHISES.map((franchise) => universeEditionFranchiseSchema.parse(franchise)),
);
export const UNIVERSE_EDITION_FRANCHISE_IDS: readonly string[] = Object.freeze(
  UNIVERSE_EDITION_FRANCHISES.map((franchise) => franchise.franchiseId),
);
const franchiseById = new Map(UNIVERSE_EDITION_FRANCHISES.map((franchise) => [franchise.franchiseId, franchise]));

export function universeEditionFranchiseOf(franchiseId: string): UniverseEditionFranchise {
  const franchise = franchiseById.get(franchiseId);
  if (franchise === undefined) throw new Error(`universe edition: unknown franchise ${franchiseId}`);
  return franchise;
}
