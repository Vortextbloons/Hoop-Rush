import {
  DRAFT_LAB_VERSION,
  type DraftNightGradingEntry,
  type DraftNightInput,
  type DraftNightResult,
  type DraftOrderSlot,
} from '@hoop-rush/data-contracts';
import { runAutoDraft } from './auto-draft.ts';
import { resolveDraftLottery } from './lottery.ts';
import { scoutProspects } from './scouting.ts';
import { createRng } from '../sim/rng.ts';

function validateNightInput(input: DraftNightInput): void {
  const teamIds = new Set(input.teams.map((team) => team.teamId));
  if (teamIds.size !== input.teams.length) {
    throw new Error('simulateDraftNight: teamIds must be unique');
  }
  const required = [...input.lotteryEntries.map((entry) => entry.teamId), ...input.playoffTeamIds];
  for (const teamId of required) {
    if (!teamIds.has(teamId)) {
      throw new Error(`simulateDraftNight: missing draft team for ${teamId}`);
    }
  }
  const prospectIds = new Set(input.prospects.map((prospect) => prospect.prospectId));
  if (prospectIds.size !== input.prospects.length) {
    throw new Error('simulateDraftNight: prospectIds must be unique');
  }
  if (input.prospects.length < 60) {
    throw new Error(
      `simulateDraftNight: a two-round draft needs at least 60 prospects (got ${String(input.prospects.length)})`,
    );
  }
}

function gradingFor(
  prospects: DraftNightInput['prospects'],
  picks: ReturnType<typeof runAutoDraft>,
): DraftNightResult['grading'] {
  const ranked = [...prospects].sort((a, b) => {
    if (b.trueOverall !== a.trueOverall) return b.trueOverall - a.trueOverall;
    if (b.trueCeilingOverall !== a.trueCeilingOverall) {
      return b.trueCeilingOverall - a.trueCeilingOverall;
    }
    if (a.prospectId < b.prospectId) return -1;
    if (a.prospectId > b.prospectId) return 1;
    return 0;
  });
  const trueRankOf = new Map(ranked.map((prospect, index) => [prospect.prospectId, index + 1]));
  interface GradedEntry extends DraftNightGradingEntry {
    reachDelta: number;
  }
  const entries: GradedEntry[] = picks.map((pick) => {
    const trueRank = trueRankOf.get(pick.prospectId);
    if (trueRank === undefined) throw new Error(`grading: unknown prospect ${pick.prospectId}`);
    const reachDelta = trueRank - pick.pickNumber;
    return {
      pickNumber: pick.pickNumber,
      teamId: pick.teamId,
      prospectId: pick.prospectId,
      displayName: pick.prospectName,
      trueRank,
      delta: Math.abs(reachDelta),
      reachDelta,
    };
  });
  const toEntry = (entry: GradedEntry): DraftNightGradingEntry => ({
    pickNumber: entry.pickNumber,
    teamId: entry.teamId,
    prospectId: entry.prospectId,
    displayName: entry.displayName,
    trueRank: entry.trueRank,
    delta: entry.delta,
  });
  const reaches = entries
    .filter((entry) => entry.reachDelta > 0)
    .sort((a, b) => b.delta - a.delta || a.pickNumber - b.pickNumber)
    .slice(0, 5)
    .map(toEntry);
  const steals = entries
    .filter((entry) => entry.reachDelta < 0)
    .sort((a, b) => b.delta - a.delta || a.pickNumber - b.pickNumber)
    .slice(0, 5)
    .map(toEntry);
  return { reaches, steals };
}

/**
 * Full lab draft night: resolves the lottery (protections and swaps
 * included), builds the two-round order (round 2 reverses round 1), fogs
 * the class at the requested scouting level, and lets every team draft
 * from its scouted board. Grading against the hidden true ranks happens
 * only after the fact, to surface reaches and steals.
 */
export function simulateDraftNight(input: DraftNightInput): DraftNightResult {
  validateNightInput(input);
  const lottery = resolveDraftLottery({
    entries: input.lotteryEntries,
    picks: input.pickObligations,
    rng: createRng(`${input.seed}:lottery`),
  });

  const preLotteryOrder = [...input.lotteryEntries]
    .sort((a, b) => a.preLotterySlot - b.preLotterySlot)
    .map((entry) => entry.teamId);
  const roundOneTeams = [
    ...lottery.resolvedPicks.map((pick) => pick.ownerTeamId),
    ...input.playoffTeamIds,
  ];
  // Real NBA Round 2 follows inverse regular-season record (not a snake reversal).
  const roundTwoTeams = [...preLotteryOrder, ...input.playoffTeamIds];
  const order: DraftOrderSlot[] = [
    ...roundOneTeams.map((teamId, index) => ({
      pickNumber: index + 1,
      round: 1 as const,
      teamId,
    })),
    ...roundTwoTeams.map((teamId, index) => ({
      pickNumber: 31 + index,
      round: 2 as const,
      teamId,
    })),
  ];

  const scouted = scoutProspects(input.prospects, input.scoutingLevel, input.seed);
  const scoutedBoard = [...scouted].sort((a, b) => {
    if (b.scoutedOverall !== a.scoutedOverall) return b.scoutedOverall - a.scoutedOverall;
    if (b.ceilingOverall !== a.ceilingOverall) return b.ceilingOverall - a.ceilingOverall;
    if (a.prospectId < b.prospectId) return -1;
    if (a.prospectId > b.prospectId) return 1;
    return 0;
  });

  const draftPicks = runAutoDraft({ order, board: scouted, teams: input.teams, seed: input.seed });

  return {
    version: DRAFT_LAB_VERSION,
    seed: input.seed,
    scoutingLevel: input.scoutingLevel,
    lottery,
    scoutedBoard,
    draftPicks,
    grading: gradingFor(input.prospects, draftPicks),
  };
}
