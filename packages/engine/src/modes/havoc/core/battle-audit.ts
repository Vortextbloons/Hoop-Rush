import type {
  HavocAuditFinding,
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
  HavocBattleTeamInput,
  HavocGameAudit,
  HavocParticipant,
  HavocTeamResult,
} from '@hoop-rush/data-contracts';
import { havocBattleResultSchema } from '@hoop-rush/data-contracts';
import { OVERTIME_PERIOD_SECONDS, REGULATION_PERIOD_SECONDS } from '../../../sim/clock.ts';
import type { SideIndex } from '../../../sim/recorder.ts';
import { havocBattleGameInputDigest } from './battle-digests.ts';
import { createLedgerAuditReader } from './battle-audit-ledger-reader.ts';
import type { AuditParticipantRecord } from './battle-audit-reader.ts';
import { auditBattleSemanticStream } from './battle-audit-semantic.ts';
import { createTapeAuditReader } from './battle-audit-tape-reader.ts';
import type { HavocBattleLedger } from './battle-ledger.ts';

const REGULATION_SECONDS = 4 * REGULATION_PERIOD_SECONDS;

type AuditParticipant = AuditParticipantRecord;

const auditParticipantCache = new WeakMap<
  HavocParticipant,
  [AuditParticipant | null, AuditParticipant | null]
>();

function auditParticipantOf(participant: HavocParticipant, side: 0 | 1): AuditParticipant {
  let bySide = auditParticipantCache.get(participant);
  if (bySide === undefined) {
    bySide = [null, null];
    auditParticipantCache.set(participant, bySide);
  }
  let cached = bySide[side];
  if (cached === null) {
    cached = {
      instanceId: participant.instanceId,
      sideIndex: side,
      kind: participant.kind,
      slot: participant.slot,
      ownerInstanceId: participant.ownerInstanceId,
      sourcePlayerId: participant.source.playerId,
      sourcePlayerVersionId: participant.source.playerVersionId,
      mutations: new Set(participant.mutationPackage.map((entry) => entry.mutationId)),
    };
    bySide[side] = cached;
  }
  return cached;
}

/**
 * Facts the recording simulation already established for its own output.
 *
 * Callers outside the simulator keep the default, independent validation: the
 * result is re-parsed and the input digest recomputed from the supplied input.
 * The simulation may pass these because it built the result through the
 * validated path and already computed the digest; the remaining checks are
 * unchanged either way.
 */
export interface HavocBattleAuditFacts {
  /** Digest already computed for exactly this input. */
  readonly inputDigest?: string;
  /** The result came straight out of the simulator's validated builder. */
  readonly resultValidated?: boolean;
}

/**
 * Shared identity, result-ledger, court-time, and rollup checks. Both the full
 * tape audit and the playback-free compact ledger audit use these unchanged.
 * Returns `null` when the result fails its schema, which stops the audit.
 */
