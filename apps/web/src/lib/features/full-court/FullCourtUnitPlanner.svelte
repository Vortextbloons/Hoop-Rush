<script lang="ts">
  import type { SimulationPlayer } from '@hoop-rush/data-contracts';
  import Button from '#lib/components/ui/Button.svelte';
  import { FULL_COURT_SELECT_CLASS } from './full-court-controls.ts';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    FULL_COURT_MAX_UNITS,
    FULL_COURT_UNIT_MINUTE_BUDGET,
    FULL_COURT_UNIT_NAME_MAX_LENGTH,
    clampFullCourtUnitMinutes,
    fullCourtLineupMatches,
    type FullCourtNamedUnitDraft,
  } from './full-court-coaching-presenter.ts';
  import FullCourtField from './FullCourtField.svelte';
  import FullCourtLineupSlots from './FullCourtLineupSlots.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import FullCourtSelect from './FullCourtSelect.svelte';

  const SLOTS = [0, 1, 2, 3, 4] as const;
  const OPEN_STYLE =
    'background-image: repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in srgb, var(--color-line-soft) 70%, transparent) 4px 5px)';

  let {
    units,
    roster,
    closingFive = null,
    art = null,
    locked = false,
    onAdd,
    onRemove,
    onRename,
    onMinutes,
    onLineup,
    onUseAsClosingFive,
    onSwapMinutes,
  }: {
    units: readonly FullCourtNamedUnitDraft[];
    roster: readonly SimulationPlayer[];
    closingFive?: readonly string[] | null;
    art?: FullCourtArt | null;
    locked?: boolean;
    onAdd: () => void;
    onRemove: (index: number) => void;
    onRename: (index: number, name: string) => void;
    onMinutes: (index: number, minutes: number) => void;
    onLineup: (index: number, playerIds: string[]) => void;
    onUseAsClosingFive: (index: number) => void;
    onSwapMinutes: (left: number, right: number) => void;
  } = $props();

  const playerById = $derived(
    new Map<string, SimulationPlayer>(roster.map((player) => [player.playerId, player])),
  );
  const planned = $derived(units.reduce((total, unit) => total + (unit.plannedMinutes ?? 0), 0));
  const segments = $derived(
    units
      .map((unit, index) => ({ unit, index }))
      .filter((entry) => (entry.unit.plannedMinutes ?? 0) > 0),
  );
  const remaining = $derived(Math.max(0, FULL_COURT_UNIT_MINUTE_BUDGET - planned));
  const overBudget = $derived(planned > FULL_COURT_UNIT_MINUTE_BUDGET);

  let firstIndex = $state(0);
  let secondIndex = $state(1);
  const first = $derived(units[firstIndex] ?? units[0]);
  const second = $derived(units[secondIndex] ?? units[1]);
  const compare = $derived.by(() => {
    if (first === undefined || second === undefined || first === second) return [];
    const delta = (second.plannedMinutes ?? 0) - (first.plannedMinutes ?? 0);
    return roster.flatMap((player) => {
      const firstHas = first.playerIds.includes(player.playerId);
      const secondHas = second.playerIds.includes(player.playerId);
      return firstHas === secondHas ? [] : [{ player, minutes: firstHas ? delta : -delta }];
    });
  });

  function unitPlayers(unit: FullCourtNamedUnitDraft): SimulationPlayer[] {
    return unit.playerIds
      .map((playerId) => playerById.get(playerId))
      .filter((player): player is SimulationPlayer => player !== undefined);
  }

  function matchesClosingFive(unit: FullCourtNamedUnitDraft): boolean {
    return closingFive !== null && fullCourtLineupMatches(unit.playerIds, closingFive);
  }
</script>

