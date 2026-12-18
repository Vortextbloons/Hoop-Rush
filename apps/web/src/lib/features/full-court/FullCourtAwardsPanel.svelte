<script lang="ts">
  import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
  import type {
    FullCourtAwardResult,
    FullCourtAwardsBoard,
    FullCourtPlayerSeasonRow,
  } from '@hoop-rush/engine';
  import { Award, Crown, Flame, Shield, Sparkles, Trophy } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import type { FullCourtArt } from './full-court-art.ts';

  let {
    awards,
    userTeamId,
    art = null,
  }: {
    awards: FullCourtAwardsBoard;
    userTeamId: string;
    art?: FullCourtArt | null;
  } = $props();

  const awardCards = $derived<FullCourtAwardResult[]>([
    awards.mvp,
    awards.dpoy,
    awards.sixthMan,
    awards.scoringChamp,
    awards.finalsMvp,
  ]);

  const userLeads = $derived(
    awardCards.filter((award) => award.winner?.player.teamId === userTeamId).length,
  );

  type AwardStat = { readonly label: string; readonly value: string };

  function avgText(value: number): string {
    return value.toFixed(1);
  }

  function pctText(value: number | null): string {
    return value === null ? '—' : `${value.toFixed(1)}%`;
  }

  /** Each race is read in its own currency, so the winner's three headline numbers match the award. */
  function statTilesFor(
    id: FullCourtAwardResult['id'],
    row: FullCourtPlayerSeasonRow,
  ): AwardStat[] {
    switch (id) {
      case 'dpoy':
        return [
          { label: 'SPG', value: avgText(row.spg) },
          { label: 'BPG', value: avgText(row.bpg) },
          { label: 'RPG', value: avgText(row.rpg) },
        ];
      case 'sixth-man':
        return [
          { label: 'PTS', value: avgText(row.ppg) },
          { label: 'AST', value: avgText(row.apg) },
          { label: 'REB', value: avgText(row.rpg) },
        ];
      case 'scoring-champ':
        return [
          { label: 'PPG', value: avgText(row.ppg) },
          { label: 'TS%', value: pctText(row.tsPct) },
          { label: '3PM', value: avgText(row.tpmPg) },
        ];
      default:
        return [
          { label: 'PTS', value: avgText(row.ppg) },
          { label: 'REB', value: avgText(row.rpg) },
          { label: 'AST', value: avgText(row.apg) },
        ];
    }
  }
</script>

