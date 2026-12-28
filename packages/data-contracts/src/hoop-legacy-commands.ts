import { z } from 'zod';
import {
  hoopLegacyCapBreakerSpendCommandSchema,
  hoopLegacyEarnedCapBreakerCommandSchema,
} from './hoop-legacy-cap-breaker.ts';
import { hoopLegacyFreeAgentSigningCommandSchema } from './hoop-legacy-free-agency.ts';
import {
  hoopLegacyOffseasonCommandSchema,
  hoopLegacyOffseasonReceiptSchema,
} from './hoop-legacy-league.ts';
import { hoopLegacyPlaystyleCommandSchema } from './hoop-legacy-playstyle.ts';
import { hoopLegacyUnsignedRecoveryCommandSchema } from './hoop-legacy-recovery.ts';
import {
  hoopLegacyCommitDigest,
  hoopLegacyCommitDigestSchema,
  hoopLegacyPlayoffBatchCommandSchema,
  hoopLegacyPlayoffBatchCommitInputSchema,
  hoopLegacyPlayoffBatchReceiptSchema,
  hoopLegacyPlayoffPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceCommandSchema,
  hoopLegacyPregameChoiceCommitInputSchema,
  hoopLegacyPregameChoiceReceiptSchema,
  hoopLegacySeasonBatchCommandSchema,
  hoopLegacySeasonBatchCommitInputSchema,
  hoopLegacySeasonBatchReceiptSchema,
} from './hoop-legacy-season.ts';
import {
  hoopLegacyCapBreakerSpendReceiptSchema,
  hoopLegacyEarnedCapBreakerReceiptSchema,
  hoopLegacyFixtureCommitInputSchema,
  hoopLegacyFixtureCommitReceiptSchema,
  hoopLegacyFreeAgentSigningReceiptSchema,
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
  hoopLegacyUndraftedSigningReceiptSchema,
  hoopLegacyUnsignedRecoveryReceiptSchema,
  type HoopLegacyFixtureCommitInput,
  type HoopLegacyFixtureCommitReceipt,
} from './hoop-legacy.ts';

type CommandGroup = 'fixture' | 'career' | 'season' | 'offseason';

/**
 * The single command-kind relationship table for Hoop Legacy. Storage rows,
 * bundle envelopes, lookup ports, and commit results derive their shapes from
 * this source instead of restating each kind's command and receipt pair.
 */
export const HOOP_LEGACY_COMMAND_SPECS = {
  fixture: {
    group: 'fixture',
    input: hoopLegacyFixtureCommitInputSchema,
    receipt: hoopLegacyFixtureCommitReceiptSchema,
  },
  'start-career': {
    group: 'career',
    input: hoopLegacyStartCareerCommandSchema,
    receipt: hoopLegacyStartCareerReceiptSchema,
  },
  'undrafted-signing': {
    group: 'career',
    input: hoopLegacyUndraftedSigningCommandSchema,
    receipt: hoopLegacyUndraftedSigningReceiptSchema,
  },
  'undrafted-decline': {
    group: 'career',
    input: hoopLegacyUndraftedDeclineCommandSchema,
    receipt: hoopLegacyUndraftedDeclineReceiptSchema,
  },
  'free-agent-signing': {
    group: 'career',
    input: hoopLegacyFreeAgentSigningCommandSchema,
    receipt: hoopLegacyFreeAgentSigningReceiptSchema,
  },
  'rotation-audition': {
    group: 'career',
    input: hoopLegacyRotationAuditionCommandSchema,
    receipt: hoopLegacyRotationAuditionReceiptSchema,
  },
  'position-assignment': {
    group: 'career',
    input: hoopLegacyPositionAssignmentCommandSchema,
    receipt: hoopLegacyPositionAssignmentReceiptSchema,
  },
  'earned-cap-breaker': {
    group: 'career',
    input: hoopLegacyEarnedCapBreakerCommandSchema,
    receipt: hoopLegacyEarnedCapBreakerReceiptSchema,
  },
  'cap-breaker-spend': {
    group: 'career',
    input: hoopLegacyCapBreakerSpendCommandSchema,
    receipt: hoopLegacyCapBreakerSpendReceiptSchema,
  },
  playstyle: {
    group: 'career',
    input: hoopLegacyPlaystyleCommandSchema,
    receipt: hoopLegacyPlaystyleReceiptSchema,
  },
  'unsigned-recovery': {
    group: 'career',
    input: hoopLegacyUnsignedRecoveryCommandSchema,
    receipt: hoopLegacyUnsignedRecoveryReceiptSchema,
  },
  'season-batch': {
    group: 'season',
    input: hoopLegacySeasonBatchCommandSchema,
    legacyInput: hoopLegacySeasonBatchCommitInputSchema,
    receipt: hoopLegacySeasonBatchReceiptSchema,
  },
  'pregame-choice': {
    group: 'season',
    input: hoopLegacyPregameChoiceCommandSchema,
    legacyInput: z.union([
      hoopLegacyPregameChoiceCommitInputSchema,
      hoopLegacyPlayoffPregameChoiceCommitInputSchema,
    ]),
    receipt: hoopLegacyPregameChoiceReceiptSchema,
  },
  'playoff-batch': {
    group: 'season',
    input: hoopLegacyPlayoffBatchCommandSchema,
    legacyInput: hoopLegacyPlayoffBatchCommitInputSchema,
    receipt: hoopLegacyPlayoffBatchReceiptSchema,
  },
  offseason: {
    group: 'offseason',
    input: hoopLegacyOffseasonCommandSchema,
    receipt: hoopLegacyOffseasonReceiptSchema,
  },
} as const;

