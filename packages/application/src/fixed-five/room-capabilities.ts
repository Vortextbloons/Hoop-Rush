import {
  FIXED_FIVE_MULTIPLAYER_VERSION,
  type FixedFiveRoomSettings,
} from '@hoop-rush/data-contracts';

const DUEL_BROADCAST_VERSIONS: ReadonlySet<string> = new Set([FIXED_FIVE_MULTIPLAYER_VERSION]);

export function isDuelBroadcastRoom(settings: FixedFiveRoomSettings): boolean {
  return (
    settings.mode === 'duel' && DUEL_BROADCAST_VERSIONS.has(settings.versions.multiplayerVersion)
  );
}

export function isShared82BroadcastRoom(settings: FixedFiveRoomSettings): boolean {
  return (
    settings.mode !== 'duel' && DUEL_BROADCAST_VERSIONS.has(settings.versions.multiplayerVersion)
  );
}
