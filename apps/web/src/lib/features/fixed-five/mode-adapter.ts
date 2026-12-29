import type { Component } from 'svelte';
import {
  CLASSIC_ROLL_VERSION,
  FIXED_FIVE_AUTOPICK_VERSION,
  FIXED_FIVE_MULTIPLAYER_VERSION,
  POSITION_NORMALIZATION_VERSION,
  RATINGS_VERSION,
  defaultFixedFiveVersionLocks,
  fixedFiveSetupSchema,
  fixedFiveTimeoutMsForMode,
  type FixedFiveRoomMode,
  type MultiplayerFormatId,
  type MultiplayerSetup,
} from '@hoop-rush/data-contracts';
import { ENGINE_VERSION } from '@hoop-rush/engine';
import { loadRunPreamble } from '#lib/run-preamble.js';
import type { MultiplayerModeAdapter, SettingsChoice } from '#lib/modes/types.js';
import { knowledgeField } from '#lib/modes/settings-fields.js';
import { loadLastFixedFiveRoomId, saveFixedFiveMembership } from './fixed-five-identity';
import { getFixedFiveTransport } from './fixed-five-transport';
import { FixedFiveRoomController } from './fixed-five-room-controller.svelte';
import { multiplayerInviteLink } from '../multiplayer/invite-link';

const settingsFields: readonly SettingsChoice[] = [
  {
    key: 'sourceMode',
    label: 'Draft source',
    options: [
      { value: 'classic', label: 'Classic', description: 'Roll Draft' },
      { value: 'sandbox', label: 'Sandbox', description: 'Snake Draft' },
    ],
  },
  knowledgeField,
];

async function loadVersions() {
  const { manifest, profile, bracket } = await loadRunPreamble();
  return defaultFixedFiveVersionLocks({
    dataVersion: manifest.dataVersion,
    ratingVersion: RATINGS_VERSION,
    positionNormalizationVersion: POSITION_NORMALIZATION_VERSION,
    engineVersion: ENGINE_VERSION,
    bracketVersion: bracket.bracketVersion,
    scheduleVersion: bracket.scheduleVersion,
    classicRollVersion: CLASSIC_ROLL_VERSION,
    profileVersion: profile.profileVersion,
    multiplayerVersion: FIXED_FIVE_MULTIPLAYER_VERSION,
    autopickVersion: FIXED_FIVE_AUTOPICK_VERSION,
  });
}

function roomMode(format: MultiplayerFormatId, settings: MultiplayerSetup): FixedFiveRoomMode {
  return format === 'duel'
    ? 'duel'
    : settings.sourceMode === 'sandbox'
      ? 'sandbox-shared-82'
      : 'classic-shared-82';
}

export const fixedFiveModeAdapter: MultiplayerModeAdapter = {
  defaults: { sourceMode: 'classic', variant: 'ratings' },
  settingsFields,
  loadRoom: () =>
    (import('./FixedFiveRoom.svelte') as Promise<{ default: Component<{ roomId: string }> }>).then(
      (module) => module.default,
    ),
  loadLastRoomId: loadLastFixedFiveRoomId,
  settingsSchema: fixedFiveSetupSchema,
  loadVersions,
  async startSettings(format, setup) {
    const settings = fixedFiveSetupSchema.parse(setup);
    return {
      gameKind: 'fixed-five',
      ...settings,
      mode: roomMode(format, settings),
      versions: await loadVersions(),
    };
  },
  async resume(roomId) {
    const { membership } = await getFixedFiveTransport().resume(roomId);
    saveFixedFiveMembership(membership);
  },
  inviteLink: multiplayerInviteLink,
  createRoomSession: (roomId) => new FixedFiveRoomController({ roomId }),
  pickTimer: (settings, format) => {
    const timeoutMs = fixedFiveTimeoutMsForMode(roomMode(format, settings));
    return timeoutMs % 60_000 === 0
      ? `${String(timeoutMs / 60_000)}m picks`
      : `${String(timeoutMs / 1000)}s picks`;
  },
};
