<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { RewritePlayer, RewriteTier } from '@hoop-rush/data-contracts';
  import type { computeRewriteMinutePlan } from '@hoop-rush/engine';
  import { ArrowDown, ArrowUp, HeartPulse, ShieldCheck } from '@lucide/svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import { REWRITE_TIER_OPTIONS, fatigueTone, freshnessLabel } from './rewrite-presentation.js';
  interface RewriteRosterRow {
    player: RewritePlayer;
    tier: RewriteTier;
    expectedMinutes: number;
    realMinutes: number;
    fatigue: number;
    injuryGames: number;
    injuryLabel: string | null;
    gamesMissed: number;
    fit: number;
    warning: ReturnType<typeof computeRewriteMinutePlan>['warnings'][number] | null;
    minutesDelta: number;
  }

  interface RewritePositionMinutes {
    pos: string;
    primary: number;
    secondary: number;
    count: number;
    balanced: boolean;
    pct: number;
  }

  let {
    rosterRows,
    positionMinutes,
    pinnedTargets,
    pinnedCount,
    busy = false,
    hasWarnings,
    selectedPlayerId,
    onSetTier,
    onSetMinutes = undefined,
    onClearMinutes = undefined,
    onSetMinuteTargets = undefined,
    onResetMinutes = undefined,
    onSelect,
  }: {
    rosterRows: readonly RewriteRosterRow[];
    positionMinutes: readonly RewritePositionMinutes[];
    pinnedTargets: Record<string, number>;
    pinnedCount: number;
    busy?: boolean;
    hasWarnings: boolean;
    selectedPlayerId: string | null;
    onSetTier: (playerId: string, tier: RewriteTier) => void;
    onSetMinutes?: (playerId: string, minutes: number) => void;
    onClearMinutes?: (playerId: string) => void;
    onSetMinuteTargets?: (targets: Record<string, number>) => void;
    onResetMinutes?: () => void;
    onSelect: (playerId: string) => void;
  } = $props();

  // Live draft values while dragging/typing; cleared on commit so the display
  // falls back to the plan's expected minutes (which the optimistic save has
  // already recomputed). Commits happen once per gesture, not per tick.
  let draftMinutes = $state<Record<string, number | undefined>>({});

  function displayMinutes(row: RewriteRosterRow): number {
    return draftMinutes[row.player.playerId] ?? Math.round(row.expectedMinutes);
  }

  function previewMinutes(playerId: string, value: number): void {
    if (Number.isFinite(value)) {
      draftMinutes[playerId] = Math.round(Math.min(40, Math.max(0, value)));
    }
  }

  function commitMinutes(playerId: string, value: number): void {
    draftMinutes[playerId] = undefined;
    if (!Number.isFinite(value) || onSetMinutes === undefined) return;
    onSetMinutes(playerId, Math.round(Math.min(40, Math.max(0, value))));
  }

  function releaseMinutes(playerId: string): void {
    draftMinutes[playerId] = undefined;
    onClearMinutes?.(playerId);
  }

  function stepMinutes(playerId: string, delta: number): void {
    const live = rosterRows.find((row) => row.player.playerId === playerId);
    const base = draftMinutes[playerId] ?? Math.round(live?.expectedMinutes ?? 0);
    const next = Math.round(Math.min(40, Math.max(0, base + delta)));
    if (next === base) return;
    draftMinutes[playerId] = next;
    onSetMinutes?.(playerId, next);
  }

  // Hold-to-repeat for the steppers: stepping starts after a short delay and
  // then repeats fast; the trailing click is swallowed so it doesn't double-step.
  let holdTimeout: ReturnType<typeof setTimeout> | null = null;
  let holdInterval: ReturnType<typeof setInterval> | null = null;
  let holdStepped = false;

  function stopHold(): void {
    if (holdTimeout !== null) {
      clearTimeout(holdTimeout);
      holdTimeout = null;
    }
    if (holdInterval !== null) {
      clearInterval(holdInterval);
      holdInterval = null;
    }
  }

  onDestroy(stopHold);

  function startHold(playerId: string, delta: number): void {
    stopHold();
    holdStepped = false;
    holdTimeout = setTimeout(() => {
      holdStepped = true;
      stepMinutes(playerId, delta);
      holdInterval = setInterval(() => stepMinutes(playerId, delta), 60);
    }, 380);
  }

  function handleStepperClick(event: MouseEvent, playerId: string, delta: number): void {
    if (holdStepped) {
      holdStepped = false;
      event.preventDefault();
      return;
    }
    stepMinutes(playerId, delta);
  }

  // Rotation presets: one click pins a whole rotation (Reset auto releases all).
  type PresetKind = 'real' | 'even' | 'heavy';

  const rotationPool = $derived(
    rosterRows
      .filter((row) => row.expectedMinutes > 0)
      .sort((left, right) => right.expectedMinutes - left.expectedMinutes),
  );
  const pinnedSum = $derived(Object.values(pinnedTargets).reduce((sum, value) => sum + value, 0));
  const autoPool = $derived(Math.max(0, 240 - pinnedSum));
  const hasRealPreset = $derived(rosterRows.some((row) => Math.round(row.realMinutes) > 0));

  function presetRecord(kind: PresetKind): Record<string, number> {
    const record: Record<string, number> = {};
    if (kind === 'real') {
      for (const row of rosterRows) {
        const minutes = Math.round(row.realMinutes);
        if (minutes > 0) record[row.player.playerId] = Math.min(40, minutes);
      }
      return record;
    }
    const topTen = rotationPool.slice(0, 10);
    for (const row of rosterRows) {
      const rank = topTen.indexOf(row);
      record[row.player.playerId] =
        kind === 'even' ? (rank >= 0 ? 24 : 0) : rank < 0 ? 0 : rank < 5 ? 34 : 14;
    }
    return record;
  }

  function sameTargets(left: Record<string, number>, right: Record<string, number>): boolean {
    const leftKeys = Object.keys(left);
    if (leftKeys.length !== Object.keys(right).length) return false;
    return leftKeys.every((key) => right[key] === left[key]);
  }

  const activePreset = $derived.by((): PresetKind | null => {
    if (pinnedCount === 0) return null;
    for (const kind of ['real', 'even', 'heavy'] as const) {
      if (sameTargets(pinnedTargets, presetRecord(kind))) return kind;
    }
    return null;
  });

  function applyPreset(kind: PresetKind): void {
    if (busy || onSetMinuteTargets === undefined) return;
    draftMinutes = {};
    onSetMinuteTargets(presetRecord(kind));
  }
