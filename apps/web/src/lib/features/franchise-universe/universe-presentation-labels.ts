import type {
  HotSeatGrade,
  UniverseTrainingIntensity,
  LeaguePlayoffFinish,
  StarPatienceBand,
  TradeGmPersonality,
} from '@hoop-rush/data-contracts';
import { roleExpectationLabel, userRosterOf } from '@hoop-rush/engine';

export function playoffFinishLabel(finish: LeaguePlayoffFinish | null): string {
  switch (finish) {
    case 'champion':
      return 'Champion';
    case 'finals':
      return 'Finals';
    case 'conference-finals':
      return 'Conf. Finals';
    case 'semifinals':
      return 'Semifinals';
    case 'first-round':
      return 'First Round';
    case 'missed':
      return 'Missed playoffs';
    default:
      return '—';
  }
}

/** Gold strictly reserved for rings, banners, and A+. */
export function isGoldGrade(grade: HotSeatGrade | null | undefined): boolean {
  return grade === 'A+';
}

export function gmPersonalityLabel(personality: TradeGmPersonality): string {
  switch (personality) {
    case 'win-now-desperate':
      return 'Win-now';
    case 'tank-commander':
      return 'Rebuilding';
    case 'analytics-lab':
      return 'Analytics';
    case 'chaos-gm':
      return 'Wildcard';
    case 'balanced':
      return 'Balanced';
  }
}

export function gmPersonalityTone(
  personality: TradeGmPersonality,
): 'positive' | 'accent' | 'negative' | 'neutral' {
  switch (personality) {
    case 'win-now-desperate':
      return 'negative';
    case 'tank-commander':
      return 'positive';
    case 'chaos-gm':
      return 'accent';
    default:
      return 'neutral';
  }
}

export function patienceBandLabel(band: StarPatienceBand): string {
  switch (band) {
    case 'content':
      return 'Content';
    case 'restless':
      return 'Restless';
    case 'extension-refusal':
      return 'Refuses ext.';
    case 'trade-demand':
      return 'Trade demand';
  }
}

export function patienceBandTone(band: StarPatienceBand): 'positive' | 'accent' | 'negative' {
  switch (band) {
    case 'content':
      return 'positive';
    case 'restless':
      return 'accent';
    case 'extension-refusal':
    case 'trade-demand':
      return 'negative';
  }
}

export function moodDotColor(patience: number): string {
  if (patience >= 65) return 'var(--hs-good)';
  if (patience >= 45) return 'var(--hs-warn)';
  return 'var(--hs-bad)';
}

export function trainingIntensityLabel(intensity: UniverseTrainingIntensity): string {
  switch (intensity) {
    case 'light':
      return 'Light';
    case 'standard':
      return 'Standard';
    case 'heavy':
      return 'Heavy';
  }
}

export function trainingIntensityHint(intensity: UniverseTrainingIntensity): string {
  switch (intensity) {
    case 'light':
      return 'Lowers fatigue and injury risk; slower young-player growth.';
    case 'standard':
      return 'Balanced practice load, recovery, and progression.';
    case 'heavy':
      return 'Pushes development focus hardest; adds fatigue and soreness.';
  }
}

export { roleExpectationLabel, userRosterOf };
