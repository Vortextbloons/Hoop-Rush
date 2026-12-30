import type {
  EraSimulationProfile,
  FullCourtOffensiveHierarchy,
  FullCourtRotationPlanInput,
  FullCourtTactics,
  ReconstructedThreePointProfile,
  Seed,
  SimulationAnchors,
  SimulationPlayer,
  SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { seedSchema } from '@hoop-rush/data-contracts';
import {
  createRng,
  fnv1a32,
  hex32,
  simulateRecordedFullCourtGame,
  type FullCourtGameInput,
} from '@hoop-rush/engine';
import { z } from 'zod';

/**
 * TEMPORARY headless experiment inputs.
 *
 * Nothing in this module mutates shipped simulation defaults. A scheme and an
 * opponent prep are compiled into the exact inputs the real Full Court engine
 * consumes: player tendencies/anchors, tactics, offensive hierarchy, rotation,
 * pace profile, and the engine's effects hook (which is baked into the
 * possession kernel's make/turnover/assist tables). The Coach hook below the
 * engine boundary drives the in-game levers.
 */

export const LAB_SCHEME_IDS = [
  'pace-and-space',
  'grit-and-grind',
  'heliocentric',
  'motion',
  'inside-out',
] as const;
export type LabSchemeId = (typeof LAB_SCHEME_IDS)[number];

export const LAB_PREP_IDS = [
  'blitz-the-alpha',
  'stay-home-on-shooters',
  'pack-the-paint',
  'attack-weak-link',
] as const;
export type LabPrepId = (typeof LAB_PREP_IDS)[number];

export const LAB_COACH_IDENTITIES = ['contender', 'balanced', 'tanker'] as const;
export type LabCoachIdentity = (typeof LAB_COACH_IDENTITIES)[number];

export const LAB_CLOSING_STYLES = [
  'offense-first',
  'defense-first',
  'small-ball-switch',
  'development-weird',
] as const;
export type LabClosingStyle = (typeof LAB_CLOSING_STYLES)[number];

export const LAB_SCHEME_LABELS: Readonly<Record<LabSchemeId, string>> = {
  'pace-and-space': 'Pace-and-Space',
  'grit-and-grind': 'Grit-and-Grind',
  heliocentric: 'Heliocentric',
  motion: 'Motion / Read-and-React',
  'inside-out': 'Inside-Out',
};

export const LAB_PREP_LABELS: Readonly<Record<LabPrepId, string>> = {
  'blitz-the-alpha': 'Blitz the Alpha',
  'stay-home-on-shooters': 'Stay Home on Shooters',
  'pack-the-paint': 'Pack the Paint',
  'attack-weak-link': 'Attack Weak Link',
};

export const LAB_PREP_SHORT: Readonly<Record<LabPrepId, string>> = {
  'blitz-the-alpha': 'Blitz',
  'stay-home-on-shooters': 'StayHome',
  'pack-the-paint': 'PackPaint',
  'attack-weak-link': 'AttackWeak',
};

export const LAB_SCHEME_TAGLINES: Readonly<Record<LabSchemeId, string>> = {
  'pace-and-space': 'Fast tempo, flood the perimeter, thin transition defense',
  'grit-and-grind': 'Slow, paint-packing, physical fouls, cramped spacing',
  heliocentric: 'Star-heavy usage and playmaking, predictable when doubled',
  motion: 'Ball movement, low turnovers, spread shots, fewer second chances',
  'inside-out': 'Post/rim gravity and glass crashing, slower and paint-bound',
};

export const LAB_PREP_NOTES: Readonly<Record<LabPrepId, string>> = {
  'blitz-the-alpha': 'Double the lead creator; opens catch-and-shoot threes and the glass',
  'stay-home-on-shooters': 'Run shooters off the line; concedes paint touches',
  'pack-the-paint': 'Wall off the rim; concedes above-the-break threes',
  'attack-weak-link': 'Hunt the weakest defender; overplays and leaks help/transition',
};

export const LAB_PREP_COUNTERS: Readonly<Record<LabSchemeId, LabPrepId>> = {
  'pace-and-space': 'stay-home-on-shooters',
  'grit-and-grind': 'pack-the-paint',
  heliocentric: 'blitz-the-alpha',
  motion: 'attack-weak-link',
  'inside-out': 'pack-the-paint',
};

/**
 * Scheme identity metadata. `tactics` is fed into the real Full Court tactics
 * adapter; `paceFactor` scales the shared era profile on top of neutral tactics
 * so each identity's tempo fingerprint is not diluted by the 0.94..1.06 enum.
 */
export interface LabSchemeDefinition {
  readonly id: LabSchemeId;
  readonly name: string;
  readonly tagline: string;
  readonly paceFactor: number;
  readonly tactics: FullCourtTactics;
  readonly beats: readonly LabPrepId[];
  readonly vulnerableTo: readonly LabPrepId[];
}

export const LAB_SCHEME_DEFINITIONS: Readonly<Record<LabSchemeId, LabSchemeDefinition>> = {
  'pace-and-space': {
    id: 'pace-and-space',
    name: LAB_SCHEME_LABELS['pace-and-space'],
    tagline: LAB_SCHEME_TAGLINES['pace-and-space'],
    paceFactor: 1.055,
    tactics: { pace: 'balanced', offense: 'perimeter', defense: 'balanced' },
    beats: ['pack-the-paint', 'blitz-the-alpha'],
    vulnerableTo: ['stay-home-on-shooters', 'attack-weak-link'],
  },
  'grit-and-grind': {
    id: 'grit-and-grind',
    name: LAB_SCHEME_LABELS['grit-and-grind'],
    tagline: LAB_SCHEME_TAGLINES['grit-and-grind'],
    paceFactor: 0.935,
    tactics: { pace: 'balanced', offense: 'interior', defense: 'protect-paint' },
    beats: ['blitz-the-alpha', 'attack-weak-link'],
    vulnerableTo: ['stay-home-on-shooters', 'pack-the-paint'],
  },
  heliocentric: {
    id: 'heliocentric',
    name: LAB_SCHEME_LABELS.heliocentric,
    tagline: LAB_SCHEME_TAGLINES.heliocentric,
    paceFactor: 1.0,
    tactics: { pace: 'balanced', offense: 'balanced', defense: 'balanced' },
    beats: ['attack-weak-link'],
    vulnerableTo: ['blitz-the-alpha', 'pack-the-paint'],
  },
  motion: {
    id: 'motion',
    name: LAB_SCHEME_LABELS.motion,
    tagline: LAB_SCHEME_TAGLINES.motion,
    paceFactor: 1.02,
    tactics: {
      pace: 'balanced',
      offense: 'ball-movement',
      defense: 'balanced',
      ballMovement: true,
    },
    beats: ['blitz-the-alpha', 'pack-the-paint'],
    vulnerableTo: ['attack-weak-link', 'stay-home-on-shooters'],
  },
  'inside-out': {
    id: 'inside-out',
    name: LAB_SCHEME_LABELS['inside-out'],
    tagline: LAB_SCHEME_TAGLINES['inside-out'],
    paceFactor: 0.97,
    tactics: { pace: 'balanced', offense: 'interior', defense: 'balanced' },
    beats: ['stay-home-on-shooters', 'attack-weak-link'],
    vulnerableTo: ['pack-the-paint', 'blitz-the-alpha'],
  },
};

export const LAB_PREP_DEFINITIONS: Readonly<
  Record<LabPrepId, { readonly id: LabPrepId; readonly name: string; readonly note: string }>
> = {
  'blitz-the-alpha': {
    id: 'blitz-the-alpha',
    name: LAB_PREP_LABELS['blitz-the-alpha'],
    note: LAB_PREP_NOTES['blitz-the-alpha'],
  },
  'stay-home-on-shooters': {
    id: 'stay-home-on-shooters',
    name: LAB_PREP_LABELS['stay-home-on-shooters'],
    note: LAB_PREP_NOTES['stay-home-on-shooters'],
  },
  'pack-the-paint': {
    id: 'pack-the-paint',
    name: LAB_PREP_LABELS['pack-the-paint'],
    note: LAB_PREP_NOTES['pack-the-paint'],
  },
  'attack-weak-link': {
    id: 'attack-weak-link',
    name: LAB_PREP_LABELS['attack-weak-link'],
    note: LAB_PREP_NOTES['attack-weak-link'],
  },
};

export const labSchemeIdSchema = z.enum(LAB_SCHEME_IDS);
export const labPrepIdSchema = z.enum(LAB_PREP_IDS);
export const labCoachIdentitySchema = z.enum(LAB_COACH_IDENTITIES);
export const labClosingStyleSchema = z.enum(LAB_CLOSING_STYLES);

export type EngineEffectsHook = NonNullable<
  NonNullable<Parameters<typeof simulateRecordedFullCourtGame>[2]>['effects']
>;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, digits = 2): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function roundInt(value: number): number {
  return Math.round(value);
}

