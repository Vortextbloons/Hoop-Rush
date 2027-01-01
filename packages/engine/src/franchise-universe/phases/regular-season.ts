import type { EraSimulationProfile, UniverseGamePlayback, UniverseState } from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../sim/kernel.ts';
import { runProactiveAiTrades } from '../ai-gm.ts';
import { ensureUniverseAwardsLocks } from '../awards.ts';
import { awardUniverseBadge } from '../badges.ts';
import { computeUniverseStandings } from '../projections.ts';
import { maintainAiRosters, processRosterExpirations } from '../roster.ts';
import { advancePersistedMorale } from '../persisted-morale.ts';
import { syncUniverseCoaching } from '../state.ts';
import { ensureUniversePlayoffsSeeded } from './playoffs.ts';
import { expireUniverseIncomingOffers } from '../trade-tools.ts';
import { universePendingIncomingOffers } from '../trade-offers.ts';
import { autoDeclineIncomingOffers } from '../trade-desk.ts';
import { applyUniverseAutoDevelopmentFocus, applyUniverseAutoHealth, applyUniverseAutoRotation } from '../automation-duties.ts';
import { universeAutomationSettingsOf } from '../automation-settings.ts';
import { UNIVERSE_MIDSEASON_IMPACT_SLOT, reviewUniverseSeasonOveralls } from '../overall.ts';
import type { UniverseRuntimeHooks } from '../runtime-hooks.ts';
import { snapshotUniversePauseState, universePauseHit, type UniversePauseHit, type UniversePausePolicy } from '../pause-conditions.ts';
import { scheduleForState, simulateUniverseGame } from './game-sim.ts';

function userWinStreak(state: UniverseState): number {
  const userTeamId = state.userTeamId;
  let streak = 0;
  for (let index = state.season.games.length - 1; index >= 0; index -= 1) {
    const game = state.season.games[index];
    if (game === undefined) break;
    if (game.phase !== 'regular') continue;
    const userIsHome = game.homeTeamId === userTeamId;
    if (!userIsHome && game.awayTeamId !== userTeamId) continue;
    const userWon = userIsHome ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    if (!userWon) break;
    streak += 1;
  }
  return streak;
}

function updateInSeasonBadge(state: UniverseState): void {
  const streak = userWinStreak(state);
  if (streak >= 5) {
    const threshold = streak >= 10 ? 'white-hot' : 'heating-up';
    const label = streak >= 10 ? 'White Hot' : 'Heating Up';
    awardUniverseBadge(state, { id: threshold, label, detail: `${String(streak)}-game win streak`, earnedSeasonKey: state.seasonKey });
  }
  const standings = computeUniverseStandings(state);
  const userRow = [...standings.east, ...standings.west].find((row) => row.teamId === state.userTeamId);
  if (userRow !== undefined && userRow.qualified && userRow.seed <= 4) {
    awardUniverseBadge(state, {
      id: 'home-court',
      label: 'Home Court',
      detail: `Holding the ${String(userRow.seed)}-seed`,
      earnedSeasonKey: state.seasonKey,
    });
  }
}

function updateEndOfSeasonBadge(state: UniverseState): void {
  const standings = computeUniverseStandings(state);
  const userRow = [...standings.east, ...standings.west].find((row) => row.teamId === state.userTeamId);
  if (userRow === undefined) return;
  if (userRow.wins >= 50) {
    awardUniverseBadge(state, {
      id: 'fifty-win-club',
      label: '50-Win Club',
      detail: `${String(userRow.wins)}-${String(userRow.losses)} regular season`,
      earnedSeasonKey: state.seasonKey,
    });
  } else if (userRow.qualified) {
    awardUniverseBadge(state, {
      id: 'playoff-bound',
      label: 'Playoff Bound',
      detail: `Clinched the ${String(userRow.seed)}-seed`,
      earnedSeasonKey: state.seasonKey,
    });
  }
}

