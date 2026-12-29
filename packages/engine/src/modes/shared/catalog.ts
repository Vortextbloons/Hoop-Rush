import type {
  CapRushCatalog,
  CapRushCatalogSource,
  CapRushSourcePlayer,
  Position,
  SeasonDraftCatalog,
} from '@hoop-rush/data-contracts';
import {
  CAP_RUSH_MAX_OVERALL,
  CAP_RUSH_MIN_OVERALL,
  POSITIONS,
  capRushCatalogSourceSchema,
} from '@hoop-rush/data-contracts';
import { compareStrings } from '../../domain/math.ts';
import { playerSalaryDollars } from './salary.ts';

export interface SlotSalaryOption {
  readonly playerId: string;
  readonly salaryDollars: number;
}

export interface SourceCatalogIndex {
  readonly catalog: CapRushCatalog;
  readonly byPlayerId: ReadonlyMap<string, readonly CapRushSourcePlayer[]>;
  readonly byVersionId: ReadonlyMap<string, CapRushSourcePlayer>;
  readonly bySlot: ReadonlyMap<Position, readonly CapRushSourcePlayer[]>;
  readonly playerIds: readonly string[];
  readonly salaryOptionsBySlot: ReadonlyMap<Position, readonly SlotSalaryOption[]>;
}

function adaptSourcePlayer(
  candidate: SeasonDraftCatalog['candidates'][number],
  useCatalogOverall: boolean,
): CapRushSourcePlayer | null {
  const overall = candidate.summaryRatings.overallRating;
  if (
    !useCatalogOverall &&
    (!Number.isInteger(overall) || overall < CAP_RUSH_MIN_OVERALL || overall > CAP_RUSH_MAX_OVERALL)
  ) {
    return null;
  }
  if (candidate.anchors === undefined) {
    throw new Error(
      `catalog candidate ${candidate.playerVersionId} is not fully modeled (missing anchors)`,
    );
  }
  // Fields are copied from the already-validated source catalog; the adapter only
  // narrows their shape, so a per-candidate schema pass would repeat that work.
  const adapted: CapRushSourcePlayer = {
    playerId: candidate.playerId,
    playerVersionId: candidate.playerVersionId,
    displayName: candidate.displayName,
    franchiseId: candidate.franchiseId,
    eraId: candidate.eraId,
    seasonKey: candidate.seasonKey,
    positions: candidate.positions.playable,
    originalOverall: overall,
    profile: {
      ratings: candidate.detailedRatings,
      tendencies: candidate.tendencies,
      anchors: candidate.anchors,
      ...(candidate.reconstructedThreePoint === undefined
        ? {}
        : { reconstructedThreePoint: candidate.reconstructedThreePoint }),
    },
    physical: {
      heightInches: candidate.heightInches,
      weightLbs: candidate.weightLbs,
    },
    ...(candidate.playoffPerformance === undefined
      ? {}
      : { playoffPerformance: candidate.playoffPerformance }),
  };
  return adapted;
}

export function assertCatalogSourceMatches(
  source: CapRushCatalogSource,
  expected: CapRushCatalogSource,
): void {
  const parsed = capRushCatalogSourceSchema.parse(source);
  const wanted = capRushCatalogSourceSchema.parse(expected);
  if (
    parsed.catalogVersion !== wanted.catalogVersion ||
    parsed.catalogHash !== wanted.catalogHash ||
    parsed.dataVersion !== wanted.dataVersion ||
    parsed.ratingsVersion !== wanted.ratingsVersion ||
    parsed.playerVersionIdVersion !== wanted.playerVersionIdVersion ||
    parsed.positionNormalizationVersion !== wanted.positionNormalizationVersion
  ) {
    throw new Error(
      `catalog source mismatch: packaged ${parsed.catalogVersion}/${parsed.catalogHash} does not match expected ${wanted.catalogVersion}/${wanted.catalogHash}`,
    );
  }
}

