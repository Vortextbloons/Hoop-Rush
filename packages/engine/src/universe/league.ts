import type {
  EraSimulationProfile,
  FranchiseId,
  Lineup,
  Seed,
  SeasonDraftCandidate,
  SeasonDraftCatalog,
  SeasonKey,
  UniverseLeagueTeam,
  UniverseLeagueLock,
  UniverseParticipant,
  UniversePresetId,
  UniverseRuleSnapshot,
} from '@hoop-rush/data-contracts';
import {
  LINEUP_STRUCTURE,
  UNIVERSE_EDITION_FRANCHISES,
  UNIVERSE_EDITION_FRANCHISE_IDS,
  UNIVERSE_FIVE_PLAYER_ROSTER_SIZE,
  UNIVERSE_LEAGUE_LOCK_VERSION,
  seasonDraftCatalogSchema,
  universeLeagueLockSchema,
  universeLeagueTeamSchema,
  universePresetIdSchema,
  universeRuleSnapshotSchema,
} from '@hoop-rush/data-contracts';
import { createRng } from '../sim/rng.ts';
import { canPlay } from '../domain/positions.ts';
import { slotRequirement, validateLineup } from '../domain/lineup.ts';
import { adjacentHistoricalPlayers, groupHistoricalRosters, historicalLineupOf } from '../modes/historical-rosters.ts';
import { buildMintedUniverseParticipant } from './identity.ts';
import { buildUniverseRegularSchedule, universeScheduleDigest } from './schedule.ts';
import { universeOpponentSeed, universeUserFranchiseSeed } from './seeds.ts';

type Candidate = SeasonDraftCandidate;

export function universeCandidateIndex(catalog: SeasonDraftCatalog): ReadonlyMap<string, Candidate> {
  const parsed = seasonDraftCatalogSchema.parse(catalog);
  const index = new Map<string, Candidate>();
  for (const candidate of parsed.candidates) {
    if (index.has(candidate.playerVersionId)) {
      throw new Error(`universe league: duplicate catalog playerVersionId ${candidate.playerVersionId}`);
    }
    index.set(candidate.playerVersionId, candidate);
  }
  return index;
}

export function pickUniverseUserFranchise(runSeed: Seed): FranchiseId {
  const rng = createRng(universeUserFranchiseSeed(runSeed));
  return rng.pick(UNIVERSE_EDITION_FRANCHISE_IDS) as FranchiseId;
}

function teamOfParticipants(input: {
  readonly teamId: FranchiseId;
  readonly isUserTeam: boolean;
  readonly participants: readonly UniverseParticipant[];
}): UniverseLeagueTeam {
  const { teamId, isUserTeam, participants } = input;
  const franchise = UNIVERSE_EDITION_FRANCHISES.find((entry) => entry.franchiseId === teamId);
  if (franchise === undefined) throw new Error(`universe league: unknown franchise ${teamId}`);
  if (participants.length !== UNIVERSE_FIVE_PLAYER_ROSTER_SIZE) {
    throw new Error(`universe league: five-player team ${teamId} requires five participants`);
  }
  const assignments = participants.map((participant, slotIndex) => {
    const slot = slotIndex as 0 | 1 | 2 | 3 | 4;
    return { slotIndex: slot, playerId: participant.participantId, positions: [...participant.player.positions] };
  });
  const lineup: Lineup = { structure: LINEUP_STRUCTURE, assignments };
  for (const assignment of assignments) {
    if (!canPlay(assignment.positions, slotRequirement(assignment.slotIndex))) {
      throw new Error(
        `universe league: ${participants[assignment.slotIndex]?.displayName ?? assignment.playerId} cannot play slot ${String(assignment.slotIndex)}`,
      );
    }
  }
  const validation = validateLineup(lineup);
  if (!validation.ok) {
    throw new Error(`universe league: ${teamId} lineup is illegal: ${validation.issues.map((issue) => issue.message).join('; ')}`);
  }
  return universeLeagueTeamSchema.parse({
    teamId,
    displayName: franchise.displayName,
    abbreviation: franchise.abbreviation,
    conference: franchise.conference,
    isUserTeam,
    participants,
    lineup,
  });
}

