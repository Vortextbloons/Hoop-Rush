import type {
  UniverseCareerEventKind,
  UniverseCareerHonor,
  UniverseCareerStatLine,
  UniverseDevelopmentStats,
  UniversePlayer,
  UniversePlayerSeasonStats,
  UniverseState,
} from '@hoop-rush/data-contracts';
import { buildUniverseDevelopmentStats, universeRegularStatsRows } from '@hoop-rush/engine';
import { formatSigned } from '#lib/format.js';
import { formatImpact } from '#lib/player-impact.js';
import { seasonLineOf } from './universe-league.ts';
import {
  playerProfileDeltaLabel,
  previousSeasonKeyOf,
  type PlayerProfileDevelopment,
  type PlayerProfileDevelopmentRow,
  type PlayerProfileRatingGroup,
} from './universe-player-profile.ts';
import type { PlayerProfileCareerChart, PlayerProfileChartKey, PlayerProfileChartPoint } from './universe-profile-charts.ts';

export type PlayerProfileDevelopmentView = 'overview' | PlayerProfileChartKey;

export interface PlayerProfileOverviewTile {
  readonly key: 'two-way' | 'impact' | 'scoring' | 'shooting';
  readonly label: string;
  readonly value: string;
  readonly detail: string;
  readonly tone: 'positive' | 'negative' | 'neutral';
  readonly cta: string;
}

export interface PlayerProfileSeriesTrend {
  readonly latest: PlayerProfileChartPoint;
  readonly delta: number | null;
  readonly first: PlayerProfileChartPoint;
}

export type PlayerProfilePatienceTone = 'default' | 'positive' | 'warning' | 'negative';

/** Hero labels the portrait badge / contract strip already carry. */
const PROFILE_HERO_SUPPRESSED_LABELS: ReadonlySet<string> = new Set(['Bird rights', 'Team option', 'Player option']);

/**
 * Hero tags minus the suppressed contract labels and, when a tier badge is
 * shown, the Starter/Reserve tag it already states.
 */
export function playerProfileHeroTagsOf<T extends { readonly label: string }>(tags: readonly T[], tierLabel: string | null): T[] {
  return tags.filter(
    (tag) =>
      !PROFILE_HERO_SUPPRESSED_LABELS.has(tag.label) && !(tierLabel !== null && (tag.label === 'Starter' || tag.label === 'Reserve')),
  );
}

/** Flavor chips that do not repeat a kept hero tag or a suppressed contract label. */
export function playerProfileHeroChipsOf<T extends { readonly label: string }>(
  chips: readonly T[],
  heroTags: readonly { readonly label: string }[],
): T[] {
  return chips.filter((chip) => !heroTags.some((tag) => tag.label === chip.label) && !PROFILE_HERO_SUPPRESSED_LABELS.has(chip.label));
}

export function playerProfileDemandStageLine(demandStage: UniversePlayer['demandStage']): string | null {
  switch (demandStage) {
    case 'formal-demand':
      return 'Formal trade demand — his patience sits in the market band.';
    case 'press-leak':
      return 'Press leak — the frustration is going public.';
    case 'role-pushback':
      return 'Pushing back on his role and minutes.';
    case 'grumbling':
      return 'Grumbling — the mood is sliding.';
    default:
      return null;
  }
}

export function playerProfilePatienceTone(patience: number | null): PlayerProfilePatienceTone {
  if (patience === null) return 'default';
  if (patience >= 65) return 'positive';
  if (patience >= 45) return 'warning';
  return 'negative';
}

export function playerProfileRatingColumnsOf(
  groups: readonly PlayerProfileRatingGroup[],
): readonly [readonly PlayerProfileRatingGroup[], readonly PlayerProfileRatingGroup[]] {
  return [
    groups.filter(
      (group) => group.key === 'scoring' || group.key === 'shot-profile' || group.key === 'finishing' || group.key === 'playmaking',
    ),
    groups.filter((group) => group.key === 'defense' || group.key === 'rebounding' || group.key === 'athleticism'),
  ];
}

