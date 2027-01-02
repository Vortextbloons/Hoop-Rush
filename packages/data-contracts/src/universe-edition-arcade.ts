import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, idSchema, playerIdSchema, seedSchema, seasonKeySchema } from './ids.ts';
import { slotIndexSchema } from './lineup.ts';
import { playerVersionIdSchema } from './season-identity.ts';
import { eraSimulationProfileSchema } from './era-sim-profile.ts';
import { classicDraftStateSchema } from './classic.ts';
import { havocCardIdSchema, havocDraftStateSchema, havocOfferIdSchema } from './havoc-draft.ts';
import { positionSchema } from './positions.ts';
import { madeAttemptedBoxSchema } from './schema-primitives.ts';
import { universeMutationIdSchema, universeParticipantIdSchema } from './universe-edition-identity.ts';
import {
  universeDigestSchema,
  universeCpuPrecomputeSchema,
  universeGameResultSchema,
  universeLeagueLockSchema,
  universeRegularGamePlanSchema,
} from './universe-edition-game.ts';
import { universeLeagueProjectionSchema } from './universe-edition-league.ts';
import { universeRuleSnapshotSchema } from './universe-edition-rules.ts';
import {
  UNIVERSE_ARCADE_STATE_VERSION,
  UNIVERSE_MAX_DRAFT_PICKS,
  UNIVERSE_PLAYOFF_ROUNDS,
  UNIVERSE_REGULAR_SEASON_ROUNDS,
} from './universe-edition-versions.ts';

export const universeEditionSandboxPlacementSchema = z
  .object({ playerVersionId: playerVersionIdSchema, slotIndex: slotIndexSchema })
  .strict();
export type UniverseEditionSandboxPlacement = z.infer<typeof universeEditionSandboxPlacementSchema>;

export const universeEditionSandboxDraftStateSchema = z
  .object({
    schemaVersion: z.literal(UNIVERSE_ARCADE_STATE_VERSION),
    placements: z.array(universeEditionSandboxPlacementSchema).max(UNIVERSE_MAX_DRAFT_PICKS),
  })
  .strict()
  .superRefine((state, ctx) => {
    if (new Set(state.placements.map((entry) => entry.playerVersionId)).size !== state.placements.length) {
      addIssue(ctx, ['placements'], 'sandbox placements must use distinct player versions');
    }
    if (new Set(state.placements.map((entry) => entry.slotIndex)).size !== state.placements.length) {
      addIssue(ctx, ['placements'], 'sandbox placements must occupy distinct slots');
    }
  });
export type UniverseEditionSandboxDraftState = z.infer<typeof universeEditionSandboxDraftStateSchema>;

export const universeEditionArcadeDraftSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('classic'), draft: classicDraftStateSchema }).strict(),
  z.object({ kind: z.literal('sandbox'), draft: universeEditionSandboxDraftStateSchema }).strict(),
  z.object({ kind: z.literal('havoc'), draft: havocDraftStateSchema }).strict(),
]);
export type UniverseEditionArcadeDraft = z.infer<typeof universeEditionArcadeDraftSchema>;

const signedBoxSchema = z.object({ made: z.number().int(), attempted: z.number().int() }).strict();
const nonnegativeInt = z.number().int().nonnegative();
const signedInt = z.number().int();

export const universeEditionHavocParticipantTotalsSchema = z
  .object({
    gamesPlayed: nonnegativeInt.max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    minutes: nonnegativeInt,
    points: signedInt,
    fieldGoals: madeAttemptedBoxSchema,
    threes: madeAttemptedBoxSchema,
    freeThrows: madeAttemptedBoxSchema,
    rebounds: z.object({ total: nonnegativeInt, offensive: nonnegativeInt, defensive: nonnegativeInt }).strict(),
    assists: nonnegativeInt,
    steals: nonnegativeInt,
    blocks: nonnegativeInt,
    turnovers: nonnegativeInt,
    fouls: nonnegativeInt,
    adjustments: signedInt,
  })
  .strict()
  .superRefine((totals, ctx) => {
    if (totals.rebounds.total !== totals.rebounds.offensive + totals.rebounds.defensive) {
      addIssue(ctx, ['rebounds'], 'totals rebounds must equal offensive + defensive');
    }
    if (totals.fieldGoals.made > totals.fieldGoals.attempted) addIssue(ctx, ['fieldGoals'], 'made field goals exceed attempts');
    if (totals.threes.made > totals.threes.attempted) addIssue(ctx, ['threes'], 'made threes exceed attempts');
    if (totals.freeThrows.made > totals.freeThrows.attempted) addIssue(ctx, ['freeThrows'], 'made free throws exceed attempts');
  });
