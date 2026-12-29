import { describe, expect, test } from 'bun:test';
import { render } from 'svelte/server';
import RoomSeatList from './RoomSeatList.svelte';
import RoomManageActions from './RoomManageActions.svelte';
import RoomGateState from './RoomGateState.svelte';
import RoomNotices from './RoomNotices.svelte';

const LONG_NAME = 'Alexandria Featherstonehaugh-Willington III Junior';
const UNSPACED_NAME = 'BartholomewAlexanderMaximilianTheodorosConstantinopoulos';

async function sourceOf(relativePath: string): Promise<string> {
  return Bun.file(new URL(relativePath, import.meta.url)).text();
}

describe('RoomSeatList long names', () => {
  test('keeps full long and unbroken names in text and title while showing ready state', () => {
    const { body } = render(RoomSeatList, {
      props: {
        members: [
          { participantId: 'p1', displayName: LONG_NAME, online: true, ready: true },
          { participantId: 'p2', displayName: UNSPACED_NAME, online: true, ready: false },
        ],
        localParticipantId: 'p1',
        showReady: true,
      },
    });
    expect(body).toContain(LONG_NAME);
    expect(body).toContain(UNSPACED_NAME);
    expect(body).toContain(`title="${LONG_NAME}"`);
    expect(body).toContain(`title="${UNSPACED_NAME}"`);
    expect(body).toContain('seat-name');
    expect(body).toContain('Ready');
    expect(body).toContain('Not ready');
  });

  test('constrains the track and truncates the name instead of stretching the card', async () => {
    const source = await sourceOf('./RoomSeatList.svelte');
    expect(source).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(source).toMatch(/\.seat-name[^}]*min-width:\s*0/s);
    expect(source).toMatch(/\.seat-name[^}]*text-overflow:\s*ellipsis/s);
    expect(source).toMatch(/\.seat-meta[^}]*flex-shrink:\s*0/s);
  });
});

describe('Cap Rush lobby seats', () => {
  test('uses minmax(0,1fr) tracks, min-w-0 cards and a full-name title', async () => {
    const source = await sourceOf('../cap-rush-multiplayer/CapRushMultiplayerRoom.svelte');
    expect(source).toContain('grid-cols-[minmax(0,1fr)]');
    expect(source).toContain('min-w-0 rounded-xl border');
    expect(source).toContain('title={seatName}');
    expect(source).toContain('shrink-0');
  });
});

describe('mobile touch targets', () => {
  test('RoomManageActions renders both actions', () => {
    const { body } = render(RoomManageActions, {
      props: { showRemove: true, onleave: () => {} },
    });
    expect(body).toContain('Remove opponent');
    expect(body).toContain('Leave room');
  });

  test('manage actions, room nav and shell copy actions reach 44px on mobile', async () => {
    const manage = await sourceOf('./RoomManageActions.svelte');
    expect(manage).toMatch(/min-height:\s*44px/);
    const nav = await sourceOf('./RoomNav.svelte');
    expect(nav).toMatch(/min-height:\s*44px/);
    const shell = await sourceOf('./RoomShell.svelte');
    expect(shell).toContain('min-h-11 md:min-h-9');
    expect(shell).toContain('Copy code');
  });
});

describe('shared room gates, notices and leave footer', () => {
  test('RoomGateState renders the error with retry and back actions', () => {
    const { body } = render(RoomGateState, {
      props: {
        eyebrow: 'Draft Duel room',
        title: 'Couldn’t open this room',
        error: 'Room not found.',
        onretry: () => {},
        backHref: '/draft-duel/',
        backLabel: 'Back to Draft Duel',
      },
    });
    expect(body).toContain('Room not found.');
    expect(body).toContain('Try again');
    expect(body).toContain('Back to Draft Duel');
    expect(body).toContain('href="/draft-duel/"');
  });

  test('RoomGateState loading gate and back-only terminal gate stay link-only', () => {
    const loading = render(RoomGateState, {
      props: { eyebrow: 'Havoc room', title: 'Opening your room', loading: true },
    }).body;
    expect(loading).toContain('Opening your room');
    expect(loading).not.toContain('Try again');
    const terminal = render(RoomGateState, {
      props: {
        eyebrow: 'Fixed Five room',
        title: 'Room expired',
        backHref: '/multiplayer/',
        backLabel: 'Choose a match',
      },
    }).body;
    expect(terminal).toContain('Choose a match');
    expect(terminal).not.toContain('Try again');
  });

  test('RoomNotices renders the simulation error with its retry, and hides it when absent', () => {
    const withError = render(RoomNotices, {
      props: { error: 'Sim failed.', onretry: () => {} },
    }).body;
    expect(withError).toContain('Sim failed.');
    expect(withError).toContain('Retry simulation');
    expect(render(RoomNotices, { props: {} }).body).not.toContain('Retry simulation');
  });

  test('RoomManageActions footer mode renders the bordered leave button, busy-aware', () => {
    const idle = render(RoomManageActions, {
      props: { footer: true, busy: false, onleave: () => {} },
    }).body;
    expect(idle).toContain('Leave room');
    expect(idle).toContain('border-line-soft');
    const busy = render(RoomManageActions, {
      props: { footer: true, busy: true, onleave: () => {} },
    }).body;
    expect(busy).toContain('Leaving…');
    expect(busy).toContain('disabled');
  });
});

describe('join code paste cleaning', () => {
  test('paste is cleaned like typing without maxlength pre-truncating mixed input', async () => {
    const source = await sourceOf('./MultiplayerLobby.svelte');
    expect(source).not.toContain('maxlength={4}');
    expect(source).toContain('onpaste={handleCodePaste}');
    // cleanCode (typing) and handleCodePaste (paste) share digit-only, 4-char logic.
    expect(source.split(`.replace(/\\D/g, '').slice(0, 4)`).length - 1).toBeGreaterThanOrEqual(2);
    // 4-digit validation still gates preview/join.
    expect(source).toContain('code.length !== 4');
    expect(source).toContain('code.length === 4');
  });
});
