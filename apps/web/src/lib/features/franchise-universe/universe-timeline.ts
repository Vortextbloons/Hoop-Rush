import type { UniverseState } from '@hoop-rush/data-contracts';
import { universeInjurySeverityFromGames } from '@hoop-rush/engine';
import { injurySeverityLabel } from './universe-health-presentation.js';

export type TimelineEventKind = 'trade' | 'league-trade' | 'draft' | 'injury' | 'signing' | 'extension' | 'option';

export type TimelineTone = 'primary' | 'accent' | 'negative' | 'neutral' | 'positive';

export interface TimelineEvent {
  readonly id: string;
  readonly kind: TimelineEventKind;
  readonly seasonKey: string;
  readonly seasonYear: number;
  readonly title: string;
  readonly detail: string;
  readonly badgeLabel: string;
  readonly tone: TimelineTone;
  readonly context: string | null;
  readonly playerId: string | null;
  readonly playerName: string | null;
  readonly teamAbbreviation: string | null;
  /** Teams pictured on the row: one for single-team events, both sides for trades. */
  readonly teamIds: readonly string[];
  readonly involvesUserTeam: boolean;
  readonly sortKey: number;
}

function seasonYearOf(seasonKey: string): number {
  const year = Number(seasonKey.slice(0, 4));
  return Number.isFinite(year) ? year : 0;
}

