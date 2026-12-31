import type {
  UniverseCommand,
  UniverseCommandRejection,
  UniverseGamePlayback,
  UniverseState,
} from '@hoop-rush/data-contracts';
import type { UniverseCommandEnvironment, UniverseCommandOutcome } from '../command-results.ts';

export type { UniverseCommandEnvironment, UniverseCommandOutcome };

export interface CommandSuccess {
  readonly ok: true;
  readonly summary: string;
  readonly notes: string[];
  readonly playback?: UniverseGamePlayback | null;
}

export interface CommandFailure {
  readonly ok: false;
  readonly rejection: UniverseCommandRejection;
}

export type CommandHandlerResult = CommandSuccess | CommandFailure;

export interface CommandContext<C extends UniverseCommand = UniverseCommand> {
  readonly next: UniverseState;
  readonly command: C;
  readonly env: UniverseCommandEnvironment;
}

export type CommandHandler<K extends UniverseCommand['type']> = (
  ctx: CommandContext<Extract<UniverseCommand, { type: K }>>,
) => CommandHandlerResult;

export type CommandHandlerMap = {
  [K in UniverseCommand['type']]: CommandHandler<K>;
};

export function ok(
  summary: string,
  notes: readonly string[] = [],
  playback?: UniverseGamePlayback | null,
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
