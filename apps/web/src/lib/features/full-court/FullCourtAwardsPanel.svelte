<script lang="ts">
  import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
  import type {
    FullCourtAwardResult,
    FullCourtAwardsBoard,
    FullCourtPlayerSeasonRow,
  } from '@hoop-rush/engine';
  import { Award, Crown, Star } from '@lucide/svelte';
  import AwardCard from '#lib/components/screens/AwardCard.svelte';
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

  function avgText(value: number): string {
    return value.toFixed(1);
  }

  function pctText(value: number | null): string {
    return value === null ? '—' : `${value.toFixed(1)}%`;
  }

  function positionLabel(row: FullCourtPlayerSeasonRow): string {
    return row.positions.slice(0, 2).join('/');
  }

  function statLineFor(id: FullCourtAwardResult['id'], row: FullCourtPlayerSeasonRow): string {
    switch (id) {
      case 'dpoy':
        return `${avgText(row.bpg)} BPG · ${avgText(row.spg)} SPG · ${avgText(row.rpg)} RPG`;
      case 'sixth-man':
        return `${avgText(row.ppg)} PTS · ${avgText(row.apg)} AST · ${avgText(row.rpg)} REB`;
      case 'scoring-champ':
        return `${avgText(row.ppg)} PPG · ${pctText(row.tsPct)} TS% · ${avgText(row.tpmPg)} 3PM`;
      default:
        return `${avgText(row.ppg)} PTS · ${avgText(row.rpg)} REB · ${avgText(row.apg)} AST`;
    }
  }

  function sealFor(award: FullCourtAwardResult): { label: string; pending: boolean } {
    if (award.winner === null) {
      return {
        label: award.id === 'finals-mvp' ? 'Pending' : 'No winner',
        pending: true,
      };
    }
    if (award.id === 'finals-mvp' || awards.regularComplete) {
      return { label: 'Winner', pending: false };
    }
    return { label: 'Leader', pending: false };
  }
</script>

