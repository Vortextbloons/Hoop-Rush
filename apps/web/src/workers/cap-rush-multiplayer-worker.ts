import {
  CAP_RUSH_MULTIPLAYER_WORKER_WIRE_SCHEMA_VERSION,
  capRushMultiplayerWorkerMessageSchema,
  capRushMultiplayerWorkerRequestSchema,
  type CapRushMultiplayerState,
  type CapRushPlayoffGameSummary,
} from '@hoop-rush/data-contracts';
import {
  replayCapRushMultiplayerLog,
  capRushMultiplayerSimulateGame,
  capRushMultiplayerStateDigest,
  applyCapRushMultiplayerCommand,
  adaptCapRushCatalog,
  buildCapRushCatalogIndex,
  createEngineContext,
  simulateCapRushMultiplayerPlayoffGame,
  simulateCapRushMultiplayerSlot,
  type CapRushCatalogIndex,
  type CapRushMultiplayerEnvironment,
} from '@hoop-rush/engine';
import { createCapRushMultiplayerStatePatch } from '#lib/features/cap-rush-multiplayer/cap-rush-multiplayer-patch.js';
import * as worker from '../lib/workers/worker-protocol';

const context = createEngineContext();
const FAILURE_MESSAGE = 'unknown cap rush multiplayer worker failure';

const catalogs = new worker.LockCache<CapRushCatalogIndex>();
const environments = new worker.LockCache<CapRushMultiplayerEnvironment>();
const states = new worker.LockCache<CapRushMultiplayerState>();

/** Static catalog index, cached by catalog key; building it costs hundreds of ms. */
function environmentKeyOf(environment: Omit<CapRushMultiplayerEnvironment, 'index'>): string {
  return `${environment.catalogSource.catalogVersion}:${environment.catalogSource.catalogHash}`;
}

function catalogIndexOf(
  environment: Omit<CapRushMultiplayerEnvironment, 'index'>,
): CapRushCatalogIndex {
  const key = environmentKeyOf(environment);
  const cached = catalogs.peek(key);
  if (cached !== undefined) return cached;
  const index = buildCapRushCatalogIndex(
    adaptCapRushCatalog(environment.seasonCatalog, environment.catalogSource),
  );
  catalogs.set(key, index);
  return index;
}

const post = worker.createParsedMessagePoster(capRushMultiplayerWorkerMessageSchema);
const postError = worker.createErrorPoster(
  capRushMultiplayerWorkerMessageSchema,
  CAP_RUSH_MULTIPLAYER_WORKER_WIRE_SCHEMA_VERSION,
  'kind',
  'cap-rush-multiplayer-error',
  { fallback: FAILURE_MESSAGE, maxLength: 400 },
);