export function playerOverall(player: SimulationPlayer): number {
  if (player.overall !== undefined) return player.overall;
  const r = player.ratings;
  return Math.round(
    (r.insideScoring +
      r.closeShot +
      r.midrange +
      r.threePoint +
      r.ballHandling +
      r.passing +
      r.perimeterDefense +
      r.interiorDefense +
      r.defensiveIq) /
      9,
  );
}

export function playerVersionKey(player: SimulationPlayer): string {
  return player.playerVersionId ?? `missing:${player.playerId}`;
}

export function hasEnginePlayerVersions(roster: readonly SimulationPlayer[]): boolean {
  return roster.every((player) => player.playerVersionId !== undefined);
}

export type PlayerShotStyle = 'perimeter' | 'interior' | 'hybrid';

function shotStyleOf(player: SimulationPlayer): PlayerShotStyle {
  const t = player.tendencies;
  const anchorRate = player.anchors?.threePointAttemptRate ?? null;
  const reconstructedRate = player.reconstructedThreePoint?.attemptRateConservative ?? null;
  const threeRate = Math.max(t.threePointRate / 100, anchorRate ?? 0, reconstructedRate ?? 0);
  const paintRate = clamp((t.rimFrequency + t.shortMidFrequency) / 100, 0, 1);
  if (threeRate >= 0.3 && threeRate >= paintRate * 0.7) return 'perimeter';
  if (paintRate >= 0.5 || t.postUpRate >= 14) return 'interior';
  if (threeRate >= 0.22) return 'perimeter';
  return 'hybrid';
}

function starScoreOf(player: SimulationPlayer): number {
  const anchorFga = player.anchors?.fieldGoalAttemptsPerGame ?? player.tendencies.shotRate * 0.45;
  return (
    playerOverall(player) * 0.55 +
    player.tendencies.usageRate * 0.45 +
    anchorFga * 0.55 +
    player.tendencies.isolationRate * 0.2
  );
}

export interface LabTeamSetup {
  readonly teamId: string;
  readonly displayName: string;
  readonly roster: readonly SimulationPlayer[];
  readonly identity: LabCoachIdentity;
  readonly scheme: LabSchemeId | null;
  readonly prep: LabPrepId | null;
}

export interface LabTeamProfile {
  readonly teamId: string;
  readonly displayName: string;
  readonly roster: readonly SimulationPlayer[];
  readonly identity: LabCoachIdentity;
  readonly scheme: LabSchemeId | null;
  readonly prep: LabPrepId | null;
  readonly strength: number;
  readonly alphaPlayerId: string;
  readonly alphaVersion: string;
  readonly starPlayerIds: readonly string[];
  readonly starVersions: readonly string[];
  readonly styleByVersion: ReadonlyMap<string, PlayerShotStyle>;
  readonly versionByPlayerId: ReadonlyMap<string, string>;
  readonly overallByPlayerId: ReadonlyMap<string, number>;
  readonly weakLinkExposure: number;
  readonly schemeExposure: number;
}

const SCHEME_EXPOSURE: Readonly<Record<LabSchemeId, number>> = {
  'pace-and-space': 1.3,
  motion: 1.2,
  heliocentric: 0.65,
  'inside-out': 0.4,
  'grit-and-grind': 0.25,
};

export function buildLabTeamProfile(
  setup: LabTeamSetup,
  baseRoster: readonly SimulationPlayer[] = setup.roster,
): LabTeamProfile {
  const roster = [...baseRoster];
  const scores = roster.map((player) => ({
    player,
    version: playerVersionKey(player),
    score: starScoreOf(player),
  }));
  const ordered = [...scores].sort(
    (a, b) => b.score - a.score || a.version.localeCompare(b.version),
  );
  const alpha = ordered[0] ?? scores[0];
  if (alpha === undefined) throw new Error(`lab coaching: team ${setup.teamId} has no players`);
  const stars = ordered.slice(0, 2);
  const styleByVersion = new Map<string, PlayerShotStyle>();
  const versionByPlayerId = new Map<string, string>();
  const overallByPlayerId = new Map<string, number>();
  for (const player of roster) {
    const version = playerVersionKey(player);
    styleByVersion.set(version, shotStyleOf(player));
    versionByPlayerId.set(player.playerId, version);
    overallByPlayerId.set(player.playerId, playerOverall(player));
  }
  const sortedOverall = roster.map((player) => playerOverall(player)).sort((a, b) => b - a);
  const topCount = Math.min(8, sortedOverall.length);
  const strength =
    topCount === 0
      ? 0
      : sortedOverall.slice(0, topCount).reduce((sum, value) => sum + value, 0) / topCount;
  const rotationPlayers = [...roster]
    .sort((a, b) => playerOverall(b) - playerOverall(a))
    .slice(0, 8);
  const weakestPerimeter =
    rotationPlayers.length === 0
      ? 60
      : Math.min(
          ...rotationPlayers.map(
            (player) => player.ratings.perimeterDefense * 0.6 + player.ratings.defensiveIq * 0.4,
          ),
        );
  const rosterExposure = clamp((72 - weakestPerimeter) / 28 + 0.85, 0.6, 1.25);
  const schemeExposure = setup.scheme === null ? 0.55 : SCHEME_EXPOSURE[setup.scheme];
  return {
    teamId: setup.teamId,
    displayName: setup.displayName,
    roster,
    identity: setup.identity,
    scheme: setup.scheme,
    prep: setup.prep,
    strength,
    alphaPlayerId: alpha.player.playerId,
    alphaVersion: alpha.version,
    starPlayerIds: stars.map((entry) => entry.player.playerId),
    starVersions: stars.map((entry) => entry.version),
    styleByVersion,
    versionByPlayerId,
    overallByPlayerId,
    weakLinkExposure: clamp(schemeExposure * rosterExposure, 0, 1.35),
    schemeExposure,
  };
}

export function labPaceFactor(setup: LabTeamSetup): number {
  const schemeFactor = setup.scheme === null ? 1 : LAB_SCHEME_DEFINITIONS[setup.scheme].paceFactor;
  const identityFactor =
    setup.identity === 'tanker' ? 1.045 : setup.identity === 'contender' ? 0.992 : 1;
  return schemeFactor * identityFactor;
}

export function labPaceProfile(
  profile: EraSimulationProfile,
  home: LabTeamSetup,
  away: LabTeamSetup,
): EraSimulationProfile {
  const factor = (labPaceFactor(home) + labPaceFactor(away)) / 2;
  if (Math.abs(factor - 1) < 1e-9) return profile;
  return {
    ...profile,
    parameters: {
      ...profile.parameters,
      pace: clamp(profile.parameters.pace * factor, 1, 130),
    },
  };
}

// ---------------------------------------------------------------------------
// Roster compilers: scheme + prep -> cloned player inputs
// ---------------------------------------------------------------------------

type MutablePlayerDraft = {
  source: SimulationPlayer;
  tendencies: SimulationTendencies;
  anchors: SimulationAnchors | undefined;
  reconstructed: ReconstructedThreePointProfile | null;
  offensiveLoad: NonNullable<SimulationPlayer['offensiveLoad']> | null;
  modified: boolean;
};

