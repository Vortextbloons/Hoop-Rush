<script lang="ts">
  import type { HoopLegacyRiseRatingKeyFacts } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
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

<Panel as="section" padding="md" class="hl-cap-breakers" aria-label="Cap breakers">
  <div class="hl-panel-head">
    <div>
      <p class="hl-kicker">Player development · {view.seasonLabel}</p>
      <h3>{view.headline}</h3>
    </div>
    <Badge tone={unspent.length > 0 ? 'positive' : 'neutral'}>
      {unspent.length > 0 ? `${String(unspent.length)} ready` : 'Saved'}
    </Badge>
  </div>
  <p class="hl-panel-note">{view.description}</p>

  {#if view.earnedLabel !== null}
    <div class="hl-cap-earned">
      <span class="hl-cap-earned-copy">
        <strong>Qualifying activity</strong>
        <span>{view.earnedLabel}</span>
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
    <ul class="hl-cap-grants">
      {#each view.grants as grant (grant.grantId)}
        <li>
          <span class="hl-cap-grant-copy">
            <strong>{grant.label}</strong>
            <span>{grant.sourceLabel}</span>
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
    <fieldset class="hl-cap-spend" disabled={view.busy}>
      <legend>Use one breaker</legend>
      <label class="hl-cap-field">
        <span>Breaker</span>
        <select
          class="hl-cap-select"
          value={view.selectedGrantId ?? ''}
          onchange={(event) => onSelectGrant(grantIdOf(event))}
        >
          {#each unspent as grant (grant.grantId)}
            <option value={grant.grantId}>{grant.sourceLabel}</option>
          {/each}
        </select>
      </label>
      <label class="hl-cap-field">
        <span>Raise the cap on</span>
        <select
          class="hl-cap-select"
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
    </fieldset>
    <div class="hl-cap-actions">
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
    <p class="hl-cap-result" role="status">{view.result}</p>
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

<style>
  :global(.hl-cap-breakers) {
    border-color: #2b4560;
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-gold) 6%, transparent), transparent 55%),
      var(--hl-panel);
  }

  .hl-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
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

  .hl-cap-earned {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    margin-top: 0.8rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-gold) 8%, var(--hl-panel));
  }

  .hl-cap-earned-copy {
    display: grid;
    min-width: 0;
    gap: 0.15rem;
  }

  .hl-cap-earned-copy strong {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .hl-cap-earned-copy span {
    color: var(--hl-paper);
    font-size: 0.78rem;
    line-height: 1.4;
  }

  .hl-cap-grants {
    display: grid;
    gap: 0.4rem;
    margin: 0.8rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hl-cap-grants li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 30%, transparent);
  }

  .hl-cap-grant-copy {
    display: grid;
    min-width: 0;
    gap: 0.1rem;
  }

  .hl-cap-grant-copy strong {
    color: var(--hl-paper);
    font-size: 0.8rem;
    line-height: 1.35;
  }

  .hl-cap-grant-copy span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-cap-spend {
    display: grid;
    gap: 0.55rem;
    margin: 0.8rem 0 0;
    padding: 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.65rem;
  }

  .hl-cap-spend legend {
    padding: 0 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .hl-cap-field {
    display: grid;
    gap: 0.25rem;
  }

  .hl-cap-field > span {
    color: var(--hl-muted);
    font-size: 0.68rem;
  }

  .hl-cap-select {
    width: 100%;
    min-height: 2.5rem;
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: var(--hl-surface-3);
    color: var(--hl-paper);
    font: inherit;
    font-size: 0.8rem;
  }

  .hl-cap-select:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-cap-actions {
    display: flex;
    flex-wrap: wrap;
    margin-top: 0.7rem;
  }

  .hl-cap-result {
    margin: 0.7rem 0 0;
    color: var(--hl-gold);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  @media (max-width: 560px) {
    .hl-cap-earned,
    .hl-cap-actions {
      align-items: stretch;
      flex-direction: column;
    }

    .hl-cap-actions :global(.ui-btn) {
      width: 100%;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-cap-actions :global(.ui-btn) {
      transition: none;
    }
  }
</style>
