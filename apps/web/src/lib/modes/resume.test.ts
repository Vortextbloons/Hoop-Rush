import { describe, expect, it } from 'bun:test';
import type { ActiveRunCheckpoint, RewriteRunSummary } from '@hoop-rush/persistence';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import {
  capRushResumeEntry,
  classicResumeEntry,
  classicResumeLoader,
  fullCourtResumeEntry,
  havocResumeEntry,
  hotSeatResumeEntry,
  loadHomeResumeEntries,
  rewriteResumeEntry,
  sandboxResumeEntry,
} from './resume';
import type { ModeDefinition, SoloResumeContext } from './types';

function rewriteSummary(overrides: Partial<RewriteRunSummary> = {}): RewriteRunSummary {
  return {
    runId: 'rewrite-1',
    scenarioId: '1995-96-bulls',
    status: 'active',
    createdAtIso: '2026-01-01T00:00:00.000Z',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    completedAtIso: null,
    completedRegularSlots: 0,
    systemId: 'triangle',
    userTeamId: 'chi',
    regularWins: 0,
    regularLosses: 0,
    playoffFinish: null,
    champion: false,
    grade: null,
    directiveMet: null,
    revisionist: null,
    ...overrides,
  };
}

function hotSeatState(overrides: Record<string, unknown> = {}): HotSeatState {
  return {
    status: 'active',
    seasonYear: 2012,
    seasonKey: '2012-13',
    phase: 'regular-season',
    header: { clockYears: 4, startedSeasonYear: 2012 },
    ...overrides,
  } as unknown as HotSeatState;
}

function checkpoint(
  mode: 'classic' | 'sandbox',
  wins: number,
  losses: number,
): ActiveRunCheckpoint {
  return {
    status: 'active',
    mode,
    gamesPlayed: wins + losses,
    aggregates: { team: { wins, losses } },
  } as unknown as ActiveRunCheckpoint;
}

