<script lang="ts">
  import type { HoopLegacyPlaystyleTendencyKey } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyPlaystyleControls from './HoopLegacyPlaystyleControls.svelte';
  import type { HoopLegacyPlaystyleView, HoopLegacyViewAction } from './hoop-legacy-view.js';

  let {
    view,
    onchange,
    onclear,
    onsave,
    onretry,
  }: {
    readonly view: HoopLegacyPlaystyleView;
    readonly onchange: (key: HoopLegacyPlaystyleTendencyKey, value: number) => void;
    readonly onclear: (key: HoopLegacyPlaystyleTendencyKey) => void;
    readonly onsave: HoopLegacyViewAction;
    readonly onretry: HoopLegacyViewAction;
  } = $props();
</script>

<Panel as="section" padding="md" class="hl-playstyle-panel" aria-label="Play style">
  <div class="hl-panel-head">
    <div>
      <p class="hl-kicker">Play style</p>
      <h3>{view.headline}</h3>
    </div>
    {#if view.archetypeLabel !== null}
      <Badge tone="accent">{view.archetypeLabel}</Badge>
    {/if}
  </div>
  <p class="hl-panel-note">{view.description}</p>

  {#if !view.eligible && view.ineligibleReason !== null}
    <p class="hl-style-ineligible" role="status">{view.ineligibleReason}</p>
  {/if}

  <HoopLegacyPlaystyleControls
    controls={view.controls}
    idPrefix="hl-career-playstyle"
    disabled={view.busy || !view.eligible}
    {onchange}
    onclear={view.eligible ? onclear : undefined}
  />

  <div class="hl-style-actions">
    <Button
      tone="primary"
      loading={view.busy}
      disabled={!view.canSave}
      onclick={() => void onsave()}
    >
      Save play style
    </Button>
    {#if view.overall !== null}
      <span class="hl-style-ovr">{view.overall} OVR · style never changes it</span>
    {/if}
  </div>

  {#if view.result !== null}
    <p class="hl-style-result" role="status">{view.result}</p>
  {/if}

  {#if view.error !== null}
    {@const styleError = view.error}
    <Alert tone="danger" title="The play style did not finish">
      {styleError.message}
      {#snippet actions()}
        {#if styleError.recoverable}
          <Button tone="primary" onclick={() => void onretry()}>Try again</Button>
        {/if}
      {/snippet}
    </Alert>
  {/if}
</Panel>

<style>
  .hl-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-panel-head h3 {
    margin: 0.15rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-panel-note {
    margin: 0.55rem 0 0;
    color: var(--hl-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .hl-style-ineligible {
    margin: 0.7rem 0 0;
    padding: 0.65rem 0.75rem;
    border: 1px dashed var(--hl-line-strong);
    border-radius: 0.6rem;
    color: var(--hl-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .hl-style-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 0.9rem;
    margin-top: 0.9rem;
  }

  .hl-style-ovr {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.04em;
  }

  .hl-style-result {
    margin: 0.7rem 0 0;
    color: var(--hl-gold);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  @media (max-width: 560px) {
    .hl-style-actions :global(.ui-btn) {
      width: 100%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.hl-playstyle-panel) * {
      transition: none;
    }
  }
</style>
