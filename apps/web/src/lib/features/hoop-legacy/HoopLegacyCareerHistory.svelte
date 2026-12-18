<script lang="ts">
  import { CalendarDays, Crown, History } from '@lucide/svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import HoopLegacyTeamMark from './HoopLegacyTeamMark.svelte';
  import type {
    HoopLegacyCareerHistoryView,
    HoopLegacyHistoryGameView,
    HoopLegacyTeamView,
  } from './hoop-legacy-view.js';

  let {
    history,
    manifest,
    onSelectSeason,
  }: {
    history: HoopLegacyCareerHistoryView;
    manifest: HoopRushManifest | null;
    onSelectSeason: (seasonKey: string | null) => void;
  } = $props();

  function gameResultLabel(game: HoopLegacyHistoryGameView): string {
    if (game.isForfeit) return 'Forfeit';
    if (game.won === null) return 'Saved';
    return game.won ? 'Win' : 'Loss';
  }

  const titleCount = $derived(history.seasons.filter((season) => season.isChampion).length);

  function selectSeasonOf(event: Event): string | null {
    const value = (event.currentTarget as HTMLSelectElement).value;
    return value === '' ? null : value;
  }
</script>

{#snippet teamMark(team: HoopLegacyTeamView, size = 'h-6 w-6')}
  <HoopLegacyTeamMark {team} {manifest} className={size} variant="history" />
{/snippet}

<Panel as="section" padding="lg" aria-label="Career history">
  <div class="hl-head gap-3">
    <div>
      <p class="hl-kick hl-kick--sans">History</p>
      <h2 class="hl-title hl-title--sm">{history.headline}</h2>
      <p class="hl-copy">{history.description}</p>
    </div>
    <div class="flex flex-wrap gap-2">
      <Badge tone="accent">{history.careerTotalsLabel}</Badge>
      {#if titleCount > 0}
        <Badge tone="accent"><Crown size={13} aria-hidden="true" /> {titleCount}× champion</Badge>
      {/if}
    </div>
  </div>

  {#if history.error !== null}
    <Alert tone="danger" title="History could not be read">
      {history.error.message}
    </Alert>
  {/if}

  {#if history.seasons.length > 0}
    <section class="mt-6" aria-label="Career seasons">
      <SectionHeading
        eyebrow="Career seasons"
        title="Season by season"
        level={3}
        size="sm"
        description="The team, age, overall, and production from each saved season edition."
      />
      <div class="hl-scroll mt-3">
        <table class="hl-table">
          <caption class="sr-only">Career season history</caption>
          <thead>
            <tr>
              <th scope="col">Season</th>
              <th scope="col">Team</th>
              <th scope="col">Age</th>
              <th scope="col">OVR</th>
              <th scope="col">G</th>
              <th scope="col">MPG</th>
              <th scope="col">PPG</th>
              <th scope="col">RPG</th>
              <th scope="col">APG</th>
              <th scope="col">SPG</th>
              <th scope="col">BPG</th>
              <th scope="col">Champion</th>
            </tr>
          </thead>
          <tbody>
            {#each history.seasons as season (season.seasonKey)}
              <tr data-champion={season.isChampion}>
                <th scope="row">
                  <span class="inline-flex items-center gap-1.5">
                    {season.seasonLabel}
                    {#if season.isChampion}
                      <span class="text-[var(--hl-gold)]">
                        <Crown size={13} aria-hidden="true" />
                        <span class="sr-only">Champion</span>
                      </span>
                    {/if}
                  </span>
                </th>
                <td>
                  <span class="inline-flex items-center gap-1.5">
                    {@render teamMark(season.team)}
                    <span>{season.team.label}</span>
                  </span>
                </td>
                <td>{season.age}</td>
                <td>{season.overall}</td>
                <td>{season.regularSeason.gamesPlayed}</td>
                <td>{season.regularSeason.minutesPerGame}</td>
                <td>{season.regularSeason.pointsPerGame}</td>
                <td>{season.regularSeason.reboundsPerGame}</td>
                <td>{season.regularSeason.assistsPerGame}</td>
                <td>{season.regularSeason.stealsPerGame}</td>
                <td>{season.regularSeason.blocksPerGame}</td>
                <td>
                  <span class="inline-flex items-center gap-1.5">
                    {@render teamMark(season.champion, 'h-5 w-5')}
                    <span>{season.champion.abbreviation}</span>
                  </span>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {:else}
    <p class="hl-note">
      No completed seasons yet. Finish a season and advance the offseason to start the ledger.
    </p>
  {/if}

  {#if history.champions.length > 0}
    <section class="mt-6" aria-label="League champions">
      <SectionHeading
        eyebrow="Record book"
        title="League champions"
        level={3}
        size="sm"
        description="Every completed season in this universe, including seasons after the playing career."
      />
      <ol class="hl-list mt-3">
        {#each history.champions as champion (champion.seasonKey)}
          <li class="hl-row">
            <span class="w-20 shrink-0 font-mono text-sm font-bold">{champion.seasonKey}</span>
            <span class="flex min-w-0 flex-1 items-center gap-2">
              {@render teamMark(champion.champion)}
              <span class="grid min-w-0">
                <strong class="truncate">{champion.champion.label}</strong>
                <span class="hl-muted text-sm">def. {champion.runnerUp.label}</span>
              </span>
            </span>
            <span class="hl-muted text-sm">{champion.completedLabel}</span>
          </li>
        {/each}
      </ol>
    </section>
  {/if}

  {#if history.champions.length > 0}
    <section class="mt-6" aria-label="Season results">
      <SectionHeading
        eyebrow="Season results"
        title="Open a saved season"
        level={3}
        size="sm"
        description="Read the champion and the latest saved games from any completed season."
      />
      <label class="hl-field mt-3 max-w-xs">
        <span class="hl-field-label">Season</span>
        <select
          class="hl-select"
          value={history.selectedSeasonKey ?? ''}
          disabled={history.busy}
          onchange={(event) => onSelectSeason(selectSeasonOf(event))}
        >
          <option value="">Choose a season</option>
          {#each history.champions as champion (champion.seasonKey)}
            <option value={champion.seasonKey}>{champion.seasonKey}</option>
          {/each}
        </select>
      </label>

      {#if history.busy}
        <p class="hl-note" role="status">Reading the season games…</p>
      {:else if history.selectedSeason !== null}
        <article class="hl-card mt-4" aria-label={`${history.selectedSeason.seasonKey} results`}>
          <div class="hl-head gap-2">
            <span class="flex items-center gap-2.5">
              <span class="text-[var(--hl-gold)]" aria-hidden="true"><Crown size={18} /></span>
              <span>
                <h4 class="font-display text-lg font-extrabold uppercase">
                  {history.selectedSeason.headline}
                </h4>
                <p class="hl-muted text-sm">{history.selectedSeason.description}</p>
              </span>
            </span>
            <Badge tone="neutral">{history.selectedSeason.completedLabel}</Badge>
          </div>
          {#if history.selectedSeason.games.length > 0}
            <ul class="hl-list mt-3">
              {#each history.selectedSeason.games as game (game.id)}
                <li class="hl-row" data-won={game.won} data-forfeit={game.isForfeit}>
                  <span class="flex items-center gap-1.5 text-sm font-semibold">
                    <CalendarDays size={14} aria-hidden="true" />{game.label}
                  </span>
                  <span class="flex items-center gap-2">
                    <span class="inline-flex items-center gap-1.5">
                      {@render teamMark(game.away, 'h-5 w-5')}
                      {game.away.abbreviation}
                    </span>
                    <strong>{game.awayPoints}–{game.homePoints}</strong>
                    <span class="inline-flex items-center gap-1.5">
                      {@render teamMark(game.home, 'h-5 w-5')}
                      {game.home.abbreviation}
                    </span>
                  </span>
                  <span class="hl-muted text-sm font-bold">{gameResultLabel(game)}</span>
                  {#if game.forfeitLabel !== null}
                    <span class="hl-muted text-sm">{game.forfeitLabel}</span>
                  {/if}
                </li>
              {/each}
            </ul>
          {:else}
            <p class="hl-note">No saved game results are available for this season.</p>
          {/if}
        </article>
      {:else if history.selectedSeasonKey === null}
        <p class="hl-note">
          <History size={16} aria-hidden="true" class="mr-1 inline" /> Choose a season to read its champion
          and latest saved games.
        </p>
      {/if}
    </section>
  {/if}
</Panel>
