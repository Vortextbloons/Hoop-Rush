import {
  DexieCapRushRepository,
  DexieCapRushMultiplayerRepository,
  DexieChallengeRepository,
  DexieFixedFiveRepository,
  DexieHavocMultiplayerRepository,
  DexieHavocRepository,
  DexieUniverseRepository,
  DexieProfileRepository,
  HoopRushDatabase,
} from '@hoop-rush/persistence';

export interface Persistence {
  db: HoopRushDatabase;
  challengeRepository: DexieChallengeRepository;
  fixedFiveRepository: DexieFixedFiveRepository;
  havocRepository: DexieHavocRepository;
  havocMultiplayerRepository: DexieHavocMultiplayerRepository;
  capRushRepository: DexieCapRushRepository;
  capRushMultiplayerRepository: DexieCapRushMultiplayerRepository;
  universeRepository: DexieUniverseRepository;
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
      universeRepository: new DexieUniverseRepository(db),
      profileRepository: new DexieProfileRepository(db),
    };
  }
  return cached;
}
