import type {
  RewritePlayoffFinish,
  RewriteRunState,
  RewriteScenario,
} from '@hoop-rush/data-contracts';
import {
  PLAYOFF_FINISH_LABELS,
  PLAYOFF_FINISH_RANK,
  deriveUserPlayoffFinish,
  round1,
  rewriteTeamOf,
  userPlayoffRecord,
  userRegularRecord,
} from './internal.ts';
import {
  perGame,
  rewritePlayerAggregates,
  rewriteTeamStats,
} from './stats-aggregates.ts';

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
  playoffFinish: RewritePlayoffFinish;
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
  let directiveMet: boolean;
  if (scenario.realChampion) {
    directiveMet = champion;
  } else if (scenario.id === '2015-16-warriors') {
    directiveMet = record.wins > 73 || champion;
  } else if (scenario.id === '2023-24-spurs') {
    directiveMet = record.wins > 22 || champion;
  } else {
    directiveMet = champion || record.wins > scenario.realWins || finishRank > realFinishRank;
  }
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

export interface RewriteRealVsSimRow {
  label: string;
  real: string;
  sim: string;
  highlight: boolean;
}

export interface RewriteRealVsSim {
  fidelity: RewriteFidelityResult;
  rows: RewriteRealVsSimRow[];
}

function signed(value: number): string {
  return value > 0 ? `+${String(value)}` : String(value);
}

export function rewriteRealVsSim(
  state: RewriteRunState,
  scenario: RewriteScenario,
): RewriteRealVsSim {
  const fidelity = rewriteFidelity(state, scenario);
  const userTeam = rewriteTeamOf(scenario, scenario.teamId);
  const simStats = rewriteTeamStats(state, scenario.teamId);
  const aggregates = rewritePlayerAggregates(state, scenario, { phase: 'regular' });
  const starAgg = aggregates.find(
    (agg) => agg.playerId === scenario.realStar.playerId && agg.teamId === scenario.teamId,
  );
  const starSimLine =
    starAgg !== undefined && starAgg.gamesPlayed > 0
      ? `${perGame(starAgg, 'points').toFixed(1)} PPG · ${perGame(starAgg, 'rebounds').toFixed(1)} RPG · ${perGame(starAgg, 'assists').toFixed(1)} APG`
      : 'No games yet';
  const starRealLine = `${scenario.realStar.ppg.toFixed(1)} PPG · ${scenario.realStar.rpg.toFixed(1)} RPG · ${scenario.realStar.apg.toFixed(1)} APG`;
  const row = (
    label: string,
    real: string,
    sim: string,
    highlight: boolean,
  ): RewriteRealVsSimRow => ({ label, real, sim, highlight });
  return {
    fidelity,
    rows: [
      row(
        'Record',
        `${String(scenario.realWins)}-${String(scenario.realLosses)}`,
        `${String(fidelity.wins)}-${String(fidelity.losses)}`,
        fidelity.wins !== scenario.realWins,
      ),
      row(
        'Playoff Finish',
        PLAYOFF_FINISH_LABELS[scenario.realPlayoffFinish],
        PLAYOFF_FINISH_LABELS[fidelity.playoffFinish],
        PLAYOFF_FINISH_RANK[fidelity.playoffFinish] !==
          PLAYOFF_FINISH_RANK[scenario.realPlayoffFinish],
      ),
      row(
        'Playoff Record',
        `${String(scenario.realPlayoffWins)}-${String(scenario.realPlayoffLosses)}`,
        `${String(fidelity.playoffWins)}-${String(fidelity.playoffLosses)}`,
        fidelity.playoffWins !== scenario.realPlayoffWins,
      ),
      row(
        'Playoff Point Differential',
        signed(scenario.realPlayoffPointDifferential),
        signed(fidelity.playoffPointDifferential),
        fidelity.playoffPointDifferential !== scenario.realPlayoffPointDifferential,
      ),
      row(scenario.realStar.displayName, starRealLine, starSimLine, starSimLine !== starRealLine),
      row(
        'Pace',
        userTeam.realStats.pace.toFixed(1),
        simStats.pace.toFixed(1),
        simStats.games > 0 && simStats.pace !== round1(userTeam.realStats.pace),
      ),
      row(
        'Offensive Rating',
        userTeam.realStats.offRtg.toFixed(1),
        simStats.offRtg.toFixed(1),
        simStats.games > 0 && simStats.offRtg !== round1(userTeam.realStats.offRtg),
      ),
      row(
        'Defensive Rating',
        userTeam.realStats.defRtg.toFixed(1),
        simStats.defRtg.toFixed(1),
        simStats.games > 0 && simStats.defRtg !== round1(userTeam.realStats.defRtg),
      ),
      row(
        'Net Rating',
        userTeam.realStats.netRtg.toFixed(1),
        simStats.netRtg.toFixed(1),
        simStats.games > 0 && simStats.netRtg !== round1(userTeam.realStats.netRtg),
      ),
      row(
        'Bench Scoring',
        userTeam.realStats.benchScoring.toFixed(1),
        simStats.benchScoring.toFixed(1),
        simStats.games > 0 && simStats.benchScoring !== round1(userTeam.realStats.benchScoring),
      ),
      row(
        'Home Record',
        `${String(userTeam.realStats.homeWins)}-${String(userTeam.realStats.homeLosses)}`,
        `${String(simStats.homeWins)}-${String(simStats.homeLosses)}`,
        simStats.homeWins !== userTeam.realStats.homeWins,
      ),
      row(
        'Away Record',
        `${String(userTeam.realStats.awayWins)}-${String(userTeam.realStats.awayLosses)}`,
        `${String(simStats.awayWins)}-${String(simStats.awayLosses)}`,
        simStats.awayWins !== userTeam.realStats.awayWins,
      ),
    ],
  };
}