export type HoopLegacyCommandSpecs = typeof HOOP_LEGACY_COMMAND_SPECS;
export type HoopLegacyCommandKind = keyof HoopLegacyCommandSpecs;
export type HoopLegacyCommandGroup = CommandGroup;
type SpecOf<Kind extends HoopLegacyCommandKind> = HoopLegacyCommandSpecs[Kind];

export type HoopLegacyCommandKindOfGroup<Group extends HoopLegacyCommandGroup> = {
  [Kind in HoopLegacyCommandKind]: HoopLegacyCommandSpecs[Kind]['group'] extends Group
    ? Kind
    : never;
}[HoopLegacyCommandKind];

export type HoopLegacyCommandInputOf<Kind extends HoopLegacyCommandKind> =
  Kind extends HoopLegacyCommandKind ? z.infer<SpecOf<Kind>['input']> : never;
export type HoopLegacyReceiptOf<Kind extends HoopLegacyCommandKind> =
  Kind extends HoopLegacyCommandKind ? z.infer<SpecOf<Kind>['receipt']> : never;
export type HoopLegacyCommandLookupOf<Kind extends HoopLegacyCommandKind> = {
  [Current in Kind]: {
    readonly kind: Current;
    readonly command: HoopLegacyCommandInputOf<Current>;
    readonly receipt: HoopLegacyReceiptOf<Current>;
  };
}[Kind];

export type HoopLegacyCareerCommandKind = HoopLegacyCommandKindOfGroup<'career'>;
export type HoopLegacySeasonCommandKind = HoopLegacyCommandKindOfGroup<'season'>;
export type HoopLegacyDigestCommandKind = HoopLegacySeasonCommandKind;

export interface HoopLegacyFixtureCommandLookup {
  readonly command: HoopLegacyFixtureCommitInput;
  readonly receipt: HoopLegacyFixtureCommitReceipt;
}

export type HoopLegacyCareerCommandLookup = HoopLegacyCommandLookupOf<HoopLegacyCareerCommandKind>;
export type HoopLegacySeasonCommandLookup = HoopLegacyCommandLookupOf<HoopLegacySeasonCommandKind>;
export type HoopLegacyOffseasonCommandLookup = HoopLegacyCommandLookupOf<'offseason'>;

export type HoopLegacyCommandRecordOf<Kind extends HoopLegacyCommandKind> = {
  [Current in Kind]: {
    readonly kind: Current;
    readonly input: HoopLegacyCommandInputOf<Current>;
    readonly receipt: HoopLegacyReceiptOf<Current>;
  };
}[Kind];

export function hoopLegacyFixtureCommandLookupOf(
  row: HoopLegacyCommandRecordOf<'fixture'>,
): HoopLegacyFixtureCommandLookup {
  return { command: row.input, receipt: row.receipt };
}

