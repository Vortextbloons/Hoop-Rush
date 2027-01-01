import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resumeStateAfterDispatch, resumeStateWhenPaused, type SimResumeState } from './universe-sim-resume.ts';

function stateAt(completedRegularSlots: number, phase: string) {
  return { phase, season: { completedRegularSlots } } as Parameters<typeof resumeStateAfterDispatch>[1];
}

describe('sim resume lifecycle', () => {
  test('a pause before the target remembers it; reaching the target does not', () => {
    expect(resumeStateWhenPaused(20, 12)).toEqual({ targetSlot: 20 });
    expect(resumeStateWhenPaused(20, 20)).toEqual({ targetSlot: null });
  });

  test('trade responses (non-advancing dispatches) preserve the resume target', () => {
    const paused: SimResumeState = { targetSlot: 20 };
    // Accepting / declining / countering an offer dispatches a command
    // whose resulting state still sits before the target slot.
    expect(resumeStateAfterDispatch(paused, stateAt(12, 'regular-season'))).toEqual({ targetSlot: 20 });
    expect(resumeStateAfterDispatch(paused, stateAt(19, 'regular-season'))).toEqual({ targetSlot: 20 });
  });

  test('reaching the target or leaving the regular season clears it', () => {
    const paused: SimResumeState = { targetSlot: 20 };
    expect(resumeStateAfterDispatch(paused, stateAt(20, 'regular-season'))).toEqual({ targetSlot: null });
    expect(resumeStateAfterDispatch(paused, stateAt(21, 'playoffs'))).toEqual({ targetSlot: null });
    expect(resumeStateAfterDispatch({ targetSlot: null }, stateAt(5, 'regular-season'))).toEqual({ targetSlot: null });
  });

  test('notice methods never touch resume state (separation invariant)', () => {
    const source = readFileSync(join(import.meta.dir, 'universe-controller.svelte.ts'), 'utf8');
    const clearNoticeBody = source.slice(source.indexOf('clearNotice(): void {'), source.indexOf('resumePendingSim'));
    const showNoticeBody = source.slice(source.indexOf('private showNotice('), source.indexOf('private armNoticeTimer'));
    expect(clearNoticeBody).not.toContain('pendingResumeTargetSlot');
    expect(showNoticeBody).not.toContain('pendingResumeTargetSlot');
  });
});
