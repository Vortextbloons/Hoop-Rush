import type { HavocMutationDefinition, HavocMutationId } from '@hoop-rush/data-contracts';
import { havocMutationDefinitionSchema } from '@hoop-rush/data-contracts';
import mutationsData from './data/mutations.json';

function defineHavocMutation(definition: HavocMutationDefinition): HavocMutationDefinition {
  return havocMutationDefinitionSchema.parse(definition);
}

export const HAVOC_MUTATION_DEFINITIONS: readonly HavocMutationDefinition[] =
  mutationsData.definitions.map((definition) =>
    defineHavocMutation(definition as unknown as HavocMutationDefinition),
  );

const HAVOC_MUTATION_DEFINITION_BY_ID: ReadonlyMap<string, HavocMutationDefinition> = new Map(
  HAVOC_MUTATION_DEFINITIONS.map((definition) => [definition.mutationId, definition]),
);

export function havocMutationDefinitionOf(mutationId: HavocMutationId): HavocMutationDefinition {
  const definition = HAVOC_MUTATION_DEFINITION_BY_ID.get(mutationId);
  if (definition === undefined) {
    throw new Error(`unknown havoc mutation definition ${mutationId}`);
  }
  return definition;
}

export function teamExclusiveMutationIdsOf(
  definitions: readonly HavocMutationDefinition[],
): ReadonlySet<HavocMutationId> {
  return new Set(
    definitions
      .filter((definition) => definition.teamExclusive === true)
      .map((definition) => definition.mutationId),
  );
}

export function havocMutationIsTeamExclusive(mutationId: HavocMutationId): boolean {
  return havocMutationDefinitionOf(mutationId).teamExclusive === true;
}
