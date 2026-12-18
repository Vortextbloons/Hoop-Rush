<script lang="ts">
  import type { HoopLegacyPlaystyleTendencyKey } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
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

<Panel as="section" padding="md" aria-label="Play style">
  <HoopLegacyPanelHead
    kicker="Play style"
    title={view.headline}
    titleVariant="sm"
    badgeTone="accent"
    badgeLabel={view.archetypeLabel ?? undefined}
  />
  <p class="hl-note" style="margin-top:0.45rem">{view.description}</p>

  {#if !view.eligible && view.ineligibleReason !== null}
    <p class="hl-note" role="status">{view.ineligibleReason}</p>
  {/if}

  <div class="mt-4">
    <HoopLegacyPlaystyleControls
      controls={view.controls}
      idPrefix="hl-career-playstyle"
      disabled={view.busy || !view.eligible}
      {onchange}
      onclear={view.eligible ? onclear : undefined}
    />
  </div>

  <div class="hl-actions items-center">
    <Button
      tone="primary"
      loading={view.busy}
      disabled={!view.canSave}
      onclick={() => void onsave()}
    >
      Save play style
    </Button>
    {#if view.overall !== null}
      <span class="hl-muted text-sm">{view.overall} OVR · style never changes it</span>
    {/if}
  </div>

  {#if view.result !== null}
    <p class="hl-note" role="status">{view.result}</p>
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
