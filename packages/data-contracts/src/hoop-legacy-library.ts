import { z } from 'zod';
import { HOOP_LEGACY_SAVE_SCHEMA_VERSION } from './hoop-legacy-versions.ts';
import { HOOP_LEGACY_SEASON_FIXTURE_COUNT } from './hoop-legacy-constants.ts';
import {
  hoopLegacyCapBreakerSpendReceiptSchema,
  hoopLegacyCareerStatusSchema,
  hoopLegacyDraftFactsSchema,
  hoopLegacyEarnedCapBreakerReceiptSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  hoopLegacyFreeAgentSigningReceiptSchema,
  hoopLegacyGameFactsSchema,
  hoopLegacyPlaystyleReceiptSchema,
  hoopLegacyPositionAssignmentCommandSchema,
  hoopLegacyPositionAssignmentReceiptSchema,
  hoopLegacyRotationAuditionCommandSchema,
  hoopLegacyRotationAuditionReceiptSchema,
  hoopLegacyStartCareerCommandSchema,
  hoopLegacyStartCareerReceiptSchema,
  hoopLegacyUndraftedDeclineCommandSchema,
  hoopLegacyUndraftedDeclineReceiptSchema,
  hoopLegacyUndraftedSigningCommandSchema,
  hoopLegacyUnsignedRecoveryReceiptSchema,
  hoopLegacyUndraftedSigningReceiptSchema,
  hoopLegacyUniverseSchema,
} from './hoop-legacy.ts';
import {
  hoopLegacyCapBreakerSpendCommandSchema,
  hoopLegacyEarnedCapBreakerCommandSchema,
} from './hoop-legacy-cap-breaker.ts';
import { hoopLegacyFreeAgentSigningCommandSchema } from './hoop-legacy-free-agency.ts';
import { hoopLegacyPlaystyleCommandSchema } from './hoop-legacy-playstyle.ts';
import { hoopLegacyUnsignedRecoveryCommandSchema } from './hoop-legacy-recovery.ts';
import {
  hoopLegacyCommitDigest,
  hoopLegacyCommitDigestSchema,
  hoopLegacyPlayoffBatchCommandSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffBatchReceiptSchema,
  hoopLegacyPlayoffGameFactsSchema,
  hoopLegacyPregameChoiceCommandSchema,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceReceiptSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
  hoopLegacySeasonBatchCommandSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonBatchReceiptSchema,
  hoopLegacySeasonCheckpointSchema,
  hoopLegacySeasonSummarySchema,
} from './hoop-legacy-season.ts';
import {
  hoopLegacyOffseasonCommandSchema,
  hoopLegacyOffseasonReceiptSchema,
  hoopLegacySeasonEditionSchema,
} from './hoop-legacy-league.ts';
import { commandIdSchema, eraIdSchema, idSchema, seasonKeySchema } from './ids.ts';
import { portraitIdSchema, type PortraitId } from './portraits.ts';

/** A universe name is a local label, not an identity; names may repeat. */
export const HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH = 64;
export const hoopLegacyUniverseNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH);
export type HoopLegacyUniverseName = z.infer<typeof hoopLegacyUniverseNameSchema>;

/**
 * The portable backup envelope. Bumping the format version means a bundle
 * cannot be restored by this build. `saveSchemaVersion` pins the current save
 * format independently of the envelope so both have to match.
 */
export const HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT = 'hoop-rush-hoop-legacy-universe' as const;
export const HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION = 1;

/** Upper bound for one import/export JSON document with room for ten seasons. */
export const HOOP_LEGACY_UNIVERSE_BUNDLE_MAX_BYTES = 160 * 1024 * 1024;

export const hoopLegacyUniverseLibraryMetadataSchema = z
  .object({
    universeId: idSchema,
    name: hoopLegacyUniverseNameSchema,
    archived: z.boolean(),
    updatedAtIso: z.iso.datetime(),
  })
  .strict();
export type HoopLegacyUniverseLibraryMetadata = z.infer<
  typeof hoopLegacyUniverseLibraryMetadataSchema
>;

