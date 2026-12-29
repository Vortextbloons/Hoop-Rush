<script lang="ts">
  import { Lock, LockOpen, Minus, Plus } from '@lucide/svelte';
  import type { SimulationPlayer } from '@hoop-rush/data-contracts';
  import { formatPositions } from '#lib/player-positions.js';
  import Button from '#lib/components/ui/Button.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    FULL_COURT_MAX_PLAYER_MINUTES,
    FULL_COURT_MINUTE_TOTAL,
    clampFullCourtPlayerMinutes,
    replaceFullCourtLineupSlot,
    type FullCourtTeamMinutesRow,
  } from './full-court-coaching-presenter.ts';
  import FullCourtMeter from './FullCourtMeter.svelte';
  import FullCourtPlayerPicker from './FullCourtPlayerPicker.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import FullCourtSelect from './FullCourtSelect.svelte';

  let {
    groups,
    summary,
    displayedMinutes,
    locked,
    readOnly = false,
    lockedIds = [],
    art = null,
    onOpenPlayer,
    onMinutes,
    onToggleLock,
    onSit,
    roster = [],
    onSelectStarter = undefined,
    closingFive = null,
    onToggleClosingFive = undefined,
    onClosingFiveChange = undefined,
  }: {
    groups: readonly { label: string; rows: readonly FullCourtTeamMinutesRow[]; total: number }[];
    summary: string;
    displayedMinutes: number;
    locked: boolean;
    readOnly?: boolean;
    lockedIds?: readonly string[];
    onOpenPlayer?: (playerId: string) => void;
    art?: FullCourtArt | null;
    onMinutes: (playerId: string, minutes: number) => void;
    onToggleLock: (playerId: string) => void;
    onSit: (playerId: string) => void;
    roster?: readonly SimulationPlayer[];
    onSelectStarter?: (slot: number, playerId: string) => void;
    closingFive?: readonly string[] | null;
    onToggleClosingFive?: (enabled: boolean) => void;
    onClosingFiveChange?: (playerIds: string[]) => void;
  } = $props();

  const lockedSet = $derived(new Set(lockedIds));
  const MINUTE_PRESETS = [
    { label: 'Star 36', value: 36 },
    { label: 'Starter 30', value: 30 },
    { label: 'Rotation 20', value: 20 },
    { label: 'Bench 8', value: 8 },
    { label: 'Sit 0', value: 0 },
  ] as const;
  const LOAD_FILL = {
    negative: 'bg-negative',
    accent: 'bg-accent',
    muted: 'bg-muted-foreground',
  } as const;
  const LOAD_TEXT = {
    negative: 'text-negative',
    accent: 'text-accent',
    muted: 'text-muted-foreground',
  } as const;
  const STEP_CLASS =
    'grid size-8 shrink-0 place-items-center rounded-md border border-line-soft bg-surface-2 text-muted-foreground outline-none hover:border-primary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40';
  const CLOSING_SLOTS = [0, 1, 2, 3, 4] as const;
  const SHARE_TRACK_STYLE =
    'background-image: repeating-linear-gradient(to right, transparent 0 calc(25% - 1px), color-mix(in srgb, var(--color-line-soft) 85%, transparent) calc(25% - 1px) 25%)';

  let activeStarterSlot = $state<number | null>(null);
  const activeStarter = $derived(
    activeStarterSlot === null
      ? null
      : (groups.flatMap((group) => group.rows).find((row) => row.starterSlot === activeStarterSlot)
          ?.player ?? null),
  );

  function roleLabel(row: FullCourtTeamMinutesRow): string {
    if (row.starterSlot !== null) return `Starter ${String(row.starterSlot + 1)}`;
    return row.minutes === 0 ? 'Out of rotation' : 'Bench';
  }

  function loadTone(load: number): keyof typeof LOAD_FILL {
    if (load >= 60) return 'negative';
    return load >= 25 ? 'accent' : 'muted';
  }
</script>

