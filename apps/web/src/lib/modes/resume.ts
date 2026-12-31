import type {
  CapRushDraftState,
  ClassicDraftState,
  HavocCompletionState,
  UniversePhase,
  UniverseState,
} from '@hoop-rush/data-contracts';
import type { ActiveRunCheckpoint } from '@hoop-rush/persistence';
import type { ModeDefinition, ModeResumeEntry, SoloResumeContext } from './types.js';
import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';

const UNIVERSE_PHASE_LABELS: Record<UniversePhase, string> = {
  'regular-season': 'Regular season',
  playoffs: 'Playoffs',
  'lottery-and-draft': 'Draft',
  'options-extensions-fa': 'Offseason',
  'progression-and-retirements': 'Progression',
  'next-season-setup': 'Next season',
};

function franchiseResumeFields(
  state: UniverseState,
  resumeLabel: string,
): Omit<ModeResumeEntry, 'href'> {
  if (state.status === 'completed' || state.status === 'fired') {
    return {
      label: 'View final report',
      progress: state.status === 'fired' ? 'Fired' : 'Run complete',
      completed: true,
    };
  }
  const clockYears = state.header.clockYears;
  const actualSeason = Math.max(1, state.seasonYear - state.header.startedSeasonYear + 1);
  if (state.status === 'continued') {
    return {
      label: resumeLabel,
      progress: `Season ${String(actualSeason)} · Ungraded · ${UNIVERSE_PHASE_LABELS[state.phase]}`,
    };
  }
  const seasonNumber = Math.min(clockYears, actualSeason);
  return {
    label: resumeLabel,
    progress: `Season ${String(seasonNumber)} of ${String(clockYears)} · ${UNIVERSE_PHASE_LABELS[state.phase]}`,
  };
}

export function universeResumeEntry(state: UniverseState | null): ModeResumeEntry | null {
  if (state === null) return null;
  return { href: 'hot-seat/', ...franchiseResumeFields(state, 'Resume hot seat') };
}

export function universeResumeEntry(state: UniverseState | null): ModeResumeEntry | null {
  if (state === null) return null;
  return {
    href: 'franchise-universe/',
    ...franchiseResumeFields(state, `Resume ${FRANCHISE_UNIVERSE_NAME}`),
  };
}

function challengeResumeEntry(checkpoint: ActiveRunCheckpoint | null): ModeResumeEntry | null {
  // Quick Play is mode-agnostic at /classic: classic and sandbox-free runs
  // (checkpoint.mode) both resume into the shared challenge route.
  if (checkpoint === null || checkpoint.status !== 'active') {
    return null;
  }
  return {
    href: 'classic/challenge/',
    label: 'Resume season',
    progress: `Game ${String(checkpoint.gamesPlayed + 1)} · ${String(checkpoint.aggregates.team.wins)}–${String(checkpoint.aggregates.team.losses)}`,
  };
}

export function classicResumeEntry(
  checkpoint: ActiveRunCheckpoint | null,
  draft: ClassicDraftState | null,
): ModeResumeEntry | null {
  const season = challengeResumeEntry(checkpoint);
  if (season !== null) return season;
  if (draft?.status === 'drafting') {
    return {
      href: 'classic/',
      label: 'Resume draft',
      progress: `Round ${String(draft.round)}/5`,
    };
  }
  return null;
}

export function capRushResumeEntry(
  stage: CapRushDraftState['stage'] | null,
): ModeResumeEntry | null {
  if (stage === 'postseason' || stage === 'locked') {
    return {
      href: 'cap-rush/run/',
      label: stage === 'postseason' ? 'Resume postseason' : 'Resume season',
    };
  }
  if (stage === 'completed') {
    return { href: 'cap-rush/result/', label: 'View season report', completed: true };
  }
  if (stage !== null && stage !== 'abandoned') {
    return { href: 'cap-rush/', label: 'Resume draft' };
  }
  return null;
}

export function havocResumeEntry(state: HavocCompletionState | null): ModeResumeEntry | null {
  if (state === 'draft') return { href: 'havoc/', label: 'Resume draft' };
  if (state === 'season') return { href: 'havoc/run/', label: 'Resume season' };
  if (state === 'comparison' || state === 'complete') {
    return {
      href: 'havoc/result/',
      label: state === 'complete' ? 'View season report' : 'Resume season report',
      completed: state === 'complete',
    };
  }
  return null;
}

async function settled<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

export const universeResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> =>
  universeResumeEntry(await context.universeRepository.loadActiveRun());

export const universeResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> =>
  universeResumeEntry(await context.universeRepository.loadActiveRun());

export const classicResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> => {
  const [checkpoint, draftRecord] = await Promise.all([
    settled(context.challengeRepository.loadActiveRunCheckpoint()),
    settled(context.challengeRepository.loadClassicDraft()),
  ]);
  return classicResumeEntry(checkpoint, draftRecord?.draft ?? null);
};

export const capRushResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> =>
  capRushResumeEntry((await context.capRushRepository.loadActiveDraft())?.stage ?? null);

export const havocResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> =>
  havocResumeEntry((await context.havocRepository.loadActiveRun())?.completionState ?? null);

export async function loadHomeResumeEntries(
  modes: readonly ModeDefinition<string>[],
  context: SoloResumeContext,
): Promise<Record<string, ModeResumeEntry>> {
  const candidates = modes.filter((mode) => mode.solo?.loadResume !== undefined);
  const settledEntries = await Promise.allSettled(
    candidates.map((mode) => mode.solo?.loadResume?.(context) ?? Promise.resolve(null)),
  );
  const entries: Record<string, ModeResumeEntry> = {};
  settledEntries.forEach((result, index) => {
    if (result.status !== 'fulfilled' || result.value === null) return;
    const candidate = candidates[index];
    if (candidate === undefined) return;
    entries[candidate.id] = result.value;
  });
  return entries;
}
