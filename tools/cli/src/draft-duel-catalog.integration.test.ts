import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'bun:test';
import {
  buildDraftDuelCatalogSource,
  collectionCatalogSchema,
  DRAFT_DUEL_CATALOG_FAMILY,
  seasonKeySchema,
  seedSchema,
  playerVersionId,
  parsePool,
  seasonDraftCatalogSchema,
  type DraftDuelFairness,
  type DraftDuelParticipantId,
  type Seed,
} from '@hoop-rush/data-contracts';
import {
  applyDraftDuelPick,
  buildDraftDuelCatalog,
  createDraftDuelDraft,
  draftDuelCurrentPicker,
  draftDuelFairBandTokens,
  draftDuelLegalPicks,
  draftDuelRoster,
  isDraftDuelComplete,
} from '@hoop-rush/engine';
import type { DraftDuelDraft } from '@hoop-rush/data-contracts';
import { seedFromString } from '@hoop-rush/test-fixtures';

const catalogPath = new URL(
  '../../../apps/web/static/data/collection/catalog.json',
  import.meta.url,
);
const collection = collectionCatalogSchema.parse(
  JSON.parse(readFileSync(catalogPath, 'utf8')) as unknown,
);
const catalog = buildDraftDuelCatalog(buildDraftDuelCatalogSource(collection));
const EXCEPTION_SEASON_KEY = seasonKeySchema.parse('2026-27');

