import type { Component } from 'svelte';
import { capRushMultiplayerSetupSchema } from '@hoop-rush/data-contracts';
import type { MultiplayerModeAdapter, SettingsChoice } from '#lib/modes/types.js';
import { multiplayerInviteLink } from '../multiplayer/invite-link.js';
import { loadCapRushMultiplayerVersionLocks } from './cap-rush-multiplayer-assets.js';
import { getCapRushMultiplayerTransport } from './cap-rush-multiplayer-transport.js';
const LAST_ROOM_KEY = 'hoop-rush:cap-rush-multiplayer:last-room';

function rememberRoom(roomId: string): void {
  try {
    localStorage.setItem(LAST_ROOM_KEY, roomId);
  } catch {
    // The last-room shortcut is optional. Joining by code still works.
  }
}

const settingsFields: readonly SettingsChoice[] = [
  {
    key: 'variant',
    label: 'Variant',
    options: [
      { value: 'clash', label: 'Normal', description: 'No paid spins' },
      {
        value: 'roulette',
        label: 'Mutation',
        description: 'Unlocks the spin window after recruitment',
      },
    ],
  },
];

export const capRushMultiplayerModeAdapter: MultiplayerModeAdapter = {
  defaults: { variant: 'clash' },
  settingsFields,
  loadRoom: () =>
    (
      import('./CapRushMultiplayerRoom.svelte') as Promise<{
        default: Component<{ roomId: string }>;
      }>
    ).then((module) => module.default),
  loadLastRoomId: () => {
    try {
      return localStorage.getItem(LAST_ROOM_KEY);
    } catch {
      return null;
    }
  },
  settingsSchema: capRushMultiplayerSetupSchema,
  async startSettings(_format, setup) {
    const parsed = capRushMultiplayerSetupSchema.parse(setup);
    return {
      gameKind: 'cap-rush',
      variant: parsed.variant,
      versions: await loadCapRushMultiplayerVersionLocks(),
    };
  },
  async createRoom(settings) {
    if (settings.gameKind !== 'cap-rush') throw new Error('invalid-settings');
    const transport = getCapRushMultiplayerTransport();
    const membership = await transport.create({ variant: settings.variant });
    rememberRoom(membership.roomId);
    return { roomId: membership.roomId, code: membership.code };
  },
  async previewRoom(code) {
    const snapshot = await getCapRushMultiplayerTransport().preview(code);
    return { phase: snapshot.phase };
  },
  async joinRoom(code) {
    const membership = await getCapRushMultiplayerTransport().join(code);
    rememberRoom(membership.roomId);
    return { roomId: membership.roomId, code: membership.code };
  },
  async resume(roomId) {
    await getCapRushMultiplayerTransport().resume(roomId);
    rememberRoom(roomId);
  },
  inviteLink: multiplayerInviteLink,
  pickTimer: () => '60s picks',
};