export function playerProfileCurrentDevelopmentStatsOf(
  state: UniverseState,
  playerId: UniversePlayer['playerId'],
  impactRow: { readonly index: number; readonly offense: number; readonly defense: number } | null,
): UniverseDevelopmentStats | null {
  return buildUniverseDevelopmentStats(seasonLineOf(universeRegularStatsRows(state), playerId), impactRow);
}

export function playerProfilePriorSeasonStatsOf(
  seasonKey: string,
  priorRegularStats: readonly UniversePlayerSeasonStats[] | undefined,
  playerId: UniversePlayer['playerId'],
): Map<string, UniverseDevelopmentStats> {
  const empty = new Map<string, UniverseDevelopmentStats>();
  const priorKey = previousSeasonKeyOf(seasonKey);
  if (priorKey === null) return empty;
  const priorLine = priorRegularStats?.find((row) => row.playerId === playerId) ?? null;
  const snapshot = buildUniverseDevelopmentStats(priorLine, null);
  return snapshot === null ? empty : new Map([[priorKey, snapshot]]);
}

export function playerProfileMentorNameOf(
  players: readonly Pick<UniversePlayer, 'teamId' | 'playerId' | 'age' | 'summaryRatings' | 'displayName'>[],
  player: Pick<UniversePlayer, 'teamId' | 'playerId'>,
): string | null {
  return (
    players.find(
      (entry) =>
        entry.teamId === player.teamId && entry.playerId !== player.playerId && entry.age >= 30 && entry.summaryRatings.overallRating >= 80,
    )?.displayName ?? null
  );
}

export function playerProfileDetailChartOf(
  charts: readonly PlayerProfileCareerChart[],
  view: PlayerProfileDevelopmentView,
): PlayerProfileCareerChart | null {
  if (view === 'overview') return null;
  return charts.find((chart) => chart.key === view) ?? null;
}

function playerProfileSeriesTrendOf(chart: PlayerProfileCareerChart | undefined, seriesKey: string): PlayerProfileSeriesTrend | null {
  if (chart === undefined) return null;
  const series = chart.series.find((entry) => entry.key === seriesKey) ?? chart.series[0];
  if (series === undefined) return null;
  const valid = series.points.filter((point) => point.value !== null);
  const first = valid[0];
  const latest = valid.at(-1);
  if (first === undefined || latest === undefined) return null;
  const delta = first !== latest && first.value !== null && latest.value !== null ? latest.value - first.value : null;
  return { latest, delta, first };
}

function playerProfileSignedDeltaText(value: number, decimals: number, suffix = ''): string {
  return `${formatSigned(value, decimals, { zeroSign: '±' })}${suffix}`;
}

function playerProfileTrendTone(delta: number | null, neutralBand = 0.05): 'positive' | 'negative' | 'neutral' {
  if (delta === null) return 'neutral';
  if (delta > neutralBand) return 'positive';
  if (delta < -neutralBand) return 'negative';
  return 'neutral';
}