export type UniverseEditionHavocParticipantTotals = z.infer<typeof universeEditionHavocParticipantTotalsSchema>;

export const universeEditionHavocStatDeltaSchema = z
  .object({
    gamesPlayed: signedInt,
    minutes: signedInt,
    points: signedInt,
    fieldGoals: signedBoxSchema,
    threes: signedBoxSchema,
    freeThrows: signedBoxSchema,
    rebounds: z.object({ total: signedInt, offensive: signedInt, defensive: signedInt }).strict(),
    assists: signedInt,
    steals: signedInt,
    blocks: signedInt,
    turnovers: signedInt,
    fouls: signedInt,
    adjustments: signedInt,
  })
  .strict();
export type UniverseEditionHavocStatDelta = z.infer<typeof universeEditionHavocStatDeltaSchema>;

export const universeEditionHavocParticipantComparisonSchema = z
  .object({
    slotIndex: slotIndexSchema,
    slot: positionSchema,
    sourcePlayerId: playerIdSchema,
    playerVersionId: playerVersionIdSchema,
    displayName: z.string().min(1).max(96),
    mutationIds: z.array(universeMutationIdSchema).max(3),
    mutatedParticipantId: universeParticipantIdSchema,
    baselineParticipantId: universeParticipantIdSchema,
    mutated: universeEditionHavocParticipantTotalsSchema,
    baseline: universeEditionHavocParticipantTotalsSchema,
    deltas: universeEditionHavocStatDeltaSchema,
  })
  .strict();
export type UniverseEditionHavocParticipantComparison = z.infer<typeof universeEditionHavocParticipantComparisonSchema>;

export const universeEditionHavocArmSummarySchema = z
  .object({
    wins: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    losses: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    pointsFor: signedInt,
    pointsAgainst: signedInt,
    differential: signedInt,
    adjustments: signedInt,
  })
  .strict()
  .superRefine((arm, ctx) => {
    if (arm.wins + arm.losses !== UNIVERSE_REGULAR_SEASON_ROUNDS) {
      addIssue(ctx, ['wins'], `comparison arms must cover ${String(UNIVERSE_REGULAR_SEASON_ROUNDS)} games`);
    }
    if (arm.differential !== arm.pointsFor - arm.pointsAgainst) {
      addIssue(ctx, ['differential'], 'differential must match points for and against');
    }
  });
export type UniverseEditionHavocArmSummary = z.infer<typeof universeEditionHavocArmSummarySchema>;

export const universeEditionHavocMatchedGameSchema = z
  .object({
    round: z.number().int().min(1).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    gameId: z.string().min(1).max(80),
    opponentTeamId: franchiseIdSchema,
    userHome: z.boolean(),
    seed: seedSchema,
    mutated: z
      .object({ userScore: signedInt, opponentScore: signedInt, outcome: z.enum(['win', 'loss']), resultDigest: universeDigestSchema })
      .strict(),
    baseline: z
      .object({ userScore: signedInt, opponentScore: signedInt, outcome: z.enum(['win', 'loss']), resultDigest: universeDigestSchema })
      .strict(),
    deltas: z.object({ pointsFor: signedInt, pointsAgainst: signedInt, margin: signedInt }).strict(),
    flips: z.object({ mutatedWinBaselineLoss: z.boolean(), baselineWinMutatedLoss: z.boolean() }).strict(),
  })
  .strict()
  .superRefine((game, ctx) => {
    if (game.mutated.userScore === game.mutated.opponentScore) addIssue(ctx, ['mutated'], 'mutated games cannot end tied');
    if (game.baseline.userScore === game.baseline.opponentScore) addIssue(ctx, ['baseline'], 'baseline games cannot end tied');
    const expectedMutated = game.mutated.userScore > game.mutated.opponentScore ? 'win' : 'loss';
    if (game.mutated.outcome !== expectedMutated) addIssue(ctx, ['mutated', 'outcome'], 'mutated outcome must match the score');
    const expectedBaseline = game.baseline.userScore > game.baseline.opponentScore ? 'win' : 'loss';
    if (game.baseline.outcome !== expectedBaseline) addIssue(ctx, ['baseline', 'outcome'], 'baseline outcome must match the score');
    if (game.deltas.pointsFor !== game.mutated.userScore - game.baseline.userScore) {
      addIssue(ctx, ['deltas', 'pointsFor'], 'points-for delta must match the paired scores');
    }
    if (game.deltas.pointsAgainst !== game.mutated.opponentScore - game.baseline.opponentScore) {
      addIssue(ctx, ['deltas', 'pointsAgainst'], 'points-against delta must match the paired scores');
    }
    if (
      game.flips.mutatedWinBaselineLoss !== (game.mutated.outcome === 'win' && game.baseline.outcome === 'loss') ||
      game.flips.baselineWinMutatedLoss !== (game.baseline.outcome === 'win' && game.mutated.outcome === 'loss')
    ) {
      addIssue(ctx, ['flips'], 'flip flags must match the paired outcomes');
    }
  });
