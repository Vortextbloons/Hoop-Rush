import type {
  HotSeatInjurySeverity,
  HotSeatPlayerHealth,
  HotSeatTrainingStaffQuality,
} from '@hoop-rush/data-contracts';
import { hotSeatInjurySeverityOf, hotSeatRestingForDay } from '@hoop-rush/engine';

export type HealthStatus = 'out' | 'resting' | 'returning' | 'load-watch' | 'available';

export function staffQualityLabel(quality: HotSeatTrainingStaffQuality): string {
  switch (quality) {
    case 'basic':
      return 'Basic';
    case 'standard':
      return 'Standard';
    case 'advanced':
      return 'Advanced';
    case 'elite':
      return 'Elite';
  }
}

export function staffQualityHint(quality: HotSeatTrainingStaffQuality): string {
  switch (quality) {
    case 'basic':
      return 'Higher injury risk, slower recovery, longer returns.';
    case 'standard':
      return 'Baseline league medical and performance staffing.';
    case 'advanced':
      return 'Fewer injuries, faster recovery, shorter minutes limits.';
    case 'elite':
      return 'Top-tier prevention, recovery, and return-to-play care.';
  }
}

export function injurySeverityLabel(severity: HotSeatInjurySeverity): string {
  switch (severity) {
    case 'day-to-day':
      return 'Day-to-day';
    case 'short-term':
      return 'Short-term';
    case 'long-term':
      return 'Long-term';
    case 'season-ending':
      return 'Season-ending';
  }
}

export function injurySeverityTone(
  severity: HotSeatInjurySeverity | null | undefined,
): 'neutral' | 'accent' | 'negative' {
  if (severity === 'long-term' || severity === 'season-ending') return 'negative';
  if (severity === 'day-to-day' || severity === 'short-term') return 'accent';
  return 'neutral';
}

export function durabilityHistoryLabel(tier: string): string {
  switch (tier) {
    case 'clean':
      return 'Clean medical record';
    case 'minor':
      return 'Minor injury history';
    case 'recurrent':
      return 'Recurrent soft-tissue history';
    case 'major-answered':
      return 'Major injury — answered';
    case 'major-red-flag':
      return 'Major injury — red flag';
    default:
      return 'No medical file';
  }
}

export function injuryGamesLabel(health: HotSeatPlayerHealth): string {
  if (health.careerEnding === true) return 'Career-ending';
  const severity = hotSeatInjurySeverityOf(health);
  if (severity === 'season-ending') return 'Season-ending';
  const games = Math.max(0, health.injuryGamesRemaining);
  return `Out ${String(games)} ${games === 1 ? 'game' : 'games'}`;
}

export function injurySummaryLabel(health: HotSeatPlayerHealth): string {
  const label = health.injuryLabel ?? 'injury';
  return `${injuryGamesLabel(health)} · ${label}`;
}

export function healthStatusOf(health: HotSeatPlayerHealth | null | undefined): HealthStatus {
  if ((health?.injuryGamesRemaining ?? 0) > 0) return 'out';
  if (hotSeatRestingForDay(health ?? undefined)) return 'resting';
  if ((health?.returnGamesRemaining ?? 0) > 0) return 'returning';
  if ((health?.fatigue ?? 0) >= 60) return 'load-watch';
  return 'available';
}

export function healthStatusLabel(status: HealthStatus): string {
  switch (status) {
    case 'out':
      return 'Out';
    case 'resting':
      return 'Resting';
    case 'returning':
      return 'Returning';
    case 'load-watch':
      return 'Load watch';
    case 'available':
      return 'Available';
  }
}

export function healthStatusTone(
  status: HealthStatus,
): 'positive' | 'accent' | 'negative' | 'neutral' {
  switch (status) {
    case 'out':
      return 'negative';
    case 'resting':
    case 'returning':
    case 'load-watch':
      return 'accent';
    case 'available':
      return 'positive';
  }
}

export function frequencyBandLabel(frequency: number): string {
  if (frequency <= 0) return 'Off';
  if (frequency < 40) return 'Light';
  if (frequency <= 70) return 'Arcade';
  if (frequency <= 110) return 'Standard';
  if (frequency <= 135) return 'Elevated';
  return 'Brutal';
}

export function frequencyHint(frequency: number): string {
  if (frequency <= 0) return 'Injuries are disabled for this run.';
  if (frequency < 40) return 'Very few injuries — built for story-first seasons.';
  if (frequency <= 70) {
    return 'Arcade-friendly default: injuries happen, but rarely derail the season.';
  }
  if (frequency <= 110) return 'Standard simulation injury frequency.';
  if (frequency <= 135) return 'Elevated injury frequency — depth matters every night.';
  return 'Brutal injury frequency for hardcore franchise runs.';
}