<div class="grid gap-3">
  <div class="rounded-xl border border-line-soft bg-surface-1 p-3">
    <div class="flex items-baseline justify-between gap-2">
      <p class="ui-label">Second-quarter plan</p>
      <p class="ui-micro {overBudget ? 'text-negative' : ''}">
        {planned} / {FULL_COURT_UNIT_MINUTE_BUDGET} min
      </p>
    </div>
    <div
      class="mt-1.5 flex h-6 overflow-hidden rounded-md bg-surface-3"
      role="img"
      aria-label={`Second-quarter unit plan: ${String(planned)} of ${String(FULL_COURT_UNIT_MINUTE_BUDGET)} minutes across ${String(segments.length)} ${segments.length === 1 ? 'named unit' : 'named units'}`}
    >
      {#each segments as segment, index (segment.unit.name + String(segment.index))}
        <span
          class="flex min-w-0 items-center justify-center gap-1 overflow-hidden bg-primary px-1.5 font-mono text-[9px] font-bold whitespace-nowrap text-primary-foreground {index >
          0
            ? 'border-l border-background/65'
            : ''}"
          style:width={`${String(((segment.unit.plannedMinutes ?? 0) / FULL_COURT_UNIT_MINUTE_BUDGET) * 100)}%`}
          style:opacity={`${String(Math.max(0.45, 1 - index * 0.1))}`}
        >
          <span class="truncate">{segment.unit.name || 'Unit'}</span>
          <span class="opacity-75">{segment.unit.plannedMinutes}</span>
        </span>
      {/each}
      {#if overBudget}
        <span
          class="flex flex-1 items-center justify-center bg-negative px-1.5 font-mono text-[9px] font-bold whitespace-nowrap text-destructive-foreground"
        >
          Over budget
        </span>
      {:else if remaining > 0}
        <span
          class="flex min-w-0 items-center justify-center bg-surface-2 px-1.5 font-mono text-[9px] font-bold whitespace-nowrap text-muted-foreground {segments.length >
          0
            ? 'border-l border-background/65'
            : ''}"
          style={OPEN_STYLE}
          style:width={`${String((remaining / FULL_COURT_UNIT_MINUTE_BUDGET) * 100)}%`}
        >
          Open
        </span>
      {/if}
    </div>
    <div class="ui-micro mt-1 flex justify-between" aria-hidden="true">
      <span>Tip-off Q2</span>
      <span>12:00</span>
    </div>
  </div>

  {#if units.length >= 2 && first && second}
    <details class="rounded-lg border border-line-soft bg-surface-1 p-3">
      <summary class="flex min-h-11 cursor-pointer items-center text-sm font-semibold"
        >Compare two units</summary
      >
      <div class="mt-2 grid grid-cols-2 gap-2">
        {#each [{ unit: first, side: 'First' }, { unit: second, side: 'Second' }] as item (item.side)}
          <div class="min-w-0 rounded-lg bg-surface-2 p-2">
            <FullCourtSelect
              label={`${item.side} unit`}
              labelClass="ui-label"
              value={String(units.indexOf(item.unit))}
              onchange={(raw) => {
                if (item.side === 'First') firstIndex = Number(raw);
                else secondIndex = Number(raw);
              }}
            >
              {#each units as unit, index (index)}
                <option value={index}>{unit.name || `Unit ${index + 1}`}</option>
              {/each}
            </FullCourtSelect>
            <p class="mt-2 text-sm font-semibold">{item.unit.plannedMinutes ?? 0} planned min</p>
            <ul class="mt-1 list-none space-y-1 p-0 text-xs break-words">
              {#each unitPlayers(item.unit) as player (player.playerId)}
                <li>{player.displayName}</li>
              {/each}
            </ul>
          </div>
        {/each}
      </div>
      {#if first !== second && (first.plannedMinutes ?? 0) !== (second.plannedMinutes ?? 0)}
        {#if compare.length > 0}
          <p class="ui-label mt-3">Player minutes after swapping</p>
          <ul class="mt-1 grid list-none gap-1 p-0 text-sm sm:grid-cols-2">
            {#each compare as { player, minutes } (player.playerId)}
              <li>{player.displayName} · {minutes > 0 ? '+' : ''}{minutes} min</li>
            {/each}
          </ul>
        {/if}
        <Button
          class="mt-3 min-h-11"
          tone="secondary"
          disabled={locked}
          onclick={() => onSwapMinutes(units.indexOf(first), units.indexOf(second))}
          >Swap planned minutes</Button
        >
      {/if}
    </details>
  {/if}

  {#if units.length === 0}
    <p
      class="rounded-lg border border-dashed border-line-soft px-3 py-2.5 text-xs leading-relaxed text-muted-foreground"
    >
      No named units. Add a five you can reuse in a closing rule or copy to the closing five.
    </p>
  {:else}
    <ul class="grid list-none gap-2 p-0">
      {#each units as unit, index (index)}
        {@const players = unitPlayers(unit)}
        <li class="rounded-xl border border-line-soft bg-surface-1 p-3">
          <div class="flex flex-wrap items-end justify-between gap-2.5">
            <div class="flex items-center gap-1" aria-hidden="true">
              {#each SLOTS as slot (slot)}
                {@const player = playerById.get(unit.playerIds[slot] ?? '')}
                {#if player !== undefined}
                  <FullCourtPortrait {player} {art} size="xs" />
                {:else}
                  <span
                    class="grid size-6 place-items-center rounded-full border border-dashed border-line-soft text-[10px] text-muted-foreground"
                    >+</span
                  >
                {/if}
              {/each}
            </div>
            <FullCourtField label="Planned minutes" class="min-w-44 flex-1">
              <span class="flex min-w-0 items-center gap-1.5">
                <input
                  type="range"
                  class="ui-range min-w-0 flex-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  min="0"
                  max={FULL_COURT_UNIT_MINUTE_BUDGET}
                  step="1"
                  value={unit.plannedMinutes ?? 0}
                  disabled={locked}
                  style={`--ui-range-progress: ${String(((unit.plannedMinutes ?? 0) / FULL_COURT_UNIT_MINUTE_BUDGET) * 100)}%`}
                  aria-label={`Planned minutes slider for ${unit.name || 'unit'}`}
                  aria-valuetext={`${String(unit.plannedMinutes ?? 0)} minutes`}
                  oninput={(event) =>
                    onMinutes(index, clampFullCourtUnitMinutes(event.currentTarget.valueAsNumber))}
                />
                <input
                  type="number"
                  min="0"
                  max={FULL_COURT_UNIT_MINUTE_BUDGET}
                  step="1"
                  class="min-h-8 w-11 shrink-0 rounded-md border border-line-soft bg-surface-2 px-1 text-center font-mono text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  value={unit.plannedMinutes ?? 0}
                  disabled={locked}
                  aria-label={`Planned minutes for ${unit.name || 'unit'}`}
                  oninput={(event) =>
                    onMinutes(index, clampFullCourtUnitMinutes(event.currentTarget.valueAsNumber))}
                />
                <span class="ui-micro" aria-hidden="true">min</span>
              </span>
            </FullCourtField>
          </div>

          <div class="mt-2.5 flex flex-wrap items-end gap-2">
            <FullCourtField label="Unit name" class="min-w-44 flex-1">
              <input
                type="text"
                class={FULL_COURT_SELECT_CLASS}
                maxlength={FULL_COURT_UNIT_NAME_MAX_LENGTH}
                value={unit.name}
                disabled={locked}
                oninput={(event) => onRename(index, event.currentTarget.value)}
              />
            </FullCourtField>
            <div class="flex flex-wrap gap-1.5">
              <Button
                tone="secondary"
                size="sm"
                type="button"
                disabled={locked}
                onclick={() => onUseAsClosingFive(index)}
              >
                Use as closing five
              </Button>
              <Button
                tone="ghost"
                size="sm"
                type="button"
                disabled={locked}
                onclick={() => onRemove(index)}
              >
                Remove
              </Button>
            </div>
          </div>

          <div class="mt-2">
            <FullCourtLineupSlots
              playerIds={unit.playerIds}
              {roster}
              labelPrefix="Player"
              compact
              disabled={locked}
              onChange={(playerIds) => onLineup(index, playerIds)}
            />
          </div>

          {#if matchesClosingFive(unit)}
            <p class="ui-micro mt-1.5 text-accent">Current closing five</p>
          {/if}
          {#if players.length < SLOTS.length}
            <p class="mt-1.5 text-[11px] leading-snug font-semibold text-accent">
              This unit has {players.length} of 5 players. Choose a full five to use it.
            </p>
          {/if}
          {#if unit.name.trim().length === 0}
            <p class="mt-1.5 text-[11px] leading-snug font-semibold text-accent">
              Give this unit a name so you can find it in a rule.
            </p>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  <div class="mt-1">
    <Button
      tone="secondary"
      type="button"
      disabled={locked || units.length >= FULL_COURT_MAX_UNITS}
      onclick={onAdd}
    >
      Add named unit
    </Button>
  </div>
</div>
