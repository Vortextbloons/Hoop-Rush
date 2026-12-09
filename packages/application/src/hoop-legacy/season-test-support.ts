/* eslint-disable @typescript-eslint/require-await -- the in-memory repository mirrors the async port */
import {
  canonicalJson,
  hoopLegacyCapBreakerSpendCommitInputSchema,
  hoopLegacyEarnedCapBreakerCommitInputSchema,
  hoopLegacyPlayoffBatchReceiptSchema,
  hoopLegacyPlaystyleCommitInputSchema,
  hoopLegacyPositionAssignmentCommitInputSchema,
  hoopLegacyPregameChoiceReceiptSchema,
  hoopLegacyRotationAuditionCommitInputSchema,
  hoopLegacySeasonBatchReceiptSchema,
  type HoopLegacyCapBreakerSpendCommitInput,
  type HoopLegacyCapBreakerSpendReceipt,
  type HoopLegacyCareerCommandReceipt,
  type HoopLegacyDraftFacts,
  type HoopLegacyEarnedCapBreakerCommitInput,
  type HoopLegacyEarnedCapBreakerReceipt,
  type HoopLegacyFixtureCommitInput,
  type HoopLegacyFixtureCommitReceipt,
  type HoopLegacyFreeAgentSigningCommitInput,
  type HoopLegacyFreeAgentSigningReceipt,
  type HoopLegacyGameFacts,
  type HoopLegacyPlayoffBatchCommitInput,
  type HoopLegacyPlayoffBatchReceipt,
  type HoopLegacyPlaystyleCommitInput,
  type HoopLegacyPlaystyleReceipt,
  type HoopLegacyPlayoffGameFacts,
  type HoopLegacyPlayoffPregameChoiceCommitInput,
  type HoopLegacyPositionAssignmentCommitInput,
  type HoopLegacyPositionAssignmentReceipt,
  type HoopLegacyPregameChoiceCommitInput,
  type HoopLegacyPregameChoiceReceipt,
  type HoopLegacyRotationAuditionCommitInput,
  type HoopLegacyRotationAuditionReceipt,
  type HoopLegacySeasonBatchCommitInput,
  type HoopLegacySeasonBatchReceipt,
  type HoopLegacySeasonCheckpoint,
  type HoopLegacySeasonEdition,
  type HoopLegacySeasonSummary,
  type HoopLegacyOffseasonCommitInput,
  type HoopLegacyOffseasonReceipt,
  type HoopLegacyStartCareerCommitInput,
  type HoopLegacyStartCareerReceipt,
  type HoopLegacyUndraftedDeclineCommitInput,
  type HoopLegacyUndraftedDeclineReceipt,
  type HoopLegacyUndraftedSigningCommitInput,
  type HoopLegacyUndraftedSigningReceipt,
  type HoopLegacyUniverse,
  type HoopLegacyUnsignedRecoveryCommitInput,
  type HoopLegacyUnsignedRecoveryReceipt,
} from '@hoop-rush/data-contracts';
import {
  createEngineContext,
  simulateHoopLegacyHealthFixture,
  type EngineContext,
} from '@hoop-rush/engine';
import { hoopLegacyFixtureSideHealth, hoopLegacyGameFactsFromSimulation } from './game.ts';
import {
  buildHoopLegacyPlayoffFixtureRequest,
  buildHoopLegacySeasonFixtureRequest,
  hoopLegacyAppliedApproachOf,
  hoopLegacyPlayoffGameFactsFromSimulation,
} from './season-game.ts';
import type {
  HoopLegacyCapBreakerSpendCommitResult,
  HoopLegacyCareerCommandLookup,
  HoopLegacyEarnedCapBreakerCommitResult,
  HoopLegacyOffseasonCommandLookup,
  HoopLegacyRotationAuditionCommitResult,
  HoopLegacyOffseasonCommitResult,
  HoopLegacyPlayoffBatchCommitResult,
  HoopLegacyPlaystyleCommitResult,
  HoopLegacyPregameChoiceCommitResult,
  HoopLegacyPositionAssignmentCommitResult,
  HoopLegacySeasonBatchCommitResult,
  HoopLegacySeasonBatchFixtureResult,
  HoopLegacySeasonBatchSimulationRequest,
  HoopLegacySeasonCommandLookup,
  HoopLegacySeasonRepositoryPort,
  HoopLegacyUndraftedDeclineCommitResult,
  HoopLegacyUnsignedRecoveryCommitResult,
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
  readonly editions = new Map<string, HoopLegacySeasonEdition>();
  readonly commands = new Map<string, HoopLegacySeasonCommandLookup>();
  readonly offseasonCommands = new Map<string, HoopLegacyOffseasonCommandLookup>();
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

  async listGameFacts(
    universeId: string,
    offset = 0,
    limit = 50,
    seasonKey?: string,
  ): Promise<HoopLegacyGameFacts[]> {
    if (this.universe?.universeId !== universeId) return [];
    const season = seasonKey ?? this.universe.seasonKey;
    return this.universe.fixtures
      .slice(offset, offset + limit)
      .map((fixture) => this.facts.get(fixture.fixtureId))
      .filter(
        (facts): facts is HoopLegacyGameFacts => facts !== undefined && facts.seasonKey === season,
      );
  }

  async listGameFactsForPlayer(
    universeId: string,
    playerId: string,
    seasonKey?: string,
  ): Promise<HoopLegacyGameFacts[]> {
    if (this.universe?.universeId !== universeId) return [];
    const season = seasonKey ?? this.universe.seasonKey;
    return [...this.facts.values()]
      .filter((facts) => facts.seasonKey === season)
      .filter((facts) =>
        [...facts.playerStats.home, ...facts.playerStats.away].some(
          (line) => line.playerId === playerId,
        ),
      )
      .sort((left, right) => left.scheduleOrder - right.scheduleOrder);
  }

  async readPlayerSeasonFacts(
    universeId: string,
    playerId: string,
  ): Promise<{
    readonly universe: HoopLegacyUniverse;
    readonly regularSeasonGames: HoopLegacyGameFacts[];
    readonly playoffGames: HoopLegacyPlayoffGameFacts[];
  } | null> {
    if (this.universe?.universeId !== universeId) return null;
    const universe = this.universe;
    return {
      universe,
      regularSeasonGames: await this.listGameFactsForPlayer(universeId, playerId),
      playoffGames: await this.listPlayoffGames(universeId, universe.seasonKey),
    };
  }

  async listPlayoffGames(
    universeId: string,
    seasonKey?: string,
  ): Promise<HoopLegacyPlayoffGameFacts[]> {
    if (this.universe?.universeId !== universeId) return [];
    return [...this.playoffGames.values()]
      .filter((facts) => seasonKey === undefined || facts.seasonKey === seasonKey)
      .sort(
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

  async commitUndraftedDecline(
    input: HoopLegacyUndraftedDeclineCommitInput,
  ): Promise<HoopLegacyUndraftedDeclineCommitResult> {
    const stored = this.careerCommands.get(input.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'undrafted-decline' ||
        canonicalJson(stored.command) !== canonicalJson(input.command)
      ) {
        throw conflict('undrafted-decline command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyUndraftedDeclineReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.command.expectedRevision)
      throw stale('stale undrafted-decline');
    this.universe = input.universe;
    this.careerCommands.set(input.command.commandId, {
      kind: 'undrafted-decline',
      command: input.command,
      receipt: input.receipt,
    });
    return { status: 'committed', receipt: input.receipt };
  }

  async commitFreeAgentSigning(input: HoopLegacyFreeAgentSigningCommitInput): Promise<{
    status: 'committed' | 'replayed';
    receipt: HoopLegacyFreeAgentSigningReceipt;
  }> {
    const stored = this.careerCommands.get(input.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'free-agent-signing' ||
        canonicalJson(stored.command) !== canonicalJson(input.command)
      ) {
        throw conflict('free-agent signing command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyFreeAgentSigningReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.command.expectedRevision)
      throw stale('stale free-agent signing');
    const career = input.universe.career ?? null;
    if (career === null) throw new Error('missing career');
    const offer = input.command.offer;
    const contractGrant = (career.capBreakerGrants ?? []).find(
      (grant) => grant.source.kind === 'contract' && grant.source.offerId === offer.offerId,
    );
    const receipt: HoopLegacyFreeAgentSigningReceipt = {
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      revisionBefore: universe.revision,
      revisionAfter: input.universe.revision,
      draftId: career.draftId,
      careerId: career.careerId,
      controlledPlayerId: career.controlledPlayerId,
      offerId: offer.offerId,
      franchiseId: offer.franchiseId,
      yearsRemaining: offer.yearsRemaining,
      annualSalary: offer.annualSalary,
      ...(contractGrant === undefined ? {} : { capBreakerGrantId: contractGrant.grantId }),
    };
    this.universe = input.universe;
    this.careerCommands.set(input.command.commandId, {
      kind: 'free-agent-signing',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async commitUnsignedRecovery(
    input: HoopLegacyUnsignedRecoveryCommitInput,
  ): Promise<HoopLegacyUnsignedRecoveryCommitResult> {
    const stored = this.careerCommands.get(input.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'unsigned-recovery' ||
        canonicalJson(stored.command) !== canonicalJson(input.command)
      ) {
        throw conflict('unsigned-recovery command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyUnsignedRecoveryReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.command.expectedRevision)
      throw stale('stale unsigned-recovery');
    this.universe = input.universe;
    this.careerCommands.set(input.command.commandId, {
      kind: 'unsigned-recovery',
      command: input.command,
      receipt: input.receipt,
    });
    return { status: 'committed', receipt: input.receipt };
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
      development: input.development?.outcome ?? null,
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

  async commitRotationAudition(
    input: HoopLegacyRotationAuditionCommitInput,
  ): Promise<HoopLegacyRotationAuditionCommitResult> {
    const validated = hoopLegacyRotationAuditionCommitInputSchema.parse(input);
    const stored = this.careerCommands.get(validated.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'rotation-audition' ||
        canonicalJson(stored.command) !== canonicalJson(validated.command)
      ) {
        throw conflict('rotation audition command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyRotationAuditionReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== validated.command.expectedRevision) {
      throw stale('stale rotation audition');
    }
    this.universe = validated.universe;
    this.careerCommands.set(validated.command.commandId, {
      kind: 'rotation-audition',
      command: validated.command,
      receipt: validated.receipt,
    });
    return { status: 'committed', receipt: validated.receipt };
  }

  async commitPositionAssignment(
    input: HoopLegacyPositionAssignmentCommitInput,
  ): Promise<HoopLegacyPositionAssignmentCommitResult> {
    const validated = hoopLegacyPositionAssignmentCommitInputSchema.parse(input);
    const stored = this.careerCommands.get(validated.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'position-assignment' ||
        canonicalJson(stored.command) !== canonicalJson(validated.command)
      ) {
        throw conflict('position assignment command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyPositionAssignmentReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== validated.command.expectedRevision) {
      throw stale('stale position assignment');
    }
    this.universe = validated.universe;
    this.careerCommands.set(validated.command.commandId, {
      kind: 'position-assignment',
      command: validated.command,
      receipt: validated.receipt,
    });
    return { status: 'committed', receipt: validated.receipt };
  }

  async commitEarnedCapBreaker(
    input: HoopLegacyEarnedCapBreakerCommitInput,
  ): Promise<HoopLegacyEarnedCapBreakerCommitResult> {
    const validated = hoopLegacyEarnedCapBreakerCommitInputSchema.parse(input);
    const stored = this.careerCommands.get(validated.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'earned-cap-breaker' ||
        canonicalJson(stored.command) !== canonicalJson(validated.command)
      ) {
        throw conflict('earned cap-breaker command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyEarnedCapBreakerReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== validated.command.expectedRevision) {
      throw stale('stale earned cap breaker');
    }
    this.universe = validated.universe;
    this.careerCommands.set(validated.command.commandId, {
      kind: 'earned-cap-breaker',
      command: validated.command,
      receipt: validated.receipt,
    });
    return { status: 'committed', receipt: validated.receipt };
  }

  async commitCapBreakerSpend(
    input: HoopLegacyCapBreakerSpendCommitInput,
  ): Promise<HoopLegacyCapBreakerSpendCommitResult> {
    const validated = hoopLegacyCapBreakerSpendCommitInputSchema.parse(input);
    const stored = this.careerCommands.get(validated.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'cap-breaker-spend' ||
        canonicalJson(stored.command) !== canonicalJson(validated.command)
      ) {
        throw conflict('cap-breaker spend command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyCapBreakerSpendReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== validated.command.expectedRevision) {
      throw stale('stale cap-breaker spend');
    }
    this.universe = validated.universe;
    this.careerCommands.set(validated.command.commandId, {
      kind: 'cap-breaker-spend',
      command: validated.command,
      receipt: validated.receipt,
    });
    return { status: 'committed', receipt: validated.receipt };
  }

  async commitPlaystyle(
    input: HoopLegacyPlaystyleCommitInput,
  ): Promise<HoopLegacyPlaystyleCommitResult> {
    const validated = hoopLegacyPlaystyleCommitInputSchema.parse(input);
    const stored = this.careerCommands.get(validated.command.commandId);
    if (stored !== undefined) {
      if (
        stored.kind !== 'playstyle' ||
        canonicalJson(stored.command) !== canonicalJson(validated.command)
      ) {
        throw conflict('playstyle command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt as HoopLegacyPlaystyleReceipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== validated.command.expectedRevision) {
      throw stale('stale playstyle update');
    }
    this.universe = validated.universe;
    this.careerCommands.set(validated.command.commandId, {
      kind: 'playstyle',
      command: validated.command,
      receipt: validated.receipt,
    });
    return { status: 'committed', receipt: validated.receipt };
  }

  async getOffseasonCommand(commandId: string): Promise<HoopLegacyOffseasonCommandLookup | null> {
    return this.offseasonCommands.get(commandId) ?? null;
  }

  async commitOffseason(
    input: HoopLegacyOffseasonCommitInput,
  ): Promise<HoopLegacyOffseasonCommitResult> {
    const stored = this.offseasonCommands.get(input.command.commandId);
    if (stored !== undefined) {
      if (canonicalJson(stored.command) !== canonicalJson(input.command)) {
        throw conflict('offseason command payload changed');
      }
      return { status: 'replayed', receipt: stored.receipt };
    }
    const universe = this.universe;
    if (universe === null) throw new Error('missing universe');
    if (universe.revision !== input.command.expectedRevision) throw stale('stale offseason');
    if (universe.seasonKey !== input.command.expectedSeasonKey) {
      throw conflict('offseason season changed');
    }
    if (this.season?.stage !== 'complete') throw conflict('season is not complete');
    const receipt: HoopLegacyOffseasonReceipt = {
      commandId: input.command.commandId,
      universeId: input.command.universeId,
      revisionBefore: universe.revision,
      revisionAfter: input.universe.revision,
      completedSeasonKey: input.edition.seasonKey,
      nextSeasonKey: input.edition.nextSeasonKey,
      editionId: input.edition.editionId,
      summaryId: input.edition.summaryId,
      championFranchiseId: input.edition.championFranchiseId,
      careerOutcome:
        input.universe.career === null || input.universe.career === undefined
          ? null
          : input.universe.career.status === 'retired'
            ? 'retired'
            : input.universe.career.status === 'active'
              ? 'active'
              : 'free-agent',
      movedPlayerIds: input.edition.moves.map((move) => move.playerId),
      retiredPlayerIds: input.edition.retirements.map((retirement) => retirement.playerId),
      rookiePlayerIds: input.edition.rookies.map((rookie) => rookie.playerId),
      committedAtIso: input.command.committedAtIso,
    };
    this.universe = input.universe;
    this.season = input.checkpoint;
    this.editions.set(`${input.command.universeId}:${input.edition.seasonKey}`, input.edition);
    this.offseasonCommands.set(input.command.commandId, {
      kind: 'offseason',
      command: input.command,
      receipt,
    });
    return { status: 'committed', receipt };
  }

  async getSeasonEdition(
    universeId: string,
    seasonKey: string,
  ): Promise<HoopLegacySeasonEdition | null> {
    return this.editions.get(`${universeId}:${seasonKey}`) ?? null;
  }

  async listSeasonEditions(
    universeId: string,
    offset = 0,
    limit = 20,
  ): Promise<HoopLegacySeasonEdition[]> {
    return [...this.editions.values()]
      .filter((edition) => edition.universeId === universeId)
      .sort((left, right) => (left.seasonKey < right.seasonKey ? -1 : 1))
      .slice(offset, offset + limit);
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
      let health = request.health ?? {};
      const results: HoopLegacySeasonBatchFixtureResult[] = [];
      for (const entry of request.fixtures) {
        const fixtureRequest = buildHoopLegacySeasonFixtureRequest({
          universe: request.universe,
          fixture: entry.fixture,
          approach: entry.approach ?? null,
          health,
          ...(request.injuryProfiles === undefined
            ? {}
            : { injuryProfiles: request.injuryProfiles }),
        });
        const outcome = simulateHoopLegacyHealthFixture(fixtureRequest.input, context, {
          dayOffset: fixtureRequest.dayOffset,
          ...(fixtureRequest.futureGameDays === undefined
            ? {}
            : { futureGameDays: fixtureRequest.futureGameDays }),
          ...(fixtureRequest.health === undefined
            ? {}
            : { health: hoopLegacyFixtureSideHealth(fixtureRequest.health, entry.fixture) }),
          ...(fixtureRequest.injuryProfiles === undefined
            ? {}
            : { injuryProfiles: fixtureRequest.injuryProfiles }),
        });
        const facts = hoopLegacyGameFactsFromSimulation(fixtureRequest, outcome);
        health = {
          ...health,
          [facts.homeFranchiseId]: facts.health.home,
          [facts.awayFranchiseId]: facts.health.away,
        };
        results.push({
          facts,
          approach: outcome.kind === 'played' ? hoopLegacyAppliedApproachOf(outcome) : null,
        });
      }
      return results;
    },
    async simulatePlayoffFixture(request) {
      const outcome = simulateHoopLegacyHealthFixture(request.input, context, {
        dayOffset: request.dayOffset,
        ...(request.futureGameDays === undefined ? {} : { futureGameDays: request.futureGameDays }),
        ...(request.health === undefined
          ? {}
          : { health: hoopLegacyFixtureSideHealth(request.health, request.fixture) }),
        ...(request.injuryProfiles === undefined ? {} : { injuryProfiles: request.injuryProfiles }),
      });
      return hoopLegacyPlayoffGameFactsFromSimulation(request, outcome);
    },
  };
}
