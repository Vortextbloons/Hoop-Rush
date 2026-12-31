import {
  slotGroupOf,
  type AutoDraftPick,
  type DraftOrderSlot,
  type DraftTeam,
  type GmPersonality,
  type Position,
  type ScoutedProspect,
} from '@hoop-rush/data-contracts';

import { createRng } from '../sim/rng.ts';
import { clamp, round2 } from '../domain/math.ts';

export interface AutoDraftInput {
  order: readonly DraftOrderSlot[];
  board: readonly ScoutedProspect[];
  teams: readonly DraftTeam[];
  seed?: string;
  /**
   * Primary positions already drafted by each team in earlier calls (e.g.
   * per-pick auto-draft loops). Seeded into each team's drafted history so
   * positional-need and center-logjam reads match a single batch call.
   */
  draftedPositionsByTeam?: Readonly<Record<string, readonly Position[]>>;
}

interface TeamState {
  team: DraftTeam;
  draftedPrimaryPositions: Position[];
  draftedCenters: number;
}

interface CandidateScore {
  prospect: ScoutedProspect;
  score: number;
  bestPlayerAvailable: number;
  positionalNeed: number;
  personality: number;
  centerAdjustment: number;
  skillFit: number;
  directionAdjustment: number;
  hardSkip: boolean;
  chaosCrush: boolean;
}

function rosterCounts(state: TeamState): { byPosition: Map<Position, number>; byGroup: Map<string, number> } {
  const byPosition = new Map<Position, number>();
  const byGroup = new Map<string, number>();
  const all = [...state.team.rosterPositions, ...state.draftedPrimaryPositions];
  for (const position of all) {
    byPosition.set(position, (byPosition.get(position) ?? 0) + 1);
    const group = slotGroupOf(position);
    byGroup.set(group, (byGroup.get(group) ?? 0) + 1);
  }
  return { byPosition, byGroup };
}

function positionalNeedBonus(state: TeamState, prospect: ScoutedProspect): number {
  const { byPosition, byGroup } = rosterCounts(state);
  const group = slotGroupOf(prospect.primaryPosition);
  const groupCount = byGroup.get(group) ?? 0;
  let bonus: number;
  if (prospect.primaryPosition === 'C') {
    bonus = groupCount === 0 ? 5 : groupCount === 1 ? 1 : -4;
  } else if (groupCount === 0) {
    bonus = 6;
  } else if (groupCount === 1) {
    bonus = 3;
  } else if (groupCount === 2) {
    bonus = 0;
  } else {
    bonus = -3;
  }
  if ((byPosition.get(prospect.primaryPosition) ?? 0) >= 2) bonus -= 2;
  const versatileFit = prospect.playablePositions.some(
    (position) => position !== prospect.primaryPosition && (byGroup.get(slotGroupOf(position)) ?? 0) === 0,
  );
  if (versatileFit) bonus += 1.5;
  return bonus;
}

function personalityBonus(personality: GmPersonality, prospect: ScoutedProspect): number {
  const spread = prospect.ceilingOverall - prospect.floorOverall;
  if (personality === 'win-now') {
    return clamp((prospect.age - 21) * 1.2 + (prospect.floorOverall - 70) * 0.08 - spread * 0.06, -6, 8);
  }
  if (personality === 'youth-movement') {
    return clamp(
      (21 - prospect.age) * 1.1 +
        (prospect.ceilingOverall - prospect.scoutedOverall) * 0.18 +
        Math.max(0, prospect.ceilingOverall - 85) * 0.08,
      -4,
      10,
    );
  }
  if (personality === 'chaos') {
    return clamp((21 - prospect.age) * 0.65 + (prospect.ceilingOverall - prospect.scoutedOverall) * 0.35, -4, 9);
  }
  return clamp((21 - prospect.age) * 0.3 + (prospect.ceilingOverall - prospect.floorOverall) * 0.05, -3, 4);
}

/**
 * Small fit bonus from the scouted skill bundle a position leans on
 * (creators create, wings shoot/stop, bigs rebound/stop). Kept inside
 * ±2.4 so it breaks near-ties toward the better-fitting prospect without
 * letting a skill grade outrank a clear talent gap — and flat skill
 * bundles score identically at every position, preserving prior order.
 */
function skillFitBonus(prospect: ScoutedProspect): number {
  const skills = prospect.scoutedSkills;
  const fit =
    prospect.primaryPosition === 'PG'
      ? skills.creation
      : prospect.primaryPosition === 'SG'
        ? skills.shooting
        : prospect.primaryPosition === 'SF'
          ? (skills.shooting + skills.defense) / 2
          : (skills.rebounding + skills.defense) / 2;
  return clamp((fit - 70) * 0.08, -2.4, 2.4);
}

