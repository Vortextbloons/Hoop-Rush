/**
 * Opt-in browser performance collector for Franchise Universe (MyNBA / Hot
 * Seat) optimization work.
 *
 * Disabled by default: every entry point is a no-op in shipped builds unless
 * the player/dev opens the mode with `?perf=1` (sticky for the tab via
 * sessionStorage) or sets `localStorage['hoop-rush-perf'] = '1'`. When
 * enabled it records labeled duration samples (initial save load, slot list,
 * command dispatch round-trips, per-tab query loads), plus browser-owned
 * signals the panel displays: Navigation Timing, Resource Timing, long
 * tasks, JS heap, and hardware/concurrency hints.
 *
 * The collector never throws into the measured path and never runs during
 * SSR. `window.__hoopPerf` exposes the same surface for console poking.
 */

export interface PerfSampleAggregate {
  label: string;
  count: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  lastMs: number;
}

export interface PerfResourceEntry {
  /** Pathname + search of the fetched resource (origin stripped). */
  name: string;
  durationMs: number;
  transferBytes: number;
  decodedBytes: number;
}

export interface PerfEnvironmentSnapshot {
  enabled: boolean;
  /** Milliseconds from navigation start; null until the event has fired. */
  timeToFirstByteMs: number | null;
  domContentLoadedMs: number | null;
  loadEventMs: number | null;
  resources: PerfResourceEntry[];
  resourceTransferBytes: number;
  longTaskCount: number;
  longTaskMaxMs: number;
  heapUsedMb: number | null;
  heapLimitMb: number | null;
  hardwareConcurrency: number | null;
  deviceMemoryGb: number | null;
  connectionType: string | null;
}

export interface PerfSnapshot {
  generatedAtIso: string;
  environment: PerfEnvironmentSnapshot;
  samples: PerfSampleAggregate[];
}

const MAX_SAMPLES_PER_LABEL = 200;
const SESSION_KEY = 'hoop-rush-perf';
const LOCAL_KEY = 'hoop-rush-perf';

const samplesByLabel = new Map<string, number[]>();
const listeners = new Set<() => void>();
let enabledOverride: boolean | null = null;
let longTaskCount = 0;
let longTaskMaxMs = 0;
let longTaskObserverInstalled = false;

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

export function isPerfEnabled(): boolean {
  if (enabledOverride !== null) return enabledOverride;
  if (!isBrowser()) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('perf') === '1') {
      try {
        window.sessionStorage.setItem(SESSION_KEY, '1');
      } catch {
        // Storage may be unavailable (private mode); the URL flag still works.
      }
      return true;
    }
    if (window.sessionStorage.getItem(SESSION_KEY) === '1') return true;
    return window.localStorage.getItem(LOCAL_KEY) === '1';
  } catch {
    return false;
  }
}