function auditBattleIdentity(
  input: HavocBattleInput,
  result: HavocBattleResult,
  facts: HavocBattleAuditFacts,
  fail: (code: string, message: string) => void,
): Map<string, AuditParticipant> | null {
  if (facts.resultValidated !== true) {
    const parsed = havocBattleResultSchema.safeParse(result);
    if (!parsed.success) {
      fail(
        'result-schema',
        `result does not satisfy havocBattleResultSchema: ${parsed.error.issues[0]?.message ?? 'unknown'}`,
      );
      return null;
    }
  }
  if (result.gameNumber !== input.gameNumber)
    fail('input-identity', 'result game number differs from input');
  if (result.variant !== input.variant) fail('input-identity', 'result variant differs from input');
  if (result.seed !== input.seed) fail('input-identity', 'result seed differs from input');
  if (result.home.teamId !== input.home.teamId || result.away.teamId !== input.away.teamId) {
    fail('input-identity', 'result team ids differ from input');
  }
  if (
    result.home.displayName !== input.home.displayName ||
    result.away.displayName !== input.away.displayName
  ) {
    fail('input-identity', 'result team display names differ from input');
  }
  if (result.inputDigest !== (facts.inputDigest ?? havocBattleGameInputDigest(input))) {
    fail('input-digest', 'result input digest does not match the supplied input');
  }
  if (result.winner !== (result.home.points > result.away.points ? 'home' : 'away')) {
    fail('winner', 'result winner disagrees with the scoreline');
  }

  const participants = new Map<string, AuditParticipant>();
  const addTeamParticipants = (
    team: HavocTeamResult,
    sideIndex: SideIndex,
    source: HavocBattleTeamInput,
  ): void => {
    const side = sideIndex === 0 ? 0 : 1;
    for (const group of [source.starters, source.replacements, source.clones]) {
      for (const participant of group) {
        participants.set(participant.instanceId, auditParticipantOf(participant, side));
      }
    }
    for (const line of team.participants) {
      const participant = participants.get(line.instanceId);
      if (participant === undefined) {
        fail('identity', `result line ${line.instanceId} is not an input participant`);
        continue;
      }
      if (participant.sideIndex !== sideIndex) {
        fail('identity', `result line ${line.instanceId} is on the wrong side`);
      }
      if (participant.kind !== line.kind)
        fail('identity', `result line ${line.instanceId} kind mismatch`);
      if (participant.slot !== line.slot)
        fail('identity', `result line ${line.instanceId} slot mismatch`);
      if (participant.ownerInstanceId !== line.ownerInstanceId) {
        fail('identity', `result line ${line.instanceId} owner mismatch`);
      }
      if (participant.sourcePlayerId !== line.sourcePlayerId) {
        fail('identity', `result line ${line.instanceId} source player mismatch`);
      }
      if (participant.sourcePlayerVersionId !== line.sourcePlayerVersionId) {
        fail('identity', `result line ${line.instanceId} source version mismatch`);
      }
      if (line.kind === 'clone' && line.ownerInstanceId === null) {
        fail('identity', `clone line ${line.instanceId} has no owner`);
      }
    }
  };
  addTeamParticipants(result.home, 0, input.home);
  addTeamParticipants(result.away, 1, input.away);
  for (const starter of input.home.starters) {
    if (!result.home.participants.some((line) => line.instanceId === starter.instanceId)) {
      fail('identity', `home starter ${starter.instanceId} missing from the result`);
    }
  }
  for (const starter of input.away.starters) {
    if (!result.away.participants.some((line) => line.instanceId === starter.instanceId)) {
      fail('identity', `away starter ${starter.instanceId} missing from the result`);
    }
  }

  checkResultInternals(result, fail);

  const overtimePeriods = Math.max(0, result.home.periods.length - 4);
  const gameSeconds = REGULATION_SECONDS + overtimePeriods * OVERTIME_PERIOD_SECONDS;
  checkCourtTime(result, gameSeconds, fail);

  for (const rollup of result.rollups) {
    if (!participants.has(rollup.ownerInstanceId)) {
      fail('rollup', `rollup owner ${rollup.ownerInstanceId} is not a participant`);
    } else if (!participants.get(rollup.ownerInstanceId)?.mutations.has(rollup.mutationId)) {
      fail('rollup', `rollup ${rollup.mutationId} owner does not own the mutation`);
    }
  }
  return participants;
}

export function auditHavocBattleGame(
  input: HavocBattleInput,
  result: HavocBattleResult,
  tape?: HavocBattleTape,
  facts: HavocBattleAuditFacts = {},
): HavocGameAudit {
  const findings: HavocAuditFinding[] = [];
  const fail = (code: string, message: string): void => {
    if (findings.length < 200) findings.push({ code, message: message.slice(0, 512) });
  };

  const participants = auditBattleIdentity(input, result, facts, fail);
  if (participants === null) return { ok: false, findings };

  if (tape !== undefined) {
    if (tape.gameNumber !== input.gameNumber)
      fail('tape-identity', 'tape game number differs from input');
    if (tape.variant !== input.variant) fail('tape-identity', 'tape variant differs from input');
    if (tape.seed !== input.seed) fail('tape-identity', 'tape seed differs from input');
    auditBattleSemanticStream(
      createTapeAuditReader(input, tape, result, participants),
      result,
      input,
      fail,
    );
  }

  return { ok: findings.length === 0, findings };
}

/**
 * Audits the kernel's compact numeric ledger directly. It performs exactly the
 * checks the full tape audit performs, but without materializing typed event or
 * scoring objects. Used only by callers that never deliver a playback tape.
 */
export function auditHavocBattleLedger(
  input: HavocBattleInput,
  result: HavocBattleResult,
  ledger: HavocBattleLedger,
  facts: HavocBattleAuditFacts = {},
): HavocGameAudit {
  const findings: HavocAuditFinding[] = [];
  const fail = (code: string, message: string): void => {
    if (findings.length < 200) findings.push({ code, message: message.slice(0, 512) });
  };

  const participants = auditBattleIdentity(input, result, facts, fail);
  if (participants === null) return { ok: false, findings };

  auditBattleSemanticStream(createLedgerAuditReader(ledger, result), result, input, fail);

  return { ok: findings.length === 0, findings };
}

