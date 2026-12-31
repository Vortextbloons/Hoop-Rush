import type { Component } from 'svelte';
import type { RouteId } from '$app/types';
import type { z } from 'zod';
import type {
  ModeId,
  MultiplayerFormatId,
  MultiplayerGameKind,
  MultiplayerMatchSettings,
  MultiplayerSetup,
} from '@hoop-rush/data-contracts';
import type {
  DexieCapRushRepository,
  DexieChallengeRepository,
  DexieHavocRepository,
  DexieUniverseRepository,
} from '@hoop-rush/persistence';

export interface SettingsChoice {
  key: string;
  label: string;
  options: readonly { value: string; label: string; description?: string }[];
}
export interface SettingsProps {
  value: MultiplayerSetup;
  onchange: (value: MultiplayerSetup) => void;
  disabled?: boolean;
}
export interface MultiplayerModeAdapter {
  defaults: MultiplayerSetup;
  settingsFields: readonly SettingsChoice[];
  loadRoom: () => Promise<Component<{ roomId: string }>>;
  loadLastRoomId: () => string | null;
  settingsSchema: z.ZodType<MultiplayerSetup>;
  startSettings: (
    format: MultiplayerFormatId,
    settings: MultiplayerSetup,
  ) => Promise<MultiplayerMatchSettings>;
  createRoom: (settings: MultiplayerMatchSettings) => Promise<{ roomId: string; code: string }>;
  previewRoom: (code: string) => Promise<{ phase: string }>;
  joinRoom: (code: string) => Promise<{ roomId: string; code: string }>;
  resume: (roomId: string) => Promise<void>;
  inviteLink: (code: string) => string;
  pickTimer: (settings: MultiplayerSetup, format: MultiplayerFormatId) => string;
}
export type SoloEntryPath =
  | 'franchise-universe/'
  | 'classic/'
  | 'classic/challenge/'
  | 'cap-rush/'
  | 'cap-rush/run/'
  | 'cap-rush/result/'
  | 'havoc/'
  | 'havoc/run/'
  | 'havoc/result/'
  | 'hot-seat/';
export type SoloHistoryPath = 'classic/history/' | 'cap-rush/history/' | 'havoc/history/';

export interface ModeResumeEntry {
  readonly href: SoloEntryPath;
  readonly label: string;
  readonly progress?: string;
  readonly completed?: boolean;
}

export interface SoloResumeContext {
  readonly challengeRepository: DexieChallengeRepository;
  readonly capRushRepository: DexieCapRushRepository;
  readonly havocRepository: DexieHavocRepository;
  readonly universeRepository: DexieUniverseRepository;
}

export type SoloResumeLoader = (context: SoloResumeContext) => Promise<ModeResumeEntry | null>;

export interface MultiplayerFormatDefinition {
  id: MultiplayerFormatId;
  order: number;
  name: string;
  category: string;
  image: string | ((settings: MultiplayerSetup) => string);
  description: string;
  format: string;
  icon: Component<{ size?: number; 'aria-hidden'?: 'true' | 'false' | boolean }>;
}
export interface ModeDefinition<TId extends string = ModeId> {
  id: TId;
  label: string;
  description: string;
  discovery: {
    homeOrder?: number;
    navigationOrder?: number;
    cta?: string;
    artwork?: string;
    heroArtwork?: string;
    highlights?: readonly string[];
    accent?: boolean;
  };
  solo?: {
    href: Exclude<RouteId, `${string}[${string}`>;
    warmPlayersIndex?: boolean;
    history?: { href: SoloHistoryPath; label?: string };
    loadResume?: SoloResumeLoader;
  };
  multiplayer?: {
    gameKind: MultiplayerGameKind;
    label: string;
    routeId: '/multiplayer/room/[roomId]' | '/havoc/room/[roomId]' | '/cap-rush/room/[roomId]';
    formats: readonly MultiplayerFormatDefinition[];
    load: () => Promise<MultiplayerModeAdapter>;
  };
}
