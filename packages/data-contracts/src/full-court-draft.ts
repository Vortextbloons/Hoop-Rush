import { z } from 'zod';
import { commandIdSchema, idSchema, seedSchema } from './ids.ts';
import { playerVersionIdSchema } from './season-identity.ts';
import {
  CAP_RUSH_OFFER_SIZE,
  capRushBucketSchema,
  capRushCatalogSourceSchema,
} from './cap-rush-versions.ts';
import { capRushSourcePlayerSchema } from './cap-rush-draft.ts';
import { summaryRatingsSchema } from './player-season.ts';

const fullCourtSourcePlayerSchema = capRushSourcePlayerSchema.extend({
  originalOverall: summaryRatingsSchema.shape.overallRating,
});
export const FULL_COURT_DRAFT_SCHEMA_VERSION = 2;
export const FULL_COURT_MONEY_VERSION = 'full-court-money-v1';
export const FULL_COURT_POOL_VERSION = 'full-court-pool-v1';
export const FULL_COURT_OPPONENT_VERSION = 'full-court-opponents-v2';
export const FULL_COURT_POOL_MIN_SIZE = 60;
export const FULL_COURT_POOL_TARGET_SIZE = 75;
export const FULL_COURT_POOL_MAX_SIZE = 90;
export const FULL_COURT_MIN_ROSTER_SIZE = 6;
export const FULL_COURT_MAX_ROSTER_SIZE = 12;
export const FULL_COURT_SANDBOX_MAX_ROSTER_SIZE = 10;
export const FULL_COURT_MATCH_MINIMUM_PLAYERS = 5;

export const fullCourtVariantSchema = z.enum(['standard', 'sandbox']);
export type FullCourtVariant = z.infer<typeof fullCourtVariantSchema>;

/** Sandbox rosters stop at ten; Standard keeps its legacy six-to-twelve limit. */
export function fullCourtRosterLimit(variant: FullCourtVariant): number {
  return variant === 'sandbox' ? FULL_COURT_SANDBOX_MAX_ROSTER_SIZE : FULL_COURT_MAX_ROSTER_SIZE;
}

export const fullCourtDigestSchema = z.string().regex(/^[0-9a-f]{32}$/);
export const fullCourtSpendingIdSchema = z.string().regex(/^fcs-[0-9a-f]{32}$/);

/**
 * Payroll and War Chest rules pinned into a draft.
 *
 * `moneyVersion` labels the tuning that produced the numbers but is not a literal, so
 * retuning the defaults never invalidates a stored draft: the saved amounts themselves
 * stay authoritative.
 */
export const fullCourtMoneyConfigSchema = z
  .object({
    moneyVersion: z.string().min(1).max(64),
    capLineDollars: z.number().int().nonnegative(),
    firstApronDollars: z.number().int().nonnegative(),
    hardLimitDollars: z.number().int().nonnegative(),
    startingWarChestDollars: z.number().int().positive(),
  })
  .superRefine((money, ctx) => {
    if (money.capLineDollars > money.firstApronDollars) {
      ctx.addIssue({ code: 'custom', message: 'the first apron cannot sit below the cap line' });
    }
    if (money.firstApronDollars > money.hardLimitDollars) {
      ctx.addIssue({ code: 'custom', message: 'the hard limit cannot sit below the first apron' });
    }
  });
export type FullCourtMoneyConfig = z.infer<typeof fullCourtMoneyConfigSchema>;

// Provisional Phase 1 tuning, measured against the packaged catalog's cheapest version of
// each real player: a twelve-player budget build (~$65M) stays under the cap line, a
// twelve-player depth build (~$172M) sits just above the cap line, an eight-player
// competitive build (~$232M) clears the first apron and edges past the hard limit, and a
// star-heavy build needs more than the hard limit. Aprons stay derived from the cap line so
// retuning one number keeps every tier consistent.
export const FULL_COURT_CAP_LINE_DOLLARS = 165_000_000;
export const FULL_COURT_FIRST_APRON_DOLLARS = Math.round(FULL_COURT_CAP_LINE_DOLLARS * 1.2);
export const FULL_COURT_HARD_LIMIT_DOLLARS = Math.round(FULL_COURT_CAP_LINE_DOLLARS * 1.4);