function commandLookupOf<Kind extends HoopLegacyCommandKind>(
  row: HoopLegacyCommandRecordOf<Kind>,
): HoopLegacyCommandLookupOf<Kind> {
  return { kind: row.kind, command: row.input, receipt: row.receipt };
}

export function hoopLegacyOffseasonCommandLookupOf(
  row: HoopLegacyCommandRecordOf<'offseason'>,
): HoopLegacyOffseasonCommandLookup {
  return commandLookupOf(row);
}

export function hoopLegacySeasonCommandLookupOf(
  row: HoopLegacyCommandRecordOf<HoopLegacySeasonCommandKind>,
): HoopLegacySeasonCommandLookup {
  return commandLookupOf(row);
}

export function hoopLegacyCareerCommandLookupOf(
  row: HoopLegacyCommandRecordOf<HoopLegacyCareerCommandKind>,
): HoopLegacyCareerCommandLookup {
  return commandLookupOf(row);
}

export type HoopLegacyCareerCommandReceipt = HoopLegacyReceiptOf<HoopLegacyCareerCommandKind>;

export type HoopLegacyCommitResult<Receipt> = {
  readonly status: 'committed' | 'replayed';
  readonly receipt: Receipt;
};

export type HoopLegacyFixtureCommitResult = HoopLegacyCommitResult<HoopLegacyReceiptOf<'fixture'>>;
export type HoopLegacyCareerCommitResult<Kind extends HoopLegacyCareerCommandKind> =
  HoopLegacyCommitResult<HoopLegacyReceiptOf<Kind>>;
export type HoopLegacySeasonCommitResult<Kind extends HoopLegacySeasonCommandKind> =
  HoopLegacyCommitResult<HoopLegacyReceiptOf<Kind>>;
export type HoopLegacyStartCareerCommitResult = HoopLegacyCareerCommitResult<'start-career'>;
export type HoopLegacyUndraftedSigningCommitResult =
  HoopLegacyCareerCommitResult<'undrafted-signing'>;
export type HoopLegacyUndraftedDeclineCommitResult =
  HoopLegacyCareerCommitResult<'undrafted-decline'>;
export type HoopLegacyFreeAgentSigningCommitResult =
  HoopLegacyCareerCommitResult<'free-agent-signing'>;
export type HoopLegacyRotationAuditionCommitResult =
  HoopLegacyCareerCommitResult<'rotation-audition'>;
export type HoopLegacyPositionAssignmentCommitResult =
  HoopLegacyCareerCommitResult<'position-assignment'>;
export type HoopLegacyEarnedCapBreakerCommitResult =
  HoopLegacyCareerCommitResult<'earned-cap-breaker'>;
export type HoopLegacyCapBreakerSpendCommitResult =
  HoopLegacyCareerCommitResult<'cap-breaker-spend'>;
export type HoopLegacyPlaystyleCommitResult = HoopLegacyCareerCommitResult<'playstyle'>;
export type HoopLegacyUnsignedRecoveryCommitResult =
  HoopLegacyCareerCommitResult<'unsigned-recovery'>;
export type HoopLegacySeasonBatchCommitResult = HoopLegacySeasonCommitResult<'season-batch'>;
export type HoopLegacyPregameChoiceCommitResult = HoopLegacySeasonCommitResult<'pregame-choice'>;
export type HoopLegacyPlayoffPregameChoiceCommitResult = HoopLegacyPregameChoiceCommitResult;
export type HoopLegacyPlayoffBatchCommitResult = HoopLegacySeasonCommitResult<'playoff-batch'>;
export type HoopLegacyOffseasonCommitResult = HoopLegacyCommitResult<
  HoopLegacyReceiptOf<'offseason'>
>;

export function hoopLegacyCommandGroupOf(kind: HoopLegacyCommandKind): HoopLegacyCommandGroup {
  return HOOP_LEGACY_COMMAND_SPECS[kind].group;
}

export function isHoopLegacyCommandKindOfGroup<Group extends HoopLegacyCommandGroup>(
  kind: HoopLegacyCommandKind,
  group: Group,
): kind is HoopLegacyCommandKindOfGroup<Group> {
  return hoopLegacyCommandGroupOf(kind) === group;
}

export function isHoopLegacyCommandRecordOfGroup<
  Group extends HoopLegacyCommandGroup,
  Row extends { readonly kind: HoopLegacyCommandKind },
