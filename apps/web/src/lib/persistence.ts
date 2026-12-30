import {
  DexieCapRushRepository,
  DexieCapRushMultiplayerRepository,
  DexieChallengeRepository,
  DexieFixedFiveRepository,
  DexieFullCourtDraftRepository,
  DexieHavocMultiplayerRepository,
  DexieHavocRepository,
  DexieHotSeatRepository,
  DexieProfileRepository,
  HoopRushDatabase,
  createFullCourtCoachingRepository,
  createFullCourtHistoryRepository,
  createFullCourtNextGamePlanRepository,
  createFullCourtPlayoffRepository,
  createFullCourtSeasonRepository,
  createRewriteRepository,
} from '@hoop-rush/persistence';

export interface Persistence {
  db: HoopRushDatabase;
  challengeRepository: DexieChallengeRepository;
  fixedFiveRepository: DexieFixedFiveRepository;
  havocRepository: DexieHavocRepository;
  havocMultiplayerRepository: DexieHavocMultiplayerRepository;
  capRushRepository: DexieCapRushRepository;
  capRushMultiplayerRepository: DexieCapRushMultiplayerRepository;
  fullCourtDraftRepository: DexieFullCourtDraftRepository;
  fullCourtSeasonRepository: ReturnType<typeof createFullCourtSeasonRepository>;
  fullCourtPlayoffRepository: ReturnType<typeof createFullCourtPlayoffRepository>;
  fullCourtCoachingRepository: ReturnType<typeof createFullCourtCoachingRepository>;
  fullCourtHistoryRepository: ReturnType<typeof createFullCourtHistoryRepository>;
  fullCourtNextGamePlanRepository: ReturnType<typeof createFullCourtNextGamePlanRepository>;
  rewriteRepository: ReturnType<typeof createRewriteRepository>;
  hotSeatRepository: DexieHotSeatRepository;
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
      havocMultiplayerRepository: new DexieHavocMultiplayerRepository(db),
      capRushRepository: new DexieCapRushRepository(db),
      capRushMultiplayerRepository: new DexieCapRushMultiplayerRepository(db),
      fullCourtDraftRepository: new DexieFullCourtDraftRepository(db),
      fullCourtSeasonRepository: createFullCourtSeasonRepository(db),
      fullCourtPlayoffRepository: createFullCourtPlayoffRepository(db),
      fullCourtCoachingRepository: createFullCourtCoachingRepository(db),
      fullCourtHistoryRepository: createFullCourtHistoryRepository(db),
      fullCourtNextGamePlanRepository: createFullCourtNextGamePlanRepository(db),
      rewriteRepository: createRewriteRepository(db),
      hotSeatRepository: new DexieHotSeatRepository(db),
      profileRepository: new DexieProfileRepository(db),
    };
  }
  return cached;
}
