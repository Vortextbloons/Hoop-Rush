import { z } from 'zod';
import { franchiseIdSchema, playerIdSchema, seasonKeySchema } from './ids.ts';
import { tradeProposalSchema } from './trade.ts';
import { _assetIdSchema, _shortName } from './universe-core.ts';
import { _ledgerEntryBase } from './universe-coaching.ts';

export const universeTradeLedgerEntrySchema = z.object({
  ..._ledgerEntryBase,
  kind: z.literal('trade'),
  partnerTeamId: franchiseIdSchema,
  partnerTeamName: _shortName,
  outgoingPlayerNames: z.array(_shortName).max(15),
  incomingPlayerNames: z.array(_shortName).max(15),
  outgoingAssetLabels: z.array(z.string().min(1).max(120)).max(15),
  incomingAssetLabels: z.array(z.string().min(1).max(120)).max(15),
  netValueGain: z.number(),
  note: z.string().min(1).max(320),
});
export type UniverseTradeLedgerEntry = z.infer<typeof universeTradeLedgerEntrySchema>;

export const universeDraftLedgerEntrySchema = z.object({
  ..._ledgerEntryBase,
  kind: z.literal('draft-pick'),
  pickId: _assetIdSchema,
  pickNumber: z.number().int().min(1).max(60),
  round: z.union([z.literal(1), z.literal(2)]),
  prospectId: _assetIdSchema,
  prospectName: _shortName,
  teamId: franchiseIdSchema,
  teamName: _shortName,
  trueOverall: z.number().int().min(40).max(99),
  scoutedOverall: z.number().int().min(40).max(99),
  historicalPlayerId: z.string().min(1).max(80).optional(),
  note: z.string().min(1).max(320),
});
export type UniverseDraftLedgerEntry = z.infer<typeof universeDraftLedgerEntrySchema>;

export const universeGmLedgerEntrySchema = z.discriminatedUnion('kind', [
  universeTradeLedgerEntrySchema,
  universeDraftLedgerEntrySchema,
]);
export type UniverseGmLedgerEntry = z.infer<typeof universeGmLedgerEntrySchema>;

export const universeLeagueTransactionSchema = z.object({
  transactionId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  slot: z.number().int().min(0).max(82).nullable(),
  kind: z.literal('ai-trade'),
  teamAId: franchiseIdSchema,
  teamAName: _shortName,
  teamBId: franchiseIdSchema,
  teamBName: _shortName,
  teamAOutgoingPlayerNames: z.array(_shortName).max(10),
  teamAOutgoingAssetLabels: z.array(z.string().min(1).max(120)).max(10),
  teamBOutgoingPlayerNames: z.array(_shortName).max(10),
  teamBOutgoingAssetLabels: z.array(z.string().min(1).max(120)).max(10),
  teamANetGain: z.number(),
  teamBNetGain: z.number(),
  teamCId: franchiseIdSchema.nullable().default(null),
  teamCName: _shortName.nullable().default(null),
  teamCOutgoingPlayerNames: z.array(_shortName).max(10).default([]),
  teamCOutgoingAssetLabels: z.array(z.string().min(1).max(120)).max(10).default([]),
  teamCNetGain: z.number().nullable().default(null),
  summary: z.string().min(1).max(320),
});
export type UniverseLeagueTransaction = z.infer<typeof universeLeagueTransactionSchema>;

/**
 * A persisted, player-visible beat from the living league: a timeline pivot,
 * a star rest or veteran shutdown, a midseason signing, or an injury-cover
 * promotion. The living AI already narrates these into its lab log; storing
 * the notable ones on state lets the wire surface them so the league reads
 * as something that happens between the user's games, not just to them.
 */
export const UNIVERSE_LEAGUE_STORY_KINDS = [
  'timeline-pivot',
  'rest',
  'shutdown',
  'signing',
  'callup',
] as const;
export const universeLeagueStoryKindSchema = z.enum(UNIVERSE_LEAGUE_STORY_KINDS);
export type UniverseLeagueStoryKind = z.infer<typeof universeLeagueStoryKindSchema>;