export function adaptSourceCatalog(
  catalog: SeasonDraftCatalog,
  source: CapRushCatalogSource,
  useCatalogOverall = false,
): CapRushCatalog {
  const parsedSource = capRushCatalogSourceSchema.parse(source);
  if (parsedSource.catalogVersion !== catalog.catalogVersion) {
    throw new Error(
      `catalog version mismatch: packaged ${catalog.catalogVersion} does not match ${parsedSource.catalogVersion}`,
    );
  }
  if (parsedSource.dataVersion !== catalog.dataVersion) {
    throw new Error(
      `data version mismatch: packaged ${catalog.dataVersion} does not match ${parsedSource.dataVersion}`,
    );
  }
  if (parsedSource.ratingsVersion !== catalog.ratingsVersion) {
    throw new Error(
      `ratings version mismatch: packaged ${catalog.ratingsVersion} does not match ${parsedSource.ratingsVersion}`,
    );
  }
  if (parsedSource.playerVersionIdVersion !== catalog.playerVersionIdVersion) {
    throw new Error(
      `player version id version mismatch: packaged ${catalog.playerVersionIdVersion} does not match ${parsedSource.playerVersionIdVersion}`,
    );
  }
  if (parsedSource.positionNormalizationVersion !== catalog.positionNormalizationVersion) {
    throw new Error(
      `position normalization mismatch: packaged ${catalog.positionNormalizationVersion} does not match ${parsedSource.positionNormalizationVersion}`,
    );
  }
  const seenVersions = new Set<string>();
  const candidates: CapRushSourcePlayer[] = [];
  for (const candidate of catalog.candidates) {
    if (seenVersions.has(candidate.playerVersionId)) {
      throw new Error(`catalog contains duplicate player version ${candidate.playerVersionId}`);
    }
    seenVersions.add(candidate.playerVersionId);
    const adapted = adaptSourcePlayer(candidate, useCatalogOverall);
    if (adapted !== null) candidates.push(adapted);
  }
  if (candidates.length === 0) {
    throw new Error('catalog has no eligible candidates');
  }
  // The source catalog is already parsed by `seasonDraftCatalogSchema`, and every
  // adapted field is copied from it, so re-validating all ~8k candidates here only
  // repeats that work on the main thread.
  const adapted: CapRushCatalog = { source: parsedSource, candidates };
  return adapted;
}

export function buildCatalogIndex(
  catalog: CapRushCatalog,
  salaryOf = (player: CapRushSourcePlayer) =>
    playerSalaryDollars(player.originalOverall, player.seasonKey),
): SourceCatalogIndex {
  const byPlayerId = new Map<string, CapRushSourcePlayer[]>();
  const byVersionId = new Map<string, CapRushSourcePlayer>();
  const bySlot = new Map<Position, CapRushSourcePlayer[]>(POSITIONS.map((slot) => [slot, []]));
  for (const player of catalog.candidates) {
    const versions = byPlayerId.get(player.playerId);
    if (versions) versions.push(player);
    else byPlayerId.set(player.playerId, [player]);
    if (byVersionId.has(player.playerVersionId)) {
      throw new Error(`catalog contains duplicate player version ${player.playerVersionId}`);
    }
    byVersionId.set(player.playerVersionId, player);
    for (const slot of player.positions) {
      bySlot.get(slot)?.push(player);
    }
  }
  for (const versions of byPlayerId.values()) {
    versions.sort((left, right) => compareStrings(left.playerVersionId, right.playerVersionId));
  }
  for (const players of bySlot.values()) {
    players.sort((left, right) => {
      const byId = compareStrings(left.playerId, right.playerId);
      return byId === 0 ? compareStrings(left.playerVersionId, right.playerVersionId) : byId;
    });
  }
  const playerIds = [...byPlayerId.keys()].sort(compareStrings);
  const salaryOptionsBySlot = new Map<Position, SlotSalaryOption[]>();
  for (const [slot, players] of bySlot) {
    const salaries = new Map<string, number>();
    for (const player of players) {
      const salary = salaryOf(player);
      salaries.set(player.playerId, Math.min(salaries.get(player.playerId) ?? Infinity, salary));
    }
    salaryOptionsBySlot.set(
      slot,
      [...salaries]
        .map(([playerId, salaryDollars]) => ({ playerId, salaryDollars }))
        .sort(
          (a, b) => a.salaryDollars - b.salaryDollars || compareStrings(a.playerId, b.playerId),
        ),
    );
  }
  return { catalog, byPlayerId, byVersionId, bySlot, playerIds, salaryOptionsBySlot };
}
