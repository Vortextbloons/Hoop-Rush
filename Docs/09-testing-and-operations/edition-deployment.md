# Edition deployment: Hoop Rush Universe (New) and Hoop Rush (Legacy)

**Status: New-edition deployment is prepared/manual only — not deployed,
not published.** `origin/legacy` is frozen/pushed at `ac2a8a8`; `main` is
the New-edition line replacing `main` on GitHub (this final cutover
commit). No Universe GitHub Pages deployment has been run and
`UNIVERSE_PAGES_ENABLED` remains unset/guarded, so the existing public
Legacy Pages artifact remains the single live site and untouched. The
New-edition workflow
(`.github/workflows/deploy-universe-pages.yml`) is manual
(`workflow_dispatch` only), carries no `push` trigger, and is hard-guarded
by the repository variable `UNIVERSE_PAGES_ENABLED` (see below): a stray
dispatch publishes nothing. The existing GitHub Pages site serves the
Legacy edition and must not be overwritten except by an explicitly
authorized cutover.

## Branch model (current state)

| Branch | Edition | State |
| --- | --- | --- |
| `legacy` | **Hoop Rush** (original brand) | Frozen at `ac2a8a8` ("Add catalog adaptation schema tests and Havoc title accent"); **already pushed to origin**. This branch is the archive/reference for the original edition. |
| `main` | **Hoop Rush Universe** (New edition brand) | The New-edition line and only app on it: `apps/web`, `supabase/`, `tools/latency-harness/`, Legacy workflows, Cap Rush, and fixed-five/multiplayer have been removed; root `dev`/`build`/`preview` run `@hoop-rush/universe`. CI `verify.yml` targets Universe and no longer runs `test:slow`; the perf workflow runs perf universe. `main` is the New-edition line replacing `main` on GitHub (this final cutover commit); deploying Universe to the existing single Pages site still requires explicit authorization plus `UNIVERSE_PAGES_ENABLED`. |

- **No Universe Pages deployment has been run.** The `legacy` branch push
  (frozen at `ac2a8a8`) stands, and `main` is the New-edition line
  replacing `main` on GitHub (this final cutover commit); the existing
  public Legacy Pages artifact remains the single live site and untouched.
  Deploying Universe to that site still requires explicit authorization
  plus `UNIVERSE_PAGES_ENABLED`; a separate repo/origin remains preferred
  for independent live editions.
- Legacy database: `hoop-rush-saves-v3` (`HOOP_RUSH_DATABASE_NAME` in
  `packages/persistence/src/repositories/dexie.ts` on the `legacy` branch;
  see [persistence guide](../../packages/persistence/AGENTS.md)).
- Legacy image pool cache: `hoop-rush`; Legacy Cache Storage cache:
  `hr-images-v1`.
- Legacy workflow `.github/workflows/deploy-pages.yml` (push to `main` +
  manual dispatch on the `legacy` branch, builds `apps/web`, requires
  Supabase secrets) **remains only in the `legacy` branch**; it has been
  deleted from `main`. Do not modify it as part of New-edition deployment
  work. Likewise `supabase.yml`/`latency.yml` and the `supabase/` tree +
  latency harness are gone from `main` and preserved only on `legacy`.

### GitHub Pages implication of the branch model

GitHub Pages serves **one site per repository**. Two branches in one
repository cannot be published as two independent public editions from
that repo alone: one Pages deployment replaces the whole site. Therefore:

- Independent public editions require a **separate origin/repository for
  one edition** (preferred: the New edition in its own repo, e.g.
  `hoop-rush-universe`, deployed by the prepared workflow with
  `BASE_PATH=/<repo-name>`).
- Legacy public deployment/PWA: the Legacy edition keeps its own
  workflow on the `legacy` branch. If Legacy must stay publicly live
  while `main` advances as Universe, Legacy needs its own repository/origin
  (or a Pages source pinned to that repo) — branching alone does not give
  it a second live site. Treat any such repo split as requiring explicit
  authorization; it is **not** done here.
- Same-repo subpath hosting of both editions is an interim option only
  (see "Independent deployment options" below) and needs an explicit
  site-tree merge step that the prepared workflow does not do.

## New edition baseline