<div class="mt-1.5">
  <FullCourtMeter
    percent={(displayedMinutes / FULL_COURT_MINUTE_TOTAL) * 100}
    fillClass={displayedMinutes === FULL_COURT_MINUTE_TOTAL
      ? 'bg-positive'
      : displayedMinutes > FULL_COURT_MINUTE_TOTAL
        ? 'bg-negative'
        : 'bg-primary'}
    ariaLabel={`${String(displayedMinutes)} of ${String(FULL_COURT_MINUTE_TOTAL)} minutes assigned`}
  />
  <p
    class="ui-micro mt-1.5 {displayedMinutes === FULL_COURT_MINUTE_TOTAL ? 'text-positive' : ''}"
    aria-live="polite"
  >
    {summary}
  </p>
  <p class="ui-micro mt-1 flex flex-wrap items-center gap-2.5" aria-hidden="true">
    <span class="inline-flex items-center gap-1.5">
      <i class="block h-2 w-3 rounded-full bg-gradient-to-r from-primary to-accent"></i>Starter
    </span>
    <span class="inline-flex items-center gap-1.5">
      <i class="block h-2 w-3 rounded-full bg-line-strong"></i>Bench
    </span>
    <span class="inline-flex items-center gap-1.5">
      <i class="block h-2 w-3 rounded-full ring-1 ring-accent/75 ring-inset"></i>Closer
    </span>
    <span class="ml-auto">0–48 min share</span>
  </p>
</div>