export const FULL_COURT_DEFAULT_MONEY: FullCourtMoneyConfig = fullCourtMoneyConfigSchema.parse({
  moneyVersion: FULL_COURT_MONEY_VERSION,
  capLineDollars: FULL_COURT_CAP_LINE_DOLLARS,
  firstApronDollars: FULL_COURT_FIRST_APRON_DOLLARS,
  hardLimitDollars: FULL_COURT_HARD_LIMIT_DOLLARS,
  // The War Chest must reach the second apron so a draft can build into it.
  startingWarChestDollars: FULL_COURT_HARD_LIMIT_DOLLARS,
});

/**
 * Sandbox has no salary cap: its payroll thresholds sit far above any ten-player
 * roster, so apron reductions never activate. The War Chest is only a perk
 * allowance; salary entries still record the player's price but never charge it.
 */
export const FULL_COURT_SANDBOX_PERK_ALLOWANCE_DOLLARS = 30_000_000;
const FULL_COURT_SANDBOX_SALARY_LIMIT_DOLLARS = 10_000_000_000;
export const FULL_COURT_SANDBOX_MONEY: FullCourtMoneyConfig = fullCourtMoneyConfigSchema.parse({
  moneyVersion: FULL_COURT_MONEY_VERSION,
  capLineDollars: FULL_COURT_SANDBOX_SALARY_LIMIT_DOLLARS / 4,
  firstApronDollars: FULL_COURT_SANDBOX_SALARY_LIMIT_DOLLARS / 2,
  hardLimitDollars: FULL_COURT_SANDBOX_SALARY_LIMIT_DOLLARS,
  startingWarChestDollars: FULL_COURT_SANDBOX_PERK_ALLOWANCE_DOLLARS,
});

/**
 * Fixed display conversion for War Chest amounts quoted in CR. Ledger arithmetic stays
 * in integer dollars; every CR figure divides by this one unit.
 */
export const FULL_COURT_CR_DOLLARS = 1_000_000;

export function fullCourtCrAmount(dollars: number): number {
  if (!Number.isInteger(dollars) || dollars < 0) {
    throw new Error(
      `full court CR amounts require a nonnegative integer dollar amount (got ${String(dollars)})`,
    );
  }
  return dollars / FULL_COURT_CR_DOLLARS;
}

export const fullCourtSpendingKindSchema = z.enum(['salary', 'scouting']);

export const fullCourtSpendingEntrySchema = z
  .object({
    entryId: fullCourtSpendingIdSchema,
    kind: fullCourtSpendingKindSchema,
    dollars: z.number().int().positive(),
    commandId: commandIdSchema,
    playerVersionId: playerVersionIdSchema.optional(),
  })
  .superRefine((entry, ctx) => {
    if (entry.kind === 'salary' && entry.playerVersionId === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'a salary entry requires the player version it pays',
      });
    }
    if (entry.kind !== 'salary' && entry.playerVersionId !== undefined) {
      ctx.addIssue({ code: 'custom', message: 'only salary entries name a player version' });
    }
  });
export type FullCourtSpendingEntry = z.infer<typeof fullCourtSpendingEntrySchema>;

/**
 * Run perks. Legacy names (`lineup-fit`, `opponent-film`, `training-camp`) stay
 * for save compatibility even though the shipped labels changed.
 */
export const fullCourtReportKindSchema = z.enum([
  'player-scouting',
  'extra-board',
  'second-opinion',
  'lineup-fit',
  'training-camp',
  'insurance-policy',
  'sports-science',
  'opponent-film',
  'home-fortress',
]);
export type FullCourtReportKind = z.infer<typeof fullCourtReportKindSchema>;

/**
 * War Room prices in integer dollars. Perk money leaves the War Chest, so every
 * purchase is payroll room the roster cannot spend.
 */
