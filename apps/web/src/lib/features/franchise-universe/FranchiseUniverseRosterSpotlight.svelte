<script lang="ts">
  import type { UniversePlayer } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, IdCard, SlidersHorizontal, Star } from '@lucide/svelte';
  import { useUniverseController } from './universe-context.js';
  import PlayerSpotlight from '#lib/components/basketball/PlayerSpotlight.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import type { SpotlightBadge, SpotlightProduction, SpotlightStatusCell } from '#lib/ui/player-view.js';
  import { formatMillions } from '#lib/format.js';
  import type { PlayerPerGame } from './universe-league.ts';
  import { playerProfileProductionOf, playerProfileTagsOf } from './universe-player-profile.ts';
  import { optionTypeLabel, appearanceWithTeamJersey } from './universe-presentation.js';
  import { playerNameParts, rosterSlotLabelOf } from './universe-roster-presenter.js';
  import type { UniversePlayerFlavor } from './universe-flavor.js';

  const controller = useUniverseController();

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
    player: UniversePlayer;
    flavor?: UniversePlayerFlavor | null;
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

  const watched = $derived(controller.isWatchedPlayer(player.playerId));
  const overall = $derived(Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating))));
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
      { label: 'No-trade clause', value: contract.noTradeClause === true ? 'Yes' : 'No' },
      { label: 'Drafted', value: player.draftYear !== null ? String(player.draftYear) : '—' },
      { label: 'Signed', value: contract.signedSeasonKey ?? '—' },
    ];
  });
  const salarySchedule = $derived.by(() => {
    const schedule = player.contract.salaryScheduleDollars;
    if (schedule === undefined || schedule.length === 0) return [];
    const signed = player.contract.signedSeasonKey;
    const startYear = signed !== undefined ? Number(signed.slice(0, 4)) : null;
    return schedule.map((dollars, index) => ({
      label:
        startYear !== null && Number.isFinite(startYear) ? String((startYear + index) % 100).padStart(2, '0') : `Yr ${String(index + 1)}`,
      value: moneyOf(dollars),
      current: index === 0,
    }));
  });

  const badges = $derived.by((): SpotlightBadge[] => {
    const list: SpotlightBadge[] = [{ label: positionLabel, tone: 'neutral' }];
    if (flavor !== null) {
      list.push({ label: flavor.archetype, tone: 'primary' });
      if (flavor.topTrait !== null) list.push({ label: flavor.topTrait, tone: 'positive' });
      if (flavor.chips[2] !== undefined) list.push({ label: flavor.chips[2].label, tone: 'negative' });
    }
    if (injured) {
      list.push({ label: injurySeverity === 'season-ending' ? 'Season-ending' : `Out ${injuryGamesRemaining}G`, tone: 'negative' });
    }
    const slot = rosterSlotLabelOf(player);
    if (slot === 'Two-Way') {
      list.push({ label: 'Two-Way', tone: 'accent' });
    } else if (slot === '10-Day') {
      list.push({
        label: player.tenDayExpiresAtSlot != null ? `10-Day · expires after G${player.tenDayExpiresAtSlot}` : '10-Day',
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
    patienceValue === null ? 'neutral' : patienceValue >= 65 ? 'positive' : patienceValue >= 45 ? 'accent' : 'negative',
  );

  const statusCells = $derived.by((): SpotlightStatusCell[] => [
    { label: 'Planned role', value: starter ? 'Starter' : 'Reserve' },
    { label: 'Projected', value: String(projectedMinutes), unit: 'MIN' },
    { label: 'Salary', value: salaryLabel },
    { label: 'Patience', value: String(patienceValue ?? player.starPatience), dotColor: patienceColor },
  ]);

  const production = $derived.by((): SpotlightProduction => {
    const info = playerProfileProductionOf(perGame);
    if (info === null) {
      return {
        meta: 'No games played',
        headline: [],
        sectionTitle: 'Season averages',
        emptyTitle: 'No games played yet',
        emptyCopy: `Season averages appear after tip-off. Projected for ${projectedMinutes} minutes per game.`,
      };
    }
    return {
      meta: `${info.gamesPlayed} GP · ${info.starts} GS`,
      headline: info.headline,
      secondary: info.secondary,
      splits: info.shooting,
      sectionTitle: 'Season averages',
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
    appearance: appearanceWithTeamJersey(player),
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
    {#if flavor?.arcTell != null}
      <span>{flavor.arcTell}</span>
    {/if}
    {#if flavor?.potentialTell != null}
      <span>{flavor.potentialTell}</span>
    {/if}
    {#if flavor?.ironManTell != null}
      <span>{flavor.ironManTell}</span>
    {/if}
    {#if flavor?.freeThrowTell != null}
      <span>{flavor.freeThrowTell}</span>
    {/if}
    {#if flavor?.deepBallTell != null}
      <span>{flavor.deepBallTell}</span>
    {/if}
    {#if flavor?.injuryStintTell != null}
      <span>{flavor.injuryStintTell}</span>
    {/if}
    {#if flavor?.contractTell != null}
      <span>{flavor.contractTell}</span>
    {/if}
    <Badge tone={patienceTone}>
      {patienceValue === null ? 'No patience read' : `Patience ${patienceValue}`}
    </Badge>
  {/snippet}

  {#snippet actions()}
    <Button tone="primary" size="sm" onclick={onOpenProfile}>
      <IdCard size={15} aria-hidden="true" /> Full profile
    </Button>
    <Button
      tone="secondary"
      size="sm"
      disabled={!canShop}
      title={shopLockReason ?? `Shop ${player.displayName} in Trade Room`}
      aria-label={canShop
        ? `Shop ${player.displayName} in Trade Room`
        : `Shop ${player.displayName} disabled: ${shopLockReason ?? 'shopping unavailable'}`}
      onclick={onShop}
    >
      <ArrowLeftRight size={15} aria-hidden="true" /> Shop player
    </Button>
    <Button
      tone="secondary"
      size="sm"
      aria-pressed={watched}
      title={watched ? `Stop watching ${player.displayName}` : `Watch ${player.displayName} — sim pauses can flag his rumor buzz`}
      onclick={() => controller.toggleWatchedPlayer(player.playerId)}
    >
      <Star size={15} aria-hidden="true" fill={watched ? 'currentColor' : 'none'} />
      {watched ? 'Watching' : 'Watch'}
    </Button>
    <Button
      tone="secondary"
      size="sm"
      title="Open Coaching to adjust minutes or set the development focus"
      onclick={() => controller.setTab('coaching')}
    >
      <SlidersHorizontal size={15} aria-hidden="true" /> Adjust minutes
    </Button>
  {/snippet}

  {#snippet footer()}
    <div class="hs-spot-contract">
      <div class="hs-spot-head">
        <div class="min-w-0">
          <p class="hs-spot-kicker m-0 font-semibold">Contract</p>
          <h4 class="hs-spot-title m-0 font-extrabold leading-none uppercase">Deal &amp; rights</h4>
        </div>
        <span class="hs-spot-meta hs-type-micro font-bold uppercase">
          {player.contract.yearsRemaining} yr left · {salaryLabel}
        </span>
      </div>
      <StatGrid class="hs-spot-facts" columns={3} mobile={2} gap="sm">
        {#each contractFacts as fact (fact.label)}
          <StatTile label={fact.label} value={fact.value} size="sm" variant="compact" />
        {/each}
      </StatGrid>
      {#if salarySchedule.length > 0}
        <div class="hs-spot-schedule">
          <span class="hs-spot-schedule-label font-bold uppercase">Salary by year</span>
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
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: var(--ui-text-label, 0.75rem);
    line-height: 1.3;
  }
  .hs-spot-title {
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.2rem;
  }
  .hs-spot-meta {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    letter-spacing: 0.05em;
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
    letter-spacing: 0.07em;
  }
  .hs-spot-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.3rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.6875rem;
    font-weight: 700;
    white-space: nowrap;
  }
  .hs-spot-chip[data-current='true'] {
    color: var(--ui-ink, #f3f1eb);
    font-weight: 800;
  }
  .hs-spot-chip[data-raise='true'] {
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
  @media (max-width: 440px) {
    .hs-spot-facts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