export function buildUniverseTimeline(state: UniverseState): readonly TimelineEvent[] {
  const teamById = new Map(state.teams.map((team) => [team.teamId, team] as const));
  const events: TimelineEvent[] = [];

  for (const [index, entry] of state.gmLedger.entries()) {
    const seasonYear = seasonYearOf(entry.seasonKey);
    if (entry.kind === 'trade') {
      events.push({
        id: `gm-trade:${entry.entryId}`,
        kind: 'trade',
        seasonKey: entry.seasonKey,
        seasonYear,
        title: `Trade with ${entry.partnerTeamName}`,
        detail: entry.note,
        badgeLabel: 'Trade',
        tone: 'accent',
        context: entry.seasonKey,
        playerId: null,
        playerName: null,
        teamAbbreviation: teamById.get(state.userTeamId)?.abbreviation ?? state.userTeamId.slice(0, 3).toUpperCase(),
        teamIds: [state.userTeamId, entry.partnerTeamId],
        involvesUserTeam: true,
        sortKey: seasonYear * 1_000_000 + 450_000 + index,
      });
    } else {
      events.push({
        id: `gm-draft:${entry.entryId}`,
        kind: 'draft',
        seasonKey: entry.seasonKey,
        seasonYear,
        title: `Drafted ${entry.prospectName}`,
        detail: `Pick #${String(entry.pickNumber)} · Round ${String(entry.round)} · ${String(entry.trueOverall)} OVR prospect`,
        badgeLabel: 'Draft',
        tone: 'primary',
        context: `${String(seasonYearOf(entry.seasonKey) + 1)} draft class`,
        playerId: entry.historicalPlayerId ?? null,
        playerName: entry.prospectName,
        teamAbbreviation: teamById.get(entry.teamId)?.abbreviation ?? entry.teamId.slice(0, 3).toUpperCase(),
        teamIds: [entry.teamId],
        involvesUserTeam: true,
        sortKey: seasonYear * 1_000_000 + 800_000 + index,
      });
    }
  }

  for (const [index, transaction] of state.leagueTransactions.entries()) {
    const seasonYear = seasonYearOf(transaction.seasonKey);
    const involvedUser = transaction.teamAId === state.userTeamId || transaction.teamBId === state.userTeamId;
    events.push({
      id: `league-trade:${transaction.transactionId}`,
      kind: 'league-trade',
      seasonKey: transaction.seasonKey,
      seasonYear,
      title: `${transaction.teamAName} ↔ ${transaction.teamBName}`,
      detail: transaction.summary,
      badgeLabel: 'League trade',
      tone: involvedUser ? 'accent' : 'neutral',
      context: transaction.slot === null ? transaction.seasonKey : `${transaction.seasonKey} · Slot ${String(transaction.slot)}`,
      playerId: null,
      playerName: null,
      teamAbbreviation: null,
      teamIds: [transaction.teamAId, transaction.teamBId],
      involvesUserTeam: involvedUser,
      sortKey: seasonYear * 1_000_000 + 120_000 + (transaction.slot ?? 0) * 4_000 + index,
    });
  }

  for (const [index, event] of state.injuryEvents.entries()) {
    const seasonYear = event.seasonYear;
    const severity = event.severity ?? (event.seasonEnding === true ? 'season-ending' : universeInjurySeverityFromGames(event.gamesOut));
    const duration =
      severity === 'season-ending' ? 'out for the season' : `out ${String(event.gamesOut)} ${event.gamesOut === 1 ? 'game' : 'games'}`;
    events.push({
      id: `injury:${event.eventId}`,
      kind: 'injury',
      seasonKey: event.seasonKey,
      seasonYear,
      title: `${event.displayName} injured`,
      detail:
        event.severity === undefined
          ? `${event.injuryLabel} · ${duration}`
          : `${event.injuryLabel} · ${injurySeverityLabel(severity)} · ${duration}`,
      badgeLabel: 'Injury',
      tone: 'negative',
      context: `${event.seasonKey} · ${event.phase === 'playoff' ? 'Playoffs' : `Game day ${String(event.dayOffset)}`}`,
      playerId: event.playerId,
      playerName: event.displayName,
      teamAbbreviation: teamById.get(event.teamId)?.abbreviation ?? event.teamId.slice(0, 3).toUpperCase(),
      teamIds: [event.teamId],
      involvesUserTeam: event.teamId === state.userTeamId,
      sortKey: seasonYear * 1_000_000 + event.dayOffset * 1_000 + (event.slot ?? 0) * 10 + index,
    });
  }

  const offseason = state.offseason;
  if (offseason !== null) {
    const seasonYear = state.seasonYear;
    const base = seasonYear * 1_000_000 + 900_000;
    for (const [index, signing] of offseason.signings.entries()) {
      events.push({
        id: `signing:${signing.playerId}:${String(index)}`,
        kind: 'signing',
        seasonKey: state.seasonKey,
        seasonYear,
        title: `${signing.teamName} sign ${signing.displayName}`,
        detail: `${String(signing.overall)} OVR · age ${String(signing.age)} · ${String(signing.contract.years)}-year deal`,
        badgeLabel: 'Signing',
        tone: signing.teamId === state.userTeamId ? 'positive' : 'neutral',
        context: `${state.seasonKey} · Free agency`,
        playerId: signing.playerId,
        playerName: signing.displayName,
        teamAbbreviation: teamById.get(signing.teamId)?.abbreviation ?? signing.teamId.slice(0, 3).toUpperCase(),
        teamIds: [signing.teamId],
        involvesUserTeam: signing.teamId === state.userTeamId,
        sortKey: base + index,
      });
    }
    for (const [index, extension] of offseason.extensions.entries()) {
      if (!extension.accepted) continue;
      events.push({
        id: `extension:${extension.playerId}:${String(index)}`,
        kind: 'extension',
        seasonKey: state.seasonKey,
        seasonYear,
        title: `${extension.teamName} extend ${extension.displayName}`,
        detail: `${String(extension.previousYearsRemaining)} → ${String(extension.newYearsRemaining)} years remaining · ${String(extension.overall)} OVR`,
        badgeLabel: 'Extension',
        tone: extension.teamId === state.userTeamId ? 'positive' : 'neutral',
        context: `${state.seasonKey} · Extension`,
        playerId: extension.playerId,
        playerName: extension.displayName,
        teamAbbreviation: teamById.get(extension.teamId)?.abbreviation ?? extension.teamId.slice(0, 3).toUpperCase(),
        teamIds: [extension.teamId],
        involvesUserTeam: extension.teamId === state.userTeamId,
        sortKey: base + 100 + index,
      });
    }
    for (const [index, decision] of offseason.optionDecisions.entries()) {
      if (decision.teamId !== state.userTeamId) continue;
      events.push({
        id: `option:${decision.playerId}:${String(index)}`,
        kind: 'option',
        seasonKey: state.seasonKey,
        seasonYear,
        title: `${decision.teamName} ${decision.exercised ? 'exercise' : 'decline'} ${decision.displayName} option`,
        detail: decision.reason,
        badgeLabel: 'Option',
        tone: decision.exercised ? 'primary' : 'neutral',
        context: `${state.seasonKey} · ${decision.optionType === 'team' ? 'Team' : 'Player'} option`,
        playerId: decision.playerId,
        playerName: decision.displayName,
        teamAbbreviation: teamById.get(decision.teamId)?.abbreviation ?? decision.teamId.slice(0, 3).toUpperCase(),
        teamIds: [decision.teamId],
        involvesUserTeam: true,
        sortKey: base + 200 + index,
      });
    }
    for (const [index, renewal] of (offseason.protectedRenewals ?? []).entries()) {
      events.push({
        id: `protected-renewal:${renewal.playerId}:${String(index)}`,
        kind: 'extension',
        seasonKey: state.seasonKey,
        seasonYear,
        title: `${renewal.teamName} guarantee ${renewal.displayName}`,
        detail: renewal.reason,
        badgeLabel: 'Guaranteed',
        tone: 'positive',
        context: `${state.seasonKey} · Contract guarantee`,
        playerId: renewal.playerId,
        playerName: renewal.displayName,
        teamAbbreviation: teamById.get(renewal.teamId)?.abbreviation ?? renewal.teamId.slice(0, 3).toUpperCase(),
        teamIds: [renewal.teamId],
        involvesUserTeam: renewal.teamId === state.userTeamId,
        sortKey: base + 300 + index,
      });
    }
  }

  return [...events].sort((left, right) => right.sortKey - left.sortKey || right.id.localeCompare(left.id));
}