function directionAdjustmentFor(state: TeamState, prospect: ScoutedProspect, round: number): number {
  const spread = prospect.ceilingOverall - prospect.scoutedOverall;
  if (state.team.rebuilding === true) {
    let adjustment = 0;
    if (prospect.age <= 21 && spread >= 4) adjustment += 2.5;
    if (prospect.age >= 25 && prospect.scoutedOverall < 74) adjustment -= 2;
    return adjustment;
  }
  if (state.team.contending === true) {
    let adjustment = 0;
    if (round === 1 && prospect.floorOverall >= 74) adjustment += 2;
    if (spread >= 8 && prospect.floorOverall < 70) adjustment -= 2.5;
    return adjustment;
  }
  return 0;
}

function scoreCandidate(state: TeamState, prospect: ScoutedProspect, jitter = 0, chaosCrush = false, round = 2): CandidateScore {
  const positionalNeed = positionalNeedBonus(state, prospect);
  const personality = personalityBonus(state.team.gmPersonality, prospect);
  const skillFit = skillFitBonus(prospect);
  const directionAdjustment = directionAdjustmentFor(state, prospect, round);
  let centerAdjustment = 0;
  let hardSkip = false;
  if (prospect.primaryPosition === 'C') {
    const rosterCenters = state.team.rosterPositions.filter((position) => position === 'C').length;
    const centerLogjam = rosterCenters + state.draftedCenters;
    if (state.team.hasFranchiseCenter) {
      centerAdjustment -= 8;
      if (centerLogjam >= 2) hardSkip = true;
    }
    const lastTwo = state.draftedPrimaryPositions.slice(-2);
    if (lastTwo.length === 2 && lastTwo.every((position) => position === 'C')) {
      hardSkip = true;
    }
  }
  const crushBonus = chaosCrush ? 9.5 : 0;
  const score =
    prospect.scoutedOverall + positionalNeed + personality + centerAdjustment + skillFit + directionAdjustment + jitter + crushBonus;
  return {
    prospect,
    score,
    bestPlayerAvailable: prospect.scoutedOverall,
    positionalNeed,
    personality,
    centerAdjustment,
    skillFit,
    directionAdjustment,
    hardSkip,
    chaosCrush,
  };
}

function groupWord(position: Position): string {
  if (position === 'C') return 'center';
  const group = slotGroupOf(position);
  if (group === 'G') return 'guard';
  if (group === 'F') return 'forward';
  return 'big';
}