export function advanceUniverseRegular(
  state: UniverseState,
  slots: number,
  profile: EraSimulationProfile,
  context: EngineContext,
  options?: {
    readonly record?: boolean;
    readonly pauseForNewOffers?: boolean;
    readonly experiment?: UniverseRuntimeHooks;
    /** Engine-owned pause conditions evaluated after each slot (web quick sim). */
    readonly pausePolicy?: UniversePausePolicy | null;
  },
): {
  simulatedSlots: number;
  gamesSimulated: number;
  userGamesSimulated: number;
  playback: UniverseGamePlayback | null;
  offersCreated: number;
  pausedForNewOffers: boolean;
  pauseHit: UniversePauseHit | null;
  staffNotes: readonly string[];
} {
  const empty = {
    simulatedSlots: 0,
    gamesSimulated: 0,
    userGamesSimulated: 0,
    playback: null,
    offersCreated: 0,
    pausedForNewOffers: false,
    pauseHit: null,
    staffNotes: [],
  };
  if (state.season.completedRegularSlots >= 82) {
    ensureUniverseAwardsLocks(state);
    ensureUniversePlayoffsSeeded(state);
    expireUniverseIncomingOffers(state);
    return empty;
  }
  const requested = Number.isFinite(slots) ? Math.max(0, Math.min(10, Math.floor(slots))) : 0;
  if (requested === 0) return empty;
  const schedule = scheduleForState(state);
  const bySlot = new Map<number, typeof schedule>();
  for (const game of schedule) {
    const list = bySlot.get(game.slot);
    if (list === undefined) bySlot.set(game.slot, [game]);
    else list.push(game);
  }
  let simulatedSlots = 0;
  let gamesSimulated = 0;
  let userGamesSimulated = 0;
  let offersCreated = 0;
  let pausedForNewOffers = false;
  let pauseHit: UniversePauseHit | null = null;
  let playback: UniverseGamePlayback | null = null;
  const experiment = options?.experiment;
  // Staff duties run between slots (like offer filtering) so a multi-slot
  // batch manages fatigue/rotation game by game instead of after the fact.
  const staffSettings = universeAutomationSettingsOf(state);
  const staffDutiesActive = staffSettings.autoDevelopmentFocus || staffSettings.autoHealth || staffSettings.autoRotation;
  const staffNotes: string[] = [];
  // Inbox resolutions inside the sim loop would otherwise vanish: the
  // post-command staff pass only sees offers still pending when it runs.
  let staffAcceptedOffers = 0;
  let staffDeclinedOffers = 0;
  while (simulatedSlots < requested && state.season.completedRegularSlots < 82) {
    const slot = state.season.completedRegularSlots + 1;
    // Snapshot the inbox BEFORE any slot hook runs: the living driver
    // creates rival offers from its afterSlot market, and snapshotting
    // after those hooks (the old placement, just before the default
    // market tick) counted its fresh offers as already-seen — so batch
    // pauses never fired for them and deadline-week offers could be
    // created and expire inside one quick-sim command unseen.
    const pendingBefore = new Set(universePendingIncomingOffers(state).map((offer) => offer.offerId));
    const pauseBefore =
      options?.pausePolicy !== undefined && options.pausePolicy !== null ? snapshotUniversePauseState(state, options.pausePolicy) : null;
    if (experiment?.beforeSlot !== undefined) {
      experiment.beforeSlot(state, slot, 'regular');
      syncUniverseCoaching(state);
    }
    if (staffDutiesActive) {
      if (staffSettings.autoDevelopmentFocus) {
        const focusNote = applyUniverseAutoDevelopmentFocus(state);
        if (focusNote !== null) staffNotes.push(focusNote);
      }
      if (staffSettings.autoHealth) staffNotes.push(...applyUniverseAutoHealth(state).notes);
      if (staffSettings.autoRotation) {
        const rotationNote = applyUniverseAutoRotation(state);
        if (rotationNote !== null) staffNotes.push(rotationNote);
      }
      syncUniverseCoaching(state);
    }
    const expirations = processRosterExpirations(state);
    if (expirations.length > 0) syncUniverseCoaching(state);
    maintainAiRosters(state);
    const fixtures = bySlot.get(slot) ?? [];
    let slotGames = 0;
    for (const fixture of fixtures) {
      const simulated = simulateUniverseGame(
        state,
        {
          gameId: fixture.gameId,
          phase: 'regular',
          slot: fixture.slot,
          round: null,
          seriesId: null,
          gameOrdinal: null,
          dayOffset: fixture.dayOffset,
          homeTeamId: fixture.homeTeamId,
          awayTeamId: fixture.awayTeamId,
        },
        profile,
        context,
        { record: options?.record === true, ...(experiment === undefined ? {} : { experiment }) },
      );
      gamesSimulated += 1;
      slotGames += 1;
      if (fixture.homeTeamId === state.userTeamId || fixture.awayTeamId === state.userTeamId) {
        userGamesSimulated += 1;
        if (simulated.playback !== null) playback = simulated.playback;
      }
    }
    state.season.completedRegularSlots = slot;
    // Every 10 games played, reconcile displayed overall with production;
    // at the midseason mark every rotation player is also due for the
    // lineup-impact check (see reviewUniverseSeasonOveralls).
    reviewUniverseSeasonOveralls(state, { slot, includeImpact: slot === UNIVERSE_MIDSEASON_IMPACT_SLOT });
    experiment?.afterSlot?.(state, slot, 'regular', { gamesSimulated: slotGames });
    // Persisted mood advances on completed games before the AI market
    // scans patience this slot. No-op on legacy (derived-only) saves.
    advancePersistedMorale(state);
    ensureUniverseAwardsLocks(state);
    simulatedSlots += 1;
    updateInSeasonBadge(state);
    if (experiment?.skipDefaultAiMarket !== true) {
      runProactiveAiTrades(state, slot);
    }
    // Fresh offers from EITHER market (default tick or living driver)
    // count against the pre-slot snapshot, before staff policy resolves
    // any of them inside this chunk.
    const freshOfferIds = universePendingIncomingOffers(state)
      .map((offer) => offer.offerId)
      .filter((offerId) => !pendingBefore.has(offerId));
    offersCreated += freshOfferIds.length;
    // Apply the inbox policy immediately so staff-filtered offers never
    // waste a batch pause or burn their clock inside a chunk.
    const inbox = autoDeclineIncomingOffers(state);
    staffAcceptedOffers += inbox.acceptedIds.length;
    staffDeclinedOffers += inbox.declinedIds.length;
    const hasFreshPending = universePendingIncomingOffers(state).some((offer) => !pendingBefore.has(offer.offerId));
    // Opt-in interactive batches stop right after the slot that produced
    // a fresh offer, so the offer's clock cannot run out later in the
    // same chunk. Default callers (bulk sims, legacy commands) keep
    // simulating every requested slot.
    if (options?.pauseForNewOffers === true && hasFreshPending) {
      pausedForNewOffers = simulatedSlots < requested && state.season.completedRegularSlots < 82;
      break;
    }
    // Gameplay pause conditions evaluate inside the loop (per slot) so
    // ten-game chunks stay one dispatch; the controller labels the stop.
    if (pauseBefore !== null && options?.pausePolicy !== undefined && options.pausePolicy !== null) {
      const hit = universePauseHit(pauseBefore, state, options.pausePolicy);
      if (hit !== null) {
        pauseHit = hit;
        break;
      }
    }
  }
  if (state.season.completedRegularSlots >= 82) {
    ensureUniverseAwardsLocks(state);
    ensureUniversePlayoffsSeeded(state);
    updateEndOfSeasonBadge(state);
    state.phase = 'playoffs';
    expireUniverseIncomingOffers(state);
  }
  if (staffAcceptedOffers > 0) {
    staffNotes.push(
      staffAcceptedOffers === 1
        ? 'Staff auto-accepted 1 incoming offer during the simulation.'
        : `Staff auto-accepted ${String(staffAcceptedOffers)} incoming offers during the simulation.`,
    );
  }
  if (staffDeclinedOffers > 0) {
    staffNotes.push(
      staffDeclinedOffers === 1
        ? 'Staff auto-declined 1 incoming offer during the simulation.'
        : `Staff auto-declined ${String(staffDeclinedOffers)} incoming offers during the simulation.`,
    );
  }
  return { simulatedSlots, gamesSimulated, userGamesSimulated, playback, offersCreated, pausedForNewOffers, pauseHit, staffNotes };
}
