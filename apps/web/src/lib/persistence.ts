import {
  DexieCapRushRepository,
  DexieCapRushMultiplayerRepository,
  DexieChallengeRepository,
  DexieDraftDuelRepository,
  DexieFixedFiveRepository,
  DexieFullCourtDraftRepository,
  DexieHavocMultiplayerRepository,
  DexieHavocRepository,
  DexieProfileRepository,
  HoopRushDatabase,
  createFullCourtBlueprintRepository,
  createFullCourtCoachingRepository,
  createFullCourtHistoryRepository,
  createFullCourtNextGamePlanRepository,
  createFullCourtPlayoffRepository,
  createFullCourtSeasonRepository,
  createHoopLegacyLibraryRepository,
  createHoopLegacyUniverseRepository,
} from '@hoop-rush/persistence';

export interface Persistence {
  db: HoopRushDatabase;
  challengeRepository: DexieChallengeRepository;
  fixedFiveRepository: DexieFixedFiveRepository;
  havocRepository: DexieHavocRepository;
  draftDuelRepository: DexieDraftDuelRepository;
  havocMultiplayerRepository: DexieHavocMultiplayerRepository;
  capRushRepository: DexieCapRushRepository;
  capRushMultiplayerRepository: DexieCapRushMultiplayerRepository;
  fullCourtDraftRepository: DexieFullCourtDraftRepository;
  fullCourtSeasonRepository: ReturnType<typeof createFullCourtSeasonRepository>;
  fullCourtPlayoffRepository: ReturnType<typeof createFullCourtPlayoffRepository>;
  fullCourtBlueprintRepository: ReturnType<typeof createFullCourtBlueprintRepository>;
  fullCourtCoachingRepository: ReturnType<typeof createFullCourtCoachingRepository>;
  fullCourtHistoryRepository: ReturnType<typeof createFullCourtHistoryRepository>;
  fullCourtNextGamePlanRepository: ReturnType<typeof createFullCourtNextGamePlanRepository>;
  hoopLegacyUniverseRepository: ReturnType<typeof createHoopLegacyUniverseRepository>;
  hoopLegacyLibraryRepository: ReturnType<typeof createHoopLegacyLibraryRepository>;
  profileRepository: DexieProfileRepository;
}

let cached: Persistence | null = null;

export function getPersistence(): Persistence {
  if (cached === null) {
    const db = new HoopRushDatabase();
    cached = {
      db,
      challengeRepository: new DexieChallengeRepository(db),
      fixedFiveRepository: new DexieFixedFiveRepository(db),
      havocRepository: new DexieHavocRepository(db),
      draftDuelRepository: new DexieDraftDuelRepository(db),
      havocMultiplayerRepository: new DexieHavocMultiplayerRepository(db),
      capRushRepository: new DexieCapRushRepository(db),
      capRushMultiplayerRepository: new DexieCapRushMultiplayerRepository(db),
      fullCourtDraftRepository: new DexieFullCourtDraftRepository(db),
      fullCourtSeasonRepository: createFullCourtSeasonRepository(db),
      fullCourtPlayoffRepository: createFullCourtPlayoffRepository(db),
      fullCourtBlueprintRepository: createFullCourtBlueprintRepository(db),
      fullCourtCoachingRepository: createFullCourtCoachingRepository(db),
      fullCourtHistoryRepository: createFullCourtHistoryRepository(db),
      fullCourtNextGamePlanRepository: createFullCourtNextGamePlanRepository(db),
      hoopLegacyUniverseRepository: createHoopLegacyUniverseRepository(db),
      hoopLegacyLibraryRepository: createHoopLegacyLibraryRepository(db),
      profileRepository: new DexieProfileRepository(db),
    };
  }
  return cached;
}
