import { describe, expect, it } from 'bun:test';
import type { ActiveRunCheckpoint } from '@hoop-rush/persistence';
import type { HotSeatState } from '@hoop-rush/data-contracts';
import {
  capRushResumeEntry,
  classicResumeEntry,
  classicResumeLoader,
  havocResumeEntry,
  hotSeatResumeEntry,
  loadHomeResumeEntries,
  myNbaResumeEntry,
} from './resume';
import type { ModeDefinition, SoloResumeContext } from './types';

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
    // Sandbox-free runs share the Classic challenge route.
    expect(classicResumeEntry(checkpoint('sandbox', 4, 1), draft)).toEqual({
      href: 'classic/challenge/',
      label: 'Resume season',
      progress: 'Game 6 · 4–1',
    });
    expect(classicResumeEntry(null, draft)).toEqual({
      href: 'classic/',
      label: 'Resume draft',
      progress: 'Round 3/5',
    });
    expect(classicResumeEntry(null, null)).toBeNull();
  });

  it('maps a Franchise Universe run to the /mynba entry', () => {
    expect(myNbaResumeEntry(null)).toBeNull();
    expect(myNbaResumeEntry(hotSeatState())).toEqual({
      href: 'mynba/',
      label: 'Resume Franchise Universe',
      progress: 'Season 1 of 4 · Regular season',
    });
    expect(myNbaResumeEntry(hotSeatState({ status: 'completed' }))).toEqual({
      href: 'mynba/',
      label: 'View final report',
      progress: 'Run complete',
      completed: true,
    });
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

  it('has no separate sandbox resume destination', () => {
    // Both Quick Play run modes resume through the classic entry helper.
    expect(classicResumeEntry(checkpoint('sandbox', 2, 0), null)?.href).toBe('classic/challenge/');
    expect(classicResumeEntry(checkpoint('classic', 2, 0), null)?.href).toBe('classic/challenge/');
  });

  it('keeps cap-rush and havoc stage destinations', () => {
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
  });

  it('isolates a failing mode loader from the others', async () => {
    const modes: ModeDefinition[] = [
      {
        id: 'havoc',
        label: 'Havoc',
        description: '',
        discovery: {},
        solo: {
          href: '/havoc',
          loadResume: () => Promise.reject(new Error('corrupt havoc save')),
        },
      },
      {
        id: 'classic',
        label: 'Classic',
        description: '',
        discovery: {},
        solo: {
          href: '/classic',
          loadResume: () => Promise.resolve(classicResumeEntry(checkpoint('sandbox', 1, 0), null)),
        },
      },
      {
        id: 'cap-rush',
        label: 'Cap Rush',
        description: '',
        discovery: {},
        solo: { href: '/cap-rush', loadResume: () => Promise.resolve(null) },
      },
    ];
    const context = {} as SoloResumeContext;
    expect(await loadHomeResumeEntries(modes, context)).toEqual({
      classic: {
        href: 'classic/challenge/',
        label: 'Resume season',
        progress: 'Game 2 · 1–0',
      },
    });
  });
});