export function playerProfileOverviewTilesOf(
  development: PlayerProfileDevelopment,
  careerCharts: readonly PlayerProfileCareerChart[],
): readonly PlayerProfileOverviewTile[] {
  const impactTrend = playerProfileSeriesTrendOf(
    careerCharts.find((chart) => chart.key === 'impact'),
    'impact',
  );
  const scoringTrend = playerProfileSeriesTrendOf(
    careerCharts.find((chart) => chart.key === 'scoring'),
    'points',
  );
  const shootingTrend = playerProfileSeriesTrendOf(
    careerCharts.find((chart) => chart.key === 'shooting'),
    'true-shooting',
  );
  const latestRow: PlayerProfileDevelopmentRow | undefined = development.rows.at(-1);
  const overallTone = playerProfileTrendTone(development.totalDelta, 0);
  const impactTone = playerProfileTrendTone(impactTrend?.delta ?? null);
  const scoringTone = playerProfileTrendTone(scoringTrend?.delta ?? null);
  const shootingTone = playerProfileTrendTone(shootingTrend?.delta ?? null);
  return [
    {
      key: 'two-way',
      label: 'Overall',
      value: latestRow === undefined ? '—' : String(latestRow.overall),
      detail:
        development.totalDelta !== null && development.firstSeasonKey !== null
          ? `${playerProfileDeltaLabel(development.totalDelta)} since ${development.firstSeasonKey}`
          : 'Baseline season',
      tone: overallTone,
      cta: 'Two-way split',
    },
    {
      key: 'impact',
      label: 'Impact',
      value: impactTrend?.latest.display ?? '—',
      detail:
        impactTrend === null
          ? 'No lineup sample yet'
          : impactTrend.delta !== null
            ? `${formatImpact(impactTrend.delta)} since ${impactTrend.first.seasonKey}`
            : `Tracked from ${impactTrend.latest.seasonKey}`,
      tone: impactTone,
      cta: 'Open impact chart',
    },
    {
      key: 'scoring',
      label: 'Scoring',
      value: scoringTrend?.latest.display ?? '—',
      detail:
        scoringTrend === null
          ? 'No scoring data yet'
          : scoringTrend.delta !== null
            ? `PPG · ${playerProfileSignedDeltaText(scoringTrend.delta, 1)} since ${scoringTrend.first.seasonKey}`
            : `PPG · tracked from ${scoringTrend.latest.seasonKey}`,
      tone: scoringTone,
      cta: 'Open scoring chart',
    },
    {
      key: 'shooting',
      label: 'Shooting',
      value: shootingTrend?.latest.display ?? '—',
      detail:
        shootingTrend === null
          ? 'No shooting data yet'
          : shootingTrend.delta !== null
            ? `TS% · ${playerProfileSignedDeltaText(shootingTrend.delta, 1, ' pts')} since ${shootingTrend.first.seasonKey}`
            : `TS% · tracked from ${shootingTrend.latest.seasonKey}`,
      tone: shootingTone,
      cta: 'Open shooting chart',
    },
  ];
}

export interface PlayerCareerMemoryLine {
  readonly seasonKey: string;
  readonly kind: UniverseCareerEventKind;
  readonly kindLabel: string;
  readonly summary: string;
}

const CAREER_EVENT_LABELS: Readonly<Record<UniverseCareerEventKind, string>> = {
  drafted: 'Drafted',
  traded: 'Traded',
  signed: 'Signed',
  waived: 'Waived',
  champion: 'Champion',
  'major-injury': 'Major injury',
  'promise-kept': 'Promise kept',
  'promise-broken': 'Promise unfulfilled',
  'promise-concluded': 'Commitment concluded',
};

/** Remembered career beats (newest first) recorded by the engine during this run. */
export function playerProfileCareerMemoryOf(player: UniversePlayer): readonly PlayerCareerMemoryLine[] {
  return [...(player.careerEvents ?? [])]
    .reverse()
    .map((event) => ({ seasonKey: event.seasonKey, kind: event.kind, kindLabel: CAREER_EVENT_LABELS[event.kind], summary: event.summary }));
}

/**
 * What this player currently values most, derived from age/contract/
 * mood facts — the priorities that explain extension, demand, and
 * free-agency behavior around the league.
 */
export function playerProfilePriorityOf(player: UniversePlayer): string | null {
  if (player.demandStage === 'formal-demand') return 'Fresh start — wants a new home';
  if (player.age >= 33) return 'Ring chase in the late-career window';
  const gap = Math.round(player.potentialOverall) - Math.round(player.summaryRatings.overallRating);
  if (player.age <= 23 && gap >= 6) return 'Development minutes over everything right now';
  if (player.contract.yearsRemaining === 1 && !player.contract.rookieScale && player.starPatience < 45) {
    return 'May test the market this summer';
  }
  if (player.contract.birdRights && player.contract.yearsRemaining <= 2 && player.starPatience >= 70) {
    return 'Stability has value — the extension path is warm';
  }
  if (player.age >= 30 && player.summaryRatings.overallRating >= 78) return 'Winning now is the priority';
  return null;
}

// ---------------------------------------------------------------------------
// Career storytelling: exact folded totals, season-by-season lines, honors,
// and the timeline. Folded totals are recorded in this save from the first
// folded season onward — presentation never invents a pre-save baseline.
// ---------------------------------------------------------------------------

