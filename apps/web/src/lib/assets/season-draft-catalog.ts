import {
  seasonDraftCatalogIdentityHash,
  type HoopRushManifest,
  type SeasonDraftCatalog,
} from '@hoop-rush/data-contracts';
export function seasonDraftCatalogSourceOf<TBracket>(
  manifest: HoopRushManifest,
  catalog: SeasonDraftCatalog,
  bracketEntry: TBracket | undefined,
  unavailableMessage: string,
  eraId?: string,
) {
  const catalogEntry = manifest.draftCatalog;
  const profileEntry = manifest.eraSimulationProfiles.find((entry) => entry.eraId === eraId);
  if (!catalogEntry || !bracketEntry || (eraId !== undefined && !profileEntry)) {
    throw new Error(unavailableMessage);
  }
  return {
    catalogEntry,
    profileEntry: profileEntry as NonNullable<typeof profileEntry>,
    bracketEntry,
    catalogSource: {
      catalogVersion: catalog.catalogVersion,
      catalogHash: seasonDraftCatalogIdentityHash(catalogEntry),
      dataVersion: catalog.dataVersion,
      ratingsVersion: catalog.ratingsVersion,
      playerVersionIdVersion: catalog.playerVersionIdVersion,
      positionNormalizationVersion: catalog.positionNormalizationVersion,
    },
  };
}
