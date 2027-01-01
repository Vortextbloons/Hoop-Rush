import type { TradeProposal, UniverseState } from '@hoop-rush/data-contracts';
import { createRng, shuffle } from '../sim/rng.ts';
import { expireUniverseIncomingOffers } from './trade-tools.ts';
import { universeOffseasonTradeSeed, universeTradeMarketSeed } from './seeds.ts';
import { compareIds } from './util.ts';
import { _executeAiTrade, _proposalTotalPlayers, universeTradeWindowForSlot } from './ai-gm-support.ts';
import { _marketCandidates } from './ai-gm-market.ts';
import type { _MarketCandidate } from './ai-gm-market.ts';
import { _findProposalForCandidate } from './ai-gm-search.ts';
import { _createRumor, _dealSummary, _maybeCreateIncomingOffer } from './ai-gm-rumors.ts';
import { toTradeLeagueIndex } from './projections.ts';
import { interpolateUniverseSlider, resolveUniverseSettings } from './universe-settings.ts';
import { clamp } from './util.ts';

/** Attempt multiplier for the incoming-offers slider (0× / 1× / 4× stops). */
function universeIncomingOfferMultiplier(value: number): number {
  return interpolateUniverseSlider(value, 0, 1, 4);
}

/** One market check's chance to try finding a legal incoming offer, capped at 100%. */
export function universeIncomingOfferChance(baseChance: number, value: number): number {
  return clamp(baseChance * universeIncomingOfferMultiplier(value), 0, 1);
}

function incomingOfferChanceFor(state: UniverseState, baseChance: number): number {
  return universeIncomingOfferChance(baseChance, resolveUniverseSettings(state).values.incomingTradeOffers);
}

/**
 * Lazily built league index shared by every search in one market pass.
 * An executed trade mutates rosters/contracts, so callers invalidate and
 * the next search rebuilds against the new state.
 */
function tradeIndexSource(state: UniverseState) {
  let index: ReturnType<typeof toTradeLeagueIndex> | null = null;
  return {
    get: () => (index ??= toTradeLeagueIndex(state)),
    invalidate: () => {
      index = null;
    },
  };
}

export interface RunProactiveAiTradesOptions {
  /** Lab experiments: treat the nominal user franchise as just another AI team. */
  readonly includeUserTeamAsAi?: boolean;
  /** Lab experiments: skip offers targeted at a human user inbox. */
  readonly skipIncomingOffers?: boolean;
  /** In-game living AI: only run expiry + incoming user offers (AI deals owned elsewhere). */
  readonly onlyOffers?: boolean;
  /**
   * With `onlyOffers`: also run the rumor mill. Direct (non-rumor) deals
   * stay with the living driver's checkpoints, but a rumored framework
   * that reaches its resolve slot gets a seeded close attempt here, so
   * negotiations the Wire reported can actually become trades.
   */
  readonly rumorsOnly?: boolean;
  /**
   * Living-driver accounting gate for rumor-close executions: the driver
   * vetoes frameworks that would break its seasonal/team/pair/acquired
   * trade limits. Blocked frameworks stay open (the deadline sweep
   * resolves them) instead of executing off the books.
   */
  readonly aiTradeGuard?: (proposal: TradeProposal) => boolean;
  /** Called after a rumor-close trade executes, so the living driver records it in the same accounting as checkpoint deals. */
  readonly onAiTradeExecuted?: (proposal: TradeProposal) => void;
}

/** End of the market: every still-open regular-season rumor resolves as collapsed talks. */
export function resolveOpenRumorsAtDeadline(state: UniverseState): void {
  for (const rumor of state.tradeRumors) {
    if (rumor.status !== 'open' || rumor.seasonKey !== state.seasonKey) continue;
    rumor.status = 'fizzled';
    rumor.detail = `${rumor.detail} Talks ended at the deadline without a deal.`.slice(0, 320);
  }
}

/**
 * Prefer candidates the market has not just been whispering about. A player
 * with an open rumor (or one resolved in the last two weeks) sits out the
 * next pick when alternatives exist, so deadline-week chatter rotates
 * through names instead of circling one player.
 */
