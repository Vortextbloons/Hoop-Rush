<script lang="ts">
  import { onMount } from 'svelte';
  import { ArrowRight, Check, RefreshCw, Trophy } from '@lucide/svelte';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyCompetitorFace from './HoopLegacyCompetitorFace.svelte';
  import HoopLegacyCourtLines from './HoopLegacyCourtLines.svelte';
  import HoopLegacyScoutingPanel from './HoopLegacyScoutingPanel.svelte';
  import type {
    HoopLegacyDraftReadoutView,
    HoopLegacyDraftViewProps,
  } from './hoop-legacy-draft-view.js';
  import type { HoopLegacyPortraitView } from './hoop-legacy-view.js';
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
  <div class="hl-readout" aria-label="Rookie outlook">
    <div class="hl-readout-head">
      <span class="hl-kicker">Rookie outlook</span>
      <Badge tone="neutral">{readout.outlook.contractLabel}</Badge>
    </div>
    <p class="hl-readout-why">
      <strong>{readout.whyLabel}</strong>
      <span>{readout.whyDetail}</span>
    </p>
    <dl class="hl-readout-facts">
      <div>
        <dt>Realistic minutes</dt>
        <dd>{readout.outlook.minutesEstimateLabel}</dd>
      </div>
      <div>
        <dt>Opening</dt>
        <dd>{readout.outlook.openingLabel} · {readout.outlook.openingDetail}</dd>
      </div>
      <div>
        <dt>Coach watches</dt>
        <dd>{readout.outlook.evaluation.map((criterion) => criterion.label).join(' · ')}</dd>
      </div>
      <div>
        <dt>Earn more</dt>
        <dd>{readout.outlook.earnMore}</dd>
      </div>
    </dl>
    {#if readout.outlook.ahead.length > 0}
      <div class="hl-readout-ahead">
        <span class="hl-kicker">Who is ahead</span>
        <ul>
          {#each readout.outlook.ahead as player (player.playerId)}
            <li>
              <HoopLegacyCompetitorFace
                playerId={player.playerId}
                displayName={player.displayName}
                {manifest}
              />
              <span class="hl-ahead-name">{player.displayName}</span>
              <span class="hl-ahead-stats">
                <span class="hl-ahead-ovr">{player.overall} OVR</span>
                <span>{player.minutesLabel}</span>
                {#if !player.available}
                  <span class="hl-ahead-out">Out</span>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
    <p class="hl-readout-note">
      Minutes and roles are estimates from this depth chart. Actual minutes come from committed
      games.
    </p>
  </div>
{/snippet}

<div class="hl-world hl-draft-world">
  <PageShell as="section" width="xl" padding="lg" aria-label="Hoop Legacy draft night">
    <PageHeader
      eyebrow="Hoop Legacy · Draft night"
      title="The league makes its call"
      description="The first 60 picks are in. Your scouting report and the saved outcome decide where the career begins."
    >
      {#snippet actions()}
        <Badge tone="accent">{leagueLabel}</Badge>
        <Badge tone="neutral">{classSize} prospects · {pickCount} picks</Badge>
      {/snippet}
    </PageHeader>

    <div class="hl-draft-grid">
      <Panel as="section" padding="lg" class="hl-draft-card" aria-label="Draft prospect">
        <div class="hl-draft-athlete">
          <span class="hl-draft-court"><HoopLegacyCourtLines /></span>
          {#if prospect.portrait.id}
            <PortraitFace
              portraitId={prospect.portrait.id}
              size="fill"
              class="hl-draft-photo"
              enhance
              fallbackInitials={prospect.portrait.initials || 'HL'}
            />
          {:else}
            <div class="hl-draft-fallback" aria-hidden="true">
              <span>{prospect.portrait.initials || 'HL'}</span>
              <small>Prospect</small>
            </div>
          {/if}
          <span class="hl-draft-overall">
            <strong>{prospect.overall}</strong>
            <span>OVR</span>
          </span>
        </div>
        <div class="hl-draft-identity">
          <span class="hl-kicker">{prospect.positionLabel}</span>
          <h2>{prospect.displayName}</h2>
          <p>Age {prospect.age} · {prospect.archetypeLabel}</p>
        </div>
      </Panel>

      <Panel
        as="section"
        padding="lg"
        class="hl-draft-outcome"
        data-outcome={outcome.kind}
        data-revealing={revealing}
        aria-label="Draft outcome"
      >
        <div class="hl-draft-outcome-head">
          <span class="hl-kicker"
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
            <button type="button" class="hl-draft-skip" onclick={() => (revealing = false)}>
              Skip reveal
            </button>
          {/if}
        </div>
        <h2 class="hl-draft-headline">{outcome.headline}</h2>
        <p class="hl-draft-detail">{outcome.detail}</p>

        {#if outcome.kind === 'drafted' || outcome.signed === true}
          <div class="hl-draft-team">
            {#if outcome.team && manifest}
              <span class="hl-team-mark" aria-hidden="true">
                {#if outcome.team.neutral}
                  <span class="hl-team-neutral">{outcome.team.abbreviation}</span>
                {:else}
                  <TeamLogo
                    {manifest}
                    franchiseId={outcome.team.id}
                    teamExternalId={outcome.team.teamExternalId ?? ''}
                    logoCandidates={[...(outcome.team.logoCandidates ?? [])]}
                    className="hl-draft-logo"
                  />
                {/if}
              </span>
            {/if}
            <span class="hl-draft-team-copy">
              <span class="hl-draft-team-name">{outcome.team?.label ?? 'Draft team'}</span>
              <span class="hl-draft-team-meta">{outcome.pickLabel ?? ''}</span>
            </span>
          </div>

          {#if readout !== null}
            {@render readoutPanel(readout)}
          {/if}

          <div class="hl-draft-actions">
            <Button tone="primary" disabled={busy} onclick={() => run(onContinue)}>
              <ArrowRight size={16} aria-hidden="true" />
              Go to career home
            </Button>
          </div>
          <p class="hl-draft-note">
            Your rookie contract and role are saved with the league. The career home opens on the
            first scheduled fixture.
          </p>
        {:else}
          <fieldset class="hl-offers">
            <legend class="hl-offers-title">Choose a contract</legend>
            {#each offers as offer (offerKey(offer.franchiseId, offer.contractKind))}
              {@const key = offerKey(offer.franchiseId, offer.contractKind)}
              {@const selected = key === effectiveOfferKey}
              <label class="hl-offer" data-selected={selected}>
                <input
                  class="hl-offer-input"
                  type="radio"
                  name="hoop-legacy-offer"
                  value={key}
                  checked={selected}
                  disabled={busy}
                  onchange={() => (selectedOfferKey = key)}
                />
                <span class="hl-offer-mark" aria-hidden="true">
                  {#if manifest}
                    {#if offer.team.neutral}
                      <span class="hl-team-neutral">{offer.team.abbreviation}</span>
                    {:else}
                      <TeamLogo
                        {manifest}
                        franchiseId={offer.team.id}
                        teamExternalId={offer.team.teamExternalId ?? ''}
                        logoCandidates={[...(offer.team.logoCandidates ?? [])]}
                        className="hl-draft-logo"
                      />
                    {/if}
                  {:else}
                    <span class="hl-team-fallback">{offer.team.abbreviation}</span>
                  {/if}
                </span>
                <span class="hl-offer-copy">
                  <span class="hl-offer-name">{offer.team.label}</span>
                  <span class="hl-offer-meta">
                    {offer.contractLabel} · {offer.roleLabel} · {offer.minutesLabel}
                  </span>
                  <span class="hl-offer-fit">Team fit {offer.teamFit}</span>
                </span>
                <span class="hl-offer-state">
                  {#if selected}
                    <Check size={14} aria-hidden="true" />
                    Selected
                  {:else}
                    Select
                  {/if}
                </span>
              </label>
            {/each}
          </fieldset>

          {#if selectedOffer}
            <div class="hl-draft-actions">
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
            <div class="hl-draft-decline">
              <p>
                Or decline every offer and keep the career unsigned. The athlete enters free agency
                with the saved veteran market, no guaranteed minutes, and up to three tryouts each
                season to earn a real offer. This cannot be undone for this draft.
              </p>
              {#if confirmDecline}
                <div class="hl-draft-actions">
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
                <div class="hl-draft-actions">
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
          <p class="hl-draft-note" role="status">
            The offers are stored with the draft. Reloading this page returns to this same choice.
          </p>
        {/if}

        {#if error}
          <Alert tone="danger" title="Draft night stopped" class="hl-draft-error">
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

      <aside class="hl-draft-scout" aria-label="Draft scouting report">
        <HoopLegacyScoutingPanel {scouting} {manifest} />
      </aside>
    </div>
  </PageShell>
</div>

<style>
  .hl-draft-world {
    padding-bottom: 2rem;
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-draft-grid {
    display: grid;
    grid-template-areas:
      'athlete outcome'
      'scout scout';
    grid-template-columns: minmax(15rem, 20rem) minmax(0, 1fr);
    align-items: start;
    gap: 1rem;
    margin-top: 1.75rem;
  }

  :global(.hl-draft-card) {
    grid-area: athlete;
    overflow: hidden;
    border-color: var(--hl-line-strong);
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-blue) 10%, transparent), transparent 46%),
      var(--hl-panel);
  }

  .hl-draft-athlete {
    position: relative;
    display: grid;
    min-height: 17rem;
    place-items: end center;
    overflow: hidden;
    border-bottom: 1px solid var(--hl-line);
    background:
      radial-gradient(
        ellipse 70% 60% at 50% 12%,
        color-mix(in srgb, var(--hl-blue) 30%, transparent),
        transparent 70%
      ),
      linear-gradient(180deg, var(--hl-surface-3), var(--hl-panel));
  }

  .hl-draft-court {
    position: absolute;
    right: -3rem;
    bottom: -3.5rem;
    width: 15rem;
    color: var(--hl-focus);
    opacity: 0.14;
    pointer-events: none;
  }

  :global(.hl-draft-photo) {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 17rem;
  }

  .hl-draft-fallback {
    position: relative;
    z-index: 1;
    display: grid;
    justify-items: center;
    gap: 0.1rem;
    padding-bottom: 1.2rem;
    color: var(--hl-paper);
  }

  .hl-draft-fallback span {
    font-family: var(--font-display);
    font-size: 5rem;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 0.85;
  }

  .hl-draft-fallback small {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.18em;
    text-transform: uppercase;
  }

  .hl-draft-overall {
    position: absolute;
    right: 0.7rem;
    bottom: 0.7rem;
    z-index: 2;
    display: grid;
    justify-items: center;
    padding: 0.35rem 0.55rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    border-radius: 0.55rem;
    background: color-mix(in srgb, var(--hl-navy) 82%, transparent);
  }

  .hl-draft-overall strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-draft-overall span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.1em;
  }

  .hl-draft-identity {
    display: grid;
    gap: 0.25rem;
    padding: 0.9rem 1rem 1rem;
  }

  .hl-draft-identity h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.6rem;
    font-weight: 900;
    line-height: 0.95;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-draft-identity p {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.75rem;
    line-height: 1.45;
  }

  :global(.hl-draft-outcome) {
    grid-area: outcome;
    border-color: var(--hl-line-strong);
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--hl-blue) 9%, transparent), transparent 48%),
      var(--hl-panel);
  }

  :global(.hl-draft-outcome[data-outcome='drafted']) {
    border-top: 3px solid var(--hl-gold);
  }

  :global(.hl-draft-outcome[data-outcome='undrafted']) {
    border-top: 3px solid var(--hl-focus);
  }

  .hl-draft-outcome-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
  }

  .hl-draft-skip {
    min-height: 2.75rem;
    margin-left: auto;
    padding: 0.45rem 0.7rem;
    border: 1px dashed var(--hl-line-strong);
    border-radius: 0.55rem;
    background: transparent;
    color: var(--hl-muted);
    cursor: pointer;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    letter-spacing: 0.05em;
    outline: none;
  }

  .hl-draft-skip:hover {
    border-color: var(--hl-focus);
    color: var(--hl-paper);
  }

  .hl-draft-skip:focus-visible {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  :global(.hl-draft-outcome[data-revealing='true']) .hl-draft-headline {
    animation: hl-draft-rise 650ms ease-out both;
  }

  :global(.hl-draft-outcome[data-revealing='true']) .hl-draft-team,
  :global(.hl-draft-outcome[data-revealing='true']) .hl-offers {
    animation: hl-draft-rise 550ms ease-out 160ms both;
  }

  @keyframes hl-draft-rise {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .hl-draft-overall {
    animation: hl-draft-chip 500ms ease-out 220ms both;
  }

  @keyframes hl-draft-chip {
    from {
      opacity: 0;
      transform: scale(0.85);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .hl-draft-headline {
    margin-top: 0.35rem;
    font-family: var(--font-display);
    font-size: clamp(1.9rem, 4vw, 2.8rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.98;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-draft-detail {
    max-width: 58ch;
    margin-top: 0.7rem;
    color: var(--hl-muted);
    font-size: 0.86rem;
    line-height: 1.6;
  }

  .hl-draft-team {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-top: 1.1rem;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.8rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-team-mark {
    display: grid;
    width: 3rem;
    height: 3rem;
    flex: none;
    place-items: center;
  }

  :global(.hl-draft-logo) {
    width: 2.75rem;
    height: 2.75rem;
  }

  .hl-draft-team-copy {
    display: grid;
    min-width: 0;
    gap: 0.15rem;
  }

  .hl-draft-team-name {
    font-family: var(--font-display);
    font-size: 1.4rem;
    font-weight: 800;
    line-height: 1.05;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-draft-team-meta {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.66rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hl-offers {
    display: grid;
    gap: 0.55rem;
    margin: 1.1rem 0 0;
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

  .hl-offer {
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

  .hl-offer[data-selected='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 8%, var(--hl-panel));
  }

  .hl-offer:has(.hl-offer-input:focus-visible) {
    outline: 3px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-offer-input {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
  }

  .hl-offer-mark {
    display: grid;
    width: 2rem;
    height: 2rem;
    flex: none;
    place-items: center;
  }

  .hl-offer-copy {
    display: grid;
    min-width: 0;
    flex: 1;
    gap: 0.08rem;
  }

  .hl-offer-name {
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1.1;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-offer-meta {
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.4;
  }

  .hl-offer-fit {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-offer-state {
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

  .hl-offer[data-selected='true'] .hl-offer-state {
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

  .hl-readout {
    display: grid;
    gap: 0.55rem;
    margin-top: 1rem;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-readout-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .hl-readout-why {
    display: grid;
    gap: 0.1rem;
    margin: 0;
  }

  .hl-readout-why strong {
    font-family: var(--font-display);
    font-size: 1.05rem;
    line-height: 1.1;
  }

  .hl-readout-why span {
    color: var(--hl-muted);
    font-size: 0.75rem;
    line-height: 1.45;
  }

  .hl-readout-facts {
    display: grid;
    gap: 0.45rem;
    margin: 0;
  }

  .hl-readout-facts div {
    display: grid;
    gap: 0.1rem;
  }

  .hl-readout-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-readout-facts dd {
    margin: 0;
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .hl-readout-ahead {
    display: grid;
    gap: 0.25rem;
    padding-top: 0.35rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-readout-ahead ul {
    display: grid;
    gap: 0.2rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-readout-ahead li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.55rem;
    font-size: 0.75rem;
  }

  .hl-ahead-name {
    min-width: 0;
    flex: 1 1 8rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .hl-ahead-stats {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
    color: var(--hl-muted);
  }

  .hl-ahead-ovr {
    padding: 0.08rem 0.35rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-radius: 0.35rem;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .hl-ahead-out {
    padding: 0.08rem 0.35rem;
    border: 1px solid color-mix(in srgb, var(--hl-negative) 55%, var(--hl-line));
    border-radius: 0.35rem;
    color: var(--hl-negative);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hl-readout-note {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.68rem;
    line-height: 1.45;
  }

  .hl-draft-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin-top: 1.15rem;
  }

  .hl-draft-decline {
    margin-top: 1rem;
    padding-top: 0.85rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-draft-decline p {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.76rem;
    line-height: 1.55;
  }

  .hl-draft-note {
    margin-top: 0.75rem;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  :global(.hl-draft-error) {
    margin-top: 1rem;
  }

  .hl-draft-scout {
    grid-area: scout;
    min-width: 0;
  }

  @media (max-width: 900px) {
    .hl-draft-grid {
      grid-template-areas:
        'athlete'
        'outcome'
        'scout';
      grid-template-columns: 1fr;
    }

    .hl-draft-athlete {
      min-height: 13rem;
    }

    :global(.hl-draft-photo) {
      height: 13rem;
    }
  }

  @media (max-width: 560px) {
    .hl-draft-actions {
      display: grid;
      grid-template-columns: 1fr;
    }

    .hl-draft-actions :global(.ui-btn) {
      width: 100%;
    }

    .hl-offer-state {
      flex-basis: 100%;
      padding-left: 2.7rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-world :global(.ui-btn) {
      transition: none;
    }

    .hl-draft-overall,
    :global(.hl-draft-outcome[data-revealing='true']) .hl-draft-headline,
    :global(.hl-draft-outcome[data-revealing='true']) .hl-draft-team,
    :global(.hl-draft-outcome[data-revealing='true']) .hl-offers {
      animation: none;
    }

    .hl-draft-skip {
      display: none;
    }
  }
</style>