export const universeLeagueStorySchema = z.object({
  storyId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  slot: z.number().int().min(0).max(82).nullable(),
  kind: universeLeagueStoryKindSchema,
  teamId: franchiseIdSchema,
  teamName: _shortName,
  playerId: playerIdSchema.nullable(),
  playerName: _shortName.nullable(),
  headline: z.string().min(1).max(160),
  detail: z.string().min(1).max(320),
});
export type UniverseLeagueStory = z.infer<typeof universeLeagueStorySchema>;

export const UNIVERSE_TRADE_MARKET_WINDOWS = [
  'quiet-early',
  'ramp-up',
  'deadline-week',
  'offseason',
] as const;
export const universeTradeMarketWindowSchema = z.enum(UNIVERSE_TRADE_MARKET_WINDOWS);
export type UniverseTradeMarketWindow = z.infer<typeof universeTradeMarketWindowSchema>;

export const UNIVERSE_TRADE_RUMOR_KINDS = [
  'quiet-feeler',
  'buyer-window',
  'seller-window',
  'star-demand',
  'pick-shopping',
  'salary-dump',
  'three-team',
] as const;
export const universeTradeRumorKindSchema = z.enum(UNIVERSE_TRADE_RUMOR_KINDS);
export type UniverseTradeRumorKind = z.infer<typeof universeTradeRumorKindSchema>;

/**
 * A seeded market rumor tied to a real package the AI will try to close at
 * `resolveSlot` (null in the offseason). Open rumors are the pre-deal buzz;
 * `executed`/`fizzled` outcomes keep the wire honest after the fact.
 */
export const universeTradeRumorSchema = z.object({
  rumorId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  marketWindow: universeTradeMarketWindowSchema,
  kind: universeTradeRumorKindSchema,
  status: z.enum(['open', 'executed', 'fizzled']),
  slot: z.number().int().min(0).max(82).nullable(),
  resolveSlot: z.number().int().min(0).max(82).nullable(),
  playerId: playerIdSchema.nullable(),
  playerName: _shortName.nullable(),
  teamId: franchiseIdSchema,
  teamName: _shortName,
  partnerTeamId: franchiseIdSchema.nullable(),
  partnerTeamName: _shortName.nullable(),
  thirdTeamId: franchiseIdSchema.nullable().default(null),
  thirdTeamName: _shortName.nullable().default(null),
  headline: z.string().min(1).max(160),
  detail: z.string().min(1).max(320),
  confidence: z.number().int().min(0).max(100),
  proposal: tradeProposalSchema.nullable(),
});
export type UniverseTradeRumor = z.infer<typeof universeTradeRumorSchema>;

export const UNIVERSE_INCOMING_OFFER_STATUSES = [
  'pending',
  'accepted',
  'declined',
  'expired',
] as const;
export const universeIncomingOfferStatusSchema = z.enum(UNIVERSE_INCOMING_OFFER_STATUSES);
export type UniverseIncomingOfferStatus = z.infer<typeof universeIncomingOfferStatusSchema>;

/**
 * A rival offer sitting in the user's inbox until it is answered or its
 * clock runs out. `expiresSlot` is a regular-season slot in-season and
 * null for offseason offers (they lapse when the offseason phase ends).
 */
export const universeIncomingTradeOfferSchema = z.object({
  offerId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  partnerTeamId: franchiseIdSchema,
  partnerTeamName: _shortName,
  proposal: tradeProposalSchema,
  /** Legacy stored copy; optional only so older saves still parse. */
  reason: z.string().min(1).max(320).optional(),
  status: universeIncomingOfferStatusSchema,
  marketWindow: universeTradeMarketWindowSchema,
  createdSlot: z.number().int().min(0).max(82).nullable(),
  expiresSlot: z.number().int().min(0).max(82).nullable(),
  resolvedSlot: z.number().int().min(0).max(82).nullable().default(null),
  edited: z.boolean().default(false),
  /** Who settled the offer; staff marks auto-declined inbox entries. */
  resolvedBy: z.enum(['user', 'staff']).optional(),
  /** Staff's plain-language reason, kept with declined offers as an audit log. */
  resolutionNote: z.string().min(1).max(240).optional(),
  userNetGain: z.number(),
  partnerNetGain: z.number(),
});
export type UniverseIncomingTradeOffer = z.infer<typeof universeIncomingTradeOfferSchema>;