function toDraft(player: SimulationPlayer): MutablePlayerDraft {
  return {
    source: player,
    tendencies: { ...player.tendencies },
    anchors: player.anchors === undefined ? undefined : { ...player.anchors },
    reconstructed:
      player.reconstructedThreePoint === undefined
        ? null
        : {
            ...player.reconstructedThreePoint,
            zoneFloors: { ...player.reconstructedThreePoint.zoneFloors },
            evidence: {
              ...player.reconstructedThreePoint.evidence,
              sourceFields: [...player.reconstructedThreePoint.evidence.sourceFields],
            },
          },
    offensiveLoad:
      player.offensiveLoad === undefined
        ? null
        : {
            ...player.offensiveLoad,
          },
    modified: false,
  };
}

function finishDraft(draft: MutablePlayerDraft): SimulationPlayer {
  if (!draft.modified) return draft.source;
  const next: SimulationPlayer = {
    ...draft.source,
    tendencies: draft.tendencies,
    ...(draft.anchors === undefined ? {} : { anchors: draft.anchors }),
    ...(draft.reconstructed === null ? {} : { reconstructedThreePoint: draft.reconstructed }),
    ...(draft.offensiveLoad === null ? {} : { offensiveLoad: draft.offensiveLoad }),
  };
  return next;
}

function scaleTendency(
  draft: MutablePlayerDraft,
  key: keyof SimulationTendencies,
  factor: number,
  additive = 0,
): void {
  const current = draft.tendencies[key];
  const next = clamp(current * factor + additive, 0, 100);
  if (Math.abs(next - current) > 1e-9) {
    draft.tendencies[key] = round(next, 2);
    draft.modified = true;
  }
}

function blendTendency(
  draft: MutablePlayerDraft,
  key: keyof SimulationTendencies,
  mean: number,
  weight: number,
): void {
  const current = draft.tendencies[key];
  const next = clamp(current * (1 - weight) + mean * weight, 0, 100);
  if (Math.abs(next - current) > 1e-9) {
    draft.tendencies[key] = round(next, 2);
    draft.modified = true;
  }
}

function scaleAnchorThreeRate(draft: MutablePlayerDraft, factor: number): void {
  if (draft.anchors === undefined) return;
  const current = draft.anchors.threePointAttemptRate;
  if (current === null || current === undefined) return;
  const next = round(clamp(current * factor, 0, 1), 4);
  if (Math.abs(next - current) > 1e-9) {
    draft.anchors.threePointAttemptRate = next;
    draft.modified = true;
  }
}

function scaleAnchorFga(draft: MutablePlayerDraft, factor: number): void {
  if (draft.anchors !== undefined && draft.anchors.fieldGoalAttemptsPerGame !== undefined) {
    const current = draft.anchors.fieldGoalAttemptsPerGame;
    const next = round(Math.max(0, current * factor), 2);
    if (Math.abs(next - current) > 1e-9) {
      draft.anchors.fieldGoalAttemptsPerGame = next;
      draft.modified = true;
    }
  }
  if (draft.offensiveLoad !== null) {
    const current = draft.offensiveLoad.attemptsPer36;
    const next = round(clamp(current * factor, 0.5, 120), 2);
    if (Math.abs(next - current) > 1e-9) {
      draft.offensiveLoad.attemptsPer36 = next;
      draft.modified = true;
    }
    if (draft.offensiveLoad.observedAttemptsPer36 !== undefined) {
      draft.offensiveLoad.observedAttemptsPer36 = round(
        Math.max(0, draft.offensiveLoad.observedAttemptsPer36 * factor),
        2,
      );
    }
  }
}

function scaleReconstructedThree(draft: MutablePlayerDraft, factor: number): void {
  if (draft.reconstructed === null) return;
  const conservative = draft.reconstructed.attemptRateConservative;
  const mean = draft.reconstructed.attemptRateMean;
  const nextConservative = round(clamp(conservative * factor, 0, 1), 4);
  const nextMean = round(clamp(mean * factor, 0, 1), 4);
  if (Math.abs(nextConservative - conservative) > 1e-9 || Math.abs(nextMean - mean) > 1e-9) {
    draft.reconstructed.attemptRateConservative = nextConservative;
    draft.reconstructed.attemptRateMean = nextMean;
    draft.modified = true;
  }
}

function tiltShotProfile(
  draft: MutablePlayerDraft,
  scale: {
    readonly rim: number;
    readonly shortMid: number;
    readonly longMid: number;
    readonly cornerThree: number;
    readonly aboveBreakThree: number;
    readonly threePointRate?: number;
    readonly anchorThree?: number;
    readonly reconstructedThree?: number;
    readonly postUp?: number;
  },
): void {
  scaleTendency(draft, 'rimFrequency', scale.rim);
  scaleTendency(draft, 'shortMidFrequency', scale.shortMid);
  scaleTendency(draft, 'longMidFrequency', scale.longMid);
  scaleTendency(draft, 'cornerThreeFrequency', scale.cornerThree);
  scaleTendency(draft, 'aboveBreakThreeFrequency', scale.aboveBreakThree);
  if (scale.threePointRate !== undefined) {
    scaleTendency(draft, 'threePointRate', scale.threePointRate);
  }
  if (scale.postUp !== undefined) scaleTendency(draft, 'postUpRate', scale.postUp);
  if (scale.anchorThree !== undefined) {
    scaleAnchorThreeRate(draft, scale.anchorThree);
    if (scale.reconstructedThree !== undefined) {
      scaleReconstructedThree(draft, scale.reconstructedThree);
    }
  }
}

interface TeamBlendMeans {
  readonly usageRate: number;
  readonly anchorFga: number | null;
}

function teamBlendMeans(roster: readonly SimulationPlayer[]): TeamBlendMeans {
  const usageMean =
    roster.reduce((sum, p) => sum + p.tendencies.usageRate, 0) / Math.max(1, roster.length);
  const fgaValues = roster
    .map((p) => p.anchors?.fieldGoalAttemptsPerGame)
    .filter((value): value is number => value !== undefined);
  return {
    usageRate: usageMean,
    anchorFga:
      fgaValues.length > 0
        ? fgaValues.reduce((sum, value) => sum + value, 0) / fgaValues.length
        : null,
  };
}

