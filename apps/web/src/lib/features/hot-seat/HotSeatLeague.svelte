<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import AwardCard from '#lib/components/screens/AwardCard.svelte';
  import ConferenceStandingsTable from '#lib/components/basketball/ConferenceStandingsTable.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import HotSeatBracket from './HotSeatBracket.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    playoffFinishLabel,
    teamIdentityOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  type LeagueSection = 'standings' | 'playoffs' | 'patience' | 'history';
  let section = $state<LeagueSection>('standings');

  const standings = $derived(controller.standings);
  const standingsLoading = $derived(controller.queryLoading['standings'] === true);
  const standingsError = $derived(controller.queryErrors['standings'] ?? null);
  const patience = $derived(controller.patienceBoard);
  const patienceLoading = $derived(controller.queryLoading['patience'] === true);
  const patienceError = $derived(controller.queryErrors['patience'] ?? null);
  const userTeam = $derived(userTeamOf(run));
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const latestPlayoffs = $derived(run.playoffs ?? run.history.at(-1)?.playoffs ?? null);
  const userPatience = $derived(
    patience?.players.filter((player) => player.teamId === run.userTeamId) ?? [],
  );
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <p class="hs-kicker">League pulse · {run.seasonKey}</p>
      <h2 class="m-0 font-display text-2xl font-extrabold uppercase">Standings &amp; archive</h2>
    </div>
    <SegmentedControl
      label="League view"
      value={section}
      onchange={(next) => (section = next)}
      options={[
        { value: 'standings', label: 'Standings' },
        { value: 'playoffs', label: 'Playoffs' },
        { value: 'patience', label: 'Patience' },
        { value: 'history', label: 'History' },
      ]}
    />
  </div>

  {#if section === 'standings'}
    {#if standingsLoading && standings === null}
      <LoadingState variant="skeleton" lines={6} title="Loading standings" />
    {:else if standingsError !== null}
      <Alert tone="danger" title="Standings unavailable">
        {standingsError}
        {#snippet actions()}
          <Button size="sm" tone="secondary" onclick={() => void controller.ensureStandings(true)}>
            Retry
          </Button>
        {/snippet}
      </Alert>
    {:else if standings !== null}
      <div class="grid gap-4 lg:grid-cols-2">
        <Panel as="section" padding="md" class="hs-glass">
          <ConferenceStandingsTable
            conferenceLabel="Western Conference"
            rows={standings.west}
            userTeamId={run.userTeamId}
            showFullTeamName
          >
            {#snippet teamLogo(row)}
              {@const team = teamById.get(row.teamId)}
              {#if team !== undefined}
                <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="xs" />
              {/if}
            {/snippet}
          </ConferenceStandingsTable>
        </Panel>
        <Panel as="section" padding="md" class="hs-glass">
          <ConferenceStandingsTable
            conferenceLabel="Eastern Conference"
            rows={standings.east}
            userTeamId={run.userTeamId}
            showFullTeamName
          >
            {#snippet teamLogo(row)}
              {@const team = teamById.get(row.teamId)}
              {#if team !== undefined}
                <TeamLogo team={teamIdentityOf(team)} seasonKey={run.seasonKey} size="xs" />
              {/if}
            {/snippet}
          </ConferenceStandingsTable>
        </Panel>
      </div>
    {/if}
  {:else if section === 'playoffs'}
    <Panel as="section" padding="md" class="hs-glass">
      {#if latestPlayoffs !== null && latestPlayoffs.series.length > 0}
        <HotSeatBracket
          teams={run.teams}
          seasonKey={run.seasonKey}
          userTeamId={run.userTeamId}
          playoffs={latestPlayoffs}
        />
      {:else}
        <p class="m-0 text-sm text-[var(--hs-muted)]">
          Finish the 82-game regular season to seed the playoff bracket.
        </p>
      {/if}
    </Panel>
  {:else if section === 'patience'}
    <Panel as="section" padding="md" class="hs-glass grid gap-3">
      <div class="flex items-center justify-between gap-2">
        <p class="hs-kicker">Star patience board</p>
        {#if patienceLoading}
          <span class="text-xs text-[var(--hs-muted)]">Refreshing…</span>
        {/if}
      </div>
      {#if patienceError !== null}
        <Alert tone="danger" title="Patience query failed">
          {patienceError}
          {#snippet actions()}
            <Button size="sm" tone="secondary" onclick={() => void controller.ensurePatience(true)}>
              Retry
            </Button>
          {/snippet}
        </Alert>
      {:else if userPatience.length === 0}
        <p class="m-0 text-xs text-[var(--hs-muted)]">
          No tracked patience entries for {userTeam.abbreviation} yet.
        </p>
      {:else}
        <div class="grid gap-2 sm:grid-cols-2">
          {#each userPatience as player (player.playerId)}
            <article
              class="rounded-[0.35rem] border border-[var(--hs-line)] bg-[rgb(10_12_16/0.5)] p-3"
            >
              <div class="flex items-center justify-between gap-2">
                <strong class="font-display text-lg font-extrabold uppercase">
                  {player.displayName}
                </strong>
                <Badge tone={patienceBandTone(player.band)}>
                  <span
                    class="hs-mood-dot mr-1"
                    style:background={moodDotColor(player.patience)}
                    aria-hidden="true"
                  ></span>
                  {patienceBandLabel(player.band)} · {player.patience}
                </Badge>
              </div>
              <p class="m-0 mt-1 text-xs text-[var(--hs-muted)]">{player.summary}</p>
            </article>
          {/each}
        </div>
      {/if}
    </Panel>
  {:else}
    <div class="grid gap-3">
      {#if run.history.length === 0}
        <Panel as="section" padding="md" class="hs-glass">
          <p class="m-0 text-sm text-[var(--hs-muted)]">
            No completed seasons archived yet. Finish Year 1 to record awards, standings, and
            retirements.
          </p>
        </Panel>
      {:else}
        {#each [...run.history].reverse() as archive (archive.seasonKey)}
          <Panel
            as="article"
            padding="md"
            class={[
              'hs-glass grid gap-3',
              archive.championTeamId === run.userTeamId
                ? 'border-l-[3px] border-l-[var(--hs-gold)]'
                : '',
            ]}
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-baseline gap-3">
                <strong class="hs-num text-2xl font-extrabold">{archive.seasonKey}</strong>
                <span class="hs-mono-num text-sm font-bold">
                  {archive.userRegularWins}–{archive.userRegularLosses}
                </span>
                <Badge
                  class={archive.championTeamId === run.userTeamId ? 'hs-gold-seal' : undefined}
                  tone="neutral"
                >
                  {playoffFinishLabel(archive.userPlayoffFinish)}
                </Badge>
              </div>
              <span class="font-mono text-xs text-[var(--hs-muted)]">
                Champion: {archive.championTeamName ?? '—'}
              </span>
            </div>
            <Disclosure summary="Awards & retirements" meta={`${archive.awards.length} awards`}>
              <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {#each archive.awards as award, idx (award.awardId)}
                  <AwardCard
                    title={award.title}
                    subtitle={award.teamName}
                    sealLabel={archive.seasonKey}
                    decided={true}
                    userHighlight={award.teamId === run.userTeamId}
                    animated={false}
                    index={idx}
                  >
                    <p class="mt-2 mb-0 font-display text-base font-extrabold uppercase">
                      {award.displayName ?? '—'}
                    </p>
                    <p class="m-0 font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                      {award.statLine}
                    </p>
                  </AwardCard>
                {/each}
              </div>
              {#if archive.retirements.length > 0}
                <p class="mt-2 mb-0 text-xs text-[var(--hs-muted)]">
                  Retired: {archive.retirements
                    .map((r) => `${r.displayName} (${r.age})`)
                    .join(', ')}
                </p>
              {/if}
            </Disclosure>
          </Panel>
        {/each}
      {/if}
    </div>
  {/if}
</div>