export const FULL_COURT_REPORT_PRICES_DOLLARS = {
  'player-scouting': 5_000_000,
  'extra-board': 9_000_000,
  'second-opinion': 7_000_000,
  'lineup-fit': 10_000_000,
  'training-camp': 8_000_000,
  'insurance-policy': 10_000_000,
  'sports-science': 8_000_000,
  'opponent-film': 10_000_000,
  'home-fortress': 7_000_000,
} as const satisfies Record<FullCourtReportKind, number>;

export function fullCourtReportPriceDollars(kind: FullCourtReportKind): number {
  return FULL_COURT_REPORT_PRICES_DOLLARS[kind];
}

/** All Full Court run perks last for the entire run. */
export function fullCourtReportScope(_kind: FullCourtReportKind): 'run' | 'game' {
  void _kind;
  return 'run';
}

export const fullCourtPerkCategorySchema = z.enum(['draft', 'roster', 'season', 'tactics']);
export type FullCourtPerkCategory = z.infer<typeof fullCourtPerkCategorySchema>;

export const FULL_COURT_PERK_CATEGORIES: Readonly<
  Record<FullCourtReportKind, FullCourtPerkCategory>
> = {
  'player-scouting': 'draft',
  'extra-board': 'draft',
  'second-opinion': 'draft',
  'lineup-fit': 'roster',
  'training-camp': 'season',
  'insurance-policy': 'season',
  'sports-science': 'season',
  'opponent-film': 'tactics',
  'home-fortress': 'tactics',
};

/** Each run offers four perks; the player may buy at most two. */
export const FULL_COURT_PERK_OFFER_SIZE = 4;
export const FULL_COURT_MAX_PERKS = 2;
export const FULL_COURT_MAX_PERK_REROLLS = 3;
export const FULL_COURT_PERK_REROLL_PRICE_DOLLARS = 2_000_000;
/** Second Opinion grants three draft-board redraws. */
export const FULL_COURT_MAX_BOARD_REROLLS = 3;

export const fullCourtCampFocusSchema = z.enum(['conditioning', 'fundamentals', 'chemistry']);
export type FullCourtCampFocus = z.infer<typeof fullCourtCampFocusSchema>;

export const fullCourtFilmExploitSchema = z.enum([
  'dare-shooter',
  'ice-pick-and-roll',
  'crash-glass',
]);
export type FullCourtFilmExploit = z.infer<typeof fullCourtFilmExploitSchema>;

export const fullCourtPerkOfferSchema = z
  .array(fullCourtReportKindSchema)
  .length(FULL_COURT_PERK_OFFER_SIZE)
  .superRefine((kinds, ctx) => {
    if (new Set(kinds).size !== kinds.length) {
      ctx.addIssue({ code: 'custom', message: 'a perk offer repeats a perk' });
    }
  });
export type FullCourtPerkOffer = z.infer<typeof fullCourtPerkOfferSchema>;

export const FULL_COURT_MAX_REPORTS = 32;

const fullCourtGameReferenceSchema = z.string().min(1).max(64);

export const fullCourtReportTargetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('player-scouting'),
    /**
     * Legacy per-player scouting saves carry the version they paid for. New runs
     * buy one run-wide report, which omits it and unlocks playstyle draft-wide.
     */
    playerVersionId: playerVersionIdSchema.optional(),
  }),
  z.object({ kind: z.literal('extra-board') }),
  z.object({ kind: z.literal('second-opinion') }),
  z.object({ kind: z.literal('lineup-fit') }),
  z.object({
    kind: z.literal('training-camp'),
    focus: fullCourtCampFocusSchema.optional(),
  }),
  z.object({ kind: z.literal('insurance-policy') }),
  z.object({ kind: z.literal('sports-science') }),
  z.object({
    kind: z.literal('opponent-film'),
    gameId: fullCourtGameReferenceSchema.optional(),
    opponentTeamId: fullCourtGameReferenceSchema.optional(),
  }),
  z.object({ kind: z.literal('home-fortress') }),
]);
export type FullCourtReportTarget = z.infer<typeof fullCourtReportTargetSchema>;