</script>

<!-- Minutes Per Position Balance Bars (Screenshot 5!) -->
<Panel as="section" padding="sm" aria-labelledby="rw-pos-title">
  <div class="mb-2 flex flex-wrap items-baseline justify-between gap-1.5">
    <h3 id="rw-pos-title" class="m-0 font-display text-[1.12rem] font-extrabold tracking-wide">
      MINUTES PER POSITION
    </h3>
    <span class="font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-[var(--rw-dim)]">
      TARGET: 48 MIN PRIMARY
    </span>
  </div>
  <div class="grid gap-1.5">
    {#each positionMinutes as p (p.pos)}
      <div class="grid grid-cols-[2.1rem_minmax(0,1fr)_2.2rem_3.4rem] items-center gap-2.5">
        <span
          class="font-display text-[0.92rem] font-extrabold tracking-[0.04em] text-[var(--rw-ink)]"
        >
          {p.pos}
        </span>
        <div class="relative h-[0.45rem] rounded-full bg-[#272a36]">
          <span
            class="block h-full rounded-full transition-[width] duration-300 {p.balanced
              ? 'bg-[linear-gradient(90deg,#16a34a,#4ade80)]'
              : 'bg-[linear-gradient(90deg,#d97706,#f59e0b)]'}"
            data-balanced={p.balanced ? 'true' : 'false'}
            style:width={`${p.pct}%`}
          ></span>
          <i class="absolute -top-[0.2rem] -bottom-[0.2rem] w-0.5 bg-white/55" style:left="66.6%"
          ></i>
        </div>
        <span class="text-right font-mono text-[0.6875rem] font-extrabold text-white">
          {p.primary}
        </span>
        <span class="text-right font-mono text-[0.6875rem] text-[var(--rw-dim)]">
          {p.secondary} SEC
        </span>
      </div>
    {/each}
  </div>
</Panel>

