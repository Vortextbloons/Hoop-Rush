import { afterEach, beforeEach, describe, expect, it, vi } from 'bun:test';
import type {
  CapRushAcceptGameCommand,
  CapRushDraftState,
  CapRushReport,
  CapRushStoredGame,
} from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_CAP_LINE_DOLLARS,
  CAP_RUSH_CONFERENCE_AI_GAMES,
  CAP_RUSH_GAME_COUNT,
  CAP_RUSH_RULES_VERSION,
  CAP_RUSH_SALARY_CURVE_VERSION,
  CAP_RUSH_SAVE_SCHEMA_VERSION,
  CAP_RUSH_SCHEMA_VERSION,
  CAP_RUSH_SEED_DERIVATION_VERSION,
  POSITIONS,
  capRushAcceptGameCommandSchema,
  capRushAcceptLeagueGamesCommandSchema,
  capRushCardSchema,
  capRushChoosePositionCommandSchema,
  capRushCommandResultSchema,
  capRushCreateDraftCommandSchema,
  capRushDraftStateSchema,
  capRushFinalizeSeasonCommandSchema,
  capRushLockLineupCommandSchema,
  capRushOfferIdSchema,
  capRushVersionSetSchema,
  commandIdSchema,
  idSchema,
  seedSchema,
} from '@hoop-rush/data-contracts';
import {
  ENGINE_VERSION,
  adaptCapRushCatalog,
  applyCapRushCommand,
  buildCapRushCatalogIndex,
  buildCapRushLeagueSchedule,
  buildCapRushLockedInputs,
  capRushAssignFranchise,
  capRushEmptyAggregate,
  capRushFoldAggregate,
  capRushLeagueFieldOf,
  capRushReport,
  capRushStateDigest,
  capRushStoredGameOf,
  createEngineContext,
  createCapRushDraftState,
  simulateCapRushGame,
  simulateCapRushLeagueSlot,
  soloToBattleInput,
  soloToBattleTape,
} from '@hoop-rush/engine';
import {
  DEFAULT_ERA_SIM_PROFILE,
  buildCapRushTestCatalog,
  buildFixtureBracket,
  capRushTestCatalogSource,
} from '@hoop-rush/test-fixtures';
import {
  CAP_RUSH_ACTIVE_DRAFT_RECORD_ID,
  storedCapRushDraftProgressRowSchema,
  storedCapRushHistoryRowSchema,
} from '../schemas/cap-rush-record.ts';
import {
  CapRushCommandConflictError,
  CapRushLoadError,
  CapRushStaleRevisionError,
  DexieCapRushRepository,
  capRushReportCommandError,
} from './cap-rush.ts';
import { HOOP_RUSH_DATABASE_STORES, HoopRushDatabase } from './dexie.ts';
import { DexieProfileRepository } from './profile.ts';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../testing/repo-test-support.ts';
import { prepareCommandCommit } from '@hoop-rush/data-contracts';

function setup() {
  const catalog = buildCapRushTestCatalog();
  const source = capRushTestCatalogSource(catalog);
  const index = buildCapRushCatalogIndex(adaptCapRushCatalog(catalog, source));
  const versionSet = capRushVersionSetSchema.parse({
    schemaVersion: CAP_RUSH_SCHEMA_VERSION,
    rulesVersion: CAP_RUSH_RULES_VERSION,
    salaryCurveVersion: CAP_RUSH_SALARY_CURVE_VERSION,
    seedDerivationVersion: CAP_RUSH_SEED_DERIVATION_VERSION,
    engineVersion: ENGINE_VERSION,
    profileVersion: 'test-profile-v1',
    dataVersion: source.dataVersion,
    catalogVersion: source.catalogVersion,
    catalogHash: source.catalogHash,
    bracketHash: 'b'.repeat(64),
    profileHash: 'c'.repeat(64),
  });
  const command = capRushCreateDraftCommandSchema.parse({
    command: 'create-cap-rush-draft',
    commandId: commandIdSchema.parse('cmd-create'),
    runId: idSchema.parse('run-test'),
    runSeed: seedSchema.parse('abc123def4567890'),
    variant: 'clash',
    versionSet,
    catalog: source,
  });
  const state = createCapRushDraftState(command, index);
  const result = capRushCommandResultSchema.parse({
    schemaVersion: CAP_RUSH_SCHEMA_VERSION,
    commandId: command.commandId,
    runId: state.runId,
    status: 'accepted',
    revisionBefore: 0,
    revisionAfter: state.revision,
    stateDigest: capRushStateDigest(state),
    rejection: null,
  });
  return { index, command, state, result };
}

function lockedRun(options: { league?: boolean } = {}) {
  const league = options.league ?? true;
  const { index, command: createCommand, state: created, result: createResult } = setup();
  const picks = POSITIONS.map((slot, ordinal) => {
    const player = index.bySlot.get(slot)?.[0];
    if (player === undefined) throw new Error(`test catalog has no ${slot}`);
    return {
      pickOrdinal: ordinal,
      slot,
      card: capRushCardSchema.parse({
        cardId: `crc-${String(ordinal).repeat(32)}`,
        offerId: capRushOfferIdSchema.parse(`cro-${'0'.repeat(32)}`),
        cardIndex: ordinal,
        slot,
        bucket: 'budget',
        source: player,
        salaryDollars: 10_000_000,
      }),
    };
  });
  const bracket = buildFixtureBracket();
  const takeover = league
    ? (() => {
        const field = capRushLeagueFieldOf(bracket);
        return {
          franchise: capRushAssignFranchise({ runSeed: created.runSeed, field }),
          games: buildCapRushLeagueSchedule({ runSeed: created.runSeed, field }).games,
        };
      })()
    : undefined;
  const locked = buildCapRushLockedInputs({
    runId: created.runId,
    runSeed: created.runSeed,
    variant: created.variant,
    versionSet: created.versionSet,
    catalog: created.catalog,
    picks,
    spin: null,
    bracket,
    profile: DEFAULT_ERA_SIM_PROFILE,
    ...(takeover === undefined ? {} : { takeover }),
  });
  const state = capRushDraftStateSchema.parse({
    ...created,
    revision: created.revision + 1,
    stage: 'locked',
    round: 5,
    offer: null,
    picks,
    locked,
    ...(takeover === undefined ? {} : { franchise: takeover.franchise }),
  });
  const command = capRushLockLineupCommandSchema.parse({
    command: 'lock-cap-rush-lineup',
    commandId: commandIdSchema.parse('cmd-lock'),
    runId: state.runId,
    expectedRevision: created.revision,
    picks: picks.map((pick) => ({ slot: pick.slot, cardId: pick.card.cardId })),
  });
  const result = capRushCommandResultSchema.parse({
    schemaVersion: CAP_RUSH_SCHEMA_VERSION,
    commandId: command.commandId,
    runId: state.runId,
    status: 'accepted',
    revisionBefore: created.revision,
    revisionAfter: state.revision,
    stateDigest: capRushStateDigest(state),
    rejection: null,
  });
  return { index, createCommand, createResult, created, command, result, state };
}