const CAREER_LINE_FIELDS = [
  'gamesPlayed',
  'starts',
  'seconds',
  'points',
  'rebounds',
  'offRebounds',
  'assists',
  'steals',
  'blocks',
  'turnovers',
  'fouls',
  'fgm',
  'fga',
  'tpm',
  'tpa',
  'ftm',
  'fta',
] as const;

function blankCareerLine(): UniverseCareerStatLine {
  return {
    gamesPlayed: 0,
    starts: 0,
    seconds: 0,
    points: 0,
    rebounds: 0,
    offRebounds: 0,
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    fgm: 0,
    fga: 0,
    tpm: 0,
    tpa: 0,
    ftm: 0,
    fta: 0,
  };
}

function careerLineOf(row: UniversePlayerSeasonStats | null): UniverseCareerStatLine {
  const line = blankCareerLine();
  if (row === null) return line;
  for (const field of CAREER_LINE_FIELDS) line[field] = row[field];
  return line;
}

function subtractCareerLine(total: UniverseCareerStatLine, regular: UniverseCareerStatLine): UniverseCareerStatLine {
  const line = blankCareerLine();
  for (const field of CAREER_LINE_FIELDS) line[field] = Math.max(0, total[field] - regular[field]);
  return line;
}

function addCareerLine(target: UniverseCareerStatLine, source: UniverseCareerStatLine): void {
  for (const field of CAREER_LINE_FIELDS) target[field] += source[field];
}

/** Current-season split: regular snapshot vs playoff remainder (exact once the snapshot freezes). */
function playerProfileCurrentSplitOf(
  run: UniverseState,
  playerId: UniversePlayer['playerId'],
): { readonly regular: UniverseCareerStatLine | null; readonly playoffs: UniverseCareerStatLine | null } {
  const total = seasonLineOf(run.season.playerStats, playerId);
  if (run.season.regularPlayerStats !== undefined) {
    const regular = careerLineOf(seasonLineOf(run.season.regularPlayerStats, playerId));
    const playoffs = total === null ? null : subtractCareerLine(careerLineOf(total), regular);
    return { regular: regular.gamesPlayed > 0 ? regular : null, playoffs: playoffs !== null && playoffs.gamesPlayed > 0 ? playoffs : null };
  }
  return { regular: total === null ? null : careerLineOf(total), playoffs: null };
}

export interface PlayerProfileSeasonLine {
  readonly seasonKey: string;
  readonly teamId: string;
  readonly teamAbbreviation: string;
  readonly regular: UniverseCareerStatLine | null;
  readonly playoffs: UniverseCareerStatLine | null;
  readonly isCurrent: boolean;
}

/** Season-by-season exact lines, newest first. Folded seasons plus the live current one. */
export function playerProfileSeasonLinesOf(run: UniverseState, player: UniversePlayer): readonly PlayerProfileSeasonLine[] {
  const teamById = new Map(run.teams.map((team) => [team.teamId, team]));
  const bySeason = new Map<string, PlayerProfileSeasonLine>();
  for (const season of player.careerTotals?.seasons ?? []) {
    const stintTeams = season.stints ?? [];
    const multiTeam = new Set(stintTeams.map((stint) => stint.teamId)).size > 1;
    bySeason.set(season.seasonKey, {
      seasonKey: season.seasonKey,
      teamId: season.teamId,
      teamAbbreviation: multiTeam
        ? 'TOT'
        : (teamById.get(stintTeams[0]?.teamId ?? season.teamId)?.abbreviation ??
          (stintTeams[0]?.teamId ?? season.teamId).slice(0, 3).toUpperCase()),
      regular: season.regular.gamesPlayed > 0 ? season.regular : null,
      playoffs: season.playoffs.gamesPlayed > 0 ? season.playoffs : null,
      isCurrent: season.seasonKey === run.seasonKey,
    });
  }
  if (player.careerTotals?.lastFoldedSeasonKey !== run.seasonKey) {
    const split = playerProfileCurrentSplitOf(run, player.playerId);
    if (split.regular !== null || split.playoffs !== null) {
      const teamId = split.playoffs !== null ? player.teamId : player.teamId;
      bySeason.set(run.seasonKey, {
        seasonKey: run.seasonKey,
        teamId,
        teamAbbreviation: teamById.get(teamId)?.abbreviation ?? teamId.slice(0, 3).toUpperCase(),
        regular: split.regular,
        playoffs: split.playoffs,
        isCurrent: true,
      });
    }
  }
  return [...bySeason.values()].sort((a, b) => b.seasonKey.localeCompare(a.seasonKey));
}

