import type {
  AchievementUnlock,
  RewriteAchievementId,
  RewriteRunState,
  RewriteScenario,
} from '@hoop-rush/data-contracts';
import { rewriteAwards, rewriteFidelity } from './stats.ts';

function evidence(text: string): string {
  return text.length <= 250 ? text : text.slice(0, 250);
}

/**
 * Rewrite profile achievements, evaluated from the recorded run the same way
 * every call observes it (idempotent: the profile layer dedupes by id).
 */
export function evaluateRewriteAchievements(
  state: RewriteRunState,
  scenario: RewriteScenario,
): AchievementUnlock[] {
  const unlocks: Array<{ id: RewriteAchievementId; evidence: string }> = [];
  const add = (id: RewriteAchievementId, text: string): void => {
    unlocks.push({ id, evidence: evidence(text) });
  };
  const fidelity = rewriteFidelity(state, scenario);
  const completed = state.status === 'completed';
  if (fidelity.champion) {
    add(
      'rewrite-takeover',
      `Won the ${scenario.seasonKey} championship with the ${scenario.teamName}.`,
    );
    if (scenario.realChampion) {
      add(
        'rewrite-banner',
        `Raised another banner in a real-champion scenario (${scenario.seasonKey} ${scenario.teamName}).`,
      );
    }
    if (state.playbookMastery >= 95) {
      add(
        'rewrite-peak-title',
        `Won the title at ${String(Math.round(state.playbookMastery))}% Playbook Mastery (peak form).`,
      );
    }
    if (fidelity.revisionist) {
      add(
        'rewrite-revisionist',
        `Won the title running ${state.coaching.systemId} instead of the native ${scenario.nativeSystem}.`,
      );
    }
    if (fidelity.dominantPostseason) {
      add(
        'rewrite-dominant-postseason',
        `Won the title with ${String(fidelity.playoffWins)} playoff wins and a ${fidelity.playoffPointDifferential > 0 ? '+' : ''}${String(fidelity.playoffPointDifferential)} playoff point differential.`,
      );
    }
  }
  if (fidelity.wins > scenario.realWins && scenario.realWins >= 70) {
    add(
      'rewrite-record-breaker',
      `Beat a ${String(scenario.realWins)}-win real team's record with ${String(fidelity.wins)} wins.`,
    );
  }
  if (completed && fidelity.stamp === 'matched') {
    add(
      'rewrite-matched-history',
      `Matched real history: ${String(fidelity.wins)}-${String(fidelity.losses)} with the real playoff finish.`,
    );
  }
  if (completed && fidelity.stamp === 'rewrote') {
    add(
      'rewrite-rewrote-history',
      `Rewrote history: ${String(fidelity.wins)}-${String(fidelity.losses)} beats the real ${String(scenario.realWins)}-${String(scenario.realLosses)} mark.`,
    );
  }
  if (state.completedRegularSlots >= 82) {
    const awards = rewriteAwards(state, scenario).awards;
    const rookie = awards.find((award) => award.id === 'rookie-of-the-year');
    if (rookie?.winner?.teamId === scenario.teamId && rookie.winner.playerId !== null) {
      add(
        'rewrite-rookie-of-the-year',
        `${rookie.winner.displayName} won Rookie of the Year with the ${scenario.teamName}.`,
      );
    }
    const coach = awards.find((award) => award.id === 'coach-of-the-year');
    if (coach?.winner?.teamId === scenario.teamId) {
      add(
        'rewrite-coach-of-the-year',
        `${coach.winner.displayName} won Coach of the Year with the ${scenario.teamName}.`,
      );
    }
  }
  return unlocks;
}