export type UniverseEditionHavocMatchedGame = z.infer<typeof universeEditionHavocMatchedGameSchema>;

export const universeEditionHavocComparisonSchema = z
  .object({
    version: z.literal(UNIVERSE_ARCADE_STATE_VERSION),
    mutated: universeEditionHavocArmSummarySchema,
    baseline: universeEditionHavocArmSummarySchema,
    winsDelta: signedInt,
    differentialDelta: signedInt,
    games: z.array(universeEditionHavocMatchedGameSchema).length(UNIVERSE_REGULAR_SEASON_ROUNDS),
    participants: z.array(universeEditionHavocParticipantComparisonSchema).length(UNIVERSE_MAX_DRAFT_PICKS),
  })
  .strict()
  .superRefine((comparison, ctx) => {
    if (comparison.winsDelta !== comparison.mutated.wins - comparison.baseline.wins) {
      addIssue(ctx, ['winsDelta'], 'wins delta must match the arm records');
    }
    if (comparison.differentialDelta !== comparison.mutated.differential - comparison.baseline.differential) {
      addIssue(ctx, ['differentialDelta'], 'differential delta must match the arm differentials');
    }
    comparison.games.forEach((game, index) => {
      if (game.round !== index + 1) addIssue(ctx, ['games', index, 'round'], 'matched games must be chronological');
    });
    const slots = comparison.participants.map((entry) => entry.slotIndex).sort();
    if (slots.join(',') !== '0,1,2,3,4') {
      addIssue(ctx, ['participants'], 'participant comparisons must cover all five slots exactly once');
    }
  });
export type UniverseEditionHavocComparison = z.infer<typeof universeEditionHavocComparisonSchema>;

export const universeEditionHavocComparisonStatusSchema = z.enum(['not-started', 'complete', 'unavailable']);
export type UniverseEditionHavocComparisonStatus = z.infer<typeof universeEditionHavocComparisonStatusSchema>;

export const universeEditionArcadeHavocStateSchema = z
  .object({
    comparisonStatus: universeEditionHavocComparisonStatusSchema,
    baselineUserResults: z.array(universeGameResultSchema).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    comparison: universeEditionHavocComparisonSchema.nullable(),
  })
  .strict()
  .superRefine((havoc, ctx) => {
    if (havoc.comparisonStatus === 'complete') {
      if (havoc.baselineUserResults.length !== UNIVERSE_REGULAR_SEASON_ROUNDS) {
        addIssue(ctx, ['baselineUserResults'], 'completed comparisons require 82 baseline user results');
      }
      if (havoc.comparison === null) addIssue(ctx, ['comparison'], 'completed comparisons require a comparison summary');
      havoc.baselineUserResults.forEach((result, index) => {
        if (result.phase !== 'regular' || !result.isUserGame || result.round !== index + 1) {
          addIssue(ctx, ['baselineUserResults', index], 'baseline user results must be chronological regular-season user games');
        }
      });
      return;
    }
    if (havoc.baselineUserResults.length !== 0) {
      addIssue(ctx, ['baselineUserResults'], 'incomplete comparisons cannot store baseline results');
    }
    if (havoc.comparison !== null) {
      addIssue(ctx, ['comparison'], 'incomplete comparisons cannot carry a comparison summary');
    }
  });
