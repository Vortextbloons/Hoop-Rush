import { describe, expect, test } from 'bun:test';
import { buildEraSimulationProfile, buildSeasonDraftCatalog, seedFromString } from '@hoop-rush/test-fixtures';
import type {
  HavocDraftState,
  Seed,
  SeasonDraftCatalog,
  UniverseEditionArcadeCommand,
  UniverseEditionArcadeRunState,
  UniverseGamePlayerBox,
  UniverseGameResult,
} from '@hoop-rush/data-contracts';
import {
  UNIVERSE_EDITION_FRANCHISE_IDS,
  UNIVERSE_PRESETS,
  UNIVERSE_REGULAR_SEASON_ROUNDS,
  canonicalJson,
  havocDraftStateSchema,
  idSchema,
  seasonDraftCatalogSchema,
  seasonKeySchema,
  seedSchema,
  universeEditionArcadeRunStateSchema,
  universeEditionArcadeSummarySchema,
  universeEditionHavocComparisonSchema,
  universeGameResultSchema,
  universeLeagueLockSchema,
  universeLeagueProjectionSchema,
} from '@hoop-rush/data-contracts';
import { createEngineContext } from '../sim/kernel.ts';
import {
  applyUniverseEditionArcadeCommand,
  createUniverseEditionArcadeRun,
  createUniverseRuleSnapshot,
  pickUniverseUserFranchise,
  precomputeUniverseEditionArcadeCpu,
  projectUniverseLeague,
  resolveUniverseRules,
  simulateUniverseHavocComparison,
  summarizeUniverseEditionArcade,
  universeEditionGameSeed,
  universeHavocBaselineSeed,
  universeUserGameForRound,
} from './index.ts';

const businessSeed: Seed = seedSchema.parse(seedFromString('universe-havoc-test-seed'));
const CATALOG: SeasonDraftCatalog = buildSeasonDraftCatalog({
  franchiseIds: [...UNIVERSE_EDITION_FRANCHISE_IDS],
  eras: ['1990s'],
  playersPerPool: 12,
});
const DATA_VERSION = CATALOG.dataVersion;
const PROFILE = buildEraSimulationProfile({ dataVersion: DATA_VERSION });
const CTX = createEngineContext();
const SEASON_KEY = '1996-97';

function accept(outcome: ReturnType<typeof applyUniverseEditionArcadeCommand>): UniverseEditionArcadeRunState {
  if (!outcome.ok) throw new Error(`command rejected (${outcome.code}): ${outcome.message}`);
  return outcome.state;
}

function runCommand(state: UniverseEditionArcadeRunState, command: UniverseEditionArcadeCommand): UniverseEditionArcadeRunState {
  return accept(applyUniverseEditionArcadeCommand(state, command, CATALOG, CTX));
}

function rejection(outcome: ReturnType<typeof applyUniverseEditionArcadeCommand>): Extract<typeof outcome, { ok: false }> {
  if (outcome.ok) throw new Error('expected command rejection');
  return outcome;
}

function havocDraftOf(state: UniverseEditionArcadeRunState): HavocDraftState {
  if (state.draft.kind !== 'havoc') throw new Error('expected a havoc draft');
  return state.draft.draft;
}

function createHavocState(
  runId: string,
  options: { readonly seed?: Seed; readonly rules?: UniverseEditionArcadeRunState['rules'] } = {},
): UniverseEditionArcadeRunState {
  return createUniverseEditionArcadeRun(
    {
      runId: idSchema.parse(runId),
      presetId: 'havoc',
      runSeed: options.seed ?? businessSeed,
      seasonKey: seasonKeySchema.parse(SEASON_KEY),
      dataVersion: DATA_VERSION,
      userTeamId: pickUniverseUserFranchise(options.seed ?? businessSeed),
      profile: PROFILE,
      rules: options.rules ?? resolveUniverseRules('havoc'),
    },
    CATALOG,
    CTX,
  );
}

function pickFirstLegalCard(state: UniverseEditionArcadeRunState): UniverseEditionArcadeRunState {
  const draft = havocDraftOf(state);
  if (draft.status !== 'drafting') return state;
  for (const card of draft.cards) {
    const outcome = applyUniverseEditionArcadeCommand(state, { kind: 'havoc-pick-card', cardId: card.cardId }, CATALOG, CTX);
    if (outcome.ok) return outcome.state;
  }
  throw new Error('no legal havoc card in the current offer');
}