/** Stable ownership key: one purchase per target, regardless of retries. */
export function fullCourtReportTargetKey(target: FullCourtReportTarget): string {
  switch (target.kind) {
    case 'player-scouting':
      // One run-wide scouting report; legacy per-player records keep their own key.
      return target.playerVersionId === undefined
        ? 'player-scouting'
        : `player-scouting:${target.playerVersionId}`;
    case 'extra-board':
      return 'extra-board';
    case 'second-opinion':
      return 'second-opinion';
    case 'lineup-fit':
      return 'lineup-fit';
    case 'training-camp':
      return 'training-camp';
    case 'insurance-policy':
      return 'insurance-policy';
    case 'sports-science':
      return 'sports-science';
    case 'opponent-film':
      return target.opponentTeamId !== undefined && target.gameId !== undefined
        ? `opponent-film:${target.opponentTeamId}:${target.gameId}`
        : 'opponent-film';
    case 'home-fortress':
      return 'home-fortress';
  }
}

/**
 * One paid report and its matching War Chest charge. `reportId` is also the scouting
 * spending entry's id, so a report has exactly one receipt and a retry cannot charge twice.
 * The stored price is the receipt, not a lookup: retuning the defaults never invalidates
 * an existing draft.
 */
export const fullCourtReportRecordSchema = z
  .object({
    reportId: fullCourtSpendingIdSchema,
    kind: fullCourtReportKindSchema,
    target: fullCourtReportTargetSchema,
    priceDollars: z.number().int().positive(),
    commandId: commandIdSchema,
    purchasedRevision: z.number().int().nonnegative(),
    /** Training camp is the only perk with a player-chosen focus. */
    focus: fullCourtCampFocusSchema.optional(),
  })
  .superRefine((report, ctx) => {
    if (report.target.kind !== report.kind) {
      ctx.addIssue({ code: 'custom', message: 'report target does not match its kind' });
    }
    if (report.kind !== 'training-camp' && report.focus !== undefined) {
      ctx.addIssue({ code: 'custom', message: 'only training camp carries a focus' });
    }
    if (
      report.kind === 'training-camp' &&
      report.target.kind === 'training-camp' &&
      report.focus !== undefined &&
      report.target.focus !== undefined &&
      report.focus !== report.target.focus
    ) {
      ctx.addIssue({ code: 'custom', message: 'training camp focus does not match its target' });
    }
  });

export const fullCourtDraftPickSchema = z.object({
  pickOrdinal: z
    .number()
    .int()
    .min(0)
    .max(FULL_COURT_MAX_ROSTER_SIZE - 1),
  player: fullCourtSourcePlayerSchema,
  salaryDollars: z.number().int().nonnegative(),
});
export type FullCourtDraftPick = z.infer<typeof fullCourtDraftPickSchema>;

export const fullCourtDraftStageSchema = z.enum(['drafting', 'complete']);
export type FullCourtDraftStage = z.infer<typeof fullCourtDraftStageSchema>;

export const fullCourtDraftPoolSchema = z
  .object({
    poolVersion: z.string().min(1).max(64),
    playerVersionIds: z
      .array(playerVersionIdSchema)
      .min(FULL_COURT_MIN_ROSTER_SIZE)
      .max(FULL_COURT_POOL_MAX_SIZE),
  })
  .superRefine((pool, ctx) => {
    const seen = new Set<string>();
    for (const id of pool.playerVersionIds) {
      if (seen.has(id)) {
        ctx.addIssue({
          code: 'custom',
          message: `draft pool repeats player version ${id}`,
        });
        break;
      }
      seen.add(id);
    }
  });
export type FullCourtDraftPool = z.infer<typeof fullCourtDraftPoolSchema>;

export const fullCourtOfferCardSchema = z.object({
  cardIndex: z
    .number()
    .int()
    .min(0)
    .max(CAP_RUSH_OFFER_SIZE - 1),
  bucket: capRushBucketSchema,
  player: fullCourtSourcePlayerSchema,
  salaryDollars: z.number().int().nonnegative(),
});
export type FullCourtOfferCard = z.infer<typeof fullCourtOfferCardSchema>;

