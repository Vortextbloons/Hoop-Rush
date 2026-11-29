/* eslint-disable @typescript-eslint/require-await -- the in-memory repository mirrors the async port */
import {
  canonicalJson,
  hoopLegacyPlayoffBatchReceiptSchema,
  hoopLegacyPregameChoiceReceiptSchema,
  hoopLegacySeasonBatchReceiptSchema,
  type HoopLegacyCareerCommandReceipt,
  type HoopLegacyDraftFacts,
  type HoopLegacyFixtureCommitInput,
  type HoopLegacyFixtureCommitReceipt,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffBatchCommitInput,
  type HoopLegacyPlayoffBatchReceipt,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyPlayoffPregameChoiceCommitInput,
  type HoopLegacyPregameChoiceCommitInput,
  type HoopLegacyPregameChoiceReceipt,
  type HoopLegacySeasonBatchCommitInput,
  type HoopLegacySeasonBatchReceipt,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonSummary,
  type HoopLegacyStartCareerCommitInput,
  type HoopLegacyStartCareerReceipt,
  type HoopLegacyUndraftedSigningCommitInput,
  type HoopLegacyUndraftedSigningReceipt,
  type HoopLegacyUniverse,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  simulateHoopLegacyFixture,
  type EngineContext,
} from '@hoop-rush/engine';
import { hoopLegacyGameFactsFromSimulation } from './game.ts';
import {
  buildHoopLegacyPlayoffFixtureRequest,
  buildHoopLegacySeasonFixtureRequest,
  hoopLegacyAppliedApproachOf,
  hoopLegacyPlayoffGameFactsFromSimulation,
} from './season-game.ts';
import type {
  HoopLegacyCareerCommandLookup,
  HoopLegacyPlayoffBatchCommitResult,
  HoopLegacyPregameChoiceCommitResult,
  HoopLegacySeasonBatchCommitResult,
  HoopLegacySeasonBatchFixtureResult,
  HoopLegacySeasonBatchSimulationRequest,
  HoopLegacySeasonCommandLookup,
  HoopLegacySeasonRepositoryPort,
} from './ports.ts';

function conflict(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveConflictError' });
}

function stale(message: string): Error {
  return Object.assign(new Error(message), { name: 'SaveStaleError' });
}

export class MemoryHoopLegacySeasonRepository implements HoopLegacySeasonRepositoryPort {
  universe: HoopLegacyUniverse | null = null;
  season: HoopLegacySeasonCheckpoint | null = null;
  readonly drafts = new Map<string, HoopLegacyDraftFacts>();
  readonly facts = new Map<string, HoopLegacyGameFacts>();
  readonly playoffGames = new Map<string, HoopLegacyPlayoffGameFacts>();
  readonly summaries = new Map<string, HoopLegacySeasonSummary>();
  readonly commands = new Map<string, HoopLegacySeasonCommandLookup>();
  readonly careerCommands = new Map<string, HoopLegacyCareerCommandLookup>();
  readonly fixtureCommands = new Map<
    string,
    { input: HoopLegacyFixtureCommitInput; receipt: HoopLegacyFixtureCommitReceipt }
  >();

  private draftKey(universeId: string, draftId: string): string {
    return `${universeId}:${draftId}`;
  }

  async create(universe: HoopLegacyUniverse): Promise<HoopLegacyUniverse> {
    if (this.universe === null) {
      this.universe = universe;
      return universe;
    }
    if (canonicalJson(this.universe) !== canonicalJson(universe)) {
      throw conflict('universe already exists with different state');
    }
    return this.universe;
  }

  async open(universeId: string): Promise<HoopLegacyUniverse | null> {
    return this.universe?.universeId === universeId ? this.universe : null;
  }

  async openSeason(universeId: string): Promise<HoopLegacySeasonCheckpoint | null> {
    return this.season?.universeId === universeId ? this.season : null;
  }

