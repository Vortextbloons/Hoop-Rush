<script lang="ts">
  import { onMount } from 'svelte';
  import { Check, Copy, Gauge, RefreshCw, Trash2 } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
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

  function fmtMs(value: number | null): string {
    if (value === null) return '—';
    return value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${value.toFixed(1)}ms`;
  }

  function fmtBytes(bytes: number): string {
    if (bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes.toFixed(0)} B`;
    return bytes >= 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
      : `${(bytes / 1024).toFixed(0)} KB`;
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
    ['Long tasks', `${env.longTaskCount} · max ${fmtMs(env.longTaskMaxMs)}`],
    ['Resources', `${fmtBytes(env.resourceTransferBytes)} transferred`],
  ]);

  const sampleByLabel = $derived(
    new Map<string, PerfSampleAggregate>(snapshot.samples.map((sample) => [sample.label, sample])),
  );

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
    ].map(([label, display]) => ({
      label: label ?? '',
      display: display ?? '',
      sample: sampleByLabel.get(label ?? '') ?? null,
    })),
  );

  const workerColdStats = $derived(
    [
      ['Worker spawn', sampleByLabel.get('fu:worker-spawn') ?? null],
      ['Cold first response', sampleByLabel.get('fu:worker-cold-first') ?? null],
    ].map(([label, sample]) => ({
      label: String(label),
      sample: sample as PerfSampleAggregate | null,
    })),
  );

  const savedPoints = $derived(
    snapshot.byteTrend.filter((point) => point.label === PERF_SAVED_STATE_LABEL),
  );
  const maxSavedBytes = $derived(
    savedPoints.reduce((max, point) => Math.max(max, point.bytes), 0) || 1,
  );
  const latestSaved = $derived(savedPoints.at(-1) ?? null);
  const savedSizeAggregate = $derived(
    snapshot.sizes.find((size) => size.label === PERF_SAVED_STATE_LABEL) ?? null,
  );
  const savedTrendRows = $derived(
    savedPoints.map((point, index) => ({
      ...point,
      delta: index === 0 ? null : point.bytes - (savedPoints[index - 1] as PerfBytePoint).bytes,
    })),
  );
  const seasonRows = $derived(snapshot.seasons as PerfSeasonAggregate[]);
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
      <p class="hs-perf-eyebrow m-0 hs-type-label font-extrabold uppercase">
        Franchise Universe · diagnostics
      </p>
      <h3 class="hs-perf-title m-0 font-display font-extrabold uppercase text-[var(--hs-ink)]">
        Performance
      </h3>
      <p class="hs-perf-sub m-0 hs-type-ui text-[var(--hs-muted)]">
        Page load, tab loads, command round-trips, and worker queries recorded this session.
        Headless season timings: <code>hoop-rush perf universe</code>.
      </p>
    </div>
  {/snippet}

  <div class="hs-perf-body">
    <section aria-label="Page load">
      <h4 class="hs-perf-h">Page load</h4>
      <dl class="hs-perf-grid">
        {#each pageStats as [label, value] (label)}
          <div class="hs-perf-stat">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        {/each}
      </dl>
      <dl class="hs-perf-grid hs-perf-grid-sub">
        {#each deviceStats as [label, value] (label)}
          <div class="hs-perf-stat">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        {/each}
      </dl>
    </section>

    <section aria-label="Recorded timings">
      <h4 class="hs-perf-h">Franchise Universe timings</h4>
      {#if snapshot.samples.length === 0}
        <p class="hs-perf-empty m-0 hs-type-body text-[var(--hs-muted)]">
          No samples yet. Advance the season, switch hub tabs, open or create a save — then look
          here again.
        </p>
      {:else}
        <div class="hs-perf-tablewrap">
          <table class="hs-perf-table">
            <thead>
              <tr>
                <th>measure</th>
                <th>n</th>
                <th>median</th>
                <th>p95</th>
                <th>max</th>
                <th>last</th>
              </tr>
            </thead>
            <tbody>
              {#each snapshot.samples as sample (sample.label)}
                <tr>
                  <td class="hs-perf-label">{sample.label}</td>
                  <td>{sample.count}</td>
                  <td class={medianClass(sample)}>{fmtMs(sample.medianMs)}</td>
                  <td>{fmtMs(sample.p95Ms)}</td>
                  <td>{fmtMs(sample.maxMs)}</td>
                  <td>{fmtMs(sample.lastMs)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    <section aria-label="Dispatch pipeline">
      <h4 class="hs-perf-h">Dispatch pipeline</h4>
      {#if snapshot.samples.length === 0}
        <p class="hs-perf-empty m-0 hs-type-body text-[var(--hs-muted)]">
          Advance a game or make a move to break down request parse, worker apply, wire parse,
          round-trip, persistence, and IndexedDB write costs.
        </p>
      {:else}
        <dl class="hs-perf-grid hs-perf-grid-sub">
          {#each workerColdStats as stat (stat.label)}
            <div class="hs-perf-stat">
              <dt>{stat.label}</dt>
              <dd>
                {stat.sample === null
                  ? '—'
                  : `${fmtMs(stat.sample.medianMs)} · n ${stat.sample.count}`}
              </dd>
            </div>
          {/each}
        </dl>
        <div class="hs-perf-tablewrap hs-perf-mt">
          <table class="hs-perf-table">
            <thead>
              <tr>
                <th>step</th>
                <th>n</th>
                <th>median</th>
                <th>p95</th>
                <th>max</th>
                <th>last</th>
              </tr>
            </thead>
            <tbody>
              {#each dispatchPipeline as row (row.label)}
                <tr>
                  <td class="hs-perf-label">{row.display}</td>
                  <td>{row.sample?.count ?? '—'}</td>
                  <td class={row.sample === null ? '' : medianClass(row.sample)}>
                    {row.sample === null ? '—' : fmtMs(row.sample.medianMs)}
                  </td>
                  <td>{row.sample === null ? '—' : fmtMs(row.sample.p95Ms)}</td>
                  <td>{row.sample === null ? '—' : fmtMs(row.sample.maxMs)}</td>
                  <td>{row.sample === null ? '—' : fmtMs(row.sample.lastMs)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    <section aria-label="Saved state size and trend">
      <h4 class="hs-perf-h">Saved state size &amp; trend</h4>
      {#if savedTrendRows.length === 0}
        <p class="hs-perf-empty m-0 hs-type-body text-[var(--hs-muted)]">
          No persisted-state sizes yet. Create or advance a save to track serialized bytes per
          autosave.
        </p>
      {:else}
        <dl class="hs-perf-grid hs-perf-grid-sub">
          <div class="hs-perf-stat">
            <dt>Latest save</dt>
            <dd>{fmtBytes(latestSaved?.bytes ?? 0)}</dd>
          </div>
          <div class="hs-perf-stat">
            <dt>Median save</dt>
            <dd>{fmtBytes(savedSizeAggregate?.medianBytes ?? 0)}</dd>
          </div>
          <div class="hs-perf-stat">
            <dt>Peak save</dt>
            <dd>{fmtBytes(savedSizeAggregate?.maxBytes ?? 0)}</dd>
          </div>
          <div class="hs-perf-stat">
            <dt>Saves tracked</dt>
            <dd>{savedSizeAggregate?.count ?? 0}</dd>
          </div>
        </dl>
        <div class="hs-perf-tablewrap hs-perf-trendwrap hs-perf-mt">
          <table class="hs-perf-table">
            <thead>
              <tr>
                <th>#</th>
                <th>season</th>
                <th>size</th>
                <th>Δ</th>
                <th>trend</th>
              </tr>
            </thead>
            <tbody>
              {#each savedTrendRows as row (row.sequence)}
                <tr>
                  <td>{row.sequence}</td>
                  <td>{row.seasonKey ?? '—'}</td>
                  <td class="hs-perf-label">{fmtBytes(row.bytes)}</td>
                  <td class={row.delta !== null && row.delta > 0 ? 'hs-perf-warn' : ''}>
                    {fmtDelta(row.delta)}
                  </td>
                  <td class="hs-perf-bar-cell">
                    <span
                      class="hs-perf-bar"
                      style:width={`${Math.max(2, Math.round((row.bytes / maxSavedBytes) * 100))}%`}
                    ></span>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    <section aria-label="Season rollups">
      <h4 class="hs-perf-h">Season rollups</h4>
      {#if seasonRows.length === 0}
        <p class="hs-perf-empty m-0 hs-type-body text-[var(--hs-muted)]">
          Play seasonal commands to roll up command latency, worker time, save time, and saved-state
          growth by season.
        </p>
      {:else}
        <div class="hs-perf-tablewrap">
          <table class="hs-perf-table">
            <thead>
              <tr>
                <th>season</th>
                <th>cmds</th>
                <th>cmd med</th>
                <th>cmd p95</th>
                <th>worker med</th>
                <th>save med</th>
                <th>saved</th>
                <th>growth</th>
              </tr>
            </thead>
            <tbody>
              {#each seasonRows as season (season.seasonKey)}
                <tr>
                  <td class="hs-perf-label">{season.seasonKey}</td>
                  <td>{season.commandCount}</td>
                  <td>{fmtMs(season.commandMedianMs)}</td>
                  <td>{fmtMs(season.commandP95Ms)}</td>
                  <td>{season.workerMedianMs === null ? '—' : fmtMs(season.workerMedianMs)}</td>
                  <td>{season.saveMedianMs === null ? '—' : fmtMs(season.saveMedianMs)}</td>
                  <td>{fmtBytes(season.savedBytesLast ?? 0)}</td>
                  <td>{fmtDelta(season.savedBytesGrowth)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    <section aria-label="Slowest resources">
      <h4 class="hs-perf-h">Slowest resources</h4>
      {#if env.resources.length === 0}
        <p class="hs-perf-empty m-0 hs-type-body text-[var(--hs-muted)]">
          No resource timings reported by this browser yet.
        </p>
      {:else}
        <div class="hs-perf-tablewrap">
          <table class="hs-perf-table">
            <thead>
              <tr>
                <th>resource</th>
                <th>duration</th>
                <th>transferred</th>
              </tr>
            </thead>
            <tbody>
              {#each env.resources as resource, i (`${resource.name}#${String(i)}`)}
                <tr>
                  <td class="hs-perf-label">{resource.name}</td>
                  <td>{fmtMs(resource.durationMs)}</td>
                  <td>{fmtBytes(resource.transferBytes)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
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
        <span class="hs-perf-copyfail"
          >Copy blocked by the browser — use Refresh in DevTools instead.</span
        >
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
    z-index: 40;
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

  .hs-perf-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
    gap: 0.5rem;
    margin: 0;
  }

  .hs-perf-grid-sub {
    margin-top: 0.5rem;
  }

  .hs-perf-stat {
    border: 1px solid var(--hs-line-soft, var(--hs-line-strong));
    border-radius: 0.4rem;
    background: var(--hs-surface-1);
    padding: 0.5rem 0.65rem;
  }

  .hs-perf-stat dt {
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-dim);
  }

  .hs-perf-stat dd {
    margin: 0.15rem 0 0;
    font-family: ui-monospace, monospace;
    font-size: 0.95rem;
    font-weight: 700;
    color: var(--hs-ink);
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

  .hs-perf-bar {
    display: block;
    height: 0.45rem;
    min-width: 2px;
    border-radius: 999px;
    background: var(--hs-accent, var(--hs-select));
    opacity: 0.75;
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
