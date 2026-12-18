<script lang="ts">
  import { RefreshCw, Signature } from '@lucide/svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyOfferOption from './HoopLegacyOfferOption.svelte';
  import HoopLegacyOverallChip from './HoopLegacyOverallChip.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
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
  <HoopLegacyPanelHead
    kicker={`Free agency · ${freeAgency.seasonLabel}`}
    kickerClass="hl-kicker"
    title={freeAgency.headline}
    level={2}
    titleClass="hl-action-title"
    roomy
    badgeTone="accent"
    badgeLabel="Unsigned"
  >
    <p class="hl-free-agency-copy">{freeAgency.description}</p>
  </HoopLegacyPanelHead>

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
    <HoopLegacyOverallChip overall={freeAgency.overall} variant="fa" />
  </div>

  {#if freeAgency.offers.length > 0}
    <fieldset class="hl-offers" disabled={freeAgency.busy}>
      <legend class="hl-offers-title">Choose a contract</legend>
      {#each freeAgency.offers as offer (offer.offerId)}
        <HoopLegacyOfferOption
          team={offer.team}
          {manifest}
          selected={offer.selected}
          name="hl-free-agent-offer"
          value={offer.offerId}
          mode="fa-offer"
          onchange={() => onSelectOffer(offer.offerId)}
        >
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
        </HoopLegacyOfferOption>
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

  .hl-offers {
    display: grid;
    gap: 0.55rem;
    margin: 1rem 0 0;
    padding: 0;
    border: 0;
  }

  :global(.hl-fa-logo) {
    width: 2rem;
    height: 2rem;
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

  .hl-fa-offer-perk {
    margin-top: 0.15rem;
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

  @media (prefers-reduced-motion: reduce) {
    .hl-free-agency-actions :global(.ui-btn) {
      transition: none;
    }
  }
</style>
