import { describe, expect, it } from 'bun:test';
import type { FullCourtDraftState } from '@hoop-rush/data-contracts';
import {
  FULL_COURT_DEFAULT_MONEY,
  FULL_COURT_SANDBOX_MAX_ROSTER_SIZE,
  FULL_COURT_SANDBOX_MONEY,
  FULL_COURT_SANDBOX_PERK_ALLOWANCE_DOLLARS,
  POSITIONS,
  commandIdSchema,
  fullCourtDraftStateSchema,
  fullCourtMoneyConfigSchema,
  playerVersionId,
  seasonDraftCatalogSchema,
} from '@hoop-rush/data-contracts';
import { buildCapRushTestCatalog, capRushTestCatalogSource } from '@hoop-rush/test-fixtures';
import { applyFullCourtCommand, createFullCourtDraftState } from './draft-commands.ts';
import {
  fullCourtAssessPurchase,
  fullCourtAssessPick,
  fullCourtDepthForecast,
  fullCourtPayrollDollars,
  fullCourtWarChestDollars,
} from './draft-economy.ts';
import {
  fullCourtDraftIndexOf,
  fullCourtEligibleCandidates,
  fullCourtPlayerOf,
  fullCourtSalaryDollarsOf,
} from './draft-catalog.ts';
import { adaptSourceCatalog, buildCatalogIndex } from '../shared/catalog.ts';
import { fullCourtStateDigest } from './state-digest.ts';
import { fullCourtTestSetup, type FullCourtTestSetup } from './draft-test-support.ts';

function commandId(prefix: string, revision: number) {
  return commandIdSchema.parse(`${prefix}-${String(revision)}`);
}

function cheapest(setup: FullCourtTestSetup, overall = 60, slot = 'PG') {
  const player = (setup.index.bySlot.get(slot as never) ?? []).find(
    (entry) => entry.originalOverall === overall,
  );
  if (player === undefined) throw new Error(`missing ${slot} ${String(overall)}`);
  return { player, salaryDollars: fullCourtSalaryDollarsOf(player) };
}

function pick(
  setup: FullCourtTestSetup,
  state: FullCourtDraftState,
  overall = 60,
  slot = 'PG',
): FullCourtDraftState {
  const { player } = cheapest(setup, overall, slot);
  const outcome = applyFullCourtCommand(
    state,
    {
      command: 'pick-full-court-player',
      commandId: commandId(`cmd-pick-${String(state.revision)}`, state.revision),
      runId: state.runId,
      expectedRevision: state.revision,
      playerVersionId: player.playerVersionId,
    },
    { index: setup.index },
  );
  expect(outcome.result.status).toBe('accepted');
  return outcome.state;
}

function sixPickState(setup: FullCourtTestSetup, money = FULL_COURT_DEFAULT_MONEY) {
  let state = createFullCourtDraftState({ ...setup.createCommand, money }, setup.index);
  const entries: Array<{ slot: string; overall: number }> = [
    { slot: 'PG', overall: 60 },
    { slot: 'SG', overall: 60 },
    { slot: 'SF', overall: 60 },
    { slot: 'PF', overall: 60 },
    { slot: 'C', overall: 60 },
    { slot: 'PG', overall: 62 },
  ];
  for (const entry of entries) state = pick(setup, state, entry.overall, entry.slot);
  return state;
}

