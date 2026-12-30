<script lang="ts">
  import type { HotSeatPlayer } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, IdCard } from '@lucide/svelte';
  import PlayerSpotlight from '#lib/components/basketball/PlayerSpotlight.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import type {
    SpotlightBadge,
    SpotlightProduction,
    SpotlightStatusCell,
  } from '#lib/ui/player-view.js';
  import { formatMillions } from '#lib/format.js';
  import type { PlayerPerGame } from './hot-seat-league.ts';
  import { playerProfileProductionOf, playerProfileTagsOf } from './hot-seat-player-profile.ts';
  import { optionTypeLabel } from './hot-seat-presentation.js';
  import { playerNameParts, rosterSlotLabelOf } from './hot-seat-roster-presenter.js';
  import type { HotSeatPlayerFlavor } from './hot-seat-flavor.js';

  let {
    player,
    flavor = null,
    teamAbbreviation,
    starter,
    projectedMinutes,
    injured,
    injuryGamesRemaining,
    injurySeverity = null,
    developmentFocus = false,
    patienceValue,
    salaryLabel,
    formatDollars = undefined,
    perGame,
    positionLabel,
    cycleLabel,
    canShop,
    shopLockReason = null,
    onCycle,
    onOpenProfile,
    onShop,
  }: {
    player: HotSeatPlayer;
    flavor?: HotSeatPlayerFlavor | null;
    teamAbbreviation: string;
    starter: boolean;
    projectedMinutes: number;
    injured: boolean;
    injuryGamesRemaining: number;
    injurySeverity?: 'day-to-day' | 'short-term' | 'long-term' | 'season-ending' | null;
    developmentFocus?: boolean;
    patienceValue: number | null;
    salaryLabel: string;
    /** Era-correct money formatter for the contract schedule (sim dollars in). */
    formatDollars?: (simDollars: number) => string;
    perGame: PlayerPerGame | null;
    positionLabel: string;
    cycleLabel: string;
    canShop: boolean;
    shopLockReason?: string | null;
    onCycle: (delta: number) => void;
    onOpenProfile: () => void;
    onShop: () => void;
  } = $props();

  const overall = $derived(
    Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating))),
  );
  const name = $derived(playerNameParts(player.displayName));
  const tags = $derived(playerProfileTagsOf(player));
  const peak = $derived(Math.round(player.peakOverall));
  const moneyOf = $derived(formatDollars ?? ((sim: number) => formatMillions(sim)));
  const contractFacts = $derived.by(() => {
    const contract = player.contract;
    return [
      { label: 'Option', value: optionTypeLabel(contract.optionType) },
      { label: 'Bird rights', value: contract.birdRights ? 'Yes' : 'No' },
      { label: 'Rookie scale', value: contract.rookieScale ? 'Yes' : 'No' },
      {
        label: 'No-trade clause',
        value: contract.noTradeClause === true ? 'Yes' : 'No',
      },
      {
        label: 'Drafted',
        value: player.draftYear !== null ? String(player.draftYear) : '—',
      },
      {
        label: 'Signed',
        value: contract.signedSeasonKey ?? '—',
      },
    ];
  });
  const salarySchedule = $derived.by(() => {
    const schedule = player.contract.salaryScheduleDollars;
    if (schedule === undefined || schedule.length === 0) return [];
    const signed = player.contract.signedSeasonKey;
    const startYear = signed !== undefined ? Number(signed.slice(0, 4)) : null;
    return schedule.map((dollars, index) => ({
      label:
        startYear !== null && Number.isFinite(startYear)
          ? String((startYear + index) % 100).padStart(2, '0')
          : `Yr ${String(index + 1)}`,
      value: moneyOf(dollars),
      current: index === 0,
    }));
  });

  const badges = $derived.by((): SpotlightBadge[] => {
    const list: SpotlightBadge[] = [{ label: positionLabel, tone: 'neutral' }];
    if (flavor !== null) {
      list.push({ label: flavor.archetype, tone: 'primary' });
      if (flavor.topTrait !== null) list.push({ label: flavor.topTrait, tone: 'positive' });
      if (flavor.chips[2] !== undefined)
        list.push({ label: flavor.chips[2].label, tone: 'negative' });
    }
    if (injured) {
      list.push({
        label:
          injurySeverity === 'season-ending' ? 'Season-ending' : `Out ${injuryGamesRemaining}G`,
        tone: 'negative',
      });
    }
    const slot = rosterSlotLabelOf(player);
    if (slot === 'Two-Way') {
      list.push({ label: 'Two-Way', tone: 'accent' });
    } else if (slot === '10-Day') {
      list.push({
        label:
          player.tenDayExpiresAtSlot != null
            ? `10-Day · expires after G${player.tenDayExpiresAtSlot}`
            : '10-Day',
        tone: 'accent',
      });
    }
    if (developmentFocus) list.push({ label: 'Dev focus', tone: 'accent' });
    for (const tag of tags) list.push({ label: tag.label, tone: 'neutral' });
    return list;
  });

  const patienceColor = $derived(
    patienceValue === null
      ? 'var(--ui-muted)'
      : patienceValue >= 65
        ? 'var(--ui-good)'
        : patienceValue >= 45
          ? 'var(--ui-warn)'
          : 'var(--ui-bad)',
  );
  const patienceTone = $derived<'neutral' | 'positive' | 'accent' | 'negative'>(
    patienceValue === null
      ? 'neutral'
      : patienceValue >= 65
        ? 'positive'
        : patienceValue >= 45
          ? 'accent'
          : 'negative',
  );

  const statusCells = $derived.by((): SpotlightStatusCell[] => [
    { label: 'Planned role', value: starter ? 'Starter' : 'Reserve' },
    { label: 'Projected', value: String(projectedMinutes), unit: 'MIN' },
    { label: 'Salary', value: salaryLabel },
    {
      label: 'Patience',
      value: String(patienceValue ?? player.starPatience),
      dotColor: patienceColor,
    },
  ]);

  const production = $derived.by((): SpotlightProduction => {
    const info = playerProfileProductionOf(perGame);
    if (info === null) {
      return {
        meta: 'No games played',
        headline: [],
        sectionKicker: 'Season production',
        sectionTitle: 'Per-game output',
        emptyTitle: 'No games played yet',
        emptyCopy: `Season averages appear after tip-off. Projected for ${projectedMinutes} minutes per game.`,
      };
    }
    return {
      meta: `${info.gamesPlayed} GP · ${info.starts} GS`,
      headline: info.headline,
      secondary: info.secondary,
      splits: info.shooting,
      sectionKicker: 'Season production',
      sectionTitle: 'Per-game output',
      emptyTitle: 'No games played yet',
      emptyCopy: `Season averages appear after tip-off. Projected for ${projectedMinutes} minutes per game.`,
    };
  });
