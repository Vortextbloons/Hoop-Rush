export {
  advanceHoopLegacyFixture,
  type AdvanceHoopLegacyFixtureInput,
  type HoopLegacyAdvanceOutcome,
} from './commands.ts';
export {
  HOOP_LEGACY_MODERN_ERA_ID,
  assertHoopLegacyGameFacts,
  buildHoopLegacyFixtureSimulationRequest,
  hoopLegacyGameFactsFromSimulation,
  hoopLegacyLeagueFieldOf,
  requireHoopLegacyModernProfile,
  toHoopLegacySimulationPlayer,
} from './game.ts';
export type {
  HoopLegacyAdvanceDependencies,
  HoopLegacyFixtureCommitResult,
  HoopLegacyFixtureSimulationRequest,
  HoopLegacyFixtureSimulator,
  HoopLegacyRepositoryDependencies,
  HoopLegacyUniverseRepositoryPort,
} from './ports.ts';
export {
  createHoopLegacyUniverse,
  hoopLegacyNextFixture,
  hoopLegacyUniverseFixtures,
  openHoopLegacyUniverse,
  type CreateHoopLegacyUniverseInput,
  type HoopLegacyUniverseSnapshot,
  type OpenHoopLegacyUniverseInput,
} from './universe.ts';
