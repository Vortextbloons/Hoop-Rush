<script lang="ts">
  import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
  import type {
    FullCourtAwardResult,
    FullCourtAwardsBoard,
    FullCourtPlayerSeasonRow,
  } from '@hoop-rush/engine';
  import { Award, Crown, Flame, Lock, Shield, Sparkles, Trophy } from '@lucide/svelte';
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

  type AwardStat = { readonly label: string; readonly value: string; readonly key?: boolean };

  function avgText(value: number): string {
    return value.toFixed(1);
  }

  function pctText(value: number | null): string {
    return value === null ? '—' : `${value.toFixed(1)}%`;
  }

  function positionLabel(row: FullCourtPlayerSeasonRow): string {
    return row.positions.slice(0, 2).join('/');
  }

  /** Each race is read in its own currency, with its defining stat flagged first. */
  function statTilesFor(
    id: FullCourtAwardResult['id'],
    row: FullCourtPlayerSeasonRow,
  ): AwardStat[] {
    switch (id) {
      case 'dpoy':
        return [
          { label: 'BPG', value: avgText(row.bpg), key: true },
          { label: 'SPG', value: avgText(row.spg) },
          { label: 'RPG', value: avgText(row.rpg) },
        ];
      case 'sixth-man':
        return [
          { label: 'PTS', value: avgText(row.ppg), key: true },
          { label: 'AST', value: avgText(row.apg) },
          { label: 'REB', value: avgText(row.rpg) },
        ];
      case 'scoring-champ':
        return [
          { label: 'PPG', value: avgText(row.ppg), key: true },
          { label: 'TS%', value: pctText(row.tsPct) },
          { label: '3PM', value: avgText(row.tpmPg) },
        ];
      default:
        return [
          { label: 'PTS', value: avgText(row.ppg), key: true },
          { label: 'REB', value: avgText(row.rpg) },
          { label: 'AST', value: avgText(row.apg) },
        ];
    }
  }
</script>

