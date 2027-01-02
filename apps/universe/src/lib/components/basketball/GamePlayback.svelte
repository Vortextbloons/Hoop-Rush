<script lang="ts">
  import type { UniverseGamePlayback, UniverseGameResult } from '@hoop-rush/data-contracts';
  import Badge from '../ui/Badge.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import {
    initialPlaybackState,
    metaForFranchisePlayback,
    metaForUniverseResult,
    playbackFacts,
    playbackFrames,
    playbackReducer,
    type PlaybackAction,
    type PlaybackState,
  } from './game-playback.ts';

  let {
    result = null,
    playback = null,
    compact = false,
    autoPlay = false,
    intervalMs = 1400,
    showFacts = true,
    title = 'Recorded playback',
    unavailableMessage = 'Recorded playback unavailable for this game. The static box score below is the permanent record.',
    class: className = '',
  }: {
    /** Arcade result; frames come from its embedded recorded `playback`. */
    result?: UniverseGameResult | null;
    /** Franchise recorded playback (result + possession tape). */
    playback?: UniverseGamePlayback | null;
    compact?: boolean;
    /** Start playing on mount. Never starts under `prefers-reduced-motion`. */
    autoPlay?: boolean;
    /** Base milliseconds per frame at 1× speed. */
    intervalMs?: number;
    showFacts?: boolean;
    title?: string;
    unavailableMessage?: string;
    class?: string;
  } = $props();

  const SPEEDS = [
    { value: '0.5', label: '0.5×' },
    { value: '1', label: '1×' },
    { value: '2', label: '2×' },
    { value: '4', label: '4×' },
  ] as const;

  const frames = $derived(
    playback !== null
      ? playbackFrames({ kind: 'franchise', playback })
      : result !== null
        ? playbackFrames({ kind: 'universe-result', result })
        : [],
  );
  const meta = $derived(playback !== null ? metaForFranchisePlayback(playback) : metaForUniverseResult(result));
  const facts = $derived(showFacts ? playbackFacts(result) : []);
  const sourceKey = $derived(
    playback !== null
      ? `franchise:${playback.result.home.teamId}:${playback.result.away.teamId}:${playback.result.seed}:${playback.result.gameNumber}`
      : result !== null
        ? `result:${result.gameId}:${result.seed}`
        : 'none',
  );

  let playbackState = $state<PlaybackState>(initialPlaybackState());
  let speed = $state<string>('1');
  const reducedMotion =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;

  const current = $derived(frames[Math.min(playbackState.index, Math.max(0, frames.length - 1))] ?? null);
  const isTape = $derived(frames[0]?.source === 'tape');
  const atEnd = $derived(frames.length > 0 && playbackState.index >= frames.length - 1);

  // Reset the timeline whenever a different recorded game is passed in.
  let lastSourceKey = '';
  $effect(() => {
    if (sourceKey === lastSourceKey) return;
    lastSourceKey = sourceKey;
    playbackState = autoPlay && !reducedMotion && frames.length > 1 ? { index: 0, playing: true } : initialPlaybackState();
  });

  // Autoplay ticker; the effect teardown clears the interval on pause,
  // on source change, and on destroy.
  $effect(() => {
    if (!playbackState.playing || reducedMotion || frames.length <= 1) return;
    const every = Math.max(200, intervalMs / Math.max(0.5, Number(speed) || 1));
    const timer = setInterval(() => {
      playbackState = playbackReducer(playbackState, { type: 'tick' }, frames.length);
    }, every);
    return () => clearInterval(timer);
  });

  function apply(action: PlaybackAction): void {
    playbackState = playbackReducer(playbackState, action, frames.length);
  }

  function playOrPause(): void {
    if (reducedMotion) return;
    // Pressing play again at the final frame replays from the top.
    if (!playbackState.playing && atEnd) {
      playbackState = playbackReducer({ index: 0, playing: false }, { type: 'play' }, frames.length);
      return;
    }
    apply({ type: 'toggle' });
  }

  const FACT_LABELS: Record<string, string> = {
    turnoverMargin: 'Turnover margin',
    shotEfficiency: 'Shot efficiency',
    offensiveRebounds: 'Offensive rebounds',
    freeThrows: 'Free throws',
    usage: 'Usage',
    overtime: 'Overtime',
  };
</script>