  async commitFixture(input: HoopLegacyFixtureCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyFixtureCommitReceipt;
  }> {
    const stored = this.fixtureCommands.get(input.commandId);
    if (stored !== undefined) {
      if (canonicalJson(stored.input) !== canonicalJson(input)) {
        throw conflict('fixture command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.expectedRevision) throw stale('stale revision');
    const scheduled = universe.fixtures[universe.nextFixtureIndex];
    if (scheduled === undefined || scheduled.fixtureId !== input.facts.fixtureId) {
      throw conflict('fixture is not next');
    }
    const receipt: HoopLegacyFixtureCommitReceipt = {
      commandId: input.commandId,
      universeId: input.universeId,
      fixtureId: input.facts.fixtureId,
      scheduleOrder: input.facts.scheduleOrder,
      revisionBefore: universe.revision,
      revisionAfter: universe.revision + 1,
      nextFixtureIndex: universe.nextFixtureIndex + 1,
    };
    this.universe = {
      ...universe,
      revision: receipt.revisionAfter,
      nextFixtureIndex: receipt.nextFixtureIndex,
    };
    this.facts.set(input.facts.fixtureId, input.facts);
    this.fixtureCommands.set(input.commandId, { input, receipt });
    return { status: 'committed', receipt };
  }

  async getGameFacts(universeId: string, fixtureId: string): Promise<HoopLegacyGameFacts | null> {
    if (this.universe?.universeId !== universeId) return null;
    return this.facts.get(fixtureId) ?? null;
  }

  async listGameFacts(universeId: string, offset = 0, limit = 50): Promise<HoopLegacyGameFacts[]> {
    if (this.universe?.universeId !== universeId) return [];
    return this.universe.fixtures
      .slice(offset, offset + limit)
      .map((fixture) => this.facts.get(fixture.fixtureId))
      .filter((facts): facts is HoopLegacyGameFacts => facts !== undefined);
  }

  async listPlayoffGames(universeId: string): Promise<HoopLegacyPlayoffGameFacts[]> {
    if (this.universe?.universeId !== universeId) return [];
    return [...this.playoffGames.values()].sort(
      (left, right) =>
        left.round - right.round ||
        left.seriesSlot - right.seriesSlot ||
        left.gameOrdinal - right.gameOrdinal,
    );
  }

  async getSeasonSummary(
    universeId: string,
    seasonKey: string,
  ): Promise<HoopLegacySeasonSummary | null> {
    return this.summaries.get(`${universeId}:${seasonKey}`) ?? null;
  }

  async getSeasonCommand(commandId: string): Promise<HoopLegacySeasonCommandLookup | null> {
    return this.commands.get(commandId) ?? null;
  }

  async getDraft(universeId: string, draftId: string): Promise<HoopLegacyDraftFacts | null> {
    return this.drafts.get(this.draftKey(universeId, draftId)) ?? null;
  }

  async getCareerCommand(commandId: string): Promise<HoopLegacyCareerCommandLookup | null> {
    return this.careerCommands.get(commandId) ?? null;
  }

  async commitStartCareer(input: HoopLegacyStartCareerCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyStartCareerReceipt;
  }> {
    const stored = this.careerCommands.get(input.command.commandId);
    if (stored !== undefined) {
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyStartCareerReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    const career = input.universe.career ?? null;
    if (career === null) throw new Error('missing career');
    const receipt: HoopLegacyStartCareerReceipt = {
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      revisionBefore: universe.revision,
      revisionAfter: universe.revision + 1,
      draftId: input.draft.draftId,
      careerId: career.careerId,
      controlledPlayerId: career.controlledPlayerId,
      outcomeKind: input.draft.userOutcome.kind,
      placementFranchiseId:
        input.draft.userOutcome.kind === 'drafted' ? input.draft.userOutcome.franchiseId : null,
    };
    this.universe = input.universe;
    this.drafts.set(this.draftKey(input.command.universeId, input.draft.draftId), input.draft);
    this.careerCommands.set(input.command.commandId, {
      kind: 'start-career',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async commitUndraftedSigning(input: HoopLegacyUndraftedSigningCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyUndraftedSigningReceipt;
  }> {
    const career = input.universe.career ?? null;
    if (career === null) throw new Error('missing career');
    const receipt: HoopLegacyUndraftedSigningReceipt = {
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      revisionBefore: input.command.expectedRevision,
      revisionAfter: input.command.expectedRevision + 1,
      draftId: input.draft.draftId,
      careerId: career.careerId,
      controlledPlayerId: career.controlledPlayerId,
      franchiseId: input.command.franchiseId,
      contractKind: input.command.contractKind,
    };
    this.universe = input.universe;
    this.drafts.set(this.draftKey(input.command.universeId, input.draft.draftId), input.draft);
    this.careerCommands.set(input.command.commandId, {
      kind: 'undrafted-signing',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async commitSeasonBatch(
    input: HoopLegacySeasonBatchCommitInput,
  ): Promise<HoopLegacySeasonBatchCommitResult> {
    const stored = this.commands.get(input.command.commandId);
    if (stored !== undefined) {
      if (canonicalJson(stored.command) !== canonicalJson(input.command)) {
        throw conflict('season command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacySeasonBatchReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (
      universe.revision !== input.command.expectedRevision ||
      universe.nextFixtureIndex !== input.command.expectedFixtureIndex
    ) {
      throw stale('stale season batch');
    }
    const receipt = hoopLegacySeasonBatchReceiptSchema.parse({
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      revisionBefore: universe.revision,
      revisionAfter: universe.revision + Math.max(1, input.facts.length),
      fixtureIndexBefore: universe.nextFixtureIndex,
      fixtureIndexAfter: input.universe.nextFixtureIndex,
      fixtureIds: input.facts.map((fact) => fact.fixtureId),
      pendingDecisionId: input.checkpoint.pendingDecision?.decisionId ?? null,
      stage: input.checkpoint.stage,
      committedAtIso: input.command.committedAtIso,
    });
    this.universe = input.universe;
    this.season = input.checkpoint;
    for (const fact of input.facts) this.facts.set(fact.fixtureId, fact);
    this.commands.set(input.command.commandId, {
      kind: 'season-batch',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async commitPregameChoice(
    input: HoopLegacyPregameChoiceCommitInput,
  ): Promise<HoopLegacyPregameChoiceCommitResult> {
    const stored = this.commands.get(input.command.commandId);
    if (stored !== undefined) {
      if (canonicalJson(stored.command) !== canonicalJson(input.command)) {
        throw conflict('choice command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyPregameChoiceReceipt };
    }
    const current = this.universe;
    if (current === null) throw new Error('missing universe');
    if (current.revision !== input.command.expectedRevision) throw stale('stale choice');
    const receipt = hoopLegacyPregameChoiceReceiptSchema.parse({
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      decisionId: input.decision.decisionId,
      phase: 'regular-season',
      fixtureId: input.facts.fixtureId,
      revisionBefore: current.revision,
      revisionAfter: current.revision + 1,
      approach: input.command.approach,
      playerId: input.applied.playerId,
      franchiseId: input.decision.franchiseId,
      applied: input.applied,
      committedAtIso: input.command.committedAtIso,
    });
    this.universe = input.universe;
    this.season = input.checkpoint;
    this.facts.set(input.facts.fixtureId, input.facts);
    this.commands.set(input.command.commandId, {
      kind: 'pregame-choice',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async commitPlayoffPregameChoice(
    input: HoopLegacyPlayoffPregameChoiceCommitInput,
  ): Promise<HoopLegacyPregameChoiceCommitResult> {
    const stored = this.commands.get(input.command.commandId);
    if (stored !== undefined) {
      if (canonicalJson(stored.command) !== canonicalJson(input.command)) {
        throw conflict('choice command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyPregameChoiceReceipt };
    }
    const current = this.universe;
    if (current === null) throw new Error('missing universe');
    if (current.revision !== input.command.expectedRevision) throw stale('stale choice');
    const receipt = hoopLegacyPregameChoiceReceiptSchema.parse({
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      decisionId: input.decision.decisionId,
      phase: 'postseason',
      fixtureId: input.facts.gameId,
      revisionBefore: current.revision,
      revisionAfter: current.revision + 1,
      approach: input.command.approach,
      playerId: input.applied.playerId,
      franchiseId: input.decision.franchiseId,
      applied: input.applied,
      committedAtIso: input.command.committedAtIso,
    });
    this.universe = input.universe;
    this.season = input.checkpoint;
    this.playoffGames.set(input.facts.gameId, input.facts);
    this.commands.set(input.command.commandId, {
      kind: 'pregame-choice',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async commitPlayoffBatch(
    input: HoopLegacyPlayoffBatchCommitInput,
  ): Promise<HoopLegacyPlayoffBatchCommitResult> {
    const stored = this.commands.get(input.command.commandId);
    if (stored !== undefined) {
      if (canonicalJson(stored.command) !== canonicalJson(input.command)) {
        throw conflict('playoff command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyPlayoffBatchReceipt };
    }
    const current = this.universe;
    if (current === null) throw new Error('missing universe');
    if (current.revision !== input.command.expectedRevision) throw stale('stale playoffs');
    const before = this.season?.playoffGamesPlayed ?? 0;
    const receipt = hoopLegacyPlayoffBatchReceiptSchema.parse({
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      revisionBefore: current.revision,
      revisionAfter: current.revision + 1,
      playoffGamesBefore: before,
      playoffGamesAfter: input.checkpoint.playoffGamesPlayed,
      gameIds: input.facts.map((fact) => fact.gameId),
      pendingDecisionId: input.checkpoint.pendingDecision?.decisionId ?? null,
      championFranchiseId: input.checkpoint.championFranchiseId,
      summaryId: input.checkpoint.summaryId,
      stage: input.checkpoint.stage,
      committedAtIso: input.command.committedAtIso,
    });
    this.universe = input.universe;
    this.season = input.checkpoint;
    for (const fact of input.facts) this.playoffGames.set(fact.gameId, fact);
    if (input.summary !== null) {
      this.summaries.set(`${input.summary.universeId}:${input.summary.seasonKey}`, input.summary);
    }
    this.commands.set(input.command.commandId, {
      kind: 'playoff-batch',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  commandReceipts(): readonly HoopLegacyCareerCommandReceipt[] {
    return [...this.careerCommands.values()].map((entry) => entry.receipt);
  }
}

export function createSeasonSimulators(context: EngineContext = createEngineContext()): {
  simulateSeasonBatch: (
    request: HoopLegacySeasonBatchSimulationRequest,
  ) => Promise<readonly HoopLegacySeasonBatchFixtureResult[]>;
  simulatePlayoffFixture: (
    request: ReturnType<typeof buildHoopLegacyPlayoffFixtureRequest>,
  ) => Promise<HoopLegacyPlayoffGameFacts>;
} {
  return {
    async simulateSeasonBatch(request) {
      return request.fixtures.map((entry) => {
        const fixtureRequest = buildHoopLegacySeasonFixtureRequest({
          universe: request.universe,
          fixture: entry.fixture,
          approach: entry.approach ?? null,
        });
        const simulation = simulateHoopLegacyFixture(fixtureRequest.input, context);
        return {
          facts: hoopLegacyGameFactsFromSimulation(fixtureRequest, simulation),
          approach: hoopLegacyAppliedApproachOf(simulation),
        };
      });
    },
    async simulatePlayoffFixture(request) {
      const simulation = simulateHoopLegacyFixture(request.input, context);
      return hoopLegacyPlayoffGameFactsFromSimulation(request, simulation);
    },
  };
}
