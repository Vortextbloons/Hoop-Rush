import type { HavocMutationId, HavocScoringSource } from '@hoop-rush/data-contracts';
import { BATTLE_SCORING_SOURCE_MUTATION_IDS, BATTLE_SCORING_SOURCES } from '../../../sim/wasm/possession-layout.gen.ts';export const HAVOC_SCORING_SOURCE_MUTATION: Record<HavocScoringSource, HavocMutationId> =
  Object.fromEntries(
    BATTLE_SCORING_SOURCES.map((source, index) => [
      source,
      BATTLE_SCORING_SOURCE_MUTATION_IDS[index] ?? source,
    ]),
  ) as Record<HavocScoringSource, HavocMutationId>;