function draftHavocToCompletion(state: UniverseEditionArcadeRunState): UniverseEditionArcadeRunState {
  let current = state;
  for (let round = 0; round < 5; round += 1) {
    current = pickFirstLegalCard(current);
  }
  if (havocDraftOf(current).status !== 'complete') throw new Error('havoc draft did not complete');
  return current;
}

let cachedLocked: UniverseEditionArcadeRunState | undefined;
let cachedDrafted: UniverseEditionArcadeRunState | undefined;

function havocDraftedState(): UniverseEditionArcadeRunState {
  if (cachedDrafted !== undefined) return cachedDrafted;
  let state = createHavocState('run-havoc-1');
  state = runCommand(state, { kind: 'havoc-reroll-offer' });
  state = draftHavocToCompletion(state);
  cachedDrafted = state;
  return state;
}

function havocLockedState(): UniverseEditionArcadeRunState {
  if (cachedLocked !== undefined) return cachedLocked;
  const drafted = havocDraftedState();
  const precomputed = precomputeUniverseEditionArcadeCpu(drafted, CATALOG, CTX);
  if (precomputed.cpuPrecompute === null) throw new Error('missing precompute');
  const locked = accept(applyUniverseEditionArcadeCommand(precomputed, { kind: 'havoc-lock-lineup' }, CATALOG, CTX));
  expect(locked.cpuPrecompute?.digest).toBe(precomputed.cpuPrecompute.digest);
  cachedLocked = locked;
  return locked;
}

let cachedRegular: UniverseEditionArcadeRunState | undefined;

function havocRegularComplete(): UniverseEditionArcadeRunState {
  if (cachedRegular !== undefined) return cachedRegular;
  cachedRegular = runCommand(havocLockedState(), { kind: 'advance-rounds', rounds: UNIVERSE_REGULAR_SEASON_ROUNDS });
  return cachedRegular;
}

let cachedComplete: UniverseEditionArcadeRunState | undefined;

function havocCompleteState(): UniverseEditionArcadeRunState {
  if (cachedComplete !== undefined) return cachedComplete;
  cachedComplete = runCommand(havocRegularComplete(), { kind: 'advance-playoffs', rounds: 4 });
  return cachedComplete;
}

function zeroTestTotals() {
  return {
    gamesPlayed: 0,
    minutes: 0,
    points: 0,
    fieldGoals: { made: 0, attempted: 0 },
    threes: { made: 0, attempted: 0 },
    freeThrows: { made: 0, attempted: 0 },
    rebounds: { total: 0, offensive: 0, defensive: 0 },
    assists: 0,
    steals: 0,
    blocks: 0,
    turnovers: 0,
    fouls: 0,
    adjustments: 0,
  };
}

function accumulateLine(totals: ReturnType<typeof zeroTestTotals>, line: UniverseGamePlayerBox): void {
  totals.gamesPlayed += 1;
  totals.minutes += line.minutes;
  totals.points += line.points;
  totals.fieldGoals.made += line.fieldGoals.made;
  totals.fieldGoals.attempted += line.fieldGoals.attempted;
  totals.threes.made += line.threes.made;
  totals.threes.attempted += line.threes.attempted;
  totals.freeThrows.made += line.freeThrows.made;
  totals.freeThrows.attempted += line.freeThrows.attempted;
  totals.rebounds.total += line.rebounds.total;
  totals.rebounds.offensive += line.rebounds.offensive;
  totals.rebounds.defensive += line.rebounds.defensive;
  totals.assists += line.assists;
  totals.steals += line.steals;
  totals.blocks += line.blocks;
  totals.turnovers += line.turnovers;
  totals.fouls += line.fouls;
  totals.adjustments += line.adjustments ?? 0;
}

function userSideBox(result: UniverseGameResult, userTeamId: string) {
  return result.homeTeamId === userTeamId ? result.home : result.away;
}