function applySchemeToDraft(
  draft: MutablePlayerDraft,
  player: SimulationPlayer,
  profile: LabTeamProfile,
  scheme: LabSchemeId,
  means: TeamBlendMeans,
): void {
  const isAlpha = player.playerId === profile.alphaPlayerId;
  switch (scheme) {
    case 'pace-and-space': {
      scaleTendency(draft, 'transitionRate', 1.22);
      scaleTendency(draft, 'crashOffensiveGlassRate', 0.87);
      scaleTendency(draft, 'foulRate', 0.78);
      scaleTendency(draft, 'threePointRate', 1.08);
      scaleTendency(draft, 'turnoverRate', 1.03);
      scaleAnchorThreeRate(draft, 1.08);
      scaleReconstructedThree(draft, 1.06);
      scaleTendency(draft, 'rimFrequency', 0.92);
      scaleTendency(draft, 'shortMidFrequency', 0.92);
      scaleTendency(draft, 'cornerThreeFrequency', 1.06);
      scaleTendency(draft, 'aboveBreakThreeFrequency', 1.08);
      break;
    }
    case 'grit-and-grind': {
      const foulCurrent = draft.tendencies.foulRate;
      // Engine's defender foul factor caps at tendency 15; physical teams live at that cap.
      draft.tendencies.foulRate = round(
        clamp(Math.max(foulCurrent * 1.2 + 1, 15 + foulCurrent * 0.2), 0, 100),
        2,
      );
      draft.modified = true;
      scaleTendency(draft, 'crashOffensiveGlassRate', 1.15, 1);
      scaleTendency(draft, 'passRate', 0.82);
      scaleTendency(draft, 'threePointRate', 0.78);
      scaleAnchorThreeRate(draft, 0.78);
      scaleReconstructedThree(draft, 0.78);
      scaleTendency(draft, 'turnoverRate', 0.93);
      scaleTendency(draft, 'freeThrowRate', 1.08, 1);
      scaleTendency(draft, 'rimFrequency', 1.05);
      scaleTendency(draft, 'shortMidFrequency', 1.08);
      scaleTendency(draft, 'longMidFrequency', 1.04);
      scaleTendency(draft, 'cornerThreeFrequency', 0.85);
      scaleTendency(draft, 'aboveBreakThreeFrequency', 0.85);
      scaleTendency(draft, 'isolationRate', 1.08);
      scaleTendency(draft, 'postUpRate', 1.08);
      break;
    }
    case 'heliocentric': {
      if (isAlpha) {
        scaleTendency(draft, 'usageRate', 1, 9);
        scaleTendency(draft, 'isolationRate', 1.4, 2);
        scaleTendency(draft, 'pickAndRollBallHandlerRate', 1.18);
        scaleTendency(draft, 'passRate', 0.82);
        scaleTendency(draft, 'turnoverRate', 1.03, 0.5);
        scaleAnchorFga(draft, 1.28);
      } else {
        scaleTendency(draft, 'usageRate', 0.9);
        scaleTendency(draft, 'isolationRate', 0.88);
        scaleTendency(draft, 'spotUpRate', 1.1);
        scaleAnchorFga(draft, 0.92);
      }
      break;
    }
    case 'motion': {
      scaleTendency(draft, 'passRate', 1.1, 1);
      scaleTendency(draft, 'turnoverRate', 0.86);
      scaleTendency(draft, 'foulRate', 0.9);
      scaleTendency(draft, 'isolationRate', 0.72);
      scaleTendency(draft, 'cutRate', 1.15, 1);
      scaleTendency(draft, 'spotUpRate', 1.02);
      scaleTendency(draft, 'crashOffensiveGlassRate', 0.8);
      blendTendency(draft, 'usageRate', means.usageRate, 0.3);
      if (means.anchorFga !== null && draft.anchors?.fieldGoalAttemptsPerGame !== undefined) {
        const current = draft.anchors.fieldGoalAttemptsPerGame;
        const next = round(current * 0.7 + means.anchorFga * 0.3, 2);
        if (Math.abs(next - current) > 1e-9) {
          draft.anchors.fieldGoalAttemptsPerGame = next;
          draft.modified = true;
        }
      }
      break;
    }
    case 'inside-out': {
      scaleTendency(draft, 'postUpRate', 1.35, 1);
      scaleTendency(draft, 'crashOffensiveGlassRate', 1.32, 2);
      scaleTendency(draft, 'freeThrowRate', 1.1);
      scaleTendency(draft, 'foulRate', 1.12);
      scaleTendency(draft, 'turnoverRate', 1.05);
      scaleTendency(draft, 'passRate', 1.04);
      scaleTendency(draft, 'threePointRate', 0.9);
      scaleAnchorThreeRate(draft, 0.92);
      scaleReconstructedThree(draft, 0.92);
      scaleTendency(draft, 'rimFrequency', 1.08);
      scaleTendency(draft, 'shortMidFrequency', 1.1);
      scaleTendency(draft, 'cornerThreeFrequency', 0.92);
      scaleTendency(draft, 'aboveBreakThreeFrequency', 0.92);
      break;
    }
  }
}

function applyOpponentSchemeToDraft(draft: MutablePlayerDraft, opponentScheme: LabSchemeId): void {
  switch (opponentScheme) {
    case 'pace-and-space': {
      scaleTendency(draft, 'transitionRate', 1.15);
      scaleTendency(draft, 'crashOffensiveGlassRate', 1.1);
      break;
    }
    case 'inside-out': {
      scaleTendency(draft, 'transitionRate', 1.18);
      break;
    }
    case 'grit-and-grind': {
      scaleTendency(draft, 'turnoverRate', 1.08);
      break;
    }
    case 'motion':
    case 'heliocentric':
      break;
  }
}

function applyOwnPrepToDraft(
  draft: MutablePlayerDraft,
  player: SimulationPlayer,
  profile: LabTeamProfile,
  prep: LabPrepId,
): void {
  const isTopScorer = profile.starPlayerIds.includes(player.playerId);
  switch (prep) {
    case 'attack-weak-link': {
      if (isTopScorer) {
        scaleTendency(draft, 'usageRate', 1, 2);
        scaleTendency(draft, 'isolationRate', 1.1);
        scaleTendency(draft, 'pickAndRollBallHandlerRate', 1.05);
        scaleTendency(draft, 'passRate', 0.98);
        scaleAnchorFga(draft, 1.06);
      }
      scaleTendency(draft, 'turnoverRate', 0.98);
      scaleTendency(draft, 'rimFrequency', 1.06);
      scaleTendency(draft, 'shortMidFrequency', 1.03);
      break;
    }
    case 'blitz-the-alpha': {
      scaleTendency(draft, 'foulRate', 1.05);
      break;
    }
    case 'stay-home-on-shooters': {
      scaleTendency(draft, 'stealAttemptRate', 0.92);
      break;
    }
    case 'pack-the-paint': {
      scaleTendency(draft, 'blockAttemptRate', 1.06);
      scaleTendency(draft, 'stealAttemptRate', 0.95);
      break;
    }
  }
}

function applyOpponentPrepToDraft(draft: MutablePlayerDraft, prep: LabPrepId): void {
  switch (prep) {
    case 'blitz-the-alpha': {
      scaleTendency(draft, 'crashOffensiveGlassRate', 1.06);
      break;
    }
    case 'stay-home-on-shooters': {
      tiltShotProfile(draft, {
        rim: 1.06,
        shortMid: 1.04,
        longMid: 1.01,
        cornerThree: 0.9,
        aboveBreakThree: 0.89,
        threePointRate: 0.9,
        anchorThree: 0.9,
        reconstructedThree: 0.9,
      });
      scaleTendency(draft, 'spotUpRate', 0.97);
      break;
    }
    case 'pack-the-paint': {
      tiltShotProfile(draft, {
        rim: 0.97,
        shortMid: 0.98,
        longMid: 0.995,
        cornerThree: 1.05,
        aboveBreakThree: 1.06,
        threePointRate: 1.03,
        anchorThree: 1.02,
        reconstructedThree: 1.02,
        postUp: 0.93,
      });
      break;
    }
    case 'attack-weak-link':
      break;
  }
}

export interface CompiledTeamInput {
  readonly roster: readonly SimulationPlayer[];
  readonly tactics: FullCourtTactics;
  readonly hierarchy: FullCourtOffensiveHierarchy | undefined;
}

