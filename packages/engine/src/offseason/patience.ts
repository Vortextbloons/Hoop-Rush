import type {
  StarPatienceBand,
  StarPatienceCheck,
  StarPatienceEvent,
  StarPatienceEventKind,
  StarPatienceFactValue,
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
} from '@hoop-rush/data-contracts';
import { fairSalaryDollarsFor } from '../trade/valuation.ts';
import { clamp, round1 } from '../domain/math.ts';
import { expectedRoleForOverall, roleUtilityFor, type ProjectedRole } from './motivation.ts';

export const STAR_PATIENCE_BAND_LABELS: Readonly<Record<StarPatienceBand, string>> = {
  content: 'Content',
  restless: 'Restless',
  'extension-refusal': 'Extension Refusal',
  'trade-demand': 'Formal Trade Demand',
};
const PLAYOFF_DELTAS: Readonly<Record<StarPlayoffResult, number>> = {
  'missed-playoffs': -9,
  'first-round': -1,
  'second-round': 3,
  'conference-finals': 6,
  finals: 9,
  champion: 12,
};

const BAND_SEVERITY: Readonly<Record<StarPatienceBand, number>> = { content: 0, restless: 1, 'extension-refusal': 2, 'trade-demand': 3 };

function clampInt(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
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

export function evaluateStarPatienceSeason(input: StarPatienceSeasonInput): StarPatienceSeasonEvaluation {
  const wins = Math.round(clamp(input.team.wins, 0, 82));
  const losses = input.team.losses === undefined ? 82 - wins : Math.round(clamp(input.team.losses, 0, 82));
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
          summary: patienceEventSummary(kind, wins, losses, input.team.playoffResult, previousPatience, patience, band),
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
    breakdown: { winDelta, playoffDelta, roleDelta, contractDelta, totalDelta, winPct, roleUtility, expectedRoleUtility },
    events,
  };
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
  const losses = input.team.losses === undefined ? 82 - wins : Math.round(clamp(input.team.losses, 0, 82));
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
