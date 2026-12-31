import type { LeaguePlayoffFinish, RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
import { PLAYOFF_FINISH_LABELS, PLAYOFF_FINISH_RANK, deriveUserPlayoffFinish, userPlayoffRecord, userRegularRecord } from './internal.ts';
export interface RewriteFidelityResult {
  grade: 'fell-short' | 'matched' | 'rewrote';
  directiveMet: boolean;
  revisionist: boolean;
  champion: boolean;
  banner: boolean;
  stamp: 'matched' | 'rewrote' | null;
  wins: number;
  losses: number;
  realWins: number;
  realLosses: number;
  playoffFinish: LeaguePlayoffFinish;
  playoffWins: number;
  playoffLosses: number;
  realPlayoffFinish: RewriteScenario['realPlayoffFinish'];
  realPlayoffWins: number;
  realPlayoffLosses: number;
  playoffPointDifferential: number;
  realPlayoffPointDifferential: number;
  dominantPostseason: boolean;
  explanation: string;
}

export function rewriteFidelity(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteFidelityResult {
  const record = userRegularRecord(state, scenario);
  const playoffFinish = deriveUserPlayoffFinish(state, scenario);
  const playoff = userPlayoffRecord(state, scenario);
  const champion =
    state.playoffs.championTeamId === scenario.teamId || playoffFinish === 'champion';
  const finishRank = PLAYOFF_FINISH_RANK[playoffFinish];
  const realFinishRank = PLAYOFF_FINISH_RANK[scenario.realPlayoffFinish];
  const bothChampion = champion && scenario.realChampion;
  const rewrote =
    record.wins > scenario.realWins ||
    finishRank > realFinishRank ||
    (bothChampion &&
      (playoff.wins > scenario.realPlayoffWins ||
        (playoff.wins === scenario.realPlayoffWins &&
          playoff.pointDifferential > scenario.realPlayoffPointDifferential)));
  const matched =
    !rewrote &&
    (playoffFinish === scenario.realPlayoffFinish ||
      Math.abs(record.wins - scenario.realWins) <= scenario.fidelityMarginWins);
  const grade = rewrote ? 'rewrote' : matched ? 'matched' : 'fell-short';
  const directiveMet = scenario.realChampion
    ? champion
    : champion || record.wins > scenario.realWins || finishRank > realFinishRank;
  const dominantPostseason = champion && playoff.wins >= 12 && playoff.pointDifferential >= 75;
  const explanation =
    grade === 'rewrote'
      ? `${String(record.wins)}-${String(record.losses)} with a ${PLAYOFF_FINISH_LABELS[playoffFinish].toLowerCase()} finish beats the real ${String(scenario.realWins)}-${String(scenario.realLosses)} (${PLAYOFF_FINISH_LABELS[scenario.realPlayoffFinish].toLowerCase()}) . History rewritten.`
      : grade === 'matched'
        ? `${String(record.wins)}-${String(record.losses)} with a ${PLAYOFF_FINISH_LABELS[playoffFinish].toLowerCase()} finish tracks the real ${String(scenario.realWins)}-${String(scenario.realLosses)} (${PLAYOFF_FINISH_LABELS[scenario.realPlayoffFinish].toLowerCase()}) . History matched.`
        : `${String(record.wins)}-${String(record.losses)} with a ${PLAYOFF_FINISH_LABELS[playoffFinish].toLowerCase()} finish falls short of the real ${String(scenario.realWins)}-${String(scenario.realLosses)} (${PLAYOFF_FINISH_LABELS[scenario.realPlayoffFinish].toLowerCase()}).`;
  return {
    grade,
    directiveMet,
    revisionist: champion && state.coaching.systemId !== scenario.nativeSystem,
    champion,
    banner: champion,
    stamp: grade === 'fell-short' ? null : grade,
    wins: record.wins,
    losses: record.losses,
    realWins: scenario.realWins,
    realLosses: scenario.realLosses,
    playoffFinish,
    playoffWins: playoff.wins,
    playoffLosses: playoff.losses,
    realPlayoffFinish: scenario.realPlayoffFinish,
    realPlayoffWins: scenario.realPlayoffWins,
    realPlayoffLosses: scenario.realPlayoffLosses,
    playoffPointDifferential: playoff.pointDifferential,
    realPlayoffPointDifferential: scenario.realPlayoffPointDifferential,
    dominantPostseason,
    explanation,
  };
}