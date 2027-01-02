import type { HavocMutationEntry, HavocMutationId, HavocTier } from '@hoop-rush/data-contracts';
import { havocMutationDefinitionOf } from '@hoop-rush/engine';

/** Shared presentation for Havoc mutations, used by Havoc, Havoc multiplayer, and the Cap Rush spin. */
export function mutationNameOf(mutationId: HavocMutationId): string {
  return havocMutationDefinitionOf(mutationId).name;
}

export function mutationDescriptionOf(mutationId: HavocMutationId): string {
  return havocMutationDefinitionOf(mutationId).description;
}

export function mutationDownsideOf(mutationId: HavocMutationId): string {
  return havocMutationDefinitionOf(mutationId).downside;
}

export function mutationTierOf(mutationId: HavocMutationId): HavocTier {
  return havocMutationDefinitionOf(mutationId).tier;
}

export function mutationEntriesSummary(entries: readonly HavocMutationEntry[]): string {
  return entries.map((entry) => mutationNameOf(entry.mutationId)).join(', ');
}

const SPECIALIST_CATEGORY_LABELS: Record<string, string> = {
  scoring: 'Scoring',
  playmaking: 'Playmaking',
  defense: 'Defense',
  rebounding: 'Rebounding',
  athleticism: 'Athleticism',
};

export function mutationSpecialistCategoryLabel(category: string): string {
  return SPECIALIST_CATEGORY_LABELS[category] ?? category;
}
