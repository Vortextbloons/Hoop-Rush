<script lang="ts">
  import { Check, RefreshCw, Signature } from '@lucide/svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { HoopLegacyFreeAgencyView, HoopLegacyViewAction } from './hoop-legacy-view.js';

  let {
    freeAgency,
    manifest,
    onSelectOffer,
    onSign,
    onRetry,
  }: {
    freeAgency: HoopLegacyFreeAgencyView;
    manifest: HoopRushManifest | null;
    onSelectOffer: (offerId: string) => void;
    onSign: HoopLegacyViewAction;
    onRetry: HoopLegacyViewAction;
  } = $props();

  const selected = $derived(
    freeAgency.offers.find((offer) => offer.offerId === freeAgency.selectedOfferId) ?? null,
  );
</script>

<Panel as="section" padding="lg" class="hl-free-agency" aria-label="Veteran free-agent offers">
  <div class="hl-free-agency-head">
    <div>
      <p class="hl-kicker">Free agency · {freeAgency.seasonLabel}</p>
      <h2 class="hl-free-agency-title">{freeAgency.headline}</h2>
      <p class="hl-free-agency-copy">{freeAgency.description}</p>
    </div>
    <Badge tone="accent">Unsigned</Badge>
  </div>

  <div class="hl-free-agency-athlete">
    <span class="hl-free-agency-photo">
      <PortraitFace
        portraitId={freeAgency.portrait.id ?? null}
        size="fill"
        class="hl-free-agency-portrait"
        fallbackInitials={freeAgency.portrait.initials || 'HL'}
      />
    </span>
    <span class="hl-free-agency-identity">
      <strong>{freeAgency.displayName}</strong>
      <span>{freeAgency.positionLabel} · Age {freeAgency.age}</span>
    </span>
    <span class="hl-free-agency-overall">
      <strong>{freeAgency.overall}</strong>
      <span>OVR</span>
    </span>
  </div>

  {#if freeAgency.offers.length > 0}
    <fieldset class="hl-offers" disabled={freeAgency.busy}>
      <legend class="hl-offers-title">Choose a contract</legend>
      {#each freeAgency.offers as offer (offer.offerId)}
        <label class="hl-fa-offer" data-selected={offer.selected}>
          <input
            class="hl-fa-offer-input"
            type="radio"
            name="hl-free-agent-offer"
            value={offer.offerId}
            checked={offer.selected}
            onchange={() => onSelectOffer(offer.offerId)}
          />
          <span class="hl-fa-offer-mark" aria-hidden="true">
            {#if manifest && offer.team.teamExternalId && !offer.team.neutral}
              <TeamLogo
                {manifest}
                franchiseId={offer.team.id}
                teamExternalId={offer.team.teamExternalId}
                logoCandidates={[...(offer.team.logoCandidates ?? [])]}
                className="hl-fa-logo"
              />
            {:else if offer.team.neutral}
              <span class="hl-team-neutral">{offer.team.abbreviation}</span>
            {:else}
              <span class="hl-team-fallback">{offer.team.abbreviation}</span>
            {/if}
          </span>
          <span class="hl-fa-offer-copy">
            <span class="hl-fa-offer-name">{offer.team.label}</span>
            <span class="hl-fa-offer-terms">
              {offer.yearsLabel} · {offer.salaryLabel} per year
            </span>
            <span class="hl-fa-offer-role">{offer.roleLabel} · {offer.minutesLabel}</span>
            {#if offer.perkLabel !== null}
              <span class="hl-fa-offer-perk">
                <Badge tone="accent">Rare perk · {offer.perkLabel}</Badge>
              </span>
            {/if}
          </span>
          <span class="hl-fa-offer-state">
            {#if offer.selected}
              <Check size={14} aria-hidden="true" />
              Selected
            {:else}
              Select
            {/if}
          </span>
        </label>
      {/each}
    </fieldset>

    <div class="hl-free-agency-actions">
      <Button
        tone="primary"
        loading={freeAgency.busy}
        disabled={!freeAgency.canSign}
        onclick={() => void onSign()}
      >
        <Signature size={16} aria-hidden="true" />
        {freeAgency.busy
          ? freeAgency.busyLabel
          : selected === null
            ? 'Select an offer to sign'
            : `Sign with the ${selected.team.label}`}
      </Button>
    </div>
    <p class="hl-free-agency-note" role="status">
      The offers are saved with the career. Nothing is signed until you accept one, and reloading
      returns to this same market.
    </p>
  {:else}
    <p class="hl-free-agency-empty">
      No offer is available right now. Reload the saved career to check the market again.
    </p>
  {/if}

  {#if freeAgency.error !== null}
    {@const freeAgencyError = freeAgency.error}
    <Alert tone="danger" title="The signing did not finish">
      {freeAgencyError.message}
      {#snippet actions()}
        {#if freeAgencyError.recoverable}
          <Button tone="primary" onclick={() => void onRetry()}>
            <RefreshCw size={15} aria-hidden="true" />
            Try again
          </Button>
        {/if}
      {/snippet}
    </Alert>
  {/if}
</Panel>

<style>
  :global(.hl-free-agency) {
    border-color: #2b4560;
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-gold) 7%, transparent), transparent 48%),
      var(--hl-panel);
  }

  .hl-free-agency-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hl-free-agency-title {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(1.7rem, 3.4vw, 2.3rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.98;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-free-agency-copy {
    max-width: 58rem;
    margin: 0.45rem 0 0;
    color: var(--hl-muted);
    font-size: 0.84rem;
    line-height: 1.55;
  }

  .hl-free-agency-athlete {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-top: 1rem;
    padding: 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.8rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
  }

  .hl-free-agency-photo {
    display: grid;
    width: 3.2rem;
    height: 3.2rem;
    flex: 0 0 auto;
    place-items: center;
    overflow: hidden;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.55rem;
    background: var(--hl-panel-raised);
  }

  :global(.hl-free-agency-portrait) {
    width: 100%;
    height: 100%;
  }

  .hl-free-agency-identity {
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 0.1rem;
  }

  .hl-free-agency-identity strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    line-height: 1.05;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-free-agency-identity span {
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .hl-free-agency-overall {
    display: grid;
    flex: 0 0 auto;
    justify-items: center;
    padding: 0.3rem 0.5rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 82%, transparent);
  }

  .hl-free-agency-overall strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.3rem;
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-free-agency-overall span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.1em;
  }

  .hl-offers {
    display: grid;
    gap: 0.55rem;
    margin: 1rem 0 0;
    padding: 0;
    border: 0;
  }

  .hl-offers-title {
    margin-bottom: 0.15rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .hl-fa-offer {
    position: relative;
    display: flex;
    min-height: 3.5rem;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.7rem;
    padding: 0.65rem 0.8rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--hl-navy) 30%, transparent);
    cursor: pointer;
  }

  .hl-fa-offer[data-selected='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 8%, var(--hl-panel));
  }

  .hl-fa-offer:has(.hl-fa-offer-input:focus-visible) {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-fa-offer-input {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
  }

  .hl-fa-offer-mark {
    display: grid;
    width: 2.2rem;
    height: 2.2rem;
    flex: none;
    place-items: center;
  }

  :global(.hl-fa-logo) {
    width: 2rem;
    height: 2rem;
  }

  .hl-fa-offer-copy {
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 0.08rem;
  }

  .hl-fa-offer-name {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1.1;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-fa-offer-terms {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.66rem;
    letter-spacing: 0.04em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-fa-offer-role {
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.4;
  }

  .hl-fa-offer-perk {
    margin-top: 0.15rem;
  }

  .hl-fa-offer-state {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hl-fa-offer[data-selected='true'] .hl-fa-offer-state {
    color: var(--hl-gold);
  }

  .hl-team-fallback,
  .hl-team-neutral {
    display: grid;
    width: 1.85rem;
    height: 1.85rem;
    place-items: center;
    border-radius: 0.35rem;
    background: var(--hl-surface-3);
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
  }

  .hl-team-neutral {
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.25rem;
    color: var(--hl-muted);
    font-size: 0.5rem;
  }

  .hl-free-agency-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.625rem;
    margin-top: 1rem;
  }

  .hl-free-agency-note,
  .hl-free-agency-empty {
    margin: 0.7rem 0 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  @media (max-width: 560px) {
    .hl-free-agency-actions {
      display: grid;
      grid-template-columns: 1fr;
    }

    .hl-free-agency-actions :global(.ui-btn) {
      width: 100%;
    }

    .hl-fa-offer-state {
      flex-basis: 100%;
      padding-left: 2.9rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-free-agency-actions :global(.ui-btn) {
      transition: none;
    }
  }
</style>
