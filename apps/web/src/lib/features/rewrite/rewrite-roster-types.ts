import type { RewritePlayer, RewriteTier } from '@hoop-rush/data-contracts';
import type { computeRewriteMinutePlan } from '@hoop-rush/engine';

export interface RewriteRosterRow {
  readonly player: RewritePlayer;
  readonly tier: RewriteTier;
  readonly expectedMinutes: number;
  readonly realMinutes: number;
  readonly fatigue: number;
  readonly injuryGames: number;
  readonly injuryLabel: string | null;
  readonly gamesMissed: number;
  readonly fit: number;
  readonly warning: ReturnType<typeof computeRewriteMinutePlan>['warnings'][number] | null;
  readonly minutesDelta: number;
}

export interface RewritePositionMinutes {
  readonly pos: string;
  readonly primary: number;
  readonly secondary: number;
  readonly count: number;
  readonly balanced: boolean;
  readonly pct: number;
}