function reasoningFor(state: TeamState, picked: CandidateScore, bestOverallRemaining: number): string {
  const prospect = picked.prospect;
  const { byPosition, byGroup } = rosterCounts(state);
  const drivers: string[] = [];
  const needDrivers: Array<{ text: string; weight: number }> = [];
  if ((byPosition.get(prospect.primaryPosition) ?? 0) === 0) {
    needDrivers.push({ text: `fills the ${prospect.primaryPosition} need`, weight: 3 });
  } else if ((byGroup.get(slotGroupOf(prospect.primaryPosition)) ?? 0) <= 1) {
    needDrivers.push({ text: `props up a thin ${groupWord(prospect.primaryPosition)} rotation`, weight: 2 });
  }
  if (state.team.gmPersonality === 'win-now' && prospect.age >= 22 && picked.personality > 1) {
    needDrivers.push({
      text: `win-now swing on a ready-made ${String(prospect.age)}-year-old (${String(prospect.floorOverall)} floor)`,
      weight: 3,
    });
  }
  if (picked.chaosCrush) {
    needDrivers.push({
      text: `Chaos GM fell in love with raw upside and reached early (ceiling ${String(prospect.ceilingOverall)})`,
      weight: 4,
    });
  }
  if (state.team.gmPersonality === 'youth-movement' && prospect.age <= 20 && prospect.ceilingOverall - prospect.scoutedOverall >= 6) {
    needDrivers.push({
      text: `youth-movement bet on a ${String(prospect.age)}-year-old with a ${String(prospect.ceilingOverall)} ceiling (${String(prospect.floorOverall)}-${String(prospect.ceilingOverall)} range)`,
      weight: 3,
    });
  }
  if (prospect.primaryPosition === 'C' && state.team.hasFranchiseCenter) {
    needDrivers.push({ text: 'talent outweighed the center logjam behind a franchise center', weight: 2 });
  }
  if (picked.directionAdjustment >= 2 && state.team.rebuilding === true) {
    needDrivers.push({
      text: `rebuilding bet on a ${String(prospect.age)}-year-old (${String(prospect.ceilingOverall)} ceiling) over a safer older floor`,
      weight: 2,
    });
  }
  if (picked.directionAdjustment >= 2 && state.team.contending === true) {
    needDrivers.push({ text: `contender's ready-now swing: ${String(prospect.floorOverall)} floor plays today`, weight: 2 });
  }
  if (picked.skillFit >= 1.5) {
    const fitWord =
      prospect.primaryPosition === 'PG'
        ? 'creation'
        : prospect.primaryPosition === 'SG'
          ? 'shooting'
          : prospect.primaryPosition === 'SF'
            ? 'two-way wing play'
            : 'frontcourt defense and glass work';
    needDrivers.push({ text: `brings the ${fitWord} the rotation lacked`, weight: 2 });
  }
  needDrivers.sort((a, b) => b.weight - a.weight);
  drivers.push(...needDrivers.slice(0, 2).map((driver) => driver.text));
  if (drivers.length === 0 || prospect.scoutedOverall >= bestOverallRemaining) {
    drivers.push(`best player available on our board (${String(prospect.scoutedOverall)})`);
  }
  if (drivers.length === 0) {
    drivers.push(`best fit on our board at this slot (${String(prospect.scoutedOverall)} scouted)`);
  }
  const sentence = drivers.join('; ');
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

function compareCandidates(a: CandidateScore, b: CandidateScore): number {
  if (b.score !== a.score) return b.score - a.score;
  if (b.prospect.scoutedOverall !== a.prospect.scoutedOverall) {
    return b.prospect.scoutedOverall - a.prospect.scoutedOverall;
  }
  if (b.prospect.ceilingOverall !== a.prospect.ceilingOverall) {
    return b.prospect.ceilingOverall - a.prospect.ceilingOverall;
  }
  if (a.prospect.prospectId < b.prospect.prospectId) return -1;
  if (a.prospect.prospectId > b.prospect.prospectId) return 1;
  return 0;
}

export function runAutoDraft(input: AutoDraftInput): AutoDraftPick[] {
  const states = new Map<string, TeamState>();
  for (const team of input.teams) {
    if (states.has(team.teamId)) throw new Error(`runAutoDraft: duplicate team ${team.teamId}`);
    const priorDrafted = [...(input.draftedPositionsByTeam?.[team.teamId as string] ?? [])];
    states.set(team.teamId, {
      team,
      draftedPrimaryPositions: priorDrafted,
      draftedCenters: priorDrafted.filter((position) => position === 'C').length,
    });
  }
  const remaining = new Map(input.board.map((prospect) => [prospect.prospectId, prospect]));
  if (remaining.size !== input.board.length) {
    throw new Error('runAutoDraft: duplicate prospectId on the scouted board');
  }

  const picks: AutoDraftPick[] = [];
  for (const slot of input.order) {
    const state = states.get(slot.teamId);
    if (state === undefined) throw new Error(`runAutoDraft: no team found for ${slot.teamId}`);
    if (remaining.size === 0) {
      throw new Error(`runAutoDraft: prospect pool exhausted at pick ${String(slot.pickNumber)}`);
    }
    let crushProspectId: string | null = null;
    if (input.seed !== undefined && state.team.gmPersonality === 'chaos') {
      const chaosRng = createRng(`${input.seed}:autodraft:chaos-reach:${String(slot.pickNumber)}:${state.team.teamId}`);
      if (slot.round === 1 && chaosRng.chance(0.15)) {
        const sortedByScouted = [...remaining.values()].sort(
          (a, b) => b.scoutedOverall - a.scoutedOverall || b.ceilingOverall - a.ceilingOverall || (a.prospectId < b.prospectId ? -1 : 1),
        );
        const reachBand = sortedByScouted
          .slice(4, 14)
          .filter((prospect) => prospect.age <= 21 && prospect.ceilingOverall - prospect.scoutedOverall >= 5);
        if (reachBand.length > 0) {
          crushProspectId = chaosRng.pick(reachBand).prospectId;
        }
      }
    }
    const scored = [...remaining.values()].map((prospect) => {
      const jitter =
        input.seed === undefined
          ? 0
          : (createRng(`${input.seed}:autodraft:jitter:${String(slot.pickNumber)}:${state.team.teamId}:${prospect.prospectId}`).next() * 2 -
              1) *
            1.4;
      return scoreCandidate(state, prospect, jitter, prospect.prospectId === crushProspectId, slot.round);
    });
    const eligible = scored.filter((candidate) => !candidate.hardSkip);
    const pool = eligible.length > 0 ? eligible : scored;
    pool.sort(compareCandidates);
    const picked = pool[0];
    if (picked === undefined) throw new Error('runAutoDraft: no candidate could be scored');
    const bestOverallRemaining = Math.max(...scored.map((candidate) => candidate.prospect.scoutedOverall));
    const prospect = picked.prospect;
    picks.push({
      pickNumber: slot.pickNumber,
      round: slot.round,
      teamId: state.team.teamId,
      displayName: state.team.displayName,
      gmPersonality: state.team.gmPersonality,
      prospectId: prospect.prospectId,
      prospectName: prospect.displayName,
      primaryPosition: prospect.primaryPosition,
      age: prospect.age,
      scoutedOverall: prospect.scoutedOverall,
      floorOverall: prospect.floorOverall,
      ceilingOverall: prospect.ceilingOverall,
      score: round2(picked.score),
      scoreComponents: {
        bestPlayerAvailable: round2(picked.bestPlayerAvailable),
        positionalNeed: round2(picked.positionalNeed),
        personality: round2(picked.personality),
        centerAdjustment: round2(picked.centerAdjustment),
        skillFit: round2(picked.skillFit),
      },
      reasoning: reasoningFor(state, picked, bestOverallRemaining),
    });
    remaining.delete(prospect.prospectId);
    state.draftedPrimaryPositions.push(prospect.primaryPosition);
    if (prospect.primaryPosition === 'C') state.draftedCenters += 1;
  }
  return picks;
}