describe('universe havoc playback limitation', () => {
  test('havoc user games carry no playback: the summary game has no raw GameResult to embed', () => {
    const regular = havocRegularComplete();
    expect(regular.userResults.length).toBeGreaterThan(0);
    // Deliberate: simulateHavocSummaryGame produces no legacy raw GameResult,
    // so UniverseGameResult.playback stays absent rather than attaching a fake tape.
    expect(regular.userResults.every((result) => result.playback === undefined)).toBe(true);
    expect(regular.userResults.every((result) => universeGameResultSchema.safeParse(result).success)).toBe(true);

    const complete = havocCompleteState();
    expect(complete.playoffResults.length).toBeGreaterThan(0);
    expect(complete.playoffResults.every((result) => result.playback === undefined)).toBe(true);
    expect(complete.cpuPrecompute?.games.every((result) => result.playback === undefined)).toBe(true);
  });
});

describe('universe havoc draft', () => {
  test('creates a revision-0 havoc run with deterministic seeded offers', () => {
    const rules = resolveUniverseRules('havoc');
    expect(rules.rules.arcade.mutations).toBe(true);
    expect(rules.rules.arcade.comparisonBaseline).toBe(true);
    expect(rules.rules.roster.draftFormat).toBe('havoc-roll');
    const first = createHavocState('run-havoc-det');
    const second = createHavocState('run-havoc-det');
    expect(first.revision).toBe(0);
    expect(first.presetId).toBe('havoc');
    expect(first.draft.kind).toBe('havoc');
    expect(first.havoc).toEqual({ comparisonStatus: 'not-started', baselineUserResults: [], comparison: null });
    expect(universeEditionArcadeRunStateSchema.safeParse(first).success).toBe(true);
    expect(havocDraftStateSchema.safeParse(havocDraftOf(first)).success).toBe(true);
    expect(havocDraftOf(first).status).toBe('drafting');
    expect(havocDraftOf(first).cards).toHaveLength(3);
    expect(canonicalJson(havocDraftOf(first))).toBe(canonicalJson(havocDraftOf(second)));
    expect(havocDraftOf(first).offerId).toBe(havocDraftOf(second).offerId);
  });

  test('reroll, pick, invalid commands, and lock preserve legacy draft rules', () => {
    let state = createHavocState('run-havoc-draft');
    const initialOffer = havocDraftOf(state).offerId;
    const stalePick = rejection(
      applyUniverseEditionArcadeCommand(
        state,
        { kind: 'havoc-pick-card', offerId: 'hvo-' + '0'.repeat(32), cardId: havocDraftOf(state).cards[0]?.cardId ?? '' },
        CATALOG,
        CTX,
      ),
    );
    expect(stalePick.code).toBe('revision-mismatch');
    expect(stalePick.state).toEqual(state);
    state = runCommand(state, { kind: 'havoc-reroll-offer', offerId: initialOffer });
    expect(havocDraftOf(state).rerollUsed).toBe(true);
    expect(havocDraftOf(state).offerIndex).toBe(1);
    expect(havocDraftOf(state).offerId).not.toBe(initialOffer);
    const secondReroll = rejection(applyUniverseEditionArcadeCommand(state, { kind: 'havoc-reroll-offer' }, CATALOG, CTX));
    expect(secondReroll.code).toBe('illegal-move');
    expect(secondReroll.state).toEqual(state);
    const unknownCard = rejection(
      applyUniverseEditionArcadeCommand(state, { kind: 'havoc-pick-card', cardId: 'hvc-' + 'f'.repeat(32) }, CATALOG, CTX),
    );
    expect(unknownCard.code).toBe('illegal-move');
    expect(unknownCard.state).toEqual(state);
    const earlyLock = rejection(applyUniverseEditionArcadeCommand(state, { kind: 'havoc-lock-lineup' }, CATALOG, CTX));
    expect(earlyLock.code).toBe('lock-incomplete');
    expect(earlyLock.state).toEqual(state);
    const classic = createUniverseEditionArcadeRun(
      {
        runId: idSchema.parse('run-classic-cross'),
        presetId: 'classic',
        runSeed: businessSeed,
        seasonKey: seasonKeySchema.parse(SEASON_KEY),
        dataVersion: DATA_VERSION,
        profile: PROFILE,
        rules: resolveUniverseRules('classic'),
      },
      CATALOG,
      CTX,
    );
    const wrongDraft = rejection(
      applyUniverseEditionArcadeCommand(classic, { kind: 'havoc-pick-card', cardId: 'hvc-' + 'a'.repeat(32) }, CATALOG, CTX),
    );
    expect(wrongDraft.code).toBe('wrong-draft');
    state = draftHavocToCompletion(state);
    const locked = accept(applyUniverseEditionArcadeCommand(state, { kind: 'havoc-lock-lineup' }, CATALOG, CTX));
    expect(locked.phase).toBe('regular-season');
    expect(locked.league?.teams).toHaveLength(30);
    expect(locked.league?.schedule).toHaveLength(1230);
    expect(universeLeagueLockSchema.safeParse(locked.league).success).toBe(true);
  });

  test('precompute during draft is reused at lock and yields unique mutated participants', () => {
    const drafted = havocDraftedState();
    const precomputed = precomputeUniverseEditionArcadeCpu(drafted, CATALOG, CTX);
    expect(precomputed.cpuPrecompute?.games).toHaveLength(1148);
    const locked = havocLockedState();
    expect(locked.cpuPrecompute?.games).toHaveLength(1148);
    expect(locked.cpuPrecompute?.digest).toBe(precomputed.cpuPrecompute?.digest ?? '');
    const picks = havocDraftOf(locked).picks;
    const userTeam = locked.league?.teams.find((team) => team.isUserTeam);
    if (userTeam === undefined) throw new Error('missing user team');
    expect(userTeam.participants).toHaveLength(5);
    expect(new Set(userTeam.participants.map((participant) => participant.participantId)).size).toBe(5);
    expect(userTeam.participants.every((participant) => participant.mutationIds.length > 0)).toBe(true);
    for (const pick of picks) {
      const assignment = userTeam.lineup.assignments.find((entry) => entry.slotIndex === pick.pickOrdinal);
      const participant = userTeam.participants.find((entry) => entry.participantId === assignment?.playerId);
      expect(participant?.sourcePlayerId).toBe(pick.card.source.playerId);
      expect(participant?.mutationIds).toEqual(pick.card.mutations.map((entry) => entry.mutationId));
    }
    const allIds = locked.league?.teams.flatMap((team) => team.participants.map((participant) => participant.participantId)) ?? [];
    expect(allIds).toHaveLength(150);
    expect(new Set(allIds).size).toBe(150);
    const cpuParticipants = locked.league?.teams.filter((team) => !team.isUserTeam).flatMap((team) => team.participants) ?? [];
    expect(cpuParticipants.every((participant) => participant.mutationIds.length === 0)).toBe(true);
    expect(Object.keys(locked)).not.toContain('health');
    expect(Object.keys(locked)).not.toContain('contracts');
    expect(canonicalJson(locked)).not.toContain('"contracts"');
    expect(canonicalJson(locked)).not.toContain('"injuryEvents"');
  });
});