/** Lightweight row for a universe picker; never includes the pinned roster. */
export const hoopLegacyUniverseLibraryEntrySchema = z
  .object({
    universeId: idSchema,
    name: hoopLegacyUniverseNameSchema,
    archived: z.boolean(),
    createdAtIso: z.iso.datetime(),
    updatedAtIso: z.iso.datetime(),
    universeKind: z.enum(['standard', 'custom']),
    startingEraId: eraIdSchema.nullable(),
    seasonKey: seasonKeySchema,
    seasonNumber: z.number().int().min(1),
    careerStatus: hoopLegacyCareerStatusSchema.nullable(),
    revision: z.number().int().nonnegative(),
    nextFixtureIndex: z.number().int().min(0).max(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
  })
  .strict();
export type HoopLegacyUniverseLibraryEntry = z.infer<typeof hoopLegacyUniverseLibraryEntrySchema>;

/**
 * Saves written by the shipped V1 career use save envelopes 1–4. Only the
 * universe record's own envelope decides whether a save is an earlier V1 save;
 * a current envelope with an older child row is mixed damage, and an unknown
 * newer envelope is not an earlier save either.
 */
export function isHoopLegacyEarlierSaveSchemaVersion(version: number): boolean {
  return Number.isInteger(version) && version >= 1 && version < HOOP_LEGACY_SAVE_SCHEMA_VERSION;
}

/**
 * A stored universe whose save envelope is an earlier V1 version. The original
 * records stay untouched until the player deletes that save, so the library
 * carries its stable key, a display label, and nothing read from the old
 * gameplay payload. The label comes from the separate library metadata name
 * when that narrow field validates, otherwise it falls back to the saved id.
 */
export const hoopLegacyUnavailableUniverseLibraryEntrySchema = z
  .object({
    universeId: idSchema,
    unavailable: z.literal(true),
    label: z.string().min(1).max(HOOP_LEGACY_UNIVERSE_NAME_MAX_LENGTH),
  })
  .strict();
export type HoopLegacyUnavailableUniverseLibraryEntry = z.infer<
  typeof hoopLegacyUnavailableUniverseLibraryEntrySchema
>;

export type HoopLegacyUniverseLibraryItem =
  HoopLegacyUniverseLibraryEntry | HoopLegacyUnavailableUniverseLibraryEntry;

export function isHoopLegacyUnavailableUniverseLibraryEntry(
  item: HoopLegacyUniverseLibraryItem,
): item is HoopLegacyUnavailableUniverseLibraryEntry {
  return 'unavailable' in item;
}

const hoopLegacyBundleCommandIdentity = {
  commandId: commandIdSchema,
  universeId: idSchema,
};

export const hoopLegacyFixtureBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('fixture'),
    input: hoopLegacyFixtureCommitInputSchema,
    receipt: hoopLegacyFixtureCommitReceiptSchema,
  })
  .strict();

export const hoopLegacyStartCareerBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('start-career'),
    input: hoopLegacyStartCareerCommandSchema,
    receipt: hoopLegacyStartCareerReceiptSchema,
  })
  .strict();

export const hoopLegacyUndraftedSigningBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('undrafted-signing'),
    input: hoopLegacyUndraftedSigningCommandSchema,
    receipt: hoopLegacyUndraftedSigningReceiptSchema,
  })
  .strict();

export const hoopLegacyUndraftedDeclineBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('undrafted-decline'),
    input: hoopLegacyUndraftedDeclineCommandSchema,
    receipt: hoopLegacyUndraftedDeclineReceiptSchema,
  })
  .strict();

export const hoopLegacyFreeAgentSigningBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('free-agent-signing'),
    input: hoopLegacyFreeAgentSigningCommandSchema,
    receipt: hoopLegacyFreeAgentSigningReceiptSchema,
  })
  .strict();

export const hoopLegacyRotationAuditionBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('rotation-audition'),
    input: hoopLegacyRotationAuditionCommandSchema,
    receipt: hoopLegacyRotationAuditionReceiptSchema,
  })
  .strict();

export const hoopLegacyPositionAssignmentBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('position-assignment'),
    input: hoopLegacyPositionAssignmentCommandSchema,
    receipt: hoopLegacyPositionAssignmentReceiptSchema,
  })
  .strict();

export const hoopLegacyEarnedCapBreakerBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('earned-cap-breaker'),
    input: hoopLegacyEarnedCapBreakerCommandSchema,
    receipt: hoopLegacyEarnedCapBreakerReceiptSchema,
  })
  .strict();

export const hoopLegacyCapBreakerSpendBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('cap-breaker-spend'),
    input: hoopLegacyCapBreakerSpendCommandSchema,
    receipt: hoopLegacyCapBreakerSpendReceiptSchema,
  })
  .strict();

export const hoopLegacyPlaystyleBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('playstyle'),
    input: hoopLegacyPlaystyleCommandSchema,
    receipt: hoopLegacyPlaystyleReceiptSchema,
  })
  .strict();

export const hoopLegacyUnsignedRecoveryBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('unsigned-recovery'),
    input: hoopLegacyUnsignedRecoveryCommandSchema,
    receipt: hoopLegacyUnsignedRecoveryReceiptSchema,
  })
  .strict();

export const hoopLegacySeasonBatchBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('season-batch'),
    input: hoopLegacySeasonBatchCommandSchema,
    payloadDigest: hoopLegacyCommitDigestSchema,
    receipt: hoopLegacySeasonBatchReceiptSchema,
  })
  .strict();

export const hoopLegacyPregameChoiceBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('pregame-choice'),
    input: hoopLegacyPregameChoiceCommandSchema,
    payloadDigest: hoopLegacyCommitDigestSchema,
    receipt: hoopLegacyPregameChoiceReceiptSchema,
  })
  .strict();

export const hoopLegacyPlayoffBatchBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('playoff-batch'),
    input: hoopLegacyPlayoffBatchCommandSchema,
    payloadDigest: hoopLegacyCommitDigestSchema,
    receipt: hoopLegacyPlayoffBatchReceiptSchema,
  })
  .strict();

export const hoopLegacyOffseasonBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('offseason'),
    input: hoopLegacyOffseasonCommandSchema,
    receipt: hoopLegacyOffseasonReceiptSchema,
  })
  .strict();

const hoopLegacySeasonBatchLegacyBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('season-batch'),
    input: hoopLegacySeasonBatchCommitInputSchema,
    receipt: hoopLegacySeasonBatchReceiptSchema,
  })
  .strict();

const hoopLegacyPregameChoiceLegacyBundleInputSchema = z.union([
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
]);

const hoopLegacyPregameChoiceLegacyBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('pregame-choice'),
    input: hoopLegacyPregameChoiceLegacyBundleInputSchema,
    receipt: hoopLegacyPregameChoiceReceiptSchema,
  })
  .strict();

const hoopLegacyPlayoffBatchLegacyBundleCommandSchema = z
  .object({
    ...hoopLegacyBundleCommandIdentity,
    kind: z.literal('playoff-batch'),
    input: hoopLegacyPlayoffBatchCommitInputSchema,
    receipt: hoopLegacyPlayoffBatchReceiptSchema,
  })
  .strict();

const hoopLegacyBundleCommandCompactSchema = z.discriminatedUnion('kind', [
  hoopLegacyFixtureBundleCommandSchema,
  hoopLegacyStartCareerBundleCommandSchema,
  hoopLegacyUndraftedSigningBundleCommandSchema,
  hoopLegacyUndraftedDeclineBundleCommandSchema,
  hoopLegacyFreeAgentSigningBundleCommandSchema,
  hoopLegacyRotationAuditionBundleCommandSchema,
  hoopLegacyPositionAssignmentBundleCommandSchema,
  hoopLegacyEarnedCapBreakerBundleCommandSchema,
  hoopLegacyCapBreakerSpendBundleCommandSchema,
  hoopLegacyPlaystyleBundleCommandSchema,
  hoopLegacyUnsignedRecoveryBundleCommandSchema,
  hoopLegacySeasonBatchBundleCommandSchema,
  hoopLegacyPregameChoiceBundleCommandSchema,
  hoopLegacyPlayoffBatchBundleCommandSchema,
  hoopLegacyOffseasonBundleCommandSchema,
]);