The New edition is a separate app, `apps/universe` (package
`@hoop-rush/universe`; its build script stages curated assets into
`apps/universe/build`, ~113 MB build including precompressed assets). Its storage namespaces, which implementation
must use exactly, are centralized in `apps/universe/src/lib/edition.ts`:

| Store | Legacy (`legacy` branch) | New edition (`main`) |
| --- | --- | --- |
| IndexedDB (Dexie) | `hoop-rush-saves-v3` | `hoop-rush-universe-v1` |
| localStorage prefix | (Legacy keys) | `hoop-rush-universe:` |
| Cache Storage (images) | `hr-images-v1` | `hr-universe-images-v1` |
| Image pool cache | `hoop-rush` | `hoop-rush-universe-cache-v1` |
| Build output | `apps/web/build` | `apps/universe/build` |

### Storage isolation guarantees

- New-edition code must **never open, clear, upgrade, or delete**
  `hoop-rush-saves-v3`, the `hoop-rush` pool cache, `hr-images-v1`, or any
  Legacy localStorage key — and Legacy code must never touch the New
  namespaces. There is no migration between editions.
- These guarantees are what make same-origin (same GitHub Pages site, path
  hosting) hosting acceptable as an interim option. They do **not** provide
  origin isolation: both editions share one origin, so a bug in either could
  still attempt cross-edition access. Code review and smoke tests (below)
  must assert the namespaces above.
- No Supabase in the New edition: no `VITE_SUPABASE_*` env vars, no Supabase
  client, no multiplayer coordination. IndexedDB owns New-edition saves
  (per `AGENTS.md`: "Supabase is temporary multiplayer coordination only,"
  and multiplayer is out of scope for the New edition).

## Independent deployment options

1. **Separate repository / origin (preferred).** Publish the New edition as
   its own GitHub Pages site (separate repo, e.g. `hoop-rush-universe`) so it
   gets a distinct origin. This gives true origin isolation: the browsers'
   storage partitions are separate by construction, and a broken deploy
   cannot overwrite the Legacy site. The prepared workflow below works
   unchanged in that repo, with `BASE_PATH=/<repo-name>` resolving to that
   repo's name. (If the New edition instead takes the current repo/origin
   and Legacy moves, Legacy gets the separate repo — same principle:
   one edition per origin.)
2. **Same repository, subpath (prepared here, interim).** The workflow in
   `.github/workflows/deploy-universe-pages.yml` builds `apps/universe` and
   uploads `apps/universe/build` to the same Pages site. Limitations: both
   editions share one origin (namespaced storage above is then load-bearing),
   one Pages deployment replaces the whole site, so the Legacy and New
   artifacts would need to be merged into one site tree — the prepared
   workflow alone does **not** do that merge. Treat option 2 as viable only
   after that staging/merging step is explicitly designed and authorized.

Either way, first deployment requires **manual authorization**: a human runs
the `workflow_dispatch` workflow (or pushes to the chosen New-edition repo).
Do not add push-triggered auto-deployment for the New edition beforehand.

## Prepared workflow

`.github/workflows/deploy-universe-pages.yml`:

- Trigger: `workflow_dispatch` only (**prepared/manual** — no push trigger
  until explicit deployment authorization).
- **Hard safety guard:** the `build` job runs only when
  `github.event_name == 'workflow_dispatch' && vars.UNIVERSE_PAGES_ENABLED == 'true'`.
  This repository's one existing Pages site/artifact serves Legacy, so an
  unguarded dispatch here would overwrite that site. Without the
  repository variable set to exactly `'true'` (Settings → Secrets and
  variables → Actions → Variables), dispatching skips every job
  (`deploy` needs `build`) and publishes nothing. A separate
  repository/origin for Universe remains the preferred target; the
  `legacy` branch workflow/artifact is untouched.
- Checks out **`main`** explicitly (`actions/checkout@v7` with
  `ref: main`): `main` is the New-edition line; the frozen Legacy edition
  and its deploy workflow stay on the `legacy` branch (archive/reference).
