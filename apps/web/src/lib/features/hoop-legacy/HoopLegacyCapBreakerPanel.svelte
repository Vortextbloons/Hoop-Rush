<script lang="ts">
  import type { HoopLegacyRiseRatingKeyFacts } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
  import type { HoopLegacyCapBreakersView, HoopLegacyViewAction } from './hoop-legacy-view.js';

  let {
    view,
    onClaim,
    onSelectGrant,
    onSelectRating,
    onSpend,
    onRetry,
  }: {
    view: HoopLegacyCapBreakersView;
    onClaim: HoopLegacyViewAction;
    onSelectGrant: (grantId: string) => void;
    onSelectRating: (rating: HoopLegacyRiseRatingKeyFacts) => void;
    onSpend: HoopLegacyViewAction;
    onRetry: HoopLegacyViewAction;
  } = $props();

  const unspent = $derived(view.grants.filter((grant) => grant.spentLabel === null));

  function grantIdOf(event: Event): string {
    return (event.currentTarget as HTMLSelectElement).value;
  }

  function ratingOf(event: Event): HoopLegacyRiseRatingKeyFacts {
    return (event.currentTarget as HTMLSelectElement).value as HoopLegacyRiseRatingKeyFacts;
  }
</script>

<Panel as="section" padding="md" aria-label="Cap breakers">
  <HoopLegacyPanelHead
    kicker={`Player development · ${view.seasonLabel}`}
    kickerClass="hl-kick"
    title={view.headline}
    titleVariant="sm"
    roomy
    badgeTone={unspent.length > 0 ? 'positive' : 'neutral'}
    badgeLabel={unspent.length > 0 ? `${String(unspent.length)} ready` : 'Saved'}
  />
  <p class="hl-note" style="margin-top:0.45rem">{view.description}</p>

  {#if view.earnedLabel !== null}
    <div class="mt-4 flex flex-wrap items-center justify-between gap-3">
      <span class="grid gap-0.5">
        <strong>Qualifying activity</strong>
        <span class="hl-muted text-sm">{view.earnedLabel}</span>
      </span>
      <Button
        tone="primary"
        loading={view.busy}
        disabled={!view.canClaim}
        onclick={() => void onClaim()}
      >
        Claim cap breaker
      </Button>
    </div>
  {/if}

  {#if view.grants.length > 0}
    <ul class="hl-list mt-3">
      {#each view.grants as grant (grant.grantId)}
        <li class="hl-row justify-between">
          <span class="grid gap-0.5">
            <strong>{grant.label}</strong>
            <span class="hl-muted text-sm">{grant.sourceLabel}</span>
          </span>
          {#if grant.spentLabel === null}
            <Badge tone="accent">Ready</Badge>
          {:else}
            <Badge tone="neutral">{grant.spentLabel}</Badge>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if unspent.length > 0 && view.attributes.length > 0}
    <fieldset class="hl-fset mt-4" disabled={view.busy}>
      <legend class="hl-legend">Use one breaker</legend>
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="hl-field">
          <span class="hl-field-label">Breaker</span>
          <select
            class="hl-select"
            value={view.selectedGrantId ?? ''}
            onchange={(event) => onSelectGrant(grantIdOf(event))}
          >
            {#each unspent as grant (grant.grantId)}
              <option value={grant.grantId}>{grant.sourceLabel}</option>
            {/each}
          </select>
        </label>
        <label class="hl-field">
          <span class="hl-field-label">Raise the cap on</span>
          <select
            class="hl-select"
            value={view.selectedRating ?? ''}
            onchange={(event) => onSelectRating(ratingOf(event))}
          >
            {#each view.attributes as attribute (attribute.rating)}
              <option value={attribute.rating}>
                {attribute.label} · {attribute.current} now / {attribute.cap} cap
              </option>
            {/each}
          </select>
        </label>
      </div>
    </fieldset>
    <div class="hl-actions">
      <Button
        tone="primary"
        loading={view.busy}
        disabled={!view.canSpend}
        onclick={() => void onSpend()}
      >
        Raise cap
      </Button>
    </div>
  {/if}

  {#if view.result !== null}
    <p class="hl-note" role="status">{view.result}</p>
  {/if}

  {#if view.error !== null}
    {@const capError = view.error}
    <Alert tone="danger" title="The cap breaker did not finish">
      {capError.message}
      {#snippet actions()}
        {#if capError.recoverable}
          <Button tone="primary" onclick={() => void onRetry()}>Try again</Button>
        {/if}
      {/snippet}
    </Alert>
  {/if}
</Panel>
