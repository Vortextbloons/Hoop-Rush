import { seasonDigestHex, seedSchema, type Seed } from '@hoop-rush/data-contracts';

const UNIVERSE_SEED_ROOT = 'hoop-rush-hot-seat-v1';

function universeSeed(...parts: readonly (string | number)[]): Seed {
  return seedSchema.parse(
    seasonDigestHex([UNIVERSE_SEED_ROOT, ...parts.map((part) => String(part))].join('\u0000')),
  );
}

export function universeGameSeed(runSeed: Seed, seasonYear: number, gameId: string): Seed {
  return universeSeed(runSeed, 'game', seasonYear, gameId);
}

export function universeGameInjurySeed(runSeed: Seed, seasonYear: number, gameId: string): Seed {
  return universeSeed(runSeed, 'game-injury', seasonYear, gameId);
}

export function universeScheduleSeed(runSeed: Seed, seasonYear: number): Seed {
  return universeSeed(runSeed, 'schedule', seasonYear);
}

export function universeDraftClassSeed(runSeed: Seed, draftYear: number): Seed {
  return universeSeed(runSeed, 'draft-class', draftYear);
}

export function universeLotterySeed(runSeed: Seed, draftYear: number): Seed {
  return universeSeed(runSeed, 'lottery', draftYear);
}

export function universeScoutingSeed(runSeed: Seed, draftYear: number): Seed {
  return universeSeed(runSeed, 'scouting', draftYear);
}

export function universeAutoDraftSeed(runSeed: Seed, draftYear: number): string {
  return `hot-seat-autodraft:${String(draftYear)}:${runSeed}`;
}

export function universeProgressionCareerSeed(runSeed: Seed, playerId: string): Seed {
  return universeSeed(runSeed, 'progression-career', playerId);
}

export function universeOffseasonSeed(runSeed: Seed, seasonYear: number): Seed {
  return universeSeed(runSeed, 'offseason', seasonYear);
}

export function universeGmSeed(runSeed: Seed): Seed {
  return universeSeed(runSeed, 'gm-assignment');
}

export function universeReplacementSeed(
  runSeed: Seed,
  seasonYear: number,
  teamId: string,
  index: number,
): Seed {
  return universeSeed(runSeed, 'replacement', seasonYear, teamId, index);
}

/**
 * Separate stream for replacement-player names, so naming (including
 * collision probing against names already in the league) can never shift
 * the position/age/overall draws taken from universeReplacementSeed.
 */
export function universeReplacementNameSeed(
  runSeed: Seed,
  seasonYear: number,
  teamId: string,
  index: number,
): Seed {
  return universeSeed(runSeed, 'replacement-name', seasonYear, teamId, index);
}

export function universeProspectProfileSeed(
  runSeed: Seed,
  draftYear: number,
  prospectId: string,
): Seed {
  return universeSeed(runSeed, 'prospect-profile', draftYear, prospectId);
}

export function universeAiTradeSeed(runSeed: Seed, seasonYear: number, slot: number): Seed {
  return universeSeed(runSeed, 'ai-trade', seasonYear, slot);
}

/** Daily trade-market stream (rumors, incoming offers, deal timing) for a slot. */
export function universeTradeMarketSeed(runSeed: Seed, seasonYear: number, slot: number): Seed {
  return universeSeed(runSeed, 'trade-market', seasonYear, slot);
}

/** Offseason trade-market stream, keyed by the resolved offseason cycle. */
export function universeOffseasonTradeSeed(runSeed: Seed, seasonYear: number): Seed {
  return universeSeed(runSeed, 'offseason-trade-market', seasonYear);
}

export function universeOffseasonSessionSeed(runSeed: Seed, seasonYear: number, key: string): Seed {
  return universeSeed(runSeed, 'offseason-session', seasonYear, key);
}

export function universeLedgerEntryId(
  runSeed: Seed,
  kind: string,
  seasonYear: number,
  key: string,
): string {
  return `${kind}-${seasonDigestHex(`${UNIVERSE_SEED_ROOT}\u0000${runSeed}\u0000${kind}\u0000${String(seasonYear)}\u0000${key}`).slice(0, 16)}`;
}
