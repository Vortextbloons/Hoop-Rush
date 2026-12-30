/**
 * Shim: historical identity derivation graduated from this lab module
 * into the engine (`prospect-identity.ts`) when it shipped in the
 * player-building paths. The morale experiment imports through here so
 * its A/B arms keep using the exact shipped derivation.
 */
export {
  careerFactsByPlayer,
  deriveHistoricalIdentity,
  historicalArchetypeLabel,
  historicalGrowthCurveLabel,
  historicalSchemaIdentityFor,
  type HistoricalArchetype,
  type HistoricalCareerFacts,
  type HistoricalGrowthCurve,
  type HistoricalIdentityProfile,
} from '@hoop-rush/engine';
