import type {
  CapRushCatalogSource,
  FullCourtCreateDraftCommand,
  FullCourtDraftState,
  SeasonDraftCatalog,
} from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_FRANCHISE_ALIGNMENT,
  FULL_COURT_DEFAULT_MONEY,
  commandIdSchema,
  franchiseIdSchema,
  fullCourtCreateDraftCommandSchema,
  idSchema,
  playerVersionId,
  seedSchema,
} from '@hoop-rush/data-contracts';
import {
  DEFAULT_ERA_SIM_PROFILE,
  buildCapRushTestCatalog,
  capRushTestCatalogSource,
  type CapRushTestCatalogOptions,
} from '@hoop-rush/test-fixtures';
import type { FullCourtCatalogIndex } from './draft-catalog.ts';
import { fullCourtDraftIndexOf, fullCourtSalaryDollarsOf } from './draft-catalog.ts';
import { applyFullCourtCommand, createFullCourtDraftState } from './draft-commands.ts';
import { buildFullCourtRegularSeason } from './regular-season.ts';
import { lockFullCourtRegularSeason } from './season-slot.ts';

export interface FullCourtTestSetup {
  readonly catalog: SeasonDraftCatalog;
  readonly source: CapRushCatalogSource;
  readonly index: FullCourtCatalogIndex;
  readonly createCommand: FullCourtCreateDraftCommand;
  readonly state: FullCourtDraftState;
}

export function fullCourtTestSetup(options: CapRushTestCatalogOptions = {}): FullCourtTestSetup {
  const catalog = buildCapRushTestCatalog(options);
  const source = capRushTestCatalogSource(catalog);
  const index = fullCourtDraftIndexOf(catalog, source);
  const createCommand = fullCourtCreateDraftCommandSchema.parse({
    command: 'create-full-court-draft',
    commandId: commandIdSchema.parse('cmd-create'),
    runId: idSchema.parse('run-full-court'),
    runSeed: seedSchema.parse('abc123def4567890'),
    variant: 'standard',
    catalog: source,
  });
  return {
    catalog,
    source,
    index,
    createCommand,
    state: createFullCourtDraftState(createCommand, index),
  };
}

export interface FullCourtTestSeasonOptions {
  readonly runId?: string;
  readonly runSeed?: string;
  readonly commandPrefix?: string;
  readonly createCommandId?: string;
}

export function fullCourtTestPreparedSeason(options: FullCourtTestSeasonOptions = {}) {
  const setup = fullCourtTestSetup({ overalls: [70, 71, 72, 73, 74, 75] });
  const field = CAP_RUSH_FRANCHISE_ALIGNMENT.map(({ franchiseId }) => ({
    teamId: franchiseId,
    displayName: franchiseId,
  }));
  const catalog: SeasonDraftCatalog = {
    ...setup.catalog,
    candidates: field.flatMap(({ teamId }) =>
      setup.catalog.candidates.map((player) => ({
        ...player,
        franchiseId: franchiseIdSchema.parse(teamId),
        playerVersionId: playerVersionId(player.playerId, teamId, player.eraId, player.seasonKey),
      })),
    ),
  };
  const catalogSource = capRushTestCatalogSource(catalog);
  const index = fullCourtDraftIndexOf(catalog, catalogSource);
  const commandPrefix = options.commandPrefix ?? '';
  let draft = createFullCourtDraftState(
    {
      ...setup.createCommand,
      ...(options.createCommandId === undefined
        ? {}
        : { commandId: commandIdSchema.parse(options.createCommandId) }),
      ...(options.runId === undefined ? {} : { runId: idSchema.parse(options.runId) }),
      ...(options.runSeed === undefined ? {} : { runSeed: seedSchema.parse(options.runSeed) }),
      catalog: catalogSource,
      money: { ...FULL_COURT_DEFAULT_MONEY, capLineDollars: 0, firstApronDollars: 0 },
    },
    index,
    { pool: 'open' },
  );
  const chosen = setup.catalog.candidates.filter((player) => player.positions.primary === 'PG');
  for (const candidate of chosen) {
    const outcome = applyFullCourtCommand(
      draft,
      {
        command: 'pick-full-court-player',
        commandId: commandIdSchema.parse(`${commandPrefix}pick-${String(draft.revision)}`),
        runId: draft.runId,
        expectedRevision: draft.revision,
        playerVersionId: candidate.playerVersionId,
      },
      { index },
    );
    if (outcome.result.status !== 'accepted') {
      throw new Error(`Expected accepted pick, got ${outcome.result.status}`);
    }
    draft = outcome.state;
  }
  draft = applyFullCourtCommand(
    draft,
    {
      command: 'finish-full-court-draft',
      commandId: commandIdSchema.parse(`${commandPrefix}finish`),
      runId: draft.runId,
      expectedRevision: draft.revision,
    },
    { index },
  ).state;
  const season = buildFullCourtRegularSeason({
    draft,
    field,
    catalog,
    catalogSource,
    profile: DEFAULT_ERA_SIM_PROFILE,
  });
  return { season, chosen, draft, field, catalog, catalogSource };
}

export function fullCourtTestSeasonLock(options: FullCourtTestSeasonOptions = {}) {
  return lockFullCourtRegularSeason(fullCourtTestPreparedSeason(options).season);
}

export function commandId(prefix: string, revision: number) {
  return commandIdSchema.parse(`${prefix}-${String(revision)}`);
}

export function cheapest(setup: FullCourtTestSetup, overall = 60, slot = 'PG') {
  const player = (setup.index.bySlot.get(slot as never) ?? []).find(
    (entry) => entry.originalOverall === overall,
  );
  if (player === undefined) throw new Error(`missing ${slot} ${String(overall)}`);
  return { player, salaryDollars: fullCourtSalaryDollarsOf(player) };
}

export function pick(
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
  if (outcome.result.status !== 'accepted') {
    throw new Error(`Expected accepted pick, got ${outcome.result.status}`);
  }
  return outcome.state;
}

export function sixPickState(setup: FullCourtTestSetup, money = FULL_COURT_DEFAULT_MONEY) {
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
