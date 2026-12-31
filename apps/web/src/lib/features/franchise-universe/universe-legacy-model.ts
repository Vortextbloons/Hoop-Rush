import type {
  UniverseAwardWinner,
  UniverseDraftLedgerEntry,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { collectUniverseRunMetrics } from '@hoop-rush/engine';
import {
  showsOwnerPressure,
  userRecordOf,
  userTeamOf,
  variantOfRun,
} from './universe-presentation.ts';

export interface SeasonRecordRow {
  readonly seasonKey: string;
  readonly wins: number;
  readonly losses: number;
  readonly pct: number;
  readonly isCurrent: boolean;
}

export interface TitleSeasonRow {
  readonly seasonKey: string;
  readonly wins: number;
  readonly losses: number;
  readonly isCurrent: boolean;
}

export interface FinalsTripRow {
  readonly seasonKey: string;
  readonly result: 'Champion' | 'Finals';
  readonly isCurrent: boolean;
}

export interface UserAwardWinnerRow {
  readonly key: string;
  readonly seasonKey: string;
  readonly award: UniverseAwardWinner;
}

export interface AllTimeRecord {
  readonly wins: number;
  readonly losses: number;
  readonly pct: number | null;
}

type RunRecord = Pick<UniverseState, 'seasonKey' | 'userTeamId' | 'history' | 'playoffs'>;
type ArchiveEntry = UniverseState['history'][number];

const GRADE_ORDER: readonly string[] = [
  'A+',
  'A',
  'A-',
  'B+',
  'B',
  'B-',
  'C+',
  'C',
  'C-',
  'D',
  'F',
];

export function gradeRank(grade: string): number {
  const index = GRADE_ORDER.indexOf(grade);
  return index === -1 ? GRADE_ORDER.length : index;
}

export function winPctText(pct: number | null): string {
  if (pct === null) return '—';
  return pct.toFixed(3).replace(/^0/, '');
}

export function recordPctText(wins: number, losses: number): string {
  const games = wins + losses;
  return games > 0 ? winPctText(wins / games) : '—';
}

export function archiveResultOf(archive: ArchiveEntry, wonTitle: boolean): string {
  if (wonTitle) return 'champion';
  if (archive.userPlayoffFinish === 'finals') return 'finals';
  if (archive.userPlayoffFinish === 'missed') return 'missed';
  return 'playoffs';
}

export function seasonRowOf(
  seasonKey: string,
  wins: number,
  losses: number,
  isCurrent: boolean,
): SeasonRecordRow | null {
  const games = wins + losses;
  if (games <= 0) return null;
  return { seasonKey, wins, losses, pct: wins / games, isCurrent };
}

export function seasonRowsOf(
  run: Pick<UniverseState, 'history' | 'seasonKey'>,
  currentRecord: { readonly wins: number; readonly losses: number },
  currentSeasonArchived: boolean,
): readonly SeasonRecordRow[] {
  const rows: SeasonRecordRow[] = [];
  for (const archive of run.history) {
    const row = seasonRowOf(
      archive.seasonKey,
      archive.userRegularWins,
      archive.userRegularLosses,
      false,
    );
    if (row !== null) rows.push(row);
  }
  const current = seasonRowOf(run.seasonKey, currentRecord.wins, currentRecord.losses, true);
  if (current !== null && !currentSeasonArchived) rows.push(current);
  return rows;
}

export function bestSeasonOf(rows: readonly SeasonRecordRow[]): SeasonRecordRow | null {
  if (rows.length === 0) return null;
  return (
    [...rows].sort(
      (left, right) =>
        right.pct - left.pct ||
        right.wins - left.wins ||
        left.losses - right.losses ||
        left.seasonKey.localeCompare(right.seasonKey),
    )[0] ?? null
  );
}

export function worstSeasonOf(rows: readonly SeasonRecordRow[]): SeasonRecordRow | null {
  if (rows.length === 0) return null;
  return (
    [...rows].sort(
      (left, right) =>
        left.pct - right.pct ||
        left.wins - right.wins ||
        right.losses - left.losses ||
        left.seasonKey.localeCompare(right.seasonKey),
    )[0] ?? null
  );
}

export function titleSeasonsOf(
  run: Pick<UniverseState, 'history' | 'seasonKey' | 'userTeamId'>,
  currentRecord: { readonly wins: number; readonly losses: number },
  liveChampion: boolean,
): readonly TitleSeasonRow[] {
  const rows: TitleSeasonRow[] = [];
  for (const archive of run.history) {
    if (archive.championTeamId !== run.userTeamId) continue;
    rows.push({
      seasonKey: archive.seasonKey,
      wins: archive.userRegularWins,
      losses: archive.userRegularLosses,
      isCurrent: false,
    });
  }
  if (liveChampion) {
    rows.push({
      seasonKey: run.seasonKey,
      wins: currentRecord.wins,
      losses: currentRecord.losses,
      isCurrent: true,
    });
  }
  return rows;
}

export function finalsSeasonsOf(
  run: RunRecord,
  liveChampion: boolean,
  liveFinalsTrip: boolean,
): readonly FinalsTripRow[] {
  const rows: FinalsTripRow[] = [];
  for (const archive of run.history) {
    if (archive.userPlayoffFinish !== 'finals' && archive.userPlayoffFinish !== 'champion') {
      continue;
    }
    rows.push({
      seasonKey: archive.seasonKey,
      result: archive.championTeamId === run.userTeamId ? 'Champion' : 'Finals',
      isCurrent: false,
    });
  }
  if (liveFinalsTrip) {
    rows.push({
      seasonKey: run.seasonKey,
      result: liveChampion ? 'Champion' : 'Finals',
      isCurrent: true,
    });
  }
  return rows;
}

export function allTimeRecordOf(careerMetrics: {
  readonly totalWins: number;
  readonly totalLosses: number;
}): AllTimeRecord {
  const { totalWins: wins, totalLosses: losses } = careerMetrics;
  const games = wins + losses;
  return { wins, losses, pct: games > 0 ? wins / games : null };
}

export function allTimeNoteOf(input: {
  readonly run: Pick<UniverseState, 'history' | 'seasonKey'>;
  readonly careerMetrics: { readonly seasonsAssessed: number };
  readonly currentRecord: { readonly wins: number; readonly losses: number };
  readonly currentSeasonArchived: boolean;
  readonly evictedSeasons: number;
  readonly allTimeRecord: AllTimeRecord;
}): string {
  const { run, careerMetrics, currentRecord, currentSeasonArchived, evictedSeasons } = input;
  const archived = run.history.length;
  const currentGames = currentSeasonArchived ? 0 : currentRecord.wins + currentRecord.losses;
  const pct = winPctText(input.allTimeRecord.pct);
  if (careerMetrics.seasonsAssessed === 0) {
    return `${pct} · Current season ${run.seasonKey}`;
  }
  const parts: string[] = [];
  if (evictedSeasons > 0) {
    parts.push(`${String(evictedSeasons)} earlier ${evictedSeasons === 1 ? 'season' : 'seasons'}`);
  }
  if (archived > 0) {
    parts.push(`${String(archived)} archived ${archived === 1 ? 'season' : 'seasons'}`);
  }
  if (currentGames > 0) {
    parts.push(`${run.seasonKey} current`);
  }
  return parts.length > 0
    ? `${pct} · ${parts.join(' + ')}`
    : `${pct} · Current season ${run.seasonKey}`;
}

export function stretchBadgesOf(run: Pick<UniverseState, 'header'>) {
  return run.header.stretchBadges.length > 0
    ? run.header.stretchBadges
    : run.header.stretchBadge !== null
      ? [run.header.stretchBadge]
      : [];
}

export function bestReviewOf(seatAssessments: UniverseState['seatAssessments']) {
  if (seatAssessments.length === 0) return null;
  return (
    [...seatAssessments].sort(
      (left, right) => right.score - left.score || gradeRank(left.grade) - gradeRank(right.grade),
    )[0] ?? null
  );
}

export function draftPicksOf(
  gmLedger: UniverseState['gmLedger'],
): readonly UniverseDraftLedgerEntry[] {
  const picks: UniverseDraftLedgerEntry[] = [];
  for (const entry of gmLedger) {
    if (entry.kind === 'draft-pick') picks.push(entry);
  }
  picks.reverse();
  return picks;
}

export function userAwardWinnersOf(
  reversedHistory: readonly ArchiveEntry[],
  userTeamId: string,
): readonly UserAwardWinnerRow[] {
  const rows: UserAwardWinnerRow[] = [];
  for (const archive of reversedHistory) {
    for (const award of archive.awards) {
      if (award.teamId !== userTeamId) continue;
      rows.push({
        key: `${archive.seasonKey}:${award.awardId}:${award.playerId ?? award.displayName ?? award.teamId}`,
        seasonKey: archive.seasonKey,
        award,
      });
    }
  }
  return rows;
}

export function buildUniverseLegacyModel(run: UniverseState) {
  const userTeam = userTeamOf(run);
  const currentRecord = userRecordOf(run);
  const reversedHistory = [...run.history].reverse();
  const currentSeasonArchived = run.history.some((archive) => archive.seasonKey === run.seasonKey);
  const assessmentsBySeason = new Map(
    run.seatAssessments.map((assessment) => [assessment.seasonKey, assessment]),
  );

  // Durable career accounting: engine careerTotals (evicted archives folded
  // in once detailed history is bounded) + retained archives + current
  // season when it is not archived yet. Single owner in the engine, shared
  // with mandate/report-card math; these tiles must not re-derive partially.
  const careerMetrics = collectUniverseRunMetrics(run, {
    includeCurrentSeason: !currentSeasonArchived,
  });
  // Owner pressure (seat assessments, firing, scenario records) is the Hot
  // Seat challenge's chrome only; Franchise and Fantasy Draft runs must
  // not show ownership-review surfaces.
  const ownerPressure = showsOwnerPressure(variantOfRun(run));
  const evictedSeasons = run.careerTotals?.seasons ?? 0;
  const evictedTitles = run.careerTotals?.titles ?? 0;

  const allTimeRecord = allTimeRecordOf(careerMetrics);
  const allTimeNote = allTimeNoteOf({
    run,
    careerMetrics,
    currentRecord,
    currentSeasonArchived,
    evictedSeasons,
    allTimeRecord,
  });

  const seasonRows = seasonRowsOf(run, currentRecord, currentSeasonArchived);
  const bestSeason = bestSeasonOf(seasonRows);
  const worstSeason = worstSeasonOf(seasonRows);

  const liveChampion = run.playoffs?.championTeamId === run.userTeamId && !currentSeasonArchived;
  const titleSeasons = titleSeasonsOf(run, currentRecord, liveChampion);
  const liveFinalsTrip =
    !currentSeasonArchived &&
    (liveChampion ||
      run.playoffs?.userFinish === 'finals' ||
      run.playoffs?.userFinish === 'champion');
  const finalsSeasons = finalsSeasonsOf(run, liveChampion, liveFinalsTrip);

  const bestReview = bestReviewOf(run.seatAssessments);
  const draftPicks = draftPicksOf(run.gmLedger);
  const userAwardWinners = userAwardWinnersOf(reversedHistory, run.userTeamId);

  return {
    userTeam,
    currentRecord,
    reversedHistory,
    currentSeasonArchived,
    assessmentsBySeason,
    careerMetrics,
    ownerPressure,
    evictedSeasons,
    evictedTitles,
    allTimeRecord,
    allTimeNote,
    seasonRows,
    bestSeason,
    worstSeason,
    liveChampion,
    titleSeasons,
    championshipCount: careerMetrics.titles,
    liveFinalsTrip,
    finalsTrips: careerMetrics.finals,
    finalsSeasons,
    playoffAppearances: careerMetrics.playoffBerths,
    totalSeriesWins: careerMetrics.seriesWins,
    bestReview,
    draftPicks,
    userAwardWinners,
    stretchBadges: stretchBadgesOf(run),
  };
}
