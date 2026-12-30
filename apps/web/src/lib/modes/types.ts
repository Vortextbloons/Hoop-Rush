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
  DexieFullCourtDraftRepository,
  DexieHavocRepository,
  DexieRewriteRepository,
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
/** Destinations a solo mode's home card may resume or deep-link into. */
export type SoloEntryPath =
  | 'rewrite/'
  | 'classic/'
  | 'classic/challenge/'
  | 'sandbox/challenge/'
  | 'cap-rush/'
  | 'cap-rush/run/'
  | 'cap-rush/result/'
  | 'havoc/'
  | 'havoc/run/'
  | 'havoc/result/'
  | 'full-court/';
export type SoloHistoryPath =
  | 'classic/history/'
  | 'sandbox/history/'
  | 'cap-rush/history/'
  | 'havoc/history/'
  | 'full-court/history/';

export interface ModeResumeEntry {
  readonly href: SoloEntryPath;
  readonly label: string;
  readonly progress?: string;
  readonly completed?: boolean;
}

/** Repositories a solo mode's home-resume provider may read. */
export interface SoloResumeContext {
  readonly challengeRepository: DexieChallengeRepository;
  readonly capRushRepository: DexieCapRushRepository;
  readonly havocRepository: DexieHavocRepository;
  readonly fullCourtDraftRepository: DexieFullCourtDraftRepository;
  readonly rewriteRepository: DexieRewriteRepository;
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
    /** Large right-side hero art for Home. Falls back to `artwork` when unset or missing. */
    heroArtwork?: string;
    /** Short orange highlights shown under the Home hero title, bar-separated. */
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
    routeId:
      | '/multiplayer/room/[roomId]'
      | '/draft-duel/room/[roomId]'
      | '/havoc/room/[roomId]'
      | '/cap-rush/room/[roomId]';
    formats: readonly MultiplayerFormatDefinition[];
    load: () => Promise<MultiplayerModeAdapter>;
  };
}
