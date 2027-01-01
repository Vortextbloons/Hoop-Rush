import type { FranchiseId, UniverseOrgDirection, UniverseState } from '@hoop-rush/data-contracts';
import { consecutiveFirstRoundExits, shoppingListForTeam, UNIVERSE_ROLE_NEED_LABELS } from '@hoop-rush/engine';
import { formatMoneyForScenario } from './universe-presentation.js';

/**
 * Scouting-style briefing on a rival front office, built only from state
 * the player could plausibly read around the league: their organizational
 * plan, win pace versus expectations, recent form, injuries, and the
 * public shape of who is movable. It describes urgency — it never quotes
 * an acceptance threshold or promises a deal.
 */

export type RivalIntelUrgency = 'seller' | 'buyer' | 'neutral';

export interface RivalIntel {
  readonly teamId: string;
  readonly headline: string;
  readonly urgency: RivalIntelUrgency;
  readonly lines: readonly string[];
}

const DIRECTION_HEADLINES: Readonly<Record<UniverseOrgDirection, string>> = {
  'build-around-youth': 'Rebuilding around youth',
  'contend-now': 'Contending now',
  retool: 'Retooling on the fly',
  'cap-reset': 'Cap reset in progress',
  evaluate: 'Evaluating the core',
};

const WINDOW_HEADLINES: Readonly<Record<string, string>> = {
  closing: 'Window closing',
  stalled: 'Window stalled',
  emerging: 'Window opening',
};

const POSITION_NOUN: Readonly<Record<string, string>> = {
  PG: 'point guard',
  SG: 'shooting guard',
  SF: 'wing',
  PF: 'power forward',
  C: 'center',
};

function recordForTeam(run: UniverseState, teamId: string): { wins: number; losses: number; last10Wins: number; played: number } {
  let wins = 0;
  let losses = 0;
  const recent: boolean[] = [];
  for (const game of run.season.games) {
    if (game.phase !== 'regular') continue;
    const homeWon = game.homePoints > game.awayPoints;
    if (game.homeTeamId === teamId) {
      if (homeWon) wins += 1;
      else losses += 1;
      recent.push(homeWon);
    } else if (game.awayTeamId === teamId) {
      if (homeWon) losses += 1;
      else wins += 1;
      recent.push(!homeWon);
    }
  }
  const window = recent.slice(-10);
  return { wins, losses, last10Wins: window.filter(Boolean).length, played: wins + losses };
}

