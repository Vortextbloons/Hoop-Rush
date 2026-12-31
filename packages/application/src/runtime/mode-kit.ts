import type { Seed } from '@hoop-rush/data-contracts';
/**
 * Shared solo-mode kit: the contract every single-player mode session is
 * built from, so a new mode is fill-in-the-blanks instead of a fresh design.
 *
 * Adding a solo mode, end to end:
 * 1. `packages/data-contracts` — `<mode>.ts` Zod schemas (state, commands,
 *    results) plus a `<mode>-versions.ts` bump entry; re-export from the
 *    package barrel (generated, see `scripts/generate-barrels.mjs`).
 * 2. `packages/engine/src/modes/<mode>/` — pure rules as command handlers
 *    over `(state, command) => outcome`, following the hot-seat `phases/`
 *    + `commands/` subfolder pattern; deterministic via injected RNG.
 * 3. `packages/application/src/<mode>/` — `contract.ts` (snapshot, service
 *    interface, service error built on `ModeServiceError`), `ports.ts`
 *    (repository / worker / asset ports composed from the kit ports below),
 *    `session.ts` (a `ModeDispatchService` implementation: stamp the draft
 *    with `stampCommand`, call the worker/engine port, persist, publish).
 * 4. `packages/persistence` — `<mode>-record.ts` schema + repository using
 *    the shared save-envelope/support helpers; one new Dexie version block
 *    in `dexie.ts`.
 * 5. `apps/web` — `features/<mode>/` (controller, presenter, runner,
 *    transport), a `src/workers/<mode>-worker.ts` entry validated against
 *    the data-contracts worker schemas, a route, and one entry in
 *    `src/lib/modes/catalog.ts` (discovery + resume loader).
 * 6. Tests at the layer that owns each rule: engine audit/seeded tests,
 *    application session tests (ports faked), persistence save/reload
 *    tests. Run `bun run verify` once when the mode is wired.
 *
 * Multiplayer modes additionally implement `MultiplayerModeAdapter` in the
 * web app and register a format in the mode catalog; the session-side
 * room machinery lives in `../multiplayer/`.
 */

/** Base class for per-mode service errors. Subclasses fix the name and code union. */
export abstract class ModeServiceError<Code extends string = string> extends Error {
  readonly code: Code;

  protected constructor(code: Code, message: string, name: string) {
    super(message);
    this.name = name;
    this.code = code;
  }
}

/** Wall-clock port. Sessions never read `Date` directly, so tests can freeze time. */
export interface ModeClockPort {
  nowIso(): string;
}

/** Identity port: run and command ids come from the host, never from globals. */
export interface ModeIdPort {
  newRunId(): string;
  newCommandId(): string;
}

/** Root-seed port for sessions that derive a run seed from injected entropy. */
export interface ModeSeedPort {
  rootSeed(): Seed;
}

/** Injected entropy source returning floats in [0, 1). */
export interface ModeRngPort {
  next(): number;
}

/**
 * Wake port: fires when the host comes back to the foreground or reconnects
 * (browser `focus`/`online`). The web composition supplies the browser
 * implementation; sessions stay free of `window`.
 */
export interface ModeWakePort {
  onWake(handler: () => void): () => void;
}
/**
 * A command as the UI submits it: the stamped command union with the
 * session-owned identity fields removed. Distributes over discriminated
 * unions so each variant keeps only its own payload keys.
 */
export type CommandDraft<Command, StampedKeys extends PropertyKey> = Command extends unknown
  ? Omit<Command, StampedKeys>
  : never;
/** The snapshot shape every solo service exposes synchronously. */
export interface ModeSnapshot<State> {
  readonly state: State | null;
}

/** What a successful dispatch returns: the next state and its receipt. */
export interface ModeDispatchOutcome<State, Result> {
  readonly state: State;
  readonly result: Result;
}