/** Bundles written before the compact command log carry the full commit input. */
const hoopLegacyBundleCommandLegacySchema = z
  .discriminatedUnion('kind', [
    hoopLegacySeasonBatchLegacyBundleCommandSchema,
    hoopLegacyPregameChoiceLegacyBundleCommandSchema,
    hoopLegacyPlayoffBatchLegacyBundleCommandSchema,
  ])
  .transform((row) => {
    switch (row.kind) {
      case 'season-batch':
        return {
          commandId: row.commandId,
          universeId: row.universeId,
          kind: row.kind,
          input: row.input.command,
          payloadDigest: hoopLegacyCommitDigest(row.input),
          receipt: row.receipt,
        };
      case 'pregame-choice':
        return {
          commandId: row.commandId,
          universeId: row.universeId,
          kind: row.kind,
          input: row.input.command,
          payloadDigest: hoopLegacyCommitDigest(row.input),
          receipt: row.receipt,
        };
      case 'playoff-batch':
        return {
          commandId: row.commandId,
          universeId: row.universeId,
          kind: row.kind,
          input: row.input.command,
          payloadDigest: hoopLegacyCommitDigest(row.input),
          receipt: row.receipt,
        };
    }
  });

export const hoopLegacyBundleCommandSchema = z
  .union([hoopLegacyBundleCommandCompactSchema, hoopLegacyBundleCommandLegacySchema])
  .superRefine((row, context) => {
    if (
      row.input.commandId !== row.commandId ||
      row.input.universeId !== row.universeId ||
      row.receipt.commandId !== row.commandId ||
      row.receipt.universeId !== row.universeId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['commandId'],
        message: 'the bundle command differs from its stored receipt identity',
      });
    }
    if (
      row.kind === 'fixture' &&
      (row.receipt.fixtureId !== row.input.facts.fixtureId ||
        row.receipt.scheduleOrder !== row.input.facts.scheduleOrder)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['receipt'],
        message: 'the bundle fixture receipt differs from its facts',
      });
    }
  });
export type HoopLegacyBundleCommand = z.infer<typeof hoopLegacyBundleCommandSchema>;

/** Every portrait id a draft class or setup provenance points at, sorted and unique. */
export function hoopLegacyPortraitIdsForDrafts(
  drafts: readonly {
    readonly prospects: readonly { readonly portraitId?: PortraitId | undefined }[];
    readonly setup?: { readonly buildProvenance: { readonly portraitId: PortraitId | null } };
  }[],
): PortraitId[] {
  const ids = new Set<PortraitId>();
  for (const draft of drafts) {
    for (const prospect of draft.prospects) {
      if (prospect.portraitId !== undefined) ids.add(prospect.portraitId);
    }
    const provenance = draft.setup?.buildProvenance.portraitId;
    if (provenance !== undefined && provenance !== null) ids.add(provenance);
  }
  return [...ids].sort();
}

/** Default picker label for a save written before the library store existed. */
export function defaultHoopLegacyUniverseName(universe: {
  readonly seasonKey: string;
  readonly pinnedRoster: { readonly source: { readonly startingEraId?: string | undefined } };
}): HoopLegacyUniverseName {
  const era = universe.pinnedRoster.source.startingEraId;
  return hoopLegacyUniverseNameSchema.parse(
    era === undefined ? `Hoop Legacy ${universe.seasonKey}` : `${era} ${universe.seasonKey}`,
  );
}