describe('home resume entries', () => {
  it('maps a rewrite summary to the existing destinations', () => {
    expect(rewriteResumeEntry(null)).toBeNull();
    expect(rewriteResumeEntry(rewriteSummary())).toEqual({
      href: 'rewrite/',
      label: 'Resume rewrite',
      progress: 'Game 1 of 82',
    });
    expect(rewriteResumeEntry(rewriteSummary({ completedRegularSlots: 82 }))).toMatchObject({
      label: 'Resume rewrite',
      progress: 'Postseason',
    });
    expect(rewriteResumeEntry(rewriteSummary({ status: 'completed' }))).toEqual({
      href: 'rewrite/',
      label: 'View season report',
      progress: 'Season complete',
      completed: true,
    });
  });

  it('maps a hot seat run to season and phase progress', () => {
    expect(hotSeatResumeEntry(null)).toBeNull();
    expect(hotSeatResumeEntry(hotSeatState())).toEqual({
      href: 'hot-seat/',
      label: 'Resume hot seat',
      progress: 'Season 1 of 4 · Regular season',
    });
    expect(
      hotSeatResumeEntry(
        hotSeatState({ seasonYear: 2015, seasonKey: '2015-16', phase: 'lottery-and-draft' }),
      ),
    ).toMatchObject({ progress: 'Season 4 of 4 · Draft' });
    expect(hotSeatResumeEntry(hotSeatState({ status: 'completed' }))).toEqual({
      href: 'hot-seat/',
      label: 'View final report',
      progress: 'Run complete',
      completed: true,
    });
    expect(hotSeatResumeEntry(hotSeatState({ status: 'fired' }))).toMatchObject({
      label: 'View final report',
      progress: 'Fired',
      completed: true,
    });
    expect(hotSeatResumeEntry(hotSeatState({ status: 'continued', seasonYear: 2016 }))).toEqual({
      href: 'hot-seat/',
      label: 'Resume hot seat',
      progress: 'Season 5 · Ungraded · Regular season',
    });
    expect(
      hotSeatResumeEntry(hotSeatState({ status: 'continued', seasonYear: 2014 }))?.progress,
    ).toBe('Season 3 · Ungraded · Regular season');
  });

  it('keeps classic checkpoint priority over a drafting state', () => {
    const draft = { status: 'drafting', round: 3 } as unknown as Parameters<
      typeof classicResumeEntry
    >[1];
    expect(classicResumeEntry(checkpoint('classic', 4, 1), draft)).toEqual({
      href: 'classic/challenge/',
      label: 'Resume season',
      progress: 'Game 6 · 4–1',
    });
    expect(classicResumeEntry(checkpoint('sandbox', 4, 1), draft)).toEqual({
      href: 'classic/',
      label: 'Resume draft',
      progress: 'Round 3/5',
    });
    expect(classicResumeEntry(null, null)).toBeNull();
  });

  it('isolates classic draft and checkpoint failures from each other', async () => {
    const draftFails = {
      challengeRepository: {
        loadActiveRunCheckpoint: () => Promise.resolve(checkpoint('classic', 4, 1)),
        loadClassicDraft: () => Promise.reject(new Error('corrupt classic draft')),
      },
    } as unknown as SoloResumeContext;
    expect(await classicResumeLoader(draftFails)).toEqual({
      href: 'classic/challenge/',
      label: 'Resume season',
      progress: 'Game 6 · 4–1',
    });

    const checkpointFails = {
      challengeRepository: {
        loadActiveRunCheckpoint: () => Promise.reject(new Error('corrupt checkpoint')),
        loadClassicDraft: () => Promise.resolve({ draft: { status: 'drafting', round: 3 } }),
      },
    } as unknown as SoloResumeContext;
    expect(await classicResumeLoader(checkpointFails)).toEqual({
      href: 'classic/',
      label: 'Resume draft',
      progress: 'Round 3/5',
    });
  });

  it('resumes sandbox only from its own checkpoint', () => {
    expect(sandboxResumeEntry(checkpoint('sandbox', 2, 0))?.href).toBe('sandbox/challenge/');
    expect(sandboxResumeEntry(checkpoint('classic', 2, 0))).toBeNull();
  });

  it('keeps cap-rush, havoc, and full-court stage destinations', () => {
    expect(capRushResumeEntry('postseason')).toEqual({
      href: 'cap-rush/run/',
      label: 'Resume postseason',
    });
    expect(capRushResumeEntry('completed')).toEqual({
      href: 'cap-rush/result/',
      label: 'View season report',
      completed: true,
    });
    expect(capRushResumeEntry('abandoned')).toBeNull();
    expect(havocResumeEntry('season')).toEqual({
      href: 'havoc/run/',
      label: 'Resume season',
    });
    expect(havocResumeEntry('complete')?.label).toBe('View season report');
    expect(fullCourtResumeEntry('drafting')).toEqual({
      href: 'full-court/',
      label: 'Resume draft',
    });
    expect(fullCourtResumeEntry(null)).toBeNull();
  });

  it('isolates a failing mode loader from the others', async () => {
    const modes: ModeDefinition[] = [
      {
        id: 'rewrite',
        label: 'Rewrite',
        description: '',
        discovery: {},
        solo: {
          href: '/rewrite',
          loadResume: () => Promise.reject(new Error('corrupt rewrite save')),
        },
      },
      {
        id: 'sandbox',
        label: 'Sandbox',
        description: '',
        discovery: {},
        solo: {
          href: '/sandbox',
          loadResume: () => Promise.resolve(sandboxResumeEntry(checkpoint('sandbox', 1, 0))),
        },
      },
      {
        id: 'full-court',
        label: 'Full Court',
        description: '',
        discovery: {},
        solo: { href: '/full-court', loadResume: () => Promise.resolve(null) },
      },
    ];
    const context = {} as SoloResumeContext;
    expect(await loadHomeResumeEntries(modes, context)).toEqual({
      sandbox: {
        href: 'sandbox/challenge/',
        label: 'Resume season',
        progress: 'Game 2 · 1–0',
      },
    });
  });
});