export interface PlayerCareerTotalsView {
  readonly regular: UniverseCareerStatLine;
  readonly playoffs: UniverseCareerStatLine;
  readonly championships: number;
  /** First season folded into the totals; totals are exact from here on ("recorded in this save"). */
  readonly recordedFromSeasonKey: string | null;
  /** Totals include a catalog baseline from before the run's start year. */
  readonly historicalBaseline: boolean;
}

/** Career totals: folded permanent lines plus the not-yet-folded current season. */
export function playerCareerTotalsOf(run: UniverseState, player: UniversePlayer): PlayerCareerTotalsView {
  const folded = player.careerTotals;
  const regular = folded ? { ...folded.regular } : blankCareerLine();
  const playoffs = folded ? { ...folded.playoffs } : blankCareerLine();
  let championships = folded?.championships ?? 0;
  if (folded?.lastFoldedSeasonKey !== run.seasonKey) {
    const split = playerProfileCurrentSplitOf(run, player.playerId);
    if (split.regular !== null) addCareerLine(regular, split.regular);
    if (split.playoffs !== null) addCareerLine(playoffs, split.playoffs);
  }
  if (championships === 0) {
    championships = (player.careerEvents ?? []).filter((event) => event.kind === 'champion').length;
  }
  const firstFolded = folded?.seasons[0]?.seasonKey ?? null;
  return {
    regular,
    playoffs,
    championships,
    recordedFromSeasonKey: firstFolded ?? (regular.gamesPlayed > 0 || playoffs.gamesPlayed > 0 ? run.seasonKey : null),
    historicalBaseline: folded?.historicalBaseline ?? false,
  };
}

export interface PlayerAchievementLine {
  readonly awardId: string;
  readonly title: string;
  readonly shortLabel: string;
  readonly count: number;
  readonly seasonKeys: readonly string[];
}

const ACHIEVEMENT_SHORT_LABELS: Readonly<Record<string, string>> = {
  mvp: 'MVP',
  dpoy: 'DPOY',
  rookie: 'ROY',
  sixth: '6MOY',
  mip: 'MIP',
  'finals-mvp': 'FMVP',
};

function collectHonors(run: UniverseState, player: UniversePlayer): readonly UniverseCareerHonor[] {
  const byKey = new Map<string, UniverseCareerHonor>();
  const add = (honor: UniverseCareerHonor): void => {
    byKey.set(`${honor.seasonKey}|${honor.awardId}`, honor);
  };
  for (const honor of player.careerTotals?.honors ?? []) add(honor);
  for (const archive of run.history) {
    for (const award of archive.awards) {
      if (award.playerId === player.playerId) add({ seasonKey: archive.seasonKey, awardId: award.awardId, title: award.title });
    }
    for (const team of archive.honorTeams ?? []) {
      for (const winner of team.players) {
        if (winner.playerId === player.playerId) add({ seasonKey: archive.seasonKey, awardId: team.id, title: team.title });
      }
    }
  }
  // Live locks for the current season (awards are final before progression folds them).
  const locks = run.season.regularAwards;
  if (locks !== undefined) {
    for (const award of locks.winners) {
      if (award.playerId === player.playerId) add({ seasonKey: run.seasonKey, awardId: award.awardId, title: award.title });
    }
    for (const team of locks.honorTeams) {
      for (const winner of team.players) {
        if (winner.playerId === player.playerId) add({ seasonKey: run.seasonKey, awardId: team.id, title: team.title });
      }
    }
  }
  if (run.season.finalsMvp?.playerId === player.playerId) {
    add({ seasonKey: run.seasonKey, awardId: run.season.finalsMvp.awardId, title: run.season.finalsMvp.title });
  }
  for (const team of run.season.allStarTeams ?? []) {
    for (const winner of team.players) {
      if (winner.playerId === player.playerId) add({ seasonKey: run.seasonKey, awardId: team.id, title: team.title });
    }
  }
  return [...bySeasonValues(byKey)];
}

