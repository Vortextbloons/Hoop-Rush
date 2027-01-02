# Shared basketball/league presentation layer

Mode-agnostic, presentational components for Classic, Sandbox, Hoop Havoc,
and Franchise/Rebuild. All components take typed plain props (mostly
`@hoop-rush/data-contracts` shapes) and callbacks, render loading / empty /
error states, and never simulate games or touch persistence. Accent color
comes from the ancestor's `--mode-accent` (`data-mode-accent`); there are no
mode-name branches here.

Pure helpers live in [`../../format.ts`](../../format.ts) — win pct, records,
per-game rounding, GB math, ordinals, phase/finish/round labels, compact UTC
dates, season/leader sorting, schedule reveal rules, bracket grouping, team
hues — and are tested in `league-ui.test.ts`.

## Component API map

| Component | Key props | Callback |
| --- | --- | --- |
| `TeamBadge` | `franchiseId`/`teamId`, `abbreviation`, `displayName`, `accent`, `size` | — |
| `TeamHeader` | `displayName`, `abbreviation`, `franchiseId`, `conference`, `wins`/`losses`, `isUserTeam`, `subtitle`, `actions` snippet | — |
| `StandingsTable` | `east`/`west` **or** `rows: UniverseLeagueStandingRow[]`, `userTeamId`, `selectedTeamId`, `playoffCutoff` (8), `loading`, `error` | `onselect(teamId)` |
| `ScheduleList` | `games: UniverseRegularGamePlan[]`, `results` (Map or array), `revealedThroughRound`, `currentRound`, `userTeamId`, `teamNames`, `compact`, `maxRounds` | — |
| `PlayerStatsTable` | `stats: UniverseLeaguePlayerStats[]`, bindable `category`/`mode`/`query`, `teamId`, `userTeamId`, `limit` | `onselect(participantId)` |
| `LeadersBoard` | `playerStats` **or** `leaderboards: UniverseLeagueLeaderboard[]`, bindable `category`/`mode`, `limit`, `userTeamId` | — |
| `TeamStatsTable` | `stats: UniverseLeagueTeamStats[]`, bindable `mode`, `userTeamId` | — |
| `PlayoffBracket` | `bracket: UniversePlayoffBracket`, `teamNames`, `userTeamId`, `finalsMvpDisplayName`, `results` (revealed map by gameId), `revealedThroughPlayoffRound` | `onselectGame(gameId, result)` |
| `AwardsPanel` | `awards: UniverseLeagueAward[]`, `userTeamId`, `compact` | — |
| `GameBoxScore` | `result: UniverseGameResult`, `userTeamId`, `showPlayback` | — |
| `GamePlayback` | `result` (arcade, embedded `playback`) **or** `playback` (franchise tape), `compact`, `autoPlay`, `intervalMs`, `showFacts`, `unavailableMessage` | — |
| `RosterTable` | `team: UniverseLeagueTeam` **or** `participants`, `stats?`, `starterIds?`, `isUserTeam?` | — |
| `ParticipantList` | `participants`, `stats?`, `starterIds?`, `isUserTeam?` | — |

## Notes

- **Spoiler safety:** `ScheduleList` only reads a score through
  `revealedResultForGame` (round ≤ `revealedThroughRound` *and* game present
  in results). Future scores can never render.
- **Bracket:** series are grouped by `round` 1–4 and sorted by `seriesSlot`
  (0–7 per contract). `conference` is nullable — Finals series simply omit
  the badge. Wins must match recorded games per the contract's refinement,
  so incomplete series render partial scores honestly.
- **Period scores** in `GameBoxScore` come from `result.playback?.periodScores`
  when a playback result is embedded; the box works without it.
- **Recorded playback** (`GamePlayback` + pure adapters in `game-playback.ts`,
  tested in `game-playback.test.ts`) only ever steps through data recorded at
  sim time — cumulative period scores for arcade results, possession-tape
  trips (scores, clock, actual scoring deltas) for franchise replays. It
  never resimulates from current rosters and never invents plays. When no
  recording was kept (older games, Havoc battle games) it shows a plain
  "unavailable" note and the static box remains the record.
  `GameBoxScore` embeds the playback section when `showPlayback` (default)
  and the result kept a playback; `PlayoffBracket` game rows become buttons
  only for results whose round is revealed (`revealedPlayoffResultMap` /
  `revealedPlayoffResultForGame` enforce the filter).
- Tables sit in the shared `.table-scroll` wrapper and never force page
  overflow; the player table's identity column is sticky.

The save/history shelves live in [`../league/`](../league/README.md).
