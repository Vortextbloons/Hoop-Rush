import type { UniverseState } from '@hoop-rush/data-contracts';
import { computeUniverseStandings } from '@hoop-rush/engine';
import { promiseTrackerForRun } from './universe-promise-tracker.ts';

/**
 * Simulation pause conditions: the configurable "stop the batch when X
 * happens" rules from the Franchise Universe gameplay audit. Evaluation
 * is a pure before/after diff over two recorded states; the controller
 * calls it between dispatches and stops with a notice naming the trigger.
 * Settings are a view preference (localStorage), never save state.
 */

export type UniversePauseConditionId =
  | 'incoming-offer'
  | 'major-injury'
  | 'trade-demand'
  | 'deadline-approaching'
  | 'player-returns'
  | 'rival-trade'
  | 'promise-at-risk'
  | 'losing-streak'
  | 'clinch-elimination'
  | 'watched-available'
  | 'milestone';

export type UniversePausePresetId = 'hands-on' | 'balanced' | 'fly-through' | 'custom';

export interface UniversePauseSettings {
  readonly preset: UniversePausePresetId;
  readonly conditions: Readonly<Record<UniversePauseConditionId, boolean>>;
}

export const UNIVERSE_PAUSE_CONDITION_META: ReadonlyArray<{
  readonly id: UniversePauseConditionId;
  readonly label: string;
  readonly description: string;
}> = [
  { id: 'incoming-offer', label: 'Incoming trade offer', description: 'Stop when a rival offer lands in your inbox.' },
  { id: 'major-injury', label: 'Major injury', description: 'Stop when one of your players goes down for 10+ games.' },
  { id: 'trade-demand', label: 'Player demands a trade', description: 'Stop when a locker-room demand goes public.' },
  { id: 'deadline-approaching', label: 'Deadline approaching', description: 'Stop once, three slots before the trade deadline.' },
  { id: 'player-returns', label: 'Player returns', description: 'Stop when an injured player becomes available again.' },
  { id: 'rival-trade', label: 'Rival trade', description: 'Stop when any AI front office closes a deal.' },
  { id: 'promise-at-risk', label: 'Role promise at risk', description: 'Stop when a promised role starts slipping away.' },
  { id: 'losing-streak', label: 'Five-game losing streak', description: 'Stop when the skid hits five.' },
  { id: 'clinch-elimination', label: 'Clinch / elimination swing', description: 'Stop when your playoff picture flips.' },
  { id: 'watched-available', label: 'Watched player in rumors', description: 'Stop when a watchlist player surfaces in trade talk.' },
  { id: 'milestone', label: 'Career milestone', description: 'Stop when your player crosses a 500-point season mark.' },
];

const PRESET_CONDITIONS: Readonly<Record<string, Partial<Record<UniversePauseConditionId, boolean>>>> = {
  'hands-on': {
    'incoming-offer': true,
    'major-injury': true,
    'trade-demand': true,
    'deadline-approaching': true,
    'player-returns': true,
    'rival-trade': true,
    'promise-at-risk': true,
    'losing-streak': true,
    'clinch-elimination': true,
    'watched-available': true,
    milestone: true,
  },
  balanced: {
    'incoming-offer': true,
    'major-injury': true,
    'trade-demand': true,
    'deadline-approaching': true,
    'player-returns': false,
    'rival-trade': false,
    'promise-at-risk': true,
    'losing-streak': false,
    'clinch-elimination': true,
    'watched-available': true,
    milestone: false,
  },
  'fly-through': {},
};

export const UNIVERSE_PAUSE_PRESETS: ReadonlyArray<{
  readonly id: Exclude<UniversePausePresetId, 'custom'>;
  readonly label: string;
  readonly description: string;
}> = [
  { id: 'hands-on', label: 'Hands-on GM', description: 'Pause for everything that could change your plan.' },
  { id: 'balanced', label: 'Balanced', description: 'Offers, injuries, demands, promises, and the playoff picture.' },
  { id: 'fly-through', label: 'Fly through', description: 'No pauses — sim until you say stop.' },
];

export function defaultUniversePauseSettings(): UniversePauseSettings {
  return pauseSettingsForPreset('balanced');
}

export function pauseSettingsForPreset(preset: Exclude<UniversePausePresetId, 'custom'>): UniversePauseSettings {
  const conditions = {} as Record<UniversePauseConditionId, boolean>;
  for (const meta of UNIVERSE_PAUSE_CONDITION_META) {
    conditions[meta.id] = PRESET_CONDITIONS[preset]?.[meta.id] ?? false;
  }
  return { preset, conditions };
}

