# Importer guide

Offline NBA data derivation. Use `README.md` as the stage and entry-point map;
read only the stage code and tests you need. Python acquisition lives in
`scripts/import-nba`.

- Keep fetching in Python; derivation, validation, and manifest writes belong here.
- Validate artifacts with data-contracts schemas before writing. Reuse
  `src/shared/manifest.ts` and `src/json.ts`; do not duplicate their logic.
- Do not read databases, browser APIs, or Supabase from importer stages.
- Packaged files under `apps/web/static/data/` are generated. Regenerate them
  through the CLI instead of editing them, and keep output byte-identical for
  unchanged inputs.

Start with the relevant test (`bun test <path>`). Package suite:
`bun run --filter @hoop-rush/importer test:run`. After regenerating artifacts run
`bun run hoop-rush import manifest` and `bun run hoop-rush data validate`.
For Python acquisition changes there is no dedicated test runner (no
`test:import-nba` script exists); regenerate artifacts and run
`bun run hoop-rush data validate`.