describe('universe havoc season and projections', () => {
  test('mutated user games differ from a power-off baseline and are deterministic', () => {
    const locked = havocLockedState();
    const lock = locked.league;
    if (lock === null) throw new Error('missing lock');
    const regular = havocRegularComplete();
    const round1 = regular.userResults[0];
    if (round1 === undefined) throw new Error('missing user game');
    const plan = universeUserGameForRound(lock.schedule, 1);
    expect(round1.gameId).toBe(plan.gameId);
    expect(round1.seed).toBe(plan.seed);
    expect(round1.seed).toBe(universeEditionGameSeed(businessSeed, plan.gameId));
    expect(round1.havoc?.variant).toBe('havoc');
    expect(round1.havoc?.rollups.length).toBeGreaterThan(0);
    const firstLine = round1.home.players[0];
    const secondLine = round1.away.players[0];
    expect(firstLine).toBeDefined();
    expect(secondLine).toBeDefined();
    for (const result of regular.userResults) {
      expect(universeGameResultSchema.safeParse(result).success).toBe(true);
      const box = userSideBox(result, lock.userTeamId);
      const bonus = box.teamBonusPoints ?? 0;
      expect(box.players.reduce((sum, line) => sum + line.points, 0) + bonus).toBe(box.points);
    }
    const replay = runCommand(havocLockedState(), { kind: 'advance-rounds', rounds: 1 });
    expect(replay.userResults[0]?.resultDigest).toBe(round1.resultDigest);
    expect(canonicalJson(replay.userResults[0])).toBe(canonicalJson(round1));
  });

  test('advance chunk sizes converge and shared standings, stats, playoffs, history, and awards work', () => {
    const single = havocRegularComplete();
    let chunked = havocLockedState();
    for (const rounds of [1, 9, 20, 52]) chunked = runCommand(chunked, { kind: 'advance-rounds', rounds });
    expect(chunked.userResults.map((result) => result.resultDigest)).toEqual(single.userResults.map((result) => result.resultDigest));
    expect(canonicalJson(chunked.userResults)).toBe(canonicalJson(single.userResults));
    const lock = single.league;
    if (lock === null || single.cpuPrecompute === null) throw new Error('missing lock/precompute');
    const projection = projectUniverseLeague({
      lock,
      results: [...single.cpuPrecompute.games, ...single.userResults],
      revealedThroughRound: 82,
    });
    expect(universeLeagueProjectionSchema.safeParse(projection).success).toBe(true);
    for (const conference of ['east', 'west'] as const) {
      const rows = projection.standings[conference];
      expect(rows).toHaveLength(15);
      for (const row of rows) {
        expect(row.gamesPlayed).toBe(82);
        expect(row.wins + row.losses).toBe(82);
      }
    }
    expect([...projection.standings.east, ...projection.standings.west].reduce((sum, row) => sum + row.wins, 0)).toBe(1230);
    expect(projection.playerStats).toHaveLength(150);
    expect(projection.awards.map((award) => award.awardId)).toEqual(['mvp', 'defensive-player', 'scoring-champion']);
    expect(projection.teamStats.every((row) => row.gamesPlayed === 82 || !row.isUserTeam)).toBe(true);
    const summary = summarizeUniverseEditionArcade(single);
    expect(universeEditionArcadeSummarySchema.safeParse(summary).success).toBe(true);
    expect(summary.projection?.projectionDigest).toBe(projection.projectionDigest);
    expect(summary.havoc).toEqual({ comparisonStatus: 'not-started', comparison: null });
    expect(Object.keys(summary)).not.toContain('health');
    expect(Object.keys(single)).not.toContain('health');
    expect(Object.keys(single)).not.toContain('contracts');
    const complete = havocCompleteState();
    expect(complete.phase).toBe('complete');
    const final = summarizeUniverseEditionArcade(complete).projection;
    if (final === null) throw new Error('missing final projection');
    expect(final.playoffs.complete).toBe(true);
    expect(final.playoffs.series).toHaveLength(15);
    expect(final.playoffs.championTeamId).not.toBeNull();
    expect(final.playoffs.runnerUpTeamId).not.toBeNull();
    expect(final.playoffs.finalsMvpParticipantId).not.toBeNull();
    expect(final.awards.map((award) => award.awardId)).toEqual(['mvp', 'defensive-player', 'scoring-champion', 'finals-mvp']);
    expect(final.history.championTeamId).toBe(final.playoffs.championTeamId);
    expect(final.history.presetId).toBe('havoc');
    expect(final.history.awards).toHaveLength(4);
    let playoffChunked = single;
    for (const rounds of [1, 1, 2]) playoffChunked = runCommand(playoffChunked, { kind: 'advance-playoffs', rounds });
    expect(playoffChunked.phase).toBe('complete');
    expect(playoffChunked.playoffResults.map((result) => result.resultDigest)).toEqual(
      complete.playoffResults.map((result) => result.resultDigest),
    );
    expect(summarizeUniverseEditionArcade(playoffChunked).projection?.projectionDigest).toBe(
      summarizeUniverseEditionArcade(complete).projection?.projectionDigest,
    );
  });

  test('comparison baseline shares schedule/seeds, mutates only the user lineup, and does not leak into the league', () => {
    const before = havocRegularComplete();
    const locked = havocLockedState();
    const draft = havocDraftOf(before);
    const lock = before.league;
    if (lock === null) throw new Error('missing lock');
    const early = rejection(applyUniverseEditionArcadeCommand(locked, { kind: 'havoc-run-comparison' }, CATALOG, CTX));
    expect(early.code).toBe('phase-mismatch');
    expect(early.state).toEqual(locked);
    const beforeSummary = summarizeUniverseEditionArcade(before);
    const compared = runCommand(before, { kind: 'havoc-run-comparison' });
    expect(compared.revision).toBe(before.revision + 1);
    expect(compared.userResults.map((result) => result.resultDigest)).toEqual(before.userResults.map((result) => result.resultDigest));
    expect(compared.playoffResults).toEqual(before.playoffResults);
    expect(compared.league).toEqual(before.league);
    const havoc = compared.havoc;
    if (havoc === undefined) throw new Error('missing havoc state');
    expect(havoc.comparisonStatus).toBe('complete');
    expect(havoc.baselineUserResults).toHaveLength(82);
    expect(havoc.comparison).not.toBeNull();
    expect(universeEditionArcadeRunStateSchema.safeParse(compared).success).toBe(true);
    if (havoc.comparison === null) throw new Error('missing comparison summary');
    expect(universeEditionHavocComparisonSchema.safeParse(havoc.comparison).success).toBe(true);
    expect(havoc.comparison.participants).toHaveLength(5);
    expect(havoc.comparison.games).toHaveLength(82);
    expect(havoc.comparison.mutated.wins + havoc.comparison.mutated.losses).toBe(82);
    expect(havoc.comparison.baseline.wins + havoc.comparison.baseline.losses).toBe(82);
    expect(havoc.comparison.winsDelta).toBe(havoc.comparison.mutated.wins - havoc.comparison.baseline.wins);
    const userTeam = lock.teams.find((team) => team.isUserTeam);
    if (userTeam === undefined) throw new Error('missing user team');
    const picks = draft.picks;
    for (let index = 0; index < 82; index += 1) {
      const mutated = before.userResults[index];
      const baseline = havoc.baselineUserResults[index];
      if (mutated === undefined || baseline === undefined) throw new Error('missing paired game');
      const plan = universeUserGameForRound(lock.schedule, index + 1);
      expect(baseline.gameId).toBe(mutated.gameId);
      expect(baseline.seed).toBe(mutated.seed);
      expect(baseline.seed).toBe(plan.seed);
      expect(baseline.seed).toBe(universeHavocBaselineSeed(before.runSeed, baseline.gameId));
      expect(baseline.round).toBe(index + 1);
      expect(baseline.homeTeamId).toBe(mutated.homeTeamId);
      expect(baseline.awayTeamId).toBe(mutated.awayTeamId);
      expect(baseline.isUserGame).toBe(true);
      expect(baseline.phase).toBe('regular');
      expect(mutated.havoc?.variant).toBe('havoc');
      expect(baseline.havoc?.variant).toBe('normal');
      expect(baseline.havoc?.rollups).toEqual([]);
      const mutatedUserBox = userSideBox(mutated, lock.userTeamId);
      const baselineUserBox = userSideBox(baseline, lock.userTeamId);
      const mutatedUserIds = new Set(mutatedUserBox.players.map((line) => line.participantId));
      expect(baselineUserBox.players.every((line) => !mutatedUserIds.has(line.participantId))).toBe(true);
      const mutatedOpponentBox = mutated.homeTeamId === lock.userTeamId ? mutated.away : mutated.home;
      const baselineOpponentBox = baseline.homeTeamId === lock.userTeamId ? baseline.away : baseline.home;
      expect(baselineOpponentBox.teamId).toBe(mutatedOpponentBox.teamId);
      expect(baselineOpponentBox.players.map((line) => line.participantId)).toEqual(
        mutatedOpponentBox.players.map((line) => line.participantId),
      );
    }
    expect(havoc.comparison.games.some((game) => game.mutated.resultDigest !== game.baseline.resultDigest)).toBe(true);
    expect(
      havoc.comparison.games.some((game) => game.deltas.pointsFor !== 0 || game.deltas.pointsAgainst !== 0 || game.deltas.margin !== 0),
    ).toBe(true);
    for (let slotIndex = 0; slotIndex < 5; slotIndex += 1) {
      const entry = havoc.comparison.participants.find((candidate) => candidate.slotIndex === slotIndex);
      if (entry === undefined) throw new Error('missing participant comparison');
      const pick = picks[slotIndex];
      if (pick === undefined) throw new Error('missing draft pick');
      expect(entry.sourcePlayerId).toBe(pick.card.source.playerId);
      expect(entry.mutationIds).toEqual(pick.card.mutations.map((mutation) => mutation.mutationId));
      const mutatedTotals = zeroTestTotals();
      const baselineTotals = zeroTestTotals();
      for (let index = 0; index < 82; index += 1) {
        const mutated = before.userResults[index];
        const baseline = havoc.baselineUserResults[index];
        if (mutated === undefined || baseline === undefined) throw new Error('missing paired game');
        const mutatedLine = userSideBox(mutated, lock.userTeamId).players.find((line) => line.participantId === entry.mutatedParticipantId);
        const baselineLine = userSideBox(baseline, lock.userTeamId).players.find(
          (line) => line.participantId === entry.baselineParticipantId,
        );
        if (mutatedLine === undefined || baselineLine === undefined) throw new Error('missing slot line');
        accumulateLine(mutatedTotals, mutatedLine);
        accumulateLine(baselineTotals, baselineLine);
      }
      expect(entry.mutated).toEqual(mutatedTotals);
      expect(entry.baseline).toEqual(baselineTotals);
      expect(entry.deltas.points).toBe(entry.mutated.points - entry.baseline.points);
      expect(entry.deltas.minutes).toBe(entry.mutated.minutes - entry.baseline.minutes);
    }
    const afterSummary = summarizeUniverseEditionArcade(compared);
    expect(afterSummary.projection?.projectionDigest).toBe(beforeSummary.projection?.projectionDigest);
    expect(afterSummary.havoc?.comparisonStatus).toBe('complete');
    expect(canonicalJson(afterSummary.projection)).toBe(canonicalJson(beforeSummary.projection));
    const replay = simulateUniverseHavocComparison(before, CTX);
    expect(canonicalJson(replay.havoc)).toBe(canonicalJson(compared.havoc));
    const repeat = rejection(applyUniverseEditionArcadeCommand(compared, { kind: 'havoc-run-comparison' }, CATALOG, CTX));
    expect(repeat.code).toBe('phase-mismatch');
    expect(repeat.state).toEqual(compared);
    expect(universeGameResultSchema.safeParse(havoc.baselineUserResults[0]).success).toBe(true);
    expect(seasonDraftCatalogSchema.safeParse(CATALOG).success).toBe(true);
  });

  test('comparison is unavailable when rules disable the baseline', () => {
    const rules = createUniverseRuleSnapshot({
      ...UNIVERSE_PRESETS.havoc.defaultRules,
      arcade: { mutations: true, comparisonBaseline: false },
    });
    const state = createHavocState('run-havoc-nobase', { rules });
    expect(state.havoc?.comparisonStatus).toBe('unavailable');
    const outcome = rejection(applyUniverseEditionArcadeCommand(state, { kind: 'havoc-run-comparison' }, CATALOG, CTX));
    expect(outcome.code).toBe('invalid-state');
    expect(outcome.state).toEqual(state);
  });

  test('balances and required invariants hold for a normalized havoc result', () => {
    const regular = havocRegularComplete();
    for (const result of regular.userResults) {
      expect(result.round).toBe(result.slot);
      expect(result.homeScore).toBe(result.home.points);
      expect(result.awayScore).toBe(result.away.points);
      expect(result.home.players).toHaveLength(5);
      expect(result.away.players).toHaveLength(5);
      expect(result.winnerTeamId).toBe(result.homeScore > result.awayScore ? result.homeTeamId : result.awayTeamId);
      for (const box of [result.home, result.away]) {
        expect(box.fieldGoals.made).toBe(box.players.reduce((sum, line) => sum + line.fieldGoals.made, 0));
        expect(box.points).toBe(box.players.reduce((sum, line) => sum + line.points, 0) + (box.teamBonusPoints ?? 0));
      }
    }
  });
});

describe('universe arcade completed-run regression', () => {
  test('advance-playoffs rejects a completed run without changing revision, history, or awards', () => {
    const complete = havocCompleteState();
    const beforeSummary = summarizeUniverseEditionArcade(complete);
    const outcome = applyUniverseEditionArcadeCommand(complete, { kind: 'advance-playoffs', rounds: 1 }, CATALOG, CTX);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.code).toBe('phase-mismatch');
    expect(outcome.state).toEqual(complete);
    expect(outcome.state.revision).toBe(complete.revision);
    const afterSummary = summarizeUniverseEditionArcade(outcome.state);
    expect(afterSummary.stateDigest).toBe(beforeSummary.stateDigest);
    expect(afterSummary.projection?.history).toEqual(beforeSummary.projection?.history);
    expect(afterSummary.projection?.awards).toEqual(beforeSummary.projection?.awards);
    expect(afterSummary.projection?.projectionDigest).toBe(beforeSummary.projection?.projectionDigest);
  });
});
