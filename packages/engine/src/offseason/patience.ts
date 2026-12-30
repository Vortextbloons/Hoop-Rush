import type {
  StarPatienceBand,
  StarPatienceCheck,
  StarPatienceEvent,
  StarPatienceEventKind,
  StarPatienceFactValue,
  StarPatienceTimeline,
  StarPatienceTimelineRow,
  StarPlayoffResult,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_MAX_SALARY_DOLLARS,
  STAR_PATIENCE_CONTENT_MIN,
  STAR_PATIENCE_EXTENSION_REFUSAL_MIN,
  STAR_PATIENCE_INITIAL,
  STAR_PATIENCE_RESTLESS_MIN,
  starPatienceCheckSchema,
  starPatienceEventSchema,
  starPatienceTimelineSchema,
} from '@hoop-rush/data-contracts';
import { fairSalaryDollarsFor } from '../trade/valuation.ts';
import { expectedRoleForOverall, roleUtilityFor, type ProjectedRole } from './motivation.ts';

export const STAR_PATIENCE_BAND_LABELS: Readonly<Record<StarPatienceBand, string>> = {
  content: 'Content',
  restless: 'Restless',
  'extension-refusal': 'Extension Refusal',
  'trade-demand': 'Formal Trade Demand',
};

export const STAR_PATIENCE_BAND_DESCRIPTIONS: Readonly<Record<StarPatienceBand, string>> = {
  content: 'Content — committed to the franchise.',
  restless: 'Restless — leaks and rumors surface.',
  'extension-refusal': 'Extension Refusal — will not sign an early extension.',
  'trade-demand': 'Formal Trade Demand — has asked to be traded.',
};

const PLAYOFF_DELTAS: Readonly<Record<StarPlayoffResult, number>> = {
  'missed-playoffs': -9,
  'first-round': -1,
  'second-round': 3,
  'conference-finals': 6,
  finals: 9,
  champion: 12,
};

