import type { Table } from 'dexie';
import {
  HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM,
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  hoopLegacyCapBreakerSpendCommitInputSchema,
  hoopLegacyCareerCommandLookupOf,
  hoopLegacyCommitDigest,
  hoopLegacyFixtureCommandLookupOf,
  isHoopLegacyCommandRecordOfGroup,
  hoopLegacyOffseasonCommandLookupOf,
  hoopLegacySeasonCommandLookupOf,
  hoopLegacyEarnedCapBreakerCommitInputSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  hoopLegacyFreeAgentSigningCommitInputSchema,
  hoopLegacyFreeAgentSigningReceiptSchema,
  commandIdSchema,
  hoopLegacyOffseasonCommitInputSchema,
  hoopLegacyOffseasonReceiptSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffBatchReceiptSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
  hoopLegacyPlaystyleChangeOf,
  hoopLegacyPlaystyleCommitInputSchema,
  hoopLegacyPositionAssignmentCommitInputSchema,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceReceiptSchema,
  hoopLegacyRotationAuditionCommitInputSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonBatchReceiptSchema,
  hoopLegacySeasonSummarySchema,
  hoopLegacyStartCareerCommitInputSchema,
  hoopLegacyUndraftedDeclineCommitInputSchema,
  hoopLegacyUndraftedDeclineReceiptSchema,
  hoopLegacyUndraftedSigningCommitInputSchema,
  hoopLegacyUnsignedRecoveryCommitInputSchema,
  hoopLegacyUnsignedRecoveryReceiptSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  isHoopLegacyEarlierSaveSchemaVersion,
  playerIdSchema,
  seasonKeySchema,
  type HoopLegacyCapBreakerSpendCommitInput,
  type HoopLegacyCapBreakerSpendCommitResult,
  type HoopLegacyCareer,
  type HoopLegacyCareerCommandLookup,
  type HoopLegacyCommandGroup,
  type HoopLegacyCommandKind,
  type HoopLegacyCommandKindOfGroup,
  type HoopLegacyDevelopmentRecap,
  type HoopLegacyDraftFacts,
  type HoopLegacyEarnedCapBreakerCommitInput,
  type HoopLegacyEarnedCapBreakerCommitResult,
  type HoopLegacyFixtureCommandLookup,
  type HoopLegacyFixtureCommitInput,
  type HoopLegacyFixtureCommitResult,
  type HoopLegacyFreeAgentSigningCommitInput,
  type HoopLegacyFreeAgentSigningCommitResult,
  type HoopLegacyGameFacts,
  type HoopLegacyOffseasonCommandLookup,
  type HoopLegacyOffseasonCommitInput,
  type HoopLegacyOffseasonCommitResult,
  type HoopLegacyPlayoffBatchCommitInput,
  type HoopLegacyPlayoffBatchCommitResult,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyPlayoffPregameChoiceCommitInput,
  type HoopLegacyPlaystyleCommitInput,
  type HoopLegacyPlaystyleCommitResult,
  type HoopLegacyPositionAssignmentCommitInput,
  type HoopLegacyPositionAssignmentCommitResult,
  type HoopLegacyPregameChoiceCommitInput,
  type HoopLegacyPregameChoiceCommitResult,
  type HoopLegacyRotationAuditionCommitInput,
  type HoopLegacyRotationAuditionCommitResult,
  type HoopLegacySeasonBatchCommitInput,
  type HoopLegacySeasonBatchCommitResult,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonCommandLookup,
  type HoopLegacySeasonEdition,
  type HoopLegacySeasonSummary,
  type HoopLegacyStartCareerCommitInput,
  type HoopLegacyStartCareerCommitResult,
  type HoopLegacyStartCareerReceipt,
  type HoopLegacyUndraftedDeclineCommitInput,
  type HoopLegacyUndraftedDeclineCommitResult,
  type HoopLegacyUndraftedSigningCommitInput,
  type HoopLegacyUndraftedSigningCommitResult,
  type HoopLegacyUndraftedSigningReceipt,
  type HoopLegacyUniverse,
  type HoopLegacyUnsignedRecoveryCommitInput,
  type HoopLegacyUnsignedRecoveryCommitResult,
  type Id,
} from '@hoop-rush/data-contracts';
import {
  HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON,
  createHoopLegacyFreeAgentOffers,
  evaluateHoopLegacyUnsignedTryout,
  hoopLegacyLiveStateOf,
  hoopLegacyUnsignedRecoveryOffers,
  hoopLegacyWithControlledDevelopmentCaps,
  hoopLegacyWithControlledPlayer,
  hoopLegacyWithControlledTendencies,
  spendHoopLegacyCapBreaker,
} from '@hoop-rush/engine';
import type { HoopRushDatabase } from './dexie.ts';
import { classifyAdvance, SaveConflictError, SaveStaleError } from './save-envelope.ts';
import { canonicalEquals, getParsedRecord, saveSchemaVersionOf } from './support.ts';
import {
  hoopLegacyCorruptSave as corruptSave,
  parseHoopLegacyCommandRow as parseCommandRow,
  parseHoopLegacyDraftRecord as parseDraftRecord,
  parseHoopLegacyGameFactRecord as parseGameFactRecord,
  parseHoopLegacyPlayoffGameRecord as parsePlayoffGameRecord,
  parseHoopLegacySeasonEditionRecord as parseSeasonEditionRecord,
  parseHoopLegacySeasonRecord as parseSeasonRecord,
  parseHoopLegacySeasonSummaryRecord as parseSeasonSummaryRecord,
  parseHoopLegacyUniverseRecord as parseUniverseRecord,
  storedHoopLegacyCommandRow as storedCommandRow,
  storedHoopLegacyDraftRecord as storedDraftRecord,
  storedHoopLegacyGameFactRecord as storedGameFactRecord,
  storedHoopLegacyPlayoffGameRecord as storedPlayoffGameRecord,
  storedHoopLegacySeasonEditionRecord as storedEditionRecord,
  storedHoopLegacySeasonRecord as storedSeasonRecord,
  storedHoopLegacySeasonSummaryRecord as storedSummaryRecord,
  storedHoopLegacyUniverseRecord as storedUniverseRecord,
} from './hoop-legacy-record-codecs.ts';
import {
  type StoredHoopLegacyCommandRow,
  type StoredHoopLegacySeason,
  type StoredHoopLegacyUniverse,
} from '../schemas/hoop-legacy-record.ts';
export type {
  HoopLegacyCapBreakerSpendCommitResult,
  HoopLegacyCareerCommandLookup,
  HoopLegacyEarnedCapBreakerCommitResult,
  HoopLegacyFixtureCommandLookup,
  HoopLegacyFixtureCommitResult,
  HoopLegacyFreeAgentSigningCommitResult,
  HoopLegacyOffseasonCommandLookup,
  HoopLegacyOffseasonCommitResult,
  HoopLegacyPlayoffBatchCommitResult,
  HoopLegacyPlaystyleCommitResult,
  HoopLegacyPregameChoiceCommitResult,
  HoopLegacyRotationAuditionCommitResult,
  HoopLegacyPositionAssignmentCommitResult,
  HoopLegacySeasonBatchCommitResult,
  HoopLegacySeasonCommandLookup,
  HoopLegacyStartCareerCommitResult,
  HoopLegacyUndraftedDeclineCommitResult,
  HoopLegacyUndraftedSigningCommitResult,
  HoopLegacyUnsignedRecoveryCommitResult,
} from '@hoop-rush/data-contracts';

const MAX_GAME_FACT_PAGE_SIZE = 100;

type StoredHoopLegacyCommandRowOfGroup<Group extends HoopLegacyCommandGroup> = Extract<
  StoredHoopLegacyCommandRow,
  { readonly kind: HoopLegacyCommandKindOfGroup<Group> }
>;

async function storedCommandForGroup<Group extends HoopLegacyCommandGroup>(
  commands: HoopRushDatabase['hoopLegacyCommands'],
  commandId: string,
  group: Group,
): Promise<StoredHoopLegacyCommandRowOfGroup<Group> | null> {
  const key = commandIdSchema.parse(commandId);
  const row = await getParsedRecord(commands, key, parseCommandRow);
  if (row === null || !isHoopLegacyCommandRecordOfGroup(row, group)) return null;
  return row;
}

async function loadUniverseForCommit<TKey>(
  table: Pick<Table<StoredHoopLegacyUniverse, TKey>, 'get'>,
  universeId: TKey,
): Promise<HoopLegacyUniverse> {
  const checkpoint = await getParsedRecord(table, universeId, parseUniverseRecord);
  if (checkpoint === null) {
    throw corruptSave(`universe ${String(universeId)} does not exist`);
  }
  return checkpoint.universe;
}

type StoredReceiptForKind<Kind extends HoopLegacyCommandKind> = Extract<
  StoredHoopLegacyCommandRow,
  { readonly kind: Kind }
>['receipt'];

function isStoredCommandOfKind<Kind extends StoredHoopLegacyCommandRow['kind']>(
  row: StoredHoopLegacyCommandRow,
  kind: Kind,
): row is Extract<StoredHoopLegacyCommandRow, { readonly kind: Kind }> {
  return row.kind === kind;
}

function replayedCommit<Kind extends StoredHoopLegacyCommandRow['kind']>(
  stored: StoredHoopLegacyCommandRow | null,
  kind: Kind,
  input: unknown,
  conflictMessage: string,
  matches?: (stored: StoredHoopLegacyCommandRow) => boolean,
): { readonly status: 'replayed'; readonly receipt: StoredReceiptForKind<Kind> } | null {
  if (stored === null) return null;
  if (
    !isStoredCommandOfKind(stored, kind) ||
    !canonicalEquals(stored.input, input) ||
    (matches !== undefined && !matches(stored))
  ) {
    throw new SaveConflictError(conflictMessage);
  }
  return { status: 'replayed', receipt: stored.receipt as StoredReceiptForKind<Kind> };
}

function staleRevisionError(label: string, expected: number, actual: number): SaveStaleError {
  return new SaveStaleError(
    `Hoop Legacy ${label} expected revision ${String(expected)} but the universe is at ${String(actual)}`,
    { expected, actual },
  );
}

function expectedRevisionStale(label: string) {
  return {
    check: (current: HoopLegacyUniverse, command: { readonly expectedRevision: number }) => {
      if (current.revision !== command.expectedRevision) {
        throw new SaveStaleError(
          `Hoop Legacy ${label} expected revision ${String(command.expectedRevision)} but found ${String(current.revision)}`,
          { expected: command.expectedRevision, actual: current.revision },
        );
      }
    },
  };
}

function digestCommandMatch(validated: unknown) {
  const payloadDigest = hoopLegacyCommitDigest(validated);
  return {
    payloadDigest,
    matches: (stored: StoredHoopLegacyCommandRow) =>
      'payloadDigest' in stored && stored.payloadDigest === payloadDigest,
  };
}

async function replayCommand<Kind extends StoredHoopLegacyCommandRow['kind']>(input: {
  readonly commands: HoopRushDatabase['hoopLegacyCommands'];
  readonly commandId: StoredHoopLegacyCommandRow['commandId'];
  readonly kind: Kind;
  readonly incoming: unknown;
  readonly conflictMessage: string;
  readonly matches?: (stored: StoredHoopLegacyCommandRow) => boolean;
}): Promise<{ readonly status: 'replayed'; readonly receipt: StoredReceiptForKind<Kind> } | null> {
  const storedCommand = await getParsedRecord(input.commands, input.commandId, parseCommandRow);
  return replayedCommit(
    storedCommand,
    input.kind,
    input.incoming,
    input.conflictMessage,
    input.matches,
  );
}

