<script lang="ts">
  import { onMount } from 'svelte';
  import { ArrowRight, RefreshCw, Trophy } from '@lucide/svelte';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyCompetitorFace from './HoopLegacyCompetitorFace.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import HoopLegacyScoutingPanel from './HoopLegacyScoutingPanel.svelte';
  import HoopLegacyFactsList from './HoopLegacyFactsList.svelte';
  import HoopLegacyOfferOption from './HoopLegacyOfferOption.svelte';
  import HoopLegacyOverallChip from './HoopLegacyOverallChip.svelte';
  import HoopLegacyTeamMark from './HoopLegacyTeamMark.svelte';
  import type {
    HoopLegacyDraftReadoutView,
    HoopLegacyDraftViewProps,
  } from './hoop-legacy-draft-view.js';
  import './hoop-legacy-theme.css';

  let {
    manifest,
    leagueLabel,
    prospect,
    outcome,
    readout = null,
    scouting,
    offers,
    classSize,
    pickCount,
    busy = false,
    busyLabel = 'Signing the contract…',
    error = null,
    onSign,
    onDecline,
    declineBusy = false,
    declineLabel = 'Declining the offers…',
    onContinue,
    onRetry,
  }: HoopLegacyDraftViewProps = $props();

  let confirmDecline = $state(false);

  // Short, skippable reveal only: content and actions stay usable throughout,
  // and reduced-motion users never see the animation play.
  let revealing = $state(true);
  onMount(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      revealing = false;
      return;
    }
    const timer = setTimeout(() => {
      revealing = false;
    }, 1500);
    return () => clearTimeout(timer);
  });

  function offerKey(franchiseId: string, contractKind: string): string {
    return `${franchiseId}:${contractKind}`;
  }

  let selectedOfferKey = $state<string | null>(null);

  $effect(() => {
    if (offers.length === 0) {
      selectedOfferKey = null;
      return;
    }
    const stillAvailable = offers.some(
      (offer) => offerKey(offer.franchiseId, offer.contractKind) === selectedOfferKey,
    );
    if (!stillAvailable) {
      selectedOfferKey = null;
    }
  });

  const effectiveOfferKey = $derived(
    selectedOfferKey ??
      (offers[0] === undefined ? null : offerKey(offers[0].franchiseId, offers[0].contractKind)),
  );

  const selectedOffer = $derived(
    offers.find((offer) => offerKey(offer.franchiseId, offer.contractKind) === effectiveOfferKey) ??
      null,
  );

  function run(action: (() => void | Promise<void>) | undefined): void {
    if (action !== undefined) void action();
  }
</script>

