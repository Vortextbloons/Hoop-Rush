import { z } from 'zod';
import { addIssue } from './validation-issue.ts';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { positionSchema } from './positions.ts';
import { pickProtectionSchema } from './draft-lab.ts';
import { NBA_REGULAR_SEASON_GAMES_PER_TEAM } from './nba-league-format.ts';
import { universeDemandStageSchema } from './universe-player.ts';

export const TRADE_SCHEMA_VERSION = 1 as const;
export const TRADE_MAX_PICK_YEARS_OUT = 5 as const;

export const tradeContractSchema = z.object({
  salaryDollars: z.number().int().nonnegative(),
  yearsRemaining: z.number().int().min(1).max(5),
  rookieScale: z.boolean(),
  option: z.boolean(),
  birdRights: z.boolean(),
  /** Optional modern contract details; absent on legacy snapshots/saves. */
  optionType: z.enum(['none', 'team', 'player', 'early-termination']).optional(),
  noTradeClause: z.boolean().optional(),
  /** Season the contract was signed (December-15 lock input); absent on legacy snapshots. */
  signedSeasonKey: seasonKeySchema.optional(),
});
export const tradePlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: z.string().min(1).max(96),
  teamId: franchiseIdSchema,
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(40).max(100),
  positions: z.array(positionSchema).min(1).max(5),
  contract: tradeContractSchema,
  yearsOfService: z.number().int().min(0).max(30).optional(),
  /**
   * Optional Franchise Universe market context (absent on Cap Rush/legacy
   * snapshots, where valuation stays neutral): ceiling-blind pricing was
   * making can't-miss prospects and finished products trade identically.
   */
  potentialOverall: z.number().int().min(40).max(100).optional(),
  peakOverall: z.number().int().min(40).max(100).optional(),
  durabilityRating: z.number().int().min(0).max(100).optional(),
  impactIndex: z.number().min(-25).max(25).optional(),
  demandStage: universeDemandStageSchema.optional(),
  /** Primary position (playable list alone loses it); absent on legacy snapshots. */
  primaryPosition: positionSchema.optional(),
  /**
   * Games remaining on the current injury (Franchise Universe health record;
   * absent = healthy/neural for legacy snapshots). Drives injury-aware
   * valuation discounts by buyer timeline and contract control.
   */
  injuryGamesRemaining: z.number().int().min(0).max(200).optional(),
});
export type TradePlayer = z.infer<typeof tradePlayerSchema>;

export const tradePickRoundSchema = z.union([z.literal(1), z.literal(2)]);
export type TradePickRound = z.infer<typeof tradePickRoundSchema>;

const tradeAssetIdSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9._:-]*$/);

export const tradeDraftPickAssetSchema = z.object({
  assetId: tradeAssetIdSchema,
  kind: z.literal('pick'),
  originalTeamId: franchiseIdSchema,
  round: tradePickRoundSchema,
  year: z.number().int().min(1900).max(2100),
  protection: pickProtectionSchema,
});
export const tradePickSwapAssetSchema = z.object({
  assetId: tradeAssetIdSchema,
  kind: z.literal('swap'),
  counterpartyTeamId: franchiseIdSchema,
  round: tradePickRoundSchema,
  year: z.number().int().min(1900).max(2100),
  protection: pickProtectionSchema,
});
export const tradeDraftAssetSchema = z.discriminatedUnion('kind', [tradeDraftPickAssetSchema, tradePickSwapAssetSchema]);
export type TradeDraftAsset = z.infer<typeof tradeDraftAssetSchema>;

export const tradeTeamSchema = z
  .object({
    teamId: franchiseIdSchema,
    displayName: z.string().min(1).max(96),
    wins: z.number().int().min(0).max(NBA_REGULAR_SEASON_GAMES_PER_TEAM),
    losses: z.number().int().min(0).max(NBA_REGULAR_SEASON_GAMES_PER_TEAM),
    draftAssets: z.array(tradeDraftAssetSchema).max(64),
  })
  .superRefine((team, ctx) => {
    if (team.wins + team.losses !== NBA_REGULAR_SEASON_GAMES_PER_TEAM) {
      addIssue(ctx, `${team.teamId} must play ${String(NBA_REGULAR_SEASON_GAMES_PER_TEAM)} games`);
    }
    for (const asset of team.draftAssets) {
      if (asset.kind === 'swap' && asset.counterpartyTeamId === team.teamId) {
        addIssue(ctx, `swap ${asset.assetId} cannot have ${team.teamId} as its counterparty`);
      }
    }
  });
export type TradeTeam = z.infer<typeof tradeTeamSchema>;