export function compileTeamRosterAndTactics(
  own: LabTeamProfile,
  opponent: LabTeamProfile,
): CompiledTeamInput {
  const means = teamBlendMeans(own.roster);
  const roster = own.roster.map((player) => {
    const draft = toDraft(player);
    if (own.scheme !== null) applySchemeToDraft(draft, player, own, own.scheme, means);
    if (opponent.scheme !== null) applyOpponentSchemeToDraft(draft, opponent.scheme);
    if (own.prep !== null) applyOwnPrepToDraft(draft, player, own, own.prep);
    if (opponent.prep !== null) applyOpponentPrepToDraft(draft, opponent.prep);
    return finishDraft(draft);
  });

  let tactics: FullCourtTactics =
    own.scheme === null
      ? { pace: 'balanced', offense: 'balanced', defense: 'balanced' }
      : { ...LAB_SCHEME_DEFINITIONS[own.scheme].tactics };
  if (own.prep === 'pack-the-paint') {
    tactics = { ...tactics, defense: 'protect-paint' };
  } else if (own.prep === 'blitz-the-alpha' && tactics.defense === 'balanced') {
    tactics = { ...tactics, defense: 'pressure' };
  }

  let hierarchy: FullCourtOffensiveHierarchy | undefined;
  if (own.scheme === 'heliocentric') {
    const secondaryId = own.starPlayerIds[1];
    const floorGeneral = [...own.roster]
      .filter((player) => player.playerId !== own.alphaPlayerId && player.playerId !== secondaryId)
      .sort(
        (a, b) =>
          b.ratings.passing +
            b.tendencies.passRate * 0.35 -
            (a.ratings.passing + a.tendencies.passRate * 0.35) ||
          a.playerId.localeCompare(b.playerId),
      )[0];
    hierarchy = {
      primaryPlayerId: own.alphaPlayerId,
      ...(secondaryId === undefined ? {} : { secondaryPlayerId: secondaryId }),
      ...(floorGeneral === undefined ? {} : { floorGeneralPlayerId: floorGeneral.playerId }),
    };
  } else if (own.scheme === 'inside-out') {
    const big = [...own.roster].sort(
      (a, b) =>
        (b.ratings.insideScoring + b.ratings.closeShot) * 0.5 +
          b.tendencies.postUpRate * 1.3 +
          (b.anchors?.fieldGoalAttemptsPerGame ?? b.tendencies.shotRate * 0.4) * 0.8 -
          ((a.ratings.insideScoring + a.ratings.closeShot) * 0.5 +
            a.tendencies.postUpRate * 1.3 +
            (a.anchors?.fieldGoalAttemptsPerGame ?? a.tendencies.shotRate * 0.4) * 0.8) ||
        a.playerId.localeCompare(b.playerId),
    )[0];
    const guard = [...own.roster]
      .filter((player) => player.playerId !== big?.playerId)
      .sort(
        (a, b) =>
          b.ratings.threePoint +
            b.tendencies.spotUpRate * 0.5 -
            (a.ratings.threePoint + a.tendencies.spotUpRate * 0.5) ||
          a.playerId.localeCompare(b.playerId),
      )[0];
    const general = [...own.roster]
      .filter((player) => player.playerId !== big?.playerId && player.playerId !== guard?.playerId)
      .sort(
        (a, b) =>
          b.ratings.passing +
            b.tendencies.passRate * 0.3 -
            (a.ratings.passing + a.tendencies.passRate * 0.3) ||
          a.playerId.localeCompare(b.playerId),
      )[0];
    if (big !== undefined) {
      hierarchy = {
        primaryPlayerId: big.playerId,
        ...(guard === undefined ? {} : { secondaryPlayerId: guard.playerId }),
        ...(general === undefined ? {} : { floorGeneralPlayerId: general.playerId }),
      };
    }
  }
  return { roster, tactics, hierarchy };
}

// ---------------------------------------------------------------------------
// Effects hook: scheme/prep make, turnover, assist adjustments
// ---------------------------------------------------------------------------

interface SideEffectMaps {
  readonly makeByVersion: ReadonlyMap<string, number>;
  readonly turnoverByVersion: ReadonlyMap<string, number>;
  readonly assist: number;
}

function blitzPotency(scheme: LabSchemeId | null): number {
  switch (scheme) {
    case 'heliocentric':
      return 1.1;
    case 'pace-and-space':
      return 0.45;
    case 'inside-out':
      return 0.5;
    case 'motion':
      return 0.45;
    case 'grit-and-grind':
      return 0.2;
    default:
      return 0.55;
  }
}

function sideEffects(offense: LabTeamProfile, defense: LabTeamProfile): SideEffectMaps {
  const makeByVersion = new Map<string, number>();
  const turnoverByVersion = new Map<string, number>();
  let assist = 0;

  // Scheme offensive / defensive effects.
  if (offense.scheme === 'pace-and-space') {
    assist += 5_000;
  } else if (offense.scheme === 'grit-and-grind') {
    assist -= 12_000;
  } else if (offense.scheme === 'heliocentric') {
    assist += 10_000;
  } else if (offense.scheme === 'motion') {
    assist -= 10_000;
  } else if (offense.scheme === 'inside-out') {
    assist += 8_000;
  }
  if (defense.scheme === 'pace-and-space') {
    assist += 8_000;
  } else if (defense.scheme === 'grit-and-grind') {
    assist -= 8_000;
  }

  for (const player of offense.roster) {
    const version = playerVersionKey(player);
    const style = offense.styleByVersion.get(version) ?? 'hybrid';
    const isAlpha = player.playerId === offense.alphaPlayerId;
    const isTopScorer = offense.starPlayerIds.includes(player.playerId);
    let make = 0;
    let turnover = 0;

    // Own offensive scheme.
    switch (offense.scheme) {
      case 'pace-and-space':
        make += 2_000 + (style === 'perimeter' ? 2_000 : 0);
        turnover += 2_500;
        break;
      case 'grit-and-grind':
        make -= 3_000;
        turnover -= 1_500;
        break;
      case 'heliocentric':
        make += isAlpha ? 32_000 : -2_000;
        turnover += isAlpha ? 500 : 0;
        break;
      case 'motion':
        make -= 12_000;
        turnover -= 3_000;
        break;
      case 'inside-out':
        make += 2_000 + (style === 'interior' ? 2_000 : 0);
        turnover += 3_000;
        break;
      case null:
        break;
    }

    // Opponent scheme defensive effects (how the other identity guards this team).
    switch (defense.scheme) {
      case 'pace-and-space':
        make += 3_000;
        turnover -= 1_500;
        break;
      case 'grit-and-grind':
        make -= 5_500 + (style === 'interior' ? 2_500 : style === 'perimeter' ? -1_000 : 0);
        turnover += 7_000;
        break;
      case 'inside-out':
        make += 2_000;
        break;
      case 'motion':
        make += 4_500;
        break;
      case 'heliocentric':
      case null:
        break;
    }

    // Own offense prep effects.
    switch (offense.prep) {
      case 'blitz-the-alpha':
        break;
      case 'stay-home-on-shooters':
        break;
      case 'pack-the-paint':
        break;
      case 'attack-weak-link':
        if (isTopScorer) {
          make += roundInt(11_500 * defense.weakLinkExposure);
        }
        turnover -= 1_600;
        break;
    }

    // Opponent defensive/offensive prep effects facing this team.
    switch (defense.prep) {
      case 'blitz-the-alpha': {
        const potency = blitzPotency(offense.scheme);
        if (isAlpha) {
          make -= roundInt(20_000 * potency);
          turnover += roundInt(20_000 * potency);
        } else {
          make += roundInt(4_000 * potency);
          turnover += roundInt(800 * potency);
        }
        if (offense.scheme === 'heliocentric') {
          make -= 5_000;
          turnover += 1_600;
        }
        break;
      }
      case 'stay-home-on-shooters': {
        if (offense.scheme === 'pace-and-space' || offense.scheme === 'motion') {
          make -= 5_000;
        } else if (offense.scheme === 'inside-out') {
          make += 6_500;
        } else if (offense.scheme === 'grit-and-grind') {
          make += 3_500;
        } else if (offense.scheme === 'heliocentric') {
          make += 4_500;
        } else if (style === 'perimeter') {
          make -= 2_500;
        } else if (style === 'interior') {
          make += 2_500;
        }
        break;
      }
      case 'pack-the-paint': {
        if (offense.scheme === 'inside-out' || offense.scheme === 'grit-and-grind') {
          make -= 13_500;
        } else if (offense.scheme === 'pace-and-space') {
          make += 16_000;
        } else if (offense.scheme === 'motion') {
          make += 9_000;
        } else if (offense.scheme === 'heliocentric') {
          make -= 1_500;
        }
        if (style === 'interior') {
          make -= 1_600;
          turnover += 800;
        } else if (style === 'perimeter') {
          make += 1_500;
        }
        break;
      }
      case 'attack-weak-link':
        make += 1_200;
        break;
    }

    makeByVersion.set(version, clamp(Math.round(make), -50_000, 50_000));
    turnoverByVersion.set(version, clamp(Math.round(turnover), -50_000, 50_000));
  }

  return {
    makeByVersion,
    turnoverByVersion,
    assist: clamp(Math.round(assist), -60_000, 60_000),
  };
}