export function withPauseCondition(settings: UniversePauseSettings, id: UniversePauseConditionId, enabled: boolean): UniversePauseSettings {
  return { preset: 'custom', conditions: { ...settings.conditions, [id]: enabled } };
}

const PAUSE_STORAGE_KEY = 'hoop-rush.franchise-universe.pause-settings';

export function loadUniversePauseSettings(): UniversePauseSettings {
  try {
    if (typeof localStorage === 'undefined') return defaultUniversePauseSettings();
    const raw = localStorage.getItem(PAUSE_STORAGE_KEY);
    if (raw === null) return defaultUniversePauseSettings();
    const parsed = JSON.parse(raw) as { preset?: unknown; conditions?: Record<string, unknown> };
    const conditions = {} as Record<UniversePauseConditionId, boolean>;
    for (const meta of UNIVERSE_PAUSE_CONDITION_META) {
      conditions[meta.id] = parsed.conditions?.[meta.id] === true;
    }
    const preset = parsed.preset;
    return {
      preset: preset === 'hands-on' || preset === 'balanced' || preset === 'fly-through' || preset === 'custom' ? preset : 'custom',
      conditions,
    };
  } catch {
    return defaultUniversePauseSettings();
  }
}

export function saveUniversePauseSettings(settings: UniversePauseSettings): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PAUSE_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Preference persistence is best-effort.
  }
}

/**
 * True when any enabled condition needs slot-by-slot dispatches to catch
 * mid-batch (everything except the engine-handled offer pause, which the
 * default market tick already short-circuits inside a chunk).
 */
export function universePauseNeedsFineSteps(settings: UniversePauseSettings): boolean {
  return Object.entries(settings.conditions).some(([id, enabled]) => enabled && id !== 'incoming-offer');
}

export interface UniversePauseHit {
  readonly id: UniversePauseConditionId;
  readonly label: string;
  readonly detail: string;
}

const MAJOR_INJURY_GAMES = 10;
const PROMISE_MILESTONE_POINTS = 500;

function userLosingStreak(state: UniverseState): number {
  let streak = 0;
  for (let index = state.season.games.length - 1; index >= 0; index -= 1) {
    const game = state.season.games[index];
    if (game === undefined || game.phase !== 'regular') continue;
    const isHome = game.homeTeamId === state.userTeamId;
    if (!isHome && game.awayTeamId !== state.userTeamId) continue;
    const won = isHome ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
    if (!won) streak += 1;
    else break;
  }
  return streak;
}

function qualifiedOf(state: UniverseState): boolean | null {
  const standings = computeUniverseStandings(state);
  const row = [...standings.east, ...standings.west].find((entry) => entry.teamId === state.userTeamId);
  return row?.qualified ?? null;
}

