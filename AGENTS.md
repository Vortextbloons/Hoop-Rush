# Hoop Rush project guide

Local-first basketball simulation. TypeScript, SvelteKit/Svelte 5, Zod, Dexie/IndexedDB, Web Workers and Bun.

## Authority and collaboration

- The user's latest instructions set the scope for every participant. Carry corrections into pending assignments.
- Audit means inspect and report only. Do not write files, create claims, run mutating checks or publish.
- Implement means complete and verify the requested change. Keep fixes focused, preserve behavior during refactors,
  and finish the whole player-facing loop for features. Make routine product decisions within that scope.
- Preserve unfamiliar changes. Check Git status before concurrent edits.
- When delegating, keep coupled changes together. Give workers only relevant contacts.
  Send contract changes or blockers to the affected owner via T3 when authorized, otherwise to the lead.
  Keep independent reviews separate. Avoid routine check-ins and unrelated thread reads.
- Only when the user explicitly invokes the orchestration workflow may the lead use
  [checkout coordination](scripts/agent/README.md). Workers given a run/task ID use just their assignment.
  Otherwise skip coordination records and instructions.

## Find the owner

- Read the relevant code, tests and scoped guide first. Search with `rg` before expanding outward.
  If ownership is unclear, search the relevant section of the [module map](Docs/02-architecture/module-map.md) or package README.
- Scoped guides live in `apps/web`, `packages/engine`, `packages/importer` and `packages/persistence`.
  The guides and module map travel with the repository. Other Docs and spec files are optional local references.
  Avoid generated bundles, archives and large datasets unless required. Code and version constants take precedence.
- Start new modes with a playable loop on the real route. Follow the checklist in
  `packages/application/src/runtime/mode-kit.ts`. For league modes, make a roster decision, simulate,
  inspect the result and reload the save before expanding mechanics.
- For substantial UI changes use the frontend-design skill when available. Inspect the closest shipped screen
  (Cap Rush for league flows) and `apps/web/src/lib/components/ui/README.md`. Reuse layouts, art and controls.
  Make decisions and actions clear, including player context, feedback, loading, empty and error states.

## Engineering constraints

- Keep basketball rules and accounting in engine, progression in application, presentation and transient state in web.
  Engine cannot depend on Svelte, Dexie, browser APIs or Supabase. Public APIs live in `packages/*/src/index.ts`.
- Reuse existing helpers for roster status, injuries, playoffs, team stints, promises and protection.
  Consolidate callers and remove superseded paths together. Preserve saves. Avoid unrelated changes,
  unnecessary dependencies and obvious comments.
- Use typed commands for consequential changes. Validate external data with runtime schemas in data-contracts.
- Preserve exact accounting, seeded determinism and calibration. Inject RNG, clocks and IDs.
  Measure optimizations against matching workloads. Run long simulations in workers.
- IndexedDB owns saves. Supabase is temporary multiplayer coordination only.

## Verification

- Batch edits and choose the smallest meaningful check. For solo work use `bun test <path>` or
  `bun run verify` for cross-layer changes. See [script flags](scripts/README.md). Format only owned files
  with `bun fmt --write <paths>` or check them with `bun fmt --check <paths>`.
- Bun tests run without type-checking. For TypeScript edits, include the owning package's
  `check` in verification unless the integration pass covers it.
- For a fresh worktree use `bun run agent doctor` to check dependencies. To see which checks a
  change triggers, use `bun run verify --plan`. Both are read-only and need no coordination.
- Extend tests at the owner for real risks such as legality, accounting, save/resume and interactions.
  Inspect changed UI at desktop and narrow widths, including primary action, dialogs and playback.
- Use `verify:ci` before pushing. For releases, imports and simulation/calibration changes run
  `bun run build` and `bun run hoop-rush data validate` plus relevant scoped checks.
- Never change seeded expectations, generated data or *.gen.ts files, migrations or transport test pins
  merely to pass checks. Report the blocker. After two similar failures diagnose before another attempt.
  Avoid repeating passing checks unless inputs change or independent integration requires it.
