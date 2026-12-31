import.meta.main) {
  const result = writeUniverseHistoricalCatalog();
  console.log(
    `Franchise Universe historical catalog: ${result.changed ? 'wrote' : 'unchanged'} ${result.path}`,
  );
  console.log(
    `${String(result.seasonCount)} seasons, ${String(result.playerCount)} players, ${String(result.bytes)} bytes, sha256 ${result.contentHash}`,
  );
  console.log(
    `provenance: dataVersion ${result.provenance.dataVersion}, manifest sha256 ${result.provenance.manifestSha256}, draft catalog sha256 ${result.provenance.draftCatalogSha256}, ${String(result.provenance.seasons.length)} raw seasons hashed`,
  );
}
seasons, ${String(result.playerCount)} players, ${String(result.bytes)} bytes, sha256 ${result.contentHash}`,
  );
  console.log(
    `provenance: dataVersion ${result.provenance.dataVersion}, manifest sha256 ${result.provenance.manifestSha256}, draft catalog sha256 ${result.provenance.draftCatalogSha256}, ${String(result.provenance.seasons.length)} raw seasons hashed`,
  );
}
