# Rebuild Rush

Open-ended, deterministic, data-driven franchise challenges. One validated
scenario definition owns the roster, team, opening season, locked modifiers,
objectives, bonuses and grading categories. The engine evaluates rules,
the application layer stores the active attempt, and the web layer renders the
frozen result and tracker.

## Layout

- `content/<scenario>.ts` — raw scenario definitions for launch content.
- `content/archive/<scenario>-vN.ts` — immutable definitions for older
  `contentVersion` values kept for active saves.
- `catalog.ts` — runtime schema validation, current catalog, archived
  definitions, and exact `scenario@contentVersion` resolution.
- `player-templates.ts` — reusable player archetypes. Explicit content
  `ratings` are absolute values; `fixedRatingKeys` mark archetype-defining
  weaknesses that survive overall calibration.
- `players.ts` — builder and summary calibration. Non-tryout players use the
  shared displayed-overall calibration scale (`summaryRatingsOfRatings`); the
  open-tryout roster stays on the schema attribute floor.
- `evaluation.ts` — objective/condition evaluator, season log reconciliation,
  bonus statuses and freeze gating.
- `grading.ts` — frozen score categories and result report.
- `lifecycle.ts` — command-time reconciliation, season logging, trade audit,
  freeze/continue state transitions.
- `protection.ts` — mandatory `retain-player` guarantees (no trade, waiver,
  retirement, career-ending loss, contract expiry or roster cut while active).
- `initialize.ts` — creates a scenario state from a parsed historical catalog.

## Authoring a scenario

1. Add the id to `REBUILD_RUSH_SCENARIO_IDS` in
   `packages/data-contracts/src/universe-core.ts`.
2. Add a validated definition in `content/<id>.ts` and append it to
   `RAW_DEFINITIONS` in `catalog.ts`.
3. Provide 12–15 roster players covering all five positions with legal
   playable positions, contracts, appearance data, and at least one objective.
   Grading category `maxPoints` values must sum to 100; bonus points must equal
   the `bonuses` category max.
4. Prefer existing condition types (`rebuildRushConditionSchema`) and grading
   metrics over bespoke logic. Current-state conditions and continuous
   restrictions lock in at completion; cumulative/season conditions persist
   once earned and appear in the permanent bonus status model.
5. Locked settings are enforced at setup and on every live/legacy settings
   command. Scenarios may never change game modifiers mid-attempt.
6. Player `overallTarget` is a displayed overall on the calibrated scale.
   Authored `ratings` overrides are absolute, not deltas. Use template
   `fixedRatingKeys` when an archetype weakness must not be normalized away.

## Versioning and archives

Every active attempt stores `challenge.scenarioId` and
`challenge.contentVersion`. All active-attempt paths (commands, readiness,
outlook/outcome views, tracker/report presentation) resolve an exact
`scenarioId@contentVersion` and never silently fall back to the latest
definition.

Release baseline: the three launch definitions are all at `contentVersion: 1`
while the scenarios are unreleased development content, so no archive is
needed yet. Freeze version 1 as the release baseline at first public release;
any gameplay-affecting change after players hold version 1 attempts must bump
the version and archive version 1 per the steps below, or exact resolution
cannot tell the attempts apart.

When changing a shipped scenario in a way that affects gameplay, roster data,
objectives, bonuses, locked settings or grading:

1. Bump `contentVersion` in the new definition.
2. Copy the previous definition unchanged into
   `content/archive/<id>-v<N>.ts` and append it to
   `REBUILD_RUSH_ARCHIVED_DEFINITIONS` in `catalog.ts`.
3. Update tests for the new current definition and an archived attempt.

An attempt whose version is not in the current or archived registry is
rejected with `challenge-version-unsupported`; it is never rewritten under
newer rules. `resolveRebuildRushAttemptDefinition` is the pure resolver used
for both runtime and regression tests.

## Completion and bonuses

Mandatory objectives all being satisfied does not freeze mid-season: the
reconcile step waits until the regular season has ended and the playoffs have
produced a champion, so incremental and batch simulation freeze identical
state and grading evidence. Seasons and result timelines are unbounded; the
speed curve decays to zero but completion is always allowed.

Bonus progress carries an explicit `status`:

- `earned` — locked permanently once legitimately earned (current-state and
  restriction bonuses lock at completion; cumulative bonuses persist).
- `on-track` — current-state/restriction bonus currently satisfied and
  waiting for completion.
- `unmet` — still achievable but not yet satisfied.
- `permanently-missed` — restriction violated or prerequisites gone.

Homegrown/draft-development credit only counts players you drafted who are
still on your roster; once Homegrown is legitimately earned it remains earned
even if the player is later traded away. Financial conditions only read
finalized season-log snapshots.
