import type {
  DraftProspect,
  Position,
  ProspectSkillRatings,
  ScoutedProspect,
  ScoutingLevel,
  SimulationTendencies,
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

/**
 * Pre-audit fog, kept exact for drafts already underway when scouting was
 * retuned: sharper centres, elite prospects shielded from misses, and a
 * capped miss size for 90+ talent. New drafts never use this table.
 */
const FOG_LEGACY_BY_LEVEL: Record<ScoutingLevel, FogProfile> = {
  unscouted: {
    centreNoise: 6,
    extraHalfWidth: 4,
    trueSpreadFactor: 0.65,
    minHalfWidth: 5,
    skillNoise: 9,
    missChance: 0.12,
    missMin: 4,
    missMax: 7,
  },
  basic: {
    centreNoise: 3,
    extraHalfWidth: 2,
    trueSpreadFactor: 0.48,
    minHalfWidth: 3,
    skillNoise: 5,
    missChance: 0.06,
    missMin: 3,
    missMax: 5,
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

const FOG_BY_LEVEL: Record<ScoutingLevel, FogProfile> = {
  unscouted: {
    centreNoise: 8,
    extraHalfWidth: 8,
    trueSpreadFactor: 0.35,
    minHalfWidth: 8,
    skillNoise: 12,
    missChance: 0.16,
    missMin: 4,
    missMax: 8,
  },
  // Tuned so measured error lands near RMSE 4-4.5 (basic) / 1.8-2.2
  // (full-workout) with major misses (|error| >= 8) in the low teens /
  // ~3-4%: uncertainty should mostly live in *projection* (a correctly
  // scouted talent who fails to develop), not in reports that are simply
  // wrong about what a prospect is today.
  basic: {
    centreNoise: 4.5,
    extraHalfWidth: 5,
    trueSpreadFactor: 0.22,
    minHalfWidth: 4,
    skillNoise: 6,
    missChance: 0.13,
    missMin: 2,
    missMax: 5,
  },
  'full-workout': {
    centreNoise: 2,
    extraHalfWidth: 4,
    trueSpreadFactor: 0.15,
    minHalfWidth: 3,
    skillNoise: 3.5,
    missChance: 0.04,
    missMin: 2,
    missMax: 4,
  },
};

export function skillGradeFor(score: number): SkillGrade {
  if (!Number.isFinite(score)) throw new Error(`skillGradeFor: score must be finite (got ${String(score)})`);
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

const NBA_COMP_POOLS: Record<Position, Record<string, readonly string[]>> = {
  PG: {
    'Primary Creator': ['Rajon Rondo', 'Mike Conley', 'Tony Parker', 'Jalen Brunson'],
    '3-and-D Wing': ['Jrue Holiday', 'Kirk Hinrich', 'Derrick White', 'Marcus Smart'],
    'Defensive Wing': ['Gary Payton II', 'Alex Caruso', 'Marcus Smart', 'Avery Bradley'],
    'Floor Spacer': ['José Calderón', 'Patty Mills', 'Seth Curry', 'D.J. Augustin'],
    'Secondary Creator': ['Derrick White', 'George Hill', 'Malcolm Brogdon', 'Ricky Rubio'],
    'Transition Athlete': ['De’Aaron Fox-lite', 'Dennis Schröder', 'Eric Bledsoe', 'Darren Collison'],
    'Rotation Swingman': ['Monte Morris', 'Tyus Jones', 'T.J. McConnell', 'Delon Wright'],
  },
  SG: {
    'Primary Creator': ['Bradley Beal', 'C.J. McCollum', 'Jamal Crawford', 'Monta Ellis'],
    '3-and-D Wing': ['Danny Green', 'Kentavious Caldwell-Pope', 'Klay Thompson', 'Wesley Matthews'],
    'Defensive Wing': ['Tony Allen', 'Andre Roberson', 'Herbert Jones', 'Matisse Thybulle'],
    'Floor Spacer': ['Kyle Korver', 'Buddy Hield', 'Desmond Bane', 'J.J. Redick'],
    'Secondary Creator': ['Bogdan Bogdanović', 'Immanuel Quickley', 'Tyler Herro', 'Evan Fournier'],
    'Transition Athlete': ['Norman Powell', 'Gerald Green', 'J.R. Smith', 'Jason Richardson'],
    'Rotation Swingman': ['Josh Hart', 'Grayson Allen', 'Malik Monk', 'Gary Trent Jr.'],
  },
  SF: {
    'Primary Creator': ['Gordon Hayward', 'Andre Iguodala', 'Franz Wagner', 'Brandon Ingram'],
    '3-and-D Wing': ['Mikal Bridges', 'Robert Covington', 'OG Anunoby', 'Trevor Ariza'],
    'Defensive Wing': ['Andrei Kirilenko', 'Shane Battier', 'Herb Jones', 'Jaden McDaniels'],
    'Floor Spacer': ['Peja Stojaković', 'Michael Porter Jr.', 'Bojan Bogdanović', 'Joe Ingles'],
    'Secondary Creator': ['Nicolas Batum', 'Khris Middleton', 'Evan Turner', 'Boris Diaw'],
    'Glass Cleaner': ['Shawn Marion', 'Gerald Wallace', 'Josh Hart', 'Deni Avdija'],
    'Transition Athlete': ['Andrew Wiggins', 'Rudy Gay', 'Harrison Barnes', 'Corey Brewer'],
    'Rotation Swingman': ['Jae Crowder', 'Royce O’Neale', 'Kyle Kuzma', 'Kelly Oubre Jr.'],
  },
  PF: {
    'Primary Creator': ['Lamar Odom', 'Julius Randle', 'Paolo Banchero-lite', 'Boris Diaw'],
    '3-and-D Wing': ['Rashard Lewis', 'P.J. Tucker', 'Jerami Grant', 'Trey Murphy III'],
    'Defensive Wing': ['Draymond Green', 'Andrei Kirilenko', 'Paul Millsap', 'Serge Ibaka'],
    'Floor Spacer': ['Ryan Anderson', 'Lauri Markkanen', 'Channing Frye', 'Danilo Gallinari'],
    'Secondary Creator': ['Al Horford', 'Thaddeus Young', 'Dario Šarić', 'Aaron Gordon'],
    'Glass Cleaner': ['Zach Randolph', 'Kenneth Faried', 'Carlos Boozer', 'Taj Gibson'],
    'Transition Athlete': ['Shawn Kemp-lite', 'John Collins', 'Obi Toppin', 'Josh Smith'],
    'Rotation Swingman': ['Marcus Morris', 'Tobias Harris', 'Bobby Portis', 'Markieff Morris'],
  },
  C: {
    'Post Anchor': ['Rudy Gobert', 'Marc Gasol', 'Ivica Zubac', 'Steven Adams'],
    'Rim Runner': ['Clint Capela', 'DeAndre Jordan', 'Tyson Chandler', 'Jarrett Allen'],
    'Stretch Five': ['Brook Lopez', 'Myles Turner', 'Nikola Vučević', 'Kristaps Porziņģis'],
    'Interior Big': ['Jonas Valančiūnas', 'Al Horford', 'Jakob Poeltl', 'Isaiah Hartenstein'],
  },
};

const COMP_QUALIFIERS: Record<ScoutingLevel, readonly string[]> = {
  unscouted: ['Wild-card ', 'Boom-or-bust ', 'Early-look ', ''],
  basic: ['Diet ', 'Young ', 'Budget ', ''],
  'full-workout': ['', 'Lite ', 'Modern ', ''],
};

export function shadesOfCompsFor(primaryPosition: Position, archetype: string, rng: Rng): string[] {
  const posPool = NBA_COMP_POOLS[primaryPosition];
  const bucket = posPool[archetype] ?? Object.values(posPool)[0] ?? ['solid rotation pro'];
  const clean = [...new Set(bucket.map((name) => name.replace(/-lite$/i, '')))];
  const first = rng.pick(clean);
  const rest = clean.filter((name) => name !== first);
  if (rest.length === 0) return [first];
  const second = rng.pick(rest);
  return first === second ? [first] : [first, second];
}

function scoutedNbaCompFor(primaryPosition: Position, scoutedSkills: ProspectSkillRatings, scoutingLevel: ScoutingLevel, rng: Rng): string {
  const archetype = archetypeLabelFor(primaryPosition, scoutedSkills);
  const posPool = NBA_COMP_POOLS[primaryPosition];
  const bucket = posPool[archetype] ?? Object.values(posPool)[0] ?? ['solid rotation pro'];
  const comp = bucket[Math.floor(rng.next() * bucket.length)] ?? bucket[0] ?? 'solid rotation pro';
  const qualifiers = COMP_QUALIFIERS[scoutingLevel];
  const qualifier = qualifiers[Math.floor(rng.next() * qualifiers.length)] ?? '';
  return `${qualifier}${comp}`;
}

/**
 * Relative-shape helpers shared by every role classifier: thresholds scale
 * down for low-mean profiles (rookies whose skills sit in the 50s/60s) and
 * every label requires a genuine spike over the player's own average, so a
 * 63-OVR rookie with real perimeter/3PT shape reads by shape instead of
 * defaulting to a generic bucket. Veteran stars with 75+ means keep the
 * absolute thresholds exactly.
 */
function shapeOf(skills: ProspectSkillRatings) {
  const values = [skills.shooting, skills.creation, skills.defense, skills.rebounding, skills.athleticism];
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const adjusted = (threshold: number): number => threshold - Math.max(0, 70 - mean) * 0.75;
  const spikes = (skill: number, threshold: number, minSpike = 4): boolean => skill >= adjusted(threshold) && skill - mean >= minSpike;
  return { mean, adjusted, spikes };
}

export function archetypeLabelFor(primaryPosition: Position, skills: ProspectSkillRatings): string {
  const { spikes } = shapeOf(skills);
  if (primaryPosition === 'C') {
    // Order matters: check the rarer specializations before the default
    // big-man buckets, or Post Anchor/Interior Big swallow nearly every C.
    if (spikes(skills.shooting, 72)) return 'Stretch Five';
    if (spikes(skills.athleticism, 76)) return 'Rim Runner';
    if (spikes(skills.rebounding, 76) || spikes(skills.defense, 76)) return 'Post Anchor';
    return 'Interior Big';
  }
  if (spikes(skills.creation, 76)) return 'Primary Creator';
  if (spikes(skills.shooting, 74, 2) && spikes(skills.defense, 66, 2)) return '3-and-D Wing';
  if (spikes(skills.defense, 74)) return 'Defensive Wing';
  if (spikes(skills.shooting, 74)) return 'Floor Spacer';
  // Transition/athleticism before Secondary Creator, or the creation>=68
  // bucket captures every athletic guard before the check is reached.
  if (spikes(skills.athleticism, 76)) return 'Transition Athlete';
  if (spikes(skills.creation, 68)) return 'Secondary Creator';
  if (spikes(skills.rebounding, 74)) return 'Glass Cleaner';
  return 'Rotation Swingman';
}

/**
 * Paired offensive identity: what the player does with the ball, classified
 * from relative skill shape plus shot-diet tendencies when available. Same
 * overall, completely different roster-construction puzzle (a Movement
 * Shooter who defends forces different lineup math than one who doesn't).
 */
export function offensiveRoleFor(
  primaryPosition: Position,
  skills: ProspectSkillRatings,
  tendencies?: Partial<SimulationTendencies>,
): string {
  const { mean, spikes } = shapeOf(skills);
  const big = primaryPosition === 'C' || primaryPosition === 'PF';
  if (big && spikes(skills.creation, 72, 6)) return 'High-Post Hub';
  if (big && spikes(skills.shooting, 70)) return 'Stretch Big';
  if (spikes(skills.creation, 76)) return 'Offensive Engine';
  if (spikes(skills.shooting, 74, 4) && (tendencies?.threePointRate ?? 30) >= 24) return 'Movement Shooter';
  if (spikes(skills.athleticism, 74) && skills.creation >= mean) return 'Downhill Slasher';
  if (big && spikes(skills.rebounding, 72) && skills.athleticism >= mean - 2) return 'Play-Finishing Rim Runner';
  if (big && spikes(skills.rebounding, 74)) return 'Post Scorer';
  if (skills.creation >= mean + 2) return 'Secondary Connector';
  return big ? 'Play-Finishing Rim Runner' : 'Secondary Connector';
}

/** Paired defensive identity: how the player survives on that end. */
export function defensiveRoleFor(primaryPosition: Position, skills: ProspectSkillRatings): string {
  const { mean, spikes } = shapeOf(skills);
  const big = primaryPosition === 'C' || primaryPosition === 'PF';
  const defenseSpike = skills.defense - mean;
  if (big && (spikes(skills.defense, 74) || spikes(skills.rebounding, 76)) && skills.athleticism <= mean + 4) {
    return 'Drop Rim Anchor';
  }
  if (
    spikes(skills.defense, 74) &&
    (primaryPosition === 'PG' || primaryPosition === 'SG' || primaryPosition === 'SF' || skills.athleticism >= mean)
  ) {
    return 'Point-of-Attack Stopper';
  }
  if (defenseSpike <= -8) return 'Weak-Link Target';
  if (skills.defense >= mean + 2 && skills.athleticism >= mean + 2) return 'Switchable Wing';
  if (defenseSpike >= 4) return 'Roaming Help Defender';
  if (big) return 'Drop Rim Anchor';
  return defenseSpike <= -3 ? 'Weak-Link Target' : 'Roaming Help Defender';
}

/** "Movement Shooter · Switchable Wing" — the paired read front offices actually use. */
export function pairedRoleLabelFor(
  primaryPosition: Position,
  skills: ProspectSkillRatings,
  tendencies?: Partial<SimulationTendencies>,
): string {
  return `${offensiveRoleFor(primaryPosition, skills, tendencies)} · ${defensiveRoleFor(primaryPosition, skills)}`;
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

function blurbFor(primaryPosition: Position, compLabel: string, scoutedSkills: ProspectSkillRatings): string {
  let strongest: SkillKey = SKILL_KEYS[0];
  let weakest: SkillKey = SKILL_KEYS[0];
  for (const key of SKILL_KEYS) {
    if (scoutedSkills[key] > scoutedSkills[strongest]) strongest = key;
    if (scoutedSkills[key] < scoutedSkills[weakest]) weakest = key;
  }
  return `${compLabel} (${primaryPosition}) — ${STRENGTH_CLAUSES[strongest]}. Swing skill: ${SKILL_SINGULAR[weakest]}.`;
}

export function scoutProspect(
  prospect: DraftProspect,
  scoutingLevel: ScoutingLevel,
  rng: Rng,
  options?: { readonly legacyFog?: boolean },
): ScoutedProspect {
  if (prospect.trueFloorOverall > prospect.trueOverall || prospect.trueOverall > prospect.trueCeilingOverall) {
    throw new Error(`scoutProspect: prospect ${prospect.prospectId} has inconsistent true ratings`);
  }
  const legacyFog = options?.legacyFog === true;
  const fog = legacyFog ? FOG_LEGACY_BY_LEVEL[scoutingLevel] : FOG_BY_LEVEL[scoutingLevel];
  const trueHalfWidth = (prospect.trueCeilingOverall - prospect.trueFloorOverall) / 2;
  const halfWidth = Math.max(fog.minHalfWidth, Math.round(trueHalfWidth * fog.trueSpreadFactor + fog.extraHalfWidth));
  const missRoll = rng.next();
  let scoutedOverall: number;
  let skillBias = 0;
  // Current fog does not shield high-end prospects from scouting error:
  // projection misses happen to top recruits too. The legacy fog shielded
  // elites (and capped their miss size), which underway legacy drafts keep.
  const eliteMissFactor = legacyFog
    ? prospect.trueOverall >= 90
      ? 0.35
      : prospect.trueOverall >= 86
        ? 0.6
        : 1
    : prospect.trueOverall >= 90
      ? 1.15
      : prospect.trueOverall >= 86
        ? 1.05
        : 1;
  if (missRoll < fog.missChance * eliteMissFactor) {
    const direction = rng.next() < 0.5 ? -1 : 1;
    const missMax = legacyFog && prospect.trueOverall >= 90 ? Math.max(fog.missMin, Math.min(fog.missMax, fog.missMin + 1)) : fog.missMax;
    const extraMiss = fog.missMin + Math.floor(rng.next() * (missMax - fog.missMin + 1));
    const overallDelta = direction * (halfWidth + extraMiss);
    scoutedOverall = clampOverall(prospect.trueOverall + overallDelta);
    skillBias = Math.round(overallDelta * 0.55);
  } else {
    scoutedOverall = clampOverall(noisyValue(prospect.trueOverall, fog.centreNoise, rng));
    skillBias = Math.round((scoutedOverall - prospect.trueOverall) * 0.35);
  }
  const scoutedSkills: ProspectSkillRatings = {
    shooting: Math.max(0, Math.min(100, noisyValue(prospect.skills.shooting + skillBias, fog.skillNoise, rng))),
    creation: Math.max(0, Math.min(100, noisyValue(prospect.skills.creation + skillBias, fog.skillNoise, rng))),
    defense: Math.max(0, Math.min(100, noisyValue(prospect.skills.defense + skillBias, fog.skillNoise, rng))),
    rebounding: Math.max(0, Math.min(100, noisyValue(prospect.skills.rebounding + skillBias, fog.skillNoise, rng))),
    athleticism: Math.max(0, Math.min(100, noisyValue(prospect.skills.athleticism + skillBias, fog.skillNoise, rng))),
  };

  let floorOverall = clampOverall(scoutedOverall - halfWidth);
  let ceilingOverall = clampOverall(scoutedOverall + halfWidth);
  floorOverall = Math.min(floorOverall, scoutedOverall);
  ceilingOverall = Math.max(ceilingOverall, scoutedOverall);
  if (ceilingOverall - floorOverall < 2) {
    if (ceilingOverall < 99) ceilingOverall = floorOverall + 2;
    else floorOverall = ceilingOverall - 2;
  }

  const compArchetype = scoutedNbaCompFor(prospect.primaryPosition, scoutedSkills, scoutingLevel, rng);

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
    compArchetype,
    offensiveRole: offensiveRoleFor(prospect.primaryPosition, scoutedSkills),
    defensiveRole: defensiveRoleFor(prospect.primaryPosition, scoutedSkills),
    blurb: blurbFor(prospect.primaryPosition, compArchetype, scoutedSkills),
  };
}

export function scoutProspects(prospects: readonly DraftProspect[], scoutingLevel: ScoutingLevel, seed: string): ScoutedProspect[] {
  return prospects.map((prospect) => scoutProspect(prospect, scoutingLevel, createRng(`${seed}:scouting:${prospect.prospectId}`)));
}