export type UniverseEditionArcadeHavocState = z.infer<typeof universeEditionArcadeHavocStateSchema>;

export const universeEditionArcadePhaseSchema = z.enum(['draft', 'regular-season', 'playoffs', 'complete']);
export type UniverseEditionArcadePhase = z.infer<typeof universeEditionArcadePhaseSchema>;

export const universeEditionArcadeRunStateSchema = z
  .object({
    schemaVersion: z.literal(UNIVERSE_ARCADE_STATE_VERSION),
    runId: idSchema,
    revision: z.number().int().nonnegative(),
    presetId: z.enum(['classic', 'sandbox', 'havoc']),
    runSeed: seedSchema,
    seasonKey: seasonKeySchema,
    dataVersion: z.string().min(1).max(64),
    userTeamId: franchiseIdSchema,
    rules: universeRuleSnapshotSchema,
    profile: eraSimulationProfileSchema,
    phase: universeEditionArcadePhaseSchema,
    draft: universeEditionArcadeDraftSchema,
    league: universeLeagueLockSchema.nullable(),
    cpuPrecompute: universeCpuPrecomputeSchema.nullable(),
    userResults: z.array(universeGameResultSchema).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    revealedThroughRound: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    playoffResults: z.array(universeGameResultSchema).max(120),
    revealedThroughPlayoffRound: z.number().int().min(0).max(UNIVERSE_PLAYOFF_ROUNDS),
    havoc: universeEditionArcadeHavocStateSchema.optional(),
  })
  .strict()
  .superRefine((state, ctx) => {
    if (state.draft.kind !== state.presetId) {
      addIssue(ctx, ['draft'], `${state.presetId} runs require a ${state.presetId} draft state`);
    }
    if (state.presetId === 'havoc') {
      if (state.havoc === undefined) {
        addIssue(ctx, ['havoc'], 'havoc runs require havoc comparison state');
      }
      if (state.rules.rules.roster.draftFormat !== 'havoc-roll') {
        addIssue(ctx, ['rules', 'roster', 'draftFormat'], 'havoc runs require the havoc-roll draft format');
      }
      if (!state.rules.rules.arcade.mutations) {
        addIssue(ctx, ['rules', 'arcade', 'mutations'], 'havoc runs require arcade mutations');
      }
      if (state.havoc !== undefined) {
        if (state.rules.rules.arcade.comparisonBaseline === true && state.havoc.comparisonStatus === 'unavailable') {
          addIssue(ctx, ['havoc', 'comparisonStatus'], 'enabled comparison baselines cannot be marked unavailable');
        }
        if (state.rules.rules.arcade.comparisonBaseline === false && state.havoc.comparisonStatus !== 'unavailable') {
          addIssue(ctx, ['havoc', 'comparisonStatus'], 'disabled comparison baselines must be marked unavailable');
        }
        if (state.havoc.comparisonStatus === 'complete') {
          if (state.revealedThroughRound !== UNIVERSE_REGULAR_SEASON_ROUNDS) {
            addIssue(ctx, ['havoc', 'comparisonStatus'], 'havoc comparison requires a completed regular season');
          }
          const baselineResults = state.havoc.baselineUserResults;
          if (baselineResults.length !== UNIVERSE_REGULAR_SEASON_ROUNDS) {
            addIssue(ctx, ['havoc', 'baselineUserResults'], 'havoc comparison requires 82 baseline user results');
          }
          for (let index = 0; index < baselineResults.length; index += 1) {
            const baseline = baselineResults[index];
            const mutated = state.userResults[index];
            if (baseline === undefined || mutated === undefined) continue;
            if (
              baseline.gameId !== mutated.gameId ||
              baseline.seed !== mutated.seed ||
              baseline.round !== mutated.round ||
              baseline.slot !== mutated.slot ||
              baseline.homeTeamId !== mutated.homeTeamId ||
              baseline.awayTeamId !== mutated.awayTeamId
            ) {
              addIssue(ctx, ['havoc', 'baselineUserResults', index], 'baseline user results must match the mutated schedule and seeds');
            }
          }
        }
      }
    } else if (state.havoc !== undefined) {
      addIssue(ctx, ['havoc'], `${state.presetId} runs cannot carry havoc comparison state`);
    }
    if (state.profile.dataVersion !== state.dataVersion) {
      addIssue(ctx, ['profile', 'dataVersion'], 'profile dataVersion must match the run data version');
    }
    if (state.cpuPrecompute !== null) {
      if (state.cpuPrecompute.profileVersion !== state.profile.profileVersion) {
        addIssue(ctx, ['cpuPrecompute'], 'CPU precompute profile version must match the run profile');
      }
      if (state.cpuPrecompute.rulesDigest !== state.rules.digest) {
        addIssue(ctx, ['cpuPrecompute'], 'CPU precompute rules digest must match the run rules');
      }
      if (state.cpuPrecompute.engineVersion.length === 0) {
        addIssue(ctx, ['cpuPrecompute'], 'CPU precompute requires an engine version');
      }
    }
    if (state.phase === 'draft') {
      if (state.league !== null) addIssue(ctx, ['league'], 'draft-phase runs cannot carry a locked league');
      if (state.userResults.length > 0 || state.revealedThroughRound > 0) {
        addIssue(ctx, ['revealedThroughRound'], 'draft-phase runs cannot reveal regular-season games');
      }
      if (state.playoffResults.length > 0 || state.revealedThroughPlayoffRound > 0) {
        addIssue(ctx, ['revealedThroughPlayoffRound'], 'draft-phase runs cannot carry playoff results');
      }
      return;
    }
    if (state.league === null) {
      addIssue(ctx, ['league'], 'post-draft runs require a locked league');
    } else {
      if (state.league.presetId !== state.presetId) addIssue(ctx, ['league', 'presetId'], 'locked league preset must match the run');
      if (state.league.runId !== state.runId || state.league.runSeed !== state.runSeed) {
        addIssue(ctx, ['league'], 'locked league identity must match the run');
      }
      if (state.league.rules.digest !== state.rules.digest) {
        addIssue(ctx, ['rules'], 'run rules must match the locked league rules');
      }
      if (state.league.scheduleDigest !== state.cpuPrecompute?.scheduleDigest) {
        addIssue(ctx, ['cpuPrecompute'], 'CPU precompute schedule must match the locked league schedule');
      }
    }
    if (state.cpuPrecompute === null) {
      addIssue(ctx, ['cpuPrecompute'], 'post-draft five-player runs require CPU precompute');
    }
    if (state.userResults.length !== state.revealedThroughRound) {
      addIssue(ctx, ['userResults'], 'user results must cover every revealed round exactly once');
    }
    for (const [index, result] of state.userResults.entries()) {
      if (result.phase !== 'regular' || !result.isUserGame || result.round !== index + 1) {
        addIssue(ctx, ['userResults', index], 'user results must be chronological regular-season user games');
      }
    }
    if (state.phase === 'regular-season' && state.revealedThroughPlayoffRound !== 0) {
      addIssue(ctx, ['revealedThroughPlayoffRound'], 'regular-season runs cannot reveal playoff rounds');
    }
    if ((state.phase === 'playoffs' || state.phase === 'complete') && state.revealedThroughRound !== UNIVERSE_REGULAR_SEASON_ROUNDS) {
      addIssue(ctx, ['revealedThroughRound'], 'playoffs require a completed regular season');
    }
  });
