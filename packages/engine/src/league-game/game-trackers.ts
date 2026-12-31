import type { SimulationPlayer } from '@hoop-rush/data-contracts';
import { GameRecorder, type SideIndex } from '../sim/recorder.ts';
import {
  applyLineupPairDeltas,
  lineupFactKey,
  lineupPairAccumulatorFor,
  lineupPairFactOf,
  sortedLineupIds,
  type FullCourtLineupPairAccumulator,
  type FullCourtLineupRowAccumulator,
} from './lineup-facts.ts';
import type {
  FullCourtGameLineupFacts,
  FullCourtGameResult,
  FullCourtLineupFactRow,
  FullCourtTapePlayerDelta,
  FullCourtTeamResult,
} from './game-runtime.ts';

const homeIdSetCache = new WeakMap<readonly string[], ReadonlySet<string>>();
function homeIdSetFor(sortedIds: readonly string[]): ReadonlySet<string> {
  let cached = homeIdSetCache.get(sortedIds);
  if (cached === undefined) {
    cached = new Set(sortedIds);
    homeIdSetCache.set(sortedIds, cached);
  }
  return cached;
}

interface OpponentLineupFactRow {
  readonly key: string;
  readonly playerIds: readonly string[];
  pointsAgainst: number;
  defensivePossessions: number;
}

/** The only per-player stat changes lineup-pair facts accumulate. */
export interface LightTripDelta {
  readonly playerId: string;
  readonly fga: number;
  readonly fta: number;
  readonly assists: number;
  readonly turnovers: number;
}

export class LineupFactTracker {
  private readonly rows: [Map<string, OpponentLineupFactRow>, Map<string, OpponentLineupFactRow>] = [
    new Map<string, OpponentLineupFactRow>(),
    new Map<string, OpponentLineupFactRow>(),
  ];
  private readonly scores: [number, number] = [0, 0];
  private readonly pairRows = new Map<string, FullCourtLineupPairAccumulator>();
  // Consecutive trips usually repeat the same on-court units; reuse the
  // accumulator (and its home-id set) while the unit arrays are unchanged
  // instead of re-sorting ids and rebuilding lookup keys every trip.
  private lastPairHomeUnit: readonly string[] | null = null;
  private lastPairAwayUnit: readonly string[] | null = null;
  private lastPair: FullCourtLineupPairAccumulator | null = null;
  private lastHomeIds: ReadonlySet<string> | null = null;
  private lastRowUnit: [readonly string[] | null, readonly string[] | null] = [null, null];
  private lastRow: [OpponentLineupFactRow | null, OpponentLineupFactRow | null] = [null, null];

  recordTrip(
    homeUnit: readonly string[],
    awayUnit: readonly string[],
    offense: SideIndex,
    ended: boolean,
    homeScore: number,
    awayScore: number,
    deltas?: readonly FullCourtTapePlayerDelta[],
  ): void {
    const pair = this.recordTripCore(homeUnit, awayUnit, offense, ended, homeScore, awayScore);
    if (deltas !== undefined) applyLineupPairDeltas(pair, homeUnit, deltas);
  }

  /** Facts-only path: applies light deltas (see TripDeltaTracker.captureLight). */
  recordTripLight(
    homeUnit: readonly string[],
    awayUnit: readonly string[],
    offense: SideIndex,
    ended: boolean,
    homeScore: number,
    awayScore: number,
    deltas?: readonly LightTripDelta[],
  ): void {
    const pair = this.recordTripCore(homeUnit, awayUnit, offense, ended, homeScore, awayScore);
    if (deltas === undefined) return;
    const homeIds = this.lastHomeIds;
    for (const delta of deltas) {
      if (homeIds !== null && homeIds.has(delta.playerId)) {
        pair.homeFga += delta.fga;
        pair.homeFta += delta.fta;
        pair.homeTurnovers += delta.turnovers;
        pair.homeAssists += delta.assists;
      } else {
        pair.awayFga += delta.fga;
        pair.awayFta += delta.fta;
        pair.awayTurnovers += delta.turnovers;
        pair.awayAssists += delta.assists;
      }
    }
  }

  private recordTripCore(
    homeUnit: readonly string[],
    awayUnit: readonly string[],
    offense: SideIndex,
    ended: boolean,
    homeScore: number,
    awayScore: number,
  ): FullCourtLineupPairAccumulator {
    const homeDelta = homeScore - this.scores[0];
    const awayDelta = awayScore - this.scores[1];
    this.scores[0] = homeScore;
    this.scores[1] = awayScore;
    const pair = this.pairFor(homeUnit, awayUnit);
    pair.homePoints += homeDelta;
    pair.awayPoints += awayDelta;
    if (homeDelta !== 0) this.rowFor(1, awayUnit).pointsAgainst += homeDelta;
    if (awayDelta !== 0) this.rowFor(0, homeUnit).pointsAgainst += awayDelta;
    if (ended) {
      if (offense === 0) {
        pair.homePossessions += 1;
        this.rowFor(1, awayUnit).defensivePossessions += 1;
      } else {
        pair.awayPossessions += 1;
        this.rowFor(0, homeUnit).defensivePossessions += 1;
      }
    }
    return pair;
  }