export function buildLabEffects(home: LabTeamProfile, away: LabTeamProfile): EngineEffectsHook {
  const homeEffects = sideEffects(home, away);
  const awayEffects = sideEffects(away, home);
  const maps = [homeEffects, awayEffects] as const;
  return {
    makeAdjustment(facts) {
      return maps[facts.offenseSide].makeByVersion.get(facts.shooterVersion) ?? 0;
    },
    turnoverAdjustment(facts) {
      return maps[facts.offenseSide].turnoverByVersion.get(facts.handlerVersion) ?? 0;
    },
    assistAdjustment(facts) {
      return maps[facts.offenseSide].assist;
    },
    setActiveUnits() {},
    recordStintSeconds() {},
    recordTrip() {},
    halftime() {},
  };
}

// ---------------------------------------------------------------------------
// Rotation / AI coaching identities
// ---------------------------------------------------------------------------

function schemeFit(player: SimulationPlayer, scheme: LabSchemeId | null): number {
  const r = player.ratings;
  const t = player.tendencies;
  const overall = playerOverall(player);
  const height = player.heightInches ?? 78;
  switch (scheme) {
    case 'pace-and-space':
      return (
        overall +
        (r.threePoint - 70) * 0.18 +
        (t.threePointRate - 24) * 0.06 +
        (r.speed - 70) * 0.12 +
        (t.transitionRate - 12) * 0.1 +
        (r.passing - 70) * 0.05 -
        (t.postUpRate - 8) * 0.06
      );
    case 'grit-and-grind':
      return (
        overall +
        (r.interiorDefense - 70) * 0.15 +
        (r.perimeterDefense - 70) * 0.12 +
        (r.defensiveIq - 70) * 0.12 +
        (r.strength - 70) * 0.08 +
        (r.steal - 70) * 0.08 +
        (r.offensiveRebound - 70) * 0.1 +
        (r.defensiveRebound - 70) * 0.08 +
        (t.foulRate - 4) * 0.08 -
        (t.turnoverRate - 12) * 0.12 -
        Math.max(0, t.threePointRate - 25) * 0.06
      );
    case 'heliocentric':
      return (
        overall +
        (r.ballHandling - 70) * 0.1 +
        (r.passing - 70) * 0.08 +
        (t.isolationRate - 8) * 0.1 +
        (t.usageRate - 18) * 0.08 +
        (t.shotRate - 18) * 0.05
      );
    case 'motion':
      return (
        overall +
        (r.passing - 70) * 0.18 +
        (r.offensiveIq - 70) * 0.12 +
        (r.threePoint - 70) * 0.1 +
        (t.cutRate - 10) * 0.12 +
        (r.ballHandling - 70) * 0.08 -
        (t.isolationRate - 8) * 0.15 -
        (t.turnoverRate - 12) * 0.08
      );
    case 'inside-out':
      return (
        overall +
        (r.insideScoring - 70) * 0.16 +
        (r.closeShot - 70) * 0.1 +
        (t.postUpRate - 10) * 0.15 +
        (r.offensiveRebound - 70) * 0.12 +
        (r.strength - 70) * 0.08 +
        (height - 78) * 0.2 +
        (r.passing - 70) * 0.04
      );
    case null:
      return overall;
  }
}

export function labSchemeFitScore(player: SimulationPlayer, scheme: LabSchemeId | null): number {
  return round(schemeFit(player, scheme), 2);
}

export type ClosingScoreFn = (player: SimulationPlayer) => number;

export function closingStyleScore(style: LabClosingStyle, player: SimulationPlayer): number {
  const r = player.ratings;
  const t = player.tendencies;
  const overall = playerOverall(player);
  const height = player.heightInches ?? 78;
  switch (style) {
    case 'offense-first':
      return (
        overall * 0.35 +
        r.insideScoring * 0.18 +
        r.closeShot * 0.08 +
        r.midrange * 0.08 +
        r.threePoint * 0.16 +
        r.ballHandling * 0.1 +
        r.passing * 0.08 +
        t.usageRate * 0.22 +
        t.shotRate * 0.12
      );
    case 'defense-first':
      return (
        overall * 0.25 +
        r.perimeterDefense * 0.28 +
        r.interiorDefense * 0.26 +
        r.defensiveIq * 0.22 +
        r.steal * 0.12 +
        r.block * 0.12 +
        r.defensiveRebound * 0.12 +
        r.strength * 0.08
      );
    case 'small-ball-switch':
      return (
        overall * 0.2 +
        r.perimeterDefense * 0.3 +
        r.defensiveIq * 0.2 +
        r.steal * 0.16 +
        r.threePoint * 0.16 +
        r.speed * 0.12 +
        r.ballHandling * 0.08 -
        Math.max(0, height - 81) * 0.55 -
        Math.max(0, 62 - r.speed) * 0.2
      );
    case 'development-weird':
      return (
        (100 - overall) * 0.7 +
        r.threePoint * 0.12 +
        r.speed * 0.1 +
        r.defensiveIq * 0.08 +
        (height < 79 ? 5 : 0) +
        (height > 83 ? 3 : 0) +
        (t.postUpRate > 12 ? 3 : 0)
      );
  }
}

function hasPlayable(
  player: SimulationPlayer,
  predicate: (position: NonNullable<SimulationPlayer['positions']>[number]) => boolean,
): boolean {
  return player.positions.some(predicate);
}

function selectFiveWithShape(
  roster: readonly SimulationPlayer[],
  scores: ReadonlyMap<string, number>,
  options: { readonly smallBall?: boolean; readonly weird?: boolean } = {},
): readonly SimulationPlayer[] {
  const sorted = [...roster].sort(
    (a, b) =>
      (scores.get(b.playerId) ?? 0) - (scores.get(a.playerId) ?? 0) ||
      a.playerId.localeCompare(b.playerId),
  );
  if (sorted.length <= 5) return sorted;
  const picked = sorted.slice(0, 5);
  if (options.weird) return picked;
  // Keep a sane guard/big mix where the roster allows it.
  const guards = picked.filter((p) => hasPlayable(p, (pos) => pos === 'PG' || pos === 'SG'));
  const bigs = picked.filter((p) => hasPlayable(p, (pos) => pos === 'C' || pos === 'PF'));
  const wantsGuard = guards.length === 0;
  const wantsBig = bigs.length === 0;
  if (!wantsGuard && !wantsBig) return picked;
  const result = [...picked];
  const addReplacement = (targetIndex: number, candidate: SimulationPlayer): void => {
    if (result.some((p) => p.playerId === candidate.playerId)) return;
    const outIndex = result.findIndex(
      (p) =>
        !hasPlayable(p, (pos) =>
          targetIndex === 0 ? pos === 'PG' || pos === 'SG' : pos === 'C' || pos === 'PF',
        ),
    );
    if (outIndex >= 0) result[outIndex] = candidate;
  };
  if (wantsGuard) {
    const guard = sorted.find(
      (p) => !picked.includes(p) && hasPlayable(p, (pos) => pos === 'PG' || pos === 'SG'),
    );
    if (guard !== undefined) addReplacement(0, guard);
  }
  if (wantsBig) {
    const big = sorted.find(
      (p) => !picked.includes(p) && hasPlayable(p, (pos) => pos === 'C' || pos === 'PF'),
    );
    if (big !== undefined) addReplacement(1, big);
  }
  return result;
}

export function rankClosingPlayers(
  roster: readonly SimulationPlayer[],
  style: LabClosingStyle,
): readonly string[] {
  return [...roster]
    .sort(
      (a, b) =>
        closingStyleScore(style, b) - closingStyleScore(style, a) ||
        a.playerId.localeCompare(b.playerId),
    )
    .map((player) => player.playerId);
}

export function selectFiveByClosingStyle(
  roster: readonly SimulationPlayer[],
  style: LabClosingStyle,
  excludedIds: ReadonlySet<string> = new Set<string>(),
): readonly string[] {
  const eligible = roster.filter((player) => !excludedIds.has(player.playerId));
  const scores = new Map(
    eligible.map((player) => [player.playerId, closingStyleScore(style, player)]),
  );
  return selectFiveWithShape(eligible, scores, {
    smallBall: style === 'small-ball-switch',
    weird: style === 'development-weird',
  }).map((player) => player.playerId);
}

