<script lang="ts">
  import { onMount } from 'svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import { readEditionText, writeEditionText } from '#lib/saves/storage.ts';

  const SLOT_LITE_MODE = 'settings:lite-mode';
  const SLOT_REDUCED_MOTION = 'settings:reduced-motion';

  let liteMode = $state(false);
  let reducedMotion = $state(false);
  let saveWarning = $state<string | null>(null);

  function applyToDocument(): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (liteMode) {
      root.dataset.lite = 'true';
    } else {
      delete root.dataset.lite;
    }
    if (reducedMotion) {
      root.dataset.reducedMotion = 'true';
      root.classList.add('reduced-motion');
    } else {
      delete root.dataset.reducedMotion;
      root.classList.remove('reduced-motion');
    }
  }

  function persist(slot: string, value: string, label: string): void {
    const stored = writeEditionText(slot, value);
    saveWarning = stored
      ? null
      : `Your ${label} change couldn’t be saved in this browser (storage may be unavailable). It still applies for this visit.`;
  }

  function setLiteMode(value: string): void {
    liteMode = value === 'on';
    applyToDocument();
    persist(SLOT_LITE_MODE, liteMode ? 'true' : 'false', 'lite mode');
  }

  function setReducedMotion(value: string): void {
    reducedMotion = value === 'on';
    applyToDocument();
    persist(SLOT_REDUCED_MOTION, reducedMotion ? 'true' : 'false', 'reduced motion');
  }

  onMount(() => {
    liteMode = readEditionText(SLOT_LITE_MODE) === 'true';
    const storedMotion = readEditionText(SLOT_REDUCED_MOTION);
    reducedMotion =
      storedMotion !== null
        ? storedMotion === 'true'
        : typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    applyToDocument();
  });
</script>

<PageShell as="section" width="lg" padding="lg" aria-label="Settings">
  <SectionHeading level={1} title="Settings" description="Display preferences for the Universe edition." />

  <Alert tone="info" title="Local to this browser and edition" class="mt-5">
    These preferences are stored under this edition’s own keys (`hoop-rush-universe:…`) in this browser only. They never touch legacy
    settings, other devices, or your save slots.
  </Alert>

  {#if saveWarning !== null}
    <Alert tone="warning" title="Preference not saved" class="mt-4">{saveWarning}</Alert>
  {/if}

  <Panel as="section" padding="md" class="mt-6" aria-label="Display preferences">
    <h2 class="font-display text-xl font-bold tracking-tight uppercase">Display</h2>

    <div class="setting-row">
      <div>
        <h3 class="setting-name">Lite mode</h3>
        <p class="setting-desc">
          Lighter presentation for the whole edition: drops blur, heavy shadows and animation. Applies immediately and on every visit.
        </p>
      </div>
      <SegmentedControl
        label="Lite mode"
        value={liteMode ? 'on' : 'off'}
        onchange={setLiteMode}
        options={[
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
      />
    </div>

    <div class="setting-row">
      <div>
        <h3 class="setting-name">Reduced motion</h3>
        <p class="setting-desc">Calms animation across the edition. Defaults to your system’s reduced-motion setting.</p>
      </div>
      <SegmentedControl
        label="Reduced motion"
        value={reducedMotion ? 'on' : 'off'}
        onchange={setReducedMotion}
        options={[
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ]}
      />
    </div>
  </Panel>
</PageShell>

<style>
  .setting-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem 1.5rem;
    padding-top: 1rem;
    margin-top: 1rem;
    border-top: 1px solid var(--color-line-soft);
  }
  .setting-row:first-of-type {
    border-top: 0;
    margin-top: 0.5rem;
  }
  .setting-name {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
  }
  .setting-desc {
    margin: 0.25rem 0 0;
    max-width: 28rem;
    color: var(--color-muted-foreground);
    font-size: 0.9375rem;
    line-height: 1.55;
  }
</style>