async function startLockedRun(
  repo: DexieCapRushRepository,
  options: { league?: boolean } = {},
): Promise<ReturnType<typeof lockedRun>> {
  const run = lockedRun(options);
  await repo.applyOutcome(
    prepareCommandCommit({
      outcome: { state: run.created, result: run.createResult },
      command: run.createCommand,
    }),
  );
  await repo.applyOutcome(
    prepareCommandCommit({
      outcome: { state: run.state, result: run.result },
      command: run.command,
    }),
  );
  return run;
}

function acceptBundle(
  index: ReturnType<typeof lockedRun>['index'],
  state: CapRushDraftState,
  gameNumber: number,
): {
  state: CapRushDraftState;
  result: ReturnType<typeof applyCapRushCommand>['result'];
  command: CapRushAcceptGameCommand;
  game: CapRushStoredGame;
} {
  if (state.locked === null) throw new Error('accept requires locked inputs');
  const simulation = simulateCapRushGame({
    locked: state.locked,
    gameNumber,
    context: createEngineContext(),
  });
  const game = capRushStoredGameOf(simulation);
  const command: CapRushAcceptGameCommand = capRushAcceptGameCommandSchema.parse({
    command: 'accept-cap-rush-game',
    commandId: commandIdSchema.parse(`cmd-game-${String(gameNumber)}`),
    runId: state.runId,
    expectedRevision: state.revision,
    cursor: gameNumber,
    inputDigest: game.summary.inputDigest,
    resultDigest: game.summary.resultDigest,
    isolations: simulation.facts.filter((fact) => fact.kind === 'isolation').length,
    strikes: simulation.facts.filter((fact) => fact.kind === 'strike').length,
    summary: game.summary,
  });
  return { ...applyCapRushCommand(state, command, { index }), command, game };
}

let db: HoopRushDatabase;

let repository: DexieCapRushRepository;

beforeEach(() => {
  resetIndexedDb();
  db = new HoopRushDatabase(testDatabaseName('cap-rush'));
  repository = new DexieCapRushRepository(db);
});

afterEach(() => {
  db.close();
  restoreIndexedDb();
});

