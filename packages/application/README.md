# @hoop-rush/application

Framework-independent orchestration for Hoop Rush: Universe. This package
owns typed command execution and committed-state publication; the web app
renders and gathers intent, the engine owns basketball rules, adapters own
I/O.

## Boundary rules

- May import `@hoop-rush/data-contracts` and `@hoop-rush/engine`.
- **Must not import `@hoop-rush/persistence` at all**, not for runtime and
  not for types. Use-case contracts live in each area's `ports.ts` as
  ordinary interfaces, and the persistence repositories satisfy them
  structurally. This is enforced by `eslint.config.js`, which rejects the
  import outright.
- Must not import Svelte, Dexie, Web Workers, browsers, or `node:*`.
- Must not read wall clocks or random values; clocks, ids, and seeds are
  injected through ports.
- Enforced by `eslint.config.js` (same restricted-import discipline as the
  engine).

## Entry points

```text
@hoop-rush/application                root barrel (runtime + every subpath)
@hoop-rush/application/franchise-universe  full-roster Franchise / Rebuild Rush session
@hoop-rush/application/universe       Universe edition arcade session (Classic / Sandbox / Havoc)
```

## Areas

- `src/runtime/` — shared session primitives: `mode-kit.ts` (the
  cross-package mode-registration checklist), tick loop, playback progress,
  coalesced tasks, lazy values, session events, seeded RNG, error messages.
- `src/franchise-universe/` — the full-roster league session
  (`UniverseSession`) over worker + repository ports, used by Franchise
  Universe and Rebuild Rush.
- `src/universe/` — the Universe edition arcade session (Classic, Sandbox,
  Havoc runs) plus the full-roster rules-snapshot bridge helpers the app's
  repository adapter uses to present the edition repository as the
  full-roster session's repository port.
