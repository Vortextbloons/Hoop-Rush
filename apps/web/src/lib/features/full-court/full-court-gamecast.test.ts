import { expect, test } from 'bun:test';
import type { FullCourtCoachingRule, FullCourtTapeEvent } from '@hoop-rush/data-contracts';
import {
  buildFullCourtGameReport,
  createEngineContext,
  fullCourtRegularSeasonGameInput,
  simulateRecordedFullCourtGame,
  unitNameForPlayerIds,
} from '@hoop-rush/engine';
import {
  fullCourtTestInput,
  fullCourtTestRoster,
} from '../../../../../../packages/engine/src/modes/full-court/game-test-support.ts';
import { render } from 'svelte/server';
import FullCourtGamecast from './FullCourtGamecast.svelte';
import {
  fullCourtBestLineup,
  fullCourtGamecastFold,
  fullCourtPossessionCursor,
  fullCourtRecapGame,
  fullCourtRotationSummary,
  fullCourtSubstitutionReasonLabel,
} from './full-court-gamecast.ts';
import { fullCourtTestSeasonLock } from './full-court-test-support.ts';

type Fixture = ReturnType<typeof fullCourtTestSeasonLock>['season']['games'][number];
type Simulated = ReturnType<typeof simulateRecordedFullCourtGame>;

function playedGameFor(fixture: Fixture, { result, tape }: Simulated) {
  const health = (teamId: string) => ({
    version: 'full-court-health-v1' as const,
    teamId,
    throughDay: fixture.dayOffset,
    players: {},
  });
  return {
    kind: 'played' as const,
    result,
    tape,
    health: { home: health(fixture.homeTeamId), away: health(fixture.awayTeamId) },
    injuries: [],
  };
}

function simulateFixture(
  season: ReturnType<typeof fullCourtTestSeasonLock>['season'],
  fixture: Fixture,
) {
  const input = fullCourtRegularSeasonGameInput(season, fixture.gameId);
  return { input, ...simulateRecordedFullCourtGame(input, createEngineContext()) };
}

const { season } = fullCourtTestSeasonLock();
const openingFixture = season.games[0];
if (openingFixture === undefined) throw new Error('Expected an opening fixture');
const opening = { fixture: openingFixture, ...simulateFixture(season, openingFixture) };
const userFixture = season.games.find(
  (game) => game.homeTeamId === season.userTeamId || game.awayTeamId === season.userTeamId,
);
if (userFixture === undefined) throw new Error('Expected a user fixture');
const user = {
  fixture: userFixture,
  ...simulateFixture(season, userFixture),
  side: userFixture.homeTeamId === season.userTeamId ? ('home' as const) : ('away' as const),
};

test('projects the recorded tape to active fives and possession cursors', () => {
  const { result, tape } = opening;
  const fold = fullCourtGamecastFold({ result, tape });
  expect(fold.viewAt(0).frame).toMatchObject({ homeScore: 0, awayScore: 0, clockSeconds: 720 });
  expect(fold.viewAt(tape.length).frame).toMatchObject({
    homeScore: result.home.box.points,
    awayScore: result.away.box.points,
    clockSeconds: 0,
  });
  const homeIds = new Set<string>(result.home.players.map((player) => player.playerId));
  const awayIds = new Set<string>(result.away.players.map((player) => player.playerId));
  let hasSubstitutionCaption = false;
  for (const [index, event] of tape.entries()) {
    const frame = fold.viewAt(index + 1).frame;
    if (event.kind === 'substitution') {
      hasSubstitutionCaption ||= frame.caption?.includes(' replaces ') === true;
    } else if (event.kind === 'trip') {
      expect(frame).toMatchObject({ homeUnit: event.homeUnit, awayUnit: event.awayUnit });
      expect(event.homeUnit.every((id) => homeIds.has(id))).toBe(true);
      expect(event.awayUnit.every((id) => awayIds.has(id))).toBe(true);
    }
  }
  expect(hasSubstitutionCaption).toBe(true);

  const completed = tape.flatMap((event, index) =>
    event.kind === 'trip' && event.ended ? [index + 1] : [],
  );
  expect(completed.length).toBeGreaterThan(2);
  let cursor = 0;
  for (const next of completed) {
    expect(fullCourtPossessionCursor(tape, cursor, 1)).toBe(next);
    expect(fullCourtPossessionCursor(tape, next, -1)).toBe(cursor);
    expect(fold.viewAt(next).frame.homeUnit).toHaveLength(5);
    expect(fold.viewAt(next).frame.awayUnit).toHaveLength(5);
    cursor = next;
  }
  expect(fullCourtPossessionCursor(tape, cursor, 1)).toBe(tape.length);
});

