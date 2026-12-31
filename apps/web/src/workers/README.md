# Web workers

Worker entry points for long simulations. Workers and runners are **transport only**: request ids, Zod wire validation, cancellation/termination. Command dispatch, digest verification, acceptance, and publication live in the application sessions (see `apps/web/AGENTS.md`).

## Entries

| Worker entry | Used for | Runner / transport (web) | Wire schemas (`@hoop-rush/data-contracts`) |
| --- | --- | --- | --- |
| `challenge-worker.ts` | Classic/Sandbox run jobs | `features/challenge/challenge-job.ts` | `worker.ts` |
| `league-worker.ts` | League precompute for challenge runs | `features/challenge/league-precompute.ts` | `league-worker.ts` |
| `cap-rush-worker.ts` | Cap Rush solo draft/season/postseason jobs | `features/cap-rush/cap-rush-runner.ts` | `cap-rush-worker.ts` |
| `cap-rush-multiplayer-worker.ts` | Cap Rush multiplayer rooms | `features/cap-rush-multiplayer/` runners | `cap-rush-multiplayer-worker.ts` |
| `fixed-five-worker.ts` | Fixed Five (Classic Season/Duel) rooms | `features/fixed-five/fixed-five-runner.ts` | `fixed-five-worker.ts` |
| `havoc-worker.ts` | Havoc solo battles | `features/havoc/havoc-runner.ts` | `havoc-worker.ts` |
| `havoc-multiplayer-worker.ts` | Havoc multiplayer rooms | `features/havoc-multiplayer/` runners | `havoc-multiplayer-worker.ts` |
| `universe-worker.ts` | Franchise Universe | `features/franchise-universe/universe-worker-transport.ts` | `universe-worker.ts` |

Shared transport mechanics live in `src/lib/workers/`: `one-shot-worker.ts` (single-result requests), `streaming-worker.ts` (serial streaming results, reused by Havoc and Cap Rush), and `worker-protocol.ts` (message validation helpers). Mode runners compose these and specify their own concurrency, malformed-message, and error-draining policies.

## Rules

- Both ends validate every message with the `@hoop-rush/data-contracts` schemas; keep worker, runner, and schema changes in sync in the same change.
- Keep the transport callback contract aligned with the application job/runner port for the mode — the session owns pacing, acceptance, and promotion (e.g. `ChallengeSession`, `HavocSession`).
- Workers never touch Dexie, DOM, or Supabase; assets and state arrive in the job payload.

## Verification

```text
bun test <path>   # co-located runner/worker tests
bun run --filter @hoop-rush/web check
```