describe('full court create', () => {
  it('creates a drafting state with no picks and no spending', () => {
    const setup = fullCourtTestSetup();
    expect(setup.state.revision).toBe(1);
    expect(setup.state.stage).toBe('drafting');
    expect(setup.state.picks).toEqual([]);
    expect(setup.state.spending).toEqual([]);
    expect(setup.state.variant).toBe('standard');
    expect(setup.state.money).toEqual(FULL_COURT_DEFAULT_MONEY);
  });

  it('preserves the requested variant and money config', () => {
    const setup = fullCourtTestSetup();
    const money = fullCourtMoneyConfigSchema.parse({
      ...FULL_COURT_DEFAULT_MONEY,
      startingWarChestDollars: 123_000_000,
    });
    const state = createFullCourtDraftState({ ...setup.createCommand, money }, setup.index);
    expect(state.variant).toBe('standard');
    expect(state.money).toEqual(money);
  });

  it('rejects a catalog mismatch instead of creating a state', () => {
    const setup = fullCourtTestSetup();
    const differentSource = { ...setup.source, catalogHash: 'f'.repeat(64) };
    expect(() =>
      createFullCourtDraftState({ ...setup.createCommand, catalog: differentSource }, setup.index),
    ).toThrow(/catalog source mismatch/);
    expect(() => fullCourtDraftIndexOf(setup.catalog, differentSource)).toThrow(
      /catalog source mismatch/,
    );
  });

  it('rejects commands against a mismatched catalog instead of throwing', () => {
    const setup = fullCourtTestSetup();
    const mismatched = buildCatalogIndex(
      adaptSourceCatalog(setup.catalog, { ...setup.source, catalogHash: 'f'.repeat(64) }, true),
      fullCourtSalaryDollarsOf,
    );
    const outcome = applyFullCourtCommand(
      setup.state,
      {
        command: 'finish-full-court-draft',
        commandId: commandIdSchema.parse('cmd-catalog-mismatch'),
        runId: setup.state.runId,
        expectedRevision: setup.state.revision,
      },
      { index: mismatched },
    );
    expect(outcome.result.status).toBe('rejected');
    expect(outcome.result.rejection?.code).toBe('catalog-mismatch');
    expect(outcome.state).toBe(setup.state);
  });

  it('rejects a budget that cannot afford the starting roster', () => {
    const setup = fullCourtTestSetup();
    const money = fullCourtMoneyConfigSchema.parse({
      ...FULL_COURT_DEFAULT_MONEY,
      startingWarChestDollars: 1,
    });
    expect(() => createFullCourtDraftState({ ...setup.createCommand, money }, setup.index)).toThrow(
      'cannot fill a legal six-player roster',
    );
  });

  it('rejects a second create for the same run', () => {
    const setup = fullCourtTestSetup();
    const outcome = applyFullCourtCommand(setup.state, setup.createCommand, {
      index: setup.index,
    });
    expect(outcome.result.status).toBe('rejected');
    expect(outcome.result.rejection?.code).toBe('phase-mismatch');
    expect(outcome.state).toBe(setup.state);
  });
});