  recordTechnical(homeUnit: readonly string[], awayUnit: readonly string[], side: SideIndex, made: boolean): void {
    if (!made) return;
    const pair = this.pairFor(homeUnit, awayUnit);
    if (side === 0) {
      pair.homePoints += 1;
      this.rowFor(1, awayUnit).pointsAgainst += 1;
    } else {
      pair.awayPoints += 1;
      this.rowFor(0, homeUnit).pointsAgainst += 1;
    }
    this.scores[side] += 1;
  }

  finish(result: FullCourtGameResult): FullCourtGameLineupFacts {
    return {
      home: this.sideFacts(result.home, 0),
      away: this.sideFacts(result.away, 1),
      pairs: [...this.pairRows.values()].map(lineupPairFactOf),
    };
  }

  private pairFor(homeUnit: readonly string[], awayUnit: readonly string[]): FullCourtLineupPairAccumulator {
    if (this.lastPair !== null && this.lastPairHomeUnit === homeUnit && this.lastPairAwayUnit === awayUnit) {
      return this.lastPair;
    }
    const pair = this.pairRow(homeUnit, awayUnit);
    this.lastPair = pair;
    this.lastPairHomeUnit = homeUnit;
    this.lastPairAwayUnit = awayUnit;
    this.lastHomeIds = homeIdSetFor(pair.homePlayerIds);
    return pair;
  }

  private pairRow(homeUnit: readonly string[], awayUnit: readonly string[]): FullCourtLineupPairAccumulator {
    return lineupPairAccumulatorFor(this.pairRows, lineupFactKey(homeUnit), lineupFactKey(awayUnit), homeUnit, awayUnit);
  }

  private rowFor(side: SideIndex, playerIds: readonly string[]): OpponentLineupFactRow {
    if (this.lastRowUnit[side] === playerIds && this.lastRow[side] !== null) {
      return this.lastRow[side] as OpponentLineupFactRow;
    }
    const row = this.row(side, playerIds);
    this.lastRowUnit[side] = playerIds;
    this.lastRow[side] = row;
    return row;
  }

  private row(side: SideIndex, playerIds: readonly string[]): OpponentLineupFactRow {
    const key = lineupFactKey(playerIds);
    const rows = this.rows[side];
    const existing = rows.get(key);
    if (existing !== undefined) return existing;
    const created: OpponentLineupFactRow = { key, playerIds: sortedLineupIds(playerIds), pointsAgainst: 0, defensivePossessions: 0 };
    rows.set(key, created);
    return created;
  }

  private sideFacts(team: FullCourtTeamResult, side: SideIndex): FullCourtLineupFactRow[] {
    const rows = new Map<string, FullCourtLineupRowAccumulator>();
    for (const stint of team.stints) {
      const key = lineupFactKey(stint.playerIds);
      let row = rows.get(key);
      if (row === undefined) {
        row = {
          key,
          playerIds: sortedLineupIds(stint.playerIds),
          seconds: 0,
          offensivePossessions: 0,
          defensivePossessions: 0,
          pointsFor: 0,
          pointsAgainst: 0,
        };
        rows.set(key, row);
      }
      row.seconds += stint.seconds;
      row.pointsFor += stint.points;
      row.offensivePossessions += stint.possessions;
    }
    for (const tracked of this.rows[side].values()) {
      let row = rows.get(tracked.key);
      if (row === undefined) {
        row = {
          key: tracked.key,
          playerIds: tracked.playerIds,
          seconds: 0,
          offensivePossessions: 0,
          defensivePossessions: 0,
          pointsFor: 0,
          pointsAgainst: 0,
        };
        rows.set(tracked.key, row);
      }
      row.pointsAgainst += tracked.pointsAgainst;
      row.defensivePossessions += tracked.defensivePossessions;
    }
    return [...rows.values()].map((row) => ({
      playerIds: row.playerIds,
      seconds: row.seconds,
      offensivePossessions: row.offensivePossessions,
      defensivePossessions: row.defensivePossessions,
      pointsFor: row.pointsFor,
      pointsAgainst: row.pointsAgainst,
    }));
  }
}

export class TripDeltaTracker {
  readonly #previous: readonly [Int32Array, Int32Array];
  readonly #previousLight: readonly [Int32Array, Int32Array];
  readonly #playerIds: readonly [readonly SimulationPlayer['playerId'][], readonly SimulationPlayer['playerId'][]];

  constructor(rosters: readonly [readonly SimulationPlayer[], readonly SimulationPlayer[]]) {
    this.#previous = [new Int32Array(rosters[0].length * 14), new Int32Array(rosters[1].length * 14)];
    this.#previousLight = [new Int32Array(rosters[0].length * 4), new Int32Array(rosters[1].length * 4)];
    this.#playerIds = [rosters[0].map((player) => player.playerId), rosters[1].map((player) => player.playerId)];
  }

