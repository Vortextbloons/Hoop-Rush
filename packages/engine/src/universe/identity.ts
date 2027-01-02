import type {
  EraId,
  FranchiseId,
  PlayerId,
  Seed,
  SeasonDraftCandidate,
  SimulationPlayer,
  UniverseParticipant,
  UniverseParticipantId,
  UniverseMutationId,
} from '@hoop-rush/data-contracts';
import {
  UNIVERSE_IDENTITY_VERSION,
  canonicalJson,
  seasonDigestHex,
  universeParticipantIdSchema,
  universeParticipantSchema,
} from '@hoop-rush/data-contracts';

export interface UniverseParticipantMintInput {
  readonly runSeed: Seed;
  readonly teamId: FranchiseId;
  readonly occurrence: string | number;
  readonly sourcePlayerId: PlayerId;
  readonly playerVersionId: string;
  readonly franchiseId: FranchiseId;
  readonly eraId: EraId;
  readonly seasonKey: string;
  readonly mutationIds?: readonly UniverseMutationId[];
}

export function mintUniverseParticipantId(input: UniverseParticipantMintInput): UniverseParticipantId {
  const material = canonicalJson({
    version: UNIVERSE_IDENTITY_VERSION,
    runSeed: input.runSeed,
    teamId: input.teamId,
    occurrence: input.occurrence,
    sourcePlayerId: input.sourcePlayerId,
    playerVersionId: input.playerVersionId,
    franchiseId: input.franchiseId,
    eraId: input.eraId,
    seasonKey: input.seasonKey,
    mutationIds: [...(input.mutationIds ?? [])],
  });
  return universeParticipantIdSchema.parse(`up-${seasonDigestHex(material)}`);
}

export function simulationPlayerOfCandidate(candidate: SeasonDraftCandidate, participantId: UniverseParticipantId): SimulationPlayer {
  return {
    playerId: participantId,
    playerVersionId: candidate.playerVersionId,
    displayName: candidate.displayName,
    positions: candidate.positions.playable,
    heightInches: candidate.heightInches,
    weightLbs: candidate.weightLbs,
    ratings: candidate.detailedRatings,
    tendencies: candidate.tendencies,
    ...(candidate.anchors === undefined ? {} : { anchors: candidate.anchors }),
    ...(candidate.reconstructedThreePoint === undefined ? {} : { reconstructedThreePoint: candidate.reconstructedThreePoint }),
    overall: candidate.summaryRatings.overallRating,
  };
}

export interface UniverseParticipantBuildInput {
  readonly candidate: SeasonDraftCandidate;
  readonly teamId: FranchiseId;
  readonly participantId: UniverseParticipantId;
  readonly mutationIds?: readonly UniverseMutationId[];
}

export function buildUniverseParticipant(input: UniverseParticipantBuildInput): UniverseParticipant {
  return universeParticipantSchema.parse({
    participantId: input.participantId,
    teamId: input.teamId,
    sourcePlayerId: input.candidate.playerId,
    playerVersionId: input.candidate.playerVersionId,
    franchiseId: input.candidate.franchiseId,
    eraId: input.candidate.eraId,
    seasonKey: input.candidate.seasonKey,
    displayName: input.candidate.displayName,
    mutationIds: [...(input.mutationIds ?? [])],
    player: simulationPlayerOfCandidate(input.candidate, input.participantId),
  });
}

export function buildMintedUniverseParticipant(input: {
  readonly runSeed: Seed;
  readonly candidate: SeasonDraftCandidate;
  readonly teamId: FranchiseId;
  readonly occurrence: string | number;
  readonly mutationIds?: readonly UniverseMutationId[];
}): UniverseParticipant {
  const participantId = mintUniverseParticipantId({
    runSeed: input.runSeed,
    teamId: input.teamId,
    occurrence: input.occurrence,
    sourcePlayerId: input.candidate.playerId,
    playerVersionId: input.candidate.playerVersionId,
    franchiseId: input.candidate.franchiseId,
    eraId: input.candidate.eraId,
    seasonKey: input.candidate.seasonKey,
    mutationIds: input.mutationIds,
  });
  return buildUniverseParticipant({ candidate: input.candidate, teamId: input.teamId, participantId, mutationIds: input.mutationIds });
}
