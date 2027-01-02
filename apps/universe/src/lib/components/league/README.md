# League shelves (presentational)

Plain view-model components; pages own storage and map records onto these
shapes (see `types.ts`). No Dexie/persistence access here.

## `SaveShelf`

Props: `items: SaveShelfItem[]`, `loading`, `error`, `busyRunId?`,
`newLabel`, `emptyTitle`, `emptyMessage`.

| Callback | Fires |
| --- | --- |
| `onResume(item)` | Continue/Resume button |
| `onSelect(item)` | Open button |
| `onRename(item, name)` | Inline rename form (Save name) |
| `onDelete(item)` | After the `DialogShell` confirmation |
| `onNew()` | New-season button (header + empty state) |

`SaveShelfItem`: `{ runId, name, kind, presetId, phaseLabel, teamLabel?,
seasonLabel?, record?, updatedAtLabel, isActive, checkpoint?, progress? }`.
Progress is a 0–1 fraction (values > 1 read as percents).

## `HistoryList`

Props: `items: HistoryListItem[]`, `loading`, `error`, `emptyTitle`,
`emptyMessage`, `viewLabel`.

Callbacks: `onView(item)`, `onDelete(item)`.

`HistoryListItem`: `{ id, modeLabel, title?, teamLabel, franchiseId?,
abbreviation?, record?, resultLabel, championLabel?, finalsMvpLabel?,
dateLabel?, awardsCount? }`.

## Existing placeholders

`ModePlaceholder` and `UtilityPlaceholder` are unchanged and still work;
`index.ts` re-exports them alongside the shelves.