export function defaultClosingStyle(
  identity: LabCoachIdentity,
  scheme: LabSchemeId | null,
  opponentScheme: LabSchemeId | null,
  opponentPrep: LabPrepId | null,
): LabClosingStyle {
  if (identity === 'tanker') return 'development-weird';
  const perimeterOpponent =
    opponentScheme === 'pace-and-space' ||
    opponentScheme === 'motion' ||
    opponentPrep === 'blitz-the-alpha';
  if (identity === 'contender') {
    if (perimeterOpponent) return 'small-ball-switch';
    if (opponentScheme === 'inside-out' || opponentScheme === 'grit-and-grind') {
      return 'defense-first';
    }
    if (opponentScheme === 'heliocentric') return 'defense-first';
    return scheme === 'heliocentric' || scheme === 'motion' ? 'offense-first' : 'defense-first';
  }
  if (perimeterOpponent) return 'small-ball-switch';
  return 'defense-first';
}

export function allocateIntegerMinutes(
  weights: readonly number[],
  total: number,
  cap: number,
): number[] {
  const result = weights.map(() => 0);
  const active = weights
    .map((weight, index) => ({ weight: Math.max(0, weight), index }))
    .filter((entry) => entry.weight > 0);
  if (active.length === 0) return result;
  let remaining = total;
  let pool = [...active];
  while (remaining > 0 && pool.length > 0) {
    const weightTotal = pool.reduce((sum, entry) => sum + entry.weight, 0);
    let assigned = 0;
    for (const entry of pool) {
      if (remaining <= 0) break;
      const room = cap - (result[entry.index] ?? 0);
      if (room <= 0) continue;
      const ideal = Math.max(
        1,
        Math.round((remaining * entry.weight) / Math.max(1e-9, weightTotal)),
      );
      const give = Math.min(room, ideal, remaining);
      if (give <= 0) continue;
      result[entry.index] = (result[entry.index] ?? 0) + give;
      remaining -= give;
      assigned += give;
    }
    pool = pool.filter((entry) => (result[entry.index] ?? 0) < cap);
    if (assigned === 0) {
      const top = [...pool].sort((a, b) => b.weight - a.weight)[0];
      if (top === undefined) break;
      result[top.index] = (result[top.index] ?? 0) + 1;
      remaining -= 1;
    }
  }
  // Ensure the full total lands even when cap pressure stops the proportional pass.
  let guard = 0;
  while (remaining > 0 && guard < total * 4) {
    guard += 1;
    const best = active
      .filter((entry) => (result[entry.index] ?? 0) < cap)
      .sort(
        (a, b) =>
          b.weight - a.weight ||
          (result[a.index] ?? 0) - (result[b.index] ?? 0) ||
          a.index - b.index,
      )[0];
    if (best === undefined) break;
    result[best.index] = (result[best.index] ?? 0) + 1;
    remaining -= 1;
  }
  return result;
}

function allocateTankerMinutes(
  roster: readonly SimulationPlayer[],
  scheme: LabSchemeId | null,
): Map<string, number> {
  const fits = new Map(roster.map((player) => [player.playerId, schemeFit(player, scheme)]));
  const maxFit = Math.max(1, ...fits.values());
  const weights = roster.map((player) => {
    const fit = fits.get(player.playerId) ?? 60;
    const devWeight = Math.max(8, 115 - fit) + 0.2 * Math.max(0, fit - 60);
    return Math.max(1, devWeight * (0.9 + 0.1 * (fit / maxFit)));
  });
  const minutes = allocateIntegerMinutes(weights, 240, 31);
  return new Map(roster.map((player, index) => [player.playerId, minutes[index] ?? 0]));
}

function allocateContenderMinutes(
  roster: readonly SimulationPlayer[],
  scheme: LabSchemeId | null,
): Map<string, number> {
  const ranked = [...roster]
    .map((player) => ({
      player,
      fit: schemeFit(player, scheme),
    }))
    .sort((a, b) => b.fit - a.fit || a.player.playerId.localeCompare(b.player.playerId));
  const pool = ranked.slice(0, Math.min(8, ranked.length));
  const minFit = Math.min(...pool.map((entry) => entry.fit));
  // Tighten to the top 8 without pushing stars into deep-fatigue territory.
  const weights = pool.map((entry) => (entry.fit - minFit + 8) ** 1.9);
  const minutes = allocateIntegerMinutes(weights, 240, 36);
  const result = new Map<string, number>();
  for (const player of roster) result.set(player.playerId, 0);
  pool.forEach((entry, index) => {
    result.set(entry.player.playerId, minutes[index] ?? 0);
  });
  return result;
}

function allocateBalancedMinutes(
  roster: readonly SimulationPlayer[],
  scheme: LabSchemeId | null,
): Map<string, number> {
  const ranked = [...roster]
    .map((player) => ({ player, fit: schemeFit(player, scheme) }))
    .sort((a, b) => b.fit - a.fit || a.player.playerId.localeCompare(b.player.playerId));
  const pool = ranked.slice(0, Math.min(9, ranked.length));
  const minFit = Math.min(...pool.map((entry) => entry.fit));
  const weights = pool.map((entry) => Math.max(1, entry.fit - minFit + 12) ** 1.2);
  const minutes = allocateIntegerMinutes(weights, 240, 35);
  const result = new Map<string, number>();
  for (const player of roster) result.set(player.playerId, 0);
  pool.forEach((entry, index) => {
    result.set(entry.player.playerId, minutes[index] ?? 0);
  });
  return result;
}