function checkResultInternals(
  result: HavocBattleResult,
  fail: (code: string, message: string) => void,
): void {
  for (const team of [result.home, result.away]) {
    const periodSum = team.periods.reduce((sum, points) => sum + points, 0);
    if (periodSum !== team.points) {
      fail(
        'period-ledger',
        `${team.side} period totals ${String(periodSum)} != team points ${String(team.points)}`,
      );
    }
    const participantPoints = team.participants.reduce((sum, line) => sum + line.points, 0);
    if (participantPoints + team.teamBonusPoints !== team.points) {
      fail(
        'points-ledger',
        `${team.side} participant points ${String(participantPoints)} + bonus ${String(team.teamBonusPoints)} != team points ${String(team.points)}`,
      );
    }
    for (const line of team.participants) {
      if (line.fieldGoals.made > line.fieldGoals.attempted) {
        fail('counts', `${line.instanceId} made field goals exceed attempts`);
      }
      if (line.threes.made > line.threes.attempted)
        fail('counts', `${line.instanceId} made threes exceed attempts`);
      if (line.threes.made > line.fieldGoals.made)
        fail('counts', `${line.instanceId} made threes exceed field goals`);
      if (line.freeThrows.made > line.freeThrows.attempted) {
        fail('counts', `${line.instanceId} made free throws exceed attempts`);
      }
      if (line.rebounds.offensive + line.rebounds.defensive !== line.rebounds.total) {
        fail('counts', `${line.instanceId} rebound buckets do not sum to the total`);
      }
      if (line.secondsPlayed < 0) fail('court-time', `${line.instanceId} has negative seconds`);
      if (line.minutes !== Math.round(line.secondsPlayed / 60)) {
        fail('court-time', `${line.instanceId} minutes disagree with seconds`);
      }
      if (line.chargedFouls > line.fouls) {
        fail('fouls', `${line.instanceId} charged fouls exceed committed fouls`);
      }
      const nominal =
        (line.fieldGoals.made - line.threes.made) * 2 + line.threes.made * 3 + line.freeThrows.made;
      if (line.adjustments !== line.points - nominal) {
        fail('points-ledger', `${line.instanceId} adjustments disagree with points minus nominal`);
      }
    }
    const nominal =
      (team.fieldGoals.made - team.threes.made) * 2 + team.threes.made * 3 + team.freeThrows.made;
    if (team.adjustments !== team.points - nominal) {
      fail('points-ledger', `${team.side} adjustments disagree with points minus nominal`);
    }
    const lineMadeFg = team.participants.reduce((sum, line) => sum + line.fieldGoals.made, 0);
    const lineMadeThree = team.participants.reduce((sum, line) => sum + line.threes.made, 0);
    const lineMadeFt = team.participants.reduce((sum, line) => sum + line.freeThrows.made, 0);
    const lineFga = team.participants.reduce((sum, line) => sum + line.fieldGoals.attempted, 0);
    const lineTpa = team.participants.reduce((sum, line) => sum + line.threes.attempted, 0);
    const lineFta = team.participants.reduce((sum, line) => sum + line.freeThrows.attempted, 0);
    if (lineMadeFg !== team.fieldGoals.made || lineFga !== team.fieldGoals.attempted) {
      fail('counts', `${team.side} participant field goals disagree with the team line`);
    }
    if (lineMadeThree !== team.threes.made || lineTpa !== team.threes.attempted) {
      fail('counts', `${team.side} participant threes disagree with the team line`);
    }
    if (lineMadeFt !== team.freeThrows.made || lineFta !== team.freeThrows.attempted) {
      fail('counts', `${team.side} participant free throws disagree with the team line`);
    }
  }
}

function checkCourtTime(
  result: HavocBattleResult,
  gameSeconds: number,
  fail: (code: string, message: string) => void,
): void {
  for (const team of [result.home, result.away]) {
    let cloneSeconds = 0;
    let totalSeconds = 0;
    let nonCloneSeconds = 0;
    for (const line of team.participants) {
      if (line.secondsPlayed > gameSeconds) {
        fail('court-time', `${line.instanceId} played more than the game duration`);
      }
      totalSeconds += line.secondsPlayed;
      if (line.kind === 'clone') cloneSeconds += line.secondsPlayed;
      else nonCloneSeconds += line.secondsPlayed;
    }
    if (team.courtSeconds !== 5 * gameSeconds + cloneSeconds) {
      fail(
        'court-time',
        `${team.side} court seconds ${String(team.courtSeconds)} != 5*game + clone seconds (${String(5 * gameSeconds + cloneSeconds)})`,
      );
    }
    if (totalSeconds !== team.courtSeconds) {
      fail(
        'court-time',
        `${team.side} participant seconds ${String(totalSeconds)} != team court seconds`,
      );
    }
    if (nonCloneSeconds !== 5 * gameSeconds) {
      fail(
        'court-time',
        `${team.side} non-clone seconds ${String(nonCloneSeconds)} != 5*game seconds`,
      );
    }
  }
}
