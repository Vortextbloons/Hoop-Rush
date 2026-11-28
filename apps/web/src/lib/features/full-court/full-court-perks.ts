import type {
  FullCourtCampFocus,
  FullCourtFilmExploit,
  FullCourtPerkCategory,
  FullCourtReportKind,
} from '@hoop-rush/data-contracts';

export interface FullCourtPerkPresentation {
  readonly title: string;
  readonly description: string;
  readonly category: FullCourtPerkCategory;
}

export const FULL_COURT_PERK_PRESENTATION: Readonly<
  Record<FullCourtReportKind, FullCourtPerkPresentation>
> = {
  'player-scouting': {
    title: 'Scouting',
    category: 'draft',
    description:
      'Reveal playstyle, tendencies, ratings, and roles on every draft card and in the inspector.',
  },
  'extra-board': {
    title: 'Extra Board',
    category: 'draft',
    description: 'Draw ten cards per round instead of eight.',
  },
  'second-opinion': {
    title: 'Second Opinion',
    category: 'draft',
    description: 'Three draft-board rerolls, each a fresh set of offers.',
  },
  'lineup-fit': {
    title: 'Front Office',
    category: 'roster',
    description: 'Roster fit all run, plus one post-draft swap for an equal-or-cheaper player.',
  },
  'training-camp': {
    title: 'Training Camp',
    category: 'season',
    description: 'Pick a season-long focus and run a sandbox scrimmage before the opener.',
  },
  'insurance-policy': {
    title: 'Insurance Policy',
    category: 'season',
    description: 'Negate the next time-loss injury. Recharges every 20 games or 6 playoff games.',
  },
  'sports-science': {
    title: 'Sports Science',
    category: 'season',
    description: '+25% between-game energy recovery and −10% cumulative load.',
  },
  'opponent-film': {
    title: 'Film Room',
    category: 'tactics',
    description: 'One declared exploit per 10 games and one per playoff series.',
  },
  'home-fortress': {
    title: 'Home Fortress',
    category: 'tactics',
    description:
      'Opponents shoot 3% worse from the line and turn it over more in your building. Extra recovery day at home.',
  },
};

export const FULL_COURT_PERK_CATEGORY_LABELS: Readonly<Record<FullCourtPerkCategory, string>> = {
  draft: 'Draft',
  roster: 'Roster',
  season: 'Season',
  tactics: 'Tactics',
};

export const FULL_COURT_CAMP_FOCUS_PRESENTATION: Readonly<
  Record<FullCourtCampFocus, { readonly title: string; readonly description: string }>
> = {
  conditioning: {
    title: 'Conditioning',
    description: '+25% between-game recovery and −10% cumulative load.',
  },
  fundamentals: {
    title: 'Fundamentals',
    description: '−8% turnover rate for the season.',
  },
  chemistry: {
    title: 'Chemistry',
    description: '+5% ball movement and +2 passing for the season.',
  },
};

export const FULL_COURT_FILM_EXPLOIT_PRESENTATION: Readonly<
  Record<FullCourtFilmExploit, { readonly title: string; readonly description: string }>
> = {
  'dare-shooter': {
    title: 'Dare the shooter',
    description: 'Their weakest high-minute shooter loses 6 three-point rating.',
  },
  'ice-pick-and-roll': {
    title: 'Ice the P&R',
    description: 'Their ball-handlers add 3% turnover rate.',
  },
  'crash-glass': {
    title: 'Crash the glass',
    description: '+5 offensive rebound and −2 transition defense for your team.',
  },
};

export function fullCourtPerkPriceLabel(millions: string, priceDollars: number): string {
  return priceDollars === 0 ? 'Free' : millions;
}

export const FULL_COURT_FILM_REFRESH_GAMES = 10;
export const FULL_COURT_INSURANCE_REFRESH_GAMES = 20;
export const FULL_COURT_INSURANCE_REFRESH_PLAYOFF_GAMES = 6;