test('matches named units only for the recorded five', () => {
  const { input } = opening;
  const openingFive = input.home.roster.slice(0, 5).map((player) => player.playerId);
  const unit = { name: 'Opening Five', playerIds: openingFive };
  const { result } = simulateRecordedFullCourtGame(
    { ...input, home: { ...input.home, rotation: { ...input.home.rotation, units: [unit] } } },
    createEngineContext(),
  );
  const homeIds = result.home.players.map((player) => player.playerId);
  expect(unitNameForPlayerIds(result.home.units, homeIds, openingFive)).toBe('Opening Five');
  expect(
    unitNameForPlayerIds(result.home.units, homeIds, [
      ...openingFive.slice(0, 4),
      result.home.players[5]?.playerId ?? '',
    ]),
  ).toBeNull();
});

test('labels substitution reasons and maps coach-rule tape captions', () => {
  expect(fullCourtSubstitutionReasonLabel('injury')).toBe('injury');
  expect(fullCourtSubstitutionReasonLabel('coach-rule')).toBe('coach rule');
  expect(fullCourtSubstitutionReasonLabel('minute-target')).toBe('minute target');
  const { input } = opening;
  const ids = input.home.roster.map((player) => player.playerId);
  const rules: FullCourtCoachingRule[] = [
    {
      ruleId: 'gamecast-closing',
      kind: 'closing-lineup',
      secondsRemainingMax: 48 * 60,
      scoreMarginMax: 40,
      lineup: ids.slice(3, 8),
    },
  ];
  const { result, tape } = simulateRecordedFullCourtGame(
    { ...input, home: { ...input.home, rotation: { startingFive: ids.slice(0, 5), rules } } },
    createEngineContext(),
  );
  const coachTape = tape.map((event) =>
    event.kind === 'substitution' ? { ...event, reason: 'coach-rule' as const } : event,
  );
  const fold = fullCourtGamecastFold({ result, tape: coachTape });
  let substitutions = 0;
  for (const [index, event] of coachTape.entries()) {
    if (event.kind !== 'substitution') continue;
    substitutions += 1;
    expect(fold.viewAt(index + 1).frame.caption).toContain('coach rule');
  }
  expect(substitutions).toBeGreaterThan(0);
  const finalFrame = fold.viewAt(coachTape.length).frame;
  expect(finalFrame).toMatchObject({
    homeScore: result.home.box.points,
    awayScore: result.away.box.points,
  });
  expect(finalFrame.homeUnit).toEqual(result.home.stints.at(-1)?.playerIds ?? []);
});

test('captions simultaneous split scoring from signed tape events', () => {
  const { result } = simulateRecordedFullCourtGame(
    fullCourtTestInput({
      seed: 'gc-split-score',
      homeRoster: fullCourtTestRoster('gc-home', 8),
      awayRoster: fullCourtTestRoster('gc-away', 8),
    }),
    createEngineContext(),
  );
  const base = {
    kind: 'trip' as const,
    period: 0,
    secondsElapsed: 20,
    offense: 0 as const,
    ended: true,
    nextPossessionStart: 'madeBasket' as const,
    homeUnit: [...(result.home.stints[0]?.playerIds ?? [])],
    awayUnit: [...(result.away.stints[0]?.playerIds ?? [])],
  };
  const framedTape: FullCourtTapeEvent[] = [
    { ...base, clockSeconds: 700, homeScore: 1, awayScore: 1 },
    { ...base, clockSeconds: 680, offense: 1, homeScore: 0, awayScore: 1 },
  ];
  const fold = fullCourtGamecastFold({ result, tape: framedTape });
  expect(fold.viewAt(1).frame.caption).toBe(
    `${result.home.displayName} scores 1 point · ${result.away.displayName} scores 1 point`,
  );
  expect(fold.viewAt(2).frame.caption).toBe(`${result.home.displayName} loses 1 point`);
});