<section class={['playback', compact ? 'compact' : '', className]} aria-label={title}>
  <div class="playback-head">
    <h4 class="playback-title font-display">{title}</h4>
    {#if meta !== null}<Badge tone="neutral">Recorded</Badge>{/if}
  </div>

  {#if frames.length === 0 || current === null || meta === null}
    <EmptyState title="No recorded playback" message={unavailableMessage} surface="none" />
  {:else}
    <p class="source-label">{meta.sourceLabel}</p>

    <div class="score-line" aria-live="off">
      <span class="score-side">
        <span class="score-name">{meta.awayName}</span>
        <span class="score-value text-stat">{current.awayScore}</span>
      </span>
      <span class="score-mid">
        <span class="period-badge">{current.periodLabel}</span>
        {#if current.clockLabel !== null}<span class="clock">{current.clockLabel}</span>{/if}
      </span>
      <span class="score-side">
        <span class="score-value text-stat">{current.homeScore}</span>
        <span class="score-name">{meta.homeName}</span>
      </span>
    </div>

    <p class="headline" role="status">{current.headline}</p>
    <p class="frame-indicator">Frame {playbackState.index + 1} of {frames.length}</p>

    {#if !isTape}
      <ol class="period-strip" aria-label="Recorded periods">
        {#each frames.slice(1) as frame (frame.index)}
          <li class:current={frame.index <= playbackState.index} class:active={frame.index === playbackState.index}>
            <span class="strip-label">{frame.periodLabel}</span>
            <span class="strip-score">{frame.awayScore}–{frame.homeScore}</span>
          </li>
        {/each}
      </ol>
    {/if}

    <div class="controls">
      <button
        type="button"
        class="ctl"
        aria-label="Restart playback"
        disabled={playbackState.index === 0}
        onclick={() => apply({ type: 'restart' })}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5v14M19 6v12L9.5 12z" fill="currentColor" /></svg>
        <span>Restart</span>
      </button>
      <button type="button" class="ctl" aria-label="Step back" disabled={playbackState.index === 0} onclick={() => apply({ type: 'prev' })}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 6v12L7 12z" fill="currentColor" /></svg>
        <span>Back</span>
      </button>
      <button
        type="button"
        class="ctl primary"
        aria-label={playbackState.playing ? 'Pause playback' : 'Play playback'}
        onclick={playOrPause}
      >
        {#if playbackState.playing}
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
          <span>Pause</span>
        {:else}
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg>
          <span>{atEnd ? 'Replay' : 'Play'}</span>
        {/if}
      </button>
      <button type="button" class="ctl" aria-label="Step forward" disabled={atEnd} onclick={() => apply({ type: 'next' })}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6v12l9-6z" fill="currentColor" /></svg>
        <span>Next</span>
      </button>
      <label class="speed">
        <span class="sr-only">Playback speed</span>
        <select aria-label="Playback speed" bind:value={speed}>
          {#each SPEEDS as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
    </div>

    <input
      type="range"
      class="scrubber"
      aria-label="Playback position"
      min="0"
      max={frames.length - 1}
      step="1"
      value={playbackState.index}
      oninput={(e) => apply({ type: 'seek', index: Number((e.currentTarget as HTMLInputElement).value) })}
    />

    {#if facts.length > 0}
      <ul class="facts" aria-label="Recorded game facts">
        {#each facts.slice(0, 4) as fact, i (i)}
          <li>
            <strong>{FACT_LABELS[fact.kind] ?? fact.kind}</strong>
            <span>{fact.teamId} · {fact.magnitude.toFixed(2)}</span>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  .playback {
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    background: var(--color-surface-1);
    padding: 1rem;
  }
  .playback.compact {
    padding: 0.75rem;
  }
  .playback-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .playback-title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .source-label {
    margin: 0.375rem 0 0;
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
  }
  .score-line {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 0.75rem;
    margin-top: 0.75rem;
  }
  .score-side {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-width: 0;
  }
  .score-side:last-child {
    justify-content: flex-end;
    text-align: right;
  }
  .score-name {
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .score-value {
    font-size: 2rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .score-mid {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.125rem;
  }
  .period-badge {
    font-family: var(--font-display);
    font-size: 0.875rem;
    font-weight: 700;
    letter-spacing: 0.06em;
  }
  .clock {
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }
  .headline {
    margin: 0.5rem 0 0;
    text-align: center;
    font-weight: 600;
  }
  .frame-indicator {
    margin: 0.125rem 0 0;
    text-align: center;
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  .period-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0;
  }
  .period-strip li {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0.25rem 0.5rem;
    border: 1px solid var(--color-line-soft);
    border-radius: var(--radius-xs);
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  .period-strip li.current {
    color: var(--color-foreground);
    border-color: var(--color-line-strong);
  }
  .period-strip li.active {
    background: color-mix(in oklab, var(--color-primary) 14%, transparent);
    color: var(--color-foreground);
    font-weight: 700;
  }
  .strip-label {
    font-weight: 700;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.875rem;
  }
  .ctl {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    min-height: 2.25rem;
    padding: 0.375rem 0.75rem;
    border: 1px solid var(--color-line-strong);
    border-radius: var(--ui-control-radius-sm);
    background: var(--color-surface-1);
    color: inherit;
    font: inherit;
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
  }
  .ctl svg {
    width: 1rem;
    height: 1rem;
  }
  .ctl:hover:not(:disabled) {
    border-color: var(--color-primary);
  }
  .ctl:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .ctl.primary {
    background: var(--color-primary);
    border-color: var(--color-primary);
    color: var(--color-on-primary, #fff);
  }
  .speed select {
    min-height: 2.25rem;
    border: 1px solid var(--color-line-strong);
    border-radius: var(--ui-control-radius-sm);
    background: var(--color-surface-1);
    color: inherit;
    font: inherit;
    font-size: 0.875rem;
    padding: 0.25rem 0.5rem;
  }
  .scrubber {
    width: 100%;
    margin-top: 0.75rem;
    accent-color: var(--color-primary);
  }
  .facts {
    display: grid;
    gap: 0.25rem;
    list-style: none;
    margin: 0.75rem 0 0;
    padding: 0.75rem 0 0;
    border-top: 1px solid var(--color-line-soft);
    font-size: 0.8125rem;
  }
  .facts li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
  }
  .compact .score-value {
    font-size: 1.5rem;
  }
  @media (max-width: 480px) {
    .score-value {
      font-size: 1.625rem;
    }
    .score-name {
      font-size: 0.875rem;
    }
  }
</style>
