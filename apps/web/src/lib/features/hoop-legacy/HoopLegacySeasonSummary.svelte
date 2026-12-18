<script lang="ts">
  import { Award, Crown } from '@lucide/svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { initialsOf } from '#lib/branding.js';
  import HoopLegacyFactsList from './HoopLegacyFactsList.svelte';
  import HoopLegacyTeamMark from './HoopLegacyTeamMark.svelte';
  import type {
    HoopLegacyAwardView,
    HoopLegacySeasonSummaryView,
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
</script>

{#snippet teamMark(team: HoopLegacyTeamView, size = 'h-8 w-8')}
  <HoopLegacyTeamMark {team} {manifest} className={size} variant="summary" />
{/snippet}

{#snippet standingsTable(rows: readonly HoopLegacyStandingRowView[], conference: string)}
  <div>
    <h4 class="hl-kick">{conference}</h4>
    <div class="hl-scroll mt-2">
      <table class="hl-table">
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
                <span class="inline-flex items-center gap-1.5">
                  {@render teamMark(row.team, 'h-6 w-6')}
                  <span>{row.team.label}</span>
                  {#if row.qualified}<small>Playoffs</small>{/if}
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

<Panel as="section" padding="lg" aria-label="Season summary">
  <div class="flex flex-wrap items-start justify-between gap-4">
    <div class="flex items-start gap-3" data-user={summary.championIsUser}>
      <span class="text-[var(--hl-gold)]"><Crown size={28} aria-hidden="true" /></span>
      <div>
        <p class="hl-kick">Champion</p>
        <p class="mt-1 flex items-center gap-2 font-display text-2xl font-black uppercase">
          {@render teamMark(summary.champion)}
          <span>{summary.champion.label}</span>
        </p>
        <p class="hl-muted mt-1 flex items-center gap-2 text-sm">
          def. {@render teamMark(summary.runnerUp, 'h-6 w-6')}
          <span>{summary.runnerUp.label}</span>
        </p>
      </div>
    </div>
    <div class="flex flex-wrap gap-2">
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
  <p class="hl-copy">{summary.description}</p>

  <div class="mt-5 grid items-start gap-4 lg:grid-cols-2">
    {#if summary.teamRecord !== null}
      <article class="hl-card" aria-label="Your team record">
        <p class="hl-kick">Your team</p>
        <div class="mt-2 flex items-center gap-3">
          {@render teamMark(summary.teamRecord.team, 'h-11 w-11')}
          <div class="min-w-0 flex-1">
            <h3 class="font-display text-lg font-extrabold uppercase">
              {summary.teamRecord.team.label}
            </h3>
            <p class="hl-muted text-sm">{summary.teamRecord.seedLabel}</p>
          </div>
          <strong class="font-display text-2xl">{summary.teamRecord.recordLabel}</strong>
        </div>
        <div class="mt-3">
          <HoopLegacyFactsList
            variant="summary"
            items={[
              { label: 'Record', value: summary.teamRecord.recordLabel },
              { label: 'Postseason', value: summary.teamRecord.playoffRecordLabel },
              { label: 'Result', value: summary.teamRecord.outcomeLabel },
            ]}
          />
        </div>
      </article>
    {/if}

    {#if summary.playerRecap !== null}
      <article class="hl-card" aria-label="Your season recap">
        <p class="hl-kick">Your season</p>
        <div class="mt-2 flex items-center gap-3">
          {#if summary.playerRecap.portrait.id}
            <PortraitFace
              portraitId={summary.playerRecap.portrait.id}
              franchiseId={summary.playerRecap.team.id || null}
              size="md"
              fallbackInitials={initialsOf(summary.playerRecap.displayName)}
            />
          {:else}
            <span class="hl-face-fb h-12 w-12" aria-hidden="true"
              >{initialsOf(summary.playerRecap.displayName)}</span
            >
          {/if}
          <div class="min-w-0">
            <h3 class="font-display text-lg font-extrabold uppercase">
              {summary.playerRecap.displayName}
            </h3>
            <p class="hl-muted text-sm">
              {summary.playerRecap.team.label} · {summary.playerRecap.roleLabel}
            </p>
          </div>
        </div>
        <p class="mt-2 text-sm font-semibold">{summary.playerRecap.careerTotalsLabel}</p>
        <div class="hl-scroll mt-2">
          <table class="hl-table">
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
              {/each}
            </tbody>
          </table>
        </div>
      </article>
    {/if}
  </div>

  {#if summary.awards.length > 0}
    <section class="mt-6" aria-label="Season awards">
      <SectionHeading eyebrow="Hardware" title="Season awards" level={3} size="sm" />
      <ul class="hl-list mt-3">
        {#each summary.awards as award (award.id)}
          <li class="hl-row" data-user={award.isUser}>
            <span class="text-[var(--hl-gold)]" aria-hidden="true"><Award size={18} /></span>
            <span class="flex min-w-0 items-center gap-2.5">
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
                <span class="hl-face-fb h-9 w-9" aria-hidden="true"
                  >{initialsOf(award.playerName)}</span
                >
              {/if}
              <span class="grid min-w-0">
                <span class="hl-muted font-mono text-[0.6rem] font-bold uppercase tracking-widest"
                  >{award.label}</span
                >
                <strong class="truncate">{award.playerName}</strong>
                <span class="hl-muted flex items-center gap-1.5 text-sm">
                  {@render teamMark(award.team, 'h-6 w-6')}
                  {award.team.label}
                </span>
              </span>
            </span>
            <span class="hl-muted ml-auto max-w-md text-sm">{award.summary}</span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if summary.leaders.length > 0}
    <section class="mt-6" aria-label="League leaders">
      <SectionHeading eyebrow="Around the league" title="League leaders" level={3} size="sm" />
      <div class="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {#each summary.leaders as group (group.id)}
          <div class="hl-card !p-3">
            <h4 class="hl-kick">{group.label}</h4>
            <ol class="hl-list mt-1">
              {#each group.rows as row, rank (row.playerId)}
                <li class="hl-row !py-1.5" data-user={row.isUser}>
                  <span class="hl-muted w-5 font-mono font-bold" aria-hidden="true">{rank + 1}</span
                  >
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
                    <span class="hl-face-fb h-6 w-6 text-[9px]" aria-hidden="true"
                      >{initialsOf(row.playerName)}</span
                    >
                  {/if}
                  <span class="min-w-0 flex-1 truncate text-sm font-semibold">{row.playerName}</span
                  >
                  <span class="hl-muted flex items-center gap-1 text-xs">
                    {@render teamMark(row.team, 'h-5 w-5')}
                    {row.team.abbreviation}
                  </span>
                  <strong class="text-sm text-[var(--hl-gold)]">{row.valueLabel}</strong>
                </li>
              {/each}
            </ol>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <section class="mt-6" aria-label="Final standings">
    <SectionHeading
      eyebrow="The table"
      title="Final standings"
      level={3}
      size="sm"
      description="Your team is highlighted. Seeds and records are the saved final standings."
    />
    <div class="mt-3 grid gap-5 lg:grid-cols-2">
      {@render standingsTable(summary.standings.east, 'Eastern Conference')}
      {@render standingsTable(summary.standings.west, 'Western Conference')}
    </div>
  </section>
</Panel>