export type UniverseEditionArcadeRunState = z.infer<typeof universeEditionArcadeRunStateSchema>;

export const universeEditionArcadeCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('classic-reroll'), axis: z.enum(['franchise', 'era']) }).strict(),
  z.object({ kind: z.literal('classic-pick'), playerId: playerIdSchema, slotIndex: slotIndexSchema }).strict(),
  z.object({ kind: z.literal('classic-reposition'), playerId: playerIdSchema, slotIndex: slotIndexSchema }).strict(),
  z.object({ kind: z.literal('classic-lock') }).strict(),
  z.object({ kind: z.literal('sandbox-add'), playerVersionId: playerVersionIdSchema, slotIndex: slotIndexSchema }).strict(),
  z.object({ kind: z.literal('sandbox-remove'), playerVersionId: playerVersionIdSchema }).strict(),
  z.object({ kind: z.literal('sandbox-set-slot'), playerVersionId: playerVersionIdSchema, slotIndex: slotIndexSchema }).strict(),
  z.object({ kind: z.literal('sandbox-reorder'), playerVersionId: playerVersionIdSchema, slotIndex: slotIndexSchema }).strict(),
  z.object({ kind: z.literal('sandbox-lock') }).strict(),
  z.object({ kind: z.literal('havoc-reroll-offer'), offerId: havocOfferIdSchema.optional() }).strict(),
  z.object({ kind: z.literal('havoc-pick-card'), cardId: havocCardIdSchema, offerId: havocOfferIdSchema.optional() }).strict(),
  z.object({ kind: z.literal('havoc-lock-lineup') }).strict(),
  z.object({ kind: z.literal('havoc-run-comparison') }).strict(),
  z.object({ kind: z.literal('advance-rounds'), rounds: z.number().int().min(1).max(UNIVERSE_REGULAR_SEASON_ROUNDS) }).strict(),
  z.object({ kind: z.literal('advance-playoffs'), rounds: z.number().int().min(1).max(UNIVERSE_PLAYOFF_ROUNDS) }).strict(),
]);
export type UniverseEditionArcadeCommand = z.infer<typeof universeEditionArcadeCommandSchema>;

