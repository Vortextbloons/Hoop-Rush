import { createEngineContext } from './sim/kernel.ts';
import { runFullCourtGame } from './league-game/game.ts';
import { buildFullCourtGameLineupsFromFacts } from './league-game/report.ts';
import { fullCourtTestInput, fullCourtTestRoster } from './league-game/game-test-support.ts';

const ctx = createEngineContext();
const now = () => performance.now();

const N = 60;
const targets = [36, 34, 32, 30, 28, 24, 20, 16, 12, 8];
const rotationFor = (roster: readonly { playerId: string }[]) => ({
  startingFive: roster.slice(0, 5).map((p) => p.playerId),
  minuteTargets: Object.fromEntries(roster.map((p, i) => [p.playerId, targets[i] ?? 10])),
});
const inputs = Array.from({ length: N }, (_, i) => {
  const homeRoster = fullCourtTestRoster('bench-home', 10);
  const awayRoster = fullCourtTestRoster('bench-away', 10);
  return fullCourtTestInput({ seed: `bench-${i}`, homeRoster, awayRoster, homeRotation: rotationFor(homeRoster), awayRotation: rotationFor(awayRoster) });
});
for (let i = 0; i < 5; i++) runFullCourtGame(inputs[i]!, ctx, { lineupFacts: true });

let untrackedMs = 0;
let trackedMs = 0;
let compactMs = 0;
let pairCount = 0;
let pairBytes = 0;
let hash = 0;
let totals = '';
for (const [i, input] of inputs.entries()) {
  let run: ReturnType<typeof runFullCourtGame>;
  if (i % 2 === 0) {
    let s = now(); runFullCourtGame(input, ctx); untrackedMs += now() - s;
    s = now(); run = runFullCourtGame(input, ctx, { lineupFacts: true }); trackedMs += now() - s;
  } else {
    let s = now(); run = runFullCourtGame(input, ctx, { lineupFacts: true }); trackedMs += now() - s;
    const s2 = now(); runFullCourtGame(input, ctx); untrackedMs += now() - s2;
  }
  const s = now();
  const summary = buildFullCourtGameLineupsFromFacts({ kind: 'played', gameId: `bench-${i}`, userSide: 'home', result: run.result, facts: run.lineupFacts! });
  compactMs += now() - s;
  pairCount += summary.pairs.length;
  const json = JSON.stringify(summary.pairs);
  pairBytes += json.length;
  for (let c = 0; c < json.length; c++) hash = (hash * 31 + json.charCodeAt(c)) | 0;
  totals += `${summary.pairs.reduce((a, p) => a + p.homeFga + p.awayFga, 0)},${summary.pairs.reduce((a, p) => a + p.homeFta + p.awayFta, 0)},${summary.pairs.reduce((a, p) => a + p.homeTurnovers + p.awayTurnovers, 0)},${summary.pairs.reduce((a, p) => a + p.homeAssists + p.awayAssists, 0)};`;
}
console.log(`per-game (${N}): untracked ${(untrackedMs / N).toFixed(2)}ms, tracked ${(trackedMs / N).toFixed(2)}ms (+compact ${(compactMs / N).toFixed(2)}ms)`);
console.log(`overhead: ${(((trackedMs + compactMs) / untrackedMs - 1) * 100).toFixed(1)}% -> per season +${(((trackedMs + compactMs) - untrackedMs) * (1230 / N) / 1000).toFixed(2)}s`);
console.log(`pairs/game ${(pairCount / N).toFixed(1)}, ~${Math.round(pairBytes / N)} bytes/game pairs-json`);
console.log(`facts-hash ${hash} totals-digest ${totals.length} ${totals.slice(0, 60)}`);