async function commitUniverseWithCommand<Receipt>(
  universes: HoopRushDatabase['hoopLegacyUniverses'],
  commands: HoopRushDatabase['hoopLegacyCommands'],
  input: {
    readonly universeRow: StoredHoopLegacyUniverse;
    readonly commandRow: StoredHoopLegacyCommandRow;
    readonly receipt: Receipt;
    readonly writeAfterUniverse?: () => Promise<void> | void;
  },
): Promise<{ readonly status: 'committed'; readonly receipt: Receipt }> {
  await universes.put(input.universeRow);
  if (input.writeAfterUniverse !== undefined) await input.writeAfterUniverse();
  await commands.put(input.commandRow);
  return { status: 'committed', receipt: input.receipt };
}

interface HoopLegacySimpleCommitPrepared<Receipt> {
  readonly receipt: Receipt;
  readonly write?: () => Promise<void> | void;
  readonly writeAfterUniverse?: () => Promise<void> | void;
}

async function commitHoopLegacyCommand<
  Kind extends StoredHoopLegacyCommandRow['kind'],
  Command extends {
    readonly commandId: StoredHoopLegacyCommandRow['commandId'];
    readonly universeId: Id;
    readonly expectedRevision: number;
  },
>(
  db: HoopRushDatabase,
  input: {
    readonly tables?: readonly Table[];
    readonly command: Command;
    readonly universe: HoopLegacyUniverse;
    readonly kind: Kind;
    readonly conflictMessage: string;
    readonly payloadDigest?: string;
    readonly matches?: (stored: StoredHoopLegacyCommandRow) => boolean;
    readonly stale:
      | { readonly label: string }
      | { readonly check: (current: HoopLegacyUniverse, command: Command) => void };
    readonly prepare: (
      current: HoopLegacyUniverse,
    ) =>
      | HoopLegacySimpleCommitPrepared<StoredReceiptForKind<Kind>>
      | Promise<HoopLegacySimpleCommitPrepared<StoredReceiptForKind<Kind>>>;
  },
): Promise<{
  readonly status: 'committed' | 'replayed';
  readonly receipt: StoredReceiptForKind<Kind>;
}> {
  const { hoopLegacyUniverses, hoopLegacyCommands } = db;
  const tables = input.tables ?? [hoopLegacyUniverses, hoopLegacyCommands];
  return db.transaction('rw', tables, async () => {
    const replayed = await replayCommand({
      commands: hoopLegacyCommands,
      commandId: input.command.commandId,
      kind: input.kind,
      incoming: input.command,
      conflictMessage: input.conflictMessage,
      ...(input.matches === undefined ? {} : { matches: input.matches }),
    });
    if (replayed !== null) return replayed;
    const current = await loadUniverseForCommit(hoopLegacyUniverses, input.command.universeId);
    if ('label' in input.stale) {
      if (current.revision !== input.command.expectedRevision) {
        throw staleRevisionError(
          input.stale.label,
          input.command.expectedRevision,
          current.revision,
        );
      }
    } else {
      input.stale.check(current, input.command);
    }
    const prepared = await input.prepare(current);
    const universeRow = storedUniverseRecord(input.command.universeId, input.universe);
    const commandRow = storedCommandRow({
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      kind: input.kind,
      command: input.command,
      ...(input.payloadDigest === undefined ? {} : { payloadDigest: input.payloadDigest }),
      receipt: prepared.receipt,
    });
    if (prepared.write !== undefined) await prepared.write();
    return commitUniverseWithCommand(hoopLegacyUniverses, hoopLegacyCommands, {
      universeRow,
      commandRow,
      receipt: prepared.receipt,
      ...(prepared.writeAfterUniverse === undefined
        ? {}
        : { writeAfterUniverse: prepared.writeAfterUniverse }),
    });
  });
}

function commandReceiptBase(
  command: {
    readonly commandId: StoredHoopLegacyCommandRow['commandId'];
    readonly universeId: Id;
  },
  revisionBefore: number,
  revisionAfter = revisionBefore + 1,
) {
  return {
    commandId: command.commandId,
    universeId: command.universeId,
    revisionBefore,
    revisionAfter,
  };
}

function assertCommandAdvancesRevision(
  current: HoopLegacyUniverse,
  next: HoopLegacyUniverse,
  label: string,
): void {
  if (next.revision !== current.revision + 1) {
    throw new SaveConflictError(`Hoop Legacy ${label} must advance one revision`);
  }
}

function requiredCareerState(universe: HoopLegacyUniverse, label: string): HoopLegacyCareer {
  const career = universe.career ?? null;
  if (career === null) throw corruptSave(`${label} is missing its career state`);
  return career;
}

async function assertNoStoredFixtureFacts(
  gameFacts: HoopRushDatabase['hoopLegacyGameFacts'],
  universeId: Id,
  fixtureId: Id,
): Promise<void> {
  const existing = await gameFacts.get([universeId, fixtureId]);
  if (existing !== undefined) {
    parseGameFactRecord(existing);
    throw new SaveConflictError(`Hoop Legacy fixture ${fixtureId} already has stored game facts`);
  }
}

/**
 * Compares everything except the fields a command is allowed to advance. A
 * career command cannot rewrite the pinned source snapshot or the schedule.
 */
function assertOnlyMutableFieldsChanged(
  current: HoopLegacyUniverse,
  next: HoopLegacyUniverse,
): void {
  const expected = {
    ...current,
    revision: next.revision,
    league: next.league,
    career: next.career,
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy command attempted to change pinned universe facts');
  }
}

function assertDraftTransition(
  current: HoopLegacyDraftFacts,
  next: HoopLegacyDraftFacts,
  signing: {
    readonly franchiseId: string;
    readonly contractKind: string;
    readonly signedAtIso: string;
  },
): void {
  const expected = {
    ...current,
    signedFranchiseId: signing.franchiseId,
    signedContractKind: signing.contractKind,
    signedAtIso: signing.signedAtIso,
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy command attempted to change recorded draft facts');
  }
}

/**
 * Cheap raw-row check for the player read: the row is still unparsed storage, so
 * this inspects only the box identity fields and never trusts the shape beyond
 * locating a player id. A malformed row that survives this check still fails the
 * record parse below.
 */
