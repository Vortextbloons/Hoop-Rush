import type {
  HavocBattleEvent,
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleScoringEntry,
  HavocBattleTape,
  HavocEvent,
  HavocGameInput,
  HavocGameResult,
  HavocGameTape,
  HavocHomeAway,
  HavocScoringEntry,
} from '@hoop-rush/data-contracts';
import {
  havocBattleInputSchema,
  havocBattleResultSchema,
  havocBattleTapeSchema,
  havocGameResultSchema,
  havocGameTapeSchema,
} from '@hoop-rush/data-contracts';

function oppositeSide(side: HavocHomeAway): HavocHomeAway {
  return side === 'home' ? 'away' : 'home';
}

function soloToBattleSideMapper(humanSide: HavocHomeAway): (side: string) => string {
  return (side) => (side === 'human' ? humanSide : oppositeSide(humanSide));
}

function battleToSoloSideMapper(humanSide: HavocHomeAway): (side: string) => string {
  return (side) => (side === humanSide ? 'human' : 'opponent');
}

function relabelEvent(
  event: HavocEvent | HavocBattleEvent,
  mapSide: (side: string) => string,
): Record<string, unknown> {
  const record: Record<string, unknown> = { ...event };
  if ('side' in event) record.side = mapSide(event.side);
  if ('offenseSide' in event) record.offenseSide = mapSide(event.offenseSide);
  return record;
}

function relabelScoringEntry(
  entry: HavocScoringEntry | HavocBattleScoringEntry,
  mapSide: (side: string) => string,
): Record<string, unknown> {
  return { ...entry, side: mapSide(entry.side) };
}

export function soloToBattleInput(input: HavocGameInput): HavocBattleInput {
  return havocBattleInputSchema.parse(soloToBattleInputValidated(input));
}

export function soloToBattleInputValidated(input: HavocGameInput): HavocBattleInput {
  const { humanSide: _humanSide, home, away, ...rest } = input;
  void _humanSide;
  return {
    ...rest,
    home: { ...home, side: 'home' },
    away: { ...away, side: 'away' },
  };
}

export function battleToSoloResultValidated(
  result: HavocBattleResult,
  humanSide: HavocHomeAway,
  inputDigest: string,
): HavocGameResult {
  const mapSide = battleToSoloSideMapper(humanSide);
  return {
    ...result,
    humanSide,
    inputDigest,
    rollups: result.rollups.map((rollup) => ({ ...rollup, side: mapSide(rollup.side) })),
  } as HavocGameResult;
}

export function battleToSoloResult(
  result: HavocBattleResult,
  humanSide: HavocHomeAway,
  inputDigest: string,
): HavocGameResult {
  return havocGameResultSchema.parse(battleToSoloResultValidated(result, humanSide, inputDigest));
}

export function soloToBattleResult(
  result: HavocGameResult,
  humanSide: HavocHomeAway,
  inputDigest: string,
): HavocBattleResult {
  const mapSide = soloToBattleSideMapper(humanSide);
  return havocBattleResultSchema.parse({
    ...result,
    inputDigest,
    rollups: result.rollups.map((rollup) => ({ ...rollup, side: mapSide(rollup.side) })),
  });
}

function relabeledTape(
  tape: HavocGameTape | HavocBattleTape,
  mapSide: (side: string) => string,
): {
  schemaVersion: number;
  gameNumber: number;
  variant: string;
  seed: string;
  events: Array<Record<string, unknown>>;
  scoring: Array<Record<string, unknown>>;
} {
  return {
    ...tape,
    events: tape.events.map((event) => relabelEvent(event, mapSide)),
    scoring: tape.scoring.map((entry) => relabelScoringEntry(entry, mapSide)),
  };
}

export function battleToSoloTapeValidated(
  tape: HavocBattleTape,
  humanSide: HavocHomeAway,
): HavocGameTape {
  return relabeledTape(tape, battleToSoloSideMapper(humanSide)) as unknown as HavocGameTape;
}

export function battleToSoloTape(tape: HavocBattleTape, humanSide: HavocHomeAway): HavocGameTape {
  const relabeled = relabeledTape(tape, battleToSoloSideMapper(humanSide));
  const parsed = havocGameTapeSchema.safeParse(relabeled);
  return parsed.success ? parsed.data : (relabeled as unknown as HavocGameTape);
}

export function soloToBattleTape(tape: HavocGameTape, humanSide: HavocHomeAway): HavocBattleTape {
  const relabeled = relabeledTape(tape, soloToBattleSideMapper(humanSide));
  const parsed = havocBattleTapeSchema.safeParse(relabeled);
  return parsed.success ? parsed.data : (relabeled as unknown as HavocBattleTape);
}
