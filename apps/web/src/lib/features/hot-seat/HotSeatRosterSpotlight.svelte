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
  import type { PlayerPerGame } from './hot-seat-league.ts';
  import { playerProfileProductionOf, playerProfileTagsOf } from './hot-seat-player-profile.ts';
  import { playerNameParts, rosterSlotLabelOf } from './hot-seat-roster-presenter.js';

  let {
    player,
    teamAbbreviation,
    starter,
    projectedMinutes,
    injured,
    injuryGamesRemaining,
    injurySeverity = null,
    developmentFocus = false,
    patienceValue,
    salaryLabel,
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
    teamAbbreviation: string;
    starter: boolean;
    projectedMinutes: number;
    injured: boolean;
    injuryGamesRemaining: number;
    injurySeverity?: 'day-to-day' | 'short-term' | 'long-term' | 'season-ending' | null;
    developmentFocus?: boolean;
    patienceValue: number | null;
    salaryLabel: string;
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

  const badges = $derived.by((): SpotlightBadge[] => {
    const list: SpotlightBadge[] = [{ label: positionLabel, tone: 'neutral' }];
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
    <Badge tone={patienceTone}>
      {patienceValue === null ? 'No patience read' : `Patience ${patienceValue}`}
    </Badge>
  {/snippet}

  {#snippet actions()}
    <Button tone="secondary" size="sm" onclick={onOpenProfile}>
      <IdCard size={14} aria-hidden="true" /> Full profile
    </Button>
    <Button
      tone="ghost"
      size="sm"
      disabled={!canShop}
      title={shopLockReason ?? `Shop ${player.displayName} in Trade Room`}
      aria-label={canShop
        ? `Shop ${player.displayName} in Trade Room`
        : `Shop ${player.displayName} disabled: ${shopLockReason ?? 'shopping unavailable'}`}
      onclick={onShop}
    >
      <ArrowLeftRight size={14} aria-hidden="true" /> Shop player
    </Button>
  {/snippet}
</PlayerSpotlight>