export const fullCourtRoundOfferSchema = z.object({
  round: z
    .number()
    .int()
    .min(0)
    .max(FULL_COURT_MAX_ROSTER_SIZE - 1),
  cards: z.array(fullCourtOfferCardSchema).min(1).max(CAP_RUSH_OFFER_SIZE),
});
export type FullCourtRoundOffer = z.infer<typeof fullCourtRoundOfferSchema>;

export const fullCourtDraftStateSchema = z
  .object({
    schemaVersion: z.literal(FULL_COURT_DRAFT_SCHEMA_VERSION),
    runId: idSchema,
    revision: z.number().int().nonnegative(),
    runSeed: seedSchema,
    variant: fullCourtVariantSchema,
    catalog: capRushCatalogSourceSchema,
    money: fullCourtMoneyConfigSchema,
    opponentVersion: z.literal(FULL_COURT_OPPONENT_VERSION).optional(),
    pool: fullCourtDraftPoolSchema.optional(),
    offer: fullCourtRoundOfferSchema.optional(),
    stage: fullCourtDraftStageSchema,
    picks: z.array(fullCourtDraftPickSchema).max(FULL_COURT_MAX_ROSTER_SIZE),
    spending: z.array(fullCourtSpendingEntrySchema).max(64),
    reports: z.array(fullCourtReportRecordSchema).max(FULL_COURT_MAX_REPORTS).optional(),
    /** Seeded four-perk offer; absent on legacy saves. */
    perkOffers: fullCourtPerkOfferSchema.optional(),
    perkRerollsUsed: z.number().int().min(0).max(FULL_COURT_MAX_PERK_REROLLS).optional(),
    boardRerollsUsed: z.number().int().min(0).max(FULL_COURT_MAX_BOARD_REROLLS).optional(),
    /** Front Office allows one post-draft replacement per run. */
    frontOfficeSwapUsed: z.boolean().optional(),
  })
  .superRefine((state, ctx) => {
    const seenPeople = new Set<string>();
    const seenVersions = new Set<string>();
    state.picks.forEach((pick, index) => {
      if (pick.pickOrdinal !== index) {
        ctx.addIssue({ code: 'custom', message: 'pick ordinals must be sequential' });
      }
      if (seenPeople.has(pick.player.playerId)) {
        ctx.addIssue({
          code: 'custom',
          message: `player ${pick.player.playerId} is on the roster twice`,
        });
      }
      seenPeople.add(pick.player.playerId);
      if (seenVersions.has(pick.player.playerVersionId)) {
        ctx.addIssue({
          code: 'custom',
          message: `player version ${pick.player.playerVersionId} is signed twice`,
        });
      }
      seenVersions.add(pick.player.playerVersionId);
    });

    const seenEntries = new Set<string>();
    const seenCommands = new Set<string>();
    const salaryByVersion = new Map<string, number>();
    for (const entry of state.spending) {
      if (seenEntries.has(entry.entryId)) {
        ctx.addIssue({ code: 'custom', message: `spending entry ${entry.entryId} appears twice` });
      }
      seenEntries.add(entry.entryId);
      if (seenCommands.has(entry.commandId)) {
        ctx.addIssue({
          code: 'custom',
          message: `command ${entry.commandId} charged more than once`,
        });
      }
      seenCommands.add(entry.commandId);
      if (entry.playerVersionId === undefined) continue;
      if (salaryByVersion.has(entry.playerVersionId)) {
        ctx.addIssue({
          code: 'custom',
          message: `player version ${entry.playerVersionId} is paid twice`,
        });
      }
      salaryByVersion.set(entry.playerVersionId, entry.dollars);
    }

    for (const pick of state.picks) {
      const paid = salaryByVersion.get(pick.player.playerVersionId);
      if (paid === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `pick ${String(pick.pickOrdinal)} has no salary entry`,
        });
      } else if (paid !== pick.salaryDollars) {
        ctx.addIssue({
          code: 'custom',
          message: `pick ${String(pick.pickOrdinal)} salary does not match its spending entry`,
        });
      }
    }
    if (salaryByVersion.size !== state.picks.length) {
      ctx.addIssue({ code: 'custom', message: 'salary entries and roster picks must correspond' });
    }

    const seenReports = new Set<string>();
    const seenReportTargets = new Set<string>();
    const seenReportCommands = new Set<string>();
    for (const report of state.reports ?? []) {
      if (seenReports.has(report.reportId)) {
        ctx.addIssue({ code: 'custom', message: `report ${report.reportId} appears twice` });
      }
      seenReports.add(report.reportId);
      if (report.purchasedRevision > state.revision) {
        ctx.addIssue({ code: 'custom', message: 'a report cannot be purchased in the future' });
      }
      const targetKey = fullCourtReportTargetKey(report.target);
      if (seenReportTargets.has(targetKey)) {
        ctx.addIssue({ code: 'custom', message: `report target ${targetKey} is owned twice` });
      }
      seenReportTargets.add(targetKey);
      if (seenReportCommands.has(report.commandId)) {
        ctx.addIssue({ code: 'custom', message: 'one command cannot buy two reports' });
      }
      seenReportCommands.add(report.commandId);
      const charge = state.spending.find((entry) => entry.commandId === report.commandId);
      if (
        charge === undefined ||
        charge.kind !== 'scouting' ||
        charge.entryId !== report.reportId ||
        charge.dollars !== report.priceDollars
      ) {
        ctx.addIssue({
          code: 'custom',
          message: `report ${report.reportId} has no matching War Chest charge`,
        });
      }
    }

    if (state.perkOffers !== undefined && (state.reports?.length ?? 0) > FULL_COURT_MAX_PERKS) {
      ctx.addIssue({
        code: 'custom',
        message: `a run may buy at most ${String(FULL_COURT_MAX_PERKS)} perks`,
      });
    }

    const rosterLimit = fullCourtRosterLimit(state.variant);
    if (state.picks.length > rosterLimit) {
      ctx.addIssue({
        code: 'custom',
        message: `a ${state.variant} roster holds at most ${String(rosterLimit)} players`,
      });
    }

    const payroll = state.picks.reduce((total, pick) => total + pick.salaryDollars, 0);
    if (payroll > state.money.hardLimitDollars) {
      ctx.addIssue({
        code: 'custom',
        message: `payroll $${String(payroll)} exceeds the hard limit`,
      });
    }

    const spent = state.spending.reduce((total, entry) => total + entry.dollars, 0);
    // Sandbox salaries are informational only; its chest is a perk allowance.
    const charged =
      state.variant === 'sandbox'
        ? state.spending
            .filter((entry) => entry.kind === 'scouting')
            .reduce((total, entry) => total + entry.dollars, 0)
        : spent;
    if (charged > state.money.startingWarChestDollars) {
      ctx.addIssue({
        code: 'custom',
        message: `spending $${String(charged)} exceeds the War Chest`,
      });
    }

    if (state.stage === 'complete' && state.picks.length < FULL_COURT_MIN_ROSTER_SIZE) {
      ctx.addIssue({
        code: 'custom',
        message: 'a confirmed roster requires at least six players',
      });
    }
  });