function _preferFreshCandidates(candidates: readonly _MarketCandidate[], state: UniverseState, slot: number | null): _MarketCandidate[] {
  const recent = new Set<string>();
  for (const rumor of state.tradeRumors) {
    if (rumor.seasonKey !== state.seasonKey || rumor.playerId === null) continue;
    if (rumor.status === 'open') {
      recent.add(rumor.playerId);
    } else if (slot !== null && rumor.slot !== null && slot - rumor.slot <= 14) {
      recent.add(rumor.playerId);
    }
  }
  if (recent.size === 0) return [...candidates];
  const fresh = candidates.filter((candidate) => candidate.playerId === null || !recent.has(candidate.playerId));
  return fresh.length > 0 ? fresh : [...candidates];
}

export function runProactiveAiTrades(
  state: UniverseState,
  slot: number,
  options: RunProactiveAiTradesOptions = {},
): { tradesExecuted: number; rumorsCreated: number; offersCreated: number } {
  const zero = { tradesExecuted: 0, rumorsCreated: 0, offersCreated: 0 };
  if (state.status !== 'active' && state.status !== 'continued') return zero;
  if (state.phase !== 'regular-season') return zero;
  const includeUserTeamAsAi = options.includeUserTeamAsAi === true;
  const deadline = state.header.tradeDeadlineSlot;
  // Offers lapse on the deadline even though no new market activity runs
  // past it, so expiry sweeps before the slot guard below — as of the
  // tick slot, so ticks after the deadline still sweep lapsed offers
  // even when completedRegularSlots has not caught up (direct tick
  // callers).
  expireUniverseIncomingOffers(state, slot);
  if (slot > deadline) {
    // Market is closed; strands of capped negotiations resolve now.
    resolveOpenRumorsAtDeadline(state);
    return zero;
  }
  if (slot < 1) return zero;
  const window = universeTradeWindowForSlot(state, slot);
  const baseSeed = universeTradeMarketSeed(state.runSeed, state.seasonYear, slot);
  const rumorRng = createRng(`${baseSeed}:rumors`);
  const dealRng = createRng(`${baseSeed}:deals`);
  const offerRng = createRng(`${baseSeed}:offers`);
  const execRng = createRng(`${baseSeed}:execute`);
  // Deadline-week pulse: slots 49–55 run hotter than the January ramp so
  // the February deadline feels like an event (calendar-pulse audit).
  const dailyCap = window === 'deadline-week' ? 4 : window === 'ramp-up' ? 2 : 1;
  let tradesExecuted = 0;
  let rumorsCreated = 0;
  let offersCreated = 0;
  const indexSource = tradeIndexSource(state);

  if (options.onlyOffers === true) {
    const onlyOfferChance = incomingOfferChanceFor(state, window === 'deadline-week' ? 0.2 : window === 'ramp-up' ? 0.09 : 0.05);
    if (
      options.skipIncomingOffers !== true &&
      offerRng.chance(onlyOfferChance) &&
      _maybeCreateIncomingOffer(state, slot, window, offerRng, indexSource.get())
    ) {
      offersCreated += 1;
    }
    if (options.rumorsOnly === true) {
      // Negotiations have outcomes. The living driver biases its own
      // checkpoints toward open frameworks (see franchise-ai), and when a
      // framework reaches its resolve slot without closing there, this
      // tick gives it one seeded close attempt through the same legality
      // gates as every AI deal: close, collapse, or (when the daily cap
      // is spent) carry to the next slot. Frameworks touching the user
      // franchise never execute here — the user is not a rumor.
      const dueRumors = state.tradeRumors
        .filter(
          (rumor) =>
            rumor.status === 'open' && rumor.seasonKey === state.seasonKey && rumor.resolveSlot !== null && rumor.resolveSlot <= slot,
        )
        .sort((left, right) => (left.resolveSlot ?? 0) - (right.resolveSlot ?? 0) || compareIds(left.rumorId, right.rumorId));
      const closeCap = window === 'deadline-week' ? 2 : 1;
      let closes = 0;
      for (const rumor of dueRumors) {
        const proposal = rumor.proposal;
        const eligible = proposal !== null && !proposal.sides.some((side) => side.teamId === state.userTeamId);
        if (eligible && proposal !== null && closes < closeCap) {
          // Living accounting gate: a vetoed framework stays open for a
          // later tick (or the deadline sweep) rather than executing
          // outside the season/team/pair/acquired limits.
          if (options.aiTradeGuard !== undefined && !options.aiTradeGuard(proposal)) {
            continue;
          }
          if (execRng.chance(rumor.confidence / 100)) {
            const applied = _executeAiTrade(state, proposal, slot, _dealSummary(state, proposal, rumor.detail), {
              demandDriven: rumor.kind === 'star-demand',
            });
            rumor.status = applied ? 'executed' : 'fizzled';
            if (applied) {
              tradesExecuted += 1;
              closes += 1;
              options.onAiTradeExecuted?.(proposal);
              indexSource.invalidate();
            }
            continue;
          }
          rumor.status = 'fizzled';
          rumor.detail = `${rumor.detail} Late talks collapsed without an agreement.`.slice(0, 320);
          continue;
        }
        // Cap spent (or user-touching / framework-less): framework-less
        // whispers go cold on schedule; eligible frameworks under a spent
        // cap stay open for tomorrow's tick.
        if (!eligible) {
          rumor.status = 'fizzled';
        }
      }
      // Deadline day: frameworks that lost the close-cap race (or sat out
      // behind the living guard) resolve now — nothing stays open once
      // the market locks.
      if (slot >= deadline) {
        resolveOpenRumorsAtDeadline(state);
      }
      const openCap = window === 'deadline-week' ? 4 : window === 'ramp-up' ? 3 : 2;
      const openCount = state.tradeRumors.filter((rumor) => rumor.status === 'open' && rumor.seasonKey === state.seasonKey).length;
      const rumorChance = window === 'deadline-week' ? 0.6 : window === 'ramp-up' ? 0.3 : 0.12;
      if (slot < deadline && openCount < openCap && rumorRng.chance(rumorChance)) {
        const candidates = _preferFreshCandidates(_marketCandidates(state, rumorRng, includeUserTeamAsAi), state, slot);
        if (candidates.length > 0) {
          const demandCandidates = candidates.filter((entry) => entry.kind === 'star-demand');
          const useDemand = demandCandidates.length > 0 && rumorRng.chance(0.55);
          const pool = useDemand ? demandCandidates : candidates;
          const candidate = pool[rumorRng.nextInt(0, pool.length - 1)];
          if (candidate !== undefined) {
            const allowThree = window !== 'quiet-early' && (window === 'deadline-week' || rumorRng.chance(0.5));
            const found = _findProposalForCandidate(state, candidate, rumorRng, {
              allowThreeTeam: allowThree,
              includeUserTeamAsAi,
              index: indexSource.get(),
            });
            _createRumor(state, slot, window, candidate, found, rumorRng);
            rumorsCreated += 1;
          }
        }
      }
    }
    return { tradesExecuted, rumorsCreated, offersCreated };
  }

  const openCap = window === 'deadline-week' ? 4 : window === 'ramp-up' ? 3 : 2;
  const openCount = state.tradeRumors.filter((rumor) => rumor.status === 'open' && rumor.seasonKey === state.seasonKey).length;
  const rumorChance = window === 'deadline-week' ? 0.65 : window === 'ramp-up' ? 0.38 : 0.2;
  if ((slot === deadline || rumorRng.chance(rumorChance)) && openCount < openCap) {
    const candidates = _preferFreshCandidates(_marketCandidates(state, rumorRng, includeUserTeamAsAi), state, slot);
    if (candidates.length > 0) {
      const demandCandidates = candidates.filter((entry) => entry.kind === 'star-demand');
      const useDemand = demandCandidates.length > 0 && rumorRng.chance(0.55);
      const pool = useDemand ? demandCandidates : candidates;
      const candidate = pool[rumorRng.nextInt(0, pool.length - 1)];
      if (candidate !== undefined) {
        const allowThree = window !== 'quiet-early' && (window === 'deadline-week' || rumorRng.chance(0.5));
        const found = _findProposalForCandidate(state, candidate, rumorRng, {
          allowThreeTeam: allowThree,
          includeUserTeamAsAi,
          index: indexSource.get(),
        });
        if (found === null || _proposalTotalPlayers(found.proposal) > 0) {
          _createRumor(state, slot, window, candidate, found, rumorRng);
          rumorsCreated += 1;
        }
      }
    }
  }

  const dueRumors = state.tradeRumors
    .filter(
      (rumor) => rumor.status === 'open' && rumor.seasonKey === state.seasonKey && rumor.resolveSlot !== null && rumor.resolveSlot <= slot,
    )
    .sort((left, right) => (left.resolveSlot ?? 0) - (right.resolveSlot ?? 0) || compareIds(left.rumorId, right.rumorId));
  for (const rumor of dueRumors) {
    if (tradesExecuted < dailyCap) {
      const closes = rumor.proposal !== null && execRng.chance(rumor.confidence / 100);
      if (closes && rumor.proposal !== null) {
        const applied = _executeAiTrade(state, rumor.proposal, slot, _dealSummary(state, rumor.proposal, rumor.detail), {
          demandDriven: rumor.kind === 'star-demand',
        });
        rumor.status = applied ? 'executed' : 'fizzled';
        if (applied) {
          tradesExecuted += 1;
          indexSource.invalidate();
        }
        continue;
      }
      if (slot < deadline) continue;
    }
    if (slot >= deadline) {
      rumor.status = 'fizzled';
    }
  }

  const seasonDeals = state.leagueTransactions.filter((entry) => entry.seasonKey === state.seasonKey && entry.slot !== null).length;
  const directChance = window === 'deadline-week' ? 0.6 : window === 'ramp-up' ? 0.24 : 0.06;
  const shouldTryDirect = (slot === deadline && tradesExecuted === 0) || (directChance > 0 && dealRng.chance(directChance));
  if (shouldTryDirect && tradesExecuted < dailyCap && seasonDeals < 14) {
    const candidates = _preferFreshCandidates(_marketCandidates(state, dealRng, includeUserTeamAsAi), state, slot);
    const demandCandidates = candidates.filter((entry) => entry.kind === 'star-demand');
    const playerCandidates = candidates.filter((entry) => entry.playerId !== null);
    const maxAttempts =
      slot === deadline && tradesExecuted === 0
        ? Math.min(10, Math.max(playerCandidates.length, candidates.length))
        : Math.min(3, candidates.length);
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (tradesExecuted >= dailyCap) break;
      const pool =
        attempt === 0 && demandCandidates.length > 0 && dealRng.chance(0.65)
          ? demandCandidates
          : playerCandidates.length > 0
            ? playerCandidates
            : candidates;
      const candidate =
        slot === deadline && tradesExecuted === 0 && attempt < pool.length ? pool[attempt] : pool[dealRng.nextInt(0, pool.length - 1)];
      if (candidate === undefined) break;
      const found = _findProposalForCandidate(state, candidate, dealRng, {
        allowThreeTeam: window === 'deadline-week' || candidate.kind === 'star-demand',
        includeUserTeamAsAi,
        index: indexSource.get(),
      });
      if (found === null) continue;
      const applied = _executeAiTrade(state, found.proposal, slot, _dealSummary(state, found.proposal), {
        demandDriven: found.demandDriven === true,
      });
      if (applied) {
        tradesExecuted += 1;
        indexSource.invalidate();
        break;
      }
    }
  }
  // If deadline day ends with zero completed deals, let AI front offices
  // explore broader rotation swaps (still strictly player-for-player and
  // gated by every legality, salary, roster, and acceptance check). The
  // pool is seller-need aware — the market builder's tanked-vet, expiring,
  // and salary-dump candidates first, then each team's rotation players
  // (ranks 3-8 by overall; the top two stay untouchable as everywhere
  // else) — instead of only the league's twelve highest overalls, which
  // are precisely the players nobody will move at the deadline.
  if (slot === deadline && tradesExecuted === 0 && seasonDeals < 14) {
    const isAiTeam = (teamId: string): boolean => includeUserTeamAsAi || teamId !== state.userTeamId;
    const pool: _MarketCandidate[] = _preferFreshCandidates(_marketCandidates(state, dealRng, includeUserTeamAsAi), state, slot).filter(
      (candidate) => candidate.playerId !== null,
    );
    const seen = new Set(pool.map((candidate) => `${candidate.sellerTeamId}:${candidate.playerId}`));
    for (const team of state.teams) {
      if (!isAiTeam(team.teamId)) continue;
      const rotation = [...state.players]
        .filter((player) => player.teamId === team.teamId)
        .sort(
          (left, right) =>
            right.summaryRatings.overallRating - left.summaryRatings.overallRating || compareIds(left.playerId, right.playerId),
        )
        .slice(2, 8);
      for (const player of rotation) {
        const key = `${team.teamId}:${player.playerId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pool.push({ sellerTeamId: team.teamId, playerId: player.playerId, assetId: null, kind: 'quiet-feeler' });
      }
    }
    for (const candidate of shuffle(pool, dealRng).slice(0, 24)) {
      const found = _findProposalForCandidate(state, candidate, dealRng, {
        allowThreeTeam: true,
        includeUserTeamAsAi,
        index: indexSource.get(),
      });
      if (found === null) continue;
      const applied = _executeAiTrade(state, found.proposal, slot, _dealSummary(state, found.proposal));
      if (applied) {
        tradesExecuted += 1;
        indexSource.invalidate();
        break;
      }
    }
  }

  const offerChance = incomingOfferChanceFor(state, window === 'deadline-week' ? 0.2 : window === 'ramp-up' ? 0.09 : 0.05);
  if (
    options.skipIncomingOffers !== true &&
    offerRng.chance(offerChance) &&
    _maybeCreateIncomingOffer(state, slot, window, offerRng, indexSource.get())
  ) {
    offersCreated += 1;
  }
  if (slot >= deadline) {
    resolveOpenRumorsAtDeadline(state);
  }
  return { tradesExecuted, rumorsCreated, offersCreated };
}

/**
 * Offseason market after free agency settles: a seeded handful of AI deals
 * (closes are announced by same-day rumors so the wire saw them coming),
 * occasional fizzles, and room for one rival offer in the user's inbox.
 * Idempotent per season cycle.
 */
export function runUniverseOffseasonAiTrades(state: UniverseState): {
  tradesExecuted: number;
  rumorsCreated: number;
  offersCreated: number;
} {
  const zero = { tradesExecuted: 0, rumorsCreated: 0, offersCreated: 0 };
  if (state.phase !== 'options-extensions-fa') return zero;
  if (state.offseason?.completed !== true) return zero;
  if (state.tradeRumors.some((rumor) => rumor.seasonKey === state.seasonKey && rumor.marketWindow === 'offseason')) {
    return zero;
  }
  expireUniverseIncomingOffers(state);
  const baseSeed = universeOffseasonTradeSeed(state.runSeed, state.seasonYear);
  const rng = createRng(`${baseSeed}:offseason-market`);
  let tradesExecuted = 0;
  let rumorsCreated = 0;
  let offersCreated = 0;
  const indexSource = tradeIndexSource(state);
  const attempts = rng.nextInt(3, 5);
  const triedKeys = new Set<string>();
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const candidates = _preferFreshCandidates(_marketCandidates(state, rng), state, null).filter(
      (entry) => !triedKeys.has(`${entry.sellerTeamId}:${entry.playerId ?? ''}`),
    );
    if (candidates.length === 0) break;
    const demandCandidates = candidates.filter((entry) => entry.kind === 'star-demand');
    // Demand stars headline the offseason wire, but they should not consume
    // every attempt when one exists.
    const pool = demandCandidates.length > 0 && rng.chance(0.5) ? demandCandidates : candidates;
    const candidate = pool[rng.nextInt(0, pool.length - 1)];
    if (candidate === undefined) break;
    triedKeys.add(`${candidate.sellerTeamId}:${candidate.playerId ?? ''}`);
    const found = _findProposalForCandidate(state, candidate, rng, { allowThreeTeam: rng.chance(0.45), index: indexSource.get() });
    // Rumor-only passes (no real framework) never reach the wire: a
    // rumor created and fizzled in the same tick is just noise. Real
    // frameworks either close now or stay open for the offseason window
    // and fizzle when it closes.
    if (found === null) continue;
    const rumor = _createRumor(state, null, 'offseason', candidate, found, rng);
    rumorsCreated += 1;
    if (rng.chance(rumor.confidence / 100)) {
      const applied = _executeAiTrade(state, found.proposal, null, _dealSummary(state, found.proposal), {
        demandDriven: found.demandDriven === true,
      });
      rumor.status = applied ? 'executed' : 'fizzled';
      if (applied) {
        tradesExecuted += 1;
        indexSource.invalidate();
      }
    }
  }
  if (rng.chance(incomingOfferChanceFor(state, 0.55))) {
    if (_maybeCreateIncomingOffer(state, null, 'offseason', rng, indexSource.get())) offersCreated += 1;
  }
  return { tradesExecuted, rumorsCreated, offersCreated };
}

export { universeTradeWindowForSlot } from './ai-gm-support.ts';
export type { UniverseTradeWindow } from './ai-gm-support.ts';
export { findUniverseThreeTeamProposal } from './ai-gm-search.ts';
