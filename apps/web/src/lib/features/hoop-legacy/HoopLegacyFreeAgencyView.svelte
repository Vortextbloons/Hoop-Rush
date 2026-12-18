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

<Panel as="section" padding="lg" aria-label="Veteran free-agent offers">
  <HoopLegacyPanelHead
    kicker={`Free agency · ${freeAgency.seasonLabel}`}
    kickerClass="hl-kick"
    title={freeAgency.headline}
    level={2}
    titleClass="hl-title"
    roomy
    badgeTone="accent"
    badgeLabel="Unsigned"
  >
    <p class="hl-copy">{freeAgency.description}</p>
  </HoopLegacyPanelHead>

  <div
    class="relative mt-4 flex h-28 items-end overflow-hidden rounded-xl border border-[var(--hl-line)]"
  >
    <PortraitFace
      portraitId={freeAgency.portrait.id ?? null}
      size="fill"
      class="absolute inset-0 h-full w-full"
      fallbackInitials={freeAgency.portrait.initials || 'HL'}
    />
    <span class="relative z-[1] grid gap-0.5 p-3">
      <strong class="font-display text-xl uppercase">{freeAgency.displayName}</strong>
      <span class="hl-muted text-sm">{freeAgency.positionLabel} · Age {freeAgency.age}</span>
    </span>
    <HoopLegacyOverallChip overall={freeAgency.overall} variant="fa" />
  </div>

  {#if freeAgency.offers.length > 0}
    <fieldset class="hl-fset mt-4" disabled={freeAgency.busy}>
      <legend class="hl-legend--sm">Choose a contract</legend>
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
          <strong>{offer.team.label}</strong>
          <span class="hl-sub">{offer.yearsLabel} · {offer.salaryLabel} per year</span>
          <span class="hl-sub">{offer.roleLabel} · {offer.minutesLabel}</span>
          {#if offer.perkLabel !== null}
            <span><Badge tone="accent">Rare perk · {offer.perkLabel}</Badge></span>
          {/if}
        </HoopLegacyOfferOption>
      {/each}
    </fieldset>

    <div class="hl-actions">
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
    <p class="hl-note" role="status">
      The offers are saved with the career. Nothing is signed until you accept one, and reloading
      returns to this same market.
    </p>
  {:else}
    <p class="hl-note">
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
