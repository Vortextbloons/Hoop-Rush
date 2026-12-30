import type {
  EraSimulationProfile,
  HotSeatCommand,
  HotSeatCommandRejection,
  HotSeatGamePlayback,
  HotSeatState,
} from '@hoop-rush/data-contracts';
import type { EngineContext } from '../../../sim/kernel.ts';

export interface HotSeatCommandEnvironment {
  readonly nowIso: string;
  readonly profile: EraSimulationProfile;
  readonly context: EngineContext;
  readonly historicalCatalog?: import('../scenarios/types.ts').HotSeatHistoricalCatalog;
}

export interface HotSeatCommandOutcome {
  readonly state: HotSeatState;
  readonly result: import('@hoop-rush/data-contracts').HotSeatCommandResult;
}

export interface CommandSuccess {
  readonly ok: true;
  readonly summary: string;
  readonly notes: string[];
  readonly playback?: HotSeatGamePlayback | null;
}

export interface CommandFailure {
  readonly ok: false;
  readonly rejection: HotSeatCommandRejection;
}

export type CommandHandlerResult = CommandSuccess | CommandFailure;

export interface CommandContext<C extends HotSeatCommand = HotSeatCommand> {
  readonly next: HotSeatState;
  readonly command: C;
  readonly env: HotSeatCommandEnvironment;
}

export type CommandHandler<K extends HotSeatCommand['type']> = (
  ctx: CommandContext<Extract<HotSeatCommand, { type: K }>>,
) => CommandHandlerResult;

export type CommandHandlerMap = {
  [K in HotSeatCommand['type']]: CommandHandler<K>;
};

export function ok(
  summary: string,
  notes: readonly string[] = [],
  playback?: HotSeatGamePlayback | null,
): CommandSuccess {
  return {
    ok: true,
    summary,
    notes: [...notes],
    ...(playback === undefined ? {} : { playback }),
  };
}

export function reject(code: string, message: string): CommandFailure {
  return { ok: false, rejection: { code, message: message.slice(0, 320) } };
}

export function fail(code: string, error: unknown, fallback: string): CommandFailure {
  return reject(code, error instanceof Error ? error.message : fallback);
}

export function guard(
  code: string,
  fallback: string,
  run: () => CommandHandlerResult,
): CommandHandlerResult {
  try {
    return run();
  } catch (error) {
    return fail(code, error, fallback);
  }
}

export function requirePhase(
  ctx: CommandContext,
  expected: string | readonly string[],
): CommandFailure | null {
  const allowed = typeof expected === 'string' ? [expected] : expected;
  if (allowed.includes(ctx.next.phase)) return null;
  return reject(
    'phase-mismatch',
    `${ctx.command.type} requires phase ${allowed.join(' or ')} (current ${ctx.next.phase})`,
  );
}

export function counted(count: number, singular: string, plural: string = `${singular}s`): string {
  return `${String(count)} ${count === 1 ? singular : plural}`;
}

export function moneyLabel(dollars: number): string {
  return `$${(dollars / 1_000_000).toFixed(1)}M`;
}