export const tradeApronThresholdsSchema = z.object({
  salaryCapDollars: z.number().int().positive(),
  firstApronDollars: z.number().int().positive(),
  secondApronDollars: z.number().int().positive(),
});
export const tradeLeagueSnapshotSchema = z
  .object({
    schemaVersion: z.literal(TRADE_SCHEMA_VERSION),
    seasonYear: z.number().int().min(1900).max(2100),
    apronThresholds: tradeApronThresholdsSchema.optional(),
    /** Draft assets frozen by the second-apron pick penalty; they cannot be traded. */
    frozenPickAssetIds: z.array(tradeAssetIdSchema).max(64).optional(),
    /**
     * December-15 lock context (Franchise Universe snapshots only, present
     * after the opening-season rollover): players whose contract
     * signedSeasonKey matches cannot be traded before currentSlot 25.
     */
    seasonKey: seasonKeySchema.optional(),
    currentSlot: z.number().int().min(0).max(82).optional(),
    teams: z.array(tradeTeamSchema).min(2).max(30),
    players: z.array(tradePlayerSchema).min(1),
  })
  .superRefine((snapshot, ctx) => {
    const teamIds = new Set<string>();
    for (const team of snapshot.teams) {
      if (teamIds.has(team.teamId)) {
        addIssue(ctx, `duplicate team ${team.teamId}`);
      }
      teamIds.add(team.teamId);
    }

    const playerIds = new Set<string>();
    for (const player of snapshot.players) {
      if (playerIds.has(player.playerId)) {
        addIssue(ctx, `duplicate player ${player.playerId}`);
      }
      playerIds.add(player.playerId);
      if (!teamIds.has(player.teamId)) {
        addIssue(ctx, `player ${player.playerId} references unknown team ${player.teamId}`);
      }
    }

    const teamPlayerCounts = new Map<string, number>();
    for (const player of snapshot.players) {
      teamPlayerCounts.set(player.teamId, (teamPlayerCounts.get(player.teamId) ?? 0) + 1);
    }
    for (const team of snapshot.teams) {
      if ((teamPlayerCounts.get(team.teamId) ?? 0) === 0) {
        addIssue(ctx, `team ${team.teamId} has no players`);
      }
    }

    const assetIds = new Set<string>();
    const maxPickYear = snapshot.seasonYear + TRADE_MAX_PICK_YEARS_OUT;
    for (const team of snapshot.teams) {
      for (const asset of team.draftAssets) {
        if (assetIds.has(asset.assetId)) {
          addIssue(ctx, `duplicate draft asset ${asset.assetId}`);
        }
        assetIds.add(asset.assetId);
        if (asset.year <= snapshot.seasonYear || asset.year > maxPickYear) {
          addIssue(
            ctx,
            `draft asset ${asset.assetId} must fall within the next ${String(TRADE_MAX_PICK_YEARS_OUT)} drafts (${String(snapshot.seasonYear + 1)}-${String(maxPickYear)})`,
          );
        }
        if (asset.kind === 'pick' && !teamIds.has(asset.originalTeamId)) {
          addIssue(ctx, `pick ${asset.assetId} references unknown original team ${asset.originalTeamId}`);
        }
        if (asset.kind === 'swap' && !teamIds.has(asset.counterpartyTeamId)) {
          addIssue(ctx, `swap ${asset.assetId} references unknown counterparty ${asset.counterpartyTeamId}`);
        }
      }
    }

    const frozenSeen = new Set<string>();
    for (const frozenId of snapshot.frozenPickAssetIds ?? []) {
      if (frozenSeen.has(frozenId)) {
        addIssue(ctx, `duplicate frozen pick asset ${frozenId}`);
      }
      frozenSeen.add(frozenId);
      if (!assetIds.has(frozenId)) {
        addIssue(ctx, `frozen pick asset ${frozenId} is not in the snapshot`);
      }
    }
  });
export type TradeLeagueSnapshot = z.infer<typeof tradeLeagueSnapshotSchema>;

export const tradeGmPersonalitySchema = z.enum(['tank-commander', 'win-now-desperate', 'analytics-lab', 'chaos-gm', 'balanced']);
export type TradeGmPersonality = z.infer<typeof tradeGmPersonalitySchema>;

export const tradeGmAssignmentSchema = z.object({ teamId: franchiseIdSchema, personality: tradeGmPersonalitySchema });
export type TradeGmAssignment = z.infer<typeof tradeGmAssignmentSchema>;

export const tradeSideSchema = z.object({
  teamId: franchiseIdSchema,
  playerIds: z.array(playerIdSchema).max(15),
  assetIds: z.array(tradeAssetIdSchema).max(15),
});
export type TradeSide = z.infer<typeof tradeSideSchema>;

/**
 * A trade offer across two or three teams. Sides form a cycle: the pieces
 * on side `i` move to the team on side `i + 1` (wrapping around), so for
 * two teams the cycle is the classic swap and for three teams each club
 * receives the package sent by the side before it. Every side sends its
 * listed players/picks and receives its predecessor's package.
 */
export const tradeProposalSchema = z.object({ sides: z.array(tradeSideSchema).min(2).max(3) }).superRefine((proposal, ctx) => {
  const seen = new Set<string>();
  for (const side of proposal.sides) {
    if (seen.has(side.teamId)) {
      addIssue(ctx, ['sides'], `duplicate trade team ${side.teamId}`);
    }
    seen.add(side.teamId);
  }
});
export type TradeProposal = z.infer<typeof tradeProposalSchema>;

export const tradeOfferSchema = z.object({
  offerId: z.string().min(1).max(96),
  shopTeamId: franchiseIdSchema,
  partnerTeamId: franchiseIdSchema,
  partnerPersonality: tradeGmPersonalitySchema,
  proposal: tradeProposalSchema,
  returnValueToShopTeam: z.number(),
  outgoingValueFromShopTeam: z.number(),
  partnerIncomingValue: z.number(),
  partnerOutgoingValue: z.number(),
  partnerAcceptanceThreshold: z.number().positive(),
});
export type TradeOffer = z.infer<typeof tradeOfferSchema>;