<div class="mt-3 grid gap-3 lg:grid-cols-2">
  {#each groups as group (group.label)}
    <section aria-label={`${group.label} minutes`}>
      <header class="flex items-baseline justify-between gap-2 px-0.5">
        <p class="ui-label" data-tone="muted">{group.label}</p>
        <p class="ui-micro">{group.total} min</p>
      </header>
      <ul class="mt-1.5 grid list-none gap-1.5 p-0">
        {#each group.rows as row (row.player.playerId)}
          {@const isLocked = lockedSet.has(row.player.playerId)}
          {@const load = loadTone(row.cumulativeLoad)}
          <li
            class="flex flex-wrap items-center gap-x-2.5 gap-y-2 rounded-xl border border-line-soft bg-surface-1 p-2.5 {row.starterSlot !==
            null
              ? 'border-l-[3px] border-l-primary/70'
              : ''} {isLocked ? 'border-accent/45' : ''}"
          >
            <div class="flex min-w-0 flex-1 basis-52 items-center gap-2.5">
              <FullCourtPortrait player={row.player} {art} size="md" />
              <div class="grid min-w-0 gap-0.5">
                {#if onOpenPlayer}
                  <button
                    type="button"
                    class="block max-w-full truncate text-left text-[13px] leading-tight font-bold outline-none underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`View profile for ${row.player.displayName}`}
                    onclick={() => onOpenPlayer(row.player.playerId)}
                  >
                    {row.player.displayName}
                  </button>
                {:else}
                  <span class="truncate text-[13px] leading-tight font-bold">
                    {row.player.displayName}
                  </span>
                {/if}
                <span class="ui-micro flex min-h-4 flex-wrap items-center gap-x-1.5">
                  <span>{roleLabel(row)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatPositions(row.player.positions)}</span>
                  {#if row.closer}<span class="text-accent">· Closer</span>{/if}
                  {#if row.health !== null}
                    <span
                      class={row.health.tone === 'unavailable'
                        ? 'text-negative'
                        : row.health.tone === 'fatigued'
                          ? 'text-accent'
                          : ''}
                    >
                      · {row.health.label}
                    </span>
                  {/if}
                  {#if row.player.overall != null}
                    <span>· {row.player.overall} OVR</span>
                  {/if}
                </span>
                <span class="mt-0.5 flex items-center gap-1.5">
                  <span class="ui-micro">Workload</span>
                  <FullCourtMeter
                    percent={row.cumulativeLoad}
                    trackClass="h-1.5 w-12 shrink"
                    fillClass={LOAD_FILL[load]}
                    ariaLabel={`Cumulative workload for ${row.player.displayName}: ${String(row.cumulativeLoad)}%`}
                  />
                  <span class="ui-micro tabular-nums {LOAD_TEXT[load]}">{row.cumulativeLoad}%</span>
                </span>
                <span class="mt-1 flex items-center gap-1.5" aria-hidden="true">
                  <FullCourtMeter
                    percent={(row.minutes / FULL_COURT_MAX_PLAYER_MINUTES) * 100}
                    trackClass="h-2 flex-1"
                    trackStyle={SHARE_TRACK_STYLE}
                    fillClass={`${row.starterSlot !== null ? 'bg-gradient-to-r from-primary to-accent' : 'bg-line-strong'}${row.closer ? ' ring-1 ring-accent/75 ring-inset' : ''}`}
                    ariaHidden
                  />
                  <span class="ui-micro tabular-nums">{row.minutes}</span>
                </span>
                {#if row.projection !== null}
                  {@const projection = row.projection}
                  {@const energyFill =
                    projection.capped || projection.energy <= 0.35
                      ? 'bg-negative'
                      : projection.energy <= 0.6
                        ? 'bg-accent'
                        : 'bg-positive'}
                  <span
                    class="mt-0.5 flex items-center gap-1 overflow-hidden font-mono text-[9px] whitespace-nowrap text-muted-foreground"
                    aria-label={`Projected ${String(projection.minutes)} minutes and ${String(Math.round(projection.energy * 100))} percent energy for ${row.player.displayName}`}
                  >
                    <span class="shrink-0 tracking-wide uppercase">Proj</span>
                    <span class="shrink-0 font-semibold text-foreground tabular-nums">
                      {projection.minutes} min
                    </span>
                    <span aria-hidden="true" class="opacity-60">·</span>
                    <span class="shrink-0">{Math.round(projection.energy * 100)}% energy</span>
                    <FullCourtMeter
                      percent={projection.energy * 100}
                      trackClass="h-1 w-6 shrink-0"
                      fillClass={energyFill}
                      ariaHidden
                    />
                    <span
                      class="shrink-0 rounded-full bg-negative/15 px-1.5 py-px text-[8px] font-bold tracking-wide text-negative uppercase {projection.capped
                        ? ''
                        : 'invisible'}"
                      title="Fatigue and substitutions keep this player below the target"
                      aria-hidden={projection.capped ? undefined : 'true'}
                    >
                      capped
                    </span>
                  </span>
                {/if}
              </div>
            </div>

            {#if readOnly}
              <p class="ml-auto font-display text-xl font-extrabold tabular-nums">
                {row.minutes} <span class="ui-micro">min</span>
              </p>
            {:else}
              <div class="grid w-full min-w-44 flex-1 gap-1 sm:w-44 sm:flex-none">
                <div class="flex items-center justify-between sm:justify-center sm:gap-1">
                  <button
                    type="button"
                    class={STEP_CLASS}
                    disabled={locked || row.minutes <= 0}
                    aria-label={`Decrease minutes for ${row.player.displayName}`}
                    onclick={() => onMinutes(row.player.playerId, row.minutes - 1)}
                  >
                    <Minus size={13} aria-hidden="true" />
                  </button>
                  <label class="inline-flex items-baseline gap-1 px-1">
                    <span class="sr-only">Minutes for {row.player.displayName}</span>
                    <input
                      type="number"
                      inputmode="numeric"
                      min="0"
                      max={FULL_COURT_MAX_PLAYER_MINUTES}
                      step="1"
                      class="min-h-8 w-12 border-b border-line-soft bg-transparent text-center font-mono text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      value={row.minutes}
                      disabled={locked}
                      oninput={(event) =>
                        onMinutes(
                          row.player.playerId,
                          clampFullCourtPlayerMinutes(event.currentTarget.valueAsNumber),
                        )}
                    />
                    <span class="ui-micro" aria-hidden="true">min</span>
                  </label>
                  <button
                    type="button"
                    class={STEP_CLASS}
                    disabled={locked || row.minutes >= FULL_COURT_MAX_PLAYER_MINUTES}
                    aria-label={`Increase minutes for ${row.player.displayName}`}
                    onclick={() => onMinutes(row.player.playerId, row.minutes + 1)}
                  >
                    <Plus size={13} aria-hidden="true" />
                  </button>
                </div>
                <input
                  type="range"
                  class="ui-range min-w-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  min="0"
                  max={FULL_COURT_MAX_PLAYER_MINUTES}
                  step="1"
                  value={row.minutes}
                  disabled={locked}
                  style={`--ui-range-progress: ${String((row.minutes / FULL_COURT_MAX_PLAYER_MINUTES) * 100)}%`}
                  aria-label={`Minutes slider for ${row.player.displayName}`}
                  aria-valuetext={`${String(row.minutes)} minutes`}
                  oninput={(event) =>
                    onMinutes(
                      row.player.playerId,
                      clampFullCourtPlayerMinutes(event.currentTarget.valueAsNumber),
                    )}
                />
              </div>

              <div class="flex items-center gap-1">
                <select
                  class="min-h-9 max-w-20 rounded-md border border-line-soft bg-surface-2 px-1 text-[11px] text-muted-foreground outline-none hover:border-primary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  value=""
                  disabled={locked}
                  aria-label={`Quick minute preset for ${row.player.displayName}`}
                  title="Quick set minutes"
                  onchange={(event) => {
                    const raw = event.currentTarget.value;
                    if (raw === '') return;
                    onMinutes(row.player.playerId, Number(raw));
                    event.currentTarget.value = '';
                  }}
                >
                  <option value="">Set</option>
                  {#each MINUTE_PRESETS as preset (preset.value)}
                    <option value={preset.value}>{preset.label}</option>
                  {/each}
                </select>
                <button
                  type="button"
                  class="grid size-9 shrink-0 place-items-center rounded-full border outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45 {isLocked
                    ? 'border-accent/60 bg-accent/15 text-accent'
                    : 'border-line-soft bg-surface-2 text-muted-foreground hover:text-foreground'}"
                  disabled={locked}
                  aria-pressed={isLocked}
                  aria-label={isLocked
                    ? `Unlock minutes for ${row.player.displayName}`
                    : `Lock minutes for ${row.player.displayName}`}
                  title={isLocked
                    ? 'Keep this minute target when rebalancing'
                    : 'Lock this minute target'}
                  onclick={() => onToggleLock(row.player.playerId)}
                >
                  {#if isLocked}
                    <Lock size={13} aria-hidden="true" />
                  {:else}
                    <LockOpen size={13} aria-hidden="true" />
                  {/if}
                </button>
                {#if row.starterSlot !== null && onSelectStarter !== undefined}
                  <Button
                    type="button"
                    tone="ghost"
                    size="sm"
                    disabled={locked}
                    aria-label={`Swap ${row.player.displayName}, starter ${row.starterSlot + 1}`}
                    onclick={() => (activeStarterSlot = row.starterSlot)}
                  >
                    Swap
                  </Button>
                {/if}
                {#if row.starterSlot === null && !row.closer && row.minutes > 0}
                  <Button
                    type="button"
                    tone="ghost"
                    size="sm"
                    disabled={locked}
                    aria-label={`Sit ${row.player.displayName}`}
                    onclick={() => onSit(row.player.playerId)}
                  >
                    Sit
                  </Button>
                {/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/each}
</div>

{#if activeStarterSlot !== null && !locked && onSelectStarter !== undefined}
  <FullCourtPlayerPicker
    players={roster}
    {art}
    label={`Change Starter ${activeStarterSlot + 1}`}
    selectedId={activeStarter?.playerId ?? null}
    onSelect={(playerId) => {
      if (activeStarterSlot === null) return;
      onSelectStarter?.(activeStarterSlot, playerId);
      activeStarterSlot = null;
    }}
    onClose={() => (activeStarterSlot = null)}
  />
{/if}

{#if onToggleClosingFive !== undefined}
  <div class="mt-4 border-t border-line-soft pt-3">
    <label class="flex items-center gap-2 text-sm font-semibold">
      <input
        type="checkbox"
        class="size-4 accent-primary"
        checked={closingFive !== null}
        disabled={locked}
        onchange={(event) => onToggleClosingFive?.(event.currentTarget.checked)}
      />
      Set a closing five
    </label>
    <p class="mt-1 text-[11px] leading-snug text-muted-foreground">
      Optional. Used in late, close games.
    </p>
    {#if closingFive !== null && onClosingFiveChange !== undefined}
      <div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        {#each CLOSING_SLOTS as slot (slot)}
          <FullCourtSelect
            label={`Closer ${slot + 1}`}
            value={closingFive[slot] ?? ''}
            disabled={locked}
            onchange={(playerId) =>
              onClosingFiveChange?.(replaceFullCourtLineupSlot(closingFive, slot, playerId))}
          >
            {#each roster as player (player.playerId)}
              <option value={player.playerId}>
                {player.displayName} · {formatPositions(player.positions)}
              </option>
            {/each}
          </FullCourtSelect>
        {/each}
      </div>
    {/if}
  </div>
{/if}
