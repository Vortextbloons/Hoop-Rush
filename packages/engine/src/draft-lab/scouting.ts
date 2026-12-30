import type {
  DraftProspect,
  Position,
  ProspectSkillRatings,
  ScoutedProspect,
  ScoutingLevel,
  SkillGrade,
} from '@hoop-rush/data-contracts';
import { createRng, type Rng } from '../sim/rng.ts';

const SKILL_KEYS = ['shooting', 'creation', 'defense', 'rebounding', 'athleticism'] as const;
type SkillKey = (typeof SKILL_KEYS)[number];

interface FogProfile {
  centreNoise: number;
  extraHalfWidth: number;
  trueSpreadFactor: number;
  minHalfWidth: number;
  skillNoise: number;
  missChance: number;
  missMin: number;
  missMax: number;
}

// Higher scouting effort narrows the fog, and a small scout-miss chance lets
// genuine sleepers beat their ceiling or hyped prospects bust below their floor.
const FOG_BY_LEVEL: Record<ScoutingLevel, FogProfile> = {
  unscouted: {
    centreNoise: 6,
    extraHalfWidth: 4,
    trueSpreadFactor: 0.65,
    minHalfWidth: 5,
    skillNoise: 9,
    missChance: 0.16,
    missMin: 4,
    missMax: 7,
  },
  basic: {
    centreNoise: 3,
    extraHalfWidth: 2,
    trueSpreadFactor: 0.48,
    minHalfWidth: 3,
    skillNoise: 5,
    missChance: 0.12,
    missMin: 3,
    missMax: 6,
  },
  'full-workout': {
    centreNoise: 1,
    extraHalfWidth: 1,
    trueSpreadFactor: 0.35,
    minHalfWidth: 2,
    skillNoise: 2,
    missChance: 0.04,
    missMin: 2,
    missMax: 4,
  },
};

export function skillGradeFor(score: number): SkillGrade {
  if (!Number.isFinite(score))
    throw new Error(`skillGradeFor: score must be finite (got ${String(score)})`);
  const value = Math.max(0, Math.min(100, score));
  if (value >= 90) return 'A+';
  if (value >= 85) return 'A';
  if (value >= 82) return 'A-';
  if (value >= 78) return 'B+';
  if (value >= 74) return 'B';
  if (value >= 70) return 'B-';
  if (value >= 66) return 'C+';
  if (value >= 62) return 'C';
  if (value >= 58) return 'C-';
  if (value >= 52) return 'D';
  return 'F';
}

export function archetypeLabelFor(primaryPosition: Position, skills: ProspectSkillRatings): string {
  if (primaryPosition === 'C') {
    if (skills.rebounding >= 78 || skills.defense >= 78) return 'Post Anchor';
    if (skills.athleticism >= 75) return 'Rim Runner';
    if (skills.shooting >= 72) return 'Stretch Five';
    return 'Interior Big';
  }
  if (skills.creation >= 76) return 'Primary Creator';
  if (skills.shooting >= 74 && skills.defense >= 68) return '3-and-D Wing';
  if (skills.defense >= 76) return 'Defensive Wing';
  if (skills.shooting >= 74) return 'Floor Spacer';
  if (skills.creation >= 68) return 'Secondary Creator';
  if (skills.rebounding >= 74) return 'Glass Cleaner';
  if (skills.athleticism >= 78) return 'Transition Athlete';
  return 'Rotation Swingman';
}

const STRENGTH_CLAUSES: Record<SkillKey, string> = {
  shooting: 'strokes it from range with gravity that warps a defense',
  creation: 'bends defenses off the bounce and finds the open man',
  defense: 'changes possessions on the perimeter with real lateral pop',
  rebounding: 'ends possessions on the glass from his spot',
  athleticism: 'is an open-court weapon whose burst shows up in transition',
};

const SKILL_SINGULAR: Record<SkillKey, string> = {
  shooting: 'the jump shot',
  creation: 'playmaking polish',
  defense: 'defensive consistency',
  rebounding: 'rebounding',
  athleticism: 'explosiveness',
};

function clampOverall(value: number): number {
  return Math.max(40, Math.min(99, value));
}

function noisyValue(trueValue: number, noiseRange: number, rng: Rng): number {
  return Math.round(trueValue + (rng.next() * 2 - 1) * noiseRange);
}