test('opens the broadcast at tipoff and folds live lines as the cursor advances', () => {
  const { result, tape, side } = user;
  const game = playedGameFor(user.fixture, { result, tape });
  expect(tape.some((event) => event.kind === 'trip' && event.deltas !== undefined)).toBe(true);
  const fold = fullCourtGamecastFold(game);
  expect(fold.viewAt(0).box.home.every((line) => line.points === 0)).toBe(true);
  const halfwayCount = Math.floor(tape.length / 2);
  const halfway = fold.viewAt(halfwayCount).box;
  const finalBox = fold.viewAt(tape.length).box;
  for (const [index, line] of finalBox.home.entries()) {
    expect(halfway.home[index]?.points ?? 0).toBeLessThanOrEqual(line.points);
  }
  expect(finalBox.home.reduce((total, line) => total + line.points, 0)).toBe(
    result.home.box.points,
  );
  expect(finalBox.away.reduce((total, line) => total + line.points, 0)).toBe(
    result.away.box.points,
  );
  expect(
    fullCourtGamecastFold(game)
      .viewAt(1)
      .box.home.map((line) => line.points),
  ).toEqual(fold.viewAt(1).box.home.map((line) => line.points));

  const beforeTick = fold.viewAt(Math.floor(tape.length / 4)).box;
  const previousById = new Map(beforeTick.home.map((line) => [line.playerId, line] as const));
  const afterTick = fold.viewAt(halfwayCount).box;
  for (const line of afterTick.home) expect(line).not.toBe(previousById.get(line.playerId));
  expect(afterTick.home.reduce((total, line) => total + line.points, 0)).toBeGreaterThan(
    beforeTick.home.reduce((total, line) => total + line.points, 0),
  );
  expect(
    buildFullCourtGameReport({
      kind: 'played',
      gameId: user.fixture.gameId,
      userSide: side,
      result,
      tape,
    }).status,
  ).toBe('played');

  const body = render(FullCourtGamecast, {
    props: {
      game,
      userTeamId: season.userTeamId,
      label: 'Game 1 of 82',
      note: 'vs Opponent',
      onclose: () => {},
    },
  }).body;
  for (const text of [
    'Full Court gamecast',
    'Game 1 of 82',
    'vs Opponent',
    'Next possession',
    'Skip to final',
    'Pause',
    'Skip and continue',
  ]) {
    expect(body).toContain(text);
  }
  // The play-by-play log belongs to Hoop Havoc battle broadcasts only.
  expect(body).not.toContain('Play-by-play feed');
});

test('finished broadcast puts Continue at the top, Replay top-right, and drops the bottom log', () => {
  const { result } = user;
  const game = playedGameFor(user.fixture, { result, tape: [] });
  const body = render(FullCourtGamecast, {
    props: {
      game,
      userTeamId: season.userTeamId,
      label: 'Game 1 of 82',
      onclose: () => {},
    },
  }).body;

  expect(body).toContain('bc-board-actions');
  expect(body).toContain('Replay');
  expect(body).toContain('Continue');
  expect(body).not.toContain('Play-by-play feed');
  expect(body).not.toContain('How your team played');
  expect(body).not.toContain('Game notable moments');

  const recap = body.slice(body.indexOf('ui-panel grid overflow-clip'));
  const localBox = user.side === 'home' ? result.home : result.away;
  const byMinutes = [...localBox.players].sort((left, right) => right.minutes - left.minutes);
  const positions = byMinutes.map((player) => recap.indexOf(player.displayName));
  expect(positions.every((position) => position > 0)).toBe(true);
  expect([...positions].sort((left, right) => left - right)).toEqual(positions);
});

test('summarizes rotation and lineup evidence for the shared recap', () => {
  const { fixture, result, tape } = opening;
  const userSide = result.home.teamId === season.userTeamId ? 0 : 1;
  const team = userSide === 0 ? result.home : result.away;
  const summary = fullCourtRotationSummary(team, userSide, tape);
  expect(summary.substitutions.length).toBeGreaterThan(0);
  const firstSubstitution = summary.firstSubstitution;
  if (firstSubstitution === null) throw new Error('Expected a recorded substitution');
  expect(summary.reasonSummary).toContain(
    fullCourtSubstitutionReasonLabel(firstSubstitution.reason),
  );
  expect(summary.starterMinutes + summary.benchMinutes).toBeCloseTo(
    team.players.reduce((total, player) => total + player.minutes, 0),
    5,
  );
  const report = buildFullCourtGameReport({
    kind: 'played',
    gameId: fixture.gameId,
    userSide: userSide === 0 ? 'home' : 'away',
    result,
    tape,
  });
  expect(report.status).toBe('played');
  if (report.status === 'played') {
    const best = fullCourtBestLineup(report.lineupRows);
    if (best !== null) expect(best.netRatingPer100).not.toBeNull();
  }
  const recap = fullCourtRecapGame({ result }, team.teamId);
  expect(recap.output.gameNumber).toBe(result.gameNumber);
  expect(recap.output.result.home.players).toHaveLength(result.home.players.length);
  expect(recap.players[result.home.players[0]?.playerId ?? '']?.displayName).toBeDefined();
});