function chooseHistoricalLineupForFranchise(input: {
  readonly runSeed: Seed;
  readonly franchiseId: FranchiseId;
  readonly seasons: ReadonlyMap<SeasonKey, readonly Candidate[]>;
  readonly allSeasons: ReadonlyMap<string, ReadonlyMap<SeasonKey, readonly Candidate[]>>;
}): { readonly seasonKey: SeasonKey; readonly lineup: readonly Candidate[] } {
  const seasonKeys = [...input.seasons.keys()].sort();
  const choices: Array<{ seasonKey: SeasonKey; lineup: readonly Candidate[] }> = [];
  for (const seasonKey of seasonKeys) {
    const roster = input.seasons.get(seasonKey) ?? [];
    const exact = historicalLineupOf(roster, seasonKey, 0);
    if (exact !== null) {
      choices.push({ seasonKey, lineup: exact });
      continue;
    }
    const franchiseSeasons = input.allSeasons.get(input.franchiseId);
    if (franchiseSeasons === undefined) continue;
    const adjacent = adjacentHistoricalPlayers(franchiseSeasons, seasonKey);
    const combined = [...roster, ...adjacent];
    const varied = historicalLineupOf(combined, seasonKey, 1) ?? historicalLineupOf(combined, seasonKey, 2);
    if (varied !== null) choices.push({ seasonKey, lineup: varied });
  }
  if (choices.length === 0) {
    throw new Error(`universe league: catalog has no legal historical five for franchise ${input.franchiseId}`);
  }
  const rng = createRng(universeOpponentSeed(input.runSeed, 'historical-field', input.franchiseId));
  return rng.pick(choices);
}

export function buildUniverseCpuTeams(input: {
  readonly runSeed: Seed;
  readonly userTeamId: FranchiseId;
  readonly catalog: SeasonDraftCatalog;
}): UniverseLeagueTeam[] {
  if (!UNIVERSE_EDITION_FRANCHISE_IDS.includes(input.userTeamId)) {
    throw new Error(`universe league: unknown user franchise ${input.userTeamId}`);
  }
  const parsedCatalog = seasonDraftCatalogSchema.parse(input.catalog);
  const allSeasons = groupHistoricalRosters(parsedCatalog);
  const cpuTeams: UniverseLeagueTeam[] = [];
  for (const franchise of UNIVERSE_EDITION_FRANCHISES) {
    if (franchise.franchiseId === input.userTeamId) continue;
    const seasons = allSeasons.get(franchise.franchiseId);
    if (seasons === undefined || seasons.size === 0) {
      throw new Error(`universe league: catalog has no historical rosters for ${franchise.franchiseId}`);
    }
    const chosen = chooseHistoricalLineupForFranchise({
      runSeed: input.runSeed,
      franchiseId: franchise.franchiseId as FranchiseId,
      seasons,
      allSeasons,
    });
    const participants = chosen.lineup.map((candidate, slotIndex) =>
      buildMintedUniverseParticipant({
        runSeed: input.runSeed,
        candidate,
        teamId: franchise.franchiseId as FranchiseId,
        occurrence: `opponent:${String(chosen.seasonKey)}:slot:${String(slotIndex)}`,
      }),
    );
    cpuTeams.push(teamOfParticipants({ teamId: franchise.franchiseId as FranchiseId, isUserTeam: false, participants }));
  }
  if (cpuTeams.length !== 29) throw new Error(`universe league: expected 29 CPU teams, got ${String(cpuTeams.length)}`);
  return cpuTeams;
}

export interface UniverseUserRosterSelection {
  readonly playerVersionId: string;
  readonly slotIndex: 0 | 1 | 2 | 3 | 4;
}

