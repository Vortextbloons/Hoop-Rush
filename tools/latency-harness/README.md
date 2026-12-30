# Client-to-client latency harness

Docker-based performance harness for Hoop Rush's multiplayer coordination path.
It measures **client-to-client latency** across two independent anonymous clients
with separate Supabase auth sessions and WebSocket connections, compared against
a single-player round trip.

## Run

Prerequisites: Docker Desktop (daemon running) and the local Supabase stack.

```sh
supabase start
bun tools/latency-harness/scripts/run.ts
```

`scripts/run.ts` reads `ANON_KEY` from `supabase status`, detects the running
local stack's network and container names, builds the harness image, and runs
the matrix. Results are written to `tools/latency-harness/results/latest.md`
and `results/latest.json`. All temporary rooms are deleted after the run.

## What is measured

| Path | Client A | Client B | Measures |
| --- | --- | --- | --- |
| `cdc` (room state) | `fixed_five_command_submit` | `postgres_changes` INSERT on `fixed_five_room_commands`, then `multiplayer_room_sync` | Full command-to-peer-applied latency |
| `broadcast` (presence/profile) | `channel.send` on private `profile-fixed-five:<roomId>` | `broadcast` event on the same authorized topic | Push-based peer delivery |
| single-player baseline | `fixed_five_command_submit` + `multiplayer_room_sync` on the same client | — | Local command round trip with no peer fan-out |

Every pair uses real room creation/join, `fixed_five_server_versions`, and the
same RLS-checked topics as the web client. Both clients run as separate
`SupabaseClient` instances inside the harness container, so `performance.now()`
is a shared monotonic clock; measurements include only server/network
coordination, not the two players' separate internet RTT or local simulation.

## Knobs

| Env var | Default | Purpose |
| --- | --- | --- |
| `TRANSPORTS` | `cdc,broadcast` | Paths to measure |
| `PAIR_MATRIX` | `1,4,8` | Concurrent two-client rooms per stage |
| `MESSAGES_PER_PAIR` | `20` | Measured messages per room |
| `WARMUP_PER_PAIR` | `3` | Warmup messages excluded from stats |
| `PAYLOAD_BYTES` | `0` | Extra padding added to each message payload |
| `EVENT_TIMEOUT_MS` | `8000` | Per-message delivery timeout |
| `DEBUG` | `0` | Log realtime subscription statuses |

Example: `PAIR_MATRIX=2,16 MESSAGES_PER_PAIR=50 PAYLOAD_BYTES=512 bun tools/latency-harness/scripts/run.ts`