export type FullCourtDraftState = z.infer<typeof fullCourtDraftStateSchema>;

export const fullCourtCreateDraftCommandSchema = z.object({
  command: z.literal('create-full-court-draft'),
  commandId: commandIdSchema,
  runId: idSchema,
  runSeed: seedSchema,
  variant: fullCourtVariantSchema,
  catalog: capRushCatalogSourceSchema,
  money: fullCourtMoneyConfigSchema.optional(),
});
export type FullCourtCreateDraftCommand = z.infer<typeof fullCourtCreateDraftCommandSchema>;

export const fullCourtPickPlayerCommandSchema = z.object({
  command: z.literal('pick-full-court-player'),
  commandId: commandIdSchema,
  runId: idSchema,
  expectedRevision: z.number().int().nonnegative(),
  playerVersionId: playerVersionIdSchema,
});
export type FullCourtPickPlayerCommand = z.infer<typeof fullCourtPickPlayerCommandSchema>;

export const fullCourtRemovePlayerCommandSchema = z.object({
  command: z.literal('remove-full-court-player'),
  commandId: commandIdSchema,
  runId: idSchema,
  expectedRevision: z.number().int().nonnegative(),
  playerVersionId: playerVersionIdSchema,
});
export type FullCourtRemovePlayerCommand = z.infer<typeof fullCourtRemovePlayerCommandSchema>;

