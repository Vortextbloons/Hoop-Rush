import type {
  CapRushPlayoffPerformance,
  CapRushPlayoffPlayer,
  HavocSourcePlayer,
  HavocTeamInput,
  PlayoffPerformance,
} from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_PLAYOFF_FORMULA_VERSION,
  CAP_RUSH_PLAYOFF_MAX_PLAYERS,
  CAP_RUSH_PLAYOFF_SAMPLE_MINUTES,
  capRushPlayoffPerformanceSchema,
} from '@hoop-rush/data-contracts';
import {
  adjustedAnchors,
  adjustedTendencies,
  playoffEffectOf,
  playoffIsNeutral,
  playoffObservedOf,
  playoffSampleWeight,
  playoffStatLine,
} from '../shared/playoff-performance.ts';

export {
  NEUTRAL_PLAYOFF_APPLIED as NEUTRAL_CAP_RUSH_PLAYOFF_APPLIED,
  PLAYOFF_ATTEMPTS_SHARE as CAP_RUSH_PLAYOFF_ATTEMPTS_SHARE,
  PLAYOFF_EFFECT_FORMULA as CAP_RUSH_PLAYOFF_FORMULA,
  PLAYOFF_EFFECT_STRENGTH as CAP_RUSH_PLAYOFF_EFFECT_STRENGTH,
  adjustedAnchors,
  adjustedTendencies,
  playoffAppliedOf as capRushPlayoffAppliedOf,
  playoffEffectOf as capRushPlayoffEffectOf,
  playoffIsNeutral as capRushPlayoffIsNeutral,
  playoffObservedOf as capRushPlayoffObservedOf,
  playoffSampleWeight as capRushPlayoffSampleWeight,
  playoffStatLine as capRushPlayoffStatLine,
} from '../shared/playoff-performance.ts';

/**
 * One pinned row per player-season that carries recorded playoff evidence. Identity is the exact
 * player version, so another season of the same player can never borrow this evidence.
 */
export function capRushPlayoffPlayerRowOf(input: {
  readonly participant: HavocTeamInput['starters'][number];
  readonly profile: PlayoffPerformance;
}): CapRushPlayoffPlayer | null {
  const { participant, profile } = input;
  const { playerVersionId, seasonKey } = participant.source;
  if (playerVersionId === null || seasonKey === null) return null;
  if (profile.season !== seasonKey) return null;
  if (profile.playoffs.gamesPlayed <= 0 || profile.playoffs.minutes <= 0) return null;
  const weight = playoffSampleWeight(profile.playoffs.minutes);
  const observed = playoffObservedOf(profile);
  return {
    playerId: participant.source.playerId,
    playerVersionId,
    seasonKey,
    weight,
    observed,
    regularSeason: playoffStatLine(profile, 'regular'),
    playoffs: playoffStatLine(profile, 'playoffs'),
    ...(profile.adjustment ? { adjustment: profile.adjustment } : {}),
    applied: playoffEffectOf({
      profile,
      authoritativeChannels: participant.effective.authoritativeChannels,
      observedFieldGoalAttemptsPerGame:
        participant.source.profile.anchors?.fieldGoalAttemptsPerGame ?? null,
    }),
  };
}

export function capRushPlayoffPerformanceOf(input: {
  readonly human: HavocTeamInput;
  readonly opponents: readonly { readonly team: HavocTeamInput }[];
  readonly profileOf: (source: HavocSourcePlayer) => PlayoffPerformance | undefined;
}): CapRushPlayoffPerformance {
  const players: CapRushPlayoffPlayer[] = [];
  const seen = new Set<string>();
  for (const team of [input.human, ...input.opponents.map((entry) => entry.team)]) {
    for (const participant of team.starters) {
      const versionId = participant.source.playerVersionId;
      if (versionId === null || seen.has(versionId)) continue;
      const profile = input.profileOf(participant.source);
      if (profile === undefined) continue;
      const row = capRushPlayoffPlayerRowOf({ participant, profile });
      if (row === null) continue;
      seen.add(versionId);
      players.push(row);
    }
  }
  return capRushPlayoffPerformanceSchema.parse({
    formulaVersion: CAP_RUSH_PLAYOFF_FORMULA_VERSION,
    sampleMinutesAnchor: CAP_RUSH_PLAYOFF_SAMPLE_MINUTES,
    players: players.slice(0, CAP_RUSH_PLAYOFF_MAX_PLAYERS),
  });
}

/**
 * Returns a copy of a locked team with the pinned deltas applied. The input is never mutated, and
 * repeated calls produce identical output because every adjustment starts from the base profile.
 * Each tendency copy is shifted from its own base, so a mutation that already moved a tendency keeps
 * its effect instead of being reset by the playoff delta.
 */
export function capRushPlayoffTeam(input: {
  readonly team: HavocTeamInput;
  readonly performance: CapRushPlayoffPerformance | undefined;
}): HavocTeamInput {
  const rows = input.performance?.players;
  if (rows === undefined || rows.length === 0) return input.team;
  const byVersion = new Map(rows.map((row) => [row.playerVersionId, row]));
  const adjust = (participant: HavocTeamInput['starters'][number]) => {
    const versionId = participant.source.playerVersionId;
    const row = versionId === null ? undefined : byVersion.get(versionId);
    if (row === undefined) return participant;
    if (row.seasonKey !== participant.source.seasonKey) return participant;
    if (playoffIsNeutral(row.applied)) return participant;
    const base = participant.source.profile;
    return {
      ...participant,
      source: {
        ...participant.source,
        profile: {
          ...base,
          tendencies: adjustedTendencies(base.tendencies, row.applied),
          ...(base.anchors === undefined
            ? {}
            : { anchors: adjustedAnchors(base.anchors, row.applied) }),
        },
      },
      effective: {
        ...participant.effective,
        tendencies: adjustedTendencies(participant.effective.tendencies, row.applied),
      },
    };
  };
  return {
    ...input.team,
    starters: input.team.starters.map(adjust),
    replacements: input.team.replacements.map(adjust),
    clones: input.team.clones.map(adjust),
  };
}
