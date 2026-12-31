import { seasonDigestHex, seedSchema, type Seed } from '@hoop-rush/data-contracts';

const HOT_SEAT_SEED_ROOT = 'hoop-rush-hot-seat-v1';

function hotSeatSeed(...parts: readonly (string | number)[]): Seed {
  return seedSchema.parse(
    seasonDigestHex([HOT_SEAT_SEED_ROOT, ...parts.map((part) => String(part))].join('\u0000')),
  );
}

export function hotSeatGameSeed(runSeed: Seed, seasonYear: number, gameId: string): Seed {
  return hotSeatSeed(runSeed, 'game', seasonYear, gameId);
}

export function hotSeatGameInjurySeed(runSeed: Seed, seasonYear: number, gameId: string): Seed {
  return hotSeatSeed(runSeed, 'game-injury', seasonYear, gameId);
}

export function hotSeatScheduleSeed(runSeed: Seed, seasonYear: number): Seed {
  return hotSeatSeed(runSeed, 'schedule', seasonYear);
}

export function hotSeatDraftClassSeed(runSeed: Seed, draftYear: number): Seed {
  return hotSeatSeed(runSeed, 'draft-class', draftYear);
}

export function hotSeatLotterySeed(runSeed: Seed, draftYear: number): Seed {
  return hotSeatSeed(runSeed, 'lottery', draftYear);
}

export function hotSeatScoutingSeed(runSeed: Seed, draftYear: number): Seed {
  return hotSeatSeed(runSeed, 'scouting', draftYear);
}

export function hotSeatAutoDraftSeed(runSeed: Seed, draftYear: number): string {
  return `hot-seat-autodraft:${String(draftYear)}:${runSeed}`;
}

export function hotSeatProgressionCareerSeed(runSeed: Seed, playerId: string): Seed {
  return hotSeatSeed(runSeed, 'progression-career', playerId);
}

export function hotSeatOffseasonSeed(runSeed: Seed, seasonYear: number): Seed {
  return hotSeatSeed(runSeed, 'offseason', seasonYear);
}

export function hotSeatGmSeed(runSeed: Seed): Seed {
  return hotSeatSeed(runSeed, 'gm-assignment');
}

export function hotSeatReplacementSeed(
  runSeed: Seed,
  seasonYear: number,
  teamId: string,
  index: number,
): Seed {
  return hotSeatSeed(runSeed, 'replacement', seasonYear, teamId, index);
}

/**
 * Separate stream for replacement-player names, so naming (including
 * collision probing against names already in the league) can never shift
 * the position/age/overall draws taken from hotSeatReplacementSeed.
 */
export function hotSeatReplacementNameSeed(
  runSeed: Seed,
  seasonYear: number,
  teamId: string,
  index: number,
): Seed {
  return hotSeatSeed(runSeed, 'replacement-name', seasonYear, teamId, index);
}

export function hotSeatProspectProfileSeed(
  runSeed: Seed,
  draftYear: number,
  prospectId: string,
): Seed {
  return hotSeatSeed(runSeed, 'prospect-profile', draftYear, prospectId);
}

export function hotSeatAiTradeSeed(runSeed: Seed, seasonYear: number, slot: number): Seed {
  return hotSeatSeed(runSeed, 'ai-trade', seasonYear, slot);
}

/** Daily trade-market stream (rumors, incoming offers, deal timing) for a slot. */
export function hotSeatTradeMarketSeed(runSeed: Seed, seasonYear: number, slot: number): Seed {
  return hotSeatSeed(runSeed, 'trade-market', seasonYear, slot);
}

/** Offseason trade-market stream, keyed by the resolved offseason cycle. */
export function hotSeatOffseasonTradeSeed(runSeed: Seed, seasonYear: number): Seed {
  return hotSeatSeed(runSeed, 'offseason-trade-market', seasonYear);
}

export function hotSeatOffseasonSessionSeed(runSeed: Seed, seasonYear: number, key: string): Seed {
  return hotSeatSeed(runSeed, 'offseason-session', seasonYear, key);
}

export function hotSeatLedgerEntryId(
  runSeed: Seed,
  kind: string,
  seasonYear: number,
  key: string,
): string {
  return `${kind}-${seasonDigestHex(`${HOT_SEAT_SEED_ROOT}\u0000${runSeed}\u0000${kind}\u0000${String(seasonYear)}\u0000${key}`).slice(0, 16)}`;
}