/** First triggered pause condition for a before→after step, in priority order. */
export function universePauseHitFor(
  before: UniverseState,
  after: UniverseState,
  settings: UniversePauseSettings,
  watchedPlayerIds: ReadonlySet<string> = new Set(),
): UniversePauseHit | null {
  if (before.runId !== after.runId || before.seasonYear !== after.seasonYear) return null;
  const on = (id: UniversePauseConditionId): boolean => settings.conditions[id];
  const slotsBefore = before.season.completedRegularSlots;

  if (on('incoming-offer')) {
    const beforeIds = new Set(before.incomingTradeOffers.filter((o) => o.status === 'pending').map((o) => o.offerId));
    const fresh = after.incomingTradeOffers.find((o) => o.status === 'pending' && !beforeIds.has(o.offerId));
    if (fresh !== undefined) {
      return {
        id: 'incoming-offer',
        label: 'Incoming trade offer',
        detail: `New live offer from ${fresh.partnerTeamName} — simulation paused.`,
      };
    }
  }

  if (on('major-injury')) {
    const beforeIds = new Set(before.injuryEvents.map((e) => e.eventId));
    const hit = after.injuryEvents.find(
      (e) => e.teamId === after.userTeamId && !beforeIds.has(e.eventId) && (e.gamesOut >= MAJOR_INJURY_GAMES || e.seasonEnding === true),
    );
    if (hit !== undefined) {
      return {
        id: 'major-injury',
        label: 'Major injury',
        detail: `${hit.displayName} is out ~${String(hit.gamesOut)} games (${hit.injuryLabel}) — simulation paused.`,
      };
    }
  }

  if (on('trade-demand')) {
    const beforeStage = new Map(before.players.map((p) => [p.playerId, p.demandStage ?? null]));
    const hit = after.players.find(
      (p) => p.teamId === after.userTeamId && p.demandStage === 'formal-demand' && beforeStage.get(p.playerId) !== 'formal-demand',
    );
    if (hit !== undefined) {
      return { id: 'trade-demand', label: 'Player demands a trade', detail: `${hit.displayName} has made it public — simulation paused.` };
    }
  }

  if (on('deadline-approaching')) {
    const mark = after.header.tradeDeadlineSlot - 3;
    if (slotsBefore < mark && after.season.completedRegularSlots >= mark) {
      return {
        id: 'deadline-approaching',
        label: 'Deadline approaching',
        detail: 'Three slots to the trade deadline — simulation paused.',
      };
    }
  }

  if (on('player-returns')) {
    const beforeHealth = before.season.health[after.userTeamId]?.players ?? {};
    const afterHealth = after.season.health[after.userTeamId]?.players ?? {};
    const hit = after.players.find(
      (p) =>
        p.teamId === after.userTeamId &&
        (beforeHealth[p.playerId]?.injuryGamesRemaining ?? 0) > 0 &&
        (afterHealth[p.playerId]?.injuryGamesRemaining ?? 0) === 0,
    );
    if (hit !== undefined) {
      return { id: 'player-returns', label: 'Player returns', detail: `${hit.displayName} is available again — simulation paused.` };
    }
  }

  if (on('promise-at-risk')) {
    const beforeRisky = new Set(
      promiseTrackerForRun(before)
        .filter((r) => r.status === 'at-risk' || r.status === 'falling-behind')
        .map((r) => r.playerId),
    );
    const hit = promiseTrackerForRun(after).find(
      (r) => (r.status === 'at-risk' || r.status === 'falling-behind') && !beforeRisky.has(r.playerId),
    );
    if (hit !== undefined) {
      return {
        id: 'promise-at-risk',
        label: 'Role promise at risk',
        detail: `${hit.playerName} is at ${hit.actualMinutes?.toFixed(1) ?? '—'} MPG against a ${String(hit.promisedMinutes)} promise — simulation paused.`,
      };
    }
  }

  if (on('losing-streak')) {
    if (userLosingStreak(before) < 5 && userLosingStreak(after) >= 5) {
      return { id: 'losing-streak', label: 'Losing streak', detail: `Five straight losses — simulation paused.` };
    }
  }

  if (on('clinch-elimination')) {
    const was = qualifiedOf(before);
    const now = qualifiedOf(after);
    if (was !== null && now !== null && was !== now) {
      return {
        id: 'clinch-elimination',
        label: now ? 'Playoff berth clinched' : 'Playoff picture flipped',
        detail: now
          ? 'You have punched your ticket — simulation paused.'
          : 'You have dropped out of the playoff places — simulation paused.',
      };
    }
  }

  if (on('watched-available') && watchedPlayerIds.size > 0) {
    const beforeRumorIds = new Set(before.tradeRumors.map((r) => r.rumorId));
    const hit = after.tradeRumors.find(
      (r) => r.status === 'open' && !beforeRumorIds.has(r.rumorId) && r.playerId !== null && watchedPlayerIds.has(r.playerId),
    );
    if (hit !== undefined) {
      return {
        id: 'watched-available',
        label: 'Watched player in rumors',
        detail: `${hit.playerName ?? 'A watched player'} is in fresh trade talk — simulation paused.`,
      };
    }
  }

  if (on('rival-trade')) {
    const beforeIds = new Set(before.leagueTransactions.map((t) => t.transactionId));
    const hit = after.leagueTransactions.find((t) => !beforeIds.has(t.transactionId));
    if (hit !== undefined) {
      return { id: 'rival-trade', label: 'Rival trade', detail: `${hit.summary} — simulation paused.` };
    }
  }

  if (on('milestone')) {
    const beforePoints = new Map(before.season.playerStats.map((r) => [r.playerId, r.points]));
    const hit = after.season.playerStats.find((row) => {
      if (row.teamId !== after.userTeamId) return false;
      const was = beforePoints.get(row.playerId) ?? 0;
      return Math.floor(was / PROMISE_MILESTONE_POINTS) < Math.floor(row.points / PROMISE_MILESTONE_POINTS);
    });
    if (hit !== undefined) {
      const player = after.players.find((p) => p.playerId === hit.playerId);
      return {
        id: 'milestone',
        label: 'Milestone',
        detail: `${player?.displayName ?? 'Your player'} crossed ${String(Math.floor(hit.points / PROMISE_MILESTONE_POINTS) * PROMISE_MILESTONE_POINTS)} season points — simulation paused.`,
      };
    }
  }

  return null;
}