describe('cap rush repository', () => {
  it('rejects a commit expectation that disagrees with its receipt without writing', async () => {
    const { state, result, command } = setup();
    await expect(
      repository.applyOutcome({
        ...prepareCommandCommit({ outcome: { state, result }, command }),
        expectedRevision: 99,
      }),
    ).rejects.toThrow('commit expected revision');
    expect(await repository.loadActiveDraft()).toBeNull();
    expect(await db.capRushCommands.count()).toBe(0);
  });

  it('rolls back every table when a commit fails partway through', async () => {
    const run = await startLockedRun(repository);
    const before = await repository.loadActiveDraft();
    const commandsBefore = await db.capRushCommands.count();

    // Accept a real game, but fail after the artifact write by making the
    // history insert invalid. Dexie must roll back the whole transaction.
    const bundle = acceptBundle(run.index, run.state, 1);
    const broken = {
      ...bundle,
      report: { runId: 'wrong-run' } as unknown as CapRushReport,
    };
    await expect(
      repository.applyOutcome(
        prepareCommandCommit({
          outcome: { state: broken.state, result: broken.result },
          command: broken.command,
          game: broken.game,
          report: broken.report,
        }),
      ),
    ).rejects.toThrow();

    // Nothing from the failed commit survived.
    expect(await repository.loadActiveDraft()).toEqual(before);
    expect(await db.capRushCommands.count()).toBe(commandsBefore);
    expect(await repository.listRunGames(run.state.runId)).toEqual([]);
  });

  it('rolls back the locked-input row when the first lock commit fails', async () => {
    const run = lockedRun();
    await repository.applyOutcome(
      prepareCommandCommit({
        outcome: { state: run.created, result: run.createResult },
        command: run.createCommand,
      }),
    );
    const failWrite = vi
      .spyOn(db.capRushActive, 'put')
      .mockRejectedValueOnce(new Error('active save failed'));
    await expect(
      repository.applyOutcome(
        prepareCommandCommit({
          outcome: { state: run.state, result: run.result },
          command: run.command,
        }),
      ),
    ).rejects.toThrow('active save failed');
    failWrite.mockRestore();
    expect(await db.capRushLockedInputs.count()).toBe(0);
    expect(await repository.loadActiveDraft()).toEqual(run.created);
    expect(await repository.loadCommandResult(run.command.commandId)).toBeNull();
  });

  it('replaying an accepted receipt writes no duplicate artifacts', async () => {
    const run = await startLockedRun(repository);
    const bundle = acceptBundle(run.index, run.state, 1);
    const outcome = { state: bundle.state, result: bundle.result };

    const first = await repository.applyOutcome(
      prepareCommandCommit({
        outcome,
        command: bundle.command,
        game: bundle.game,
      }),
    );
    const gamesAfterFirst = await repository.listRunGames(run.state.runId);
    const commandsAfterFirst = await db.capRushCommands.count();

    const replay = await repository.applyOutcome(
      prepareCommandCommit({
        outcome,
        command: bundle.command,
        game: bundle.game,
      }),
    );

    expect(replay).toEqual(first);
    expect(await repository.listRunGames(run.state.runId)).toHaveLength(gamesAfterFirst.length);
    expect(await db.capRushCommands.count()).toBe(commandsAfterFirst);
  });

  it('replaying an accepted game does not re-award profile achievements', async () => {
    const run = await startLockedRun(repository);
    const profiles = new DexieProfileRepository(db);
    await profiles.initialize(crypto.randomUUID());
    const bindingId = `cap-rush:${run.state.runId}`;
    await profiles.bind(bindingId);
    const bundle = acceptBundle(run.index, run.state, 1);
    const outcome = { state: bundle.state, result: bundle.result };

    await repository.applyOutcome(
      prepareCommandCommit({ outcome, command: bundle.command, game: bundle.game }),
    );
    const profileAfterFirst = await profiles.loadBound(bindingId);
    const receiptsAfterFirst = await db.profileGames.count();

    await repository.applyOutcome(
      prepareCommandCommit({ outcome, command: bundle.command, game: bundle.game }),
    );

    expect(await profiles.loadBound(bindingId)).toEqual(profileAfterFirst);
    expect(await db.profileGames.count()).toBe(receiptsAfterFirst);
  });

  it('persists the created draft and resumes it', async () => {
    const { command, state, result } = setup();
    await repository.applyOutcome(prepareCommandCommit({ outcome: { state, result }, command }));
    expect(await repository.loadActiveDraft()).toEqual(state);
    expect(await repository.loadCommandResult(command.commandId)).toEqual(result);
  });

  it('opens the playoff game store for a run without playoff games', async () => {
    expect(await repository.listPlayoffGames('run-test')).toEqual([]);
    expect(HOOP_RUSH_DATABASE_STORES.capRushPlayoffGames).toBe('[runId+gameId], runId');
  });

  it('allows reports from both finalize commands', () => {
    const seasonReport = { postseason: undefined } as unknown as CapRushReport;
    const postseasonReport = { postseason: {} } as unknown as CapRushReport;
    const seasonCommand = { command: 'finalize-cap-rush-season' } as unknown as Parameters<
      typeof capRushReportCommandError
    >[0]['command'];
    const postseasonCommand = { command: 'finalize-cap-rush-postseason' } as unknown as Parameters<
      typeof capRushReportCommandError
    >[0]['command'];
    expect(capRushReportCommandError({ command: seasonCommand, report: seasonReport })).toBeNull();
    expect(
      capRushReportCommandError({ command: postseasonCommand, report: postseasonReport }),
    ).toBeNull();
    expect(capRushReportCommandError({ command: postseasonCommand, report: seasonReport })).toBe(
      'a postseason finalize report requires its bracket',
    );
    expect(capRushReportCommandError({ command: seasonCommand, report: postseasonReport })).toBe(
      'a regular-season report cannot carry a postseason bracket',
    );
    expect(
      capRushReportCommandError({
        command: { command: 'accept-cap-rush-game' } as never,
        report: seasonReport,
      }),
    ).toBe('a cap rush report requires a finalize command');
  });

  it('rejects a changed outcome state before persisting its verified digest', async () => {
    const { command, state, result } = setup();
    await expect(
      repository.applyOutcome(
        prepareCommandCommit({
          outcome: { state: { ...state, revision: state.revision + 1 }, result },
          command,
        }),
      ),
    ).rejects.toBeInstanceOf(CapRushLoadError);
    expect(await db.capRushActive.count()).toBe(0);
    expect(await db.capRushCommands.count()).toBe(0);
  });

  it('keeps the same receipt for a duplicate command id', async () => {
    const { command, state, result } = setup();
    await repository.applyOutcome(prepareCommandCommit({ outcome: { state, result }, command }));
    const duplicate = await repository.applyOutcome(
      prepareCommandCommit({ outcome: { state, result }, command }),
    );
    expect(duplicate).toEqual(result);
    expect(await db.capRushCommands.count()).toBe(1);
  });

  it('rejects reusing a command id with different content', async () => {
    const { command, state, result } = setup();
    await repository.applyOutcome(prepareCommandCommit({ outcome: { state, result }, command }));
    const choose = capRushChoosePositionCommandSchema.parse({
      command: 'choose-cap-rush-position',
      commandId: command.commandId,
      runId: state.runId,
      expectedRevision: state.revision,
      slot: 'PG',
    });
    const outcome = {
      state,
      result: capRushCommandResultSchema.parse({
        ...result,
        revisionBefore: state.revision,
        revisionAfter: state.revision,
        status: 'rejected',
        rejection: { code: 'phase-mismatch', message: 'test' },
      }),
    };
    await expect(
      repository.applyOutcome(prepareCommandCommit({ outcome, command: choose })),
    ).rejects.toBeInstanceOf(CapRushCommandConflictError);
  });

  it('rejects a stale revision without changing the draft', async () => {
    const { command, state, result } = setup();
    await repository.applyOutcome(prepareCommandCommit({ outcome: { state, result }, command }));
    const choose = capRushChoosePositionCommandSchema.parse({
      command: 'choose-cap-rush-position',
      commandId: commandIdSchema.parse('cmd-choose'),
      runId: state.runId,
      expectedRevision: 0,
      slot: 'PG',
    });
    const stale = {
      state,
      result: capRushCommandResultSchema.parse({
        ...result,
        commandId: choose.commandId,
        revisionBefore: 0,
        revisionAfter: state.revision,
        status: 'accepted',
        rejection: null,
      }),
    };
    await expect(
      repository.applyOutcome(prepareCommandCommit({ outcome: stale, command: choose })),
    ).rejects.toBeInstanceOf(CapRushStaleRevisionError);
    expect(await repository.loadActiveDraft()).toEqual(state);
  });

  it('clears the active draft and its command receipts', async () => {
    const { command, state, result } = setup();
    await repository.applyOutcome(prepareCommandCommit({ outcome: { state, result }, command }));
    await repository.clearActiveDraft();
    expect(await repository.loadActiveDraft()).toBeNull();
    expect(await db.capRushCommands.count()).toBe(0);
  });

  it('rejects a stored draft whose digest does not match', async () => {
    const { state } = setup();
    const row = storedCapRushDraftProgressRowSchema.parse({
      saveSchemaVersion: CAP_RUSH_SAVE_SCHEMA_VERSION,
      recordId: CAP_RUSH_ACTIVE_DRAFT_RECORD_ID,
      runId: state.runId,
      revision: state.revision,
      stateDigest: '0'.repeat(32),
      draft: state,
      createdAtIso: '2026-01-01T00:00:00.000Z',
      updatedAtIso: '2026-01-01T00:00:00.000Z',
    });
    await db.capRushActive.put(row);
    await expect(repository.loadActiveDraft()).rejects.toBeInstanceOf(CapRushLoadError);
  });

  it('rejects an old postseason without deleting the save', async () => {
    await startLockedRun(repository);
    const row = await db.capRushActive.get(CAP_RUSH_ACTIVE_DRAFT_RECORD_ID);
    if (!row) throw new Error('missing version-4 locked run');
    await db.capRushActive.put({
      ...row,
      draft: { ...row.draft, postseason: { version: 'cap-rush-postseason-v1' } },
    } as never);
    await expect(repository.loadActiveDraft()).rejects.toMatchObject({ code: 'unsupported' });
    expect(await db.capRushActive.get(CAP_RUSH_ACTIVE_DRAFT_RECORD_ID)).toBeDefined();
  });

  it('recognizes an older rules version in a locked active run as unsupported', async () => {
    await startLockedRun(repository);
    const row = await db.capRushActive.get(CAP_RUSH_ACTIVE_DRAFT_RECORD_ID);
    if (!row) throw new Error('missing version-4 locked run');
    await db.capRushActive.put({
      ...row,
      draft: {
        ...row.draft,
        versionSet: { ...row.draft.versionSet, rulesVersion: 'cap-rush-rules-v1' },
      },
    } as never);
    await expect(repository.loadActiveDraft()).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('recognizes an older salary curve in a locked active run as unsupported', async () => {
    await startLockedRun(repository);
    const row = await db.capRushActive.get(CAP_RUSH_ACTIVE_DRAFT_RECORD_ID);
    if (!row) throw new Error('missing version-4 locked run');
    await db.capRushActive.put({
      ...row,
      draft: {
        ...row.draft,
        versionSet: { ...row.draft.versionSet, salaryCurveVersion: 'cap-rush-salary-v1' },
      },
    } as never);
    await expect(repository.loadActiveDraft()).rejects.toMatchObject({ code: 'unsupported' });
    expect(await db.capRushActive.get(CAP_RUSH_ACTIVE_DRAFT_RECORD_ID)).toBeDefined();
    await repository.clearActiveDraft();
    expect(await repository.loadActiveDraft()).toBeNull();
  });

  it('reports an unsupported stored save schema version', async () => {
    await db.capRushActive.put({
      saveSchemaVersion: CAP_RUSH_SAVE_SCHEMA_VERSION + 1,
      recordId: CAP_RUSH_ACTIVE_DRAFT_RECORD_ID,
      runId: 'run-test',
      revision: 1,
      stateDigest: '0'.repeat(32),
      draft: {},
      createdAtIso: '2026-01-01T00:00:00.000Z',
      updatedAtIso: '2026-01-01T00:00:00.000Z',
    } as never);
    await expect(repository.loadActiveDraft()).rejects.toMatchObject({
      code: 'unsupported',
      message: `cap rush draft could not be loaded: stored save schema ${String(CAP_RUSH_SAVE_SCHEMA_VERSION + 1)} does not match current ${String(CAP_RUSH_SAVE_SCHEMA_VERSION)}`,
    });
  });

  it('round-trips an accepted game beside the draft revision', async () => {
    const { index, state } = await startLockedRun(repository);
    const bundle = acceptBundle(index, state, 1);
    expect(bundle.result.status).toBe('accepted');
    await repository.applyOutcome(
      prepareCommandCommit({
        outcome: { state: bundle.state, result: bundle.result },
        command: bundle.command,
        game: bundle.game,
      }),
    );
    expect(await repository.readRunGame(state.runId, 1)).toEqual(bundle.game);
    expect(await repository.listRunGames(state.runId)).toEqual([bundle.game]);
    expect((await repository.loadActiveDraft())?.season.games).toEqual([bundle.game.summary]);
    expect(await repository.readRunGame(state.runId, 2)).toBeNull();

    db.close();
    await db.open();
    const reopened = new DexieCapRushRepository(db);
    expect(await reopened.readRunGame(state.runId, 1)).toEqual(bundle.game);
    expect(await reopened.listRunGames(state.runId)).toHaveLength(1);
  });

  it('atomically saves and resumes playback, blocks advance, and resolves without changing simulation state', async () => {
    const { index, state } = await startLockedRun(repository);
    if (state.locked === null) throw new Error('missing locked inputs');
    const simulation = simulateCapRushGame({
      locked: state.locked,
      gameNumber: 1,
      context: createEngineContext(),
    });
    const bundle = acceptBundle(index, state, 1);
    const game = {
      ...bundle.game,
      playback: {
        input: soloToBattleInput(simulation.input),
        tape: soloToBattleTape(simulation.tape, simulation.result.humanSide),
        facts: [...simulation.facts],
        cursor: 0,
      },
    };
    await repository.applyOutcome(
      prepareCommandCommit({
        outcome: { state: bundle.state, result: bundle.result },
        command: bundle.command,
        game,
      }),
    );
    expect((await repository.readRunGame(state.runId, 1))?.playback).toEqual(game.playback);
    const next = acceptBundle(index, bundle.state, 2);
    await expect(
      repository.applyOutcome(
        prepareCommandCommit({
          outcome: { state: next.state, result: next.result },
          command: next.command,
          game: next.game,
        }),
      ),
    ).rejects.toThrow('pending broadcast');
    await repository.updatePlayback(state.runId, 1, 10, false);
    await repository.updatePlayback(state.runId, 1, 5, false);
    expect((await repository.readRunGame(state.runId, 1))?.playback?.cursor).toBe(10);
    await expect(repository.updatePlayback(state.runId, 1, 10, true)).rejects.toThrow(
      'final event',
    );
    const total = simulation.tape.events.length + simulation.tape.scoring.length;
    await repository.updatePlayback(state.runId, 1, total, true);
    expect((await repository.readRunGame(state.runId, 1))?.playback).toBeUndefined();
    expect(await repository.loadActiveDraft()).toEqual(bundle.state);
    await repository.applyOutcome(
      prepareCommandCommit({
        outcome: { state: next.state, result: next.result },
        command: next.command,
        game: next.game,
      }),
    );
    expect((await repository.loadActiveDraft())?.season.games.length).toBe(2);
  });

  it('saves a background league slot while a broadcast is pending', async () => {
    const { index, state } = await startLockedRun(repository, { league: true });
    if (state.locked === null || state.locked.leagueSchedule === undefined) {
      throw new Error('missing league schedule');
    }
    const context = createEngineContext();
    const simulation = simulateCapRushGame({
      locked: state.locked,
      gameNumber: 1,
      context,
    });
    const bundle = acceptBundle(index, state, 1);
    await repository.applyOutcome(
      prepareCommandCommit({
        outcome: { state: bundle.state, result: bundle.result },
        command: bundle.command,
        game: {
          ...bundle.game,
          playback: {
            input: soloToBattleInput(simulation.input),
            tape: soloToBattleTape(simulation.tape, simulation.result.humanSide),
            facts: [...simulation.facts],
            cursor: 0,
          },
        },
      }),
    );
    const leagueGames = simulateCapRushLeagueSlot({
      locked: state.locked,
      slot: 1,
      context,
    });
    const command = capRushAcceptLeagueGamesCommandSchema.parse({
      command: 'accept-cap-rush-league-games',
      commandId: commandIdSchema.parse('cmd-league-1'),
      runId: state.runId,
      expectedRevision: bundle.state.revision,
      slot: 1,
      leagueGameIds: leagueGames.map((game) => game.gameId),
    });
    const outcome = applyCapRushCommand(bundle.state, command, { index });
    expect(outcome.result.status).toBe('accepted');
    await repository.applyOutcome(prepareCommandCommit({ outcome, command, leagueGames }));
    expect((await repository.loadActiveDraft())?.season.leagueGamesAccepted).toBe(
      leagueGames.length,
    );
    expect(await repository.listLeagueResults(state.runId)).toHaveLength(leagueGames.length);
    const firstLeagueGame = leagueGames[0];
    if (firstLeagueGame === undefined) throw new Error('missing league game');
    expect(await repository.readLeagueGame(state.runId, firstLeagueGame.gameId)).toEqual(
      firstLeagueGame,
    );
    expect(await repository.readLeagueAggregate(state.runId)).toMatchObject({
      games: leagueGames.length,
    });

    const next = acceptBundle(index, outcome.state, 2);
    const advance = await repository
      .applyOutcome(
        prepareCommandCommit({
          outcome: { state: next.state, result: next.result },
          command: next.command,
          game: next.game,
        }),
      )
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(advance).toBeInstanceOf(Error);
    expect((advance as Error).message).toContain('pending broadcast');
  });

  it('stores compact league receipts, keeps boxes in the game table, and resumes the aggregate', async () => {
    const { index, state } = await startLockedRun(repository, { league: true });
    if (state.locked === null) throw new Error('missing locked inputs');
    const context = createEngineContext();
    const leagueGames = simulateCapRushLeagueSlot({ locked: state.locked, slot: 1, context });
    const command = capRushAcceptLeagueGamesCommandSchema.parse({
      command: 'accept-cap-rush-league-games',
      commandId: commandIdSchema.parse('cmd-league-receipt'),
      runId: state.runId,
      expectedRevision: state.revision,
      slot: 1,
      leagueGameIds: leagueGames.map((game) => game.gameId),
    });
    const outcome = applyCapRushCommand(state, command, { index });
    expect(outcome.result.status).toBe('accepted');
    await repository.applyOutcome(prepareCommandCommit({ outcome, command, leagueGames }));

    // The receipt carries identifiers only; the box scores live in their table.
    const stored = await db.capRushCommands.get(command.commandId);
    if (stored === undefined) throw new Error('missing stored command');
    expect(stored.command).toEqual(command);
    expect('box' in stored.command).toBe(false);
    const firstGame = leagueGames[0];
    if (firstGame === undefined) throw new Error('missing league game');
    expect(await repository.readLeagueGame(state.runId, firstGame.gameId)).toEqual(firstGame);

    const aggregate = await repository.readLeagueAggregate(state.runId);
    expect(aggregate?.games).toBe(leagueGames.length);

    db.close();
    await db.open();
    const reopened = new DexieCapRushRepository(db);
    expect(await reopened.listLeagueResults(state.runId)).toHaveLength(leagueGames.length);
    expect(await reopened.readLeagueAggregate(state.runId)).toEqual(aggregate);
    expect(await reopened.readLeagueGame(state.runId, firstGame.gameId)).toEqual(firstGame);
  });

  it('updates playback by writing only the cursor record', async () => {
    const { index, state } = await startLockedRun(repository);
    if (state.locked === null) throw new Error('missing locked inputs');
    const simulation = simulateCapRushGame({
      locked: state.locked,
      gameNumber: 1,
      context: createEngineContext(),
    });
    const bundle = acceptBundle(index, state, 1);
    await repository.applyOutcome(
      prepareCommandCommit({
        outcome: { state: bundle.state, result: bundle.result },
        command: bundle.command,
        game: {
          ...bundle.game,
          playback: {
            input: soloToBattleInput(simulation.input),
            tape: soloToBattleTape(simulation.tape, simulation.result.humanSide),
            facts: [...simulation.facts],
            cursor: 0,
          },
        },
      }),
    );
    const key = [state.runId, 'regular:1'] as const;
    const evidenceBefore = await db.capRushPlaybackEvidence.get(key);
    const gameBefore = await db.capRushGames.get([state.runId, 1]);
    await repository.updatePlayback(state.runId, 1, 1, false);
    expect(await db.capRushPlaybackEvidence.get(key)).toEqual(evidenceBefore);
    expect(await db.capRushGames.get([state.runId, 1])).toEqual(gameBefore);
    expect((await db.capRushPlaybackCursors.get(key))?.cursor).toBe(1);
    expect((await repository.readRunGame(state.runId, 1))?.playback?.cursor).toBe(1);
  });

  it('rejects a malformed stored game record on read', async () => {
    const { index, state } = await startLockedRun(repository);
    const bundle = acceptBundle(index, state, 1);
    await repository.applyOutcome(
      prepareCommandCommit({
        outcome: { state: bundle.state, result: bundle.result },
        command: bundle.command,
        game: bundle.game,
      }),
    );
    await db.capRushGames.put({
      saveSchemaVersion: CAP_RUSH_SAVE_SCHEMA_VERSION,
      runId: state.runId,
      gameNumber: 1,
      game: { ...bundle.game, summary: { ...bundle.game.summary, humanPoints: -5 } },
      updatedAtIso: '2026-01-01T00:00:00.000Z',
    } as never);
    await expect(repository.readRunGame(state.runId, 1)).rejects.toMatchObject({
      code: 'malformed',
    });
    await expect(repository.listRunGames(state.runId)).rejects.toBeInstanceOf(CapRushLoadError);
    await db.capRushGames.put({
      saveSchemaVersion: CAP_RUSH_SAVE_SCHEMA_VERSION + 1,
      runId: state.runId,
      gameNumber: 1,
      game: bundle.game,
      updatedAtIso: '2026-01-01T00:00:00.000Z',
    } as never);
    await expect(repository.readRunGame(state.runId, 1)).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  it('stores locked inputs once and keeps every later progress row small', async () => {
    const run = await startLockedRun(repository, { league: true });
    if (run.state.locked === null) throw new Error('missing locked inputs');
    const lockedRow = await db.capRushLockedInputs.get(run.state.runId);
    if (lockedRow === undefined) throw new Error('missing locked-input row');
    expect(lockedRow.locked).toEqual(run.state.locked);

    const active = await db.capRushActive.get(CAP_RUSH_ACTIVE_DRAFT_RECORD_ID);
    if (!active) throw new Error('missing version-4 progress row');
    expect(active.draft.locked).toEqual({
      runId: run.state.runId,
      digest: lockedRow.digest,
    });
    expect(JSON.stringify(active).length * 10).toBeLessThan(JSON.stringify(lockedRow).length);

    const putLocked = vi.spyOn(db.capRushLockedInputs, 'put');
    const bundle = acceptBundle(run.index, run.state, 1);
    await repository.applyOutcome(
      prepareCommandCommit({
        outcome: { state: bundle.state, result: bundle.result },
        command: bundle.command,
        game: bundle.game,
      }),
    );
    expect(putLocked).not.toHaveBeenCalled();
    putLocked.mockRestore();
    expect(await repository.loadActiveDraft()).toEqual(bundle.state);
    expect(await db.capRushLockedInputs.count()).toBe(1);
  });

  it('rejects a progress row whose locked record is missing or tampered with', async () => {
    const run = await startLockedRun(repository);
    const lockedRow = await db.capRushLockedInputs.get(run.state.runId);
    if (lockedRow === undefined) throw new Error('missing locked-input row');
    await db.capRushLockedInputs.delete(run.state.runId);
    await expect(repository.loadActiveDraft()).rejects.toMatchObject({ code: 'malformed' });

    await db.capRushLockedInputs.put({ ...lockedRow, digest: '0'.repeat(32) });
    await expect(repository.loadActiveDraft()).rejects.toMatchObject({ code: 'malformed' });

    await db.capRushLockedInputs.put({
      ...lockedRow,
      locked: { ...lockedRow.locked, payrollDollars: lockedRow.locked.payrollDollars + 1 },
    });
    await expect(repository.loadActiveDraft()).rejects.toMatchObject({ code: 'malformed' });
  });

  it('reports a version-3 active save as unsupported and leaves profiles intact', async () => {
    const run = lockedRun();
    await db.profiles.put({ id: 'profile-keep' } as never);
    await db.capRushActive.put({
      saveSchemaVersion: 3,
      recordId: CAP_RUSH_ACTIVE_DRAFT_RECORD_ID,
      runId: run.state.runId,
      revision: run.state.revision,
      stateDigest: capRushStateDigest(run.state),
      draft: run.state,
      createdAtIso: '2026-01-01T00:00:00.000Z',
      updatedAtIso: '2026-01-01T00:00:00.000Z',
    } as never);

    await expect(repository.loadActiveDraft()).rejects.toMatchObject({ code: 'unsupported' });
    expect(await db.capRushActive.get(CAP_RUSH_ACTIVE_DRAFT_RECORD_ID)).toBeDefined();
    expect(await db.capRushLockedInputs.count()).toBe(0);
    expect(await db.profiles.get('profile-keep')).toBeDefined();
  });

  it('lists league results from score rows without parsing boxes and backfills old saves', async () => {
    const { index, state } = await startLockedRun(repository, { league: true });
    if (state.locked === null) throw new Error('missing locked inputs');
    const leagueGames = simulateCapRushLeagueSlot({
      locked: state.locked,
      slot: 1,
      context: createEngineContext(),
    });
    const command = capRushAcceptLeagueGamesCommandSchema.parse({
      command: 'accept-cap-rush-league-games',
      commandId: commandIdSchema.parse('cmd-league-scores'),
      runId: state.runId,
      expectedRevision: state.revision,
      slot: 1,
      leagueGameIds: leagueGames.map((game) => game.gameId),
    });
    const outcome = applyCapRushCommand(state, command, { index });
    expect(outcome.result.status).toBe('accepted');
    await repository.applyOutcome(prepareCommandCommit({ outcome, command, leagueGames }));

    const scores = await db.capRushLeagueResults.where('runId').equals(state.runId).toArray();
    expect(scores).toHaveLength(leagueGames.length);
    for (const row of scores) {
      expect('box' in row.result).toBe(false);
      expect(JSON.stringify(row).length).toBeLessThan(2_000);
    }
    expect(await repository.listLeagueResults(state.runId)).toHaveLength(leagueGames.length);

    const first = leagueGames[0];
    if (first === undefined) throw new Error('missing league game');
    expect(await repository.readLeagueGame(state.runId, first.gameId)).toEqual(first);

    // A full box malformed for the list projection proves listing does not
    // deserialize boxes while score rows are complete.
    const gameRow = await db.capRushLeagueGames.get([state.runId, first.gameId]);
    if (gameRow === undefined) throw new Error('missing stored league game');
    await db.capRushLeagueGames.put({
      ...gameRow,
      game: { ...gameRow.game, box: null },
    } as never);
    expect(await repository.listLeagueResults(state.runId)).toHaveLength(leagueGames.length);
    await expect(repository.readLeagueGame(state.runId, first.gameId)).rejects.toMatchObject({
      code: 'malformed',
    });
    await db.capRushLeagueGames.put(gameRow);

    // Emulate a version-15 save: full boxes exist without score rows. The
    // first read returns the projected results and caches them for next time.
    await db.capRushLeagueResults.clear();
    const legacyResults = await repository.listLeagueResults(state.runId);
    expect(legacyResults).toHaveLength(leagueGames.length);
    expect(await db.capRushLeagueResults.count()).toBe(leagueGames.length);
    expect(await repository.listLeagueResults(state.runId)).toEqual(legacyResults);

    // A partly migrated save (some score rows, more full boxes) must not hide
    // the legacy results behind a matching prefix.
    const scoresAgain = await db.capRushLeagueResults.where('runId').equals(state.runId).toArray();
    await db.capRushLeagueResults.clear();
    await db.capRushLeagueResults.bulkPut(scoresAgain.slice(0, 5));
    expect(await repository.listLeagueResults(state.runId)).toHaveLength(leagueGames.length);
    expect(await db.capRushLeagueResults.count()).toBe(leagueGames.length);

    // The aggregate is authoritative: a missing box must not make complete
    // score rows look stale and trigger a projection over the remaining boxes.
    await db.capRushLeagueGames.delete([state.runId, first.gameId]);
    expect(await repository.listLeagueResults(state.runId)).toHaveLength(leagueGames.length);
    expect(await db.capRushLeagueResults.count()).toBe(leagueGames.length);
  });

  it('rolls back boxes, score rows, aggregate, and the receipt when the score write fails', async () => {
    const { index, state } = await startLockedRun(repository, { league: true });
    if (state.locked === null) throw new Error('missing locked inputs');
    const bundle = acceptBundle(index, state, 1);
    const leagueGames = simulateCapRushLeagueSlot({
      locked: state.locked,
      slot: 1,
      context: createEngineContext(),
    });
    const command = capRushAcceptGameCommandSchema.parse({
      ...bundle.command,
      leagueGameIds: leagueGames.map((game) => game.gameId),
    });
    const outcome = applyCapRushCommand(state, command, { index });
    expect(outcome.result.status).toBe('accepted');
    const failWrite = vi
      .spyOn(db.capRushLeagueResults, 'bulkPut')
      .mockRejectedValueOnce(new Error('score save failed'));
    await expect(
      repository.applyOutcome(
        prepareCommandCommit({ outcome, command, game: bundle.game, leagueGames }),
      ),
    ).rejects.toThrow('score save failed');
    failWrite.mockRestore();
    expect(await repository.readRunGame(state.runId, 1)).toBeNull();
    expect(await db.capRushLeagueGames.where('runId').equals(state.runId).count()).toBe(0);
    expect(await db.capRushLeagueResults.where('runId').equals(state.runId).count()).toBe(0);
    expect(await repository.readLeagueAggregate(state.runId)).toBeNull();
    expect(await repository.loadActiveDraft()).toEqual(state);
    expect(await repository.loadCommandResult(command.commandId)).toBeNull();
  });

  it('clears locked inputs and score rows with the active run', async () => {
    const run = await startLockedRun(repository, { league: true });
    if (run.state.locked === null) throw new Error('missing locked inputs');
    const leagueGames = simulateCapRushLeagueSlot({
      locked: run.state.locked,
      slot: 1,
      context: createEngineContext(),
    });
    const command = capRushAcceptLeagueGamesCommandSchema.parse({
      command: 'accept-cap-rush-league-games',
      commandId: commandIdSchema.parse('cmd-league-clear'),
      runId: run.state.runId,
      expectedRevision: run.state.revision,
      slot: 1,
      leagueGameIds: leagueGames.map((game) => game.gameId),
    });
    const outcome = applyCapRushCommand(run.state, command, { index: run.index });
    expect(outcome.result.status).toBe('accepted');
    await repository.applyOutcome(prepareCommandCommit({ outcome, command, leagueGames }));
    expect(await db.capRushLockedInputs.count()).toBe(1);
    expect(await db.capRushLeagueResults.count()).toBe(leagueGames.length);
    await repository.clearActiveDraft();
    expect(await db.capRushLockedInputs.count()).toBe(0);
    expect(await db.capRushLeagueResults.count()).toBe(0);
  });

  it('retains completed league and playoff rows when clearing a finalized run', async () => {
    const run = await startLockedRun(repository, { league: true });
    if (run.state.locked === null) throw new Error('missing locked inputs');
    const leagueGames = simulateCapRushLeagueSlot({
      locked: run.state.locked,
      slot: 1,
      context: createEngineContext(),
    });
    const command = capRushAcceptLeagueGamesCommandSchema.parse({
      command: 'accept-cap-rush-league-games',
      commandId: commandIdSchema.parse('cmd-league-complete-clear'),
      runId: run.state.runId,
      expectedRevision: run.state.revision,
      slot: 1,
      leagueGameIds: leagueGames.map((game) => game.gameId),
    });
    const outcome = applyCapRushCommand(run.state, command, { index: run.index });
    expect(outcome.result.status).toBe('accepted');
    await repository.applyOutcome(prepareCommandCommit({ outcome, command, leagueGames }));
    await db.capRushReports.put({ runId: run.state.runId } as never);
    await db.capRushPlayoffGames.put({ runId: run.state.runId, gameId: 'fcp-test' } as never);

    await repository.clearActiveDraft();

    expect(await db.capRushActive.get(CAP_RUSH_ACTIVE_DRAFT_RECORD_ID)).toBeUndefined();
    expect(await db.capRushLockedInputs.count()).toBe(0);
    expect(await db.capRushLeagueGames.where('runId').equals(run.state.runId).count()).toBe(
      leagueGames.length,
    );
    expect(await db.capRushLeagueResults.where('runId').equals(run.state.runId).count()).toBe(
      leagueGames.length,
    );
    expect(await db.capRushPlayoffGames.where('runId').equals(run.state.runId).count()).toBe(1);
    expect(await repository.readLeagueAggregate(run.state.runId)).not.toBeNull();
  });

  it('orders history newest first and skips runs from older save schemas', async () => {
    const rows = [
      { runId: 'run-older', completedAtIso: '2026-01-01T00:00:00.000Z', wins: 50, losses: 32 },
      { runId: 'run-newer', completedAtIso: '2026-03-01T00:00:00.000Z', wins: 82, losses: 0 },
      { runId: 'run-middle', completedAtIso: '2026-02-01T00:00:00.000Z', wins: 60, losses: 22 },
    ];
    for (const row of rows) {
      await db.capRushHistory.put(
        storedCapRushHistoryRowSchema.parse({
          saveSchemaVersion: CAP_RUSH_SAVE_SCHEMA_VERSION,
          runId: row.runId,
          variant: 'roulette',
          payrollStatus: 'first-apron',
          payrollDollars: CAP_RUSH_CAP_LINE_DOLLARS,
          wins: row.wins,
          losses: row.losses,
          perfectSeason: row.losses === 0,
          completedAtIso: row.completedAtIso,
        }),
      );
    }
    await db.capRushHistory.put({
      saveSchemaVersion: 3,
      runId: 'run-legacy',
      variant: 'clash',
      payrollStatus: 'under-cap',
      payrollDollars: 50_000_000,
      wins: 10,
      losses: 72,
      perfectSeason: false,
      completedAtIso: '2026-04-01T00:00:00.000Z',
    } as never);
    const history = await repository.listHistory();
    expect(history.map((entry) => entry.runId as string)).toEqual([
      'run-newer',
      'run-middle',
      'run-older',
    ]);
    expect(history[0]).toMatchObject({ wins: 82, perfectSeason: true, variant: 'roulette' });
  });

  it('atomically saves user and league results together and rolls both back on failure', async () => {
    const { index, state } = await startLockedRun(repository, { league: true });
    if (state.locked === null) throw new Error('missing locked inputs');
    const bundle = acceptBundle(index, state, 1);
    const leagueGames = simulateCapRushLeagueSlot({
      locked: state.locked,
      slot: 1,
      context: createEngineContext(),
    });
    const command = capRushAcceptGameCommandSchema.parse({
      ...bundle.command,
      leagueGameIds: leagueGames.map((game) => game.gameId),
    });
    const outcome = applyCapRushCommand(state, command, { index });
    expect(outcome.result.status).toBe('accepted');
    const failWrite = vi
      .spyOn(db.capRushLeagueGames, 'bulkPut')
      .mockRejectedValueOnce(new Error('league save failed'));
    await expect(
      repository.applyOutcome(
        prepareCommandCommit({ outcome, command, game: bundle.game, leagueGames }),
      ),
    ).rejects.toThrow('league save failed');
    failWrite.mockRestore();
    expect(await repository.readRunGame(state.runId, 1)).toBeNull();
    expect(await repository.listLeagueResults(state.runId)).toEqual([]);
    expect(await repository.readLeagueAggregate(state.runId)).toBeNull();
    expect(await repository.loadActiveDraft()).toEqual(state);
    expect(await repository.loadCommandResult(command.commandId)).toBeNull();
    await repository.applyOutcome(
      prepareCommandCommit({ outcome, command, game: bundle.game, leagueGames }),
    );
    expect(await repository.readRunGame(state.runId, 1)).toEqual(bundle.game);
    expect(await repository.listLeagueResults(state.runId)).toHaveLength(14);
    expect((await repository.loadActiveDraft())?.season.leagueGamesAccepted).toBe(14);
  });

  it('commits nothing when a stored game cannot be written', async () => {
    const { index, state } = await startLockedRun(repository);
    const bundle = acceptBundle(index, state, 1);
    const failWrite = vi
      .spyOn(db.capRushGames, 'put')
      .mockRejectedValueOnce(new Error('save failed'));
    await expect(
      repository.applyOutcome(
        prepareCommandCommit({
          outcome: { state: bundle.state, result: bundle.result },
          command: bundle.command,
          game: bundle.game,
        }),
      ),
    ).rejects.toThrow('save failed');
    failWrite.mockRestore();
    expect(await repository.readRunGame(state.runId, 1)).toBeNull();
    expect(await repository.loadCommandResult(bundle.command.commandId)).toBeNull();
    expect(await repository.loadActiveDraft()).toEqual(state);
  });

  it('writes the completed report and history entry in the finalize transaction', async () => {
    const { index, state } = await startLockedRun(repository);
    if (state.locked === null) throw new Error('expected locked inputs');
    const games: CapRushStoredGame[] = [];
    let aggregate = capRushEmptyAggregate();
    const apronTriggers = { isolations: 0, strikes: 0 };
    for (let gameNumber = 1; gameNumber <= CAP_RUSH_GAME_COUNT; gameNumber += 1) {
      const simulation = simulateCapRushGame({
        locked: state.locked,
        gameNumber,
        context: createEngineContext(),
      });
      const game = capRushStoredGameOf(simulation);
      games.push(game);
      aggregate = capRushFoldAggregate(aggregate, game.summary);
      apronTriggers.isolations += simulation.facts.filter(
        (fact) => fact.kind === 'isolation',
      ).length;
      apronTriggers.strikes += simulation.facts.filter((fact) => fact.kind === 'strike').length;
    }
    const completed: CapRushDraftState = capRushDraftStateSchema.parse({
      ...state,
      revision: state.revision + CAP_RUSH_GAME_COUNT,
      season: {
        games: games.map((game) => game.summary),
        aggregate,
        apronTriggers,
        leagueGamesAccepted: CAP_RUSH_CONFERENCE_AI_GAMES,
        completedAt: null,
      },
    });
    // Advance the stored progress row without committing 82 commands. The
    // locked-input reference stays as written by the repository.
    const active = await db.capRushActive.get(CAP_RUSH_ACTIVE_DRAFT_RECORD_ID);
    if (!active) throw new Error('missing version-4 active row');
    await db.capRushActive.put({
      ...active,
      revision: completed.revision,
      stateDigest: capRushStateDigest(completed),
      draft: { ...completed, locked: active.draft.locked },
      updatedAtIso: '2026-04-30T00:00:00.000Z',
    });
    const completedAt = '2026-05-01T00:00:00.000Z';
    const finalize = capRushFinalizeSeasonCommandSchema.parse({
      command: 'finalize-cap-rush-season',
      commandId: commandIdSchema.parse('cmd-finalize'),
      runId: completed.runId,
      expectedRevision: completed.revision,
    });
    const outcome = applyCapRushCommand(completed, finalize, { index, nowIso: () => completedAt });
    expect(outcome.result.status).toBe('accepted');
    const report = buildReportOf(outcome.state, games);

    const failWrite = vi
      .spyOn(db.capRushHistory, 'put')
      .mockRejectedValueOnce(new Error('history failed'));
    await expect(
      repository.applyOutcome(prepareCommandCommit({ outcome, command: finalize, report })),
    ).rejects.toThrow('history failed');
    failWrite.mockRestore();
    expect(await repository.readReport(state.runId)).toBeNull();
    expect(await repository.listHistory()).toEqual([]);
    expect(await repository.loadCommandResult('cmd-finalize')).toBeNull();

    await repository.applyOutcome(prepareCommandCommit({ outcome, command: finalize, report }));
    expect(await repository.readReport(state.runId)).toEqual(report);
    expect(await repository.readCompletedRun(state.runId)).toEqual({
      entry: {
        runId: state.runId,
        variant: 'clash',
        payrollStatus: 'under-cap',
        payrollDollars: 50_000_000,
        wins: outcome.state.season.aggregate.wins,
        losses: outcome.state.season.aggregate.losses,
        perfectSeason: outcome.state.season.aggregate.perfectSeason,
        completedAtIso: completedAt,
        franchise: state.locked.franchise,
      },
      report,
    });
    expect(await repository.readCompletedRun('run-missing')).toBeNull();
  }, 30000);
});

function buildReportOf(
  state: CapRushDraftState,
  games: readonly CapRushStoredGame[],
): CapRushReport {
  if (state.locked === null) throw new Error('a report requires locked inputs');
  return capRushReport({
    locked: state.locked,
    games,
    aggregate: state.season.aggregate,
    apronTriggers: state.season.apronTriggers,
  });
}