<!-- Volt-Lime Highlighted Rotation Board (Screenshots 4 & 5!) -->
<Panel as="section" padding="sm" aria-labelledby="rw-roster-table-title">
  <div
    class="mb-3 flex items-start justify-between gap-3 [&_h3]:mt-0.5 [&_h3]:font-display [&_h3]:text-[1.35rem] [&_h3]:leading-none [&_h3]:font-extrabold [&_h3]:uppercase"
  >
    <div>
      <p class="bcast-kicker">
        DRAG, TYPE, OR TAP – / +
        <span class="rw-hold-hint">(HOLD TO REPEAT)</span> · APPLIES INSTANTLY
      </p>
      <h3
        id="rw-roster-table-title"
        class="mt-0.5 font-display text-[1.35rem] leading-none font-extrabold uppercase"
      >
        Rotation Board
      </h3>
    </div>
    <div class="flex flex-col items-end gap-1.5">
      <p
        class="m-0 flex flex-wrap items-center justify-end gap-1.5 font-mono text-[0.6875rem] font-extrabold tracking-[0.06em] uppercase"
        aria-live="polite"
      >
        {#if pinnedCount > 0}
          <span class="rw-budget-chip" data-warn={pinnedSum >= 240 ? 'true' : undefined}>
            Pinned {pinnedCount} · {pinnedSum} min
          </span>
          <span class="rw-budget-chip" data-warn={pinnedSum >= 240 ? 'true' : undefined}>
            {pinnedSum >= 240 ? 'Pins scaled to fit 240' : `${autoPool} min auto`}
          </span>
        {:else}
          <span class="rw-budget-chip">Auto rotation · 240 min</span>
        {/if}
      </p>
      {#if onSetMinuteTargets !== undefined}
        <div class="flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            class="rw-preset-btn"
            data-active={activePreset === 'real' ? 'true' : undefined}
            aria-pressed={activePreset === 'real'}
            disabled={busy || !hasRealPreset}
            onclick={() => applyPreset('real')}
          >
            Match real minutes
          </button>
          <button
            type="button"
            class="rw-preset-btn"
            data-active={activePreset === 'even' ? 'true' : undefined}
            aria-pressed={activePreset === 'even'}
            disabled={busy || rotationPool.length === 0}
            onclick={() => applyPreset('even')}
          >
            Even top 10
          </button>
          <button
            type="button"
            class="rw-preset-btn"
            data-active={activePreset === 'heavy' ? 'true' : undefined}
            aria-pressed={activePreset === 'heavy'}
            disabled={busy || rotationPool.length === 0}
            onclick={() => applyPreset('heavy')}
          >
            Heavy starters
          </button>
          {#if pinnedCount > 0 && onResetMinutes}
            <button
              type="button"
              class="rw-preset-btn rw-preset-reset"
              disabled={busy}
              onclick={() => onResetMinutes()}
            >
              Reset auto ({pinnedCount})
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </div>

  <div class="overflow-x-auto rounded-[0.22rem] border border-[var(--rw-line)]">
    <table
      class="rw-roster-table w-full min-w-202 border-collapse text-[0.76rem] [&_tbody_td]:px-2 [&_tbody_td]:py-1.5 [&_tbody_td]:text-left [&_tbody_td]:align-middle [&_tbody_th]:px-2 [&_tbody_th]:py-1.5 [&_tbody_th]:text-left [&_tbody_th]:align-middle [&_thead_th]:border-b [&_thead_th]:border-[var(--rw-line-strong)] [&_thead_th]:bg-[#0d0e13] [&_thead_th]:px-2 [&_thead_th]:py-2 [&_thead_th]:font-mono [&_thead_th]:text-[0.6875rem] [&_thead_th]:font-extrabold [&_thead_th]:tracking-[0.08em] [&_thead_th]:text-[var(--rw-muted)] [&_thead_th]:uppercase"
    >
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Pos</th>
          <th scope="col" class="text-center">OVR</th>
          <th scope="col">Tier</th>
          <th scope="col">Minutes</th>
          <th scope="col" class="text-right">Real</th>
          <th scope="col">Fatigue</th>
          <th scope="col" class="text-right">Fit</th>
        </tr>
      </thead>
      <tbody>
        {#each rosterRows as row (row.player.playerId)}
          {@const selected = selectedPlayerId === row.player.playerId}
          {@const delta = Math.round(row.minutesDelta)}
          {@const currentMin = Math.round(row.expectedMinutes)}
          {@const isPinned = pinnedTargets[row.player.playerId] !== undefined}
          <tr
            data-warning={row.warning?.kind}
            data-out={row.injuryGames > 0 ? 'true' : undefined}
            data-selected={selected ? 'true' : undefined}
            onclick={() => onSelect(row.player.playerId)}
          >
            <th scope="row">
              <div class="flex items-center gap-2">
                <PlayerFace
                  player={row.player}
                  size="sm"
                  ring={selected ? 'none' : 'soft'}
                  legacyMask
                />
                <div class="grid min-w-34">
                  <span class="inline-flex items-center gap-1 font-bold leading-[1.15]">
                    {row.player.displayName}
                    {#if row.player.isRookie}<em
                        class="grid h-3.5 w-3.5 place-items-center rounded-[0.14rem] bg-[#272a36] font-mono text-[0.6875rem] font-extrabold text-[#d4f536] not-italic"
                      >
                        R
                      </em>{/if}
                  </span>
                  <span class="font-mono text-[0.6875rem] text-[var(--rw-muted)]">
                    age {row.player.age}
                    {#if row.injuryGames > 0}
                      · <b class="text-[var(--rw-bad)]">
                        {row.injuryLabel ?? 'OUT'} ({row.injuryGames}G)
                      </b>
                    {/if}
                  </span>
                </div>
              </div>
            </th>
            <td
              data-label="Pos"
              class="font-mono text-[0.6875rem] font-extrabold text-[var(--rw-muted)]"
            >
              {row.player.positions.playable[0] ?? 'SF'}
            </td>
            <td
              data-label="OVR"
              class="text-center font-display text-[1.12rem] font-extrabold tabular-nums"
            >
              {row.player.summaryRatings.overallRating}
            </td>
            <td data-label="Tier">
              <div
                class="rw-tier-group"
                role="group"
                aria-label={`Minute tier for ${row.player.displayName}`}
              >
                {#each REWRITE_TIER_OPTIONS as option (option.value)}
                  <button
                    type="button"
                    class="rw-tier-pill"
                    aria-pressed={row.tier === option.value}
                    data-active={row.tier === option.value ? 'true' : undefined}
                    disabled={busy}
                    onclick={(event) => {
                      event.stopPropagation();
                      onSetTier(row.player.playerId, option.value);
                    }}
                  >
                    {option.label}
                  </button>
                {/each}
              </div>
            </td>
            <td data-label="Minutes">
              <div role="presentation" onclick={(event) => event.stopPropagation()}>
                <div class="rw-min-ctrl" data-pinned={isPinned ? 'true' : undefined}>
                  {#if onSetMinutes}
                    <button
                      type="button"
                      class="rw-min-step"
                      aria-label={`Decrease minutes for ${row.player.displayName}`}
                      disabled={busy || displayMinutes(row) <= 0}
                      onpointerdown={() => startHold(row.player.playerId, -1)}
                      onpointerup={stopHold}
                      onpointerleave={stopHold}
                      onpointercancel={stopHold}
                      oncontextmenu={(event) => event.preventDefault()}
                      onclick={(event) => handleStepperClick(event, row.player.playerId, -1)}
                    >
                      –
                    </button>
                    <input
                      type="number"
                      class="rw-min-num"
                      min="0"
                      max="40"
                      step="1"
                      inputmode="numeric"
                      value={displayMinutes(row)}
                      aria-label={`Minutes for ${row.player.displayName}${isPinned ? ', pinned target' : ', auto-allocated'}`}
                      disabled={busy}
                      onfocus={(event) => event.currentTarget.select()}
                      oninput={(event) =>
                        previewMinutes(row.player.playerId, event.currentTarget.valueAsNumber)}
                      onchange={(event) =>
                        commitMinutes(row.player.playerId, event.currentTarget.valueAsNumber)}
                      onkeydown={(event) => {
                        if (event.key === 'Enter') {
                          commitMinutes(row.player.playerId, event.currentTarget.valueAsNumber);
                          event.currentTarget.blur();
                        }
                      }}
                    />
                    {#if isPinned}<i class="rw-pin-dot" aria-hidden="true"></i>{/if}
                    <button
                      type="button"
                      class="rw-min-step"
                      aria-label={`Increase minutes for ${row.player.displayName}`}
                      disabled={busy || displayMinutes(row) >= 40}
                      onpointerdown={() => startHold(row.player.playerId, 1)}
                      onpointerup={stopHold}
                      onpointerleave={stopHold}
                      onpointercancel={stopHold}
                      oncontextmenu={(event) => event.preventDefault()}
                      onclick={(event) => handleStepperClick(event, row.player.playerId, 1)}
                    >
                      +
                    </button>
                    <input
                      type="range"
                      class="rw-min-slider"
                      min="0"
                      max="40"
                      step="1"
                      value={displayMinutes(row)}
                      style={`--rw-min-pct:${(displayMinutes(row) / 40) * 100}%`}
                      aria-label={`Minutes for ${row.player.displayName}`}
                      disabled={busy}
                      oninput={(event) =>
                        previewMinutes(row.player.playerId, Number(event.currentTarget.value))}
                      onchange={(event) =>
                        commitMinutes(row.player.playerId, Number(event.currentTarget.value))}
                    />
                  {:else}
                    <div class="rw-min-track">
                      <span
                        class="rw-min-fill"
                        style:width={`${Math.min(100, (row.expectedMinutes / 40) * 100)}%`}
                      ></span>
                    </div>
                    <strong class="rw-min-val">
                      {currentMin}{#if isPinned}<i class="rw-pin-dot" aria-hidden="true"></i>{/if}
                    </strong>
                  {/if}
                  {#if delta > 1}
                    <span
                      class="inline-flex min-w-7 flex-none items-center font-mono text-[0.6875rem] font-extrabold text-[var(--rw-good)]"
                    >
                      <ArrowUp size={10} />{delta}
                    </span>
                  {:else if delta < -1}
                    <span
                      class="inline-flex min-w-7 flex-none items-center font-mono text-[0.6875rem] font-extrabold text-[var(--rw-bad)]"
                    >
                      <ArrowDown size={10} />{Math.abs(delta)}
                    </span>
                  {:else}
                    <span
                      class="inline-flex min-w-7 flex-none items-center font-mono text-[0.6875rem] font-extrabold invisible"
                      aria-hidden="true"
                    ></span>
                  {/if}
                </div>
                {#if onSetMinutes}
                  <div class="rw-min-quick">
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Pin ${row.player.displayName} to his real ${Math.round(row.realMinutes)} minutes`}
                      onclick={() => commitMinutes(row.player.playerId, row.realMinutes)}
                    >
                      Real {Math.round(row.realMinutes)}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Set ${row.player.displayName} to zero minutes`}
                      onclick={() => commitMinutes(row.player.playerId, 0)}
                    >
                      0
                    </button>
                    {#if isPinned && onClearMinutes}
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Release ${row.player.displayName} back to auto minutes`}
                        onclick={() => releaseMinutes(row.player.playerId)}
                      >
                        Auto
                      </button>
                    {/if}
                  </div>
                {/if}
              </div>
            </td>
            <td
              data-label="Real"
              class="text-right font-mono text-[0.6875rem] font-bold text-[var(--rw-real)]"
            >
              {row.realMinutes.toFixed(1)}
            </td>
            <td data-label="Fatigue">
              <div class="grid min-w-22 gap-1">
                <Meter
                  value={row.fatigue}
                  max={100}
                  size="sm"
                  tone={fatigueTone(row.fatigue)}
                  ariaLabel={`Fatigue for ${row.player.displayName}`}
                  valueText={`${freshnessLabel(row.fatigue)} ${Math.round(row.fatigue)}%`}
                />
                <span
                  class="inline-flex items-center gap-1 font-mono text-[0.6875rem] font-extrabold tracking-[0.04em] uppercase [&>i]:inline-block [&>i]:h-1.5 [&>i]:w-1.5 [&>i]:rounded-full [&>i]:bg-current data-[tone=accent]:text-[var(--rw-warn)] data-[tone=negative]:text-[var(--rw-bad)] data-[tone=positive]:text-[var(--rw-good)] data-[tone=warning]:text-[var(--rw-warn)]"
                  data-tone={fatigueTone(row.fatigue)}
                >
                  <i aria-hidden="true"></i>
                  {freshnessLabel(row.fatigue)}
                </span>
              </div>
            </td>
            <td data-label="Fit" class="text-right font-display text-[0.96rem] font-extrabold">
              {row.fit}%
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <p
    class="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.72rem] text-[var(--rw-muted)]"
  >
    <HeartPulse size={13} aria-hidden="true" />
    Drag a slider, type a number, or tap <strong>– / +</strong> (hold to repeat) to pin exact
    minutes (0–40) — changes apply instantly. Unpinned teammates absorb the remainder at 240 total;
    pins reaching 240 are scaled to fit. <strong>Auto</strong> releases one player back to the auto
    rotation, <strong>Reset auto</strong> releases everyone, and changing a tier releases that
    player's pin.
    {#if !hasWarnings}
      <span class="inline-flex items-center gap-1 font-bold text-[var(--rw-good)]">
        <ShieldCheck size={13} aria-hidden="true" /> All roles aligned.
      </span>
    {/if}
  </p>
</Panel>

<style>
  /* Rotation table row states + signature volt-lime selected row */
  .rw-roster-table tbody tr {
    cursor: pointer;
    border-bottom: 1px solid rgb(255 255 255 / 0.11);
    background: #171922;
    transition: background-color 110ms ease;
  }
  .rw-roster-table tbody tr:nth-child(even):not([data-selected='true']):not([data-out='true']) {
    background: #12141b;
  }
  .rw-roster-table tbody tr:hover:not([data-selected='true']) {
    background: #232735;
  }
  .rw-roster-table tbody tr[data-out='true']:not([data-selected='true']) {
    background: rgb(239 68 68 / 0.13);
  }
  .rw-roster-table tbody tr[data-selected='true'] {
    background: #d4f536 !important;
    color: #0b0d10 !important;
    border-bottom: 2px solid #0b0d10 !important;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.45);
  }
  .rw-roster-table tbody tr[data-selected='true'] :global(.player-face) {
    border: 2px solid #0b0d10 !important;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
  }
  .rw-roster-table tbody tr[data-selected='true'] :is(th, td, span, b, strong) {
    color: #0b0d10 !important;
  }
  .rw-roster-table tbody tr[data-selected='true'] .rw-tier-group {
    border: 1.5px solid rgb(11 13 16 / 0.35);
    background: rgb(11 13 16 / 0.14);
  }
  .rw-roster-table tbody tr[data-selected='true'] .rw-tier-pill {
    color: rgb(11 13 16 / 0.85);
    font-weight: 800;
  }
  .rw-roster-table
    tbody
    tr[data-selected='true']
    .rw-tier-pill:hover:not(:disabled):not([data-active='true']) {
    background: rgb(11 13 16 / 0.14);
    color: #0b0d10;
  }
  .rw-roster-table tbody tr[data-selected='true'] .rw-tier-pill[data-active='true'] {
    background: #0b0d10;
    color: #d4f536;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
  }
  .rw-roster-table tbody tr[data-selected='true'] :global(.ui-meter-track) {
    background: #0b0d10 !important;
    height: 0.52rem !important;
    padding: 1.5px !important;
    border-radius: 999px !important;
  }
  .rw-roster-table tbody tr[data-selected='true'] [data-tone] {
    background: #0b0d10;
    padding: 0.12rem 0.38rem;
    border-radius: 0.16rem;
    width: fit-content;
  }
  .rw-roster-table tbody tr[data-selected='true'] [data-tone='positive'] {
    color: #4ade80 !important;
  }
  .rw-roster-table tbody tr[data-selected='true'] [data-tone='accent'],
  .rw-roster-table tbody tr[data-selected='true'] [data-tone='warning'] {
    color: #fbbf24 !important;
  }
  .rw-roster-table tbody tr[data-selected='true'] [data-tone='negative'] {
    color: #f87171 !important;
  }
  /* Minute tier pills */
  .rw-tier-group {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    padding: 0.18rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 0.26rem;
    background: #0a0b0f;
  }
  .rw-tier-pill {
    min-height: 1.6rem;
    padding: 0.18rem 0.52rem;
    border: 0;
    border-radius: 0.18rem;
    background: transparent;
    color: #8c93a5;
    font-family: var(--font-display);
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    line-height: 1;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease;
  }
  .rw-tier-pill:hover:not(:disabled):not([data-active='true']) {
    background: rgb(255 255 255 / 0.09);
    color: #f8f9fb;
  }
  .rw-tier-pill:focus-visible {
    outline: 2px solid var(--rw-lime);
    outline-offset: 1px;
  }
  .rw-tier-pill[data-active='true'] {
    background: #3b4257;
    color: #ffffff;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.22);
  }
  .rw-tier-pill:first-child[data-active='true'] {
    background: rgb(212 245 54 / 0.22);
    color: #d4f536;
    box-shadow: inset 0 0 0 1px rgb(212 245 54 / 0.65);
  }
  .rw-tier-pill:disabled {
    cursor: wait;
    opacity: 0.55;
  }
  /* Minute stepper + slider (variable-driven fill; pinned = lime) */
  .rw-min-ctrl {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 11.4rem;
  }
  .rw-min-step {
    display: grid;
    place-items: center;
    flex: none;
    width: 1.4rem;
    height: 1.4rem;
    border: 1px solid rgb(255 255 255 / 0.22);
    border-radius: 0.16rem;
    background: #0a0b0f;
    color: #f8f9fb;
    font-family: var(--font-mono);
    font-size: 0.85rem;
    font-weight: 800;
    line-height: 1;
    cursor: pointer;
  }
  .rw-min-step:hover:not(:disabled) {
    border-color: #d4f536;
    color: #d4f536;
  }
  .rw-min-step:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .rw-min-slider {
    --rw-min-pct: 50%;
    flex: 1;
    min-width: 4.6rem;
    height: 1.25rem;
    margin: 0;
    background: transparent;
    cursor: pointer;
    appearance: none;
    -webkit-appearance: none;
  }
  .rw-min-slider::-webkit-slider-runnable-track {
    height: 0.42rem;
    border: 1px solid var(--min-line, rgb(255 255 255 / 0.18));
    border-radius: 999px;
    background: linear-gradient(
      to right,
      var(--min-fill, #f8f9fb) 0 var(--rw-min-pct),
      var(--min-rest, #0a0b0f) var(--rw-min-pct) 100%
    );
  }
  .rw-min-slider::-webkit-slider-thumb {
    box-sizing: border-box;
    width: 0.88rem;
    height: 0.88rem;
    margin-top: -0.27rem;
    border: 2px solid var(--min-thumb-line, #0b0d10);
    border-radius: 999px;
    background: var(--min-thumb, #d4f536);
    appearance: none;
    -webkit-appearance: none;
  }
  .rw-min-slider::-moz-range-track {
    height: 0.42rem;
    border: 1px solid var(--min-line, rgb(255 255 255 / 0.18));
    border-radius: 999px;
    background: var(--min-rest, #0a0b0f);
  }
  .rw-min-slider::-moz-range-progress {
    height: 0.42rem;
    border-radius: 999px;
    background: var(--min-fill, #f8f9fb);
  }
  .rw-min-slider::-moz-range-thumb {
    width: 0.88rem;
    height: 0.88rem;
    border: 2px solid var(--min-thumb-line, #0b0d10);
    border-radius: 999px;
    background: var(--min-thumb, #d4f536);
  }
  .rw-min-ctrl[data-pinned='true'] {
    --min-fill: #d4f536;
  }
  .rw-pin-dot {
    display: inline-block;
    width: 0.3rem;
    height: 0.3rem;
    margin-left: 0.12rem;
    border-radius: 999px;
    background: var(--min-thumb, #d4f536);
    vertical-align: super;
  }
  .rw-roster-table tbody tr[data-selected='true'] .rw-min-step {
    border-color: rgb(11 13 16 / 0.4);
    background: rgb(11 13 16 / 0.14);
    color: #0b0d10;
  }
  .rw-roster-table tbody tr[data-selected='true'] .rw-min-step:hover:not(:disabled) {
    background: #0b0d10;
    color: #d4f536;
  }
  .rw-roster-table tbody tr[data-selected='true'] .rw-min-ctrl {
    --min-line: rgb(11 13 16 / 0.32);
    --min-fill: #0b0d10;
    --min-rest: rgb(11 13 16 / 0.2);
    --min-thumb: #0b0d10;
    --min-thumb-line: #d4f536;
    --min-track-rest: rgb(11 13 16 / 0.22);
    --min-track-line: rgb(11 13 16 / 0.28);
  }
  .rw-min-track {
    flex: 1;
    height: 0.42rem;
    border: 1px solid var(--min-track-line, rgb(255 255 255 / 0.14));
    border-radius: 999px;
    background: var(--min-track-rest, #0a0b0f);
    overflow: hidden;
  }
  .rw-min-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--min-fill, #f8f9fb);
  }
  .rw-min-val {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 800;
    min-width: 1.85rem;
    text-align: right;
    white-space: nowrap;
  }
  /* Typeable minutes value + quick-set actions + header presets/budget */
  .rw-min-ctrl {
    min-width: 13.8rem;
  }
  .rw-min-step {
    touch-action: manipulation;
    -webkit-user-select: none;
    user-select: none;
  }
  .rw-min-num {
    width: 2.5rem;
    height: 1.4rem;
    flex: none;
    padding: 0 0.1rem;
    border: 1px solid rgb(255 255 255 / 0.22);
    border-radius: 0.16rem;
    background: #0a0b0f;
    color: #f8f9fb;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 800;
    text-align: center;
    appearance: textfield;
    -moz-appearance: textfield;
  }
  .rw-min-num::-webkit-outer-spin-button,
  .rw-min-num::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }
  .rw-min-num:focus-visible {
    outline: 2px solid var(--rw-lime);
    outline-offset: 1px;
  }
  .rw-min-num:disabled {
    opacity: 0.45;
  }
  .rw-min-ctrl[data-pinned='true'] .rw-min-num {
    border-color: rgb(212 245 54 / 0.65);
    color: #d4f536;
  }
  .rw-min-quick {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    margin-top: 0.24rem;
  }
  .rw-min-quick button {
    padding: 0.1rem 0.36rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 0.14rem;
    background: transparent;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease,
      border-color 120ms ease;
  }
  .rw-min-quick button:hover:not(:disabled) {
    border-color: #d4f536;
    color: #d4f536;
  }
  .rw-min-quick button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .rw-roster-table tbody tr[data-selected='true'] .rw-min-num {
    border-color: rgb(11 13 16 / 0.4);
    background: rgb(11 13 16 / 0.14);
    color: #0b0d10;
  }
  .rw-roster-table tbody tr[data-selected='true'] .rw-min-quick button {
    border-color: rgb(11 13 16 / 0.35);
    color: rgb(11 13 16 / 0.75);
  }
  .rw-roster-table tbody tr[data-selected='true'] .rw-min-quick button:hover:not(:disabled) {
    border-color: #0b0d10;
    background: #0b0d10;
    color: #d4f536;
  }
  .rw-budget-chip {
    border: 1px solid var(--rw-line);
    border-radius: 0.16rem;
    background: #111218;
    color: var(--rw-muted);
    padding: 0.14rem 0.4rem;
  }
  .rw-budget-chip[data-warn='true'] {
    border-color: rgb(245 158 11 / 0.5);
    background: rgb(245 158 11 / 0.12);
    color: var(--rw-warn);
  }
  .rw-preset-btn {
    padding: 0.34rem 0.55rem;
    border: 1px solid rgb(212 245 54 / 0.4);
    border-radius: 0.18rem;
    background: rgb(212 245 54 / 0.1);
    color: #d4f536;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease,
      border-color 120ms ease;
  }
  .rw-preset-btn:hover:not(:disabled) {
    background: #d4f536;
    color: #0b0d10;
  }
  .rw-preset-btn[data-active='true'] {
    background: #d4f536;
    color: #0b0d10;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
  }
  .rw-preset-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .rw-preset-btn.rw-preset-reset {
    border-color: rgb(255 255 255 / 0.22);
    background: #111218;
    color: var(--rw-muted);
  }
  .rw-preset-btn.rw-preset-reset:hover:not(:disabled) {
    border-color: #d4f536;
    background: #d4f536;
    color: #0b0d10;
  }
  .rw-hold-hint {
    display: none;
  }
  @media (hover: hover) and (pointer: fine) {
    .rw-hold-hint {
      display: inline;
    }
  }
  .rw-min-step {
    width: 2.25rem;
    height: 2.25rem;
  }
  .rw-min-num {
    min-height: 2.25rem;
  }
  .rw-min-quick button {
    min-height: 2.25rem;
  }
  .rw-tier-pill {
    min-height: 2.25rem;
  }
  .rw-preset-btn {
    min-height: 2.25rem;
  }
  @media (pointer: coarse), (max-width: 900px) {
    .rw-min-step {
      width: 2.75rem;
      height: 2.75rem;
    }
    .rw-min-num {
      width: 3.25rem;
      min-height: 2.75rem;
    }
    .rw-min-slider {
      height: 2.75rem;
    }
    .rw-min-slider::-webkit-slider-thumb {
      width: 1.4rem;
      height: 1.4rem;
      margin-top: -0.5rem;
    }
    .rw-min-slider::-moz-range-thumb {
      width: 1.4rem;
      height: 1.4rem;
    }
    .rw-min-quick button,
    .rw-tier-pill,
    .rw-preset-btn {
      min-height: 2.75rem;
    }
  }
  @media (max-width: 900px) {
    .rw-roster-table {
      min-width: 0;
      border-collapse: separate;
      border-spacing: 0 0.65rem;
      padding: 0 0.65rem;
    }
    .rw-roster-table thead {
      display: none;
    }
    .rw-roster-table,
    .rw-roster-table tbody,
    .rw-roster-table tr,
    .rw-roster-table th,
    .rw-roster-table td {
      display: block;
      width: 100%;
    }
    .rw-roster-table tbody tr {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.55rem 0.85rem;
      padding: 0.85rem;
      border: 1px solid rgb(255 255 255 / 0.14);
      border-radius: 0.3rem;
    }
    .rw-roster-table tbody th {
      grid-column: 1 / -1;
      padding: 0 !important;
    }
    .rw-roster-table tbody td {
      min-width: 0;
      padding: 0 !important;
      text-align: left !important;
    }
    .rw-roster-table tbody td::before {
      content: attr(data-label);
      display: block;
      margin-bottom: 0.2rem;
      color: var(--rw-dim, #6e7584);
      font-family: var(--font-mono);
      font-size: 0.6875rem;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .rw-roster-table tbody td[data-label='Minutes'],
    .rw-roster-table tbody td[data-label='Tier'],
    .rw-roster-table tbody td[data-label='Fatigue'] {
      grid-column: 1 / -1;
    }
    .rw-roster-table tbody tr[data-selected='true'] {
      border-color: #d4f536;
    }
    .rw-roster-table tbody tr[data-selected='true'] td::before {
      color: rgb(11 13 16 / 0.7) !important;
    }
    .rw-min-ctrl {
      min-width: 0;
    }
    .rw-min-quick {
      flex-wrap: wrap;
    }
  }
</style>