export function buildUniverseUserTeam(input: {
  readonly runSeed: Seed;
  readonly teamId: FranchiseId;
  readonly catalog: SeasonDraftCatalog;
  readonly selections: readonly UniverseUserRosterSelection[];
}): UniverseLeagueTeam {
  if (input.selections.length !== UNIVERSE_FIVE_PLAYER_ROSTER_SIZE) {
    throw new Error(`universe league: user roster requires five selections (got ${String(input.selections.length)})`);
  }
  const index = universeCandidateIndex(input.catalog);
  const sorted = [...input.selections].sort((left, right) => left.slotIndex - right.slotIndex);
  if (new Set(sorted.map((selection) => selection.slotIndex)).size !== UNIVERSE_FIVE_PLAYER_ROSTER_SIZE) {
    throw new Error('universe league: user roster must fill every lineup slot exactly once');
  }
  if (new Set(sorted.map((selection) => selection.playerVersionId)).size !== UNIVERSE_FIVE_PLAYER_ROSTER_SIZE) {
    throw new Error('universe league: user roster cannot repeat the same historical player season');
  }
  const participants = sorted.map((selection) => {
    const candidate = index.get(selection.playerVersionId);
    if (candidate === undefined) {
      throw new Error(`universe league: catalog is missing player version ${selection.playerVersionId}`);
    }
    const requirement = slotRequirement(selection.slotIndex);
    if (!canPlay(candidate.positions.playable, requirement)) {
      throw new Error(
        `universe league: ${candidate.displayName} (${candidate.positions.playable.join('/')}) cannot play ${requirement} slot ${String(selection.slotIndex)}`,
      );
    }
    return buildMintedUniverseParticipant({
      runSeed: input.runSeed,
      candidate,
      teamId: input.teamId,
      occurrence: `user:slot:${String(selection.slotIndex)}`,
    });
  });
  return teamOfParticipants({ teamId: input.teamId, isUserTeam: true, participants });
}

export interface UniverseLeagueLockInput {
  readonly runId: string;
  readonly presetId: UniversePresetId;
  readonly rules: UniverseRuleSnapshot;
  readonly runSeed: Seed;
  readonly seasonKey: string;
  readonly dataVersion: string;
  readonly profile: EraSimulationProfile;
  readonly userTeamId: FranchiseId;
  readonly catalog: SeasonDraftCatalog;
  readonly userRoster: readonly UniverseUserRosterSelection[];
  /** Pre-built user team (Havoc mutated five); when present userRoster is ignored. */
  readonly userTeam?: UniverseLeagueTeam;
}

export function buildUniverseLeagueLock(input: UniverseLeagueLockInput, engineVersion: string): UniverseLeagueLock {
  const parsedPresetId = universePresetIdSchema.parse(input.presetId);
  const rules = universeRuleSnapshotSchema.parse(input.rules);
  if (input.profile.dataVersion !== input.dataVersion) {
    throw new Error(`universe league: profile dataVersion ${input.profile.dataVersion} does not match ${input.dataVersion}`);
  }
  const schedule = buildUniverseRegularSchedule({ runSeed: input.runSeed, userTeamId: input.userTeamId });
  const cpuTeams = buildUniverseCpuTeams({ runSeed: input.runSeed, userTeamId: input.userTeamId, catalog: input.catalog });
  const userTeam =
    input.userTeam ??
    buildUniverseUserTeam({ runSeed: input.runSeed, teamId: input.userTeamId, catalog: input.catalog, selections: input.userRoster });
  if (!userTeam.isUserTeam || userTeam.teamId !== input.userTeamId) {
    throw new Error('universe league: supplied user team must be the requested user team');
  }
  const order = new Map(UNIVERSE_EDITION_FRANCHISES.map((franchise, position) => [franchise.franchiseId, position]));
  const teams = [userTeam, ...cpuTeams].sort((left, right) => (order.get(left.teamId) ?? 0) - (order.get(right.teamId) ?? 0));
  return universeLeagueLockSchema.parse({
    version: UNIVERSE_LEAGUE_LOCK_VERSION,
    presetId: parsedPresetId,
    rules,
    runId: input.runId,
    runSeed: input.runSeed,
    seasonKey: input.seasonKey,
    dataVersion: input.dataVersion,
    engineVersion,
    profile: input.profile,
    userTeamId: input.userTeamId,
    teams,
    schedule,
    scheduleDigest: universeScheduleDigest(schedule),
  });
}

export function universeTeamById(lock: UniverseLeagueLock, teamId: FranchiseId): UniverseLeagueTeam {
  const team = lock.teams.find((entry) => entry.teamId === teamId);
  if (team === undefined) throw new Error(`universe league: unknown team ${teamId}`);
  return team;
}

export function universeCpuTeamsOf(lock: UniverseLeagueLock): UniverseLeagueTeam[] {
  return lock.teams.filter((team) => !team.isUserTeam);
}