{#snippet awardIcon(id: FullCourtAwardResult['id'], size: number)}
  {#if id === 'mvp'}
    <Crown {size} strokeWidth={1.85} aria-hidden="true" />
  {:else if id === 'dpoy'}
    <Shield {size} strokeWidth={1.85} aria-hidden="true" />
  {:else if id === 'sixth-man'}
    <Sparkles {size} strokeWidth={1.85} aria-hidden="true" />
  {:else if id === 'scoring-champ'}
    <Flame {size} strokeWidth={1.85} aria-hidden="true" />
  {:else if id === 'finals-mvp'}
    <Trophy {size} strokeWidth={1.85} aria-hidden="true" />
  {:else}
    <Award {size} strokeWidth={1.85} aria-hidden="true" />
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
    <div class="mt-4 grid gap-3.5 md:grid-cols-2">
      {#each awardCards as award (award.id)}
        {@const winner = award.winner}
        {@const isUser = winner !== null && winner.player.teamId === userTeamId}
        {@const featured = award.id === 'mvp'}
        {@const isSealed = award.id === 'finals-mvp' && winner === null}
        {@const team = winner === null || art === null ? null : art.teamFor(winner.player.teamId)}
        {@const posText = winner === null ? '' : positionLabel(winner.player)}
        {@const runnerUps = award.finalists.slice(1)}
        <article
          class="ui-panel award-card flex flex-col overflow-hidden {featured
            ? 'md:col-span-2'
            : ''}"
          data-award={award.id}
          data-featured={featured}
          data-user={isUser}
          data-sealed={isSealed}
        >
          <div class="award-body flex flex-1 flex-col p-4 {featured ? 'sm:p-5' : ''}">
            <header class="flex items-start justify-between gap-2.5">
              <div class="flex min-w-0 items-center gap-2.5">
                <span class="award-icon" aria-hidden="true">
                  {@render awardIcon(award.id, featured ? 20 : 17)}
                </span>
                <div class="min-w-0">
                  <p class="ui-micro flex items-center gap-1.5">
                    {#if winner !== null && !awards.regularComplete && award.id !== 'finals-mvp'}
                      <span
                        class="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-positive animate-pulse motion-reduce:animate-none"
                        aria-hidden="true"
                      ></span>
                    {/if}
                    <span class="truncate">{award.subtitle}</span>
                  </p>
                  <h3
                    class="font-display mt-0.5 leading-none font-extrabold tracking-tight uppercase {featured
                      ? 'text-2xl sm:text-[1.7rem]'
                      : 'text-lg sm:text-xl'}"
                  >
                    {award.title}
                  </h3>
                </div>
              </div>
              {#if isUser}
                <Badge tone="primary" class="shrink-0">Your team</Badge>
              {/if}
            </header>

            {#if winner === null}
              <div class="award-sealed mt-4 flex flex-1 flex-col items-center justify-center">
                <div class="award-seal-emblem" aria-hidden="true">
                  <span class="award-seal-ring">
                    {#if isSealed}
                      <Trophy size={26} strokeWidth={1.65} />
                    {:else}
                      <Award size={26} strokeWidth={1.65} />
                    {/if}
                  </span>
                  {#if isSealed}
                    <span class="award-seal-lock">
                      <Lock size={11} strokeWidth={2.25} />
                    </span>
                  {/if}
                </div>
                <p
                  class="font-display mt-3.5 text-lg leading-none font-extrabold tracking-wide uppercase"
                >
                  {isSealed ? 'Sealed until June' : 'No winner yet'}
                </p>
                <p
                  class="mt-1.5 max-w-[16rem] text-center text-xs leading-relaxed text-muted-foreground"
                >
                  {isSealed
                    ? 'Crowned once the NBA Finals conclude.'
                    : 'No qualified candidates yet.'}
                </p>
                {#if isSealed}
                  <span class="award-sealed-pill mt-3">Unlocks after Finals</span>
                {/if}
              </div>
            {:else}
              <div
                class="mt-4 flex flex-1 flex-col {featured
                  ? 'gap-4 lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-center lg:gap-6'
                  : 'gap-3.5'}"
              >
                <div class="flex min-w-0 items-center gap-3.5 {featured ? 'sm:gap-4' : ''}">
                  <div class="relative shrink-0">
                    <div
                      class="award-medallion {featured
                        ? 'h-24 w-24 sm:h-28 sm:w-28'
                        : 'h-[76px] w-[76px] sm:h-20 sm:w-20'}"
                    >
                      <div class="award-portrait-crop">
                        <FullCourtPortrait
                          player={winner.player}
                          {art}
                          size="fill"
                          eager={featured}
                        />
                      </div>
                    </div>
                    {#if team !== null && art !== null}
                      <span
                        class="award-team-chip {featured ? 'h-7 w-7' : 'h-6 w-6'}"
                        aria-hidden="true"
                      >
                        <TeamLogo
                          manifest={art.manifest}
                          franchiseId={team.franchiseId}
                          teamExternalId={team.teamExternalId}
                          className="h-full w-full"
                        />
                      </span>
                    {/if}
                  </div>

                  <div class="min-w-0 flex-1">
                    <p
                      class="font-display leading-[0.95] font-extrabold tracking-tight uppercase {featured
                        ? 'text-2xl sm:text-3xl'
                        : 'text-xl sm:text-[1.45rem]'}"
                    >
                      <span class="block truncate">{winner.player.displayName}</span>
                    </p>
                    <p
                      class="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground"
                    >
                      <span class="truncate font-medium text-foreground/85">
                        {winner.player.teamName}
                      </span>
                      {#if posText}
                        <span class="text-line-strong" aria-hidden="true">·</span>
                        <span class="font-mono text-[10px] font-semibold uppercase">{posText}</span>
                      {/if}
                      <span class="text-line-strong" aria-hidden="true">·</span>
                      <span class="font-mono text-[10px] tabular-nums">
                        {winner.player.games} GP
                      </span>
                    </p>
                    {#if featured && winner.summary}
                      <p
                        class="mt-2 truncate font-mono text-[11px] text-muted-foreground tabular-nums"
                      >
                        {winner.summary}
                      </p>
                    {/if}
                  </div>
                </div>

                <div class="flex flex-col gap-2.5 {featured ? '' : 'mt-auto'}">
                  <dl class="award-stats" data-featured={featured}>
                    {#each statTilesFor(award.id, winner.player) as stat (stat.label)}
                      <div class="award-stat-cell" data-key={stat.key ?? false}>
                        <dt class="ui-micro">{stat.label}</dt>
                        <dd
                          class="award-stat-value font-display mt-0.5 leading-none font-extrabold tabular-nums {featured
                            ? 'text-2xl sm:text-[1.75rem]'
                            : 'text-2xl'}"
                        >
                          {stat.value}
                        </dd>
                      </div>
                    {/each}
                  </dl>

                  {#if runnerUps.length > 0}
                    <ol class="flex flex-col gap-1.5" aria-label={`${award.title} runners-up`}>
                      {#each runnerUps as runnerUp, idx (runnerUp.player.playerId + runnerUp.player.teamId)}
                        {@const runnerIsUser = runnerUp.player.teamId === userTeamId}
                        <li
                          class="award-runner flex items-center gap-2.5 rounded-lg border px-2.5 py-1.5"
                          data-user={runnerIsUser}
                        >
                          <span class="award-rank" data-place={idx + 2} aria-hidden="true">
                            {idx + 2}
                          </span>
                          <span class="award-runner-portrait">
                            <FullCourtPortrait player={runnerUp.player} {art} size="fill" />
                          </span>
                          <div class="min-w-0 flex-1">
                            <p class="flex items-baseline gap-1.5 truncate text-xs">
                              <strong class={runnerIsUser ? 'text-primary' : 'text-foreground'}>
                                {runnerUp.player.displayName}
                              </strong>
                              <span
                                class="shrink-0 font-mono text-[9px] font-semibold text-muted-foreground uppercase"
                              >
                                {franchiseAbbreviation(runnerUp.player.teamId)}
                              </span>
                            </p>
                            <p class="truncate text-[11px] text-muted-foreground tabular-nums">
                              {runnerUp.summary}
                            </p>
                          </div>
                        </li>
                      {/each}
                    </ol>
                  {/if}
                </div>
              </div>
            {/if}
          </div>
        </article>
      {/each}
    </div>

    {#if awards.allLeagueFirst.length > 0}
      <div class="mt-3.5 grid gap-3.5 lg:grid-cols-2">
        {#each [{ title: 'All-League First Team', tier: 'first', players: awards.allLeagueFirst }, { title: 'All-League Second Team', tier: 'second', players: awards.allLeagueSecond }] as squad (squad.title)}
          {#if squad.players.length > 0}
            <section class="ui-panel award-team-panel overflow-hidden" data-tier={squad.tier}>
              <div class="p-3.5 sm:p-4">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <span class="award-team-dot" aria-hidden="true"></span>
                    <p class="ui-label">{squad.title}</p>
                  </div>
                  <p class="ui-micro">{squad.players.length} named</p>
                </div>
                <ol class="mt-3 flex flex-col gap-1.5">
                  {#each squad.players as player, idx (player.playerId + player.teamId)}
                    {@const isTeamUser = player.teamId === userTeamId}
                    {@const teamIdentity = art === null ? null : art.teamFor(player.teamId)}
                    {@const pos = positionLabel(player)}
                    <li
                      class="award-team-row flex items-center gap-2.5 rounded-lg border px-2.5 py-2"
                      data-user={isTeamUser}
                    >
                      <span class="award-team-rank" aria-hidden="true">
                        {idx + 1}
                      </span>
                      <span class="award-runner-portrait">
                        <FullCourtPortrait {player} {art} size="fill" />
                      </span>
                      <div class="min-w-0 flex-1">
                        <p class="flex items-center gap-1.5 truncate text-xs">
                          <strong class={isTeamUser ? 'text-primary' : 'text-foreground'}>
                            {player.displayName}
                          </strong>
                          {#if pos}
                            <span
                              class="hidden shrink-0 rounded bg-surface-3 px-1 py-px font-mono text-[9px] font-semibold text-muted-foreground uppercase sm:inline"
                            >
                              {pos}
                            </span>
                          {/if}
                        </p>
                        <p
                          class="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground"
                        >
                          {#if teamIdentity !== null && art !== null}
                            <TeamLogo
                              manifest={art.manifest}
                              franchiseId={teamIdentity.franchiseId}
                              teamExternalId={teamIdentity.teamExternalId}
                              className="h-3 w-3 shrink-0"
                            />
                          {/if}
                          <span class="truncate">{player.teamName}</span>
                        </p>
                      </div>
                      <span
                        class="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums"
                      >
                        <strong class="font-semibold text-foreground"
                          >{player.ppg.toFixed(1)}</strong
                        >p
                        <span class="text-line-strong"> · </span>{player.rpg.toFixed(1)}r
                        <span class="text-line-strong"> · </span>{player.apg.toFixed(1)}a
                      </span>
                    </li>
                  {/each}
                </ol>
              </div>
            </section>
          {/if}
        {/each}
      </div>
    {/if}
  {/if}
</Panel>

<style>
  .award-card {
    --award-tone: var(--color-accent);
    position: relative;
    border-color: color-mix(in srgb, var(--award-tone) 24%, var(--color-line-soft));
    background:
      radial-gradient(
        105% 80% at 0% 0%,
        color-mix(in srgb, var(--award-tone) 11%, transparent),
        transparent 58%
      ),
      var(--ui-panel-bg);
  }

  .award-card::before {
    content: '';
    position: absolute;
    inset-inline: 0;
    top: 0;
    height: 2px;
    background: linear-gradient(
      90deg,
      var(--award-tone),
      color-mix(in srgb, var(--award-tone) 32%, transparent) 55%,
      transparent
    );
    opacity: 0.9;
  }

  .award-card[data-award='dpoy'] {
    --award-tone: var(--color-opponent);
  }

  .award-card[data-award='sixth-man'] {
    --award-tone: var(--color-positive);
  }

  .award-card[data-award='scoring-champ'] {
    --award-tone: var(--color-primary);
  }

  .award-card[data-award='mvp'],
  .award-card[data-award='finals-mvp'] {
    --award-tone: var(--color-accent);
  }

  .award-card[data-featured='true'] {
    border-color: color-mix(in srgb, var(--award-tone) 42%, var(--color-line-soft));
    background:
      radial-gradient(
        90% 110% at 8% 15%,
        color-mix(in srgb, var(--award-tone) 16%, transparent),
        transparent 60%
      ),
      var(--ui-panel-bg);
  }

  .award-card[data-sealed='true'] {
    border-color: color-mix(in srgb, var(--award-tone) 22%, var(--color-line-soft));
    background:
      radial-gradient(
        80% 70% at 50% 45%,
        color-mix(in srgb, var(--award-tone) 9%, transparent),
        transparent 70%
      ),
      var(--ui-panel-bg);
  }

  .award-icon {
    display: grid;
    width: 2.35rem;
    height: 2.35rem;
    flex-shrink: 0;
    place-items: center;
    border: 1px solid color-mix(in srgb, var(--award-tone) 38%, transparent);
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--award-tone) 14%, transparent);
    color: var(--award-tone);
  }

  .award-card[data-featured='true'] .award-icon {
    width: 2.6rem;
    height: 2.6rem;
  }

  .award-medallion {
    position: relative;
    overflow: hidden;
    padding: 3px;
    border-radius: 9999px;
    background: linear-gradient(
      145deg,
      color-mix(in srgb, var(--award-tone) 78%, white 10%),
      color-mix(in srgb, var(--award-tone) 22%, var(--color-line-strong))
    );
    box-shadow: 0 10px 24px -14px color-mix(in srgb, var(--award-tone) 70%, transparent);
  }

  .award-portrait-crop {
    position: relative;
    height: 100%;
    width: 100%;
    overflow: hidden;
    border-radius: 9999px;
    font-size: 1.25rem;
    background: radial-gradient(
      circle at 50% 25%,
      color-mix(in srgb, var(--award-tone) 24%, var(--color-surface-3)),
      var(--color-surface-2) 78%
    );
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-foreground) 12%, transparent);
  }

  .award-team-chip {
    position: absolute;
    right: -2px;
    bottom: -2px;
    display: grid;
    place-items: center;
    padding: 3px;
    border: 1.5px solid color-mix(in srgb, var(--award-tone) 45%, var(--color-line-strong));
    border-radius: 9999px;
    background: var(--color-surface-1);
    box-shadow: 0 4px 10px -2px rgb(0 0 0 / 0.45);
  }

  .award-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    overflow: hidden;
    border: 1px solid var(--color-line-soft);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--color-surface-2) 75%, transparent);
  }

  .award-stat-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 0.65rem 0.5rem;
    text-align: center;
  }

  .award-stat-cell + .award-stat-cell {
    border-left: 1px solid var(--color-line-soft);
  }

  .award-stat-cell[data-key='true'] .award-stat-value {
    color: var(--award-tone);
  }

  .award-runner {
    border-color: var(--color-line-soft);
    background: color-mix(in srgb, var(--color-surface-1) 82%, var(--color-surface-2));
  }

  .award-runner[data-user='true'],
  .award-team-row[data-user='true'] {
    border-color: color-mix(in srgb, var(--color-primary) 42%, var(--color-line-soft));
    background: color-mix(in srgb, var(--color-primary) 7%, var(--color-surface-1));
  }

  .award-rank {
    display: grid;
    width: 1.35rem;
    height: 1.35rem;
    flex-shrink: 0;
    place-items: center;
    border: 1px solid var(--color-line-strong);
    border-radius: 9999px;
    background: var(--color-surface-2);
    color: var(--color-muted-foreground);
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1;
  }

  .award-runner-portrait {
    display: block;
    width: 2rem;
    height: 2rem;
    flex-shrink: 0;
    overflow: hidden;
    border-radius: 9999px;
    font-size: 0.625rem;
    background: var(--color-surface-3);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-foreground) 12%, transparent);
  }

  .award-sealed {
    padding: 1.75rem 1.25rem;
    border: 1px dashed color-mix(in srgb, var(--award-tone) 32%, var(--color-line-strong));
    border-radius: 0.75rem;
    background: color-mix(in srgb, var(--color-surface-2) 45%, transparent);
  }

  .award-seal-emblem {
    position: relative;
    display: grid;
    width: 4.5rem;
    height: 4.5rem;
    place-items: center;
  }

  .award-seal-ring {
    display: grid;
    width: 4.25rem;
    height: 4.25rem;
    place-items: center;
    border: 1px solid color-mix(in srgb, var(--award-tone) 42%, transparent);
    border-radius: 9999px;
    background: radial-gradient(
      circle at 50% 30%,
      color-mix(in srgb, var(--award-tone) 24%, transparent),
      color-mix(in srgb, var(--color-surface-2) 85%, transparent) 78%
    );
    color: var(--award-tone);
    box-shadow: 0 0 0 6px color-mix(in srgb, var(--award-tone) 7%, transparent);
  }

  .award-seal-lock {
    position: absolute;
    right: 0;
    bottom: 0;
    display: grid;
    width: 1.45rem;
    height: 1.45rem;
    place-items: center;
    border: 1.5px solid var(--color-surface-1);
    border-radius: 9999px;
    background: var(--color-surface-3);
    color: var(--color-muted-foreground);
  }

  .award-sealed-pill {
    padding: 0.25rem 0.65rem;
    border: 1px solid color-mix(in srgb, var(--award-tone) 34%, transparent);
    border-radius: 9999px;
    background: color-mix(in srgb, var(--award-tone) 10%, transparent);
    color: var(--award-tone);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .award-team-panel {
    --team-tone: var(--color-muted-foreground);
    position: relative;
    border-color: color-mix(in srgb, var(--team-tone) 24%, var(--color-line-soft));
  }

  .award-team-panel[data-tier='first'] {
    --team-tone: var(--color-accent);
    background:
      radial-gradient(
        90% 70% at 0% 0%,
        color-mix(in srgb, var(--color-accent) 9%, transparent),
        transparent 55%
      ),
      var(--ui-panel-bg);
  }

  .award-team-panel[data-tier='first'] .ui-label {
    color: var(--color-accent);
  }

  .award-team-dot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 9999px;
    background: var(--team-tone);
  }

  .award-team-row {
    border-color: var(--color-line-soft);
    background: color-mix(in srgb, var(--color-surface-1) 82%, var(--color-surface-2));
  }

  .award-team-rank {
    width: 1.15rem;
    flex-shrink: 0;
    color: var(--color-muted-foreground);
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 800;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  .award-team-panel[data-tier='first'] .award-team-rank {
    color: var(--color-accent);
  }
</style>
