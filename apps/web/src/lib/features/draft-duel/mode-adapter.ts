import type { Component } from 'svelte';
import { draftDuelSetupSchema } from '@hoop-rush/data-contracts';
import type { MultiplayerModeAdapter } from '#lib/modes/types.js';
import { createDraftDuelSession } from './draft-duel-session';
import { getDraftDuelTransport } from './draft-duel-transport';
import {
  inviteLinkForDraftDuelCode,
  loadLastDraftDuelRoomId,
  saveDraftDuelMembership,
} from './draft-duel-identity';
import { knowledgeField } from '#lib/modes/settings-fields.js';
import type { SettingsChoice } from '#lib/modes/types.js';

const settingsFields: readonly SettingsChoice[] = [
  {
    key: 'fairness',
    label: 'Fairness',
    options: [
      { value: 'fair', label: 'Fair', description: 'Shared strength bands' },
      { value: 'unfair', label: 'Unfair', description: 'Equal player odds' },
    ],
  },
  knowledgeField,
];

async function loadVersions() {
  const session = createDraftDuelSession();
  try {
    return await session.roomVersions();
  } finally {
    session.dispose();
  }
}
export const draftDuelModeAdapter: MultiplayerModeAdapter = {
  defaults: { fairness: 'fair', variant: 'ratings' },
  settingsFields,
  loadRoom: () =>
    (import('./DraftDuelRoom.svelte') as Promise<{ default: Component<{ roomId: string }> }>).then(
      (module) => module.default,
    ),
  loadLastRoomId: loadLastDraftDuelRoomId,
  settingsSchema: draftDuelSetupSchema,
  async startSettings(_format, setup) {
    const settings = draftDuelSetupSchema.parse(setup);
    return { gameKind: 'draft-duel', ...settings, versions: await loadVersions() };
  },
  async createRoom(settings) {
    if (settings.gameKind !== 'draft-duel') throw new Error('invalid-settings');
    const created = await getDraftDuelTransport().create({
      fairness: settings.fairness,
      presentation: settings.variant,
      versions: settings.versions,
    });
    saveDraftDuelMembership(created.membership);
    return { roomId: created.snapshot.roomId, code: created.code };
  },
  async previewRoom(code) {
    const snapshot = await getDraftDuelTransport().preview(code);
    return { phase: snapshot.phase };
  },
  async joinRoom(code) {
    const joined = await getDraftDuelTransport().join(code);
    saveDraftDuelMembership(joined.membership);
    return { roomId: joined.snapshot.roomId, code: joined.snapshot.code ?? joined.membership.code };
  },
  async resume(roomId) {
    const { membership } = await getDraftDuelTransport().resume(roomId);
    saveDraftDuelMembership(membership);
  },
  inviteLink: inviteLinkForDraftDuelCode,
  pickTimer: () => '60s picks',
};
