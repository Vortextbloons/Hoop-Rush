<script lang="ts">
  import { onMount } from 'svelte';
  import { Check, Copy, Gauge, RefreshCw, Trash2 } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import {
    PERF_SAVED_STATE_LABEL,
    clearPerfSamples,
    getPerfSnapshot,
    subscribePerf,
    type PerfBytePoint,
    type PerfSampleAggregate,
    type PerfSeasonAggregate,
  } from '#lib/perf/franchise-perf.js';

  let open = $state(false);
  let version = $state(0);
  let copied = $state(false);
  $effect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => (copied = false), 2000);
    return () => clearTimeout(timeout);
  });
  let copyFailed = $state(false);

  onMount(() =>
    subscribePerf(() => {
      version += 1;
    }),
  );

  const snapshot = $derived.by(() => {
    void version;
    return getPerfSnapshot();
  });
  const env = $derived(snapshot.environment);

  $effect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      version += 1;
    }, 2000);
    return () => clearInterval(timer);
  });

  // Retained-heap baseline captured when the panel opens; the page-stats
  // tile shows growth since then (Chrome only — null elsewhere).
  let heapBaselineMb = $state<number | null>(null);
  $effect(() => {
    if (!open) {
      heapBaselineMb = null;
      return;
    }
    if (heapBaselineMb === null) heapBaselineMb = snapshot.environment.heapUsedMb;
  });

  function fmtMs(value: number | null): string {
    if (value === null) return '—';
    return value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${value.toFixed(1)}ms`;
  }

  function fmtBytes(bytes: number): string {
    if (bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes.toFixed(0)} B`;
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
  }

  function fmtDelta(bytes: number | null): string {
    if (bytes === null) return '—';
    if (bytes === 0) return '0 B';
    const sign = bytes > 0 ? '+' : '−';
    return `${sign}${fmtBytes(Math.abs(bytes))}`;
  }

  function medianClass(sample: PerfSampleAggregate): string {
    if (sample.medianMs >= 1000) return 'hs-perf-slow';
    if (sample.medianMs >= 250) return 'hs-perf-warn';
    return '';
  }

  async function copySnapshot(): Promise<void> {
    copyFailed = false;
    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
      copied = true;
    } catch {
      copyFailed = true;
    }
  }

  const pageStats = $derived([
    ['First byte', fmtMs(env.timeToFirstByteMs)],
    ['DOM ready', fmtMs(env.domContentLoadedMs)],
    ['Page load', fmtMs(env.loadEventMs)],
    ['JS heap', env.heapUsedMb === null ? '—' : `${env.heapUsedMb.toFixed(0)} MB`],
    [
      'Heap retained since open',
      env.heapUsedMb === null || heapBaselineMb === null ? '—' : `${fmtDelta((env.heapUsedMb - heapBaselineMb) * 1024 * 1024)}`,
    ],
    ['Long tasks', `${env.longTaskCount} · max ${fmtMs(env.longTaskMaxMs)}`],
    ['Resources', `${fmtBytes(env.resourceTransferBytes)} transferred`],
  ]);

  const sampleByLabel = $derived(new Map<string, PerfSampleAggregate>(snapshot.samples.map((sample) => [sample.label, sample])));

  const dispatchPipeline = $derived(
    [
      ['fu:worker-request-parse hot-seat-dispatch', 'main: request parse'],
      ['fu:worker-post hot-seat-dispatch', 'main: postMessage out'],
      ['fu:worker-apply hot-seat-dispatch', 'worker: apply command'],
      ['fu:worker-parse hot-seat-dispatch', 'worker: wire parse'],
      ['fu:worker-roundtrip hot-seat-dispatch', 'worker: round-trip'],
      ['fu:worker-response-parse hot-seat-dispatch', 'main: response parse'],
      ['fu:session-dispatch-worker', 'session: worker call'],
      ['fu:session-dispatch-result-parse', 'session: result parse'],
      ['fu:session-dispatch-save', 'session: save total'],
      ['fu:idb-save-run-parse', 'idb: save state parse'],
      ['fu:idb-save-run-write', 'idb: write transaction'],
      ['fu:session-dispatch-total', 'session: command total'],
    ].map(([label, display]) => ({ label: label ?? '', display: display ?? '', sample: sampleByLabel.get(label ?? '') ?? null })),
  );

  const workerColdStats = $derived(
    [
      ['Worker spawn', sampleByLabel.get('fu:worker-spawn') ?? null],
      ['Cold first response', sampleByLabel.get('fu:worker-cold-first') ?? null],
    ].map(([label, sample]) => ({ label: String(label), sample: sample as PerfSampleAggregate | null })),
  );

  const savedPoints = $derived(snapshot.byteTrend.filter((point) => point.label === PERF_SAVED_STATE_LABEL));
  const maxSavedBytes = $derived(savedPoints.reduce((max, point) => Math.max(max, point.bytes), 0) || 1);
  const latestSaved = $derived(savedPoints.at(-1) ?? null);
  const savedSizeAggregate = $derived(snapshot.sizes.find((size) => size.label === PERF_SAVED_STATE_LABEL) ?? null);
  const savedTrendRows = $derived(
    savedPoints.map((point, index) => ({
      ...point,
      delta: index === 0 ? null : point.bytes - (savedPoints[index - 1] as PerfBytePoint).bytes,
    })),
  );
  const seasonRows = $derived(snapshot.seasons as PerfSeasonAggregate[]);
  interface PerfCell {
    readonly text?: string;
    readonly cls?: string;
    readonly barPct?: number;
  }
  const sampleRows = $derived<PerfCell[][]>(
    snapshot.samples.map((sample) => [
      { text: sample.label },
      { text: String(sample.count) },
      { text: fmtMs(sample.medianMs), cls: medianClass(sample) },
      { text: fmtMs(sample.p95Ms) },
      { text: fmtMs(sample.maxMs) },
      { text: fmtMs(sample.lastMs) },
    ]),
  );
  const dispatchRows = $derived<PerfCell[][]>(
    dispatchPipeline.map((row) => [
      { text: row.display },
      { text: row.sample === null ? '—' : String(row.sample.count) },
      { text: row.sample === null ? '—' : fmtMs(row.sample.medianMs), cls: row.sample === null ? '' : medianClass(row.sample) },
      { text: row.sample === null ? '—' : fmtMs(row.sample.p95Ms) },
      { text: row.sample === null ? '—' : fmtMs(row.sample.maxMs) },
      { text: row.sample === null ? '—' : fmtMs(row.sample.lastMs) },
    ]),
  );
  const savedTrendTableRows = $derived<PerfCell[][]>(
    savedTrendRows.map((row) => [
      { text: String(row.sequence) },
      { text: row.seasonKey ?? '—' },
      { text: fmtBytes(row.bytes) },
      { text: fmtDelta(row.delta), cls: row.delta !== null && row.delta > 0 ? 'hs-perf-warn' : '' },
      { cls: 'hs-perf-bar-cell', barPct: Math.max(2, Math.round((row.bytes / maxSavedBytes) * 100)) },
    ]),
  );
  const seasonTableRows = $derived<PerfCell[][]>(
    seasonRows.map((season) => [
      { text: season.seasonKey },
      { text: String(season.commandCount) },
      { text: fmtMs(season.commandMedianMs) },
      { text: fmtMs(season.commandP95Ms) },
      { text: season.workerMedianMs === null ? '—' : fmtMs(season.workerMedianMs) },
      { text: season.saveMedianMs === null ? '—' : fmtMs(season.saveMedianMs) },
      { text: fmtBytes(season.savedBytesLast ?? 0) },
      { text: fmtDelta(season.savedBytesGrowth) },
    ]),
  );
  const resourceRows = $derived<PerfCell[][]>(
    env.resources.map((resource) => [
      { text: resource.name },
      { text: fmtMs(resource.durationMs) },
      { text: fmtBytes(resource.transferBytes) },
    ]),
  );
  const deviceStats = $derived([
    ['CPU cores', env.hardwareConcurrency === null ? '—' : String(env.hardwareConcurrency)],
    ['Device memory', env.deviceMemoryGb === null ? '—' : `${env.deviceMemoryGb} GB`],
    ['Connection', env.connectionType ?? '—'],
    ['Heap limit', env.heapLimitMb === null ? '—' : `${env.heapLimitMb.toFixed(0)} MB`],
  ]);