export const fullCourtFinishDraftCommandSchema = z.object({
  command: z.literal('finish-full-court-draft'),
  commandId: commandIdSchema,
  runId: idSchema,
  expectedRevision: z.number().int().nonnegative(),
});
export type FullCourtFinishDraftCommand = z.infer<typeof fullCourtFinishDraftCommandSchema>;

export const fullCourtPurchaseReportCommandSchema = z.object({
  command: z.literal('purchase-full-court-report'),
  commandId: commandIdSchema,
  runId: idSchema,
  expectedRevision: z.number().int().nonnegative(),
  target: fullCourtReportTargetSchema,
});
export type FullCourtPurchaseReportCommand = z.infer<typeof fullCourtPurchaseReportCommandSchema>;

export const fullCourtRerollPerkOffersCommandSchema = z.object({
  command: z.literal('reroll-full-court-perk-offers'),
  commandId: commandIdSchema,
  runId: idSchema,
  expectedRevision: z.number().int().nonnegative(),
});
export type FullCourtRerollPerkOffersCommand = z.infer<
  typeof fullCourtRerollPerkOffersCommandSchema
>;

export const fullCourtRerollDraftOfferCommandSchema = z.object({
  command: z.literal('reroll-full-court-draft-offer'),
  commandId: commandIdSchema,
  runId: idSchema,
  expectedRevision: z.number().int().nonnegative(),
});
export type FullCourtRerollDraftOfferCommand = z.infer<
  typeof fullCourtRerollDraftOfferCommandSchema
>;

export const fullCourtSwapPlayerCommandSchema = z.object({
  command: z.literal('swap-full-court-player'),
  commandId: commandIdSchema,
  runId: idSchema,
  expectedRevision: z.number().int().nonnegative(),
  outPlayerVersionId: playerVersionIdSchema,
  inPlayerVersionId: playerVersionIdSchema,
});
export type FullCourtSwapPlayerCommand = z.infer<typeof fullCourtSwapPlayerCommandSchema>;

export const fullCourtCommandSchema = z.discriminatedUnion('command', [
  fullCourtCreateDraftCommandSchema,
  fullCourtPickPlayerCommandSchema,
  fullCourtRemovePlayerCommandSchema,
  fullCourtFinishDraftCommandSchema,
  fullCourtPurchaseReportCommandSchema,
  fullCourtRerollPerkOffersCommandSchema,
  fullCourtRerollDraftOfferCommandSchema,
  fullCourtSwapPlayerCommandSchema,
]);
export type FullCourtCommand = z.infer<typeof fullCourtCommandSchema>;

export const fullCourtCommandRejectionCodeSchema = z.enum([
  'run-mismatch',
  'stale-revision',
  'command-conflict',
  'phase-mismatch',
  'catalog-mismatch',
  'player-unavailable',
  'duplicate-player',
  'roster-full',
  'budget-rejected',
  'player-not-rostered',
  'roster-too-small',
  'report-owned',
  'report-unavailable',
  'perk-limit',
  'perk-not-offered',
  'swap-unavailable',
]);
export type FullCourtCommandRejectionCode = z.infer<typeof fullCourtCommandRejectionCodeSchema>;

export const fullCourtCommandResultSchema = z.object({
  schemaVersion: z.literal(FULL_COURT_DRAFT_SCHEMA_VERSION),
  commandId: commandIdSchema,
  runId: idSchema,
  status: z.enum(['accepted', 'rejected']),
  revisionBefore: z.number().int().nonnegative(),
  revisionAfter: z.number().int().nonnegative(),
  stateDigest: fullCourtDigestSchema,
  rejection: z
    .object({
      code: fullCourtCommandRejectionCodeSchema,
      message: z.string().min(1).max(320),
    })
    .nullable(),
});
export type FullCourtCommandResult = z.infer<typeof fullCourtCommandResultSchema>;
