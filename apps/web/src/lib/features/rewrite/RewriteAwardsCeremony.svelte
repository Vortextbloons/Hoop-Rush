<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import { Award, Crown, Star } from '@lucide/svelte';
  import AwardCard from '#lib/components/screens/AwardCard.svelte';
  import { majorAwardSeal } from '#lib/components/screens/report-presentation.js';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { findPlayer, rewriteAwards, teamOf } from './rewrite-presentation.js';

  let {
    scenario,
    run,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
  } = $props();

  const LINEUP_IDS = new Set(['all-league', 'all-defensive', 'all-rookie']);
  const SLOT_LABELS = ['G', 'G', 'F', 'F', 'C'] as const;
  const awards = $derived(rewriteAwards(run, scenario).awards);
  const lineupAwards = $derived(awards.filter((award) => LINEUP_IDS.has(award.id)));
  const majorAwards = $derived(awards.filter((award) => !LINEUP_IDS.has(award.id)));
</script>

<div class="grid gap-[1.35rem]">
  <section class="rw-ceremony-block" aria-labelledby="rw-ceremony-major-title">
    <div class="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2.5">
      <div>
        <p class="bcast-kicker">Awards ceremony</p>
        <h2
          id="rw-ceremony-major-title"
          class="mt-0.5 mb-0 font-display text-[clamp(1.7rem,3vw,2.3rem)] leading-none font-extrabold tracking-[0.012em] text-[#f8f9fb] uppercase"
        >
          The envelope, please
        </h2>
      </div>
      <span
        class="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.07em] text-[#9ca3b0] uppercase"
      >
        <Award size={14} aria-hidden="true" />
        {awards.length} awards
      </span>
    </div>
    <div class="grid gap-3 min-[720px]:grid-cols-2 min-[1180px]:grid-cols-3">
      {#each majorAwards as award, index (award.id)}
        {@const seal = majorAwardSeal(award)}
        <AwardCard
          title={award.title}
          subtitle={award.subtitle}
          sealLabel={seal.label}
          sealPending={seal.pending}
          decided={award.decided}
          userHighlight={award.winner?.isUserTeam ||
            award.candidates.some((candidate) => candidate.isUserTeam)}
          {index}
        >
          {#if !award.decided || award.winner === null}
            <p class="mt-3 mb-0 text-[0.76rem] leading-[1.5] text-[#7c8494]">
              {award.decided
                ? 'No qualified candidates for this award in this season.'
                : award.description}
            </p>
          {:else}
            {@const winnerPlayer = findPlayer(scenario, award.winner.playerId)?.player ?? null}
            {@const winnerTeam = teamOf(scenario, award.winner.teamId)}
            <div
              class="mt-3 flex items-center gap-3 border-l-2 border-l-[#f5b82e] bg-white/[0.035] px-3 py-2.5 text-[#f5b82e]"
            >
              {#if winnerPlayer !== null}
                <PlayerFace
                  player={winnerPlayer}
                  size="xl"
                  ring="soft"
                  eager
                  legacyMask
                  class="rw-face"
                />
              {:else}
                <Crown size={18} aria-hidden="true" />
              {/if}
              <div class="min-w-0">
                <span
                  class="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-[#f5b82e] uppercase"
                >
                  <TeamLogo
                    team={winnerTeam}
                    seasonKey={scenario.seasonKey}
                    size="xs"
                    className="rw-logo"
                  />
                  {award.winner.isUserTeam ? 'Your team' : award.winner.teamName}
                </span>
                <p
                  class="mt-0.5 mb-0 font-display text-[clamp(1.45rem,2.6vw,1.8rem)] leading-none font-extrabold tracking-[0.01em] text-[#fff7e8] uppercase"
                >
                  {award.winner.displayName}
                </p>
                <p
                  class="mt-1 mb-0 font-mono text-[0.6875rem] leading-[1.45] text-[#dcdfe6] tabular-nums"
                >
                  {award.winner.statLine}
                </p>
              </div>
            </div>
            <p class="mt-2 mb-0 text-[0.75rem] leading-[1.5] text-[#9ca3b0]">
              {award.winner.summary}
            </p>
            {#if award.finalists.length > 1}
              <div class="mt-2.5 border-t border-white/[0.07] pt-2">
                <span
                  class="font-mono text-[0.6875rem] font-bold tracking-[0.08em] text-[#7c8494] uppercase"
                >
                  Finalists
                </span>
                <ul
                  class="mt-1.5 mb-0 grid list-none gap-1 p-0 [&>li]:grid [&>li]:grid-cols-[1rem_1.5rem_minmax(0,1fr)] [&>li]:items-center [&>li]:gap-1.5 [&>li]:text-[0.72rem] [&>li]:text-[#b2b8c4]"
                >
                  {#each award.finalists.slice(1) as finalist, rank (finalist.playerId ?? finalist.displayName + String(rank))}
                    {@const finalistPlayer =
                      findPlayer(scenario, finalist.playerId)?.player ?? null}
                    <li>
                      <span class="font-mono text-[0.6875rem] text-[#737b8b]">{rank + 2}</span>
                      {#if finalistPlayer !== null}
                        <PlayerFace player={finalistPlayer} size="xs" legacyMask class="rw-face" />
                      {:else}
                        <span class="font-mono text-[0.6875rem] text-[#737b8b]" aria-hidden="true">
                          ·
                        </span>
                      {/if}
                      <span class="grid min-w-0 gap-0.5">
                        <span class="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                          <span
                            class="overflow-hidden font-semibold whitespace-nowrap text-ellipsis text-[#f1f3f7]"
                          >
                            {finalist.displayName}
                          </span>
                          <span class="text-[0.6875rem] text-[#8c93a1]">{finalist.teamName}</span>
                        </span>
                        <span class="font-mono text-[0.6875rem] leading-[1.4] text-[#7c8494]">
                          {finalist.statLine}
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
  </section>

  <section class="rw-ceremony-block" aria-labelledby="rw-ceremony-teams-title">
    <div class="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2.5">
      <div>
        <p class="bcast-kicker">Positional ballots</p>
        <h2
          id="rw-ceremony-teams-title"
          class="mt-0.5 mb-0 font-display text-[clamp(1.7rem,3vw,2.3rem)] leading-none font-extrabold tracking-[0.012em] text-[#f8f9fb] uppercase"
        >
          All-League honors
        </h2>
      </div>
      <span
        class="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.07em] text-[#9ca3b0] uppercase"
      >
        <Star size={14} aria-hidden="true" /> G · G · F · F · C
      </span>
    </div>
    <div class="grid gap-3 min-[900px]:grid-cols-3">
      {#each lineupAwards as award (award.id)}
        <AwardCard
          title={award.title}
          subtitle={award.subtitle}
          sealLabel={award.decided ? 'Selected' : 'Pending'}
          sealPending={!award.decided}
          sealIcon={false}
          animated={false}
        >
          {#if award.candidates.length === 0}
            <p class="mt-3 mb-0 text-[0.76rem] leading-[1.5] text-[#7c8494]">{award.description}</p>
          {:else}
            <ol
              class="mt-3 mb-0 grid list-none gap-2 p-0 [&>li]:grid [&>li]:grid-cols-[1.45rem_2.25rem_minmax(0,1fr)_auto] [&>li]:items-center [&>li]:gap-1.5 [&>li[data-user=true]>span>strong]:text-white"
            >
              {#each award.candidates.slice(0, 5) as candidate, index (candidate.playerId ?? candidate.displayName + String(index))}
                {@const lineupPlayer = findPlayer(scenario, candidate.playerId)?.player ?? null}
                <li data-user={candidate.isUserTeam ? 'true' : undefined}>
                  <span
                    class="grid h-[1.35rem] place-items-center rounded-[0.25rem] bg-[#252834] font-mono text-[0.6875rem] font-extrabold text-[#f5b82e]"
                  >
                    {SLOT_LABELS[index] ?? ''}
                  </span>
                  {#if lineupPlayer !== null}
                    <PlayerFace
                      player={lineupPlayer}
                      size="sm"
                      ring="soft"
                      legacyMask
                      class="rw-face"
                    />
                  {:else}
                    <span
                      class="grid h-[1.35rem] place-items-center rounded-[0.25rem] bg-[#252834] font-mono text-[0.6875rem] font-extrabold text-[#f5b82e]"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                  {/if}
                  <span class="grid min-w-0 gap-0.5">
                    <strong
                      class="overflow-hidden text-[0.8rem] font-bold whitespace-nowrap text-ellipsis text-[#f8f9fb]"
                    >
                      {candidate.displayName}
                    </strong>
                    <span
                      class="overflow-hidden font-mono text-[0.6875rem] whitespace-nowrap text-ellipsis text-[#8c93a1]"
                    >
                      {candidate.teamName} · {candidate.statLine}
                    </span>
                  </span>
                  <span class="font-mono text-[0.6875rem] text-[#b2b8c4] tabular-nums">
                    {candidate.score.toFixed(1)}
                  </span>
                </li>
              {/each}
            </ol>
          {/if}
        </AwardCard>
      {/each}
    </div>
  </section>
</div>