function samePortraitIds(left: readonly PortraitId[], right: readonly PortraitId[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export const hoopLegacyUniverseBundleSchema = z
  .object({
    format: z.literal(HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT),
    formatVersion: z.literal(HOOP_LEGACY_UNIVERSE_BUNDLE_FORMAT_VERSION),
    saveSchemaVersion: z.literal(HOOP_LEGACY_SAVE_SCHEMA_VERSION),
    exportedAtIso: z.iso.datetime(),
    name: hoopLegacyUniverseNameSchema,
    universe: hoopLegacyUniverseSchema,
    season: hoopLegacySeasonCheckpointSchema.nullable(),
    drafts: z.array(hoopLegacyDraftFactsSchema),
    gameFacts: z.array(hoopLegacyGameFactsSchema),
    playoffGames: z.array(hoopLegacyPlayoffGameFactsSchema),
    seasonSummaries: z.array(hoopLegacySeasonSummarySchema),
    seasonEditions: z.array(hoopLegacySeasonEditionSchema),
    commands: z.array(hoopLegacyBundleCommandSchema),
    /**
     * Portrait ids only. Portraits are permanent, shipped, content-addressed
     * library entries; embedding image bytes would multiply the bundle size.
     */
    portraits: z
      .object({
        ids: z.array(portraitIdSchema),
      })
      .strict(),
  })
  .strict()
  .superRefine((bundle, context) => {
    const universe = bundle.universe;
    const universeId = universe.universeId;
    const currentSeason = universe.seasonKey;
    const seasonNumber = universe.seasonNumber ?? 1;
    const issue = (path: (string | number)[], message: string): void => {
      context.addIssue({ code: 'custom', path, message });
    };
    const foreign = (records: readonly { readonly universeId: string }[], path: string): void => {
      for (const [index, record] of records.entries()) {
        if (record.universeId !== universeId) {
          issue(
            [path, index, 'universeId'],
            `record belongs to another universe ${record.universeId}`,
          );
        }
      }
    };

    foreign(bundle.seasonSummaries, 'seasonSummaries');
    foreign(bundle.seasonEditions, 'seasonEditions');
    foreign(bundle.commands, 'commands');

    const franchiseIds = new Set<string>(
      universe.pinnedRoster.franchises.map((franchise) => franchise.franchiseId),
    );
    const fixturesById = new Map(
      universe.fixtures.map((fixture) => [fixture.fixtureId, fixture] as const),
    );
    const fixturesByOrder = new Map(
      universe.fixtures.map((fixture) => [fixture.scheduleOrder, fixture] as const),
    );

    if (bundle.season !== null) {
      if (bundle.season.universeId !== universeId) {
        issue(['season', 'universeId'], 'the season checkpoint belongs to another universe');
      }
      if (bundle.season.seasonKey !== currentSeason) {
        issue(['season', 'seasonKey'], 'the season checkpoint must describe the active season');
      }
      for (const franchiseId of Object.keys(bundle.season.health ?? {})) {
        if (!franchiseIds.has(franchiseId)) {
          issue(['season', 'health', franchiseId], 'season health names an unknown franchise');
        }
      }
      const decision = bundle.season.pendingDecision;
      if (decision !== null) {
        if (decision.phase === 'regular-season') {
          const fixture = fixturesByOrder.get(decision.scheduleOrder ?? -1);
          if (
            fixture === undefined ||
            decision.scheduleOrder !== universe.nextFixtureIndex ||
            fixture.fixtureId !== decision.fixtureId ||
            fixture.homeFranchiseId !== decision.homeFranchiseId ||
            fixture.awayFranchiseId !== decision.awayFranchiseId
          ) {
            issue(
              ['season', 'pendingDecision'],
              'a regular-season decision must point at the next scheduled fixture',
            );
          }
        } else if (universe.nextFixtureIndex !== HOOP_LEGACY_SEASON_FIXTURE_COUNT) {
          issue(
            ['season', 'pendingDecision'],
            'a postseason decision requires a complete regular season',
          );
        }
      }
    }

    const factFixtureIds = new Set<string>();
    let currentSeasonFactCount = 0;
    for (const [index, facts] of bundle.gameFacts.entries()) {
      if (facts.seasonKey === currentSeason) {
        const fixture = fixturesByOrder.get(facts.scheduleOrder);
        if (
          fixture === undefined ||
          facts.scheduleOrder >= universe.nextFixtureIndex ||
          fixture.fixtureId !== facts.fixtureId ||
          fixture.homeFranchiseId !== facts.homeFranchiseId ||
          fixture.awayFranchiseId !== facts.awayFranchiseId
        ) {
          issue(
            ['gameFacts', index],
            `game facts for fixture ${facts.fixtureId} do not match the saved schedule`,
          );
        }
        currentSeasonFactCount += 1;
      } else if (facts.seasonKey > currentSeason) {
        issue(['gameFacts', index, 'seasonKey'], 'game facts cannot belong to a future season');
      }
      if (factFixtureIds.has(facts.fixtureId)) {
        issue(['gameFacts', index, 'fixtureId'], 'game facts repeat a fixture id');
      }
      factFixtureIds.add(facts.fixtureId);
      if (!fixturesById.has(facts.fixtureId) && facts.seasonKey === currentSeason) {
        issue(['gameFacts', index, 'fixtureId'], 'current-season facts name an unknown fixture');
      }
    }
    if (currentSeasonFactCount !== universe.nextFixtureIndex) {
      issue(
        ['gameFacts'],
        'the current-season game facts must cover exactly the committed fixture cursor',
      );
    }

    const playoffGameIds = new Set<string>();
    let currentPlayoffCount = 0;
    for (const [index, game] of bundle.playoffGames.entries()) {
      if (playoffGameIds.has(game.gameId)) {
        issue(['playoffGames', index, 'gameId'], 'playoff games repeat a game id');
      }
      playoffGameIds.add(game.gameId);
      if (game.seasonKey > currentSeason) {
        issue(
          ['playoffGames', index, 'seasonKey'],
          'playoff games cannot belong to a future season',
        );
      }
      if (game.seasonKey === currentSeason) currentPlayoffCount += 1;
      if (game.homeFranchiseId !== game.teamStats.home.franchiseId) {
        issue(['playoffGames', index, 'homeFranchiseId'], 'playoff home facts disagree');
      }
    }
    if (bundle.season !== null && currentPlayoffCount !== bundle.season.playoffGamesPlayed) {
      issue(['playoffGames'], 'playoff games must match the season checkpoint count');
    }
    if (bundle.season === null && currentPlayoffCount > 0) {
      issue(['playoffGames'], 'playoff games require a season checkpoint');
    }

    const summariesBySeason = new Map<string, (typeof bundle.seasonSummaries)[number]>();
    for (const [index, summary] of bundle.seasonSummaries.entries()) {
      if (summary.seasonKey > currentSeason) {
        issue(
          ['seasonSummaries', index, 'seasonKey'],
          'a summary cannot belong to a future season',
        );
      }
      if (summariesBySeason.has(summary.seasonKey)) {
        issue(['seasonSummaries', index, 'seasonKey'], 'season summaries repeat a season');
      }
      summariesBySeason.set(summary.seasonKey, summary);
    }
    const currentSummary = summariesBySeason.get(currentSeason) ?? null;
    if (bundle.season?.stage === 'complete') {
      if (
        currentSummary === null ||
        currentSummary.summaryId !== bundle.season.summaryId ||
        currentSummary.championFranchiseId !== bundle.season.championFranchiseId ||
        currentSummary.runnerUpFranchiseId !== bundle.season.runnerUpFranchiseId
      ) {
        issue(
          ['seasonSummaries'],
          'the completed season checkpoint requires its matching season summary',
        );
      }
    } else if (currentSummary !== null) {
      issue(['seasonSummaries'], 'an unfinished season cannot have a summary');
    }

    const editionKeys = new Set<string>();
    const editionsBySeason = new Map<string, (typeof bundle.seasonEditions)[number]>();
    for (const [index, edition] of bundle.seasonEditions.entries()) {
      if (edition.seasonKey >= currentSeason) {
        issue(
          ['seasonEditions', index, 'seasonKey'],
          'a season edition must belong to a completed earlier season',
        );
      }
      if (editionKeys.has(edition.seasonKey)) {
        issue(['seasonEditions', index, 'seasonKey'], 'season editions repeat a season');
      }
      editionKeys.add(edition.seasonKey);
      editionsBySeason.set(edition.seasonKey, edition);
      const summary = summariesBySeason.get(edition.seasonKey);
      if (
        summary === undefined ||
        summary.summaryId !== edition.summaryId ||
        summary.championFranchiseId !== edition.championFranchiseId ||
        summary.runnerUpFranchiseId !== edition.runnerUpFranchiseId
      ) {
        issue(
          ['seasonEditions', index, 'summaryId'],
          'a season edition must match its stored season summary',
        );
      }
    }
    for (const [index, summary] of bundle.seasonSummaries.entries()) {
      if (summary.seasonKey !== currentSeason && !editionsBySeason.has(summary.seasonKey)) {
        issue(
          ['seasonSummaries', index],
          'a historical season summary requires its completed season edition',
        );
      }
    }
    const orderedEditions = [...bundle.seasonEditions].sort(
      (left, right) => left.seasonNumber - right.seasonNumber,
    );
    for (const [index, edition] of orderedEditions.entries()) {
      if (edition.seasonNumber !== index + 1) {
        issue(
          ['seasonEditions', index, 'seasonNumber'],
          'season editions must be contiguous from the first season',
        );
      }
      const next = orderedEditions[index + 1];
      if (next !== undefined && edition.nextSeasonKey !== next.seasonKey) {
        issue(
          ['seasonEditions', index, 'nextSeasonKey'],
          'a season edition must lead into the next stored edition',
        );
      }
    }
    const lastEdition = orderedEditions.at(-1);
    if (seasonNumber !== orderedEditions.length + 1) {
      issue(
        ['seasonEditions'],
        'the stored season editions must match the active universe season number',
      );
    }
    if (lastEdition !== undefined && lastEdition.nextSeasonKey !== currentSeason) {
      issue(
        ['seasonEditions'],
        'the latest season edition must lead into the active universe season',
      );
    }

    const draftsById = new Map<string, (typeof bundle.drafts)[number]>();
    for (const [index, draft] of bundle.drafts.entries()) {
      if (draft.seed !== universe.seed) {
        issue(['drafts', index, 'seed'], 'a stored draft must use the universe seed');
      }
      if (draftsById.has(draft.draftId)) {
        issue(['drafts', index, 'draftId'], 'stored drafts repeat a draft id');
      }
      draftsById.set(draft.draftId, draft);
    }
    const career = universe.career ?? null;
    if (career !== null) {
      const draft = draftsById.get(career.draftId);
      if (draft === undefined) {
        issue(['universe', 'career', 'draftId'], 'the career requires its stored draft');
      } else if (draft.userProspectId !== career.controlledPlayerId) {
        issue(
          ['universe', 'career', 'controlledPlayerId'],
          'the career must control the drafted prospect',
        );
      }
    }

    const expectedPortraits = hoopLegacyPortraitIdsForDrafts(bundle.drafts);
    if (!samePortraitIds(bundle.portraits.ids, expectedPortraits)) {
      issue(
        ['portraits', 'ids'],
        'the portrait list must contain exactly the ids referenced by stored drafts',
      );
    }

    const commandIds = new Set<string>();
    for (const [index, command] of bundle.commands.entries()) {
      if (commandIds.has(command.commandId)) {
        issue(['commands', index, 'commandId'], 'bundle commands repeat a command id');
      }
      commandIds.add(command.commandId);
      if (command.kind === 'fixture') {
        if (!factFixtureIds.has(command.receipt.fixtureId)) {
          issue(['commands', index], 'a fixture command requires its stored game facts');
        }
      } else if (command.kind === 'season-batch') {
        if (command.receipt.fixtureIds.some((fixtureId) => !factFixtureIds.has(fixtureId))) {
          issue(['commands', index], 'a season batch command requires its stored game facts');
        }
      } else if (command.kind === 'playoff-batch') {
        if (command.receipt.gameIds.some((gameId) => !playoffGameIds.has(gameId))) {
          issue(['commands', index], 'a playoff batch command requires its stored games');
        }
      } else if (command.kind === 'pregame-choice') {
        if (
          !factFixtureIds.has(command.receipt.fixtureId) &&
          !playoffGameIds.has(command.receipt.fixtureId)
        ) {
          issue(['commands', index], 'a pregame choice requires its stored game');
        }
      } else if (command.kind === 'undrafted-signing') {
        if (!draftsById.has(command.input.draftId)) {
          issue(['commands', index], 'a signing command requires its stored draft');
        }
      } else if (command.kind === 'offseason') {
        if (!editionsBySeason.has(command.input.expectedSeasonKey)) {
          issue(['commands', index], 'an offseason command requires its stored season edition');
        }
      }
    }
  });
export type HoopLegacyUniverseBundle = z.infer<typeof hoopLegacyUniverseBundleSchema>;

export const hoopLegacyBundleImportConflictSchema = z
  .object({
    status: z.literal('conflict'),
    code: z.enum(['universe-exists', 'command-exists', 'orphan-records']),
    message: z.string().min(1),
    conflictingIds: z.array(z.string().min(1).max(128)),
  })
  .strict();
export type HoopLegacyBundleImportConflict = z.infer<typeof hoopLegacyBundleImportConflictSchema>;

export const hoopLegacyBundleImportResultSchema = z.discriminatedUnion('status', [
  z
    .object({
      status: z.literal('imported'),
      entry: hoopLegacyUniverseLibraryEntrySchema,
    })
    .strict(),
  hoopLegacyBundleImportConflictSchema,
]);
export type HoopLegacyBundleImportResult = z.infer<typeof hoopLegacyBundleImportResultSchema>;