{#snippet readoutPanel(readout: HoopLegacyDraftReadoutView)}
  <div class="mt-4 border-t border-[var(--hl-line)] pt-4" aria-label="Rookie outlook">
    <div class="hl-head">
      <span class="hl-kick">Rookie outlook</span>
      <Badge tone="neutral">{readout.outlook.contractLabel}</Badge>
    </div>
    <p class="mt-2">
      <strong>{readout.whyLabel}</strong>
      <span class="hl-muted"> {readout.whyDetail}</span>
    </p>
    <div class="mt-3">
      <HoopLegacyFactsList
        variant="readout"
        items={[
          { label: 'Realistic minutes', value: readout.outlook.minutesEstimateLabel },
          {
            label: 'Opening',
            value: `${readout.outlook.openingLabel} · ${readout.outlook.openingDetail}`,
          },
          {
            label: 'Coach watches',
            value: readout.outlook.evaluation.map((criterion) => criterion.label).join(' · '),
          },
          { label: 'Earn more', value: readout.outlook.earnMore },
        ]}
      />
    </div>
    {#if readout.outlook.ahead.length > 0}
      <div class="mt-4">
        <span class="hl-kick">Who is ahead</span>
        <ul class="hl-list mt-2">
          {#each readout.outlook.ahead as player (player.playerId)}
            <li class="hl-row">
              <HoopLegacyCompetitorFace
                playerId={player.playerId}
                displayName={player.displayName}
                {manifest}
              />
              <span class="min-w-0 flex-1 font-semibold">{player.displayName}</span>
              <span class="hl-muted flex gap-2 text-sm">
                <span class="font-bold text-[var(--hl-gold)]">{player.overall} OVR</span>
                <span>{player.minutesLabel}</span>
                {#if !player.available}
                  <span class="font-bold text-[var(--hl-negative)]">Out</span>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
    <p class="hl-note">
      Minutes and roles are estimates from this depth chart. Actual minutes come from committed
      games.
    </p>
  </div>
{/snippet}

<div class="hl-world">
  <PageShell as="section" width="full" padding="lg" aria-label="Hoop Legacy draft night">
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div class="hl-masthead">
        <p class="hl-kick">Hoop Legacy · Draft night</p>
        <h1 class="hl-masthead-title">The league makes its call</h1>
        <p class="hl-masthead-desc">
          The first 60 picks are in. Your scouting report and the saved outcome decide where the
          career begins.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Badge tone="accent">{leagueLabel}</Badge>
        <Badge tone="neutral">{classSize} prospects · {pickCount} picks</Badge>
      </div>
    </header>

    <div
      class="mt-4 grid items-start gap-4 lg:grid-cols-[19rem_minmax(0,1fr)] xl:grid-cols-[19rem_minmax(0,1fr)_22rem]"
    >
      <Panel
        as="section"
        padding="none"
        class="hl-enter overflow-hidden lg:sticky lg:top-4"
        aria-label="Draft prospect"
      >
        <div class="hl-visual relative aspect-[4/5] rounded-none border-0">
          <span class="hl-visual-court"><HoopLegacyCourtLines /></span>
          {#if prospect.portrait.id}
            <PortraitFace
              portraitId={prospect.portrait.id}
              size="fill"
              class="absolute inset-0 h-full w-full"
              enhance
              fallbackInitials={prospect.portrait.initials || 'HL'}
            />
          {:else}
            <div class="hl-visual-fb" aria-hidden="true">
              <strong>{prospect.portrait.initials || 'HL'}</strong>
              <span>Prospect</span>
            </div>
          {/if}
          <HoopLegacyOverallChip overall={prospect.overall} variant="draft" />
        </div>
        <div class="grid gap-1 p-4">
          <span class="hl-kick">{prospect.positionLabel}</span>
          <h2 class="hl-title hl-title--sm" style="margin-top:0">{prospect.displayName}</h2>
          <p class="hl-muted text-sm">Age {prospect.age} · {prospect.archetypeLabel}</p>
        </div>
      </Panel>

      <Panel
        as="section"
        padding="lg"
        class="hl-game-hero hl-enter"
        data-outcome={outcome.kind}
        data-revealing={revealing}
        aria-label="Draft outcome"
      >
        <div class="hl-head gap-2">
          <span class="hl-kick"
            >{outcome.kind === 'drafted' ? 'Draft result' : 'Required decision'}</span
          >
          <Badge
            tone={outcome.kind === 'drafted' ? 'positive' : outcome.signed ? 'accent' : 'neutral'}
          >
            {#if outcome.kind === 'drafted'}
              <Trophy size={12} aria-hidden="true" />
              Selected
            {:else if outcome.signed}
              Signed
            {:else}
              Undrafted
            {/if}
          </Badge>
          {#if revealing}
            <button type="button" class="hl-log-box" onclick={() => (revealing = false)}>
              Skip reveal
            </button>
          {/if}
        </div>
        <h2 class="hl-title mt-2">{outcome.headline}</h2>
        <p class="hl-copy">{outcome.detail}</p>

        {#if outcome.kind === 'drafted' || outcome.signed === true}
          <div class="hl-card mt-4 flex items-center gap-3">
            {#if outcome.team && manifest}
              <span aria-hidden="true">
                <HoopLegacyTeamMark
                  team={outcome.team}
                  {manifest}
                  className="h-14 w-14"
                  variant="offer"
                  mode="draft-outcome"
                />
              </span>
            {/if}
            <span class="grid gap-0.5">
              <span class="hl-kick">New home</span>
              <span class="font-display text-2xl font-black uppercase italic"
                >{outcome.team?.label ?? 'Draft team'}</span
              >
              <span class="hl-muted text-sm">{outcome.pickLabel ?? ''}</span>
            </span>
          </div>

          {#if readout !== null}
            {@render readoutPanel(readout)}
          {/if}

          <div class="hl-actions">
            <Button tone="primary" disabled={busy} onclick={() => run(onContinue)}>
              <ArrowRight size={16} aria-hidden="true" />
              Go to career home
            </Button>
          </div>
          <p class="hl-note">
            Your rookie contract and role are saved with the league. The career home opens on the
            first scheduled fixture.
          </p>
        {:else}
          <fieldset class="hl-fset mt-4">
            <legend class="hl-legend--sm">Choose a contract</legend>
            <div class="grid gap-2.5 md:grid-cols-2">
              {#each offers as offer (offerKey(offer.franchiseId, offer.contractKind))}
                {@const key = offerKey(offer.franchiseId, offer.contractKind)}
                {@const selected = key === effectiveOfferKey}
                <HoopLegacyOfferOption
                  team={offer.team}
                  {manifest}
                  {selected}
                  name="hoop-legacy-offer"
                  value={key}
                  disabled={busy}
                  mode="draft-offer"
                  onchange={() => (selectedOfferKey = key)}
                >
                  <strong class="font-display text-xl uppercase italic">{offer.team.label}</strong>
                  <span class="hl-sub">{offer.contractLabel}</span>
                  <span class="hl-sub">{offer.roleLabel} · {offer.minutesLabel}</span>
                  <span class="hl-chip w-fit">Team fit {offer.teamFit}</span>
                </HoopLegacyOfferOption>
              {/each}
            </div>
          </fieldset>

          {#if selectedOffer}
            <div class="hl-actions">
              <Button
                tone="primary"
                loading={busy}
                disabled={busy}
                onclick={() =>
                  run(() => onSign(selectedOffer.franchiseId, selectedOffer.contractKind))}
              >
                <Trophy size={16} aria-hidden="true" />
                {busy ? busyLabel : `Sign with the ${selectedOffer.team.label}`}
              </Button>
            </div>
          {/if}
          {#if onDecline}
            <div class="mt-5 border-t border-[var(--hl-line)] pt-4">
              <p class="hl-copy">
                Or decline every offer and keep the career unsigned. The athlete enters free agency
                with the saved veteran market, no guaranteed minutes, and up to three tryouts each
                season to earn a real offer. This cannot be undone for this draft.
              </p>
              {#if confirmDecline}
                <div class="hl-actions">
                  <Button
                    tone="danger"
                    loading={declineBusy}
                    disabled={declineBusy || busy}
                    onclick={() => run(onDecline)}
                  >
                    {declineBusy ? declineLabel : 'Yes, decline and stay unsigned'}
                  </Button>
                  <Button
                    tone="secondary"
                    disabled={declineBusy}
                    onclick={() => (confirmDecline = false)}
                  >
                    Keep the offers
                  </Button>
                </div>
              {:else}
                <div class="hl-actions">
                  <Button
                    tone="secondary"
                    disabled={busy || declineBusy}
                    onclick={() => (confirmDecline = true)}
                  >
                    Decline offers and stay unsigned
                  </Button>
                </div>
              {/if}
            </div>
          {/if}
          <p class="hl-note" role="status">
            The offers are stored with the draft. Reloading this page returns to this same choice.
          </p>
        {/if}

        {#if error}
          <Alert tone="danger" title="Draft night stopped" class="mt-4">
            {error.message}
            {#snippet actions()}
              {#if error.recoverable && onRetry}
                <Button tone="secondary" onclick={() => run(onRetry)}>
                  <RefreshCw size={15} aria-hidden="true" />
                  Try again
                </Button>
              {/if}
            {/snippet}
          </Alert>
        {/if}
      </Panel>

      <aside
        class="lg:col-span-2 xl:col-span-1 xl:sticky xl:top-4"
        aria-label="Draft scouting report"
      >
        <HoopLegacyScoutingPanel {scouting} {manifest} />
      </aside>
    </div>
  </PageShell>
</div>
