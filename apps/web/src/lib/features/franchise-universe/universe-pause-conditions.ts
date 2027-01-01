import type { PlayerId, UniverseState } from '@hoop-rush/data-contracts';
import { universePauseHitBetween, type UniversePauseHit, type UniversePausePolicy } from '@hoop-rush/engine';

/**
 * Simulation pause settings (view preference). Evaluation lives in the
 * engine (`universePauseHitBetween`) so the sim loop can stop mid-chunk
 * and keep ten-game dispatches; this module owns only the settings
 * shape, presets, and persistence.
 *
 * Incoming-offer pauses are deliberately absent here: the automation
 * setting `pauseOnLiveOffer` is the single saved owner (engine batch
 * interruption + controller notice). Presets write that setting too
 * (see `pausePresetLiveOfferValue`), so Fly-through really means no
 * pauses and Balanced/Hero hands-on pause in both engine and client.
 */

export type UniversePauseConditionId =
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
  { id: 'major-injury', label: 'Major injury', description: 'Stop when one of your players goes down for 10+ games.' },
  { id: 'trade-demand', label: 'Player demands a trade', description: 'Stop when a locker-room demand goes public.' },
  { id: 'deadline-approaching', label: 'Deadline approaching', description: 'Stop once, three slots before the trade deadline.' },
  { id: 'player-returns', label: 'Player returns', description: 'Stop when an injured player becomes available again.' },
  { id: 'rival-trade', label: 'Rival trade', description: 'Stop when any AI front office closes a deal.' },
  { id: 'promise-at-risk', label: 'Role promise at risk', description: 'Stop when a promised role starts slipping away.' },
  { id: 'losing-streak', label: 'Five-game losing streak', description: 'Stop when the skid hits five.' },
  {
    id: 'clinch-elimination',
    label: 'Mathematical clinch / elimination',
    description: 'Stop only when the playoffs become guaranteed or impossible.',
  },
  { id: 'watched-available', label: 'Watched player in rumors', description: 'Stop when a watchlist player surfaces in trade talk.' },
  { id: 'milestone', label: 'Career milestone', description: 'Stop when your player crosses a 500-point season mark.' },
];

const PRESET_CONDITIONS: Readonly<Record<string, Partial<Record<UniversePauseConditionId, boolean>>>> = {
  'hands-on': {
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
  { id: 'balanced', label: 'Balanced', description: 'Injuries, demands, promises, and the playoff picture — plus live offers.' },
  { id: 'fly-through', label: 'Fly through', description: 'No pauses — sim until you say stop.' },
];

/** The automation setting value a preset implies (single owner for offer pauses). */
export function pausePresetLiveOfferValue(preset: Exclude<UniversePausePresetId, 'custom'>): boolean {
  return preset !== 'fly-through';
}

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

/** Engine policy for a dispatch, or null when no condition is enabled. */
export function universePausePolicyOf(
  settings: UniversePauseSettings,
  watchedPlayerIds: readonly string[] = [],
): UniversePausePolicy | null {
  if (!Object.values(settings.conditions).some(Boolean)) return null;
  return { conditions: settings.conditions, watchedPlayerIds: watchedPlayerIds as PlayerId[] };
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

export type { UniversePauseHit } from '@hoop-rush/engine';

/** Label lookup over a whole chunk diff (engine evaluator, single owner). */
export function universePauseHitFor(
  before: UniverseState,
  after: UniverseState,
  settings: UniversePauseSettings,
  watchedPlayerIds: ReadonlySet<string> = new Set(),
): UniversePauseHit | null {
  const policy = universePausePolicyOf(settings, [...watchedPlayerIds]);
  if (policy === null) return null;
  return universePauseHitBetween(before, after, policy);
}