worker.listenForWorkerRequests(capRushMultiplayerWorkerRequestSchema, (request) => {
  if (request.kind === 'cap-rush-multiplayer-cancel') return;
  const reply = (kind: string, fields: Record<string, unknown> = {}): void => {
    post({
      schemaVersion: CAP_RUSH_MULTIPLAYER_WORKER_WIRE_SCHEMA_VERSION,
      kind,
      requestId: request.requestId,
      ...fields,
    });
  };
  try {
    if (request.kind === 'cap-rush-multiplayer-hydrate') {
      environments.set(environmentKeyOf(request.environment), {
        ...request.environment,
        index: catalogIndexOf(request.environment),
      });
      states.clear();
      reply('cap-rush-multiplayer-hydrated');
      return;
    }
    if (request.kind === 'cap-rush-multiplayer-project') {
      let environment: CapRushMultiplayerEnvironment;
      if (request.environment === undefined) {
        const hydrated = environments.current;
        if (hydrated === undefined) throw new Error('cap rush multiplayer worker is not hydrated');
        environment = hydrated;
      } else {
        environment = { ...request.environment, index: catalogIndexOf(request.environment) };
        environments.set(environmentKeyOf(request.environment), environment);
      }
      if (request.verifyLog) {
        if (request.state === undefined) throw new Error('verification needs the root state');
        if (request.state.rootSeed === null) throw new Error('the room has no root seed');
        const replayed = replayCapRushMultiplayerLog({
          rootSeed: request.state.rootSeed,
          commands: request.commands,
          environment,
          variant: request.variant,
        });
        states.set(replayed.stateDigest, replayed.state);
        // Replay is the divergence check, so it always returns the authoritative full snapshot.
        reply('cap-rush-multiplayer-projection', {
          state: replayed.state,
          stateDigest: replayed.stateDigest,
        });
        return;
      }
      const baseDigest = request.baseDigest;
      const base = baseDigest === undefined ? undefined : states.peek(baseDigest);
      let state = request.state ?? base;
      if (state === undefined) throw new Error('cap rush multiplayer worker has no base state');
      for (const command of request.commands) {
        const outcome = applyCapRushMultiplayerCommand(
          state,
          command,
          environment,
          request.variant,
        );
        if (!outcome.ok) {
          reply('cap-rush-multiplayer-rejection', {
            code: outcome.code,
            message: outcome.message,
          });
          return;
        }
        state = outcome.state;
      }
      const digest = capRushMultiplayerStateDigest(state);
      states.set(digest, state);
      if (
        request.response !== 'patch' ||
        request.state !== undefined ||
        base === undefined ||
        baseDigest === undefined
      ) {
        reply('cap-rush-multiplayer-projection', { state, stateDigest: digest });
        return;
      }
      reply('cap-rush-multiplayer-projection', {
        patch: createCapRushMultiplayerStatePatch(base, state),
        baseDigest,
        stateDigest: digest,
      });
      return;
    }
    if (request.kind === 'cap-rush-multiplayer-slot') {
      const games = [];
      const tapes = [];
      const through = request.throughSlot ?? request.slot;
      if (through < request.slot || through - request.slot > 4)
        throw new Error('invalid simulation range');
      for (let slot = request.slot; slot <= through; slot += 1) {
        const simulated = simulateCapRushMultiplayerSlot({
          locked: request.locked,
          slot,
          context,
          tapeGameIds: request.tapeGameIds,
          partition: request.partition,
        });
        games.push(...simulated.games);
        tapes.push(...[...simulated.tapes].map(([gameId, tape]) => ({ gameId, tape })));
      }
      reply('cap-rush-multiplayer-slot', { slot: request.slot, games, tapes });
      return;
    }
    if (request.kind === 'cap-rush-multiplayer-playoff-games') {
      const tapeIds = new Set(request.tapeGameIds);
      const games: CapRushPlayoffGameSummary[] = [];
      const tapes: { gameId: string; tape: unknown }[] = [];
      for (const plan of request.plans) {
        const simulated = simulateCapRushMultiplayerPlayoffGame({
          locked: request.locked,
          plan,
          context,
        });
        games.push(simulated.game);
        if (tapeIds.has(simulated.game.gameId)) {
          tapes.push({ gameId: simulated.game.gameId, tape: simulated.tape });
        }
      }
      reply('cap-rush-multiplayer-playoff-games', { games, tapes });
      return;
    }
    {
      if (request.entry !== undefined) {
        const simulated = capRushMultiplayerSimulateGame({
          locked: request.locked,
          entry: request.entry,
          context,
        });
        reply('cap-rush-multiplayer-tape', {
          gameId: simulated.game.gameId,
          input: simulated.input,
          result: simulated.result,
          tape: simulated.tape,
        });
        return;
      }
      if (request.plan !== undefined) {
        const simulated = simulateCapRushMultiplayerPlayoffGame({
          locked: request.locked,
          plan: request.plan,
          context,
        });
        reply('cap-rush-multiplayer-tape', {
          gameId: simulated.game.gameId,
          input: simulated.input,
          result: simulated.result,
          tape: simulated.tape,
        });
        return;
      }
    }
  } catch (error) {
    postError(request.requestId, 'internal', error);
  }
});