<Panel as="section" padding="md" aria-label="Full Court awards and races">
  <SectionHeading
    eyebrow="Awards ceremony"
    title={awards.regularComplete ? 'Season Awards' : 'Awards Race'}
    level={2}
    size="md"
  >
    {#snippet actions()}
      <div class="flex flex-wrap items-center gap-2">
        <span
          class="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.07em] text-muted-foreground uppercase"
        >
          <Award size={14} aria-hidden="true" />
          {awardCards.length} awards
        </span>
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
    <p class="mt-4 text-xs text-muted-foreground">
      Simulate games to populate the awards race and All-League ballots.
    </p>
  {:else}
    <div class="mt-4 grid gap-3 min-[720px]:grid-cols-2 min-[1180px]:grid-cols-3">
      {#each awardCards as award, index (award.id)}
        {@const winner = award.winner}
        {@const isUser = winner !== null && winner.player.teamId === userTeamId}
        {@const isSealed = award.id === 'finals-mvp' && winner === null}
        {@const seal = sealFor(award)}
        {@const team = winner === null || art === null ? null : art.teamFor(winner.player.teamId)}
        {@const runnerUps = award.finalists.slice(1)}
        <AwardCard
          title={award.title}
          subtitle={award.subtitle}
          sealLabel={seal.label}
          sealPending={seal.pending}
          decided={winner !== null}
          userHighlight={isUser || award.finalists.some((f) => f.player.teamId === userTeamId)}
          {index}
          data-award={award.id}
          data-user={isUser ? 'true' : undefined}
          data-sealed={isSealed ? 'true' : undefined}
        >
          {#if winner === null}
            <p class="mt-3 mb-0 text-[0.76rem] leading-[1.5] text-[#7c8494]">
              {isSealed
                ? 'Sealed until June. Crowned once the NBA Finals conclude.'
                : 'No qualified candidates for this award yet.'}
            </p>
          {:else}
            <div
              class="mt-3 flex items-center gap-3 border-l-2 border-l-[#f5b82e] bg-white/[0.035] px-3 py-2.5 text-[#f5b82e]"
            >
              <div class="fc-award-face">
                <FullCourtPortrait
                  player={winner.player}
                  {art}
                  size="fill"
                  eager={award.id === 'mvp'}
                />
              </div>
              <div class="min-w-0 flex-1">
                <span
                  class="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-[#f5b82e] uppercase"
                >
                  {#if team !== null && art !== null}
                    <TeamLogo
                      manifest={art.manifest}
                      franchiseId={team.franchiseId}
                      teamExternalId={team.teamExternalId}
                      className="h-3.5 w-3.5 shrink-0"
                    />
                  {:else}
                    <Crown size={12} aria-hidden="true" />
                  {/if}
                  <span class="truncate">
                    {isUser ? 'Your team' : winner.player.teamName}
                  </span>
                </span>
                <p
                  class="mt-0.5 mb-0 truncate font-display text-[clamp(1.4rem,2.4vw,1.75rem)] leading-none font-extrabold tracking-[0.01em] text-[#fff7e8] uppercase"
                >
                  {winner.player.displayName}
                </p>
                <p
                  class="mt-1 mb-0 font-mono text-[0.6875rem] leading-[1.45] text-[#dcdfe6] tabular-nums"
                >
                  {statLineFor(award.id, winner.player)}
                </p>
              </div>
            </div>
            {#if winner.summary}
              <p class="mt-2 mb-0 text-[0.75rem] leading-[1.5] text-[#9ca3b0]">
                {winner.summary}
              </p>
            {/if}
            {#if runnerUps.length > 0}
              <div class="mt-2.5 border-t border-white/[0.07] pt-2">
                <span
                  class="font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-[#7c8494] uppercase"
                >
                  Finalists
                </span>
                <ul
                  class="mt-1.5 mb-0 grid list-none gap-1.5 p-0"
                  aria-label={`${award.title} runners-up`}
                >
                  {#each runnerUps as runnerUp, rank (runnerUp.player.playerId + runnerUp.player.teamId)}
                    {@const runnerIsUser = runnerUp.player.teamId === userTeamId}
                    <li
                      class="grid grid-cols-[1rem_1.65rem_minmax(0,1fr)] items-center gap-1.5 text-[0.72rem] text-[#b2b8c4]"
                    >
                      <span class="font-mono text-[0.6875rem] text-[#737b8b]">{rank + 2}</span>
                      <span class="fc-award-runner-face">
                        <FullCourtPortrait player={runnerUp.player} {art} size="fill" />
                      </span>
                      <span class="grid min-w-0 gap-0.5">
                        <span class="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                          <span
                            class="overflow-hidden font-semibold whitespace-nowrap text-ellipsis {runnerIsUser
                              ? 'text-[#f5b82e]'
                              : 'text-[#f1f3f7]'}"
                          >
                            {runnerUp.player.displayName}
                          </span>
                          <span class="text-[0.6875rem] text-[#8c93a1]">
                            {franchiseAbbreviation(runnerUp.player.teamId)}
                          </span>
                        </span>
                        <span
                          class="truncate font-mono text-[0.6875rem] leading-[1.4] text-[#7c8494] tabular-nums"
                        >
                          {runnerUp.summary}
                        </span>
                      </span>
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          {/if}
        </AwardCard>
      {/each}
    </div>

    {#if awards.allLeagueFirst.length > 0}
      <div class="mt-5">
        <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p class="ui-label">Positional ballots</p>
            <h3
              class="mt-0.5 mb-0 font-display text-[clamp(1.45rem,2.6vw,1.9rem)] leading-none font-extrabold uppercase"
            >
              All-League honors
            </h3>
          </div>
          <span
            class="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.07em] text-muted-foreground uppercase"
          >
            <Star size={14} aria-hidden="true" /> First &amp; Second Team
          </span>
        </div>
        <div class="grid gap-3 lg:grid-cols-2">
          {#each [{ title: 'All-League First Team', subtitle: 'Five-man first ballot', players: awards.allLeagueFirst }, { title: 'All-League Second Team', subtitle: 'Five-man second ballot', players: awards.allLeagueSecond }] as squad (squad.title)}
            {#if squad.players.length > 0}
              <AwardCard
                title={squad.title}
                subtitle={squad.subtitle}
                sealLabel={awards.regularComplete ? 'Selected' : 'Projected'}
                sealPending={!awards.regularComplete}
                sealIcon={false}
                animated={false}
              >
                <ol class="mt-3 mb-0 grid list-none gap-2 p-0">
                  {#each squad.players as player, idx (player.playerId + player.teamId)}
                    {@const isTeamUser = player.teamId === userTeamId}
                    {@const pos = positionLabel(player)}
                    <li
                      class="grid grid-cols-[1.45rem_2.1rem_minmax(0,1fr)_auto] items-center gap-2"
                      data-user={isTeamUser ? 'true' : undefined}
                    >
                      <span
                        class="grid h-[1.35rem] place-items-center rounded-[0.25rem] bg-[#252834] font-mono text-[0.6875rem] font-extrabold text-[#f5b82e]"
                      >
                        {pos || String(idx + 1)}
                      </span>
                      <span class="fc-award-lineup-face">
                        <FullCourtPortrait {player} {art} size="fill" />
                      </span>
                      <span class="grid min-w-0 gap-0.5">
                        <strong
                          class="overflow-hidden text-[0.8rem] font-bold whitespace-nowrap text-ellipsis {isTeamUser
                            ? 'text-white'
                            : 'text-[#f8f9fb]'}"
                        >
                          {player.displayName}
                        </strong>
                        <span
                          class="overflow-hidden font-mono text-[0.6875rem] whitespace-nowrap text-ellipsis text-[#8c93a1] tabular-nums"
                        >
                          {player.teamName} · {player.ppg.toFixed(1)}p · {player.rpg.toFixed(1)}r ·
                          {player.apg.toFixed(1)}a
                        </span>
                      </span>
                      <span class="font-mono text-[0.6875rem] text-[#b2b8c4] tabular-nums">
                        {player.games} GP
                      </span>
                    </li>
                  {/each}
                </ol>
              </AwardCard>
            {/if}
          {/each}
        </div>
      </div>
    {/if}
  {/if}
</Panel>

<style>
  .fc-award-face {
    flex: none;
    width: 3.5rem;
    height: 3.5rem;
    overflow: hidden;
    border: 1px solid rgb(245 184 46 / 0.35);
    border-radius: 9999px;
    background: #1b1d26;
  }

  .fc-award-runner-face {
    display: block;
    width: 1.65rem;
    height: 1.65rem;
    overflow: hidden;
    border-radius: 9999px;
    background: #1b1d26;
  }

  .fc-award-lineup-face {
    display: block;
    width: 2.1rem;
    height: 2.1rem;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 9999px;
    background: #1b1d26;
  }

  .fc-award-face :global(> *),
  .fc-award-runner-face :global(> *),
  .fc-award-lineup-face :global(> *) {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center top;
  }
</style>