function rawFactsCreditPlayer(raw: unknown, playerId: string): boolean {
  if (typeof raw !== 'object' || raw === null) return false;
  const facts = (raw as { readonly facts?: unknown }).facts;
  if (typeof facts !== 'object' || facts === null) return false;
  const playerStats = (facts as { readonly playerStats?: unknown }).playerStats;
  if (typeof playerStats !== 'object' || playerStats === null) return false;
  const sides = playerStats as { readonly home?: unknown; readonly away?: unknown };
  for (const side of [sides.home, sides.away]) {
    if (!Array.isArray(side)) continue;
    for (const line of side) {
      if (
        typeof line === 'object' &&
        line !== null &&
        (line as { readonly playerId?: unknown }).playerId === playerId
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * The committed boxes of the snapshot's saved season that credit one player.
 * The snapshot fixes both the season and its cursor, so every caller reads the
 * same bounded range the season identity came from.
 */
async function listPlayerSeasonGameFacts(
  db: HoopRushDatabase,
  universe: HoopLegacyUniverse,
  player: string,
): Promise<HoopLegacyGameFacts[]> {
  const lastOrder = universe.nextFixtureIndex - 1;
  if (lastOrder < 0) return [];
  const rows = await db.hoopLegacyGameFacts
    .where('[universeId+seasonKey+scheduleOrder]')
    .between(
      [universe.universeId, universe.seasonKey, 0],
      [universe.universeId, universe.seasonKey, lastOrder],
      true,
      true,
    )
    .toArray();
  const facts: HoopLegacyGameFacts[] = [];
  for (const raw of rows) {
    if (!rawFactsCreditPlayer(raw, player)) continue;
    const row = parseGameFactRecord(raw);
    verifyFactsMatchSchedule(universe, row.facts);
    facts.push(row.facts);
  }
  return facts.sort((left, right) => left.scheduleOrder - right.scheduleOrder);
}

function verifyFactsMatchSchedule(universe: HoopLegacyUniverse, facts: HoopLegacyGameFacts): void {
  const scheduled = universe.fixtures[facts.scheduleOrder];
  if (
    scheduled === undefined ||
    facts.scheduleOrder >= universe.nextFixtureIndex ||
    scheduled.fixtureId !== facts.fixtureId ||
    facts.seasonKey !== universe.seasonKey ||
    scheduled.homeFranchiseId !== facts.homeFranchiseId ||
    scheduled.awayFranchiseId !== facts.awayFranchiseId
  ) {
    throw corruptSave(`game facts for fixture ${facts.fixtureId} do not match the saved schedule`);
  }
}

function leagueWithDevelopment(
  universe: HoopLegacyUniverse,
  development: HoopLegacyDevelopmentRecap,
): HoopLegacyUniverse['league'] {
  const league = universe.league;
  if (league === undefined) return league;
  const state = hoopLegacyLiveStateOf(universe, development.playerId, {
    includeFreeAgents: false,
  });
  if (state === null) {
    throw new SaveConflictError('Hoop Legacy development lost its controlled athlete');
  }
  if (
    state.player.ratings[development.rating] !== development.before ||
    (state.player.overall !== undefined && state.player.overall !== development.overallBefore)
  ) {
    throw new SaveConflictError('Hoop Legacy development started from different ratings');
  }
  const updated = hoopLegacyWithControlledPlayer(
    universe,
    development.playerId,
    (player) => ({
      ...player,
      ratings: { ...player.ratings, [development.rating]: development.after },
      overall: development.overallAfter,
    }),
    { includeFreeAgents: false },
  );
  if (updated === null) {
    throw new SaveConflictError('Hoop Legacy development lost its controlled athlete');
  }
  return updated.league;
}

function assertSeasonUniverseTransition(
  current: HoopLegacyUniverse,
  next: HoopLegacyUniverse,
  development?: HoopLegacyDevelopmentRecap | null,
): void {
  const expected = {
    ...current,
    revision: next.revision,
    nextFixtureIndex: next.nextFixtureIndex,
    ...(development == null || !development.applied
      ? {}
      : { league: leagueWithDevelopment(current, development) }),
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy season command changed pinned universe facts');
  }
}

function assertFactHealthRows(
  facts: readonly {
    readonly dayOffset: number;
    readonly homeFranchiseId: string;
    readonly awayFranchiseId: string;
    readonly health: HoopLegacyGameFacts['health'];
  }[],
): void {
  for (const fact of facts) {
    if (
      fact.health.home.teamId !== fact.homeFranchiseId ||
      fact.health.away.teamId !== fact.awayFranchiseId ||
      fact.health.home.throughDay !== fact.dayOffset ||
      fact.health.away.throughDay !== fact.dayOffset
    ) {
      throw corruptSave('game facts carry health for a different fixture or day');
    }
  }
}

function assertHealthFold(input: {
  readonly current: HoopLegacySeasonCheckpoint['health'];
  readonly facts: readonly {
    readonly homeFranchiseId: string;
    readonly awayFranchiseId: string;
    readonly health: HoopLegacyGameFacts['health'];
  }[];
  readonly next: HoopLegacySeasonCheckpoint['health'];
}): void {
  const folded: Record<string, HoopLegacyGameFacts['health']['home']> = {
    ...(input.current ?? {}),
  };
  for (const fact of input.facts) {
    folded[fact.homeFranchiseId] = fact.health.home;
    folded[fact.awayFranchiseId] = fact.health.away;
  }
  if (!canonicalEquals(folded, input.next ?? {})) {
    throw corruptSave('the committed season health does not fold the game outcomes');
  }
}

function assertRegularBatchFacts(
  universe: HoopLegacyUniverse,
  facts: readonly HoopLegacyGameFacts[],
): void {
  facts.forEach((fact, index) => {
    const scheduled = universe.fixtures[universe.nextFixtureIndex + index];
    if (
      scheduled === undefined ||
      fact.scheduleOrder !== universe.nextFixtureIndex + index ||
      scheduled.fixtureId !== fact.fixtureId ||
      fact.seasonKey !== universe.seasonKey ||
      scheduled.homeFranchiseId !== fact.homeFranchiseId ||
      scheduled.awayFranchiseId !== fact.awayFranchiseId
    ) {
      throw corruptSave(`game facts for fixture ${fact.fixtureId} do not match the next schedule`);
    }
  });
  assertFactHealthRows(facts);
}

function assertSeasonCheckpointTransition(input: {
  readonly current: StoredHoopLegacySeason | null;
  readonly next: HoopLegacySeasonCheckpoint;
  readonly allowInitial: boolean;
  readonly allowPlayoffProgress: boolean;
}): void {
  const { current, next } = input;
  if (current === null) {
    if (!input.allowInitial) {
      throw corruptSave('the season checkpoint is missing');
    }
    if (
      next.stage !== 'complete' &&
      (next.championFranchiseId !== null ||
        next.runnerUpFranchiseId !== null ||
        next.summaryId !== null ||
        next.completedAtIso !== null)
    ) {
      throw corruptSave('a new season checkpoint cannot start with completed facts');
    }
    return;
  }
  const before = current.checkpoint;
  if (before.universeId !== next.universeId || before.seasonKey !== next.seasonKey) {
    throw new SaveConflictError('Hoop Legacy season checkpoint changed its universe or season');
  }
  if (before.pendingDecision !== null) {
    throw new SaveConflictError('Hoop Legacy season still has a pending decision');
  }
  const allowed =
    before.stage === 'regular-season' &&
    (next.stage === 'regular-season' || next.stage === 'postseason')
      ? true
      : before.stage === 'postseason' && (next.stage === 'postseason' || next.stage === 'complete');
  if (!allowed) {
    throw new SaveConflictError(
      `Hoop Legacy cannot advance the season from ${before.stage} to ${next.stage}`,
    );
  }
  const expected = {
    ...before,
    stage: next.stage,
    pendingDecision: next.pendingDecision,
    pendingDevelopment: next.pendingDevelopment,
    lastDevelopment: next.lastDevelopment,
    health: next.health,
    updatedAtIso: next.updatedAtIso,
    ...(input.allowPlayoffProgress
      ? {
          playoffGamesPlayed: next.playoffGamesPlayed,
          championFranchiseId: next.championFranchiseId,
          runnerUpFranchiseId: next.runnerUpFranchiseId,
          summaryId: next.summaryId,
          completedAtIso: next.completedAtIso,
        }
      : {}),
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy season command changed a settled checkpoint field');
  }
}

function assertChoiceCheckpointTransition(input: {
  readonly current: StoredHoopLegacySeason | null;
  readonly next: HoopLegacySeasonCheckpoint;
  readonly regular: boolean;
}): void {
  const { current, next } = input;
  if (current === null || current.checkpoint.pendingDecision === null) {
    throw corruptSave('the pregame choice has no stored decision');
  }
  const before = current.checkpoint;
  const beforeDecision = before.pendingDecision;
  if (beforeDecision === null) {
    throw corruptSave('the pregame choice has no stored decision');
  }
  if (before.stage !== (input.regular ? 'regular-season' : 'postseason')) {
    throw new SaveConflictError('Hoop Legacy pregame choice is in the wrong season stage');
  }
  if (next.pendingDecision !== null) {
    // A choice may land on the next immediate meaningful decision.
    if (next.pendingDecision.phase !== beforeDecision.phase) {
      throw new SaveConflictError('Hoop Legacy choice changed the decision phase');
    }
  }
  const expected = {
    ...before,
    stage: next.stage,
    pendingDecision: next.pendingDecision,
    pendingDevelopment: next.pendingDevelopment,
    lastDevelopment: next.lastDevelopment,
    playoffGamesPlayed: next.playoffGamesPlayed,
    health: next.health,
    updatedAtIso: next.updatedAtIso,
  };
  if (!canonicalEquals(expected, next)) {
    throw new SaveConflictError('Hoop Legacy choice changed a settled checkpoint field');
  }
  if (input.regular) {
    if (next.playoffGamesPlayed !== 0) {
      throw corruptSave('a regular-season choice cannot start the postseason');
    }
    if (next.stage !== 'regular-season' && next.stage !== 'postseason') {
      throw new SaveConflictError('a regular-season choice left an invalid season stage');
    }
  } else if (next.stage !== 'postseason') {
    throw new SaveConflictError('a playoff choice cannot end the season by itself');
  }
}

function hoopLegacyUniverseDeletionTables(db: HoopRushDatabase) {
  return [
    db.hoopLegacyUniverses,
    db.hoopLegacyGameFacts,
    db.hoopLegacyCommands,
    db.hoopLegacyDrafts,
    db.hoopLegacySeasons,
    db.hoopLegacyPlayoffGames,
    db.hoopLegacySeasonSummaries,
    db.hoopLegacySeasonEditions,
    db.hoopLegacyUniverseLibrary,
  ];
}

async function deleteHoopLegacyUniverseRows(db: HoopRushDatabase, key: Id): Promise<void> {
  await db.hoopLegacyGameFacts.where('universeId').equals(key).delete();
  await db.hoopLegacyCommands.where('universeId').equals(key).delete();
  await db.hoopLegacyDrafts.where('universeId').equals(key).delete();
  await db.hoopLegacySeasons.where('universeId').equals(key).delete();
  await db.hoopLegacyPlayoffGames.where('universeId').equals(key).delete();
  await db.hoopLegacySeasonSummaries.where('universeId').equals(key).delete();
  await db.hoopLegacySeasonEditions.where('universeId').equals(key).delete();
  await db.hoopLegacyUniverseLibrary.delete(key);
  await db.hoopLegacyUniverses.delete(key);
}

export class DexieHoopLegacyUniverseRepository {
  private readonly db: HoopRushDatabase;

  constructor(db: HoopRushDatabase) {
    this.db = db;
  }

  async create(universe: HoopLegacyUniverse): Promise<HoopLegacyUniverse> {
    const validated = hoopLegacyUniverseSchema.parse(universe);
    if (validated.revision !== 0 || validated.nextFixtureIndex !== 0) {
      throw new Error('a new Hoop Legacy universe must start at revision 0 before fixture 0');
    }
    const {
      hoopLegacyUniverses,
      hoopLegacyGameFacts,
      hoopLegacyCommands,
      hoopLegacyDrafts,
      hoopLegacySeasons,
      hoopLegacyPlayoffGames,
      hoopLegacySeasonSummaries,
      hoopLegacySeasonEditions,
    } = this.db;
    const outcome = await this.db.transaction(
      'rw',
      [
        hoopLegacyUniverses,
        hoopLegacyGameFacts,
        hoopLegacyCommands,
        hoopLegacyDrafts,
        hoopLegacySeasons,
        hoopLegacyPlayoffGames,
        hoopLegacySeasonSummaries,
        hoopLegacySeasonEditions,
      ],
      async (): Promise<HoopLegacyUniverse | Error> => {
        const existing = await hoopLegacyUniverses.get(validated.universeId);
        if (existing !== undefined) {
          const stored = parseUniverseRecord(existing);
          return canonicalEquals(stored.universe, validated)
            ? stored.universe
            : new SaveConflictError(
                `Hoop Legacy universe ${validated.universeId} already exists with different state`,
              );
        }
        const orphanCounts = await Promise.all([
          hoopLegacyGameFacts.where('universeId').equals(validated.universeId).count(),
          hoopLegacyCommands.where('universeId').equals(validated.universeId).count(),
          hoopLegacyDrafts.where('universeId').equals(validated.universeId).count(),
          hoopLegacySeasons.where('universeId').equals(validated.universeId).count(),
          hoopLegacyPlayoffGames.where('universeId').equals(validated.universeId).count(),
          hoopLegacySeasonSummaries.where('universeId').equals(validated.universeId).count(),
          hoopLegacySeasonEditions.where('universeId').equals(validated.universeId).count(),
        ]);
        if (orphanCounts.some((count) => count > 0)) {
          return corruptSave(`universe ${validated.universeId} has records without a checkpoint`);
        }
        await hoopLegacyUniverses.put(storedUniverseRecord(validated.universeId, validated));
        return validated;
      },
    );
    if (outcome instanceof Error) throw outcome;
    return outcome;
  }

  async delete(universeId: string): Promise<void> {
    const key = idSchema.parse(universeId);
    await this.db.transaction('rw', hoopLegacyUniverseDeletionTables(this.db), async () => {
      await deleteHoopLegacyUniverseRows(this.db, key);
    });
  }

  /**
   * Deletes only a recognized earlier-version V1 save. The envelope check and
   * every scoped delete share one transaction, so a stale library row or a
   * second tab that replaced this key with a playable save is never deleted.
   */
  async deleteUnavailable(universeId: string): Promise<boolean> {
    const key = idSchema.parse(universeId);
    return this.db.transaction(
      'rw',
      hoopLegacyUniverseDeletionTables(this.db),
      async (): Promise<boolean> => {
        const row = await this.db.hoopLegacyUniverses.get(key);
        if (row === undefined) return false;
        const version = saveSchemaVersionOf(row);
        if (version === null || !isHoopLegacyEarlierSaveSchemaVersion(version)) return false;
        await deleteHoopLegacyUniverseRows(this.db, key);
        return true;
      },
    );
  }

  async open(universeId: string): Promise<HoopLegacyUniverse | null> {
    const key = idSchema.parse(universeId);
    const row = await getParsedRecord(this.db.hoopLegacyUniverses, key, parseUniverseRecord);
    return row?.universe ?? null;
  }

  async commitFixture(input: HoopLegacyFixtureCommitInput): Promise<HoopLegacyFixtureCommitResult> {
    const validated = hoopLegacyFixtureCommitInputSchema.parse(input);
    const { hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons } =
      this.db;
    return this.db.transaction(
      'rw',
      [hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons],
      async (): Promise<HoopLegacyFixtureCommitResult> => {
        const storedCommand = await getParsedRecord(
          hoopLegacyCommands,
          validated.commandId,
          parseCommandRow,
        );
        if (storedCommand !== null && storedCommand.kind !== 'fixture') {
          throw new SaveConflictError(
            `Hoop Legacy command ${validated.commandId} already belongs to another operation`,
          );
        }
        const universe = await loadUniverseForCommit(hoopLegacyUniverses, validated.universeId);
        const season = await getParsedRecord(
          hoopLegacySeasons,
          validated.universeId,
          parseSeasonRecord,
        );
        if (
          season !== null &&
          (season.checkpoint.stage !== 'regular-season' ||
            season.checkpoint.pendingDecision !== null)
        ) {
          throw new SaveConflictError(
            'Hoop Legacy uses the season command path once a season decision is pending',
          );
        }
        const decision = classifyAdvance({
          stored: storedCommand,
          incoming: validated,
          expectedHead: validated.expectedRevision,
          currentHead: universe.revision,
          payloadOf: (row) => row.input,
          incomingPayloadOf: (commit) => commit,
          resultOf: (row) => row.receipt,
        });
        if (decision.kind === 'replayed') {
          return { status: 'replayed', receipt: decision.result };
        }
        if (decision.kind === 'conflict') {
          throw new SaveConflictError(
            `Hoop Legacy command ${validated.commandId} was reused with a different payload`,
          );
        }
        if (decision.kind === 'stale') {
          throw staleRevisionError(
            `command ${validated.commandId}`,
            validated.expectedRevision,
            universe.revision,
          );
        }

        if (universe.nextFixtureIndex >= universe.fixtures.length) {
          throw new SaveConflictError(
            `Hoop Legacy season ${universe.seasonKey} is already complete`,
          );
        }
        const scheduled = universe.fixtures[universe.nextFixtureIndex];
        if (
          scheduled === undefined ||
          validated.facts.scheduleOrder !== universe.nextFixtureIndex ||
          validated.facts.fixtureId !== scheduled.fixtureId ||
          validated.facts.seasonKey !== universe.seasonKey ||
          validated.facts.homeFranchiseId !== scheduled.homeFranchiseId ||
          validated.facts.awayFranchiseId !== scheduled.awayFranchiseId
        ) {
          throw new SaveConflictError(
            `Hoop Legacy fixture ${validated.facts.fixtureId} is not the next scheduled fixture`,
          );
        }
        const existingFact = await hoopLegacyGameFacts.get([
          validated.universeId,
          validated.facts.fixtureId,
        ]);
        if (existingFact !== undefined) {
          parseGameFactRecord(existingFact);
          throw new SaveConflictError(
            `Hoop Legacy fixture ${validated.facts.fixtureId} already has stored game facts`,
          );
        }

        const receipt = hoopLegacyFixtureCommitReceiptSchema.parse({
          commandId: validated.commandId,
          universeId: validated.universeId,
          fixtureId: validated.facts.fixtureId,
          scheduleOrder: validated.facts.scheduleOrder,
          revisionBefore: universe.revision,
          revisionAfter: universe.revision + 1,
          nextFixtureIndex: universe.nextFixtureIndex + 1,
        });
        const nextUniverse = hoopLegacyUniverseSchema.parse({
          ...universe,
          revision: receipt.revisionAfter,
          nextFixtureIndex: receipt.nextFixtureIndex,
        });
        const commandRow = storedCommandRow({
          commandId: validated.commandId,
          universeId: validated.universeId,
          kind: 'fixture',
          command: validated,
          receipt,
        });
        const factRow = storedGameFactRecord(validated.universeId, validated.facts);
        const checkpointRow = storedUniverseRecord(validated.universeId, nextUniverse);

        await hoopLegacyGameFacts.put(factRow);
        await hoopLegacyUniverses.put(checkpointRow);
        await hoopLegacyCommands.put(commandRow);
        return { status: 'committed', receipt };
      },
    );
  }

  async getDraft(universeId: string, draftId: string): Promise<HoopLegacyDraftFacts | null> {
    const key = idSchema.parse(universeId);
    const draftKey = idSchema.parse(draftId);
    const row = await getParsedRecord(this.db.hoopLegacyDrafts, [key, draftKey], parseDraftRecord);
    return row?.draft ?? null;
  }

  async getCareerCommand(commandId: string): Promise<HoopLegacyCareerCommandLookup | null> {
    const row = await storedCommandForGroup(this.db.hoopLegacyCommands, commandId, 'career');
    return row === null ? null : hoopLegacyCareerCommandLookupOf(row);
  }

  async commitStartCareer(
    input: HoopLegacyStartCareerCommitInput,
  ): Promise<HoopLegacyStartCareerCommitResult> {
    const validated = hoopLegacyStartCareerCommitInputSchema.parse(input);
    const { command, universe, draft } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands, hoopLegacyDrafts } = this.db;
    return commitHoopLegacyCommand(this.db, {
      tables: [hoopLegacyUniverses, hoopLegacyCommands, hoopLegacyDrafts],
      command,
      universe,
      kind: 'start-career',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different career request`,
      stale: { label: 'career' },
      prepare: async (current) => {
        if (current.nextFixtureIndex !== 0 || (current.career ?? null) !== null) {
          throw new SaveConflictError('Hoop Legacy career can only start before the first fixture');
        }
        assertCommandAdvancesRevision(current, universe, 'career entry');
        assertOnlyMutableFieldsChanged(current, universe);
        const career = requiredCareerState(universe, 'career entry');
        const existingDraft = await hoopLegacyDrafts.get([command.universeId, draft.draftId]);
        if (existingDraft !== undefined) {
          parseDraftRecord(existingDraft);
          throw new SaveConflictError(`Hoop Legacy draft ${draft.draftId} already exists`);
        }
        const receipt: HoopLegacyStartCareerReceipt = {
          ...commandReceiptBase(command, current.revision),
          draftId: draft.draftId,
          careerId: career.careerId,
          controlledPlayerId: career.controlledPlayerId,
          outcomeKind: draft.userOutcome.kind,
          placementFranchiseId:
            draft.userOutcome.kind === 'drafted' ? draft.userOutcome.franchiseId : null,
        };
        const draftRow = storedDraftRecord(command.universeId, draft);
        return {
          receipt,
          write: async () => {
            await hoopLegacyDrafts.put(draftRow);
          },
        };
      },
    });
  }

  async commitUndraftedSigning(
    input: HoopLegacyUndraftedSigningCommitInput,
  ): Promise<HoopLegacyUndraftedSigningCommitResult> {
    const validated = hoopLegacyUndraftedSigningCommitInputSchema.parse(input);
    const { command, universe, draft } = validated;
    const { hoopLegacyUniverses, hoopLegacyCommands, hoopLegacyDrafts } = this.db;
    return commitHoopLegacyCommand(this.db, {
      tables: [hoopLegacyUniverses, hoopLegacyCommands, hoopLegacyDrafts],
      command,
      universe,
      kind: 'undrafted-signing',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different signing request`,
      stale: { label: 'signing' },
      prepare: async (current) => {
        const currentCareer = current.career ?? null;
        if (currentCareer === null || currentCareer.status !== 'awaiting-signing') {
          throw new SaveConflictError('Hoop Legacy career is not awaiting a signing decision');
        }
        if (currentCareer.draftId !== command.draftId) {
          throw new SaveConflictError('Hoop Legacy signing names a different draft');
        }
        const storedDraft = await getParsedRecord(
          hoopLegacyDrafts,
          [command.universeId, command.draftId],
          parseDraftRecord,
        );
        if (storedDraft === null) {
          throw corruptSave(`draft ${command.draftId} is missing`);
        }
        if (storedDraft.draft.signedFranchiseId !== null) {
          throw new SaveConflictError(`draft ${command.draftId} is already signed`);
        }
        assertCommandAdvancesRevision(current, universe, 'signing');
        assertOnlyMutableFieldsChanged(current, universe);
        assertDraftTransition(storedDraft.draft, draft, {
          franchiseId: command.franchiseId,
          contractKind: command.contractKind,
          signedAtIso: command.signedAtIso,
        });
        const career = requiredCareerState(universe, 'signing');
        const receipt: HoopLegacyUndraftedSigningReceipt = {
          ...commandReceiptBase(command, current.revision),
          draftId: draft.draftId,
          careerId: career.careerId,
          controlledPlayerId: career.controlledPlayerId,
          franchiseId: command.franchiseId,
          contractKind: command.contractKind,
        };
        const draftRow = storedDraftRecord(command.universeId, draft);
        return {
          receipt,
          write: async () => {
            await hoopLegacyDrafts.put(draftRow);
          },
        };
      },
    });
  }

  async commitUndraftedDecline(
    input: HoopLegacyUndraftedDeclineCommitInput,
  ): Promise<HoopLegacyUndraftedDeclineCommitResult> {
    const validated = hoopLegacyUndraftedDeclineCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    return commitHoopLegacyCommand(this.db, {
      command,
      universe,
      kind: 'undrafted-decline',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different decline request`,
      stale: { label: 'decline' },
      prepare: (current) => {
        const currentCareer = current.career ?? null;
        if (currentCareer === null || currentCareer.status !== 'awaiting-signing') {
          throw new SaveConflictError('Hoop Legacy career is not awaiting a signing decision');
        }
        if (currentCareer.draftId !== command.draftId) {
          throw new SaveConflictError('Hoop Legacy decline names a different draft');
        }
        assertCommandAdvancesRevision(current, universe, 'decline');
        assertOnlyMutableFieldsChanged(current, universe);
        const career = requiredCareerState(universe, 'decline');
        if (
          career.controlledPlayerId !== currentCareer.controlledPlayerId ||
          career.controlledPersonId !== currentCareer.controlledPersonId ||
          career.controlledPlayerVersionId !== currentCareer.controlledPlayerVersionId ||
          career.draftId !== currentCareer.draftId ||
          career.careerId !== currentCareer.careerId
        ) {
          throw new SaveConflictError('Hoop Legacy decline cannot change the saved identity');
        }
        if (
          career.status !== 'free-agent' ||
          career.placement !== null ||
          career.role !== null ||
          career.pendingOffers.length > 0
        ) {
          throw new SaveConflictError('Hoop Legacy decline must leave an unsigned free agent');
        }
        const league = universe.league;
        if (league?.version !== 2) {
          throw new SaveConflictError('Hoop Legacy decline needs a canonical league');
        }
        const freeAgent = league.freeAgents.find(
          (candidate) => candidate.player.playerId === career.controlledPlayerId,
        );
        if (
          freeAgent === undefined ||
          freeAgent.personId !== career.controlledPersonId ||
          freeAgent.player.playerVersionId !== career.controlledPlayerVersionId
        ) {
          throw new SaveConflictError(
            'Hoop Legacy decline must keep the athlete in free agency under his saved identity',
          );
        }
        if (
          league.teams.some((team) =>
            team.roster.some((state) => state.player.playerId === career.controlledPlayerId),
          )
        ) {
          throw new SaveConflictError(
            'Hoop Legacy declined athlete cannot also hold a roster assignment',
          );
        }
        const expectedReceipt = hoopLegacyUndraftedDeclineReceiptSchema.parse({
          ...commandReceiptBase(command, current.revision),
          draftId: career.draftId,
          careerId: career.careerId,
          controlledPlayerId: career.controlledPlayerId,
          declinedAtIso: command.declinedAtIso,
        });
        if (!canonicalEquals(expectedReceipt, receipt)) {
          throw new SaveConflictError('Hoop Legacy decline receipt does not match the command');
        }
        return {
          receipt,
        };
      },
    });
  }

  async commitFreeAgentSigning(
    input: HoopLegacyFreeAgentSigningCommitInput,
  ): Promise<HoopLegacyFreeAgentSigningCommitResult> {
    const validated = hoopLegacyFreeAgentSigningCommitInputSchema.parse(input);
    const { command, universe } = validated;
    return commitHoopLegacyCommand(this.db, {
      command,
      universe,
      kind: 'free-agent-signing',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different free-agent signing request`,
      stale: { label: 'free-agent signing' },
      prepare: (current) => {
        const currentCareer = current.career ?? null;
        if (currentCareer === null || currentCareer.status !== 'free-agent') {
          throw new SaveConflictError('Hoop Legacy career is not an unsigned free agent');
        }
        const league = current.league;
        if (league?.version !== 2) {
          throw new SaveConflictError('Hoop Legacy free-agent signing needs a canonical league');
        }
        if (
          !league.freeAgents.some(
            (candidate) => candidate.player.playerId === currentCareer.controlledPlayerId,
          )
        ) {
          throw new SaveConflictError('Hoop Legacy controlled player is not in free agency');
        }
        const storedOffers = currentCareer.freeAgentOffers ?? [];
        if (
          storedOffers.length > 0 &&
          !storedOffers.some((offer) => canonicalEquals(offer, command.offer))
        ) {
          throw new SaveConflictError('Hoop Legacy signing offer is not on the saved market');
        }
        assertCommandAdvancesRevision(current, universe, 'free-agent signing');
        assertOnlyMutableFieldsChanged(current, universe);
        const career = requiredCareerState(universe, 'free-agent signing');
        const currentGrants = currentCareer.capBreakerGrants ?? [];
        const nextGrants = career.capBreakerGrants ?? [];
        const contractGrant = nextGrants.find(
          (grant) =>
            grant.source.kind === 'contract' && grant.source.offerId === command.offer.offerId,
        );
        const currentFreeAgent = league.freeAgents.find(
          (candidate) => candidate.player.playerId === currentCareer.controlledPlayerId,
        );
        const cappedStandard =
          current.universeKind === 'standard' && currentFreeAgent?.developmentCaps !== undefined;
        if (command.offer.perk === 'cap-breaker' && cappedStandard) {
          if (
            contractGrant === undefined ||
            contractGrant.spent !== null ||
            currentGrants.some((grant) => grant.grantId === contractGrant.grantId) ||
            !canonicalEquals([...currentGrants, contractGrant], nextGrants)
          ) {
            throw new SaveConflictError(
              'Hoop Legacy free-agent signing must grant exactly one unspent cap breaker',
            );
          }
        } else if (!canonicalEquals(currentGrants, nextGrants)) {
          throw new SaveConflictError(
            'Hoop Legacy ordinary free-agent signing cannot grant a cap breaker',
          );
        }
        const receipt = hoopLegacyFreeAgentSigningReceiptSchema.parse({
          commandId: command.commandId,
          universeId: command.universeId,
          revisionBefore: current.revision,
          revisionAfter: universe.revision,
          draftId: career.draftId,
          careerId: career.careerId,
          controlledPlayerId: career.controlledPlayerId,
          offerId: command.offer.offerId,
          franchiseId: command.offer.franchiseId,
          yearsRemaining: command.offer.yearsRemaining,
          annualSalary: command.offer.annualSalary,
          ...(contractGrant === undefined ? {} : { capBreakerGrantId: contractGrant.grantId }),
        });
        return {
          receipt,
        };
      },
    });
  }

  async commitUnsignedRecovery(
    input: HoopLegacyUnsignedRecoveryCommitInput,
  ): Promise<HoopLegacyUnsignedRecoveryCommitResult> {
    const validated = hoopLegacyUnsignedRecoveryCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    return commitHoopLegacyCommand(this.db, {
      command,
      universe,
      kind: 'unsigned-recovery',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different unsigned-recovery request`,
      stale: { label: 'unsigned-recovery' },
      prepare: (current) => {
        assertCommandAdvancesRevision(current, universe, 'unsigned-recovery');
        assertOnlyMutableFieldsChanged(current, universe);
        const currentCareer = current.career ?? null;
        const nextCareer = universe.career ?? null;
        if (currentCareer === null || nextCareer === null) {
          throw corruptSave('unsigned-recovery is missing its career state');
        }
        if (currentCareer.status !== 'free-agent' || nextCareer.status !== 'free-agent') {
          throw new SaveConflictError('Hoop Legacy recovery requires an unsigned free agent');
        }
        const league = current.league;
        if (league?.version !== 2) {
          throw new SaveConflictError('Hoop Legacy recovery needs a canonical league');
        }
        const state = league.freeAgents.find(
          (candidate) => candidate.player.playerId === currentCareer.controlledPlayerId,
        );
        if (state === undefined) {
          throw new SaveConflictError('Hoop Legacy controlled player is not in free agency');
        }
        const team = league.teams.find(
          (candidate) => candidate.franchiseId === command.franchiseId,
        );
        if (team === undefined) {
          throw new SaveConflictError(
            `Hoop Legacy franchise ${command.franchiseId} is not a live franchise`,
          );
        }
        if (team.roster.length >= HOOP_LEGACY_MAX_ROSTER_PLAYERS_PER_TEAM) {
          throw new SaveConflictError(
            `Hoop Legacy franchise ${command.franchiseId} has no opening for a tryout`,
          );
        }
        const previousAttempts = currentCareer.unsignedRecoveryAttempts ?? [];
        const attemptsThisSeason = previousAttempts.filter(
          (attempt) => attempt.seasonKey === current.seasonKey,
        ).length;
        if (attemptsThisSeason >= HOOP_LEGACY_UNSIGNED_RECOVERY_MAX_ATTEMPTS_PER_SEASON) {
          throw new SaveConflictError('Hoop Legacy athlete has used every tryout this season');
        }
        const result = evaluateHoopLegacyUnsignedTryout({
          seed: current.seed,
          seasonKey: current.seasonKey,
          player: {
            player: state.player,
            age: state.age,
            ...(state.developmentCaps === undefined
              ? {}
              : { developmentCaps: state.developmentCaps }),
          },
          team: {
            franchiseId: command.franchiseId,
            roster: team.roster.map((candidate) => ({
              player: candidate.player,
              age: candidate.age,
            })),
          },
          focusRating: command.focusRating,
        });
        const expectedOfferId = result.offer?.offerId ?? null;
        if (
          receipt.seasonKey !== current.seasonKey ||
          receipt.franchiseId !== command.franchiseId ||
          receipt.focusRating !== command.focusRating ||
          receipt.outcome !== result.outcome ||
          receipt.offerId !== expectedOfferId ||
          receipt.ratingBefore !== result.ratingBefore ||
          receipt.ratingAfter !== result.ratingAfter ||
          receipt.cap !== result.cap ||
          receipt.overallBefore !== result.overallBefore ||
          receipt.overallAfter !== result.overallAfter ||
          receipt.committedAtIso !== command.committedAtIso
        ) {
          throw new SaveConflictError(
            'Hoop Legacy recovery receipt does not match the saved tryout evidence',
          );
        }
        const attempt = (nextCareer.unsignedRecoveryAttempts ?? []).find(
          (candidate) => candidate.attemptId === receipt.attemptId,
        );
        if (
          attempt === undefined ||
          attempt.commandId !== command.commandId ||
          attempt.seasonKey !== receipt.seasonKey ||
          attempt.franchiseId !== command.franchiseId ||
          attempt.focusRating !== command.focusRating ||
          attempt.outcome !== result.outcome ||
          attempt.fit !== result.fit ||
          attempt.evidenceScore !== result.evidenceScore ||
          attempt.bar !== result.bar ||
          attempt.ratingBefore !== result.ratingBefore ||
          attempt.ratingAfter !== result.ratingAfter ||
          attempt.cap !== result.cap ||
          attempt.overallBefore !== result.overallBefore ||
          attempt.overallAfter !== result.overallAfter ||
          attempt.offerId !== expectedOfferId ||
          attempt.reason !== result.reason ||
          attempt.committedAtIso !== command.committedAtIso
        ) {
          throw new SaveConflictError(
            'Hoop Legacy recovery attempt does not match the saved tryout evidence',
          );
        }
        const storedOffers = currentCareer.freeAgentOffers ?? [];
        const materializedOffers =
          storedOffers.length > 0
            ? storedOffers
            : createHoopLegacyFreeAgentOffers({
                seed: current.seed,
                seasonKey: current.seasonKey,
                player: { player: state.player, age: state.age },
                teams: league.teams.map((candidate) => ({
                  franchiseId: candidate.franchiseId,
                  roster: candidate.roster.map((player) => ({
                    player: player.player,
                    age: player.age,
                  })),
                })),
              });
        const offers = hoopLegacyUnsignedRecoveryOffers({
          currentOffers: materializedOffers,
          franchiseId: command.franchiseId,
          offer: result.offer,
        });
        const expectedState = {
          ...state,
          player: {
            ...state.player,
            ratings: { ...state.player.ratings, [command.focusRating]: result.ratingAfter },
            overall: result.overallAfter,
          },
        };
        const expected = {
          ...current,
          revision: current.revision + 1,
          league: {
            ...league,
            freeAgents: league.freeAgents.map((candidate) =>
              candidate.player.playerId === currentCareer.controlledPlayerId
                ? expectedState
                : candidate,
            ),
          },
          career: {
            ...currentCareer,
            freeAgentOffers: offers.map((offer) => ({ ...offer, role: { ...offer.role } })),
            unsignedRecoveryAttempts: [...previousAttempts, attempt].slice(-24),
          },
        };
        if (!canonicalEquals(expected, universe)) {
          throw new SaveConflictError(
            'Hoop Legacy unsigned-recovery attempted to change unrelated facts',
          );
        }
        const receiptRow = hoopLegacyUnsignedRecoveryReceiptSchema.parse(receipt);
        return {
          receipt: receiptRow,
        };
      },
    });
  }

  async commitRotationAudition(
    input: HoopLegacyRotationAuditionCommitInput,
  ): Promise<HoopLegacyRotationAuditionCommitResult> {
    const validated = hoopLegacyRotationAuditionCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    return commitHoopLegacyCommand(this.db, {
      command,
      universe,
      kind: 'rotation-audition',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different audition request`,
      stale: { label: 'audition' },
      prepare: (current) => {
        assertCommandAdvancesRevision(current, universe, 'audition');
        assertOnlyMutableFieldsChanged(current, universe);
        const career = universe.career ?? null;
        if (career === null || career.rotationAudition == null) {
          throw corruptSave('rotation audition is missing its career trial state');
        }
        if (
          career.rotationAudition.auditionId !== receipt.auditionId ||
          career.rotationAudition.seasonKey !== receipt.seasonKey
        ) {
          throw new SaveConflictError('Hoop Legacy audition receipt names a different trial');
        }
        return {
          receipt,
        };
      },
    });
  }

  async commitPositionAssignment(
    input: HoopLegacyPositionAssignmentCommitInput,
  ): Promise<HoopLegacyPositionAssignmentCommitResult> {
    const validated = hoopLegacyPositionAssignmentCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    return commitHoopLegacyCommand(this.db, {
      command,
      universe,
      kind: 'position-assignment',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different position response`,
      stale: { label: 'position assignment' },
      prepare: (current) => {
        assertCommandAdvancesRevision(current, universe, 'position assignment');
        assertOnlyMutableFieldsChanged(current, universe);
        const career = universe.career ?? null;
        if (career === null || career.positionAssignment == null) {
          throw corruptSave('position assignment is missing its career response');
        }
        if (career.positionAssignment.assignmentId !== receipt.offerId) {
          throw new SaveConflictError('Hoop Legacy position receipt names a different assignment');
        }
        return {
          receipt,
        };
      },
    });
  }

  async commitEarnedCapBreaker(
    input: HoopLegacyEarnedCapBreakerCommitInput,
  ): Promise<HoopLegacyEarnedCapBreakerCommitResult> {
    const validated = hoopLegacyEarnedCapBreakerCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    return commitHoopLegacyCommand(this.db, {
      command,
      universe,
      kind: 'earned-cap-breaker',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different earned cap-breaker request`,
      stale: { label: 'earned cap breaker' },
      prepare: (current) => {
        if (current.seasonKey !== command.seasonKey) {
          throw new SaveConflictError(
            'Hoop Legacy earned cap breaker must belong to the current season',
          );
        }
        assertCommandAdvancesRevision(current, universe, 'earned cap breaker');
        assertOnlyMutableFieldsChanged(current, universe);
        if (!canonicalEquals(current.league, universe.league)) {
          throw new SaveConflictError('Hoop Legacy earned cap breaker cannot change the league');
        }
        const currentCareer = current.career ?? null;
        const nextCareer = universe.career ?? null;
        if (currentCareer === null || nextCareer === null) {
          throw corruptSave('earned cap breaker is missing its career state');
        }
        const currentGrants = currentCareer.capBreakerGrants ?? [];
        const nextGrants = nextCareer.capBreakerGrants ?? [];
        const newGrant = nextGrants.find((grant) => grant.grantId === receipt.grantId);
        if (
          newGrant === undefined ||
          newGrant.source.kind !== 'earned' ||
          newGrant.spent !== null ||
          currentGrants.some((grant) => grant.grantId === receipt.grantId) ||
          currentGrants.some((grant) => grant.source.kind === 'earned') ||
          nextGrants.length !== currentGrants.length + 1
        ) {
          throw new SaveConflictError(
            'Hoop Legacy earned cap breaker must store exactly one new earned grant',
          );
        }
        const expectedCareer = { ...nextCareer, capBreakerGrants: currentGrants };
        if (
          !canonicalEquals({ ...currentCareer, capBreakerGrants: currentGrants }, expectedCareer)
        ) {
          throw new SaveConflictError(
            'Hoop Legacy earned cap breaker cannot change other career facts',
          );
        }
        return {
          receipt,
        };
      },
    });
  }

  async commitCapBreakerSpend(
    input: HoopLegacyCapBreakerSpendCommitInput,
  ): Promise<HoopLegacyCapBreakerSpendCommitResult> {
    const validated = hoopLegacyCapBreakerSpendCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    return commitHoopLegacyCommand(this.db, {
      command,
      universe,
      kind: 'cap-breaker-spend',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different cap-breaker spend request`,
      stale: { label: 'cap-breaker spend' },
      prepare: (current) => {
        assertCommandAdvancesRevision(current, universe, 'cap-breaker spend');
        assertOnlyMutableFieldsChanged(current, universe);
        const currentCareer = current.career ?? null;
        const nextCareer = universe.career ?? null;
        if (currentCareer === null || nextCareer === null) {
          throw corruptSave('cap-breaker spend is missing its career state');
        }
        const player = hoopLegacyLiveStateOf(current, currentCareer.controlledPlayerId);
        if (player === null || player.developmentCaps === undefined) {
          throw new SaveConflictError('Hoop Legacy career has no capped player');
        }
        const spend = spendHoopLegacyCapBreaker({
          player: { player: player.player, developmentCaps: player.developmentCaps },
          grants: currentCareer.capBreakerGrants ?? [],
          grantId: command.grantId,
          rating: command.rating,
          atIso: command.committedAtIso,
          commandId: command.commandId,
          revisionAfter: current.revision + 1,
        });
        if (!spend.ok) {
          throw new SaveConflictError(`Hoop Legacy cap breaker cannot be spent: ${spend.reason}`);
        }
        if (
          spend.capBefore !== receipt.capBefore ||
          spend.capAfter !== receipt.capAfter ||
          spend.current !== receipt.current ||
          spend.overall !== receipt.overall
        ) {
          throw new SaveConflictError(
            'Hoop Legacy cap-breaker receipt does not match the saved change',
          );
        }
        const withCaps = hoopLegacyWithControlledDevelopmentCaps(
          current,
          currentCareer.controlledPlayerId,
          spend.developmentCaps,
        );
        if (withCaps === null) {
          throw new SaveConflictError('Hoop Legacy cap breaker needs a live league');
        }
        const expectedLeague = withCaps.league;
        const expectedCareer = {
          ...currentCareer,
          capBreakerGrants: (currentCareer.capBreakerGrants ?? []).map((grant) =>
            grant.grantId === command.grantId ? spend.grant : grant,
          ),
        };
        const expected = {
          ...current,
          revision: current.revision + 1,
          league: expectedLeague,
          career: expectedCareer,
        };
        if (!canonicalEquals(expected, universe)) {
          throw new SaveConflictError(
            'Hoop Legacy cap-breaker spend attempted to change unrelated facts',
          );
        }
        return {
          receipt,
        };
      },
    });
  }

  async commitPlaystyle(
    input: HoopLegacyPlaystyleCommitInput,
  ): Promise<HoopLegacyPlaystyleCommitResult> {
    const validated = hoopLegacyPlaystyleCommitInputSchema.parse(input);
    const { command, universe, receipt } = validated;
    return commitHoopLegacyCommand(this.db, {
      command,
      universe,
      kind: 'playstyle',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different playstyle request`,
      stale: { label: 'playstyle update' },
      prepare: (current) => {
        assertCommandAdvancesRevision(current, universe, 'playstyle update');
        assertOnlyMutableFieldsChanged(current, universe);
        const currentCareer = current.career ?? null;
        if (
          currentCareer === null ||
          (currentCareer.status !== 'active' && currentCareer.status !== 'free-agent')
        ) {
          throw new SaveConflictError('Hoop Legacy playstyle update needs a signed career');
        }
        const player = hoopLegacyLiveStateOf(current, currentCareer.controlledPlayerId)?.player;
        if (player === undefined) {
          throw new SaveConflictError('Hoop Legacy playstyle update is missing its athlete');
        }
        const change = hoopLegacyPlaystyleChangeOf({
          current: player.tendencies,
          tendencies: command.tendencies,
        });
        if (
          !canonicalEquals(change.before, receipt.tendenciesBefore) ||
          !canonicalEquals(change.after, receipt.tendenciesAfter)
        ) {
          throw new SaveConflictError(
            'Hoop Legacy playstyle receipt does not match the saved change',
          );
        }
        const withTendencies = hoopLegacyWithControlledTendencies(
          current,
          currentCareer.controlledPlayerId,
          command.tendencies,
        );
        if (withTendencies === null) {
          throw new SaveConflictError('Hoop Legacy playstyle update needs a live league');
        }
        const expected = {
          ...current,
          revision: current.revision + 1,
          league: withTendencies.league,
          career: current.career,
        };
        if (!canonicalEquals(expected, universe)) {
          throw new SaveConflictError(
            'Hoop Legacy playstyle update attempted to change unrelated facts',
          );
        }
        return {
          receipt,
        };
      },
    });
  }

  async openSeason(universeId: string): Promise<HoopLegacySeasonCheckpoint | null> {
    const key = idSchema.parse(universeId);
    const row = await getParsedRecord(this.db.hoopLegacySeasons, key, parseSeasonRecord);
    return row?.checkpoint ?? null;
  }

  async getSeasonCommand(commandId: string): Promise<HoopLegacySeasonCommandLookup | null> {
    const row = await storedCommandForGroup(this.db.hoopLegacyCommands, commandId, 'season');
    return row === null ? null : hoopLegacySeasonCommandLookupOf(row);
  }

  async getFixtureCommand(commandId: string): Promise<HoopLegacyFixtureCommandLookup | null> {
    const row = await storedCommandForGroup(this.db.hoopLegacyCommands, commandId, 'fixture');
    return row === null ? null : hoopLegacyFixtureCommandLookupOf(row);
  }

  async commitSeasonBatch(
    input: HoopLegacySeasonBatchCommitInput,
  ): Promise<HoopLegacySeasonBatchCommitResult> {
    const validated = hoopLegacySeasonBatchCommitInputSchema.parse(input);
    const { hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons } =
      this.db;
    return commitHoopLegacyCommand(this.db, {
      tables: [hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons],
      command: validated.command,
      universe: validated.universe,
      kind: 'season-batch',
      conflictMessage: `Hoop Legacy command ${validated.command.commandId} was reused with a different season batch`,
      ...digestCommandMatch(validated),
      stale: {
        check: (current, command) => {
          if (
            current.revision !== command.expectedRevision ||
            current.nextFixtureIndex !== command.expectedFixtureIndex
          ) {
            throw new SaveStaleError(
              `Hoop Legacy season batch expected revision ${String(command.expectedRevision)} at fixture ${String(command.expectedFixtureIndex)} but found ${String(current.revision)} at ${String(current.nextFixtureIndex)}`,
              {
                expected: command.expectedRevision,
                actual: current.revision,
              },
            );
          }
        },
      },
      prepare: async (current) => {
        assertSeasonUniverseTransition(current, validated.universe);
        const currentSeason = await getParsedRecord(
          hoopLegacySeasons,
          validated.command.universeId,
          parseSeasonRecord,
        );
        assertSeasonCheckpointTransition({
          current: currentSeason,
          next: validated.checkpoint,
          allowInitial: true,
          allowPlayoffProgress: false,
        });
        assertRegularBatchFacts(current, validated.facts);
        assertHealthFold({
          current: currentSeason?.checkpoint.health ?? {},
          facts: validated.facts,
          next: validated.checkpoint.health ?? {},
        });
        for (const fact of validated.facts) {
          await assertNoStoredFixtureFacts(
            hoopLegacyGameFacts,
            validated.command.universeId,
            fact.fixtureId,
          );
        }
        const receipt = hoopLegacySeasonBatchReceiptSchema.parse({
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + Math.max(1, validated.facts.length),
          fixtureIndexBefore: current.nextFixtureIndex,
          fixtureIndexAfter: validated.universe.nextFixtureIndex,
          fixtureIds: validated.facts.map((fact) => fact.fixtureId),
          pendingDecisionId: validated.checkpoint.pendingDecision?.decisionId ?? null,
          stage: validated.checkpoint.stage,
          committedAtIso: validated.command.committedAtIso,
        });
        const seasonRow = storedSeasonRecord(validated.command.universeId, validated.checkpoint);
        return {
          receipt,
          write: async () => {
            await hoopLegacyGameFacts.bulkPut(
              validated.facts.map((facts) =>
                storedGameFactRecord(validated.command.universeId, facts),
              ),
            );
            await hoopLegacySeasons.put(seasonRow);
          },
        };
      },
    });
  }

  async commitPregameChoice(
    input: HoopLegacyPregameChoiceCommitInput,
  ): Promise<HoopLegacyPregameChoiceCommitResult> {
    const validated = hoopLegacyPregameChoiceCommitInputSchema.parse(input);
    const { hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons } =
      this.db;
    return commitHoopLegacyCommand(this.db, {
      tables: [hoopLegacyUniverses, hoopLegacyGameFacts, hoopLegacyCommands, hoopLegacySeasons],
      command: validated.command,
      universe: validated.universe,
      kind: 'pregame-choice',
      conflictMessage: `Hoop Legacy command ${validated.command.commandId} was reused with a different pregame choice`,
      ...digestCommandMatch(validated),
      stale: expectedRevisionStale('choice'),
      prepare: async (current) => {
        if (validated.decision.scheduleOrder !== current.nextFixtureIndex) {
          throw new SaveConflictError('Hoop Legacy choice is not the next scheduled fixture');
        }
        const scheduled = current.fixtures[validated.decision.scheduleOrder];
        if (
          scheduled === undefined ||
          scheduled.fixtureId !== validated.decision.fixtureId ||
          scheduled.homeFranchiseId !== validated.decision.homeFranchiseId ||
          scheduled.awayFranchiseId !== validated.decision.awayFranchiseId
        ) {
          throw corruptSave('Hoop Legacy choice does not match the saved schedule');
        }
        if (
          validated.facts.fixtureId !== scheduled.fixtureId ||
          validated.facts.scheduleOrder !== scheduled.scheduleOrder ||
          validated.facts.seasonKey !== current.seasonKey ||
          validated.facts.homeFranchiseId !== scheduled.homeFranchiseId ||
          validated.facts.awayFranchiseId !== scheduled.awayFranchiseId
        ) {
          throw corruptSave('Hoop Legacy choice facts do not match the scheduled fixture');
        }
        const existing = await hoopLegacyGameFacts.get([
          validated.command.universeId,
          validated.facts.fixtureId,
        ]);
        if (existing !== undefined) {
          parseGameFactRecord(existing);
          throw new SaveConflictError(
            `Hoop Legacy fixture ${validated.facts.fixtureId} already has stored game facts`,
          );
        }
        assertSeasonUniverseTransition(
          current,
          validated.universe,
          validated.development?.outcome ?? null,
        );
        const currentSeason = await getParsedRecord(
          hoopLegacySeasons,
          validated.command.universeId,
          parseSeasonRecord,
        );
        if (
          currentSeason === null ||
          currentSeason.checkpoint.pendingDecision === null ||
          !canonicalEquals(currentSeason.checkpoint.pendingDecision, validated.decision)
        ) {
          throw new SaveConflictError('Hoop Legacy choice does not match the pending decision');
        }
        const queuedDevelopment = currentSeason.checkpoint.pendingDevelopment ?? null;
        if (validated.development != null) {
          if (
            queuedDevelopment === null ||
            !canonicalEquals(queuedDevelopment, validated.development.offer)
          ) {
            throw new SaveConflictError('Hoop Legacy skill choice does not match the queued offer');
          }
        }
        if (
          validated.development == null &&
          validated.checkpoint.pendingDevelopment != null &&
          canonicalEquals(validated.checkpoint.pendingDevelopment, queuedDevelopment)
        ) {
          throw new SaveConflictError('Hoop Legacy choice kept a resolved skill offer');
        }
        assertChoiceCheckpointTransition({
          current: currentSeason,
          next: validated.checkpoint,
          regular: true,
        });
        assertFactHealthRows([validated.facts]);
        assertHealthFold({
          current: currentSeason.checkpoint.health ?? {},
          facts: [validated.facts],
          next: validated.checkpoint.health ?? {},
        });
        const receipt = hoopLegacyPregameChoiceReceiptSchema.parse({
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          decisionId: validated.decision.decisionId,
          phase: 'regular-season',
          fixtureId: validated.facts.fixtureId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + 1,
          approach: validated.command.approach,
          playerId: validated.applied.playerId,
          franchiseId: validated.decision.franchiseId,
          applied: validated.applied,
          development: validated.development?.outcome ?? null,
          committedAtIso: validated.command.committedAtIso,
        });
        const seasonRow = storedSeasonRecord(validated.command.universeId, validated.checkpoint);
        return {
          receipt,
          write: async () => {
            await hoopLegacyGameFacts.put(
              storedGameFactRecord(validated.command.universeId, validated.facts),
            );
            await hoopLegacySeasons.put(seasonRow);
          },
        };
      },
    });
  }

  async commitPlayoffPregameChoice(
    input: HoopLegacyPlayoffPregameChoiceCommitInput,
  ): Promise<HoopLegacyPregameChoiceCommitResult> {
    const validated = hoopLegacyPlayoffPregameChoiceCommitInputSchema.parse(input);
    const { hoopLegacyUniverses, hoopLegacyPlayoffGames, hoopLegacyCommands, hoopLegacySeasons } =
      this.db;
    return commitHoopLegacyCommand(this.db, {
      tables: [hoopLegacyUniverses, hoopLegacyPlayoffGames, hoopLegacyCommands, hoopLegacySeasons],
      command: validated.command,
      universe: validated.universe,
      kind: 'pregame-choice',
      conflictMessage: `Hoop Legacy command ${validated.command.commandId} was reused with a different pregame choice`,
      ...digestCommandMatch(validated),
      stale: expectedRevisionStale('playoff choice'),
      prepare: async (current) => {
        if (
          validated.facts.seasonKey !== current.seasonKey ||
          validated.facts.gameId !== validated.decision.fixtureId ||
          validated.facts.round !== validated.decision.round ||
          validated.facts.seriesSlot !== validated.decision.seriesSlot ||
          validated.facts.gameOrdinal !== validated.decision.gameOrdinal
        ) {
          throw corruptSave('Hoop Legacy playoff choice facts do not match the decision');
        }
        const existing = await hoopLegacyPlayoffGames.get([
          validated.command.universeId,
          validated.facts.gameId,
        ]);
        if (existing !== undefined) {
          parsePlayoffGameRecord(existing);
          throw new SaveConflictError(
            `Hoop Legacy playoff game ${validated.facts.gameId} is already stored`,
          );
        }
        assertSeasonUniverseTransition(current, validated.universe);
        const currentSeason = await getParsedRecord(
          hoopLegacySeasons,
          validated.command.universeId,
          parseSeasonRecord,
        );
        if (
          currentSeason === null ||
          currentSeason.checkpoint.pendingDecision === null ||
          !canonicalEquals(currentSeason.checkpoint.pendingDecision, validated.decision)
        ) {
          throw new SaveConflictError('Hoop Legacy choice does not match the pending decision');
        }
        if (
          validated.checkpoint.playoffGamesPlayed !==
          currentSeason.checkpoint.playoffGamesPlayed + 1
        ) {
          throw new SaveConflictError('Hoop Legacy playoff choice must add one game');
        }
        assertChoiceCheckpointTransition({
          current: currentSeason,
          next: validated.checkpoint,
          regular: false,
        });
        assertFactHealthRows([validated.facts]);
        assertHealthFold({
          current: currentSeason.checkpoint.health ?? {},
          facts: [validated.facts],
          next: validated.checkpoint.health ?? {},
        });
        const receipt = hoopLegacyPregameChoiceReceiptSchema.parse({
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          decisionId: validated.decision.decisionId,
          phase: 'postseason',
          fixtureId: validated.facts.gameId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + 1,
          approach: validated.command.approach,
          playerId: validated.applied.playerId,
          franchiseId: validated.decision.franchiseId,
          applied: validated.applied,
          committedAtIso: validated.command.committedAtIso,
        });
        const seasonRow = storedSeasonRecord(validated.command.universeId, validated.checkpoint);
        return {
          receipt,
          write: async () => {
            await hoopLegacyPlayoffGames.put(
              storedPlayoffGameRecord(validated.command.universeId, validated.facts),
            );
            await hoopLegacySeasons.put(seasonRow);
          },
        };
      },
    });
  }

  async commitPlayoffBatch(
    input: HoopLegacyPlayoffBatchCommitInput,
  ): Promise<HoopLegacyPlayoffBatchCommitResult> {
    const validated = hoopLegacyPlayoffBatchCommitInputSchema.parse(input);
    const {
      hoopLegacyUniverses,
      hoopLegacyPlayoffGames,
      hoopLegacyCommands,
      hoopLegacySeasons,
      hoopLegacySeasonSummaries,
    } = this.db;
    return commitHoopLegacyCommand(this.db, {
      tables: [
        hoopLegacyUniverses,
        hoopLegacyPlayoffGames,
        hoopLegacyCommands,
        hoopLegacySeasons,
        hoopLegacySeasonSummaries,
      ],
      command: validated.command,
      universe: validated.universe,
      kind: 'playoff-batch',
      conflictMessage: `Hoop Legacy command ${validated.command.commandId} was reused with a different playoff batch`,
      ...digestCommandMatch(validated),
      stale: expectedRevisionStale('playoff batch'),
      prepare: async (current) => {
        if (current.nextFixtureIndex !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
          throw new SaveConflictError('Hoop Legacy regular season is not complete');
        }
        assertSeasonUniverseTransition(current, validated.universe);
        const currentSeason = await getParsedRecord(
          hoopLegacySeasons,
          validated.command.universeId,
          parseSeasonRecord,
        );
        const currentCheckpoint = currentSeason?.checkpoint ?? null;
        const beforePlayoffGames = currentCheckpoint?.playoffGamesPlayed ?? 0;
        if (beforePlayoffGames !== validated.command.expectedPlayoffGames) {
          throw new SaveStaleError(
            `Hoop Legacy playoff batch expected ${String(validated.command.expectedPlayoffGames)} games but found ${String(beforePlayoffGames)}`,
            {
              expected: validated.command.expectedPlayoffGames,
              actual: beforePlayoffGames,
            },
          );
        }
        if (currentCheckpoint !== null && currentCheckpoint.pendingDecision !== null) {
          throw new SaveConflictError('Hoop Legacy postseason still has a pending decision');
        }
        assertSeasonCheckpointTransition({
          current: currentSeason,
          next: validated.checkpoint,
          allowInitial: true,
          allowPlayoffProgress: true,
        });
        assertFactHealthRows(validated.facts);
        assertHealthFold({
          current: currentCheckpoint?.health ?? {},
          facts: validated.facts,
          next: validated.checkpoint.health ?? {},
        });
        const seen = new Set<string>();
        for (const fact of validated.facts) {
          if (seen.has(fact.gameId)) {
            throw new SaveConflictError(`Hoop Legacy playoff game ${fact.gameId} is repeated`);
          }
          seen.add(fact.gameId);
          const existing = await hoopLegacyPlayoffGames.get([
            validated.command.universeId,
            fact.gameId,
          ]);
          if (existing !== undefined) {
            parsePlayoffGameRecord(existing);
            throw new SaveConflictError(
              `Hoop Legacy playoff game ${fact.gameId} is already stored`,
            );
          }
        }
        if (validated.summary !== null) {
          const existingSummary = await getParsedRecord(
            hoopLegacySeasonSummaries,
            [validated.command.universeId, validated.summary.seasonKey],
            parseSeasonSummaryRecord,
          );
          if (
            existingSummary !== null &&
            !canonicalEquals(existingSummary.summary, validated.summary)
          ) {
            throw new SaveConflictError('Hoop Legacy season summary already exists');
          }
        }
        const receipt = hoopLegacyPlayoffBatchReceiptSchema.parse({
          commandId: validated.command.commandId,
          universeId: validated.command.universeId,
          revisionBefore: current.revision,
          revisionAfter: current.revision + 1,
          playoffGamesBefore: beforePlayoffGames,
          playoffGamesAfter: validated.checkpoint.playoffGamesPlayed,
          gameIds: validated.facts.map((fact) => fact.gameId),
          pendingDecisionId: validated.checkpoint.pendingDecision?.decisionId ?? null,
          championFranchiseId: validated.checkpoint.championFranchiseId,
          summaryId: validated.checkpoint.summaryId,
          stage: validated.checkpoint.stage,
          committedAtIso: validated.command.committedAtIso,
        });
        const seasonRow = storedSeasonRecord(validated.command.universeId, validated.checkpoint);
        return {
          receipt,
          write: async () => {
            await hoopLegacyPlayoffGames.bulkPut(
              validated.facts.map((facts) =>
                storedPlayoffGameRecord(validated.command.universeId, facts),
              ),
            );
            if (validated.summary !== null) {
              await hoopLegacySeasonSummaries.put(
                storedSummaryRecord(validated.command.universeId, validated.summary),
              );
            }
            await hoopLegacySeasons.put(seasonRow);
          },
        };
      },
    });
  }

  async commitOffseason(
    input: HoopLegacyOffseasonCommitInput,
  ): Promise<HoopLegacyOffseasonCommitResult> {
    const validated = hoopLegacyOffseasonCommitInputSchema.parse(input);
    const { command, universe, checkpoint, edition } = validated;
    const {
      hoopLegacyUniverses,
      hoopLegacyCommands,
      hoopLegacySeasons,
      hoopLegacySeasonSummaries,
      hoopLegacySeasonEditions,
      hoopLegacyGameFacts,
    } = this.db;
    return commitHoopLegacyCommand(this.db, {
      tables: [
        hoopLegacyUniverses,
        hoopLegacyCommands,
        hoopLegacySeasons,
        hoopLegacySeasonSummaries,
        hoopLegacySeasonEditions,
        hoopLegacyGameFacts,
      ],
      command,
      universe,
      kind: 'offseason',
      conflictMessage: `Hoop Legacy command ${command.commandId} was reused with a different offseason request`,
      stale: expectedRevisionStale('offseason'),
      prepare: async (current) => {
        if (current.seasonKey !== command.expectedSeasonKey) {
          throw new SaveConflictError(
            `Hoop Legacy offseason expected season ${command.expectedSeasonKey} but found ${current.seasonKey}`,
          );
        }
        if (edition.seasonNumber !== (current.seasonNumber ?? 1)) {
          throw new SaveConflictError('Hoop Legacy offseason edition is out of season order');
        }
        const currentSeasonRow = await getParsedRecord(
          hoopLegacySeasons,
          command.universeId,
          parseSeasonRecord,
        );
        if (currentSeasonRow === null || currentSeasonRow.checkpoint.stage !== 'complete') {
          throw new SaveConflictError('Hoop Legacy season must be complete before the offseason');
        }
        const summaryRow = await getParsedRecord(
          hoopLegacySeasonSummaries,
          [command.universeId, command.expectedSeasonKey],
          parseSeasonSummaryRecord,
        );
        if (summaryRow === null || summaryRow.summary.summaryId !== edition.summaryId) {
          throw new SaveConflictError(
            'Hoop Legacy offseason is missing the completed season recap',
          );
        }
        if (
          edition.championFranchiseId !== summaryRow.summary.championFranchiseId ||
          edition.runnerUpFranchiseId !== summaryRow.summary.runnerUpFranchiseId
        ) {
          throw new SaveConflictError('Hoop Legacy offseason edition disagrees with the recap');
        }
        const existingEdition = await getParsedRecord(
          hoopLegacySeasonEditions,
          [command.universeId, command.expectedSeasonKey],
          parseSeasonEditionRecord,
        );
        if (existingEdition !== null) {
          throw new SaveConflictError('Hoop Legacy season edition already exists');
        }
        for (const fixture of universe.fixtures) {
          const existingFact = await hoopLegacyGameFacts.get([
            command.universeId,
            fixture.fixtureId,
          ]);
          if (existingFact !== undefined) {
            parseGameFactRecord(existingFact);
            throw new SaveConflictError(
              `Hoop Legacy fixture ${fixture.fixtureId} already has stored game facts`,
            );
          }
        }
        const receipt = hoopLegacyOffseasonReceiptSchema.parse({
          commandId: command.commandId,
          universeId: command.universeId,
          revisionBefore: current.revision,
          revisionAfter: universe.revision,
          completedSeasonKey: edition.seasonKey,
          nextSeasonKey: edition.nextSeasonKey,
          editionId: edition.editionId,
          summaryId: edition.summaryId,
          championFranchiseId: edition.championFranchiseId,
          careerOutcome:
            universe.career === null || universe.career === undefined
              ? null
              : universe.career.status === 'retired'
                ? 'retired'
                : universe.career.status === 'active'
                  ? 'active'
                  : 'free-agent',
          movedPlayerIds: edition.moves.map((move) => move.playerId),
          retiredPlayerIds: edition.retirements.map((retirement) => retirement.playerId),
          rookiePlayerIds: edition.rookies.map((rookie) => rookie.playerId),
          committedAtIso: command.committedAtIso,
        });
        const editionRow = storedEditionRecord(command.universeId, edition);
        const seasonRow = storedSeasonRecord(command.universeId, checkpoint);
        return {
          receipt,
          write: async () => {
            await hoopLegacySeasonEditions.put(editionRow);
          },
          writeAfterUniverse: async () => {
            await hoopLegacySeasons.put(seasonRow);
          },
        };
      },
    });
  }

  async getOffseasonCommand(commandId: string): Promise<HoopLegacyOffseasonCommandLookup | null> {
    const row = await storedCommandForGroup(this.db.hoopLegacyCommands, commandId, 'offseason');
    return row === null ? null : hoopLegacyOffseasonCommandLookupOf(row);
  }

  async listPlayoffGames(
    universeId: string,
    seasonKey?: string,
  ): Promise<HoopLegacyPlayoffGameFacts[]> {
    const key = idSchema.parse(universeId);
    const season = seasonKey === undefined ? null : seasonKeySchema.parse(seasonKey);
    const rows = await this.db.hoopLegacyPlayoffGames.where('universeId').equals(key).toArray();
    return rows
      .map((raw) => parsePlayoffGameRecord(raw).facts)
      .filter((facts) => season === null || facts.seasonKey === season)
      .sort(
        (left, right) =>
          left.round - right.round ||
          left.seriesSlot - right.seriesSlot ||
          left.gameOrdinal - right.gameOrdinal,
      );
  }

  async getSeasonSummary(
    universeId: string,
    seasonKey: string,
  ): Promise<HoopLegacySeasonSummary | null> {
    const key = idSchema.parse(universeId);
    const season = seasonKeySchema.parse(seasonKey);
    const row = await getParsedRecord(
      this.db.hoopLegacySeasonSummaries,
      [key, season],
      parseSeasonSummaryRecord,
    );
    if (row === null) return null;
    return hoopLegacySeasonSummarySchema.parse(row.summary);
  }

  async getGameFacts(universeId: string, fixtureId: string): Promise<HoopLegacyGameFacts | null> {
    const key = idSchema.parse(universeId);
    const fixtureKey = idSchema.parse(fixtureId);
    const universe = await this.open(key);
    if (universe === null) return null;
    const row = await getParsedRecord(
      this.db.hoopLegacyGameFacts,
      [key, fixtureKey],
      parseGameFactRecord,
    );
    if (row === null) return null;
    if (row.facts.seasonKey === universe.seasonKey) {
      verifyFactsMatchSchedule(universe, row.facts);
    }
    return row.facts;
  }

  async listGameFacts(
    universeId: string,
    offset = 0,
    limit = 50,
    seasonKey?: string,
  ): Promise<HoopLegacyGameFacts[]> {
    const key = idSchema.parse(universeId);
    if (!Number.isInteger(offset) || offset < 0 || offset > HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
      throw new RangeError('Hoop Legacy game fact offset must be a nonnegative schedule index');
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_GAME_FACT_PAGE_SIZE) {
      throw new RangeError(
        `Hoop Legacy game fact page size must be between 1 and ${String(MAX_GAME_FACT_PAGE_SIZE)}`,
      );
    }
    const universe = await this.open(key);
    if (universe === null) return [];
    const season = seasonKey === undefined ? universe.seasonKey : seasonKeySchema.parse(seasonKey);
    const end = offset + limit - 1;
    const rows = await this.db.hoopLegacyGameFacts
      .where('[universeId+seasonKey+scheduleOrder]')
      .between([key, season, offset], [key, season, end], true, true)
      .toArray();
    return rows.map((raw) => {
      const row = parseGameFactRecord(raw);
      if (row.facts.seasonKey === universe.seasonKey) {
        verifyFactsMatchSchedule(universe, row.facts);
      }
      return row.facts;
    });
  }

  /**
   * Reads the committed boxes of the saved season that credit one player.
   *
   * A season records the controlled athlete's roster moves with the completed
   * edition, so an in-progress season keeps no stint row to narrow the schedule
   * by. This read instead takes one indexed range over the fixtures already
   * committed this season and keeps the boxes that name the player, so a line
   * that spans two franchises inside one season still reads every game while the
   * work stays inside the saved season rather than scanning career history.
   *
   * The player check runs on the raw row before the full record parse, so a
   * season where most boxes belong to other players pays for the range read and
   * a cheap filter rather than 1,230 schema validations.
   */
  async listGameFactsForPlayer(
    universeId: string,
    playerId: string,
    seasonKey?: string,
  ): Promise<HoopLegacyGameFacts[]> {
    const key = idSchema.parse(universeId);
    const player = playerIdSchema.parse(playerId);
    const universe = await this.open(key);
    if (universe === null) return [];
    const season = seasonKey === undefined ? universe.seasonKey : seasonKeySchema.parse(seasonKey);
    if (season !== universe.seasonKey) {
      throw new RangeError('Hoop Legacy player game facts are limited to the saved season');
    }
    return listPlayerSeasonGameFacts(this.db, universe, player);
  }

  async readPlayerSeasonFacts(
    universeId: string,
    playerId: string,
  ): Promise<{
    readonly universe: HoopLegacyUniverse;
    readonly regularSeasonGames: HoopLegacyGameFacts[];
    readonly playoffGames: HoopLegacyPlayoffGameFacts[];
  } | null> {
    const key = idSchema.parse(universeId);
    const player = playerIdSchema.parse(playerId);
    // One read transaction pins the season identity and its committed cursor to
    // the facts it returns, so a rollover from another tab cannot split them.
    return this.db.transaction(
      'r',
      [this.db.hoopLegacyUniverses, this.db.hoopLegacyGameFacts, this.db.hoopLegacyPlayoffGames],
      async (): Promise<{
        readonly universe: HoopLegacyUniverse;
        readonly regularSeasonGames: HoopLegacyGameFacts[];
        readonly playoffGames: HoopLegacyPlayoffGameFacts[];
      } | null> => {
        const universe = await this.open(key);
        if (universe === null) return null;
        const [regularSeasonGames, playoffGames] = await Promise.all([
          listPlayerSeasonGameFacts(this.db, universe, player),
          this.listPlayoffGames(key, universe.seasonKey),
        ]);
        return { universe, regularSeasonGames, playoffGames };
      },
    );
  }

  async getSeasonEdition(
    universeId: string,
    seasonKey: string,
  ): Promise<HoopLegacySeasonEdition | null> {
    const key = idSchema.parse(universeId);
    const season = seasonKeySchema.parse(seasonKey);
    const row = await getParsedRecord(
      this.db.hoopLegacySeasonEditions,
      [key, season],
      parseSeasonEditionRecord,
    );
    return row?.edition ?? null;
  }

  async listSeasonEditions(
    universeId: string,
    offset = 0,
    limit = 20,
  ): Promise<HoopLegacySeasonEdition[]> {
    const key = idSchema.parse(universeId);
    if (!Number.isInteger(offset) || offset < 0) {
      throw new RangeError('Hoop Legacy season edition offset must be nonnegative');
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new RangeError('Hoop Legacy season edition page size must be between 1 and 50');
    }
    const rows = await this.db.hoopLegacySeasonEditions.where('universeId').equals(key).toArray();
    return rows
      .map((raw) => parseSeasonEditionRecord(raw).edition)
      .sort((left, right) => (left.seasonKey < right.seasonKey ? -1 : 1))
      .slice(offset, offset + limit);
  }
}

export function createHoopLegacyUniverseRepository(
  db: HoopRushDatabase,
): DexieHoopLegacyUniverseRepository {
  return new DexieHoopLegacyUniverseRepository(db);
}