/** Test-only override; production code should rely on the URL/storage opt-in. */
export function __setPerfEnabledForTest(value: boolean | null): void {
  enabledOverride = value;
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribePerf(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recordPerfSample(label: string, durationMs: number): void {
  if (!isPerfEnabled() || !Number.isFinite(durationMs) || durationMs < 0) return;
  ensureLongTaskObserver();
  exposeOnWindow();
  const existing = samplesByLabel.get(label);
  if (existing === undefined) {
    samplesByLabel.set(label, [durationMs]);
  } else {
    existing.push(durationMs);
    if (existing.length > MAX_SAMPLES_PER_LABEL) existing.shift();
  }
  notify();
}

/** Times an async operation and records it under `label` (even on failure). */
export async function measurePerf<T>(label: string, operation: () => Promise<T>): Promise<T> {
  if (!isPerfEnabled()) return operation();
  const started = performance.now();
  try {
    return await operation();
  } finally {
    recordPerfSample(label, performance.now() - started);
  }
}

/**
 * Starts a manual timer for code that cannot wrap a single expression
 * (e.g. the tail of `loadVisibleQueries`). The returned ender records once.
 */
export function startPerfTimer(label: string): () => void {
  if (!isPerfEnabled()) return () => undefined;
  const started = performance.now();
  let recorded = false;
  return () => {
    if (recorded) return;
    recorded = true;
    recordPerfSample(label, performance.now() - started);
  };
}

export function clearPerfSamples(): void {
  samplesByLabel.clear();
  longTaskCount = 0;
  longTaskMaxMs = 0;
  notify();
}

export function perfStats(values: readonly number[]): {
  medianMs: number;
  p95Ms: number;
  maxMs: number;
} {
  if (values.length === 0) return { medianMs: 0, p95Ms: 0, maxMs: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  return {
    medianMs: sorted[Math.floor(sorted.length / 2)] ?? 0,
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? sorted[sorted.length - 1] ?? 0,
    maxMs: sorted[sorted.length - 1] ?? 0,
  };
}

function ensureLongTaskObserver(): void {
  if (longTaskObserverInstalled || !isBrowser()) return;
  longTaskObserverInstalled = true;
  try {
    const Observer = (
      window as unknown as {
        PerformanceObserver?: typeof PerformanceObserver;
      }
    ).PerformanceObserver;
    if (Observer === undefined) return;
    const observer = new Observer((list) => {
      for (const entry of list.getEntries()) {
        longTaskCount += 1;
        if (entry.duration > longTaskMaxMs) longTaskMaxMs = entry.duration;
      }
    });
    observer.observe({ type: 'longtask', buffered: true });
  } catch {
    // Long-task support is Chromium-only; absence is not an error.
  }
}

interface HoopPerfWindow {
  snapshot: () => PerfSnapshot;
  record: (label: string, durationMs: number) => void;
  clear: () => void;
  enabled: () => boolean;
}

let exposedOnWindow = false;
function exposeOnWindow(): void {
  if (exposedOnWindow || !isBrowser()) return;
  exposedOnWindow = true;
  try {
    (window as unknown as { __hoopPerf?: HoopPerfWindow }).__hoopPerf = {
      snapshot: getPerfSnapshot,
      record: recordPerfSample,
      clear: clearPerfSamples,
      enabled: isPerfEnabled,
    };
  } catch {
    // Frozen/hostile windows in tests; the module API still works.
  }
}

function shortResourceName(rawName: string): string {
  try {
    const url = new URL(rawName, window.location.href);
    return `${url.pathname}${url.search}`;
  } catch {
    return rawName;
  }
}

function environmentSnapshot(): PerfEnvironmentSnapshot {
  const base: PerfEnvironmentSnapshot = {
    enabled: isPerfEnabled(),
    timeToFirstByteMs: null,
    domContentLoadedMs: null,
    loadEventMs: null,
    resources: [],
    resourceTransferBytes: 0,
    longTaskCount,
    longTaskMaxMs: Math.round(longTaskMaxMs * 100) / 100,
    heapUsedMb: null,
    heapLimitMb: null,
    hardwareConcurrency: null,
    deviceMemoryGb: null,
    connectionType: null,
  };
  if (!isBrowser()) return base;
  try {
    const navEntries = performance.getEntriesByType('navigation');
    const nav = navEntries[0] as PerformanceNavigationTiming | undefined;
    if (nav !== undefined) {
      base.timeToFirstByteMs = Math.round(nav.responseStart * 100) / 100;
      base.domContentLoadedMs =
        nav.domContentLoadedEventEnd > 0
          ? Math.round(nav.domContentLoadedEventEnd * 100) / 100
          : null;
      base.loadEventMs = nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd * 100) / 100 : null;
    }
    const resourceEntries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const mapped: PerfResourceEntry[] = resourceEntries
      .map((entry) => ({
        name: shortResourceName(entry.name),
        durationMs: Math.round(entry.duration * 100) / 100,
        transferBytes: entry.transferSize,
        decodedBytes: entry.decodedBodySize,
      }))
      .filter((entry) => entry.durationMs > 0);
    base.resourceTransferBytes = mapped.reduce((sum, entry) => sum + entry.transferBytes, 0);
    base.resources = mapped.sort((a, b) => b.durationMs - a.durationMs).slice(0, 10);

    const memory = (
      performance as unknown as {
        memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
      }
    ).memory;
    if (memory !== undefined) {
      base.heapUsedMb = Math.round((memory.usedJSHeapSize / 1024 / 1024) * 100) / 100;
      base.heapLimitMb = Math.round((memory.jsHeapSizeLimit / 1024 / 1024) * 100) / 100;
    }
    base.hardwareConcurrency = navigator.hardwareConcurrency ?? null;
    const deviceMemory = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
    base.deviceMemoryGb = typeof deviceMemory === 'number' ? deviceMemory : null;
    const connection = (navigator as unknown as { connection?: { effectiveType?: string } })
      .connection;
    base.connectionType = connection?.effectiveType ?? null;
  } catch {
    // Performance APIs vary; the panel degrades to samples-only.
  }
  return base;
}

export function getPerfSnapshot(): PerfSnapshot {
  const samples: PerfSampleAggregate[] = [];
  for (const [label, values] of samplesByLabel) {
    if (values.length === 0) continue;
    const stats = perfStats(values);
    samples.push({
      label,
      count: values.length,
      medianMs: stats.medianMs,
      p95Ms: stats.p95Ms,
      maxMs: stats.maxMs,
      lastMs: values[values.length - 1] ?? 0,
    });
  }
  samples.sort((a, b) => b.medianMs - a.medianMs);
  return {
    generatedAtIso: new Date().toISOString(),
    environment: environmentSnapshot(),
    samples,
  };
}
