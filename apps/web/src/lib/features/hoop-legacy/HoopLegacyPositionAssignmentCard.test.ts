import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import HoopLegacyPositionAssignmentCard from './HoopLegacyPositionAssignmentCard.svelte';
import type { HoopLegacyPositionAssignmentView } from './hoop-legacy-view.js';

const AHEAD = [
  {
    playerId: 'p-1',
    displayName: 'Injured Guard',
    overall: 78,
    minutesLabel: '26 min / game',
    available: false,
  },
  {
    playerId: 'p-2',
    displayName: 'Backup Guard',
    overall: 71,
    minutesLabel: '14 min / game',
    available: true,
  },
];

const OPTIONS: HoopLegacyPositionAssignmentView['options'] = [
  {
    response: 'accept-minutes',
    label: 'Accept the minutes',
    summary: 'Cover SG and take the 28 minutes the staff is offering.',
    tradeOff: 'You leave your preferred PG role; the staff will judge ball security.',
    roleLabel: 'Starter',
    minutesLabel: '28 min / game',
    positionLabel: 'Cover SG',
  },
  {
    response: 'request-other-role',
    label: 'Ask for a different role',
    summary: 'Ask to stay at PG with a real role.',
    tradeOff: 'The staff can use you at PG, but the SG minutes go elsewhere.',
    roleLabel: 'Rotation',
    minutesLabel: '24 min / game',
    positionLabel: 'Keep PG',
  },
  {
    response: 'prefer-position',
    label: 'Stay at PG',
    summary: 'Stay at PG and let the staff cover SG.',
    tradeOff: 'You keep your preferred spot, but the SG minutes go to someone else.',
    roleLabel: 'Bench',
    minutesLabel: '19 min / game',
    positionLabel: 'Keep PG',
  },
];

function baseView(
  overrides: Partial<HoopLegacyPositionAssignmentView> = {},
): HoopLegacyPositionAssignmentView {
  return {
    status: 'pending',
    headline: 'Your coach needs Shooting guard cover',
    needLabel: 'Injury cover',
    reasonLabel: 'Injured Guard is out at SG; the staff needs a guard to cover the rotation.',
    preferredPositionLabel: 'Point guard',
    assignedPositionLabel: 'Shooting guard',
    tradeOffLabel: 'Covering SG means leaving your preferred PG role while Injured Guard is out.',
    ahead: AHEAD,
    options: OPTIONS,
    selectedResponse: null,
    coachResponseLabel: null,
    windowLabel: 'Starts with this game · 3 controlled games',
    savedNote: 'Saving a reply keeps this stop open. Watch and Simulate still work.',
    canRespond: true,
    busy: false,
    error: null,
    ...overrides,
  };
}

function renderCard(view: HoopLegacyPositionAssignmentView): string {
  return render(HoopLegacyPositionAssignmentCard, {
    props: { view, onRespond: () => undefined },
  }).body;
}

describe('HoopLegacyPositionAssignmentCard', () => {
  test('shows the need, preferred versus assigned job, all three replies, and named depth', () => {
    const body = renderCard(baseView());

    expect(body).toContain('Injury cover');
    expect(body).toContain('Your coach needs Shooting guard cover');
    expect(body).toContain('Injured Guard is out at SG');
    expect(body).toContain('Your preferred spot');
    expect(body).toContain('Staff wants you at');
    expect(body).toContain('>Point guard<');
    expect(body).toContain('>Shooting guard<');
    expect(body).toContain('Who is ahead at Shooting guard');
    expect(body).toContain('Injured Guard');
    expect(body).toContain('Backup Guard');
    expect(body).toContain('Accept the minutes');
    expect(body).toContain('Ask for a different role');
    expect(body).toContain('Stay at PG');
    expect(body).toContain('Cover SG · Starter · 28 min / game');
    expect(body).toContain('Starts with this game · 3 controlled games');
  });

  test('shows the saved coach reply and remaining window without reply buttons', () => {
    const body = renderCard(
      baseView({
        status: 'resolved',
        headline: 'Saved reply · SG cover',
        options: [],
        selectedResponse: 'accept-minutes',
        coachResponseLabel: 'You start at SG next game. Injured Guard is out at SG.',
        windowLabel: '2 of 3 controlled games left',
        savedNote: 'Saved with the league. Reloading returns to the same reply.',
        canRespond: false,
      }),
    );

    expect(body).toContain("Coach's reply");
    expect(body).toContain('You start at SG next game.');
    expect(body).toContain('2 of 3 controlled games left');
    expect(body).not.toContain('How do you answer?');
    expect(body).not.toContain('Accept the minutes');
  });

  test('an expired window leaves no stale action', () => {
    const body = renderCard(
      baseView({
        status: 'expired',
        headline: 'The SG window is over',
        options: [],
        coachResponseLabel: 'You kept the PG role for this stretch.',
        windowLabel: 'Window closed',
        savedNote: 'No reply is needed for an earlier window.',
        canRespond: false,
      }),
    );

    expect(body).toContain('The SG window is over');
    expect(body).toContain('Window closed');
    expect(body).not.toContain('How do you answer?');
    expect(body).not.toContain('Accept the minutes');
  });
});
