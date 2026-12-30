<script lang="ts">
  import type { HotSeatState, PlayerId } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, ArrowRight, Clock } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';
  import {
    incomingOfferExpiryLabel,
    liveHotSeatIncomingOffers,
    tradeProposalLines,
  } from './hot-seat-trade.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  const inTradeRoom = $derived(
    controller.activeTab === 'office' && controller.frontOfficeSection === 'trade',
  );
  // Real inbox offers only (engine-owned expiry/ownership). Derived market
  // pitches from the trade block carry no clock and never alert here.
  const liveOffers = $derived(liveHotSeatIncomingOffers(run));
  const soonest = $derived(liveOffers[0] ?? null);
  const playerById = $derived(
    new Map((run.players ?? []).map((player) => [player.playerId, player])),
  );
  const assetById = $derived(
    new Map((run.draftAssets ?? []).map((asset) => [asset.pickId, asset])),
  );
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const partnerTeam = $derived(
    soonest === null ? null : (teamById.get(soonest.partnerTeamId) ?? null),
  );
  const partnerColors = $derived(teamColorsOf(soonest?.partnerTeamId ?? ''));

  const abbrOf = (id: string): string =>
    teamById.get(id as (typeof run.teams)[number]['teamId'])?.abbreviation ?? id.toUpperCase();

  const clockLabel = $derived.by(() => {
    if (soonest === null) return '';
    if (soonest.marketWindow === 'offseason' || soonest.expiresSlot === null) {
      return incomingOfferExpiryLabel(soonest);
    }
    const gamesLeft = soonest.expiresSlot - run.season.completedRegularSlots;
    return gamesLeft <= 0
      ? 'Act before the next game'
      : `Act within ${String(gamesLeft)} game${gamesLeft === 1 ? '' : 's'}`;
  });

  const packageSummary = $derived.by(() => {
    if (soonest === null) return '';
    const lines = tradeProposalLines(
      soonest.proposal,
      run.userTeamId,
      playerById as ReadonlyMap<PlayerId, (typeof run.players)[number]>,
      assetById,
      abbrOf,
      run.header.scenarioId,
    );
    const sent = lines.sent.map((line) => line.label).join(', ') || 'nothing';
    const received = lines.received.map((line) => line.label).join(', ') || 'nothing';
    return `You send ${sent} · You receive ${received}`;
  });
</script>

{#if !inTradeRoom && soonest !== null}
  <section
    class="hs-glass hs-enter-fast live-offer-alert"
    style={`--live-primary:${partnerColors.primary};--live-secondary:${partnerColors.secondary}`}
    aria-live="polite"
    aria-label={liveOffers.length === 1
      ? `Live offer from ${soonest.partnerTeamName}`
      : `${String(liveOffers.length)} live offers from rival front offices`}
  >
    <div class="live-offer-main">
      <span class="live-offer-icon" aria-hidden="true">
        {#if partnerTeam !== null}
          <TeamLogo team={teamIdentityOf(partnerTeam)} seasonKey={run.seasonKey} size="sm" />
        {:else}
          <ArrowLeftRight size={18} />
        {/if}
      </span>
      <div class="live-offer-copy">
        <p class="live-offer-kicker">
          <span class="live-offer-dot" aria-hidden="true"></span>
          {liveOffers.length === 1
            ? 'Live rival offer'
            : `${String(liveOffers.length)} live rival offers`}
          <span class="live-offer-clock">
            <Clock size={12} aria-hidden="true" />
            {clockLabel} · {incomingOfferExpiryLabel(soonest)}
          </span>
        </p>
        <h2 class="live-offer-title">
          {soonest.partnerTeamName} put a package on the table
        </h2>
        <p class="live-offer-package">{packageSummary}</p>
        <p class="live-offer-note">
          “{soonest.reason}”
          {#if liveOffers.length > 1}
            <span class="live-offer-more">
              +{String(liveOffers.length - 1)} more live in the Trade Room.
            </span>
          {/if}
          Live inbox offers only — fresh market pitches carry no clock.
        </p>
      </div>
    </div>
    <Button
      tone="primary"
      size="sm"
      class="live-offer-cta"
      onclick={() => controller.openTradeOffers()}
    >
      Review live offers <ArrowRight size={14} aria-hidden="true" />
    </Button>
  </section>
{/if}

<style>
  .live-offer-alert {
    --live-primary: var(--trade-gold, #ffda46);
    --live-secondary: var(--hs-select, #ffda46);
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.7rem 1rem;
    min-width: 0;
    overflow: hidden;
    padding: 0.85rem 1rem;
    border: 1px solid color-mix(in oklab, var(--live-primary) 52%, transparent);
    border-left: 3px solid var(--live-primary);
    border-radius: 0.5rem;
    background:
      radial-gradient(
        120% 160% at 0% 0%,
        color-mix(in oklab, var(--live-primary) 20%, transparent),
        transparent 55%
      ),
      radial-gradient(
        90% 140% at 100% 100%,
        color-mix(in oklab, var(--live-secondary) 14%, transparent),
        transparent 60%
      ),
      linear-gradient(155deg, #1a1d24 0%, #10141b 58%, #0b0e13 100%);
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.1),
      0 14px 34px -22px color-mix(in oklab, var(--live-primary) 60%, transparent);
  }

  :global([data-lite]) .live-offer-alert {
    background: var(--hs-surface-1);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    box-shadow: none;
  }

  .live-offer-main {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    min-width: 0;
    flex: 1 1 18rem;
  }

  .live-offer-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    padding: 0.2rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--live-primary) 55%, transparent);
    border-radius: 999px;
    background: color-mix(in oklab, var(--live-primary) 12%, #10141c);
    color: var(--live-primary);
  }

  .live-offer-copy {
    min-width: 0;
  }

  .live-offer-kicker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: color-mix(in oklab, var(--live-secondary) 72%, #ffffff);
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .live-offer-dot {
    width: 0.5rem;
    height: 0.5rem;
    flex: none;
    border-radius: 999px;
    background: var(--live-primary);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--live-primary) 20%, transparent);
  }

  .live-offer-clock {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hs-muted, #a8b0be);
    font-weight: 700;
    letter-spacing: 0.02em;
    text-transform: none;
  }

  .live-offer-title {
    margin: 0.2rem 0 0;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.25rem, 2vw, 1.6rem);
    font-weight: 800;
    line-height: 0.95;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }

  .live-offer-package {
    margin: 0.35rem 0 0;
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.78rem;
    font-weight: 600;
    line-height: 1.4;
  }

  .live-offer-note {
    margin: 0.3rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .live-offer-more {
    color: color-mix(in oklab, var(--live-secondary) 72%, #ffffff);
    font-weight: 700;
  }

  .live-offer-alert :global(.live-offer-cta) {
    flex: none;
  }

  @media (max-width: 639px) {
    .live-offer-alert {
      padding: 0.75rem 0.85rem;
    }

    .live-offer-alert :global(.live-offer-cta) {
      width: 100%;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .live-offer-dot {
      animation: hs-live-pulse 1.6s ease-in-out infinite;
    }

    @keyframes hs-live-pulse {
      0%,
      100% {
        opacity: 1;
      }
      50% {
        opacity: 0.35;
      }
    }
  }
</style>
