<script lang="ts">
  import { RefreshCw, Signature } from '@lucide/svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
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

<Panel
  as="section"
  padding="lg"
  class="hl-game-hero hl-enter"
  aria-label="Veteran free-agent offers"
>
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

  <div class="mt-4 grid gap-4 sm:grid-cols-[15rem_minmax(0,1fr)] sm:items-stretch">
    <div class="hl-visual relative min-h-44 sm:min-h-52">
      <span class="hl-visual-court" aria-hidden="true"><HoopLegacyCourtLines /></span>
      <PortraitFace
        portraitId={freeAgency.portrait.id ?? null}
        size="fill"
        class="absolute inset-0 h-full w-full"
        fallbackInitials={freeAgency.portrait.initials || 'HL'}
      />
      <HoopLegacyOverallChip overall={freeAgency.overall} variant="fa" />
    </div>
    <div class="grid content-center gap-1.5 px-1">
      <p class="hl-kick">Free agent market · {freeAgency.seasonLabel}</p>
      <h3 class="hl-title" style="margin-top:0">{freeAgency.displayName}</h3>
      <p class="hl-muted text-sm">
        {freeAgency.positionLabel} · Age {freeAgency.age} · {freeAgency.overall} OVR
      </p>
      <p class="hl-note" style="margin-top:0.35rem">
        {freeAgency.offers.length} saved
        {freeAgency.offers.length === 1 ? 'offer is' : 'offers are'} on the table. Compare the role and
        minutes before you sign.
      </p>
    </div>
  </div>

  {#if freeAgency.offers.length > 0}
    <fieldset class="hl-fset mt-5" disabled={freeAgency.busy}>
      <legend class="hl-legend--sm">Choose a contract</legend>
      <div class="grid gap-2.5 md:grid-cols-2">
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
            <span class="flex flex-wrap items-center justify-between gap-2">
              <strong class="font-display text-xl uppercase italic">{offer.team.label}</strong>
              {#if offer.perkLabel !== null}
                <Badge tone="accent">Rare perk · {offer.perkLabel}</Badge>
              {/if}
            </span>
            <span class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span class="font-display text-2xl font-black text-[var(--hl-gold)] italic"
                >{offer.salaryLabel}</span
              >
              <span class="hl-muted text-xs font-bold uppercase tracking-wider">per year</span>
              <span class="hl-chip">{offer.yearsLabel}</span>
            </span>
            <span class="hl-sub">{offer.roleLabel} · {offer.minutesLabel}</span>
          </HoopLegacyOfferOption>
        {/each}
      </div>
    </fieldset>

    <div class="hl-actions hl-hero-cta">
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
    <Alert class="mt-4" tone="danger" title="The signing did not finish">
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