export function buildLabRotation(
  profile: LabTeamProfile,
  seed: Seed,
  gameKey: string,
  opponentScheme: LabSchemeId | null,
  opponentPrep: LabPrepId | null,
): {
  rotation: FullCourtRotationPlanInput;
  closingStyle: LabClosingStyle;
  pregameClosingFive: readonly string[];
} {
  const roster = profile.roster;
  let minutesMap: Map<string, number>;
  if (profile.identity === 'contender') {
    minutesMap = allocateContenderMinutes(roster, profile.scheme);
  } else if (profile.identity === 'tanker') {
    minutesMap = allocateTankerMinutes(roster, profile.scheme);
  } else {
    minutesMap = allocateBalancedMinutes(roster, profile.scheme);
  }
  // Guarantee starters have positive minutes if a tiny allocation edge case occurred.
  const sortedByMinutes = [...roster].sort(
    (a, b) =>
      (minutesMap.get(b.playerId) ?? 0) - (minutesMap.get(a.playerId) ?? 0) ||
      schemeFit(b, profile.scheme) - schemeFit(a, profile.scheme) ||
      a.playerId.localeCompare(b.playerId),
  );
  const closingStyle = defaultClosingStyle(
    profile.identity,
    profile.scheme,
    opponentScheme,
    opponentPrep,
  );
  const closingRanking = rankClosingPlayers(roster, closingStyle);
  const closingFive = closingRanking.slice(0, 5);
  for (const id of closingFive) {
    if ((minutesMap.get(id) ?? 0) <= 0) minutesMap.set(id, 1);
  }
  // Rebalance if closing-five floor edits pushed the total off 240.
  let total = roster.reduce((sum, p) => sum + (minutesMap.get(p.playerId) ?? 0), 0);
  let guard = 0;
  while (total > 240 && guard < 200) {
    guard += 1;
    const donor = [...roster]
      .filter((p) => (minutesMap.get(p.playerId) ?? 0) > 1)
      .sort(
        (a, b) =>
          (minutesMap.get(b.playerId) ?? 0) - (minutesMap.get(a.playerId) ?? 0) ||
          a.playerId.localeCompare(b.playerId),
      )[0];
    if (donor === undefined) break;
    minutesMap.set(donor.playerId, (minutesMap.get(donor.playerId) ?? 0) - 1);
    total -= 1;
  }
  while (total < 240 && guard < 400) {
    guard += 1;
    const receiver = [...roster]
      .filter((p) => (minutesMap.get(p.playerId) ?? 0) < 48)
      .sort(
        (a, b) =>
          (minutesMap.get(b.playerId) ?? 0) - (minutesMap.get(a.playerId) ?? 0) ||
          a.playerId.localeCompare(b.playerId),
      )[0];
    if (receiver === undefined) break;
    minutesMap.set(receiver.playerId, (minutesMap.get(receiver.playerId) ?? 0) + 1);
    total += 1;
  }

  let starters: string[];
  if (profile.identity === 'tanker') {
    const rng = createRng(`lab-coaching:rotation:${seed}:${gameKey}:${profile.teamId}`);
    const bottomHalf = [...sortedByMinutes].slice(5).map((p) => p.playerId);
    const topHalf = sortedByMinutes.slice(0, 5).map((p) => p.playerId);
    const weirdStarter = bottomHalf.length > 0 ? rng.pick(bottomHalf) : topHalf[0];
    const baseStarters = topHalf.slice(0, 4);
    if (weirdStarter !== undefined) baseStarters.push(weirdStarter);
    starters = [...new Set(baseStarters)].slice(0, 5);
    for (const id of sortedByMinutes) {
      if (starters.length >= 5) break;
      if (!starters.includes(id.playerId) && (minutesMap.get(id.playerId) ?? 0) > 0) {
        starters.push(id.playerId);
      }
    }
  } else {
    starters = sortedByMinutes
      .filter((p) => (minutesMap.get(p.playerId) ?? 0) > 0)
      .slice(0, 5)
      .map((p) => p.playerId);
  }
  if (starters.length < 5) {
    for (const player of roster) {
      if (starters.length >= 5) break;
      if (!starters.includes(player.playerId)) starters.push(player.playerId);
    }
  }

  const minuteTargets: Record<string, number> = {};
  const substitutionPriority: Record<string, number> = {};
  for (const player of roster) {
    const minutes = minutesMap.get(player.playerId) ?? 0;
    minuteTargets[player.playerId] = minutes;
    substitutionPriority[player.playerId] = minutes;
  }
  return {
    rotation: {
      startingFive: starters.slice(0, 5),
      minuteTargets,
      closingFive: closingFive.slice(0, 5),
      substitutionPriority,
    },
    closingStyle,
    pregameClosingFive: closingFive.slice(0, 5),
  };
}

export interface LabMatchupPlan {
  readonly home: LabTeamProfile;
  readonly away: LabTeamProfile;
  readonly homeInput: FullCourtGameInput['home'];
  readonly awayInput: FullCourtGameInput['away'];
  readonly effects: EngineEffectsHook;
  readonly profile: EraSimulationProfile;
  readonly closingRankings: {
    readonly home: Readonly<Record<LabClosingStyle, readonly string[]>>;
    readonly away: Readonly<Record<LabClosingStyle, readonly string[]>>;
  };
  readonly pregameClosingStyle: { readonly home: LabClosingStyle; readonly away: LabClosingStyle };
}

function rankingsFor(
  roster: readonly SimulationPlayer[],
): Record<LabClosingStyle, readonly string[]> {
  return {
    'offense-first': rankClosingPlayers(roster, 'offense-first'),
    'defense-first': rankClosingPlayers(roster, 'defense-first'),
    'small-ball-switch': rankClosingPlayers(roster, 'small-ball-switch'),
    'development-weird': rankClosingPlayers(roster, 'development-weird'),
  };
}

export function buildLabMatchupPlan(input: {
  readonly home: LabTeamSetup;
  readonly away: LabTeamSetup;
  readonly baseProfile: EraSimulationProfile;
  readonly seed: Seed;
  readonly gameNumber: number;
  readonly gameKey: string;
  readonly includeRotation?: boolean;
}): LabMatchupPlan {
  const home = buildLabTeamProfile(input.home);
  const away = buildLabTeamProfile(input.away);
  const homeCompiled = compileTeamRosterAndTactics(home, away);
  const awayCompiled = compileTeamRosterAndTactics(away, home);
  const profile = labPaceProfile(input.baseProfile, input.home, input.away);
  const effects = buildLabEffects(home, away);
  const closingRankings = {
    home: rankingsFor(homeCompiled.roster),
    away: rankingsFor(awayCompiled.roster),
  };
  const homeRotation =
    input.includeRotation === false
      ? undefined
      : buildLabRotation(home, input.seed, input.gameKey, input.away.scheme, input.away.prep);
  const awayRotation =
    input.includeRotation === false
      ? undefined
      : buildLabRotation(away, input.seed, input.gameKey, input.home.scheme, input.home.prep);
  const homeInput = {
    teamId: input.home.teamId,
    displayName: input.home.displayName,
    roster: homeCompiled.roster,
    tactics: homeCompiled.tactics,
    ...(homeCompiled.hierarchy === undefined ? {} : { hierarchy: homeCompiled.hierarchy }),
    ...(homeRotation === undefined ? {} : { rotation: homeRotation.rotation }),
  };
  const awayInput = {
    teamId: input.away.teamId,
    displayName: input.away.displayName,
    roster: awayCompiled.roster,
    tactics: awayCompiled.tactics,
    ...(awayCompiled.hierarchy === undefined ? {} : { hierarchy: awayCompiled.hierarchy }),
    ...(awayRotation === undefined ? {} : { rotation: awayRotation.rotation }),
  };
  return {
    home,
    away,
    homeInput,
    awayInput,
    effects,
    profile,
    closingRankings,
    pregameClosingStyle: {
      home: homeRotation?.closingStyle ?? 'defense-first',
      away: awayRotation?.closingStyle ?? 'defense-first',
    },
  };
}

/** Deterministic counter/prep policy used by AI coaching identities in season play. */
export function selectPrepForIdentity(input: {
  readonly identity: LabCoachIdentity;
  readonly opponentScheme: LabSchemeId | null;
  readonly seedMaterial: string;
}): LabPrepId {
  const counter =
    input.opponentScheme === null ? 'attack-weak-link' : LAB_PREP_COUNTERS[input.opponentScheme];
  const hash = fnv1a32(input.seedMaterial);
  // Smart coaches still miss occasionally; no identity gets a perfect scouting read.
  const counterRate =
    input.identity === 'contender' ? 0.62 : input.identity === 'balanced' ? 0.47 : 0.22;
  const roll = (hash % 10_000) / 10_000;
  if (roll < counterRate) return counter;
  const alternatives = LAB_PREP_IDS.filter((prep) => prep !== counter);
  return alternatives[Math.floor(hash / 10_000) % alternatives.length] ?? counter;
}

/** Deterministic scheme selection for a season roster. */
export function selectSchemeForIdentity(input: {
  readonly identity: LabCoachIdentity;
  readonly roster: readonly SimulationPlayer[];
  readonly seedMaterial: string;
}): LabSchemeId {
  const hash = fnv1a32(input.seedMaterial);
  if (input.identity === 'tanker') {
    return LAB_SCHEME_IDS[hash % LAB_SCHEME_IDS.length] ?? 'pace-and-space';
  }
  const ranked = LAB_SCHEME_IDS.map((scheme) => {
    const fit =
      input.roster.reduce((sum, player) => sum + schemeFit(player, scheme), 0) /
      Math.max(1, input.roster.length);
    return { scheme, fit };
  }).sort((a, b) => b.fit - a.fit || a.scheme.localeCompare(b.scheme));
  if (input.identity === 'balanced' && ranked.length > 1 && hash % 5 === 0) {
    return ranked[1]?.scheme ?? ranked[0]?.scheme ?? 'motion';
  }
  return ranked[0]?.scheme ?? 'motion';
}

/** Small deterministic seed helper shared by the CLI lab and its tests. */
export function labSeedFromString(material: string): Seed {
  return seedSchema.parse(hex32(fnv1a32(material)).repeat(4));
}
