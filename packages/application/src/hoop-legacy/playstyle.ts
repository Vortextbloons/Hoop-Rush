import {
  hoopLegacyPlaystyleChangeOf,
  hoopLegacyPlaystyleCommandSchema,
  hoopLegacyPlaystyleCommitInputSchema,
  hoopLegacyPlaystyleReceiptSchema,
  type HoopLegacyCareer,
  type HoopLegacyPlaystyleReceipt,
  type HoopLegacyPlaystyleTendencyKey,
  type HoopLegacyUniverse,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import {
  classifyArchetype,
  hoopLegacyLivePlayerOf as livePlayerOf,
  hoopLegacyPlayerOverall,
  hoopLegacyWithControlledTendencies as withControlledTendencies,
} from '@hoop-rush/engine';
import { z } from 'zod';
import {
  hoopLegacyCareerCommitStep,
  hoopLegacyCareerReceiptBase,
  hoopLegacyReloadUniverseOrThrow,
  hoopLegacyRunCareerCommand,
  hoopLegacySaveConflict as careerConflict,
  type HoopLegacyCommandOutcome,
} from './command-execution.ts';
import type { HoopLegacySeasonRepositoryPort } from './ports.ts';
import { hoopLegacyOpenInputSchema } from './universe.ts';

export type OpenHoopLegacyPlaystyleInput = z.input<typeof hoopLegacyOpenInputSchema>;

export { hoopLegacyWithControlledTendencies } from '@hoop-rush/engine';

export interface HoopLegacyPlaystyleControl {
  readonly key: HoopLegacyPlaystyleTendencyKey;
  readonly label: string;
  /** The real simulation effect of this control, in plain basketball language. */
  readonly summary: string;
  /** Current saved value, or null when no live controlled player exists. */
  readonly value: number | null;
}

/**
 * The player-facing controls. Every summary names a consumer the shared game
 * preparation already reads, so the value the UI shows is the value the next
 * fixture simulates. Role and minutes still govern opportunity; tendencies
 * govern choice within it.
 */
export const HOOP_LEGACY_PLAYSTYLE_CONTROLS: readonly Omit<HoopLegacyPlaystyleControl, 'value'>[] =
  [
    {
      key: 'shotRate',
      label: 'Shot volume',
      summary: 'How often you finish possessions: raises your share of the shots your team takes.',
    },
    {
      key: 'threePointRate',
      label: 'Three-point volume',
      summary:
        'How often your attempts come from three, and how often teammates feed you the spacing look.',
    },
    {
      key: 'rimFrequency',
      label: 'Rim pressure',
      summary: 'Share of your shots at the rim instead of in midrange.',
    },
    {
      key: 'passRate',
      label: 'Create for others',
      summary:
        'How often you give the ball up when you start a possession instead of keeping the shot.',
    },
    {
      key: 'isolationRate',
      label: 'Off-the-dribble creation',
      summary: 'How often you create your own shot one-on-one, including harder pull-up looks.',
    },
  ] as const;

export interface HoopLegacyPlaystyleSnapshot {
  readonly universe: HoopLegacyUniverse;
  readonly career: HoopLegacyCareer | null;
  readonly controlledPlayerId: string | null;
  /** Full current tendencies of the live controlled player; null off a live roster. */
  readonly tendencies: SimulationTendencies | null;
  /** Position-weighted overall; a style change never moves it. */
  readonly overall: number | null;
  /** Archetype classified from the current live player, never from draft evidence. */
  readonly archetype: ReturnType<typeof classifyArchetype> | null;
  readonly controls: readonly HoopLegacyPlaystyleControl[];
  readonly eligible: boolean;
  readonly ineligibleReason: string | null;
}

export type UpdateHoopLegacyPlaystyleInput = z.input<typeof hoopLegacyPlaystyleCommandSchema>;

export type HoopLegacyPlaystyleOutcome = HoopLegacyCommandOutcome<
  HoopLegacyPlaystyleReceipt,
  HoopLegacyPlaystyleSnapshot,
  | ({ readonly kind: 'ineligible'; readonly reason: string } & HoopLegacyPlaystyleSnapshot)
  | ({ readonly kind: 'unchanged' } & HoopLegacyPlaystyleSnapshot)
>;

function snapshotOf(universe: HoopLegacyUniverse): HoopLegacyPlaystyleSnapshot {
  const career = universe.career ?? null;
  const player = career === null ? null : livePlayerOf(universe, career.controlledPlayerId);
  let ineligibleReason: string | null = null;
  if (career === null) {
    ineligibleReason = 'This save has no controlled career.';
  } else if (career.status === 'retired') {
    ineligibleReason = 'A retired athlete cannot change style.';
  } else if (career.status === 'awaiting-signing') {
    ineligibleReason =
      'Sign first: style changes unlock once you are on a roster, so the draft record stays as scouted.';
  } else if (player === null) {
    ineligibleReason = 'The controlled athlete is not on a live roster.';
  }
  return {
    universe,
    career,
    controlledPlayerId: career?.controlledPlayerId ?? null,
    tendencies: player?.tendencies ?? null,
    overall: player === null ? null : hoopLegacyPlayerOverall(player),
    archetype: player === null ? null : classifyArchetype(player),
    controls: HOOP_LEGACY_PLAYSTYLE_CONTROLS.map((control) => ({
      ...control,
      value: player?.tendencies[control.key] ?? null,
    })),
    eligible: ineligibleReason === null,
    ineligibleReason,
  };
}

async function reloadSnapshot(
  universeId: string,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyPlaystyleSnapshot> {
  return snapshotOf(await hoopLegacyReloadUniverseOrThrow(dependencies.repository, universeId));
}

/** Reads the controlled athlete's current saved style from the live roster. */
export async function openHoopLegacyPlaystyle(
  input: OpenHoopLegacyPlaystyleInput,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyPlaystyleSnapshot | null> {
  const parsed = hoopLegacyOpenInputSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  return universe === null ? null : snapshotOf(universe);
}

/**
 * Atomically stores new playstyle tendencies on the controlled athlete's live
 * roster player with a replay-safe command receipt. Ratings, caps, role,
 * overall, pending decisions, and the draft facts keep their saved values; a
 * repeated command replays its receipt instead of writing again, and a values
 * -equal request reports `unchanged` without advancing the revision.
 */
export async function updateHoopLegacyPlaystyle(
  input: UpdateHoopLegacyPlaystyleInput,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyPlaystyleOutcome> {
  const command = hoopLegacyPlaystyleCommandSchema.parse(input);
  return hoopLegacyRunCareerCommand<
    'playstyle',
    typeof command,
    HoopLegacyPlaystyleSnapshot,
    | ({ readonly kind: 'ineligible'; readonly reason: string } & HoopLegacyPlaystyleSnapshot)
    | ({ readonly kind: 'unchanged' } & HoopLegacyPlaystyleSnapshot)
  >(dependencies.repository, {
    expectedKind: 'playstyle',
    conflictMessage: `hoop legacy: command ${command.commandId} was reused with a different playstyle request`,
    reload: () => reloadSnapshot(command.universeId, dependencies),
    source: { phase: 'ready', command },
    execute: ({ command, universe }) => {
      const current = snapshotOf(universe);
      const career = current.career;
      const player = career === null ? null : livePlayerOf(universe, career.controlledPlayerId);
      if (career === null || player === null || !current.eligible) {
        const reason = current.ineligibleReason ?? 'This career cannot change style.';
        return { kind: 'ineligible', reason, ...current };
      }
      const change = hoopLegacyPlaystyleChangeOf({
        current: player.tendencies,
        tendencies: command.tendencies,
      });
      if (Object.keys(change.after).length === 0) {
        return { kind: 'unchanged', ...current };
      }
      const receipt = hoopLegacyPlaystyleReceiptSchema.parse({
        ...hoopLegacyCareerReceiptBase(command, universe, career),
        tendenciesBefore: change.before,
        tendenciesAfter: change.after,
        overall: hoopLegacyPlayerOverall(player),
        committedAtIso: command.committedAtIso,
      });
      const nextLeague = withControlledTendencies(
        universe,
        career.controlledPlayerId,
        command.tendencies,
      );
      if (nextLeague === null) {
        throw careerConflict('hoop legacy: this career has no live league');
      }
      const nextUniverse: HoopLegacyUniverse = {
        ...nextLeague,
        revision: universe.revision + 1,
      };
      const commit = hoopLegacyPlaystyleCommitInputSchema.parse({
        command,
        universe: nextUniverse,
        receipt,
      });
      return hoopLegacyCareerCommitStep(() => dependencies.repository.commitPlaystyle(commit));
    },
  });
}
