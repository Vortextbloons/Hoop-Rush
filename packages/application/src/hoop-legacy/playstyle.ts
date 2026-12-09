import {
  canonicalJson,
  hoopLegacyPlaystyleChangeOf,
  hoopLegacyPlaystyleCommandSchema,
  hoopLegacyPlaystyleCommitInputSchema,
  hoopLegacyPlaystyleReceiptSchema,
  idSchema,
  type HoopLegacyCareer,
  type HoopLegacyPlaystyleReceipt,
  type HoopLegacyPlaystyleTendencyKey,
  type HoopLegacyUniverse,
  type SimulationPlayer,
  type SimulationTendencies,
} from '@hoop-rush/data-contracts';
import { classifyArchetype, hoopLegacyPlayerOverall } from '@hoop-rush/engine';
import { z } from 'zod';
import type { HoopLegacySeasonRepositoryPort } from './ports.ts';

const openPlaystyleSchema = z.object({ universeId: idSchema }).strict();
export type OpenHoopLegacyPlaystyleInput = z.input<typeof openPlaystyleSchema>;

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

export type HoopLegacyPlaystyleOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyPlaystyleReceipt;
    } & HoopLegacyPlaystyleSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    }
  | ({
      readonly kind: 'ineligible';
      readonly reason: string;
    } & HoopLegacyPlaystyleSnapshot)
  | ({ readonly kind: 'unchanged' } & HoopLegacyPlaystyleSnapshot);

function careerConflict(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveConflictError' });
}

function isStaleSaveError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { readonly name?: unknown }).name === 'SaveStaleError'
  );
}

function livePlayerOf(universe: HoopLegacyUniverse, playerId: string): SimulationPlayer | null {
  const league = universe.league ?? null;
  if (league === null) return null;
  if (league.version === 1) {
    return (
      league.additions.find((candidate) => candidate.player.playerId === playerId)?.player ?? null
    );
  }
  return (
    league.teams
      .flatMap((team) => team.roster)
      .find((candidate) => candidate.player.playerId === playerId)?.player ??
    league.freeAgents.find((candidate) => candidate.player.playerId === playerId)?.player ??
    null
  );
}

/**
 * Returns the universe with only the controlled player's named tendencies
 * replaced, on whichever live roster (team or free agency) holds the athlete.
 * Ratings, caps, overall, role, the career record, and every other player are
 * carried through untouched, so the next fixture request built from the live
 * roster simulates the new style on both the watched and fast paths.
 */
export function hoopLegacyWithControlledTendencies(
  universe: HoopLegacyUniverse,
  playerId: string,
  tendencies: Readonly<Partial<SimulationTendencies>>,
): HoopLegacyUniverse {
  const league = universe.league ?? null;
  if (league === null) throw careerConflict('hoop legacy: this career has no live league');
  const withTendencies = (player: SimulationPlayer): SimulationPlayer => ({
    ...player,
    tendencies: { ...player.tendencies, ...tendencies },
  });
  if (league.version === 1) {
    return {
      ...universe,
      league: {
        ...league,
        additions: league.additions.map((addition) =>
          addition.player.playerId === playerId
            ? { ...addition, player: withTendencies(addition.player) }
            : addition,
        ),
      },
    };
  }
  const withStateTendencies = <T extends { readonly player: SimulationPlayer }>(state: T): T =>
    state.player.playerId === playerId ? { ...state, player: withTendencies(state.player) } : state;
  return {
    ...universe,
    league: {
      ...league,
      teams: league.teams.map((team) => ({
        ...team,
        roster: team.roster.map(withStateTendencies),
      })),
      freeAgents: league.freeAgents.map(withStateTendencies),
    },
  };
}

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
  const universe = await dependencies.repository.open(universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  return snapshotOf(universe);
}

/** Reads the controlled athlete's current saved style from the live roster. */
export async function openHoopLegacyPlaystyle(
  input: OpenHoopLegacyPlaystyleInput,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyPlaystyleSnapshot | null> {
  const parsed = openPlaystyleSchema.parse(input);
  const universe = await dependencies.repository.open(parsed.universeId);
  return universe === null ? null : snapshotOf(universe);
}

async function replayPlaystyle(
  command: ReturnType<typeof hoopLegacyPlaystyleCommandSchema.parse>,
  dependencies: { readonly repository: HoopLegacySeasonRepositoryPort },
): Promise<HoopLegacyPlaystyleOutcome | null> {
  const stored = await dependencies.repository.getCareerCommand(command.commandId);
  if (stored === null) return null;
  if (stored.kind !== 'playstyle' || canonicalJson(stored.command) !== canonicalJson(command)) {
    throw careerConflict(
      `hoop legacy: command ${command.commandId} was reused with a different playstyle request`,
    );
  }
  return {
    kind: 'replayed',
    receipt: stored.receipt as HoopLegacyPlaystyleReceipt,
    ...(await reloadSnapshot(command.universeId, dependencies)),
  };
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
  const replay = await replayPlaystyle(command, dependencies);
  if (replay !== null) return replay;

  const universe = await dependencies.repository.open(command.universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${command.universeId} was not found`);
  }
  if (universe.revision !== command.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: universe.revision,
    };
  }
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
    commandId: command.commandId,
    universeId: command.universeId,
    revisionBefore: universe.revision,
    revisionAfter: universe.revision + 1,
    draftId: career.draftId,
    careerId: career.careerId,
    controlledPlayerId: career.controlledPlayerId,
    tendenciesBefore: change.before,
    tendenciesAfter: change.after,
    overall: hoopLegacyPlayerOverall(player),
    committedAtIso: command.committedAtIso,
  });
  const nextUniverse: HoopLegacyUniverse = {
    ...hoopLegacyWithControlledTendencies(universe, career.controlledPlayerId, command.tendencies),
    revision: universe.revision + 1,
  };
  const commit = hoopLegacyPlaystyleCommitInputSchema.parse({
    command,
    universe: nextUniverse,
    receipt,
  });
  try {
    const result = await dependencies.repository.commitPlaystyle(commit);
    return {
      kind: result.status,
      receipt: result.receipt,
      ...(await reloadSnapshot(command.universeId, dependencies)),
    };
  } catch (error) {
    if (!isStaleSaveError(error)) throw error;
    const latest = await dependencies.repository.open(command.universeId);
    return {
      kind: 'stale',
      expectedRevision: command.expectedRevision,
      actualRevision: latest?.revision ?? universe.revision,
    };
  }
}