</script>

<PlayerSpotlight
  player={{
    id: player.playerId,
    name: player.displayName,
    firstName: name.firstName,
    lastName: name.lastName,
    portraitId: player.playerId,
    portrait: player.portrait,
    positionLabel,
    overall,
    age: player.age,
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    potential: player.potentialOverall,
  }}
  {teamAbbreviation}
  kicker="Roster viewer"
  roleLabel={starter ? 'Starter' : 'Reserve'}
  roleStarter={starter}
  {badges}
  {statusCells}
  {production}
  {cycleLabel}
  {onCycle}
>
  {#snippet meta()}
    <span><b>{player.contract.yearsRemaining}</b> yr left</span>
    <span><b>{player.trajectory}</b> trajectory</span>
    {#if peak !== overall}
      <span><b>{peak}</b> peak</span>
    {/if}
    <span><b>{player.durability.rating}</b> durability</span>
    <span><b>{player.stamina.rating}</b> stamina</span>
    {#if flavor?.roleTell != null}
      <span>{flavor.roleTell}</span>
    {/if}
    {#if flavor?.developmentTell != null}
      <span>{flavor.developmentTell}</span>
    {/if}
    {#if flavor?.contractTell != null}
      <span>{flavor.contractTell}</span>
    {/if}
    <Badge tone={patienceTone}>
      {patienceValue === null ? 'No patience read' : `Patience ${patienceValue}`}
    </Badge>
  {/snippet}

  {#snippet actions()}
    <Button
      tone="primary"
      size="sm"
      class="hs-spot-action hs-spot-action-profile"
      onclick={onOpenProfile}
    >
      <IdCard size={15} aria-hidden="true" /> Full profile
    </Button>
    <Button
      tone="secondary"
      size="sm"
      class="hs-spot-action hs-spot-action-shop"
      disabled={!canShop}
      title={shopLockReason ?? `Shop ${player.displayName} in Trade Room`}
      aria-label={canShop
        ? `Shop ${player.displayName} in Trade Room`
        : `Shop ${player.displayName} disabled: ${shopLockReason ?? 'shopping unavailable'}`}
      onclick={onShop}
    >
      <ArrowLeftRight size={15} aria-hidden="true" /> Shop player
    </Button>
  {/snippet}

  {#snippet footer()}
    <div class="hs-spot-contract">
      <div class="hs-spot-head">
        <div class="min-w-0">
          <p class="hs-spot-kicker">Contract</p>
          <h4 class="hs-spot-title">Deal &amp; rights</h4>
        </div>
        <span class="hs-spot-meta">
          {player.contract.yearsRemaining} yr left · {salaryLabel}
        </span>
      </div>
      <dl class="hs-spot-facts">
        {#each contractFacts as fact (fact.label)}
          <div>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        {/each}
      </dl>
      {#if salarySchedule.length > 0}
        <div class="hs-spot-schedule">
          <span class="hs-spot-schedule-label">Salary by year</span>
          {#each salarySchedule as chip (chip.label)}
            <span class="hs-spot-chip" data-current={chip.current ? 'true' : undefined}>
              <span class="hs-spot-chip-year">{chip.label}</span>
              {chip.value}
            </span>
          {/each}
          {#if player.contract.annualRaisePercent !== undefined && player.contract.annualRaisePercent > 0}
            <span class="hs-spot-chip" data-raise="true">
              +{player.contract.annualRaisePercent}%/yr raises
            </span>
          {/if}
        </div>
      {/if}
    </div>
  {/snippet}
</PlayerSpotlight>

<style>
  .hs-spot-contract {
    display: grid;
    align-content: start;
    gap: 0.6rem;
    min-width: 0;
  }
  .hs-spot-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.4rem 0.85rem;
  }
  .hs-spot-kicker {
    margin: 0;
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: var(--ui-text-label, 0.75rem);
    font-weight: 600;
    line-height: 1.3;
  }
  .hs-spot-title {
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }
  .hs-spot-meta {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-spot-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(7.5rem, 1fr));
    gap: 0.4rem;
    margin: 0;
  }
  .hs-spot-facts > div {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
    padding: 0.42rem 0.58rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.26rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 50%, transparent);
  }
  .hs-spot-facts dt {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }
  .hs-spot-facts dd {
    margin: 0;
    overflow: hidden;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1rem;
    font-weight: 800;
    line-height: 1.1;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-spot-schedule {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }
  .hs-spot-schedule-label {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }
  .hs-spot-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
    padding: 0.12rem 0.5rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 999px;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 55%, transparent);
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.6875rem;
    font-weight: 700;
    white-space: nowrap;
  }
  .hs-spot-chip[data-current='true'] {
    border-color: var(--ui-accent);
    color: var(--ui-ink, #f3f1eb);
  }
  .hs-spot-chip[data-raise='true'] {
    border-style: dashed;
    color: var(--ui-accent-text, var(--ui-accent));
  }
  .hs-spot-chip-year {
    color: var(--ui-dim, #818a9a);
    font-size: 0.5625rem;
    font-weight: 700;
  }
  @media (min-width: 1024px) {
    .hs-spot-title {
      font-size: 1.344rem;
    }
    .hs-spot-facts dd {
      font-size: 1.12rem;
    }
    .hs-spot-meta {
      font-size: 0.7rem;
    }
  }
  .hs-spot-action {
    min-height: 2.6rem;
    padding-inline: 1.05rem;
    border-radius: 0.45rem;
    font-size: 0.82rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    transition:
      transform 160ms ease,
      background-color 160ms ease,
      border-color 160ms ease,
      box-shadow 160ms ease,
      color 160ms ease,
      filter 160ms ease;
  }
  .hs-spot-action:hover:not(:disabled) {
    transform: translateY(-1px);
  }
  .hs-spot-action:active:not(:disabled) {
    transform: translateY(0);
  }
  .hs-spot-action:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  .hs-spot-action-profile {
    box-shadow: 0 10px 22px -12px rgb(0 0 0 / 0.55);
  }
  .hs-spot-action-profile:hover:not(:disabled) {
    filter: brightness(1.07);
    box-shadow: 0 14px 26px -12px rgb(0 0 0 / 0.6);
  }
  .hs-spot-action-shop {
    border-color: var(--hs-line-strong);
    background: color-mix(in oklab, var(--hs-surface-2) 72%, transparent);
  }
  .hs-spot-action-shop:hover:not(:disabled) {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 14%, var(--hs-surface-2));
    color: var(--hs-ink);
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-spot-action {
      transition: none;
    }
    .hs-spot-action:hover:not(:disabled) {
      transform: none;
    }
  }
  @media (max-width: 440px) {
    .hs-spot-facts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