export const universeEditionArcadeRejectionCodeSchema = z.enum([
  'phase-mismatch',
  'wrong-draft',
  'illegal-move',
  'catalog-missing',
  'lock-incomplete',
  'lock-illegal',
  'revision-mismatch',
  'invalid-state',
]);
export type UniverseEditionArcadeRejectionCode = z.infer<typeof universeEditionArcadeRejectionCodeSchema>;

export const universeEditionArcadeCommandResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), state: universeEditionArcadeRunStateSchema }).strict(),
  z
    .object({
      ok: z.literal(false),
      code: universeEditionArcadeRejectionCodeSchema,
      message: z.string().min(1).max(320),
      state: universeEditionArcadeRunStateSchema,
    })
    .strict(),
]);
export type UniverseEditionArcadeCommandResult = z.infer<typeof universeEditionArcadeCommandResultSchema>;

export const universeEditionArcadeCreateInputSchema = z
  .object({
    runId: idSchema,
    presetId: z.enum(['classic', 'sandbox', 'havoc']),
    runSeed: seedSchema,
    seasonKey: seasonKeySchema,
    dataVersion: z.string().min(1).max(64),
    userTeamId: franchiseIdSchema.optional(),
    profile: eraSimulationProfileSchema,
    rules: universeRuleSnapshotSchema,
    classicVariant: z.enum(['ratings', 'ball-knowledge']).optional(),
  })
  .strict();
export type UniverseEditionArcadeCreateInput = z.infer<typeof universeEditionArcadeCreateInputSchema>;

export const universeEditionArcadeUserRecordSchema = z
  .object({
    wins: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    losses: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
  })
  .strict();

export const universeEditionArcadeSummarySchema = z
  .object({
    runId: idSchema,
    revision: z.number().int().nonnegative(),
    presetId: z.enum(['classic', 'sandbox', 'havoc']),
    phase: universeEditionArcadePhaseSchema,
    seasonKey: seasonKeySchema,
    userTeamId: franchiseIdSchema,
    revealedThroughRound: z.number().int().min(0).max(UNIVERSE_REGULAR_SEASON_ROUNDS),
    revealedThroughPlayoffRound: z.number().int().min(0).max(UNIVERSE_PLAYOFF_ROUNDS),
    userRecord: universeEditionArcadeUserRecordSchema,
    nextUserGame: universeRegularGamePlanSchema.nullable(),
    projection: universeLeagueProjectionSchema.nullable(),
    cpuPrecomputeDigest: universeDigestSchema.nullable(),
    havoc: z
      .object({ comparisonStatus: universeEditionHavocComparisonStatusSchema, comparison: universeEditionHavocComparisonSchema.nullable() })
      .strict()
      .optional(),
    stateDigest: universeDigestSchema,
  })
  .strict();
export type UniverseEditionArcadeSummary = z.infer<typeof universeEditionArcadeSummarySchema>;