function bySeasonValues(byKey: ReadonlyMap<string, UniverseCareerHonor>): readonly UniverseCareerHonor[] {
  return [...byKey.values()];
}

export interface PlayerAchievementsView {
  readonly championships: number;
  readonly lines: readonly PlayerAchievementLine[];
  /** Compact hero line, e.g. "2× champion · MVP ×3 · FMVP ×1"; empty when no honors. */
  readonly headline: string;
}

export function playerProfileAchievementsOf(run: UniverseState, player: UniversePlayer): PlayerAchievementsView {
  const honors = collectHonors(run, player);
  const grouped = new Map<string, { awardId: string; title: string; shortLabel: string; count: number; seasonKeys: string[] }>();
  for (const honor of honors) {
    const existing = grouped.get(honor.awardId);
    if (existing === undefined) {
      grouped.set(honor.awardId, {
        awardId: honor.awardId,
        title: honor.title,
        shortLabel: ACHIEVEMENT_SHORT_LABELS[honor.awardId] ?? honor.title,
        count: 1,
        seasonKeys: [honor.seasonKey],
      });
    } else {
      existing.count += 1;
      existing.seasonKeys.push(honor.seasonKey);
    }
  }
  // Lifetime counts are permanent even when detailed honor entries aged out.
  for (const [awardId, count] of Object.entries(player.careerTotals?.honorCounts ?? {})) {
    const existing = grouped.get(awardId);
    if (existing !== undefined) {
      existing.count = Math.max(existing.count, count);
    } else {
      grouped.set(awardId, {
        awardId,
        title: ACHIEVEMENT_SHORT_LABELS[awardId] ?? awardId,
        shortLabel: ACHIEVEMENT_SHORT_LABELS[awardId] ?? awardId,
        count,
        seasonKeys: [],
      });
    }
  }
  const lines = [...grouped.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
  const championships = playerCareerTotalsOf(run, player).championships;
  const parts: string[] = [];
  if (championships > 0) parts.push(championships === 1 ? 'Champion' : `${String(championships)}× champion`);
  for (const line of lines.slice(0, 3)) {
    parts.push(line.count === 1 ? line.shortLabel : `${line.shortLabel} ×${String(line.count)}`);
  }
  return { championships, lines, headline: parts.join(' · ') };
}

export interface PlayerCareerTimelineEntry {
  readonly seasonKey: string;
  readonly seasonYear: number;
  readonly label: string;
  readonly detail: string;
}

const CAREER_TIMELINE_EVENT_LABELS: Readonly<Record<UniverseCareerEventKind, string>> = {
  drafted: 'Drafted',
  traded: 'Traded',
  signed: 'Signed',
  waived: 'Waived',
  champion: 'Champion',
  'major-injury': 'Major injury',
  'promise-kept': 'Promise kept',
  'promise-broken': 'Promise broken',
  'promise-concluded': 'Promise concluded',
};

/** Narrative timeline: remembered career events plus permanent honors, newest first. */
export function playerCareerTimelineOf(run: UniverseState, player: UniversePlayer): readonly PlayerCareerTimelineEntry[] {
  const entries: PlayerCareerTimelineEntry[] = [];
  for (const event of player.careerEvents ?? []) {
    entries.push({
      seasonKey: event.seasonKey,
      seasonYear: event.seasonYear,
      label: CAREER_TIMELINE_EVENT_LABELS[event.kind],
      detail: event.summary,
    });
  }
  for (const honor of collectHonors(run, player)) {
    entries.push({
      seasonKey: honor.seasonKey,
      seasonYear: Number.parseInt(honor.seasonKey.slice(0, 4), 10) || run.seasonYear,
      label: honor.title,
      detail: `Won ${honor.title}`,
    });
  }
  entries.sort((a, b) => b.seasonYear - a.seasonYear || b.seasonKey.localeCompare(a.seasonKey) || a.label.localeCompare(b.label));
  return entries;
}