</script>

<Button
  variant="surface"
  class="hs-perf-launcher"
  aria-label="Open Franchise Universe performance panel"
  onclick={() => {
    version += 1;
    open = true;
  }}
>
  <Gauge size={15} aria-hidden="true" />
  <span>Perf</span>
</Button>

{#snippet perfStatGrid(stats: string[][], sub: boolean)}
  <StatGrid columns={3} mobile={2} class={sub ? 'hs-perf-grid-sub' : ''}>
    {#each stats as [label, value] (label)}
      <StatTile label={label ?? ''} value={value ?? ''} surface="tile" />
    {/each}
  </StatGrid>
{/snippet}

{#snippet emptyNote(text: string)}
  <p class="hs-perf-empty m-0 hs-type-body text-[var(--hs-muted)]">{text}</p>
{/snippet}

{#snippet perfTable(headers: string[], rows: PerfCell[][], wrapClass = '')}
  <div class="hs-perf-tablewrap {wrapClass}">
    <table class="hs-perf-table">
      <thead>
        <tr>
          {#each headers as header (header)}
            <th>{header}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each rows as row, ri (ri)}
          <tr>
            {#each row as cell, ci (ci)}
              <td class={cell.cls ? cell.cls : ci === 0 ? 'hs-perf-label' : ''}>
                {#if cell.barPct !== undefined}
                  <Meter value={cell.barPct} size="sm" tone="accent" />
                {:else}{cell.text ?? ''}{/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/snippet}

<DialogShell
  {open}
  layout="center"
  size="lg"
  closeLabel="Close performance panel"
  onOpenChange={(next) => {
    open = next;
    if (next) version += 1;
  }}
>
  {#snippet header()}
    <div class="hs-perf-head">
      <p class="hs-perf-eyebrow m-0 hs-type-label font-extrabold uppercase">Franchise Universe · diagnostics</p>
      <h3 class="hs-perf-title m-0 font-display font-extrabold uppercase text-[var(--hs-ink)]">Performance</h3>
      <p class="hs-perf-sub m-0 hs-type-ui text-[var(--hs-muted)]">
        Page load, tab loads, command round-trips, and worker queries recorded this session. Headless season timings: <code
          >hoop-rush perf universe</code
        >.
      </p>
    </div>
  {/snippet}

  <div class="hs-perf-body">
    <section aria-label="Page load">
      <h4 class="hs-perf-h">Page load</h4>
      {@render perfStatGrid(pageStats, false)}
      {@render perfStatGrid(deviceStats, true)}
    </section>

    <section aria-label="Recorded timings">
      <h4 class="hs-perf-h">Franchise Universe timings</h4>
      {#if snapshot.samples.length === 0}
        {@render emptyNote('No samples yet. Advance the season, switch hub tabs, open or create a save — then look here again.')}
      {:else}
        {@render perfTable(['measure', 'n', 'median', 'p95', 'max', 'last'], sampleRows)}
      {/if}
    </section>

    <section aria-label="Dispatch pipeline">
      <h4 class="hs-perf-h">Dispatch pipeline</h4>
      {#if snapshot.samples.length === 0}
        {@render emptyNote(
          'Advance a game or make a move to break down request parse, worker apply, wire parse, round-trip, persistence, and IndexedDB write costs.',
        )}
      {:else}
        {@render perfStatGrid(
          workerColdStats.map((stat) => [
            stat.label,
            stat.sample === null ? '—' : `${fmtMs(stat.sample.medianMs)} · n ${stat.sample.count}`,
          ]),
          true,
        )}
        {@render perfTable(['step', 'n', 'median', 'p95', 'max', 'last'], dispatchRows, 'hs-perf-mt')}
      {/if}
    </section>

    <section aria-label="Saved state size and trend">
      <h4 class="hs-perf-h">Saved state size &amp; trend</h4>
      {#if savedTrendRows.length === 0}
        {@render emptyNote('No persisted-state sizes yet. Create or advance a save to track serialized bytes per autosave.')}
      {:else}
        {@render perfStatGrid(
          [
            ['Latest save', fmtBytes(latestSaved?.bytes ?? 0)],
            ['Median save', fmtBytes(savedSizeAggregate?.medianBytes ?? 0)],
            ['Peak save', fmtBytes(savedSizeAggregate?.maxBytes ?? 0)],
            ['Saves tracked', String(savedSizeAggregate?.count ?? 0)],
          ],
          true,
        )}
        {@render perfTable(['#', 'season', 'size', 'Δ', 'trend'], savedTrendTableRows, 'hs-perf-trendwrap hs-perf-mt')}
      {/if}
    </section>

    <section aria-label="Season rollups">
      <h4 class="hs-perf-h">Season rollups</h4>
      {#if seasonRows.length === 0}
        {@render emptyNote('Play seasonal commands to roll up command latency, worker time, save time, and saved-state growth by season.')}
      {:else}
        {@render perfTable(['season', 'cmds', 'cmd med', 'cmd p95', 'worker med', 'save med', 'saved', 'growth'], seasonTableRows)}
      {/if}
    </section>

    <section aria-label="Slowest resources">
      <h4 class="hs-perf-h">Slowest resources</h4>
      {#if env.resources.length === 0}
        {@render emptyNote('No resource timings reported by this browser yet.')}
      {:else}
        {@render perfTable(['resource', 'duration', 'transferred'], resourceRows)}
      {/if}
    </section>

    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" tone="secondary" onclick={() => (version += 1)}>
        <RefreshCw size={14} aria-hidden="true" /> Refresh
      </Button>
      <Button size="sm" tone="secondary" onclick={() => void copySnapshot()}>
        {#if copied}
          <Check size={14} aria-hidden="true" /> Copied
        {:else}
          <Copy size={14} aria-hidden="true" /> Copy JSON
        {/if}
      </Button>
      <Button size="sm" tone="ghost" onclick={() => clearPerfSamples()}>
        <Trash2 size={14} aria-hidden="true" /> Clear
      </Button>
      {#if copyFailed}
        <span class="hs-perf-copyfail">Copy blocked by the browser — use Refresh in DevTools instead.</span>
      {/if}
    </div>
    <p class="hs-perf-foot m-0 hs-type-label text-[var(--hs-dim)]">
      Recorded {snapshot.generatedAtIso} · samples cap at 200 per measure · this panel only appears with
      <code>?perf=1</code> in the URL.
    </p>
  </div>
</DialogShell>

<style>
  :global(.hs-perf-launcher) {
    position: fixed;
    right: 0.85rem;
    bottom: calc(var(--bottom-chrome-height, 0px) + 0.85rem);
    z-index: var(--hs-z-fab);
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.5rem;
    padding: 0.5rem 0.85rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: var(--hs-surface-1);
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-ui);
    font-weight: 700;
    cursor: pointer;
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.35);
  }

  :global(.hs-perf-launcher:hover) {
    background: var(--hs-surface-2);
  }

  :global(.hs-perf-launcher:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-perf-head {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .hs-perf-eyebrow {
    letter-spacing: 0.12em;
    color: var(--hs-accent, var(--hs-select));
  }

  .hs-perf-title {
    font-size: 1.35rem;
    letter-spacing: 0.02em;
  }

  .hs-perf-sub {
    line-height: 1.45;
  }

  .hs-perf-sub code {
    font-family: ui-monospace, monospace;
    font-size: 0.76rem;
  }

  .hs-perf-body {
    display: flex;
    flex-direction: column;
    gap: 1.1rem;
    padding: 0.25rem 0 0.5rem;
  }

  .hs-perf-h {
    margin: 0 0 0.55rem;
    font-family: ui-monospace, monospace;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--hs-dim);
  }

  .hs-perf-grid-sub {
    margin-top: 0.5rem;
  }

  .hs-perf-empty {
    line-height: 1.5;
  }

  .hs-perf-tablewrap {
    overflow-x: auto;
    border: 1px solid var(--hs-line-soft, var(--hs-line-strong));
    border-radius: 0.4rem;
  }

  .hs-perf-mt {
    margin-top: 0.5rem;
  }

  .hs-perf-trendwrap {
    max-height: 15rem;
    overflow-y: auto;
  }

  .hs-perf-bar-cell {
    width: 9rem;
  }

  .hs-perf-table {
    width: 100%;
    border-collapse: collapse;
    font-family: ui-monospace, monospace;
    font-size: 0.78rem;
  }

  .hs-perf-table th,
  .hs-perf-table td {
    padding: 0.45rem 0.6rem;
    text-align: right;
    white-space: nowrap;
    color: var(--hs-muted);
  }

  .hs-perf-table th {
    font-family: var(--hs-font-body);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-dim);
    border-bottom: 1px solid var(--hs-line-soft, var(--hs-line-strong));
  }

  .hs-perf-table th:first-child,
  .hs-perf-table td:first-child {
    text-align: left;
  }

  .hs-perf-table tbody tr + tr td {
    border-top: 1px solid var(--hs-line-soft, var(--hs-line-strong));
  }

  .hs-perf-label {
    font-weight: 700;
    color: var(--hs-ink) !important;
  }

  .hs-perf-warn {
    color: #fbbf24 !important;
    font-weight: 700;
  }

  .hs-perf-slow {
    color: #fb7185 !important;
    font-weight: 700;
  }

  .hs-perf-copyfail {
    font-size: 0.78rem;
    color: #fb7185;
  }

  .hs-perf-foot {
    font-family: ui-monospace, monospace;
  }

  .hs-perf-foot code {
    font-size: 0.7rem;
  }
</style>