  /**
   * Facts-only capture: tracks just the four counters lineup pairs
   * accumulate (field-goal/free-throw attempts, assists, turnovers), so it
   * reads and compares 4 fields per player instead of all 14 and never
   * allocates a 14-wide delta line. A tracker instance serves one capture
   * mode per game; light and full snapshots are independent.
   */
  captureLight(recorder: GameRecorder): readonly LightTripDelta[] | undefined {
    let deltas: LightTripDelta[] | undefined;
    for (let side = 0; side < 2; side += 1) {
      const sideIndex = side as 0 | 1;
      const players = recorder.players[sideIndex];
      const prev = this.#previousLight[sideIndex];
      const ids = this.#playerIds[sideIndex];
      const active = recorder.activeRosterIndices(sideIndex);
      for (let slot = 0; slot < active.length; slot += 1) {
        const index = active[slot]!;
        const player = players[index];
        const playerId = ids[index];
        if (player === undefined || playerId === undefined) continue;
        const base = index * 4;
        const fga = player.fieldGoalAttempts;
        const fta = player.freeThrowAttempts;
        const assists = player.assists;
        const turnovers = player.turnovers;
        if (fga === prev[base] && fta === prev[base + 1] && assists === prev[base + 2] && turnovers === prev[base + 3]) {
          continue;
        }
        const delta: LightTripDelta = {
          playerId,
          fga: fga - (prev[base] ?? 0),
          fta: fta - (prev[base + 1] ?? 0),
          assists: assists - (prev[base + 2] ?? 0),
          turnovers: turnovers - (prev[base + 3] ?? 0),
        };
        prev[base] = fga;
        prev[base + 1] = fta;
        prev[base + 2] = assists;
        prev[base + 3] = turnovers;
        if (deltas === undefined) deltas = [];
        deltas.push(delta);
      }
    }
    return deltas;
  }

  capture(recorder: GameRecorder): readonly FullCourtTapePlayerDelta[] | undefined {
    let deltas: FullCourtTapePlayerDelta[] | undefined;
    for (let side = 0; side < 2; side += 1) {
      const players = recorder.players[side as 0 | 1];
      const prev = this.#previous[side as 0 | 1];
      const ids = this.#playerIds[side as 0 | 1];
      for (let index = 0; index < players.length; index += 1) {
        const player = players[index];
        const playerId = ids[index];
        if (player === undefined || playerId === undefined) continue;
        const base = index * 14;
        const c0 = player.points;
        const c1 = player.fieldGoalMakes;
        const c2 = player.fieldGoalAttempts;
        const c3 = player.threeMakes;
        const c4 = player.threeAttempts;
        const c5 = player.freeThrowMakes;
        const c6 = player.freeThrowAttempts;
        const c7 = player.offensiveRebounds;
        const c8 = player.defensiveRebounds;
        const c9 = player.assists;
        const c10 = player.steals;
        const c11 = player.blocks;
        const c12 = player.turnovers;
        const c13 = player.fouls;
        if (
          c0 === prev[base] &&
          c1 === prev[base + 1] &&
          c2 === prev[base + 2] &&
          c3 === prev[base + 3] &&
          c4 === prev[base + 4] &&
          c5 === prev[base + 5] &&
          c6 === prev[base + 6] &&
          c7 === prev[base + 7] &&
          c8 === prev[base + 8] &&
          c9 === prev[base + 9] &&
          c10 === prev[base + 10] &&
          c11 === prev[base + 11] &&
          c12 === prev[base + 12] &&
          c13 === prev[base + 13]
        ) {
          continue;
        }
        const line: FullCourtTapePlayerDelta['line'] = [
          c0 - (prev[base] ?? 0),
          c1 - (prev[base + 1] ?? 0),
          c2 - (prev[base + 2] ?? 0),
          c3 - (prev[base + 3] ?? 0),
          c4 - (prev[base + 4] ?? 0),
          c5 - (prev[base + 5] ?? 0),
          c6 - (prev[base + 6] ?? 0),
          c7 - (prev[base + 7] ?? 0),
          c8 - (prev[base + 8] ?? 0),
          c9 - (prev[base + 9] ?? 0),
          c10 - (prev[base + 10] ?? 0),
          c11 - (prev[base + 11] ?? 0),
          c12 - (prev[base + 12] ?? 0),
          c13 - (prev[base + 13] ?? 0),
        ];
        prev[base] = c0;
        prev[base + 1] = c1;
        prev[base + 2] = c2;
        prev[base + 3] = c3;
        prev[base + 4] = c4;
        prev[base + 5] = c5;
        prev[base + 6] = c6;
        prev[base + 7] = c7;
        prev[base + 8] = c8;
        prev[base + 9] = c9;
        prev[base + 10] = c10;
        prev[base + 11] = c11;
        prev[base + 12] = c12;
        prev[base + 13] = c13;
        if (deltas === undefined) deltas = [];
        deltas.push({ playerId, line });
      }
    }
    return deltas;
  }
}