const BAND_SEVERITY: Readonly<Record<StarPatienceBand, number>> = {
  content: 0,
  restless: 1,
  'extension-refusal': 2,
  'trade-demand': 3,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampInt(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function patienceBandFor(patience: number): StarPatienceBand {
  const value = clampInt(patience);
  if (value >= STAR_PATIENCE_CONTENT_MIN) return 'content';
  if (value >= STAR_PATIENCE_RESTLESS_MIN) return 'restless';
  if (value >= STAR_PATIENCE_EXTENSION_REFUSAL_MIN) return 'extension-refusal';
  return 'trade-demand';
}

export function bandSeverity(band: StarPatienceBand): number {
  return BAND_SEVERITY[band];
}

export function isExtensionRefused(patience: number): boolean {
  const band = patienceBandFor(patience);
  return band === 'extension-refusal' || band === 'trade-demand';
}

export interface StarPatiencePlayer {
  readonly playerId: string;
  readonly displayName: string;
  readonly overall: number;
  readonly age: number;
  readonly salaryDollars: number;
  readonly contractYearsRemaining: number;
}

export interface StarPatienceTeam {
  readonly teamId: string;
  readonly teamName: string;
  readonly wins: number;
  readonly losses?: number;
  readonly playoffResult: StarPlayoffResult;
}

export interface StarPatienceSeasonInput {
  readonly seasonYear: number;
  readonly player: StarPatiencePlayer;
  readonly team: StarPatienceTeam;
  readonly role: ProjectedRole;
  readonly previousPatience: number;
}

export interface StarPatienceDeltaBreakdown {
  readonly winDelta: number;
  readonly playoffDelta: number;
  readonly roleDelta: number;
  readonly contractDelta: number;
  readonly totalDelta: number;
  readonly winPct: number;
  readonly roleUtility: number;
  readonly expectedRoleUtility: number;
}

export interface StarPatienceSeasonEvaluation {
  readonly seasonYear: number;
  readonly previousPatience: number;
  readonly patience: number;
  readonly previousBand: StarPatienceBand;
  readonly band: StarPatienceBand;
  readonly delta: number;
  readonly breakdown: StarPatienceDeltaBreakdown;
  readonly events: readonly StarPatienceEvent[];
}

function eventKindForBand(band: StarPatienceBand): StarPatienceEventKind | null {
  if (band === 'restless') return 'leak-rumor';
  if (band === 'extension-refusal') return 'extension-refusal';
  if (band === 'trade-demand') return 'trade-demand';
  return null;
}

function patienceEventSummary(
  kind: StarPatienceEventKind,
  wins: number,
  losses: number,
  playoffResult: StarPlayoffResult,
  previousPatience: number,
  patience: number,
  band: StarPatienceBand,
): string {
  const base = `${String(wins)}-${String(losses)}, ${playoffResult.replaceAll('-', ' ')}: patience ${String(previousPatience)} -> ${String(patience)} (${STAR_PATIENCE_BAND_LABELS[band]}).`;
  if (kind === 'leak-rumor') return `Leaks and rumors surface — ${base}`;
  if (kind === 'extension-refusal') return `Extension talks collapse — ${base}`;
  return `Formal trade demand — ${base}`;
}

function patienceEventFacts(input: {
  seasonYear: number;
  wins: number;
  losses: number;
  winPct: number;
  teamPlayoffResult: StarPlayoffResult;
  role: ProjectedRole;
  roleUtility: number;
  contractYearsRemaining: number;
  age: number;
  overall: number;
  salaryDollars: number;
  previousPatience: number;
  patience: number;
  delta: number;
  winDelta: number;
  playoffDelta: number;
  roleDelta: number;
  contractDelta: number;
}): Record<string, StarPatienceFactValue> {
  return {
    seasonYear: input.seasonYear,
    wins: input.wins,
    losses: input.losses,
    winPct: input.winPct,
    playoffResult: input.teamPlayoffResult,
    roleRank: input.role.rotationRank,
    projectedMinutes: input.role.projectedMinutes,
    usageRate: input.role.usageRate,
    roleUtility: input.roleUtility,
    contractYearsRemaining: input.contractYearsRemaining,
    age: input.age,
    overall: input.overall,
    salaryDollars: input.salaryDollars,
    previousPatience: input.previousPatience,
    patience: input.patience,
    delta: input.delta,
    winDelta: input.winDelta,
    playoffDelta: input.playoffDelta,
    roleDelta: input.roleDelta,
    contractDelta: input.contractDelta,
  };
}

export function evaluateStarPatienceSeason(
  input: StarPatienceSeasonInput,
): StarPatienceSeasonEvaluation {
  const wins = Math.round(clamp(input.team.wins, 0, 82));
  const losses =
    input.team.losses === undefined ? 82 - wins : Math.round(clamp(input.team.losses, 0, 82));
  const games = Math.max(1, wins + losses);
  const winPct = round4(wins / games);
  const winDelta = round1(clamp((winPct - 0.5) * 90, -28, 22));
  const playoffDelta = PLAYOFF_DELTAS[input.team.playoffResult];
  const expectedRole = expectedRoleForOverall(input.player.overall);
  const expectedRoleUtility = roleUtilityFor(expectedRole);
  const roleUtility = roleUtilityFor(input.role);
  const roleDelta = round1(clamp((roleUtility - expectedRoleUtility) * 0.45, -24, 6));

  let contractDelta = 0;
  if (input.player.contractYearsRemaining >= 3) contractDelta += 3;
  else if (input.player.contractYearsRemaining === 2) contractDelta += 0;
  else if (input.player.contractYearsRemaining === 1) contractDelta -= 5;
  else contractDelta -= 8;
  const fairSalary = fairSalaryDollarsFor(input.player.overall, input.seasonYear);
  const expectedSalary = Math.max(1, Math.min(fairSalary, OFFSEASON_MAX_SALARY_DOLLARS));
  const salaryRatio = input.player.salaryDollars / expectedSalary;
  if (salaryRatio < 0.8) contractDelta -= 5;
  else if (salaryRatio > 1.15) contractDelta += 2;
  contractDelta = round1(clamp(contractDelta, -9, 5));

  const totalDelta = round1(winDelta + playoffDelta + roleDelta + contractDelta);
  const previousPatience = clampInt(input.previousPatience);
  const patience = clampInt(previousPatience + totalDelta);
  const previousBand = patienceBandFor(previousPatience);
  const band = patienceBandFor(patience);
  const delta = patience - previousPatience;
  const previousSeverity = bandSeverity(previousBand);
  const nextSeverity = bandSeverity(band);
  const events: StarPatienceEvent[] = [];

  if (nextSeverity > previousSeverity) {
    for (const thresholdBand of ['restless', 'extension-refusal', 'trade-demand'] as const) {
      const thresholdSeverity = bandSeverity(thresholdBand);
      if (previousSeverity >= thresholdSeverity || nextSeverity < thresholdSeverity) continue;
      const kind = eventKindForBand(thresholdBand);
      if (kind === null) continue;
      events.push(
        starPatienceEventSchema.parse({
          eventId: `patience-${kind}-${input.player.playerId}-${String(input.seasonYear)}`,
          kind,
          playerId: input.player.playerId,
          playerName: input.player.displayName,
          teamId: input.team.teamId,
          teamName: input.team.teamName,
          seasonYear: input.seasonYear,
          patience,
          previousPatience,
          band,
          previousBand,
          summary: patienceEventSummary(
            kind,
            wins,
            losses,
            input.team.playoffResult,
            previousPatience,
            patience,
            band,
          ),
          facts: patienceEventFacts({
            seasonYear: input.seasonYear,
            wins,
            losses,
            winPct,
            teamPlayoffResult: input.team.playoffResult,
            role: input.role,
            roleUtility,
            contractYearsRemaining: input.player.contractYearsRemaining,
            age: input.player.age,
            overall: input.player.overall,
            salaryDollars: input.player.salaryDollars,
            previousPatience,
            patience,
            delta,
            winDelta,
            playoffDelta,
            roleDelta,
            contractDelta,
          }),
        }),
      );
    }
  }

  return {
    seasonYear: input.seasonYear,
    previousPatience,
    patience,
    previousBand,
    band,
    delta,
    breakdown: {
      winDelta,
      playoffDelta,
      roleDelta,
      contractDelta,
      totalDelta,
      winPct,
      roleUtility,
      expectedRoleUtility,
    },
    events,
  };
}

export interface StarPatienceTimelineSeasonInput {
  readonly seasonYear: number;
  readonly teamWins: number;
  readonly teamLosses?: number;
  readonly playoffResult: StarPlayoffResult;
  readonly role: ProjectedRole;
  readonly contractYearsRemaining: number;
  readonly salaryDollars?: number;
  readonly extensionOffered?: boolean;
}

export interface StarPatienceTimelineInput {
  readonly scenarioId: string;
  readonly scenarioLabel: string;
  readonly player: {
    readonly playerId: string;
    readonly displayName: string;
    readonly overall: number;
    readonly age: number;
    readonly salaryDollars: number;
  };
  readonly team: {
    readonly teamId: string;
    readonly teamName: string;
  };
  readonly initialPatience?: number;
  readonly seasons: readonly StarPatienceTimelineSeasonInput[];
}

export function runStarPatienceTimeline(input: StarPatienceTimelineInput): StarPatienceTimeline {
  if (input.seasons.length === 0) {
    throw new Error('star patience timeline requires at least one season');
  }
  const initialPatience = clampInt(input.initialPatience ?? STAR_PATIENCE_INITIAL);
  const rows: StarPatienceTimelineRow[] = [];
  const events: StarPatienceEvent[] = [];
  let previousPatience = initialPatience;
  let extensionAccepted = false;
  let extensionRefused = false;

  input.seasons.forEach((season, index) => {
    const salaryDollars = season.salaryDollars ?? input.player.salaryDollars;
    const evaluation = evaluateStarPatienceSeason({
      seasonYear: season.seasonYear,
      player: {
        playerId: input.player.playerId,
        displayName: input.player.displayName,
        overall: input.player.overall,
        age: input.player.age + index,
        salaryDollars,
        contractYearsRemaining: season.contractYearsRemaining,
      },
      team: {
        teamId: input.team.teamId,
        teamName: input.team.teamName,
        wins: season.teamWins,
        losses: season.teamLosses,
        playoffResult: season.playoffResult,
      },
      role: season.role,
      previousPatience,
    });

    let extensionOutcome: StarPatienceTimelineRow['extensionOutcome'] = 'none';
    let extensionReason: string | null = null;
    if (season.extensionOffered === true) {
      if (isExtensionRefused(evaluation.patience)) {
        extensionOutcome = 'refused';
        extensionRefused = true;
        extensionReason = `Early extension refused at patience ${String(evaluation.patience)} (${STAR_PATIENCE_BAND_LABELS[evaluation.band]}).`;
      } else {
        extensionOutcome = 'accepted';
        extensionAccepted = true;
        extensionReason = `Early extension accepted at patience ${String(evaluation.patience)} (${STAR_PATIENCE_BAND_LABELS[evaluation.band]}).`;
      }
    }

    const losses =
      season.teamLosses === undefined ? 82 - Math.round(season.teamWins) : season.teamLosses;
    rows.push({
      seasonYear: season.seasonYear,
      teamWins: Math.round(season.teamWins),
      teamLosses: Math.round(losses),
      winPct: evaluation.breakdown.winPct,
      playoffResult: season.playoffResult,
      roleRank: season.role.rotationRank,
      projectedMinutes: season.role.projectedMinutes,
      usageRate: season.role.usageRate,
      contractYearsRemaining: season.contractYearsRemaining,
      previousPatience: evaluation.previousPatience,
      patience: evaluation.patience,
      previousBand: evaluation.previousBand,
      band: evaluation.band,
      delta: evaluation.delta,
      winDelta: evaluation.breakdown.winDelta,
      playoffDelta: evaluation.breakdown.playoffDelta,
      roleDelta: evaluation.breakdown.roleDelta,
      contractDelta: evaluation.breakdown.contractDelta,
      extensionOffered: season.extensionOffered === true,
      extensionOutcome,
      extensionReason,
      eventKinds: evaluation.events.map((event) => event.kind),
    });
    events.push(...evaluation.events);
    previousPatience = evaluation.patience;
  });

  const finalRow = rows[rows.length - 1];
  if (finalRow === undefined) throw new Error('star patience timeline produced no rows');
  return starPatienceTimelineSchema.parse({
    scenarioId: input.scenarioId,
    scenarioLabel: input.scenarioLabel,
    playerId: input.player.playerId,
    playerName: input.player.displayName,
    teamId: input.team.teamId,
    teamName: input.team.teamName,
    overall: input.player.overall,
    age: input.player.age,
    initialPatience,
    finalPatience: finalRow.patience,
    finalBand: finalRow.band,
    rows,
    events,
    extensionAccepted,
    extensionRefused,
    tradeDemanded:
      finalRow.band === 'trade-demand' || events.some((event) => event.kind === 'trade-demand'),
  });
}

export interface StarPatienceStressSubject {
  readonly playerId: string;
  readonly displayName: string;
  readonly overall: number;
  readonly age: number;
  readonly salaryDollars: number;
  readonly teamId: string;
  readonly teamName: string;
}

export interface StarPatienceStressTestResult {
  readonly subject: StarPatienceStressSubject;
  readonly stuck: StarPatienceTimeline;
  readonly contender: StarPatienceTimeline;
}

export function buildStarPatienceStressTest(input: {
  readonly subject: StarPatienceStressSubject;
  readonly seasonYear: number;
}): StarPatienceStressTestResult {
  const role = expectedRoleForOverall(input.subject.overall);
  const start = input.seasonYear;
  const stuck = runStarPatienceTimeline({
    scenarioId: 'stuck-28-wins',
    scenarioLabel: 'Superstar stuck on a 28-win treadmill',
    player: {
      playerId: input.subject.playerId,
      displayName: input.subject.displayName,
      overall: input.subject.overall,
      age: input.subject.age,
      salaryDollars: input.subject.salaryDollars,
    },
    team: { teamId: input.subject.teamId, teamName: input.subject.teamName },
    initialPatience: STAR_PATIENCE_INITIAL,
    seasons: [
      {
        seasonYear: start,
        teamWins: 28,
        teamLosses: 54,
        playoffResult: 'missed-playoffs',
        role,
        contractYearsRemaining: 3,
      },
      {
        seasonYear: start + 1,
        teamWins: 27,
        teamLosses: 55,
        playoffResult: 'missed-playoffs',
        role,
        contractYearsRemaining: 2,
        extensionOffered: true,
      },
      {
        seasonYear: start + 2,
        teamWins: 30,
        teamLosses: 52,
        playoffResult: 'missed-playoffs',
        role,
        contractYearsRemaining: 1,
      },
      {
        seasonYear: start + 3,
        teamWins: 31,
        teamLosses: 51,
        playoffResult: 'missed-playoffs',
        role,
        contractYearsRemaining: 1,
      },
    ],
  });

  const contender = runStarPatienceTimeline({
    scenarioId: 'contender-58-wins',
    scenarioLabel: 'Superstar on a 58-win contender',
    player: {
      playerId: input.subject.playerId,
      displayName: input.subject.displayName,
      overall: input.subject.overall,
      age: input.subject.age,
      salaryDollars: input.subject.salaryDollars,
    },
    team: { teamId: input.subject.teamId, teamName: input.subject.teamName },
    initialPatience: STAR_PATIENCE_INITIAL,
    seasons: [
      {
        seasonYear: start,
        teamWins: 58,
        teamLosses: 24,
        playoffResult: 'conference-finals',
        role,
        contractYearsRemaining: 3,
      },
      {
        seasonYear: start + 1,
        teamWins: 58,
        teamLosses: 24,
        playoffResult: 'finals',
        role,
        contractYearsRemaining: 2,
        extensionOffered: true,
      },
      {
        seasonYear: start + 2,
        teamWins: 60,
        teamLosses: 22,
        playoffResult: 'champion',
        role,
        contractYearsRemaining: 4,
      },
      {
        seasonYear: start + 3,
        teamWins: 62,
        teamLosses: 20,
        playoffResult: 'champion',
        role,
        contractYearsRemaining: 3,
      },
    ],
  });

  return { subject: input.subject, stuck, contender };
}

export interface StarPatienceCheckInput {
  readonly seasonYear: number;
  readonly player: StarPatiencePlayer;
  readonly team: StarPatienceTeam;
  readonly role: ProjectedRole;
  readonly previousPatience?: number;
}

export function evaluateStarPatienceCheck(input: StarPatienceCheckInput): StarPatienceCheck {
  const evaluation = evaluateStarPatienceSeason({
    seasonYear: input.seasonYear,
    player: input.player,
    team: input.team,
    role: input.role,
    previousPatience: input.previousPatience ?? STAR_PATIENCE_INITIAL,
  });
  const wins = Math.round(clamp(input.team.wins, 0, 82));
  const losses =
    input.team.losses === undefined ? 82 - wins : Math.round(clamp(input.team.losses, 0, 82));
  return starPatienceCheckSchema.parse({
    playerId: input.player.playerId,
    playerName: input.player.displayName,
    teamId: input.team.teamId,
    teamName: input.team.teamName,
    overall: input.player.overall,
    age: input.player.age,
    teamWins: wins,
    teamLosses: losses,
    playoffResult: input.team.playoffResult,
    previousPatience: evaluation.previousPatience,
    patience: evaluation.patience,
    band: evaluation.band,
    delta: evaluation.delta,
    events: evaluation.events,
  });
}