function rooted(seedText: string): Seed {
  return seedSchema.parse(seedFromString(seedText));
}
function completeDraft(
  seedText: string,
  fairness: DraftDuelFairness,
  strategy: 'first' | 'last',
): DraftDuelDraft {
  let state = createDraftDuelDraft({ rootSeed: rooted(seedText), fairness, catalog });
  while (!isDraftDuelComplete(state)) {
    const offers = draftDuelLegalPicks(state, catalog);
    const legal = offers.filter((offer) => offer.available);
    expect(legal.length).toBeGreaterThan(0);
    const offer = strategy === 'first' ? legal[0] : legal[legal.length - 1];
    if (!offer) throw new Error('no legal offer');
    state = applyDraftDuelPick(state, catalog, {
      participantId: draftDuelCurrentPicker(state),
      playerId: offer.card.playerId,
      playerVersionId: offer.card.playerVersionId,
    });
  }
  return state;
}
function rosterPlayerIds(participantId: DraftDuelParticipantId, state: DraftDuelDraft) {
  return draftDuelRoster(state, catalog, participantId).slots.map((slot) => slot.card.playerId);
}
function offerBandHistogram(
  state: DraftDuelDraft,
  participantId: DraftDuelParticipantId,
): number[] {
  const counts = new Array<number>(10).fill(0);
  for (const round of state.rounds) {
    for (const card of round.offers[participantId]) {
      counts[card.bandIndex] = (counts[card.bandIndex] ?? 0) + 1;
    }
  }
  return counts;
}
describe('draft duel production catalog integration', () => {
  it('ships only the active catalog fields', () => {
    const raw = JSON.parse(readFileSync(catalogPath, 'utf8')) as Record<string, unknown>;
    expect(raw).not.toHaveProperty('packs');
    expect(raw).not.toHaveProperty('sets');
    expect(raw).not.toHaveProperty('replayVersion');
  });
  it('uses the current pool peaks and ratings in the draft and base player catalogs', () => {
    const manifestUrl = new URL('../../../apps/web/static/data/manifest.json', import.meta.url);
    const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8')) as {
      pools: Array<{ url: string }>;
      draftCatalog: { url: string };
    };
    const draft = seasonDraftCatalogSchema.parse(
      JSON.parse(readFileSync(new URL(manifest.draftCatalog.url, manifestUrl), 'utf8')),
    );
    const candidates = new Map(
      draft.candidates.map((candidate) => [candidate.playerVersionId, candidate]),
    );
    const cards = new Map(
      collection.cards
        .filter((card) => card.family === 'Base')
        .map((card) => [card.sourcePlayerVersionId, card]),
    );
    const exceptionPlayers: string[] = [];
    for (const entry of manifest.pools) {
      const pool = parsePool(JSON.parse(readFileSync(new URL(entry.url, manifestUrl), 'utf8')));
      for (const player of pool.players) {
        if (player.eligibility.teamGames < 40) {
          expect(player.seasonKey).toBe(EXCEPTION_SEASON_KEY);
          expect(player.eligibility.minimumTeamGames).toBe(20);
          expect(player.eligibility.teamGames).toBeGreaterThanOrEqual(20);
          exceptionPlayers.push(player.displayName);
        }
        const id = playerVersionId(
          player.playerId,
          player.franchiseId,
          player.eraId,
          player.seasonKey,
        );
        const candidate = candidates.get(id);
        expect(candidate?.summaryRatings).toEqual(player.summaryRatings);
        expect(candidate?.detailedRatings).toEqual(player.detailedRatings);
        expect(cards.get(id)?.summarySource).toEqual(player.summaryRatings);
      }
    }
    expect(exceptionPlayers).toContain('Darryn Peterson');
  });

  it('loads exactly the validated base catalog', () => {
    // Counts pinned to the committed data refresh in e83c2af4b (8064 Base cards /
    // 3032 players in catalog.json, corroborated by draft-catalog.json candidates
    // and manifest pool players); update only alongside a committed catalog refresh.
    const baseCards = collection.cards.filter((card) => card.family === DRAFT_DUEL_CATALOG_FAMILY);
    expect(baseCards.length).toBe(8064);
    expect(new Set(baseCards.map((card) => card.cardId)).size).toBe(8064);
    expect(new Set(baseCards.map((card) => card.sourcePlayerVersionId)).size).toBe(8064);
    expect(new Set(baseCards.map((card) => card.playerId)).size).toBe(3032);
    expect(catalog.catalogHash).toBe(
      '8dcffa6de377954e55a9c7a4d161f31a9f980460eab25747068f112b2be2d13c',
    );
    expect(catalog.entries.length).toBe(8064);
    expect(catalog.playerIds.length).toBe(3032);
    expect(catalog.byVersionId.size).toBe(8064);
    expect(new Set(catalog.entries.map((entry) => entry.card.cardId)).size).toBe(8064);
    const sorted = (values: Iterable<string>) => [...values].sort();
    expect(sorted(catalog.entries.map((entry) => entry.card.cardId))).toEqual(
      sorted(baseCards.map((card) => card.cardId)),
    );
    expect(sorted(catalog.entries.map((entry) => entry.card.playerVersionId))).toEqual(
      sorted(baseCards.map((card) => card.sourcePlayerVersionId)),
    );
    expect(sorted(catalog.playerIds)).toEqual(
      sorted(new Set(baseCards.map((card) => card.playerId))),
    );
  });
  it('completes every draft path across seeds, fairness, and pick strategies', () => {
    for (const seed of ['prod-a', 'prod-b', 'prod-c']) {
      for (const fairness of ['fair', 'unfair'] as const) {
        for (const strategy of ['first', 'last'] as const) {
          const state = completeDraft(seed, fairness, strategy);
          expect(state.status).toBe('complete');
          expect(state.pickOrdinal).toBe(10);
          const p1 = rosterPlayerIds('p1', state);
          const p2 = rosterPlayerIds('p2', state);
          expect(p1.length).toBe(5);
          expect(p2.length).toBe(5);
          expect(new Set([...p1, ...p2]).size).toBe(10);
        }
      }
    }
  }, 120000);
  it('gives both players identical 40-offer band histograms in fair mode', () => {
    for (const seed of ['prod-fair-a', 'prod-fair-b']) {
      const state = completeDraft(seed, 'fair', 'first');
      const p1 = offerBandHistogram(state, 'p1');
      const p2 = offerBandHistogram(state, 'p2');
      expect(p1).toEqual(p2);
      expect(p1.reduce((sum, count) => sum + count, 0)).toBe(40);
      const tokens = draftDuelFairBandTokens(rooted(seed), 0);
      expect(tokens.length).toBe(40);
    }
  }, 120000);
  it('offers eight distinct known players per pool', () => {
    const state = completeDraft('prod-pools', 'unfair', 'first');
    for (const round of state.rounds) {
      for (const participantId of ['p1', 'p2'] as const) {
        const pool = round.offers[participantId];
        expect(pool.length).toBe(8);
        expect(new Set(pool.map((card) => card.playerId)).size).toBe(8);
        for (const card of pool) {
          expect(catalog.byVersionId.has(card.playerVersionId)).toBe(true);
        }
      }
    }
  }, 60000);
});
