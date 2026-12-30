/**
 * MyNBA setup surface for the entry shell and variant setup components.
 *
 * There's exactly one definition of each contract — this module re-exports
 * the real ones instead of shadowing them:
 * - `MyNbaSetup` / `MyNbaSetupKind` come from `@hoop-rush/data-contracts`
 *   (validated by `myNbaSetupSchema`, branded ids).
 * - Slot/season/player/scenario summaries come from
 *   `@hoop-rush/application/hot-seat`.
 * - The controller surface is a `Pick` of the real `HotSeatController`.
 *
 * Setup components only gather a `MyNbaSetup` and hand it back via
 * `onstart`; the entry shell owns the save-name field, busy/error handling,
 * schema validation, and the `startMyNba(setup, name)` call.
 */
import type { HotSeatController } from '../hot-seat/hot-seat-controller.svelte.js';
import type { MyNbaSetup } from '@hoop-rush/data-contracts';

export interface MyNbaSetupTeam {
  readonly teamId: string;
  readonly name: string;
  readonly seasonKey: string;
}

export type {
  MyNbaFranchiseSetup,
  MyNbaFantasyDraftSetup,
  MyNbaHistoricalSetup,
  MyNbaHotSeatSetup,
  MyNbaSetup,
  MyNbaSetupKind,
} from '@hoop-rush/data-contracts';

export type {
  MyNbaDraftPlayer,
  MyNbaHistoricalScenario,
  MyNbaSaveSummary,
  MyNbaStartingSeason,
} from '@hoop-rush/application/hot-seat';

/** Short alias matching the slot summary's `kind` discriminator. */
export type MyNbaKind = import('@hoop-rush/data-contracts').MyNbaSetupKind;

/** Fantasy-draft pool rows are the application's draft-player view. */
export type MyNbaSeasonPlayer = import('@hoop-rush/application/hot-seat').MyNbaDraftPlayer;

/** Slot-management surface used by the save list. */
export type MyNbaSlotController = Pick<
  HotSeatController,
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
export type MyNbaSetupController = Pick<
  HotSeatController,
  'busy' | 'error' | 'listStartingSeasons' | 'listDraftPlayers' | 'listHistoricalScenarios'
>;

/** Back-compatible name for the setup-component controller surface. */
export type MyNbaControllerLike = MyNbaSetupController;

export interface MyNbaSetupComponentProps {
  readonly controller: MyNbaSetupController;
  onstart: (setup: MyNbaSetup, name?: string) => void;
  /** Reports the team currently previewed by this variant so the entry hero can follow it. */
  onteamchange?: (team: MyNbaSetupTeam | null) => void;
}
