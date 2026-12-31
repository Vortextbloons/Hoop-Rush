import { z } from 'zod';
import { playerIdSchema, seasonKeySchema } from './ids.ts';
import { _nonnegativeInt, _shortName } from './universe-core.ts';
import { universeContractOptionTypeSchema } from './universe-player.ts';
import { hotSeatMandateSchema } from './universe-coaching.ts';

export const UNIVERSE_GRADES = [
  'A+',
  'A',
  'A-',
  'B+',
  'B',
  'B-',
  'C+',
  'C',
  'C-',
  'D',
  'F',
] as const;
export const hotSeatGradeSchema = z.enum(UNIVERSE_GRADES);
export type HotSeatGrade = z.infer<typeof hotSeatGradeSchema>;

export const universeReceiptSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(64),
  detail: z.string().min(1).max(320),
  stat: z.string().min(1).max(80),
});
export type UniverseReceipt = z.infer<typeof universeReceiptSchema>;

export const hotSeatScoreComponentSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(96),
  points: z.number().min(-200).max(200),
  detail: z.string().min(1).max(240),
});
export type HotSeatScoreComponent = z.infer<typeof hotSeatScoreComponentSchema>;

export const hotSeatFrozenRosterPlayerSchema = z.object({
  playerId: playerIdSchema,
  displayName: _shortName,
  age: z.number().int().min(18).max(45),
  overall: z.number().int().min(0).max(100),
  salaryDollars: _nonnegativeInt,
  yearsRemaining: z.number().int().min(1).max(5),
  optionType: universeContractOptionTypeSchema,
  isRookie: z.boolean(),
});
export type HotSeatFrozenRosterPlayer = z.infer<typeof hotSeatFrozenRosterPlayerSchema>;

export const hotSeatFrozenFinancialsSchema = z.object({
  payrollDollars: _nonnegativeInt,
  capSpaceDollars: _nonnegativeInt,
  tier: z.enum(['under-cap', 'over-cap-below-first-apron', 'between-aprons', 'above-second-apron']),
  expiringPlayerIds: z.array(playerIdSchema),
});
export type HotSeatFrozenFinancials = z.infer<typeof hotSeatFrozenFinancialsSchema>;

export const universeReportCardSchema = z.object({
  grade: hotSeatGradeSchema,
  score: z.number().min(0).max(100),
  mandateMet: z.boolean(),
  headline: z.string().min(1).max(160),
  summary: z.string().min(1).max(320),
  receipts: z.array(universeReceiptSchema).max(8),
  mandateEvidence: z.string().min(1).max(320).optional(),
  scoreBreakdown: z.array(hotSeatScoreComponentSchema).max(12).optional(),
  gradeNote: z.string().min(1).max(240).optional(),
});
export type UniverseReportCard = z.infer<typeof universeReportCardSchema>;

export const UNIVERSE_SEAT_STATUSES = ['safe', 'warm', 'hot', 'final-warning', 'fired'] as const;
export const hotSeatSeatStatusSchema = z.enum(UNIVERSE_SEAT_STATUSES);
export type HotSeatSeatStatus = z.infer<typeof hotSeatSeatStatusSchema>;

export const universeRequirementResultSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(96),
  met: z.boolean(),
  detail: z.string().min(1).max(320),
});
export type HotSeatRequirementResult = z.infer<typeof universeRequirementResultSchema>;

export const hotSeatSeatAssessmentSchema = z.object({
  assessmentId: z.string().min(1).max(96),
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  seasonIndex: z.number().int().min(1).max(60),
  grade: hotSeatGradeSchema,
  score: z.number().min(0).max(100),
  mandateMet: z.boolean(),
  expectationLabel: z.string().min(1).max(96),
  expectationDetail: z.string().min(1).max(320),
  headline: z.string().min(1).max(160),
  summary: z.string().min(1).max(320),
  seatStatus: hotSeatSeatStatusSchema,
  warningLevel: z.number().int().min(0).max(4),
  fired: z.boolean(),
  requirements: z.array(universeRequirementResultSchema).min(1).max(8),
  receipts: z.array(universeReceiptSchema).max(8),
  mandateEvidence: z.string().min(1).max(320).optional(),
  scoreBreakdown: z.array(hotSeatScoreComponentSchema).max(12).optional(),
  gradeNote: z.string().min(1).max(240).optional(),
});
export type HotSeatSeatAssessment = z.infer<typeof hotSeatSeatAssessmentSchema>;

/** Durable totals for archived seasons whose detailed history was evicted. */
export const universeCareerTotalsSchema = z.object({
  seasons: _nonnegativeInt,
  wins: _nonnegativeInt,
  losses: _nonnegativeInt,
  playoffBerths: _nonnegativeInt,
  playoffSeriesWins: _nonnegativeInt,
  conferenceFinals: _nonnegativeInt,
  finals: _nonnegativeInt,
  titles: _nonnegativeInt,
});
export type UniverseCareerTotals = z.infer<typeof universeCareerTotalsSchema>;

export const hotSeatFrozenOutcomeSchema = z.object({
  kind: z.enum(['completed', 'fired']),
  seasonKey: seasonKeySchema,
  seasonYear: z.number().int().min(1900).max(2100),
  scoredSeasons: z.array(seasonKeySchema).min(1).max(5),
  reportCard: universeReportCardSchema,
  finalAssessment: hotSeatSeatAssessmentSchema.nullable(),
  fired: z.boolean(),
  finalRoster: z.array(hotSeatFrozenRosterPlayerSchema).max(20).optional(),
  finalMandate: hotSeatMandateSchema.nullable().optional(),
  finalFinancials: hotSeatFrozenFinancialsSchema.nullable().optional(),
  finalGrade: hotSeatGradeSchema.optional(),
});
export type HotSeatFrozenOutcome = z.infer<typeof hotSeatFrozenOutcomeSchema>;
