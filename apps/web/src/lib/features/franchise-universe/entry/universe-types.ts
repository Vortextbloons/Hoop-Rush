/**
 * MyNBA setup surface for the entry shell and variant setup components.
 *
 * There's exactly one definition of each contract — this module re-exports
 * the real ones instead of shadowing them:
 * - `UniverseSetup` / `UniverseSetupKind` come from `@hoop-rush/data-contracts`
 *   (validated by `universeSetupSchema`, branded ids).
 * - Slot/season/player/scenario summaries come from
 *   `@hoop-rush/application/franchise-universe`.
 * - The controller surface is a `Pick` of the real `UniverseController`.
 *
 * Setup components only gather a `UniverseSetup` and hand it back via
 * `onstart`; the entry shell owns the save-name field, busy/error handling,
 * schema validation, and the `startUniverse(setup, name)` call.
 */
import type { UniverseController } from '../universe-controller.svelte.js';
import type { UniverseSetup } from '@hoop-rush/data-contracts';

export interface UniverseSetupTeam {
  readonly teamId: string;
  readonly name: string;
  readonly seasonKey: string;
}

export type {
  UniverseFranchiseSetup,
  UniverseFantasyDraftSetup,
  UniverseUniverseSetup,
  UniverseSetup,
  UniverseSetupKind,
} from '@hoop-rush/data-contracts';

export type {
  UniverseDraftPlayer,
  UniverseSaveSummary,
  UniverseStartingSeason,
} from '@hoop-rush/application/franchise-universe';

/** Short alias matching the slot summary's `kind` discriminator. */
export type UniverseKind = import('@hoop-rush/data-contracts').UniverseSetupKind;

/** Fantasy-draft pool rows are the application's draft-player view. */
export type UniverseSeasonPlayer =
  import('@hoop-rush/application/franchise-universe').UniverseDraftPlayer;

/** Slot-management surface used by the save list. */
export type UniverseSlotController = Pick<
  UniverseController,
  | 'busy'
  | 'error'
  | 'slots'
  | 'slotsLoading'
  | 'listSlots'
  | 'selectSlot'
  | 'deleteSlot'
  | 'renameSlot'
  | 'branchSlot'
>;

/** Everything a variant setup component may ask the controller for. */
export type UniverseSetupController = Pick<
  UniverseController,
  'busy' | 'error' | 'listStartingSeasons' | 'listDraftPlayers'
>;

/** Back-compatible name for the setup-component controller surface. */
export type UniverseControllerLike = UniverseSetupController;

export interface UniverseSetupComponentProps {
  readonly controller: UniverseSetupController;
  onstart: (setup: UniverseSetup, name?: string) => void;
  /** Reports the team currently previewed by this variant so the entry hero can follow it. */
  onteamchange?: (team: UniverseSetupTeam | null) => void;
}
