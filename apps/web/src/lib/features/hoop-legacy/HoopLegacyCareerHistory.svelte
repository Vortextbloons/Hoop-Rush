<script lang="ts">
  import { CalendarDays, Crown, History } from '@lucide/svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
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

{#snippet teamMark(team: HoopLegacyTeamView, className: string)}
  {#if manifest && team.teamExternalId && !team.neutral}
    <TeamLogo
      {manifest}
      franchiseId={team.id}
      teamExternalId={team.teamExternalId}
      logoCandidates={[...(team.logoCandidates ?? [])]}
      {className}
      eager
    />
  {:else}
    <span class="hl-ledger-fallback" aria-hidden="true">{team.abbreviation}</span>
  {/if}
{/snippet}

<Panel as="section" padding="lg" class="hl-ledger" aria-label="Career history">
  <div class="hl-ledger-head">
    <div>
      <p class="hl-kicker">History</p>
      <h2 class="hl-ledger-title">{history.headline}</h2>
      <p class="hl-ledger-copy">{history.description}</p>
    </div>
    <div class="hl-ledger-badges">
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
    <section class="hl-ledger-section" aria-label="Career seasons">
      <SectionHeading
        eyebrow="Career seasons"
        title="Season by season"
        level={3}
        size="sm"
        description="The team, age, overall, and production from each saved season edition."
      />
      <div class="hl-ledger-scroll">
        <table class="hl-ledger-table">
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
                  <span class="hl-ledger-season">
                    {season.seasonLabel}
                    {#if season.isChampion}
                      <span class="hl-ledger-crown">
                        <Crown size={13} aria-hidden="true" />
                        <span class="sr-only">Champion</span>
                      </span>
                    {/if}
                  </span>
                </th>
                <td>
                  <span class="hl-ledger-team">
                    {@render teamMark(season.team, 'hl-ledger-mark')}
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
                  <span class="hl-ledger-champion">
                    {@render teamMark(season.champion, 'hl-ledger-mark-small')}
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
    <p class="hl-ledger-empty">
      No completed seasons yet. Finish a season and advance the offseason to start the ledger.
    </p>
  {/if}

  {#if history.champions.length > 0}
    <section class="hl-ledger-section" aria-label="League champions">
      <SectionHeading
        eyebrow="Record book"
        title="League champions"
        level={3}
        size="sm"
        description="Every completed season in this universe, including seasons after the playing career."
      />
      <ol class="hl-champion-list">
        {#each history.champions as champion (champion.seasonKey)}
          <li>
            <span class="hl-champion-season">{champion.seasonKey}</span>
            <span class="hl-champion-team">
              {@render teamMark(champion.champion, 'hl-ledger-mark')}
              <span>
                <strong>{champion.champion.label}</strong>
                <span>def. {champion.runnerUp.label}</span>
              </span>
            </span>
            <span class="hl-champion-date">{champion.completedLabel}</span>
          </li>
        {/each}
      </ol>
    </section>
  {/if}

  {#if history.champions.length > 0}
    <section class="hl-ledger-section" aria-label="Season results">
      <SectionHeading
        eyebrow="Season results"
        title="Open a saved season"
        level={3}
        size="sm"
        description="Read the champion and the latest saved games from any completed season."
      />
      <label class="hl-ledger-field">
        <span>Season</span>
        <select
          class="hl-ledger-select"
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
        <p class="hl-ledger-loading" role="status">Reading the season games…</p>
      {:else if history.selectedSeason !== null}
        <article
          class="hl-ledger-detail"
          aria-label={`${history.selectedSeason.seasonKey} results`}
        >
          <div class="hl-ledger-detail-head">
            <span class="hl-ledger-detail-icon" aria-hidden="true"><Crown size={18} /></span>
            <div>
              <h4>{history.selectedSeason.headline}</h4>
              <p>{history.selectedSeason.description}</p>
            </div>
            <Badge tone="neutral">{history.selectedSeason.completedLabel}</Badge>
          </div>
          {#if history.selectedSeason.games.length > 0}
            <ul class="hl-result-list">
              {#each history.selectedSeason.games as game (game.id)}
                <li data-won={game.won} data-forfeit={game.isForfeit}>
                  <span class="hl-result-game"
                    ><CalendarDays size={14} aria-hidden="true" />{game.label}</span
                  >
                  <span class="hl-result-teams">
                    <span class="hl-result-team"
                      >{@render teamMark(game.away, 'hl-ledger-mark-small')}
                      {game.away.abbreviation}</span
                    >
                    <strong>{game.awayPoints}–{game.homePoints}</strong>
                    <span class="hl-result-team"
                      >{@render teamMark(game.home, 'hl-ledger-mark-small')}
                      {game.home.abbreviation}</span
                    >
                  </span>
                  <span class="hl-result-label">{gameResultLabel(game)}</span>
                  {#if game.forfeitLabel !== null}
                    <span class="hl-result-note">{game.forfeitLabel}</span>
                  {/if}
                </li>
              {/each}
            </ul>
          {:else}
            <p class="hl-ledger-empty">No saved game results are available for this season.</p>
          {/if}
        </article>
      {:else if history.selectedSeasonKey === null}
        <p class="hl-ledger-empty">
          <History size={16} aria-hidden="true" /> Choose a season to read its champion and latest saved
          games.
        </p>
      {/if}
    </section>
  {/if}
</Panel>

<style>
  :global(.hl-ledger) {
    border-color: #2b4560;
    background:
      linear-gradient(160deg, color-mix(in srgb, var(--hl-blue) 7%, transparent), transparent 46%),
      var(--hl-panel);
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-sans);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-ledger-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding-bottom: 0.9rem;
    border-bottom: 1px solid var(--hl-line);
  }

  .hl-ledger-title {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(1.6rem, 3.2vw, 2.2rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.98;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-ledger-copy {
    max-width: 58rem;
    margin: 0.45rem 0 0;
    color: var(--hl-muted);
    font-size: 0.82rem;
    line-height: 1.55;
  }

  .hl-ledger-section {
    margin-top: 1rem;
    padding-top: 1rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-ledger-scroll {
    margin-top: 0.6rem;
    overflow-x: auto;
    scrollbar-width: thin;
  }

  .hl-ledger-table {
    width: 100%;
    border-collapse: collapse;
    color: var(--hl-paper);
    font-size: 0.74rem;
    font-variant-numeric: tabular-nums;
  }

  .hl-ledger-table th,
  .hl-ledger-table td {
    padding: 0.45rem 0.5rem;
    border-bottom: 1px solid var(--hl-line);
    text-align: right;
    white-space: nowrap;
  }

  .hl-ledger-table th:first-child,
  .hl-ledger-table th:nth-child(2),
  .hl-ledger-table td:nth-child(2) {
    text-align: left;
  }

  .hl-ledger-table thead th {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-ledger-table tbody tr[data-champion='true'] {
    background: color-mix(in srgb, var(--hl-gold) 8%, transparent);
  }

  .hl-ledger-team,
  .hl-ledger-champion,
  .hl-champion-team,
  .hl-result-team,
  .hl-ledger-empty {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .hl-ledger-fallback {
    display: inline-grid;
    min-width: 1.3rem;
    height: 1.3rem;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.25rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 700;
  }

  :global(.hl-ledger-mark) {
    width: 1.5rem;
    height: 1.5rem;
  }

  :global(.hl-ledger-mark-small) {
    width: 1rem;
    height: 1rem;
  }

  .hl-champion-list {
    display: grid;
    gap: 0.4rem;
    margin: 0.6rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hl-champion-list li {
    display: grid;
    grid-template-columns: 5.5rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.6rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
  }

  .hl-champion-season,
  .hl-champion-date {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
  }

  .hl-champion-team {
    min-width: 0;
  }

  .hl-champion-team > span:last-child {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }

  .hl-champion-team strong {
    color: var(--hl-paper);
    font-size: 0.78rem;
    overflow-wrap: anywhere;
  }

  .hl-champion-team span span {
    color: var(--hl-muted);
    font-size: 0.68rem;
  }

  .hl-ledger-field {
    display: grid;
    gap: 0.3rem;
    max-width: 22rem;
    margin-top: 0.6rem;
    color: var(--hl-paper);
    font-size: 0.76rem;
    font-weight: 700;
  }

  .hl-ledger-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .hl-ledger-season {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    white-space: nowrap;
  }

  .hl-ledger-crown {
    display: inline-grid;
    color: var(--hl-gold);
  }

  .hl-ledger-select {
    width: 100%;
    min-height: 2.75rem;
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.55rem;
    color: var(--hl-paper);
    background: var(--hl-panel-raised);
    font: inherit;
  }

  .hl-ledger-select:focus-visible {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-ledger-loading,
  .hl-ledger-empty {
    margin: 0.65rem 0 0;
    color: var(--hl-muted);
    font-size: 0.74rem;
    line-height: 1.5;
  }

  .hl-ledger-detail {
    margin-top: 0.7rem;
    padding: 0.8rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
  }

  .hl-ledger-detail-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 0.55rem;
  }

  .hl-ledger-detail-icon {
    display: grid;
    width: 2rem;
    height: 2rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 50%, var(--hl-line));
    border-radius: 0.45rem;
    color: var(--hl-gold);
  }

  .hl-ledger-detail-head h4 {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  .hl-ledger-detail-head p {
    margin: 0.2rem 0 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-result-list {
    display: grid;
    gap: 0.3rem;
    margin: 0.65rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hl-result-list li {
    display: grid;
    grid-template-columns: 5.5rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.5rem;
    padding-top: 0.35rem;
    border-top: 1px solid var(--hl-line);
    font-size: 0.72rem;
  }

  .hl-result-list li:first-child {
    padding-top: 0;
    border-top: 0;
  }

  .hl-result-list li[data-won='true'] .hl-result-label {
    color: var(--hl-positive);
  }

  .hl-result-list li[data-won='false'] .hl-result-label {
    color: var(--hl-negative);
  }

  .hl-result-list li[data-forfeit='true'] .hl-result-label {
    color: var(--hl-gold);
  }

  .hl-result-game {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
  }

  .hl-result-teams {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    color: var(--hl-paper);
  }

  .hl-result-teams strong {
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 800;
    white-space: nowrap;
  }

  .hl-result-label {
    justify-self: end;
    font-weight: 700;
  }

  .hl-result-note {
    grid-column: 1 / -1;
    color: var(--hl-muted);
    font-size: 0.66rem;
    line-height: 1.4;
  }

  @media (max-width: 640px) {
    .hl-champion-list li,
    .hl-result-list li {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .hl-champion-date,
    .hl-result-game {
      grid-column: 1 / -1;
    }

    .hl-result-list li {
      grid-template-columns: minmax(0, 1fr) auto;
    }
  }
</style>
