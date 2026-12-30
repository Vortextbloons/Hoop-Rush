import type {
  CapRushDraftState,
  ClassicDraftState,
  FullCourtDraftStage,
  HavocCompletionState,
} from '@hoop-rush/data-contracts';
import type { ActiveRunCheckpoint, RewriteRunSummary } from '@hoop-rush/persistence';
import type { ModeDefinition, ModeResumeEntry, SoloResumeContext } from './types.js';

export function rewriteResumeEntry(summary: RewriteRunSummary | null): ModeResumeEntry | null {
  if (summary === null) return null;
  if (summary.status === 'completed') {
    return {
      href: 'rewrite/',
      label: 'View season report',
      progress: 'Season complete',
      completed: true,
    };
  }
  return {
    href: 'rewrite/',
    label: 'Resume rewrite',
    progress:
      summary.completedRegularSlots >= 82
        ? 'Postseason'
        : `Game ${String(summary.completedRegularSlots + 1)} of 82`,
  };
}

function challengeResumeEntry(
  mode: 'classic' | 'sandbox',
  checkpoint: ActiveRunCheckpoint | null,
): ModeResumeEntry | null {
  if (checkpoint === null || checkpoint.status !== 'active' || checkpoint.mode !== mode) {
    return null;
  }
  return {
    href: mode === 'classic' ? 'classic/challenge/' : 'sandbox/challenge/',
    label: 'Resume season',
    progress: `Game ${String(checkpoint.gamesPlayed + 1)} · ${String(checkpoint.aggregates.team.wins)}–${String(checkpoint.aggregates.team.losses)}`,
  };
}

export function classicResumeEntry(
  checkpoint: ActiveRunCheckpoint | null,
  draft: ClassicDraftState | null,
): ModeResumeEntry | null {
  // A live season checkpoint outranks an in-progress draft, matching the
  // previous home precedence where the checkpoint overwrote the draft entry.
  const season = challengeResumeEntry('classic', checkpoint);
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

export function sandboxResumeEntry(checkpoint: ActiveRunCheckpoint | null): ModeResumeEntry | null {
  return challengeResumeEntry('sandbox', checkpoint);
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

export function fullCourtResumeEntry(stage: FullCourtDraftStage | null): ModeResumeEntry | null {
  if (stage === null) return null;
  return {
    href: 'full-court/',
    label: stage === 'drafting' ? 'Resume draft' : 'Open season',
  };
}

async function settled<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

export const rewriteResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> =>
  rewriteResumeEntry(await context.rewriteRepository.loadActiveSummary());

export const classicResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> => {
  const [checkpoint, draftRecord] = await Promise.all([
    settled(context.challengeRepository.loadActiveRunCheckpoint()),
    settled(context.challengeRepository.loadClassicDraft()),
  ]);
  return classicResumeEntry(checkpoint, draftRecord?.draft ?? null);
};

export const sandboxResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> =>
  sandboxResumeEntry(await context.challengeRepository.loadActiveRunCheckpoint());

export const capRushResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> =>
  capRushResumeEntry((await context.capRushRepository.loadActiveDraft())?.stage ?? null);

export const havocResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> =>
  havocResumeEntry((await context.havocRepository.loadActiveRun())?.completionState ?? null);

export const fullCourtResumeLoader = async (
  context: SoloResumeContext,
): Promise<ModeResumeEntry | null> => {
  const runId = await context.fullCourtDraftRepository.loadActiveRunId();
  if (runId === null) return null;
  const run = await context.fullCourtDraftRepository.load(runId);
  return fullCourtResumeEntry(run?.stage ?? null);
};

/**
 * Loads every home mode's compact resume entry, isolating failures per mode:
 * a corrupt or unavailable save for one mode never hides another mode's entry
 * or the recent-completed list the home page loads alongside this.
 */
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