>(
  row: Row,
  group: Group,
): row is Extract<Row, { readonly kind: HoopLegacyCommandKindOfGroup<Group> }> {
  return isHoopLegacyCommandKindOfGroup(row.kind, group);
}

export interface HoopLegacyCommandSchemaOptions {
  /**
   * Storage rows historically kept the computed digest after their receipt,
   * while bundle normalization placed it before the receipt. Keep each
   * shape's established property order so serialized saves and backups stay
   * byte-for-byte compatible.
   */
  readonly legacyDigestPosition: 'after-receipt' | 'before-receipt';
  readonly identityError: string;
  readonly fixtureError: string;
}

type HoopLegacyCommandRowOf<Identity extends object> = {
  [Kind in HoopLegacyCommandKind]: Identity & {
    readonly kind: Kind;
    readonly input: HoopLegacyCommandInputOf<Kind>;
    readonly receipt: HoopLegacyReceiptOf<Kind>;
  } & (Kind extends HoopLegacyDigestCommandKind ? { readonly payloadDigest: string } : object);
}[HoopLegacyCommandKind];

/**
 * Builds the shared compact/legacy command union from the command registry for
 * one identity envelope. Storage rows pass the save-envelope fields; portable
 * bundles pass only their command identity.
 */
export function createHoopLegacyCommandSchema<
  const SaveSchemaVersion extends z.ZodType,
  const CommandId extends z.ZodType,
  const UniverseId extends z.ZodType,
>(
  identity: {
    readonly saveSchemaVersion: SaveSchemaVersion;
    readonly commandId: CommandId;
    readonly universeId: UniverseId;
  },
  options: HoopLegacyCommandSchemaOptions,
): z.ZodType<
  HoopLegacyCommandRowOf<{
    readonly saveSchemaVersion: z.infer<SaveSchemaVersion>;
    readonly commandId: z.infer<CommandId>;
    readonly universeId: z.infer<UniverseId>;
  }>
>;
export function createHoopLegacyCommandSchema<
  const CommandId extends z.ZodType,
  const UniverseId extends z.ZodType,
>(
  identity: {
    readonly commandId: CommandId;
    readonly universeId: UniverseId;
  },
  options: HoopLegacyCommandSchemaOptions,
): z.ZodType<
  HoopLegacyCommandRowOf<{
    readonly commandId: z.infer<CommandId>;
    readonly universeId: z.infer<UniverseId>;
  }>