describe('full court picking', () => {
  it('adds a pick with its salary ledger entry and bumps the revision', () => {
    const setup = fullCourtTestSetup();
    const { player, salaryDollars } = cheapest(setup, 60, 'PG');
    const outcome = applyFullCourtCommand(
      setup.state,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-pick', setup.state.revision),
        runId: setup.state.runId,
        expectedRevision: setup.state.revision,
        playerVersionId: player.playerVersionId,
      },
      { index: setup.index },
    );
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.revision).toBe(2);
    expect(outcome.state.picks).toHaveLength(1);
    expect(outcome.state.picks[0]?.player.playerVersionId).toBe(player.playerVersionId);
    expect(outcome.state.picks[0]?.salaryDollars).toBe(salaryDollars);
    expect(outcome.state.spending).toHaveLength(1);
    expect(outcome.state.spending[0]?.playerVersionId).toBe(player.playerVersionId);
    expect(fullCourtPayrollDollars(outcome.state.picks)).toBe(salaryDollars);
  });

  it('rejects a second pick for the same player in both preview and execution', () => {
    const setup = fullCourtTestSetup();
    const state = pick(setup, setup.state, 60, 'PG');
    const second = cheapest(setup, 62, 'PG');
    const outcome = applyFullCourtCommand(
      state,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-dupe', state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
        playerVersionId: second.player.playerVersionId,
      },
      { index: setup.index },
    );
    expect(outcome.result.status).toBe('accepted');
    const firstPlayer = state.picks[0]?.player;
    if (firstPlayer === undefined) throw new Error('missing first pick');
    expect(
      fullCourtAssessPick({
        index: setup.index,
        state,
        playerId: firstPlayer.playerId,
        salaryDollars: fullCourtSalaryDollarsOf(firstPlayer),
      }).reason,
    ).toBe('duplicate-player');
    const repeat = applyFullCourtCommand(
      state,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-repeat', state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
        playerVersionId: firstPlayer.playerVersionId,
      },
      { index: setup.index },
    );
    expect(repeat.result.status).toBe('rejected');
    expect(repeat.result.rejection?.code).toBe('duplicate-player');
  });

  it('returns a rejection when a new pick reuses a charged command ID', () => {
    const setup = fullCourtTestSetup();
    const state = pick(setup, setup.state);
    const charge = state.spending[0];
    if (charge === undefined) throw new Error('Missing first pick charge');
    const outcome = applyFullCourtCommand(
      state,
      {
        command: 'pick-full-court-player',
        commandId: charge.commandId,
        runId: state.runId,
        expectedRevision: state.revision,
        playerVersionId: cheapest(setup, 62).player.playerVersionId,
      },
      { index: setup.index },
    );
    expect(outcome.result.rejection?.code).toBe('command-conflict');
    expect(outcome.state).toBe(state);
  });

  it('rejects a player version that is not in the loaded catalog', () => {
    const setup = fullCourtTestSetup();
    const outcome = applyFullCourtCommand(
      setup.state,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-unknown', setup.state.revision),
        runId: setup.state.runId,
        expectedRevision: setup.state.revision,
        playerVersionId: `pv-${'f'.repeat(32)}`,
      },
      { index: setup.index },
    );
    expect(outcome.result.rejection?.code).toBe('player-unavailable');
    expect(outcome.state).toBe(setup.state);
  });

  it('rejects a stale revision without changing state', () => {
    const setup = fullCourtTestSetup();
    const { player } = cheapest(setup);
    const outcome = applyFullCourtCommand(
      setup.state,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-stale', setup.state.revision),
        runId: setup.state.runId,
        expectedRevision: setup.state.revision - 1,
        playerVersionId: player.playerVersionId,
      },
      { index: setup.index },
    );
    expect(outcome.result.rejection?.code).toBe('stale-revision');
    expect(outcome.state).toBe(setup.state);
  });

  it('rejects a pick that cannot complete a legal six-player roster', () => {
    const setup = fullCourtTestSetup();
    const money = fullCourtMoneyConfigSchema.parse({
      ...FULL_COURT_DEFAULT_MONEY,
      capLineDollars: 80_000_000,
      firstApronDollars: 82_000_000,
      hardLimitDollars: 83_000_000,
    });
    const state = createFullCourtDraftState({ ...setup.createCommand, money }, setup.index, {
      pool: 'open',
    });
    const star = cheapest(setup, 99, 'PG').player;
    const outcome = applyFullCourtCommand(
      state,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-broke', state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
        playerVersionId: star.playerVersionId,
      },
      { index: setup.index },
    );
    expect(outcome.result.status).toBe('rejected');
    expect(outcome.result.rejection?.code).toBe('budget-rejected');
    expect(outcome.state).toBe(state);
  });

  it('drafts twelve players and rejects a thirteenth', () => {
    const setup = fullCourtTestSetup();
    const money = fullCourtMoneyConfigSchema.parse({
      ...FULL_COURT_DEFAULT_MONEY,
      startingWarChestDollars: 500_000_000,
    });
    let state = createFullCourtDraftState({ ...setup.createCommand, money }, setup.index);
    const overalls = [60, 60, 60, 60, 60, 62, 62, 62, 62, 62, 65, 65];
    for (const [ordinal, overall] of overalls.entries()) {
      state = pick(setup, state, overall, POSITIONS[ordinal % POSITIONS.length] ?? 'PG');
    }
    expect(state.picks).toHaveLength(12);
    expect(state.picks.every((entry, index) => entry.pickOrdinal === index)).toBe(true);
    const extra = cheapest(setup, 65, 'C');
    expect(
      fullCourtAssessPick({
        index: setup.index,
        state,
        playerId: extra.player.playerId,
        salaryDollars: extra.salaryDollars,
      }).reason,
    ).toBe('roster-full');
    expect(fullCourtDepthForecast({ index: setup.index, state })).toEqual({
      missingPlayers: 0,
      costDollars: null,
    });
    expect(state.picks.some((entry) => entry.player.playerId === extra.player.playerId)).toBe(
      false,
    );
    const outcome = applyFullCourtCommand(
      state,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-13', state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
        playerVersionId: extra.player.playerVersionId,
      },
      { index: setup.index },
    );
    expect(outcome.result.rejection?.code).toBe('roster-full');
  });
});

