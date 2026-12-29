import type { MultiplayerGameKind } from '@hoop-rush/data-contracts';
import { modeCatalog, multiplayerFormats } from '#lib/modes/catalog.js';
import type { MultiplayerModeAdapter } from '#lib/modes/types.js';

export type LobbyView = 'choose' | 'create' | 'join';

export function initialLobbyView(options: {
  hasCode: boolean;
  hasFormat: boolean;
  showChooser: boolean;
}): LobbyView {
  if (options.hasCode) return 'join';
  return options.hasFormat || !options.showChooser ? 'create' : 'choose';
}

export const multiplayerGameKindLabels = Object.fromEntries(
  modeCatalog.flatMap((mode) =>
    mode.multiplayer ? [[mode.multiplayer.gameKind, mode.multiplayer.label]] : [],
  ),
) as Record<MultiplayerGameKind, string>;

interface RoomAdapter {
  gameKind: MultiplayerGameKind;
  adapter: MultiplayerModeAdapter;
}

async function roomAdapters(): Promise<RoomAdapter[]> {
  const seen = new Set<MultiplayerGameKind>();
  const entries: RoomAdapter[] = [];
  for (const format of multiplayerFormats()) {
    const multiplayer = format.mode.multiplayer;
    if (!multiplayer || seen.has(multiplayer.gameKind)) continue;
    seen.add(multiplayer.gameKind);
    entries.push({ gameKind: multiplayer.gameKind, adapter: await multiplayer.load() });
  }
  return entries;
}

function isUnknownCode(error: unknown): boolean {
  return error instanceof Error && error.message.includes('invalid-code');
}

export async function previewMultiplayerRoom(
  code: string,
): Promise<{ gameKind: MultiplayerGameKind; phase: string }> {
  let lastError: unknown = new Error('invalid-code');
  for (const { gameKind, adapter } of await roomAdapters()) {
    try {
      const { phase } = await adapter.previewRoom(code);
      return { gameKind, phase };
    } catch (error) {
      lastError = error;
      if (!isUnknownCode(error)) throw error;
    }
  }
  throw lastError;
}

export async function joinMultiplayerRoom(
  code: string,
): Promise<{ gameKind: MultiplayerGameKind; roomId: string; code: string }> {
  let lastError: unknown = new Error('invalid-code');
  for (const { gameKind, adapter } of await roomAdapters()) {
    try {
      const joined = await adapter.joinRoom(code);
      return { gameKind, ...joined };
    } catch (error) {
      lastError = error;
      if (!isUnknownCode(error)) throw error;
    }
  }
  throw lastError;
}