export function rivalIntelForTeam(run: UniverseState, teamId: string): RivalIntel | null {
  const plan = run.livingAi?.organizationalPlans?.find((entry) => entry.teamId === teamId) ?? null;
  const expectation = run.livingAi?.preseasonExpectations?.find((entry) => entry.teamId === teamId) ?? null;
  const expectedWins = plan?.expectedWins ?? expectation?.expectedWins ?? null;
  const record = recordForTeam(run, teamId);
  const roster = run.players.filter((player) => player.teamId === teamId);
  const availability = (run.livingAi?.tradeAvailability ?? []).filter((entry) => entry.teamId === teamId);
  const mustMove = availability.filter((entry) => entry.tier === 'must-move').length;
  const shopping = availability.filter((entry) => entry.tier === 'actively-shopping').length;
  const salaryDumps = availability.filter((entry) => entry.tier === 'salary-dump').length;

  const lines: string[] = [];
  let urgency: RivalIntelUrgency = 'neutral';

  const paceWins = record.played > 0 ? Math.round((record.wins / Math.max(1, record.played)) * 82) : null;
  const paceGap = paceWins !== null && expectedWins !== null ? paceWins - expectedWins : null;
  if (paceWins !== null && expectedWins !== null && record.played >= 15) {
    if (paceGap !== null && paceGap <= -6) {
      lines.push(`Projected ${String(expectedWins)} wins · on pace for ${String(paceWins)}.`);
      if (paceGap <= -10) urgency = 'seller';
    } else if (paceGap !== null && paceGap >= 8) {
      lines.push(`On pace for ${String(paceWins)} wins vs ${String(expectedWins)} projected — ahead of schedule.`);
    }
  }

  if (record.played >= 10) {
    if (record.last10Wins <= 3) lines.push(`Lost ${String(10 - record.last10Wins)} of its last 10.`);
    else if (record.last10Wins >= 8) lines.push(`Won ${String(record.last10Wins)} of its last 10.`);
  }

  const health = run.season.health[teamId]?.players ?? {};
  const topFive = [...roster].sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating).slice(0, 5);
  const bigAbsence = topFive
    .map((player) => ({ player, gamesOut: health[player.playerId]?.injuryGamesRemaining ?? 0 }))
    .filter((entry) => entry.gamesOut >= 12)
    .sort((left, right) => right.gamesOut - left.gamesOut)[0];
  if (bigAbsence !== undefined) {
    const noun = POSITION_NOUN[bigAbsence.player.positions.primary] ?? 'starter';
    lines.push(`${bigAbsence.player.displayName} (${noun}) out ~${String(bigAbsence.gamesOut)} games.`);
    if (urgency === 'neutral' && (plan?.direction === 'contend-now' || plan?.championshipWindow === 'closing')) urgency = 'buyer';
  }

  const impatientStar = [...roster]
    .sort((left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating)
    .slice(0, 3)
    .find((player) => player.starPatience < 32);
  if (impatientStar !== undefined) {
    lines.push(`${impatientStar.displayName}'s patience is fracturing — he may force the issue.`);
    urgency = 'seller';
  }

  if (mustMove > 0) {
    lines.push('Listening on unhappy stars.');
    urgency = 'seller';
  } else if (shopping >= 2) {
    lines.push('Shopping veterans on expiring money.');
    urgency = 'seller';
  } else if (shopping === 1) {
    lines.push('Open to moving a veteran contract.');
  } else if (salaryDumps > 0) {
    lines.push('Would deal heavy money for relief.');
  }

  if (plan?.direction === 'build-around-youth' && urgency === 'neutral') urgency = 'seller';

  // Expiring star money: a top-five player on the last year of a real
  // contract is an extend-or-trade clock everyone in the league can read.
  const expiringStar = topFive.find(
    (player) => player.contract.yearsRemaining === 1 && !player.contract.rookieScale && player.contract.salaryDollars > 0,
  );
  if (expiringStar !== undefined) {
    lines.push(
      `${expiringStar.displayName}'s ${formatMoneyForScenario(expiringStar.contract.salaryDollars, run.header.scenarioId)} deal expires this summer — extend-or-trade pressure is real.`,
    );
  }

  // Acquired first-round equity: extra picks (beyond their own) over the
  // next three years are the currency a rebuilding seller trades in.
  const extraFirsts = run.draftAssets.filter(
    (asset) =>
      asset.ownerTeamId === teamId &&
      asset.kind === 'pick' &&
      asset.round === 1 &&
      asset.originalTeamId !== teamId &&
      asset.draftYear > run.seasonYear &&
      asset.draftYear <= run.seasonYear + 3,
  ).length;
  if (extraFirsts > 0) {
    lines.push(
      extraFirsts === 1
        ? 'Holding an extra first-round pick over the next 3 years.'
        : `Holding ${String(extraFirsts)} extra first-round picks over the next 3 years.`,
    );
  }

  // Core age extremes: the league's oldest or youngest top-eight core is a
  // window fact rival GMs price in before any record does.
  if (run.teams.length >= 8) {
    const coreAverageAge = (teamRosterId: string): number | null => {
      const core = run.players
        .filter((player) => player.teamId === teamRosterId)
        .sort(
          (left, right) =>
            right.summaryRatings.overallRating - left.summaryRatings.overallRating || left.playerId.localeCompare(right.playerId),
        )
        .slice(0, 8);
      return core.length === 0 ? null : core.reduce((sum, player) => sum + player.age, 0) / core.length;
    };
    const mine = coreAverageAge(teamId);
    if (mine !== null) {
      const averages = run.teams
        .map((team) => ({ teamId: team.teamId, average: coreAverageAge(team.teamId) }))
        .filter((entry): entry is { teamId: FranchiseId; average: number } => entry.average !== null)
        .sort((left, right) => right.average - left.average || left.teamId.localeCompare(right.teamId));
      const rank = averages.findIndex((entry) => entry.teamId === teamId) + 1;
      if (rank === 1 && averages.length >= 8) {
        lines.push(`Oldest core in the league (avg ${mine.toFixed(1)}) — the window math is unforgiving.`);
      } else if (rank === averages.length && averages.length >= 8) {
        lines.push(`Youngest core in the league (avg ${mine.toFixed(1)}) — patience is the plan.`);
      }
    }
  }

  if (plan !== null && lines.length < 4 && plan.primaryNeed !== '') {
    lines.push(`Clearest need: ${plan.primaryNeed}.`);
  }

  // Front-office personality colors how the numbers above will be used;
  // it is the lowest-priority line, so it never displaces harder intel.
  const personality = run.teams.find((team) => team.teamId === teamId)?.gmPersonality;
  if (personality === 'tank-commander' && urgency === 'neutral') urgency = 'seller';
  else if (personality === 'win-now-desperate' && urgency === 'neutral') urgency = 'buyer';
  const personalityVariants: Readonly<Record<string, readonly string[]>> = {
    'tank-commander': [
      'Tank-commander in charge — losses are currency.',
      'Draft capital collector — every loss is an asset.',
      'Patient rebuilder — youth over wins, on purpose.',
      'Youth movement run by a GM in no hurry at all.',
    ],
    'win-now-desperate': [
      'Win-now desperation in the front office — prices will be aggressive.',
      'Window closing — the next deal happens this week, not next summer.',
      'Veteran buyer calling every contender on the board.',
      'Championship-or-bust posture in the war room.',
    ],
    'chaos-gm': [
      'Chaos GM — expect the unexpected call.',
      'Compulsive dealmaker — the phone never cools down.',
      'Wild card front office — two calls, two directions.',
      'Roster tinkerer — no lineup is safe for long.',
    ],
    'analytics-lab': [
      'Analytics-driven front office — every deal is priced to the model.',
      'Efficiency obsessive — surplus value or no deal.',
      'Spreadsheet GM — bring him a model, not a story.',
      'Value hunter — only trades where the math wins twice.',
    ],
  };
  const personalityPool = personality === undefined || personality === null ? [] : (personalityVariants[personality] ?? []);
  const personalityHash = (() => {
    const seed = `${teamId}:${personality ?? ''}:${run.seasonKey}`;
    let hash = 0x811c9dc5;
    for (let index = 0; index < seed.length; index += 1) {
      hash ^= seed.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  })();
  const personalityLine = personalityPool.length > 0 ? (personalityPool[personalityHash % personalityPool.length] ?? null) : null;
  if (personalityLine !== null && lines.length > 0) lines.push(personalityLine);

  // Specific shopping list from the roster itself (engine derivation):
  // two-to-three named needs, plus the surplus role they would discuss.
  const shoppingList = shoppingListForTeam(run, teamId);
  if (shoppingList.labels.length > 0 && urgency !== 'seller') {
    lines.push(`Shopping for ${shoppingList.labels.join(' and ')} — that is the hole a real offer fills.`);
  }
  if (shoppingList.surplus.length > 0 && urgency === 'seller') {
    const surplusLabels = shoppingList.surplus.map((role) => UNIVERSE_ROLE_NEED_LABELS[role]);
    lines.push(`Depth to discuss: ${surplusLabels.join(', ')}.`);
  }

  // Organizational memory: a front office that keeps exiting early is
  // under orders to change the roster, whatever the plan says.
  const exits = consecutiveFirstRoundExits(run, teamId);
  if (exits >= 3) {
    lines.push(`${String(exits)} straight first-round exits — the pressure to shake up the core is real.`);
  } else if (exits === 2) {
    lines.push('Two straight first-round exits — patience is wearing thin in the front office.');
  }

  // Recognizable GM habits from the recorded deal history.
  let dealsInvolved = 0;
  let firstsMoved = 0;
  for (const deal of run.leagueTransactions) {
    const sides = [
      { id: deal.teamAId, labels: deal.teamAOutgoingAssetLabels },
      { id: deal.teamBId, labels: deal.teamBOutgoingAssetLabels },
      ...(deal.teamCId !== null ? [{ id: deal.teamCId, labels: deal.teamCOutgoingAssetLabels }] : []),
    ];
    for (const side of sides) {
      if (side.id !== teamId) continue;
      dealsInvolved += 1;
      if (side.labels.some((label) => label.includes('1st'))) firstsMoved += 1;
    }
  }
  if (dealsInvolved >= 3) {
    lines.push(`Active trader — ${String(dealsInvolved)} league deals already this run. The phone gets answered.`);
  }
  if (firstsMoved >= 1 && personality === 'win-now-desperate') {
    lines.push('Has already moved a future first; the next one gets easier, not harder.');
  }

  // Rebuild shape, named plainly.
  if (plan?.direction === 'build-around-youth') {
    lines.push('Full teardown posture: picks and youth over wins, every time.');
  } else if (plan?.direction === 'retool') {
    lines.push('Competitive retool: veterans stay, prospects develop, no fire sale.');
  } else if (plan?.direction === 'cap-reset') {
    lines.push('Cap reset: money comes off the books before anything else matters.');
  }

  if (plan === null && lines.length === 0) return null;

  const headline =
    (plan !== null ? (WINDOW_HEADLINES[plan.championshipWindow] ?? DIRECTION_HEADLINES[plan.direction]) : null) ??
    (urgency === 'seller' ? 'Likely listening' : urgency === 'buyer' ? 'Likely shopping for help' : 'Settled, for now');

  return { teamId, headline, urgency, lines: lines.slice(0, 6) };
}

/** Briefing for every rival a picker could show, in one pass per team. */
export function rivalIntelByTeamId(run: UniverseState): Map<string, RivalIntel> {
  const result = new Map<string, RivalIntel>();
  for (const team of run.teams) {
    if (team.teamId === run.userTeamId) continue;
    const intel = rivalIntelForTeam(run, team.teamId);
    if (intel !== null) result.set(team.teamId, intel);
  }
  return result;
}
