# Coordinating a shared Hoop Rush checkout

For an explicitly activated workflow, the lead can use this CLI for shared edits or recovery.
Run from the root with Bun and Git. Plain solo changes and read-only reviews need no run.
Give workers their run/task ID, relevant constraints and commands. They can use
`bun run agent task RUN TASK` for their own brief. Send updated constraints directly to affected owners.
`status` and `pending` summarize open runs. Use `status --all` for closed runs too.
Use `resume RUN` or `handoff RUN` for a full lead view.
The parent records the actual user scope and assigns a distinct owner per worker. Use unique thread labels,
not credentials. These labels are advisory, not authentication. The CLI does not start or message agents.

For a shared interface, give the affected workers one contact and name the decision they share. A short
T3 message with the symbol, change and requested action is enough. Keep other workers' briefs private.
The lead handles scope changes and can relay a dependency when direct messaging is unavailable.

Before an authorized commit, `bun run agent staged RUN [--json]` checks the Git index against completed
assignments. It exits nonzero for paths outside that work or overlapping active claims, including both
sides of renames. It never stages or unstages files. Inspect the staged diff for mixed edits within a file.

In a fresh worktree, `bun run agent doctor` (or `--json`) checks local dependency resolution without installing
anything or using coordination records. It is read-only and works without an active run.

## Example

```sh
bun run agent start draft-1 --owner parent-1 --goal "Fix draft legality" --scope "Review-only parent. No publishing."
bun run agent conflicts packages/engine/src/draft-lab
bun run agent claim draft-1 legality packages/engine/src/draft-lab --owner worker-1 --goal "Reject illegal picks without changing saves" --test packages/engine/src/draft-lab/draft-lab.test.ts
bun run agent note draft-1 --note "Shared contracts stay unchanged"
bun run agent renew draft-1 legality --owner worker-1 --note "Checking retry behavior"
bun run verify --task=draft-1/legality
bun run agent done draft-1 legality --owner worker-1 --note "Illegal picks rejected. Review saved drafts."
bun run agent handoff draft-1
bun run verify --integration=draft-1
bun run agent accept draft-1 --owner parent-1 --note "Reviewed diff and checked saved drafts independently"
```

Use lowercase run and task IDs with digits, hyphens or underscores. Pass literal repo-relative files or
directories as separate arguments. Include tests you will edit in ownership. Repeat `--test` for additional
Bun test files. Tests can be read outside the claim. Coordinate shared interfaces before assigning consumers.

## Recovery

- `bun run agent pending` lists unaccepted runs. `bun run agent resume RUN` and `handoff RUN` print the
  current plan, notes, owners, leases, checks and outstanding steps. Add `--json` to a handoff for complete history.
  These are snapshots of recorded work. Check active threads, Git changes and report files before resuming.
- Claims are exclusive across runs in one checkout, including ancestor paths. `conflicts PATH...` exits
  nonzero on overlap. Claims expire after 120 minutes by default. Use `--minutes 1` through `--minutes 1440`
  on claim or renew. Renew rechecks conflicts and reopens a task for correction. Verify after renewal.
- To abandon a task, inspect partial edits, then use `bun run agent release RUN TASK --owner OWNER --note "reason"`.
  Expired tasks stop blocking other claims but still need renewal or release before integration.
  Release never restores files. Use a new task ID to change scope or owner.
- The SQLite record in `.agent/runs.sqlite` and unique JSON reports under `.agent/reports/` are ignored,
  local to the checkout and survive process exits. Keep secrets out of notes and test output. Other worktrees
  need their own coordination. A parent merging separate worktrees should review their handoffs and verify the merged tree.

## Evidence

Task verification checks formatting for owned source files and runs the specified tests. It fingerprints
HEAD, tracked and nonignored untracked owned files and test files. It does not isolate shared dependencies.
A passing task is provisional. Integration runs the full verification harness (including barrels, package
static checks and package suites), then independently reruns the declared focused tests. It fingerprints
HEAD, tracked differences and nonignored untracked files. Ignored artifacts, environment changes and installed
dependencies are outside these fingerprints. Exercise relevant runtime, UI and benchmark scenarios separately.

Task and integration verification print compact console summaries with check status and timings; full check
logs and timings are saved in the JSON reports under `.agent/reports/`.

A changed fingerprint during checks fails verification. A later change prevents completion or acceptance
until a fresh pass. Review output and the actual diff before accepting. Record rejected experiments,
manual evidence and limitations. Acceptance closes the run. Use a new run for later changes.