{#snippet awardIcon(id: FullCourtAwardResult['id'], size: number)}
  {#if id === 'mvp'}
    <Crown {size} strokeWidth={1.75} aria-hidden="true" />
  {:else if id === 'dpoy'}
    <Shield {size} strokeWidth={1.75} aria-hidden="true" />
  {:else if id === 'sixth-man'}
    <Sparkles {size} strokeWidth={1.75} aria-hidden="true" />
  {:else if id === 'scoring-champ'}
    <Flame {size} strokeWidth={1.75} aria-hidden="true" />
  {:else if id === 'finals-mvp'}
    <Trophy {size} strokeWidth={1.75} aria-hidden="true" />
  {:else}
    <Award {size} strokeWidth={1.75} aria-hidden="true" />
  {/if}
{/snippet}

<Panel as="section" padding="md" aria-label="Full Court awards and races">
  <SectionHeading
    eyebrow="Hardware"
    title={awards.regularComplete ? 'Season Awards' : 'Awards Race'}
    level={2}
    size="md"
  >
    {#snippet actions()}
      <div class="flex flex-wrap items-center gap-1.5">
        <Badge tone={awards.regularComplete ? 'positive' : 'accent'}>
          {awards.regularComplete ? 'Finalized' : 'Live race'}
        </Badge>
        {#if awards.hasPlayerStats}
          <Badge tone={userLeads > 0 ? 'primary' : 'neutral'}>
            {#if awards.regularComplete}
              Your club won {userLeads} of {awardCards.length}
            {:else if userLeads > 0}
              Leading {userLeads} of {awardCards.length}
            {:else}
              Chasing all {awardCards.length}
            {/if}
          </Badge>
        {/if}
      </div>
    {/snippet}
  </SectionHeading>

  {#if !awards.hasPlayerStats}
    <p class="mt-3 text-xs text-muted-foreground">Play a game to populate award races.</p>
  {:else}
    <div class="mt-4 grid gap-3 md:grid-cols-2">
      {#each awardCards as award (award.id)}
        {@const winner = award.winner}
        {@const isUser = winner !== null && winner.player.teamId === userTeamId}
        {@const featured = award.id === 'mvp'}
        {@const team = winner === null || art === null ? null : art.teamFor(winner.player.teamId)}
        <Panel
          as="article"
          padding="sm"
          class="relative overflow-hidden {featured ? 'border-accent/40 md:col-span-2' : ''}"
          data-featured={featured}
          data-user={isUser}
          data-sealed={award.id === 'finals-mvp' && winner === null}
        >
          <header class="flex items-center gap-2.5">
            <span
              class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent"
              aria-hidden="true"
            >
              {@render awardIcon(award.id, featured ? 20 : 17)}
            </span>
            <div class="min-w-0">
              <p class="ui-micro flex items-center gap-1.5">
                {#if winner !== null && !awards.regularComplete && award.id !== 'finals-mvp'}
                  <span
                    class="inline-block h-1.5 w-1.5 rounded-full bg-positive animate-pulse motion-reduce:animate-none"
                    aria-hidden="true"
                  ></span>
                {/if}
                <span class="truncate">{award.subtitle}</span>
              </p>
              <h3
                class="font-display mt-0.5 font-extrabold tracking-tight uppercase {featured
                  ? 'text-2xl'
                  : 'text-lg'}"
              >
                {award.title}
              </h3>
            </div>
          </header>

          {#if winner === null}
            <div
              class="mt-4 rounded-lg border border-dashed border-line-soft px-4 py-6 text-center"
            >
              <p class="font-display text-sm font-extrabold tracking-wide uppercase">
                {award.id === 'finals-mvp' ? 'Sealed until June' : 'No winner yet'}
              </p>
              <p class="mt-1 text-xs text-muted-foreground">
                {award.id === 'finals-mvp'
                  ? 'Crowned once the NBA Finals conclude.'
                  : 'No qualified candidates yet.'}
              </p>
            </div>
          {:else}
            <div class="mt-4 flex items-center gap-3">
              <span
                class="grid shrink-0 place-items-end-center overflow-hidden rounded-xl bg-surface-2 {featured
                  ? 'h-28 w-28'
                  : 'h-20 w-20'}"
              >
                <FullCourtPortrait
                  player={winner.player}
                  {art}
                  size={featured ? 'xl' : 'md'}
                  eager={featured}
                />
              </span>
              <div class="min-w-0">
                <p
                  class="font-display truncate text-lg leading-tight font-extrabold tracking-tight uppercase {featured
                    ? 'sm:text-2xl'
                    : ''}"
                >
                  {winner.player.displayName}
                </p>
                <p class="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  {#if team !== null && art !== null}
                    <TeamLogo
                      manifest={art.manifest}
                      franchiseId={team.franchiseId}
                      teamExternalId={team.teamExternalId}
                      className="h-3.5 w-3.5"
                    />
                  {/if}
                  <span class="truncate">{winner.player.teamName}</span>
                </p>
                {#if isUser}
                  <Badge tone="primary" class="mt-1.5">Your team</Badge>
                {/if}
              </div>
            </div>

            <dl class="mt-4 grid grid-cols-3 gap-2 border-t border-line-soft pt-3">
              {#each statTilesFor(award.id, winner.player) as stat (stat.label)}
                <div>
                  <dt class="ui-micro">{stat.label}</dt>
                  <dd class="font-display mt-0.5 text-lg font-extrabold tabular-nums">
                    {stat.value}
                  </dd>
                </div>
              {/each}
            </dl>

            {#if award.finalists.length > 1}
              <ol class="mt-3 flex flex-col gap-1.5" aria-label={`${award.title} runners-up`}>
                {#each award.finalists.slice(1) as runnerUp, idx (runnerUp.player.playerId + runnerUp.player.teamId)}
                  <li
                    class="flex items-center gap-2.5 rounded-lg border border-line-soft bg-surface-1 px-2.5 py-2"
                    data-user={runnerUp.player.teamId === userTeamId}
                  >
                    <span
                      class="font-display w-5 shrink-0 text-center text-sm font-extrabold text-muted-foreground"
                      aria-hidden="true"
                    >
                      {idx + 2}
                    </span>
                    <FullCourtPortrait player={runnerUp.player} {art} size="xs" />
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-xs">
                        <strong class={runnerUp.player.teamId === userTeamId ? 'text-primary' : ''}>
                          {runnerUp.player.displayName}
                        </strong>
                        <span class="ml-1 font-mono text-[9px] text-muted-foreground uppercase">
                          {franchiseAbbreviation(runnerUp.player.teamId)}
                        </span>
                      </p>
                      <p class="truncate text-[11px] text-muted-foreground">{runnerUp.summary}</p>
                    </div>
                  </li>
                {/each}
              </ol>
            {/if}
          {/if}
        </Panel>
      {/each}
    </div>

    {#if awards.allLeagueFirst.length > 0}
      <div class="mt-3 grid gap-3 lg:grid-cols-2">
        {#each [{ title: 'All-League First Team', tier: 'first', players: awards.allLeagueFirst }, { title: 'All-League Second Team', tier: 'second', players: awards.allLeagueSecond }] as squad (squad.title)}
          {#if squad.players.length > 0}
            <Panel as="section" padding="sm" data-tier={squad.tier}>
              <div class="flex items-baseline justify-between gap-2">
                <p class="ui-label">{squad.title}</p>
                <p class="ui-micro">{squad.players.length} named</p>
              </div>
              <ol class="mt-3 flex flex-col gap-1.5">
                {#each squad.players as player, idx (player.playerId + player.teamId)}
                  <li
                    class="flex items-center gap-2.5 rounded-lg border border-line-soft bg-surface-1 px-2.5 py-2"
                    data-user={player.teamId === userTeamId}
                  >
                    <span
                      class="font-display w-5 shrink-0 text-center text-sm font-extrabold text-muted-foreground"
                      aria-hidden="true"
                    >
                      {idx + 1}
                    </span>
                    <FullCourtPortrait {player} {art} size="xs" />
                    <span class="min-w-0 flex-1 truncate text-xs">
                      <strong
                        class={player.teamId === userTeamId ? 'text-primary' : 'text-foreground'}
                      >
                        {player.displayName}
                      </strong>
                      <span class="ml-1 text-muted-foreground">{player.teamName}</span>
                    </span>
                    <span class="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                      {player.ppg.toFixed(1)}p / {player.rpg.toFixed(1)}r / {player.apg.toFixed(1)}a
                    </span>
                  </li>
                {/each}
              </ol>
            </Panel>
          {/if}
        {/each}
      </div>
    {/if}
  {/if}
</Panel>
