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
// Misses are rarer and shallower for elite true talent (see scoutProspect): a
// true top-5 prospect tumbling out of the lottery should be a legendary
// once-in-several-drafts story, not a per-seed slot-machine outcome.
const FOG_BY_LEVEL: Record<ScoutingLevel, FogProfile> = {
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

const NBA_COMP_POOLS: Record<Position, Record<string, readonly string[]>> = {
  PG: {
    'Primary Creator': ['Rajon Rondo', 'Mike Conley', 'Tony Parker', 'Jalen Brunson'],
    '3-and-D Wing': ['Jrue Holiday', 'Kirk Hinrich', 'Derrick White', 'Marcus Smart'],
    'Defensive Wing': ['Gary Payton II', 'Alex Caruso', 'Marcus Smart', 'Avery Bradley'],
    'Floor Spacer': ['José Calderón', 'Patty Mills', 'Seth Curry', 'D.J. Augustin'],
    'Secondary Creator': ['Derrick White', 'George Hill', 'Malcolm Brogdon', 'Ricky Rubio'],
    'Transition Athlete': [
      'De’Aaron Fox-lite',
      'Dennis Schröder',
      'Eric Bledsoe',
      'Darren Collison',
    ],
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

function scoutedNbaCompFor(
  primaryPosition: Position,
  scoutedSkills: ProspectSkillRatings,
  scoutingLevel: ScoutingLevel,
  rng: Rng,
): string {
  const archetype = archetypeLabelFor(primaryPosition, scoutedSkills);
  const posPool = NBA_COMP_POOLS[primaryPosition];
  const bucket = posPool[archetype] ?? Object.values(posPool)[0] ?? ['solid rotation pro'];
  const comp = bucket[Math.floor(rng.next() * bucket.length)] ?? bucket[0] ?? 'solid rotation pro';
  const qualifiers = COMP_QUALIFIERS[scoutingLevel];
  const qualifier = qualifiers[Math.floor(rng.next() * qualifiers.length)] ?? '';
  return `${qualifier}${comp}`;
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

function blurbFor(
  primaryPosition: Position,
  compLabel: string,
  scoutedSkills: ProspectSkillRatings,
): string {
  let strongest: SkillKey = SKILL_KEYS[0];
  let weakest: SkillKey = SKILL_KEYS[0];
  for (const key of SKILL_KEYS) {
    if (scoutedSkills[key] > scoutedSkills[strongest]) strongest = key;
    if (scoutedSkills[key] < scoutedSkills[weakest]) weakest = key;
  }
  return `${compLabel} (${primaryPosition}) — ${STRENGTH_CLAUSES[strongest]}. Swing skill: ${SKILL_SINGULAR[weakest]}.`;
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
  let skillBias = 0;
  // Elite true talent is scouted more reliably: misses are rarer and shallower,
  // so a true top-5 prospect only falls out of the lottery in rare drafts.
  const eliteMissFactor = prospect.trueOverall >= 90 ? 0.35 : prospect.trueOverall >= 86 ? 0.6 : 1;
  if (missRoll < fog.missChance * eliteMissFactor) {
    // Sleeper (missed low) or bust (missed high) outside the normal floor-ceiling band.
    const direction = rng.next() < 0.5 ? -1 : 1;
    const missMax =
      prospect.trueOverall >= 90
        ? Math.max(fog.missMin, Math.min(fog.missMax, fog.missMin + 1))
        : fog.missMax;
    const extraMiss = fog.missMin + Math.floor(rng.next() * (missMax - fog.missMin + 1));
    const overallDelta = direction * (halfWidth + extraMiss);
    scoutedOverall = clampOverall(prospect.trueOverall + overallDelta);
    // Shift scouted skill grades alongside major misses so reports stay internally believable.
    skillBias = Math.round(overallDelta * 0.55);
  } else {
    scoutedOverall = clampOverall(noisyValue(prospect.trueOverall, fog.centreNoise, rng));
    skillBias = Math.round((scoutedOverall - prospect.trueOverall) * 0.35);
  }
  const scoutedSkills: ProspectSkillRatings = {
    shooting: Math.max(
      0,
      Math.min(100, noisyValue(prospect.skills.shooting + skillBias, fog.skillNoise, rng)),
    ),
    creation: Math.max(
      0,
      Math.min(100, noisyValue(prospect.skills.creation + skillBias, fog.skillNoise, rng)),
    ),
    defense: Math.max(
      0,
      Math.min(100, noisyValue(prospect.skills.defense + skillBias, fog.skillNoise, rng)),
    ),
    rebounding: Math.max(
      0,
      Math.min(100, noisyValue(prospect.skills.rebounding + skillBias, fog.skillNoise, rng)),
    ),
    athleticism: Math.max(
      0,
      Math.min(100, noisyValue(prospect.skills.athleticism + skillBias, fog.skillNoise, rng)),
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

  // Generate fuzzy player comp from the scouted view only (never true ratings).
  const compArchetype = scoutedNbaCompFor(
    prospect.primaryPosition,
    scoutedSkills,
    scoutingLevel,
    rng,
  );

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
    blurb: blurbFor(prospect.primaryPosition, compArchetype, scoutedSkills),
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