function blurbFor(prospect: DraftProspect, scoutedSkills: ProspectSkillRatings): string {
  let strongest: SkillKey = SKILL_KEYS[0];
  let weakest: SkillKey = SKILL_KEYS[0];
  for (const key of SKILL_KEYS) {
    if (scoutedSkills[key] > scoutedSkills[strongest]) strongest = key;
    if (scoutedSkills[key] < scoutedSkills[weakest]) weakest = key;
  }
  return `${prospect.compArchetype} (${prospect.primaryPosition}) — ${STRENGTH_CLAUSES[strongest]}. Swing skill: ${SKILL_SINGULAR[weakest]}.`;
}

/**
 * Masks a prospect's true ratings behind a fuzzy scouted forecast. The
 * scouted centre jitters around the true overall and the floor/ceiling
 * range stays at least a few points wide at every scouting level.
 */
export function scoutProspect(
  prospect: DraftProspect,
  scoutingLevel: ScoutingLevel,
  rng: Rng,
): ScoutedProspect {
  if (
    prospect.trueFloorOverall > prospect.trueOverall ||
    prospect.trueOverall > prospect.trueCeilingOverall
  ) {
    throw new Error(`scoutProspect: prospect ${prospect.prospectId} has inconsistent true ratings`);
  }
  const fog = FOG_BY_LEVEL[scoutingLevel];
  const trueHalfWidth = (prospect.trueCeilingOverall - prospect.trueFloorOverall) / 2;
  const halfWidth = Math.max(
    fog.minHalfWidth,
    Math.round(trueHalfWidth * fog.trueSpreadFactor + fog.extraHalfWidth),
  );
  const missRoll = rng.next();
  let scoutedOverall: number;
  if (missRoll < fog.missChance) {
    // Sleeper (missed low) or bust (missed high) outside the normal floor-ceiling band.
    const direction = rng.next() < 0.5 ? -1 : 1;
    const extraMiss = fog.missMin + Math.floor(rng.next() * (fog.missMax - fog.missMin + 1));
    scoutedOverall = clampOverall(prospect.trueOverall + direction * (halfWidth + extraMiss));
  } else {
    scoutedOverall = clampOverall(noisyValue(prospect.trueOverall, fog.centreNoise, rng));
  }
  const scoutedSkills: ProspectSkillRatings = {
    shooting: Math.max(0, Math.min(100, noisyValue(prospect.skills.shooting, fog.skillNoise, rng))),
    creation: Math.max(0, Math.min(100, noisyValue(prospect.skills.creation, fog.skillNoise, rng))),
    defense: Math.max(0, Math.min(100, noisyValue(prospect.skills.defense, fog.skillNoise, rng))),
    rebounding: Math.max(
      0,
      Math.min(100, noisyValue(prospect.skills.rebounding, fog.skillNoise, rng)),
    ),
    athleticism: Math.max(
      0,
      Math.min(100, noisyValue(prospect.skills.athleticism, fog.skillNoise, rng)),
    ),
  };

  let floorOverall = clampOverall(scoutedOverall - halfWidth);
  let ceilingOverall = clampOverall(scoutedOverall + halfWidth);
  floorOverall = Math.min(floorOverall, scoutedOverall);
  ceilingOverall = Math.max(ceilingOverall, scoutedOverall);
  if (ceilingOverall - floorOverall < 2) {
    if (ceilingOverall < 99) ceilingOverall = floorOverall + 2;
    else floorOverall = ceilingOverall - 2;
  }

  return {
    prospectId: prospect.prospectId,
    displayName: prospect.displayName,
    primaryPosition: prospect.primaryPosition,
    playablePositions: prospect.playablePositions,
    age: prospect.age,
    scoutingLevel,
    scoutedOverall,
    floorOverall,
    ceilingOverall,
    scoutedSkills,
    skillTiers: {
      shooting: skillGradeFor(scoutedSkills.shooting),
      creation: skillGradeFor(scoutedSkills.creation),
      defense: skillGradeFor(scoutedSkills.defense),
      rebounding: skillGradeFor(scoutedSkills.rebounding),
      athleticism: skillGradeFor(scoutedSkills.athleticism),
    },
    compArchetype: prospect.compArchetype,
    blurb: blurbFor(prospect, scoutedSkills),
  };
}

/**
 * Scouts a whole class with one independently seeded stream per prospect,
 * so adding or removing a prospect never reshuffles anyone else's report.
 */
export function scoutProspects(
  prospects: readonly DraftProspect[],
  scoutingLevel: ScoutingLevel,
  seed: string,
): ScoutedProspect[] {
  return prospects.map((prospect) =>
    scoutProspect(prospect, scoutingLevel, createRng(`${seed}:scouting:${prospect.prospectId}`)),
  );
}