>;
export function createHoopLegacyCommandSchema(
  identity: {
    readonly commandId: z.ZodType;
    readonly universeId: z.ZodType;
    readonly saveSchemaVersion?: z.ZodType;
  },
  options: HoopLegacyCommandSchemaOptions,
): z.ZodType<HoopLegacyCommandRowOf<Record<string, unknown>>> {
  const identityShape: {
    readonly saveSchemaVersion?: z.ZodType;
    readonly commandId: z.ZodType;
    readonly universeId: z.ZodType;
  } =
    identity.saveSchemaVersion === undefined
      ? { commandId: identity.commandId, universeId: identity.universeId }
      : {
          saveSchemaVersion: identity.saveSchemaVersion,
          commandId: identity.commandId,
          universeId: identity.universeId,
        };
  const plainEntry = <
    const Kind extends Exclude<HoopLegacyCommandKind, HoopLegacyDigestCommandKind>,
    Input extends z.ZodType,
    Receipt extends z.ZodType,
  >(
    kind: Kind,
    spec: { readonly input: Input; readonly receipt: Receipt },
  ) =>
    z
      .object({
        ...identityShape,
        kind: z.literal(kind),
        input: spec.input,
        receipt: spec.receipt,
      })
      .strict();

  const digestEntry = <
    const Kind extends HoopLegacyDigestCommandKind,
    Input extends z.ZodType,
    Receipt extends z.ZodType,
  >(
    kind: Kind,
    spec: { readonly input: Input; readonly receipt: Receipt },
  ) =>
    z
      .object({
        ...identityShape,
        kind: z.literal(kind),
        input: spec.input,
        payloadDigest: hoopLegacyCommitDigestSchema,
        receipt: spec.receipt,
      })
      .strict();

  const normalizeLegacyEntry = <
    const Kind extends HoopLegacyDigestCommandKind,
    const Row extends {
      readonly kind: Kind;
      readonly input: { readonly command: HoopLegacyCommandInputOf<Kind> };
      readonly receipt: HoopLegacyReceiptOf<Kind>;
    },
  >(
    row: Row,
  ): Omit<Row, 'input' | 'receipt'> & {
    readonly input: HoopLegacyCommandInputOf<Kind>;
    readonly payloadDigest: string;
    readonly receipt: HoopLegacyReceiptOf<Kind>;
  } => {
    const payloadDigest = hoopLegacyCommitDigest(row.input);
    if (options.legacyDigestPosition === 'after-receipt') {
      return { ...row, input: row.input.command, payloadDigest };
    }
    const { input, receipt, ...rest } = row;
    return { ...rest, input: input.command, payloadDigest, receipt };
  };

  const legacyEntry = <
    const Kind extends HoopLegacyDigestCommandKind,
    Input extends z.ZodType,
    Receipt extends z.ZodType,
  >(
    kind: Kind,
    spec: { readonly legacyInput: Input; readonly receipt: Receipt },
  ) =>
    z
      .object({
        ...identityShape,
        kind: z.literal(kind),
        input: spec.legacyInput,
        receipt: spec.receipt,
      })
      .strict();

  const compact = z.discriminatedUnion('kind', [
    plainEntry('fixture', HOOP_LEGACY_COMMAND_SPECS.fixture),
    plainEntry('start-career', HOOP_LEGACY_COMMAND_SPECS['start-career']),
    plainEntry('undrafted-signing', HOOP_LEGACY_COMMAND_SPECS['undrafted-signing']),
    plainEntry('undrafted-decline', HOOP_LEGACY_COMMAND_SPECS['undrafted-decline']),
    plainEntry('free-agent-signing', HOOP_LEGACY_COMMAND_SPECS['free-agent-signing']),
    plainEntry('rotation-audition', HOOP_LEGACY_COMMAND_SPECS['rotation-audition']),
    plainEntry('position-assignment', HOOP_LEGACY_COMMAND_SPECS['position-assignment']),
    plainEntry('earned-cap-breaker', HOOP_LEGACY_COMMAND_SPECS['earned-cap-breaker']),
    plainEntry('cap-breaker-spend', HOOP_LEGACY_COMMAND_SPECS['cap-breaker-spend']),
    plainEntry('playstyle', HOOP_LEGACY_COMMAND_SPECS.playstyle),
    plainEntry('unsigned-recovery', HOOP_LEGACY_COMMAND_SPECS['unsigned-recovery']),
    digestEntry('season-batch', HOOP_LEGACY_COMMAND_SPECS['season-batch']),
    digestEntry('pregame-choice', HOOP_LEGACY_COMMAND_SPECS['pregame-choice']),
    digestEntry('playoff-batch', HOOP_LEGACY_COMMAND_SPECS['playoff-batch']),
    plainEntry('offseason', HOOP_LEGACY_COMMAND_SPECS.offseason),
  ]);

  const legacy = z
    .discriminatedUnion('kind', [
      legacyEntry('season-batch', HOOP_LEGACY_COMMAND_SPECS['season-batch']),
      legacyEntry('pregame-choice', HOOP_LEGACY_COMMAND_SPECS['pregame-choice']),
      legacyEntry('playoff-batch', HOOP_LEGACY_COMMAND_SPECS['playoff-batch']),
    ])
    .transform((row) => {
      switch (row.kind) {
        case 'season-batch':
          return normalizeLegacyEntry<'season-batch', typeof row>(row);
        case 'pregame-choice':
          return normalizeLegacyEntry<'pregame-choice', typeof row>(row);
        case 'playoff-batch':
          return normalizeLegacyEntry<'playoff-batch', typeof row>(row);
      }
    });

  return z.union([compact, legacy]).superRefine((row, context) => {
    if (
      row.input.commandId !== row.commandId ||
      row.input.universeId !== row.universeId ||
      row.receipt.commandId !== row.commandId ||
      row.receipt.universeId !== row.universeId
    ) {
      context.addIssue({
        code: 'custom',
        path: ['commandId'],
        message: options.identityError,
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
        message: options.fixtureError,
      });
    }
  });
}
