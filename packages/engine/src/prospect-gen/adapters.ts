import type {
  DraftProspect,
  ProgressionTrajectory,
  ProspectHiddenArc,
  ProspectProfile,
  ScoutedProspect,
  ScoutingLevel,
} from '@hoop-rush/data-contracts';
import { scoutProspect } from '../draft-lab/scouting.ts';
import { createRng } from '../sim/rng.ts';

export function toDraftProspect(prospect: ProspectProfile): DraftProspect {
  return {
    prospectId: prospect.prospectId,
    displayName: prospect.displayName,
    primaryPosition: prospect.primaryPosition,
    playablePositions: [...prospect.playablePositions],
    age: prospect.age,
    trueOverall: prospect.trueOverall,
    trueFloorOverall: prospect.trueFloorOverall,
    trueCeilingOverall: prospect.trueCeilingOverall,
    skills: { ...prospect.draftSkills },
    compArchetype: prospect.compArchetype,
  };
}

export function toScoutedProspect(
  prospect: ProspectProfile,
  scoutingLevel: ScoutingLevel,
  seed: string,
): ScoutedProspect {
  return scoutProspect(
    toDraftProspect(prospect),
    scoutingLevel,
    createRng(`${seed}:prospect-scouting:${prospect.prospectId}`),
  );
}

export function progressionTrajectoryForArc(arc: ProspectHiddenArc): ProgressionTrajectory {
  switch (arc) {
    case 'Prodigy':
    case 'Steady':
    case 'Late Bloomer':
    case 'Boom-or-Bust':
    case 'Ageless Ironman':
      return arc;
    case 'Flash in the Pan':
      return 'Boom-or-Bust';
  }
}
