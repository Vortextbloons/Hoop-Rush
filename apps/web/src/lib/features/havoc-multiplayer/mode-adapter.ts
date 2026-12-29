import type { Component } from 'svelte';
import { havocSetupSchema } from '@hoop-rush/data-contracts';
import type { MultiplayerModeAdapter, SettingsChoice } from '#lib/modes/types.js';
import { loadHavocMultiplayerVersionLocks } from './havoc-multiplayer-assets';
import { getHavocMultiplayerTransport } from './havoc-multiplayer-transport';
import {
  inviteLinkForHavocMultiplayerCode,
  saveHavocMultiplayerMembership,
  loadLastHavocMultiplayerRoomId,
} from './havoc-multiplayer-identity';
const settingsFields: readonly SettingsChoice[] = [
  {
    key: 'variant',
    label: 'Mode',
    options: [
      { value: 'standard', label: 'Standard', description: 'Open draft board' },
      { value: 'curated', label: 'Curated', description: 'Guaranteed lineup shape' },
    ],
  },
];

export const havocModeAdapter: MultiplayerModeAdapter = {
  defaults: { variant: 'standard' },
  settingsFields,
  loadRoom: () =>
    (
      import('./HavocMultiplayerRoom.svelte') as Promise<{ default: Component<{ roomId: string }> }>
    ).then((module) => module.default),
  loadLastRoomId: loadLastHavocMultiplayerRoomId,
  settingsSchema: havocSetupSchema,
  async startSettings(_format, setup) {
    return {
      gameKind: 'havoc',
      ...havocSetupSchema.parse(setup),
      versions: await loadHavocMultiplayerVersionLocks(),
    };
  },
  async createRoom(settings) {
    if (settings.gameKind !== 'havoc') throw new Error('invalid-settings');
    const created = await getHavocMultiplayerTransport().create({
      variant: settings.variant,
      versions: settings.versions,
    });
    saveHavocMultiplayerMembership(created.membership);
    return { roomId: created.snapshot.roomId, code: created.code };
  },
  async previewRoom(code) {
    const snapshot = await getHavocMultiplayerTransport().preview(code);
    return { phase: snapshot.phase };
  },
  async joinRoom(code) {
    const joined = await getHavocMultiplayerTransport().join(code);
    saveHavocMultiplayerMembership(joined.membership);
    return { roomId: joined.snapshot.roomId, code: joined.snapshot.code };
  },
  async resume(roomId) {
    const { membership } = await getHavocMultiplayerTransport().resume(roomId);
    saveHavocMultiplayerMembership(membership);
  },
  inviteLink: inviteLinkForHavocMultiplayerCode,
  pickTimer: () => '60s picks',
};
