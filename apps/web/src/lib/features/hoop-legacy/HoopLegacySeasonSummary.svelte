<script lang="ts">
  import { Award, Crown } from '@lucide/svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type {
    HoopLegacyAwardView,
    HoopLegacyPlayerRecapView,
    HoopLegacySeasonSummaryView,
    HoopLegacySplitStatsView,
    HoopLegacyStandingRowView,
    HoopLegacyTeamView,
  } from './hoop-legacy-view.js';

  let {
    summary,
    manifest,
  }: {
    summary: HoopLegacySeasonSummaryView;
    manifest: HoopRushManifest | null;
  } = $props();

  const splitRows = $derived.by(() => {
    const player = summary.playerRecap;
    if (player === null) return [];
    return [
      { label: 'Regular season', stats: player.regularSeason },
      { label: 'Playoffs', stats: player.playoffs },
    ];
  });

  function awardFace(award: HoopLegacyAwardView): 'portrait' | 'headshot' | 'initials' {
    if (award.portrait?.id) return 'portrait';
    if (award.playerExternalId !== undefined) return 'headshot';
    return 'initials';
  }

  function initialsOf(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0] ?? '')
      .join('')
      .toUpperCase();
  }
</script>

{#snippet teamMark(team: HoopLegacyTeamView, size: string)}
  {#if manifest && team.teamExternalId && !team.neutral}
    <TeamLogo
      {manifest}
      franchiseId={team.id}
      teamExternalId={team.teamExternalId}
      logoCandidates={[...(team.logoCandidates ?? [])]}
      className={size}
      eager
    />
  {:else}
    <span class="hl-summary-mark" aria-hidden="true">{team.abbreviation}</span>
  {/if}
{/snippet}

{#snippet standingsTable(rows: readonly HoopLegacyStandingRowView[], conference: string)}
  <div class="hl-standings-block">
    <h4>{conference}</h4>
    <div class="hl-standings-scroll">
      <table class="hl-standings">
        <caption class="sr-only">{conference} standings</caption>
        <thead>
          <tr>
            <th scope="col">Seed</th>
            <th scope="col">Team</th>
            <th scope="col">W</th>
            <th scope="col">L</th>
            <th scope="col">Diff</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.team.id)}
            <tr data-user={row.isUserTeam} data-qualified={row.qualified}>
              <td>{row.seedLabel}</td>
              <th scope="row">
                <span class="hl-standing-team">
                  {@render teamMark(row.team, 'hl-standing-mark')}
                  <span>{row.team.label}</span>
                  {#if row.qualified}<span class="hl-standing-qualified">Playoffs</span>{/if}
                </span>
              </th>
              <td>{row.wins}</td>
              <td>{row.losses}</td>
              <td>{row.pointDifferentialLabel}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
{/snippet}

{#snippet statsTable(row: { label: string; stats: HoopLegacySplitStatsView })}
  <tr>
    <th scope="row">{row.label}</th>
    <td>{row.stats.gamesPlayed}</td>
    <td>{row.stats.minutesPerGame}</td>
    <td>{row.stats.pointsPerGame}</td>
    <td>{row.stats.reboundsPerGame}</td>
    <td>{row.stats.assistsPerGame}</td>
    <td>{row.stats.stealsPerGame}</td>
    <td>{row.stats.blocksPerGame}</td>
    <td>{row.stats.fieldGoalPct}</td>
    <td>{row.stats.threePointPct}</td>
    <td>{row.stats.freeThrowPct}</td>
  </tr>
{/snippet}

<Panel as="section" padding="lg" class="hl-summary" aria-label="Season summary">
  <div class="hl-summary-hero">
    <div class="hl-summary-crown" data-user={summary.championIsUser}>
      <Crown size={28} aria-hidden="true" />
      <div>
        <p class="hl-kicker">Champion</p>
        <p class="hl-summary-champion">
          {@render teamMark(summary.champion, 'hl-summary-champion-mark')}
          <span>{summary.champion.label}</span>
        </p>
        <p class="hl-summary-runner">
          def. {@render teamMark(summary.runnerUp, 'hl-summary-runner-mark')}
          <span>{summary.runnerUp.label}</span>
        </p>
      </div>
    </div>
    <div class="hl-summary-meta">
      <Badge tone="accent">{summary.completedLabel}</Badge>
      {#if summary.teamRecord !== null}
        <Badge
          tone={summary.teamRecord.outcomeTone === 'champion'
            ? 'positive'
            : summary.teamRecord.outcomeTone === 'missed'
              ? 'neutral'
              : 'primary'}
        >
          {summary.teamRecord.outcomeLabel}
        </Badge>
      {/if}
    </div>
  </div>
  <p class="hl-summary-description">{summary.description}</p>

  <div class="hl-summary-grid">
    {#if summary.teamRecord !== null}
      <article class="hl-summary-card" aria-label="Your team record">
        <p class="hl-kicker">Your team</p>
        <div class="hl-summary-team-row">
          {@render teamMark(summary.teamRecord.team, 'hl-summary-team-mark')}
          <div>
            <h3>{summary.teamRecord.team.label}</h3>
            <p>{summary.teamRecord.seedLabel}</p>
          </div>
          <strong>{summary.teamRecord.recordLabel}</strong>
        </div>
        <dl class="hl-summary-facts">
          <div>
            <dt>Record</dt>
            <dd>{summary.teamRecord.recordLabel}</dd>
          </div>
          <div>
            <dt>Postseason</dt>
            <dd>{summary.teamRecord.playoffRecordLabel}</dd>
          </div>
          <div>
            <dt>Result</dt>
            <dd>{summary.teamRecord.outcomeLabel}</dd>
          </div>
        </dl>
      </article>
    {/if}

    {#if summary.playerRecap !== null}
      <article class="hl-summary-card hl-recap" aria-label="Your season recap">
        <p class="hl-kicker">Your season</p>
        <div class="hl-recap-identity">
          {#if summary.playerRecap.portrait.id}
            <PortraitFace
              portraitId={summary.playerRecap.portrait.id}
              franchiseId={summary.playerRecap.team.id || null}
              size="md"
              fallbackInitials={initialsOf(summary.playerRecap.displayName)}
            />
          {:else}
            <span class="hl-recap-initials" aria-hidden="true"
              >{initialsOf(summary.playerRecap.displayName)}</span
            >
          {/if}
          <div>
            <h3>{summary.playerRecap.displayName}</h3>
            <p>{summary.playerRecap.team.label} · {summary.playerRecap.roleLabel}</p>
          </div>
        </div>
        <p class="hl-recap-career">{summary.playerRecap.careerTotalsLabel}</p>
        <div class="hl-stats-scroll">
          <table class="hl-recap-stats">
            <caption class="sr-only">Your season statistics</caption>
            <thead>
              <tr>
                <th scope="col">Split</th>
                <th scope="col">G</th>
                <th scope="col">MPG</th>
                <th scope="col">PPG</th>
                <th scope="col">RPG</th>
                <th scope="col">APG</th>
                <th scope="col">SPG</th>
                <th scope="col">BPG</th>
                <th scope="col">FG%</th>
                <th scope="col">3P%</th>
                <th scope="col">FT%</th>
              </tr>
            </thead>
            <tbody>
              {#each splitRows as row (row.label)}
                {@render statsTable(row)}
              {/each}
            </tbody>
          </table>
        </div>
      </article>
    {/if}
  </div>

  {#if summary.awards.length > 0}
    <section class="hl-summary-section" aria-label="Season awards">
      <SectionHeading eyebrow="Hardware" title="Season awards" level={3} size="sm" />
      <ul class="hl-awards">
        {#each summary.awards as award (award.id)}
          <li class="hl-award" data-user={award.isUser}>
            <span class="hl-award-icon" aria-hidden="true"><Award size={18} /></span>
            <span class="hl-award-identity">
              {#if awardFace(award) === 'portrait' && award.portrait !== null}
                <PortraitFace
                  portraitId={award.portrait.id}
                  franchiseId={award.team.id || null}
                  size="sm"
                  fallbackInitials={initialsOf(award.playerName)}
                />
              {:else if awardFace(award) === 'headshot' && manifest}
                <PlayerFace
                  player={{
                    playerId: award.playerId,
                    playerExternalId: award.playerExternalId ?? '',
                  }}
                  {manifest}
                  size="sm"
                  fallbackInitials={initialsOf(award.playerName)}
                />
              {:else}
                <span class="hl-award-initials" aria-hidden="true"
                  >{initialsOf(award.playerName)}</span
                >
              {/if}
              <span>
                <span class="hl-award-label">{award.label}</span>
                <strong>{award.playerName}</strong>
                <span class="hl-award-team">
                  {@render teamMark(award.team, 'hl-award-mark')}
                  {award.team.label}
                </span>
              </span>
            </span>
            <span class="hl-award-summary">{award.summary}</span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if summary.leaders.length > 0}
    <section class="hl-summary-section" aria-label="League leaders">
      <SectionHeading eyebrow="Around the league" title="League leaders" level={3} size="sm" />
      <div class="hl-leaders">
        {#each summary.leaders as group (group.id)}
          <div class="hl-leader-group">
            <h4>{group.label}</h4>
            <ol>
              {#each group.rows as row, rank (row.playerId)}
                <li data-user={row.isUser}>
                  <span class="hl-leader-rank" aria-hidden="true">{rank + 1}</span>
                  {#if row.isUser && summary.playerRecap?.portrait.id}
                    <PortraitFace
                      portraitId={summary.playerRecap.portrait.id}
                      franchiseId={row.team.id}
                      fallbackInitials={initialsOf(row.playerName)}
                      size="xs"
                    />
                  {:else if manifest && row.playerExternalId}
                    <PlayerFace
                      player={{ playerId: row.playerId, playerExternalId: row.playerExternalId }}
                      {manifest}
                      fallbackInitials={initialsOf(row.playerName)}
                      size="xs"
                    />
                  {:else}
                    <span class="hl-leader-face" aria-hidden="true"
                      >{initialsOf(row.playerName)}</span
                    >
                  {/if}
                  <span class="hl-leader-name">{row.playerName}</span>
                  <span class="hl-leader-team">
                    {@render teamMark(row.team, 'hl-leader-mark')}
                    {row.team.abbreviation}
                  </span>
                  <strong>{row.valueLabel}</strong>
                </li>
              {/each}
            </ol>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <section class="hl-summary-section" aria-label="Final standings">
    <SectionHeading
      eyebrow="The table"
      title="Final standings"
      level={3}
      size="sm"
      description="Your team is highlighted. Seeds and records are the saved final standings."
    />
    <div class="hl-standings-grid">
      {@render standingsTable(summary.standings.east, 'Eastern Conference')}
      {@render standingsTable(summary.standings.west, 'Western Conference')}
    </div>
  </section>
</Panel>

<style>
  :global(.hl-summary) {
    border-color: #2b4560;
    background:
      linear-gradient(160deg, color-mix(in srgb, var(--hl-gold) 6%, transparent), transparent 42%),
      var(--hl-panel);
  }

  .hl-summary-hero {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: 1rem;
    border-bottom: 1px solid var(--hl-line);
  }

  .hl-summary-crown {
    display: flex;
    align-items: flex-start;
    gap: 0.85rem;
    color: var(--hl-gold);
  }

  .hl-summary-crown[data-user='true'] {
    padding: 0.4rem 0.6rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, transparent);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-gold) 8%, transparent);
  }

  .hl-summary-champion {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(1.8rem, 4.5vw, 2.8rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.95;
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  .hl-summary-runner {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0.35rem 0 0;
    color: var(--hl-muted);
    font-size: 0.8rem;
    font-weight: 600;
  }

  :global(.hl-summary-champion-mark) {
    width: 2.6rem;
    height: 2.6rem;
  }

  :global(.hl-summary-runner-mark) {
    width: 1.1rem;
    height: 1.1rem;
  }

  .hl-summary-mark {
    display: inline-grid;
    min-width: 2.1rem;
    height: 2.1rem;
    place-items: center;
    border: 1px dashed color-mix(in srgb, var(--hl-muted) 65%, transparent);
    border-radius: 0.35rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
  }

  .hl-summary-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }

  .hl-summary-description {
    max-width: 62rem;
    margin: 0.9rem 0 0;
    color: var(--hl-muted);
    font-size: 0.86rem;
    line-height: 1.55;
  }

  .hl-summary-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.9rem;
    margin-top: 1rem;
  }

  .hl-summary-card {
    display: grid;
    align-content: start;
    gap: 0.55rem;
    padding: 0.9rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.8rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
  }

  .hl-summary-team-row,
  .hl-recap-identity {
    display: flex;
    align-items: center;
    gap: 0.65rem;
  }

  .hl-summary-team-row h3,
  .hl-recap-identity h3 {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }

  .hl-summary-team-row p,
  .hl-recap-identity p {
    margin: 0.2rem 0 0;
    color: var(--hl-muted);
    font-size: 0.76rem;
  }

  .hl-summary-team-row > strong {
    margin-left: auto;
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.6rem;
    font-weight: 900;
    white-space: nowrap;
  }

  :global(.hl-summary-team-mark) {
    width: 2.4rem;
    height: 2.4rem;
  }

  .hl-summary-facts {
    display: grid;
    gap: 0.35rem;
    margin: 0.15rem 0 0;
  }

  .hl-summary-facts > div {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    padding-top: 0.35rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-summary-facts > div:first-child {
    padding-top: 0;
    border-top: 0;
  }

  .hl-summary-facts dt {
    color: var(--hl-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-summary-facts dd {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.78rem;
    font-weight: 600;
    text-align: right;
  }

  .hl-recap-initials,
  .hl-award-initials {
    display: grid;
    width: 2.5rem;
    height: 2.5rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.5rem;
    background: var(--hl-panel-raised);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 800;
  }

  .hl-recap-career {
    margin: 0;
    color: var(--hl-gold);
    font-size: 0.74rem;
    font-weight: 600;
  }

  .hl-stats-scroll,
  .hl-standings-scroll {
    overflow-x: auto;
    scrollbar-width: thin;
  }

  .hl-recap-stats,
  .hl-standings {
    width: 100%;
    border-collapse: collapse;
    color: var(--hl-paper);
    font-size: 0.74rem;
    font-variant-numeric: tabular-nums;
  }

  .hl-recap-stats th,
  .hl-recap-stats td,
  .hl-standings th,
  .hl-standings td {
    padding: 0.42rem 0.5rem;
    border-bottom: 1px solid var(--hl-line);
    text-align: right;
    white-space: nowrap;
  }

  .hl-recap-stats th:first-child,
  .hl-standings th:first-child,
  .hl-standings td:first-child {
    text-align: left;
  }

  .hl-recap-stats thead th,
  .hl-standings thead th {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-standings tbody tr[data-user='true'] {
    background: color-mix(in srgb, var(--hl-blue) 18%, transparent);
  }

  .hl-standing-team {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    text-align: left;
  }

  :global(.hl-standing-mark) {
    width: 1.1rem;
    height: 1.1rem;
  }

  .hl-standing-qualified {
    padding: 0.05rem 0.3rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 45%, var(--hl-line));
    border-radius: 999px;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hl-summary-section {
    margin-top: 1.1rem;
    padding-top: 1rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-awards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
    margin: 0.6rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hl-award {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 0.6rem;
    padding: 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
  }

  .hl-award[data-user='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 7%, transparent);
  }

  .hl-award-icon {
    display: grid;
    width: 2rem;
    height: 2rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 45%, var(--hl-line));
    border-radius: 0.5rem;
    color: var(--hl-gold);
  }

  .hl-award-identity {
    display: flex;
    flex: 1 1 12rem;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .hl-award-identity > span:last-child {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }

  .hl-award-label {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-award-identity strong {
    color: var(--hl-paper);
    font-size: 0.86rem;
    overflow-wrap: anywhere;
  }

  .hl-award-team {
    color: var(--hl-focus);
    font-size: 0.68rem;
  }

  .hl-award-summary {
    flex: 1 1 100%;
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .hl-leaders {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.65rem;
    margin-top: 0.6rem;
  }

  .hl-leader-group {
    padding: 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
  }

  .hl-leader-group h4,
  .hl-standings-block h4 {
    margin: 0 0 0.4rem;
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .hl-leader-group ol {
    display: grid;
    gap: 0.3rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-leader-group li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.74rem;
  }

  .hl-leader-rank {
    width: 1rem;
    flex: 0 0 auto;
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 900;
    text-align: center;
  }

  .hl-leader-face {
    display: grid;
    width: 1.5rem;
    height: 1.5rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 999px;
    background: var(--hl-panel-raised);
    color: var(--hl-focus);
    font-family: var(--font-display);
    font-size: 0.6rem;
    font-weight: 800;
  }

  .hl-leader-name {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  :global(.hl-leader-mark),
  :global(.hl-award-mark) {
    width: 1rem;
    height: 1rem;
    flex: 0 0 auto;
  }

  .hl-award-team {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .hl-standings tbody tr[data-qualified='true'] td:first-child {
    border-left: 3px solid var(--hl-gold);
  }

  .hl-leader-group li[data-user='true'] {
    color: var(--hl-gold);
  }

  .hl-leader-team {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    white-space: nowrap;
  }

  .hl-leader-group strong {
    margin-left: auto;
    font-variant-numeric: tabular-nums;
  }

  .hl-standings-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    margin-top: 0.6rem;
  }

  @media (max-width: 900px) {
    .hl-summary-grid,
    .hl-standings-grid,
    .hl-awards,
    .hl-leaders {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 560px) {
    .hl-summary-hero {
      flex-direction: column;
    }

    .hl-summary-champion {
      font-size: clamp(1.5rem, 9vw, 2rem);
    }

    .hl-award {
      flex-direction: column;
    }

    .hl-summary-team-row > strong {
      font-size: 1.35rem;
    }
  }
</style>