describe('full court removing picks', () => {
  it('removes a pick, refunds its salary, and renumbers the ordinals', () => {
    const setup = fullCourtTestSetup();
    let state = pick(setup, setup.state, 60, 'PG');
    state = pick(setup, state, 60, 'SG');
    const removed = state.picks[0];
    if (removed === undefined) throw new Error('missing pick');
    const outcome = applyFullCourtCommand(
      state,
      {
        command: 'remove-full-court-player',
        commandId: commandId('cmd-remove', state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
        playerVersionId: removed.player.playerVersionId,
      },
      { index: setup.index },
    );
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.picks).toHaveLength(1);
    expect(outcome.state.picks[0]?.pickOrdinal).toBe(0);
    expect(outcome.state.spending).toHaveLength(1);
    expect(outcome.state.spending[0]?.playerVersionId).toBe(
      outcome.state.picks[0]?.player.playerVersionId,
    );
    expect(fullCourtPayrollDollars(outcome.state.picks)).toBe(
      outcome.state.spending.reduce((total, entry) => total + entry.dollars, 0),
    );
  });

  it('rejects removing a player who is not rostered', () => {
    const setup = fullCourtTestSetup();
    const { player } = cheapest(setup);
    const outcome = applyFullCourtCommand(
      setup.state,
      {
        command: 'remove-full-court-player',
        commandId: commandId('cmd-remove-missing', setup.state.revision),
        runId: setup.state.runId,
        expectedRevision: setup.state.revision,
        playerVersionId: player.playerVersionId,
      },
      { index: setup.index },
    );
    expect(outcome.result.rejection?.code).toBe('player-not-rostered');
  });

  it('never charges a player twice when re-added after removal', () => {
    const setup = fullCourtTestSetup();
    let state = pick(setup, setup.state, 60, 'PG');
    const added = state.picks[0];
    if (added === undefined) throw new Error('missing pick');
    const firstEntry = state.spending[0];
    if (firstEntry === undefined) throw new Error('missing salary entry');
    state = applyFullCourtCommand(
      state,
      {
        command: 'remove-full-court-player',
        commandId: commandId('cmd-remove', state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
        playerVersionId: added.player.playerVersionId,
      },
      { index: setup.index },
    ).state;
    expect(state.spending).toEqual([]);
    state = pick(setup, state, 60, 'PG');
    expect(state.spending).toHaveLength(1);
    expect(state.spending[0]?.entryId).toBe(firstEntry.entryId);
    expect(fullCourtPayrollDollars(state.picks)).toBe(added.salaryDollars);
  });
});

describe('full court finishing', () => {
  it('rejects finishing with fewer than six picks', () => {
    const setup = fullCourtTestSetup();
    const state = pick(setup, setup.state, 60, 'PG');
    const outcome = applyFullCourtCommand(
      state,
      {
        command: 'finish-full-court-draft',
        commandId: commandId('cmd-finish-early', state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
      },
      { index: setup.index },
    );
    expect(outcome.result.rejection?.code).toBe('roster-too-small');
    expect(outcome.state).toBe(state);
  });

  it('confirms six players at the same position and then refuses roster edits', () => {
    const setup = fullCourtTestSetup();
    let state = setup.state;
    for (const overall of [60, 62, 65, 68, 70, 71]) state = pick(setup, state, overall, 'PG');
    const finished = applyFullCourtCommand(
      state,
      {
        command: 'finish-full-court-draft',
        commandId: commandId('cmd-finish', state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
      },
      { index: setup.index },
    );
    expect(finished.result.status).toBe('accepted');
    expect(finished.state.stage).toBe('complete');
    const extra = cheapest(setup, 65, 'C');
    const rejectedPick = applyFullCourtCommand(
      finished.state,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-after-finish', finished.state.revision),
        runId: finished.state.runId,
        expectedRevision: finished.state.revision,
        playerVersionId: extra.player.playerVersionId,
      },
      { index: setup.index },
    );
    expect(rejectedPick.result.rejection?.code).toBe('phase-mismatch');
    const removed = finished.state.picks[0];
    if (removed === undefined) throw new Error('missing pick');
    const rejectedRemove = applyFullCourtCommand(
      finished.state,
      {
        command: 'remove-full-court-player',
        commandId: commandId('cmd-remove-after-finish', finished.state.revision),
        runId: finished.state.runId,
        expectedRevision: finished.state.revision,
        playerVersionId: removed.player.playerVersionId,
      },
      { index: setup.index },
    );
    expect(rejectedRemove.result.rejection?.code).toBe('phase-mismatch');
  });

  it('rejects a second finish', () => {
    const setup = fullCourtTestSetup();
    const state = sixPickState(setup);
    const finished = applyFullCourtCommand(
      state,
      {
        command: 'finish-full-court-draft',
        commandId: commandId('cmd-finish', state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
      },
      { index: setup.index },
    ).state;
    const again = applyFullCourtCommand(
      finished,
      {
        command: 'finish-full-court-draft',
        commandId: commandId('cmd-finish-again', finished.revision),
        runId: finished.runId,
        expectedRevision: finished.revision,
      },
      { index: setup.index },
    );
    expect(again.result.rejection?.code).toBe('phase-mismatch');
  });
});

describe('full court command determinism', () => {
  it('replays identical commands to an identical state and digest', () => {
    const setup = fullCourtTestSetup();
    const left = sixPickState(setup);
    const right = sixPickState(setup);
    expect(right).toEqual(left);
    expect(fullCourtStateDigest(right)).toBe(fullCourtStateDigest(left));
  });

  it('keeps catalog-loaded player records intact across a pick', () => {
    const setup = fullCourtTestSetup();
    const { player } = cheapest(setup);
    const state = pick(setup, setup.state);
    const signed = state.picks[0]?.player;
    if (signed === undefined) throw new Error('missing pick');
    const catalogued = fullCourtPlayerOf(setup.index, player.playerVersionId);
    if (catalogued === null) throw new Error('missing catalogued player');
    expect(signed).toEqual(catalogued);
    expect(state.spending[0]?.commandId).toBe(commandId('cmd-pick-1', 1));
  });
});

describe('full court seeded finite draft pool', () => {
  it('assigns a versioned deterministic pool to standard drafts', () => {
    const setup = fullCourtTestSetup();
    const standard = createFullCourtDraftState(setup.createCommand, setup.index);

    expect(standard.pool).toBeDefined();
    expect(standard.pool?.playerVersionIds.length ?? 0).toBeGreaterThanOrEqual(60);
    expect(standard.pool?.playerVersionIds.length ?? 0).toBeLessThanOrEqual(90);
  });

  it('rejects picks and player scouting outside the draft pool', () => {
    const setup = fullCourtTestSetup();
    const poolSet = new Set(setup.state.pool?.playerVersionIds ?? []);
    const outside = setup.index.catalog.candidates.find(
      (candidate) => !poolSet.has(candidate.playerVersionId),
    );
    expect(outside).toBeDefined();
    if (outside === undefined) return;

    const pickOutcome = applyFullCourtCommand(
      setup.state,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-outside-pick', setup.state.revision),
        runId: setup.state.runId,
        expectedRevision: setup.state.revision,
        playerVersionId: outside.playerVersionId,
      },
      { index: setup.index },
    );
    expect(pickOutcome.result.status).toBe('rejected');
    expect(pickOutcome.result.rejection?.code).toBe('player-unavailable');

    const scoutOutcome = applyFullCourtCommand(
      setup.state,
      {
        command: 'purchase-full-court-report',
        commandId: commandId('cmd-outside-scout', setup.state.revision),
        runId: setup.state.runId,
        expectedRevision: setup.state.revision,
        target: { kind: 'player-scouting', playerVersionId: outside.playerVersionId },
      },
      { index: setup.index },
    );
    expect(scoutOutcome.result.status).toBe('rejected');
    expect(scoutOutcome.result.rejection?.code).toBe('player-unavailable');
  });

  it('preserves open catalog behavior for legacy saves without a pool', () => {
    const setup = fullCourtTestSetup();
    const legacy = createFullCourtDraftState(setup.createCommand, setup.index, { pool: 'open' });
    expect(legacy.pool).toBeUndefined();

    const anyCandidate = setup.index.catalog.candidates[0];
    if (anyCandidate === undefined) throw new Error('Expected a candidate in the legacy catalog');
    const pickOutcome = applyFullCourtCommand(
      legacy,
      {
        command: 'pick-full-court-player',
        commandId: commandId('cmd-legacy-pick', legacy.revision),
        runId: legacy.runId,
        expectedRevision: legacy.revision,
        playerVersionId: anyCandidate.playerVersionId,
      },
      { index: setup.index },
    );
    expect(pickOutcome.result.status).toBe('accepted');
  });

  it('computes minimum completion and depth forecast from the pool rather than excluded catalog players', () => {
    const setup = fullCourtTestSetup();
    const poolVersion = setup.state.pool?.poolVersion;
    if (poolVersion === undefined) throw new Error('Expected a seeded draft pool');

    // A pool of only the 6 most expensive players in the pool cannot be cheaper than the global catalog.
    const poolPlayers = fullCourtEligibleCandidates(setup.index, setup.state)
      .slice()
      .sort((a, b) => b.originalOverall - a.originalOverall)
      .slice(0, 6);
    const restrictedState = {
      ...setup.state,
      pool: {
        poolVersion,
        playerVersionIds: poolPlayers.map((p) => p.playerVersionId),
      },
    };
    const poolForecast = fullCourtDepthForecast({ index: setup.index, state: restrictedState });
    const openForecast = fullCourtDepthForecast({
      index: setup.index,
      state: { ...setup.state, pool: undefined },
    });
    expect(poolForecast.costDollars).not.toBeNull();
    expect(openForecast.costDollars).not.toBeNull();
    expect(poolForecast.costDollars ?? 0).toBeGreaterThan(openForecast.costDollars ?? 0);
  });
});

describe('full court sandbox draft', () => {
  function sandboxSetup(): FullCourtTestSetup {
    const setup = fullCourtTestSetup();
    return {
      ...setup,
      createCommand: { ...setup.createCommand, variant: 'sandbox' as const },
      state: createFullCourtDraftState({ ...setup.createCommand, variant: 'sandbox' }, setup.index),
    };
  }

  function pickVersion(
    index: FullCourtTestSetup['index'],
    state: FullCourtDraftState,
    versionId: string,
  ) {
    return applyFullCourtCommand(
      state,
      {
        command: 'pick-full-court-player',
        commandId: commandId(`cmd-sandbox-pick-${String(state.revision)}`, state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
        playerVersionId: versionId,
      },
      { index },
    );
  }

  function finishDraft(index: FullCourtTestSetup['index'], state: FullCourtDraftState) {
    return applyFullCourtCommand(
      state,
      {
        command: 'finish-full-court-draft',
        commandId: commandId(`cmd-sandbox-finish-${String(state.revision)}`, state.revision),
        runId: state.runId,
        expectedRevision: state.revision,
      },
      { index },
    );
  }

  it('opens the full catalog with no salary cap and the same seeded perk offer', () => {
    const standard = fullCourtTestSetup();
    const sandbox = sandboxSetup();
    expect(sandbox.state.variant).toBe('sandbox');
    expect(sandbox.state.money).toEqual(FULL_COURT_SANDBOX_MONEY);
    expect(sandbox.state.pool).toBeUndefined();
    expect(sandbox.state.offer).toBeUndefined();
    expect(sandbox.state.perkOffers).toEqual(standard.state.perkOffers);
    expect(fullCourtEligibleCandidates(sandbox.index, sandbox.state)).toHaveLength(
      sandbox.index.catalog.candidates.length,
    );
    expect(fullCourtWarChestDollars(sandbox.state)).toBe(FULL_COURT_SANDBOX_PERK_ALLOWANCE_DOLLARS);
  });

  it('signs a 100 OVR catalog version at its database rating', () => {
    const setup = fullCourtTestSetup({ overalls: [100, 99, 70, 60] });
    const version = setup.catalog.candidates.find(
      (candidate) => candidate.summaryRatings.overallRating === 100,
    );
    if (version === undefined) throw new Error('Expected a 100 OVR catalog version');
    const state = createFullCourtDraftState(
      { ...setup.createCommand, variant: 'sandbox' },
      setup.index,
    );
    const outcome = pickVersion(setup.index, state, version.playerVersionId);
    expect(outcome.result.status).toBe('accepted');
    expect(fullCourtDraftStateSchema.parse(outcome.state).picks[0]?.player.originalOverall).toBe(
      100,
    );
    expect(
      fullCourtEligibleCandidates(setup.index, setup.state).some(
        (player) => player.originalOverall === 100,
      ),
    ).toBe(false);
  });

  it('finishes at six and accepts ten unrestricted picks but not an eleventh', () => {
    const setup = sandboxSetup();
    const candidates = setup.index.catalog.candidates;
    if (candidates.length <= FULL_COURT_SANDBOX_MAX_ROSTER_SIZE) {
      throw new Error('Sandbox roster test needs eleven catalog players');
    }
    let state = setup.state;
    for (const player of candidates.slice(0, 6)) {
      state = pickVersion(setup.index, state, player.playerVersionId).state;
    }
    const six = finishDraft(setup.index, state);
    expect(six.result.status).toBe('accepted');
    expect(six.state.stage).toBe('complete');
    expect(fullCourtDraftStateSchema.safeParse(six.state).success).toBe(true);

    let ten = setup.state;
    for (const player of candidates.slice(0, FULL_COURT_SANDBOX_MAX_ROSTER_SIZE)) {
      ten = pickVersion(setup.index, ten, player.playerVersionId).state;
    }
    expect(ten.picks).toHaveLength(FULL_COURT_SANDBOX_MAX_ROSTER_SIZE);
    expect(fullCourtDraftStateSchema.safeParse(ten).success).toBe(true);
    expect(fullCourtPayrollDollars(ten.picks)).toBeGreaterThan(
      FULL_COURT_DEFAULT_MONEY.hardLimitDollars,
    );
    const extra = pickVersion(
      setup.index,
      ten,
      candidates[FULL_COURT_SANDBOX_MAX_ROSTER_SIZE]?.playerVersionId ?? '',
    );
    expect(extra.result.status).toBe('rejected');
    expect(extra.result.rejection?.code).toBe('roster-full');

    const eleventhId = candidates[FULL_COURT_SANDBOX_MAX_ROSTER_SIZE]?.playerVersionId ?? '';
    const eleventhPlayer = fullCourtPlayerOf(setup.index, eleventhId);
    if (eleventhPlayer === null) throw new Error('Expected an eleventh catalog player');
    const salaryDollars = fullCourtSalaryDollarsOf(eleventhPlayer);
    const invalid = fullCourtDraftStateSchema.safeParse({
      ...ten,
      picks: [
        ...ten.picks,
        { pickOrdinal: FULL_COURT_SANDBOX_MAX_ROSTER_SIZE, player: eleventhPlayer, salaryDollars },
      ],
      spending: [
        ...ten.spending,
        {
          entryId: `fcs-${'b'.repeat(32)}`,
          kind: 'salary',
          dollars: salaryDollars,
          commandId: commandId('cmd-eleventh', 11),
          playerVersionId: eleventhId,
        },
      ],
    });
    expect(invalid.success).toBe(false);
  });

  it('allows only one version of a person even in the open catalog', () => {
    const base = buildCapRushTestCatalog();
    const source = capRushTestCatalogSource(base);
    const first = base.candidates[0];
    if (first === undefined) throw new Error('Expected a catalog candidate');
    const alternateVersionId = playerVersionId(first.playerId, 'celtics', '1990s', '1995-96');
    const catalog = seasonDraftCatalogSchema.parse({
      ...base,
      candidates: [
        ...base.candidates,
        {
          ...first,
          playerVersionId: alternateVersionId,
          displayName: `${first.displayName} alternate`,
        },
      ],
    });
    const index = fullCourtDraftIndexOf(catalog, source);
    const alternate = fullCourtPlayerOf(index, alternateVersionId);
    if (alternate === null) throw new Error('Expected the alternate player version');
    const setup = fullCourtTestSetup();
    let state = createFullCourtDraftState({ ...setup.createCommand, variant: 'sandbox' }, index);
    state = pickVersion(index, state, first.playerVersionId).state;
    const second = pickVersion(index, state, alternateVersionId);
    expect(second.result.status).toBe('rejected');
    expect(second.result.rejection?.code).toBe('duplicate-player');
    const preview = fullCourtAssessPick({
      index,
      state,
      playerId: alternate.playerId,
      salaryDollars: fullCourtSalaryDollarsOf(alternate),
    });
    expect(preview.legal).toBe(false);
    expect(preview.reason).toBe('duplicate-player');
  });

  it('charges perks to a separate allowance instead of payroll', () => {
    const setup = sandboxSetup();
    let state = setup.state;
    for (const player of setup.index.catalog.candidates.slice(0, 10)) {
      state = pickVersion(setup.index, state, player.playerVersionId).state;
    }
    expect(fullCourtPayrollDollars(state.picks)).toBeGreaterThan(0);
    expect(fullCourtWarChestDollars(state)).toBe(FULL_COURT_SANDBOX_PERK_ALLOWANCE_DOLLARS);

    const offered = state.perkOffers ?? [];
    for (const kind of offered.slice(0, 2)) {
      const outcome = applyFullCourtCommand(
        state,
        {
          command: 'purchase-full-court-report',
          commandId: commandId(`cmd-perk-${String(state.revision)}`, state.revision),
          runId: state.runId,
          expectedRevision: state.revision,
          target: { kind },
        },
        { index: setup.index },
      );
      expect(outcome.result.status).toBe('accepted');
      state = outcome.state;
    }
    const perkSpend = state.spending
      .filter((entry) => entry.kind === 'scouting')
      .reduce((total, entry) => total + entry.dollars, 0);
    expect(perkSpend).toBeGreaterThan(0);
    expect(fullCourtWarChestDollars(state)).toBe(
      FULL_COURT_SANDBOX_PERK_ALLOWANCE_DOLLARS - perkSpend,
    );
    const overAllowance = fullCourtAssessPurchase({
      index: setup.index,
      state,
      priceDollars: fullCourtWarChestDollars(state) + 1,
    });
    expect(overAllowance.legal).toBe(false);
    expect(overAllowance.reason).toBe('cash');
  });
});
