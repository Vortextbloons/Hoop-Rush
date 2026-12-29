import { z } from 'zod';

/**
 * Rewrite achievements are evaluated from completed run facts and awarded to
 * the selected player profile, so their ids must remain readable after a
 * criterion changes.
 */
export const REWRITE_ACHIEVEMENT_IDS = [
  'rewrite-takeover',
  'rewrite-matched-history',
  'rewrite-rewrote-history',
  'rewrite-record-breaker',
  'rewrite-peak-title',
  'rewrite-revisionist',
  'rewrite-rookie-of-the-year',
  'rewrite-banner',
  'rewrite-coach-of-the-year',
  'rewrite-dominant-postseason',
] as const;

export type RewriteAchievementId = (typeof REWRITE_ACHIEVEMENT_IDS)[number];

export const rewriteAchievementIdSchema = z.enum(REWRITE_ACHIEVEMENT_IDS);

export type RewriteAchievementCategory = 'rewrite';

export type RewriteAchievementRarity = 'rare' | 'epic' | 'legendary' | 'mythic';

export interface RewriteAchievementDefinition {
  readonly name: string;
  readonly description: string;
  readonly category: RewriteAchievementCategory;
  readonly rarity: RewriteAchievementRarity;
}

export const REWRITE_ACHIEVEMENT_CATALOG: Readonly<
  Record<RewriteAchievementId, RewriteAchievementDefinition>
> = {
  'rewrite-takeover': {
    name: 'Rewrite Takeover',
    description: 'Win the championship in any Rewrite scenario.',
    category: 'rewrite',
    rarity: 'epic',
  },
  'rewrite-matched-history': {
    name: 'Matched History',
    description: 'Finish a Rewrite season matching real history (matched fidelity stamp).',
    category: 'rewrite',
    rarity: 'rare',
  },
  'rewrite-rewrote-history': {
    name: 'Rewrote History',
    description: 'Finish a Rewrite season beating real wins or the real playoff finish.',
    category: 'rewrite',
    rarity: 'epic',
  },
  'rewrite-record-breaker': {
    name: 'Record Breaker',
    description: 'Beat the real regular-season win record of a 70+ win historical team.',
    category: 'rewrite',
    rarity: 'epic',
  },
  'rewrite-peak-title': {
    name: 'Peak Form Title',
    description: 'Win the championship at 95%+ Playbook Mastery.',
    category: 'rewrite',
    rarity: 'legendary',
  },
  'rewrite-revisionist': {
    name: 'Revisionist',
    description: 'Win the championship running a system other than the team\u2019s native system.',
    category: 'rewrite',
    rarity: 'legendary',
  },
  'rewrite-rookie-of-the-year': {
    name: 'Rookie of the Year',
    description: 'Have one of your rookies win Rookie of the Year.',
    category: 'rewrite',
    rarity: 'rare',
  },
  'rewrite-banner': {
    name: 'Raise the Banner',
    description: 'Win the championship in a scenario whose real team also won the title.',
    category: 'rewrite',
    rarity: 'epic',
  },
  'rewrite-coach-of-the-year': {
    name: 'Coach of the Year',
    description: 'Win Coach of the Year by overperforming your roster\u2019s expectation.',
    category: 'rewrite',
    rarity: 'epic',
  },
  'rewrite-dominant-postseason': {
    name: 'Dominant Postseason',
    description:
      'Win the championship with at least 12 playoff wins and a +75 or better playoff point differential.',
    category: 'rewrite',
    rarity: 'legendary',
  },
};

export const rewriteAchievementUnlockSchema = z.object({
  id: rewriteAchievementIdSchema,
  evidence: z.string().min(1).max(250),
});
export type RewriteAchievementUnlock = z.infer<typeof rewriteAchievementUnlockSchema>;