- Concurrency group: `universe-pages` (separate from Legacy's `pages`), so
  the two editions never cancel or queue against each other.
- Permissions: `contents: read`, `pages: write`, `id-token: write` (same as
  Legacy).
- Steps mirror Legacy conventions: the repo-local
  `./.github/actions/setup-repo`, then
  `BASE_PATH=/${{ github.event.repository.name }} bun run --filter @hoop-rush/universe build`.
- No Supabase secrets are read, asserted, or required, and no Supabase env
  is set: the New edition excludes multiplayer/Supabase.
- Copies `apps/universe/build/index.html` to `apps/universe/build/404.html`
  for GitHub Pages SPA fallback, uploads `apps/universe/build` with
  `actions/upload-pages-artifact@v5`, deploys with `actions/deploy-pages@v5`.

## Build commands

```sh
# New edition (as run by the workflow; the app build script stages curated assets)
BASE_PATH=/<repo-name> bun run --filter @hoop-rush/universe build
bun run build   # root entry points now run Universe on `main`

# Legacy (only on the `legacy` branch, unchanged, for reference)
BASE_PATH=/<repo-name> bun run build   # there, `build` runs `apps/web` and requires VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY
bun run verify:ci                      # before pushing (per AGENTS.md; passed 21/21 at final-docs time — re-run)
bun run hoop-rush data validate        # data validation gate for releases/imports
```

## Asset size budget

- GitHub Pages sites are limited (1 GB published site/bandwidth soft limits;
  keep artifacts lean).
- New edition: **~86 MB** of curated staged assets (`apps/universe`
  `scripts/stage-assets.mjs`, budget-enforced under ~100 MB; full build
  ~113 MB including precompressed assets) — vs. the Legacy set at
  **~540 MB**, which must not be carried into the New edition.
- Verify before any authorized deploy with
  `du -sh apps/universe/build` / `Get-ChildItem -Recurse` size sum.

## Deployment checklist (required before first authorized deploy)

- [ ] Explicit user authorization to deploy (record date/approver here).
- [ ] `legacy` branch at `ac2a8a8` confirmed pushed to origin (done —
      verified `origin/legacy` at `ac2a8a8048d9d2ca90950ddcffa705e35ab52914`).
- [x] `main` is the New-edition line replacing `main` on GitHub (this
      final cutover commit); `origin/legacy` is frozen/pushed at `ac2a8a8`.
      Deploying Universe to the existing single Pages site still requires
      explicit authorization plus `UNIVERSE_PAGES_ENABLED` (unset), and any
      separate-origin repository decision remains open (preferred).
- [x] `bun run verify:ci` passes (21/21 at final-docs time); New-edition
      build succeeds (`bun run build` PASS, ~113 MB incl. precompressed).
- [ ] Build output size checked against the ~86 MB curated target /
      ~100 MB budget (Legacy ~540 MB set excluded).
- [ ] Data validation: `bun run hoop-rush data validate` passes.
- [ ] Workflow inspected: manual trigger only, `UNIVERSE_PAGES_ENABLED`
      guard present and deliberately set for this cutover, checks out
      `main`, no Supabase env/secrets, SPA `404.html` copy present,
      artifact path `apps/universe/build`.
- [ ] Smoke save isolation on the deployed site: create/save/reload a
      New-edition save; confirm `hoop-rush-universe-v1` is created and
      `hoop-rush-saves-v3` is untouched (not opened/cleared); confirm Legacy
      saves still load if same-origin.
- [ ] Smoke SPA fallback: deep-link/refresh on a client route serves the app
      (via `404.html`), not GitHub's 404 page.
- [ ] Confirm no Supabase network calls from the New edition.

## Out of scope here

No Universe Pages deployment (none has been run; `UNIVERSE_PAGES_ENABLED`
remains unset/guarded), tagging, repository creation, Legacy workflow
changes, or Supabase changes are part of this preparation. `origin/legacy`
is frozen/pushed at `ac2a8a8`, and `main` is the New-edition line replacing
`main` on GitHub (this final cutover commit). The existing public Legacy
Pages artifact remains the single live site and is untouched; deploying
Universe to that site still requires explicit authorization plus the
variable, and a separate repo/origin remains preferred for independent
live editions. See
[Universe edition architecture](../02-architecture/universe-edition.md) for
the functional scope of the New edition.
