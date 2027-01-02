import { createSeedDerivation, type Seed } from '@hoop-rush/data-contracts';
import { UNIVERSE_SEED_DERIVATION_VERSION, UNIVERSE_SEED_ROOT } from '@hoop-rush/data-contracts';

const deriveUniverseSeed = createSeedDerivation(UNIVERSE_SEED_DERIVATION_VERSION, UNIVERSE_SEED_ROOT);

export function universeSeed(runSeed: Seed, ...parts: readonly (string | number)[]): Seed {
  return deriveUniverseSeed(runSeed, ...(parts.length === 0 ? ['root'] : parts));
}

export function universeEditionScheduleSeed(runSeed: Seed): Seed {
  return deriveUniverseSeed(runSeed, 'schedule');
}

export function universeEditionGameSeed(runSeed: Seed, gameId: string): Seed {
  if (gameId.length === 0) throw new Error('universe seeds: game id must not be empty');
  return deriveUniverseSeed(runSeed, 'game', gameId);
}

export function universeOpponentSeed(runSeed: Seed, ...parts: readonly (string | number)[]): Seed {
  return deriveUniverseSeed(runSeed, 'opponent', ...parts);
}

export function universeUserFranchiseSeed(runSeed: Seed): Seed {
  return deriveUniverseSeed(runSeed, 'user-franchise');
}

export function universeClassicDraftSeed(runSeed: Seed): Seed {
  return deriveUniverseSeed(runSeed, 'classic-draft');
}

export function universeSandboxSeed(runSeed: Seed): Seed {
  return deriveUniverseSeed(runSeed, 'sandbox');
}

export function universePlayoffGameSeed(runSeed: Seed, round: number, seriesSlot: number, gameOrdinal: number): Seed {
  return deriveUniverseSeed(runSeed, 'playoffs', round, seriesSlot, gameOrdinal);
}

export function universeHavocBaselineSeed(runSeed: Seed, gameId: string): Seed {
  return universeEditionGameSeed(runSeed, gameId);
}
