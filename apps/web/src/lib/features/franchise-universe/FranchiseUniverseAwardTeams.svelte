<script lang="ts">
  import type { UniverseHonorTeam, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import { Shield, Sparkles, Star } from '@lucide/svelte';
  import { flip } from 'svelte/animate';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    compactStatLine,
    slotLabelForHonorTeam,
    type UniverseAllStarConferenceGroup,
  } from './universe-awards.js';
  import { flipDurationMs } from './universe-motion.js';
  import { teamMetaFromMap } from './universe-presentation-teams.js';

  const flipDuration = flipDurationMs();

  let {
    allStars = [],
    allLeagueTeams = [],
    otherTeams = [],
    teamById,
    userTeamId,
    seasonKey,
    regularFinal = false,
    allStarsFinal = false,
    compact = false,
    showAllStars = true,
    showAllLeague = true,
  }: {
    allStars?: readonly UniverseAllStarConferenceGroup[];
    allLeagueTeams?: readonly UniverseHonorTeam[];
    otherTeams?: readonly UniverseHonorTeam[];
    teamById: ReadonlyMap<string, FranchiseUniverseTeam>;
    userTeamId: string;
    seasonKey: string;
    regularFinal?: boolean;
    allStarsFinal?: boolean;
    compact?: boolean;
    showAllStars?: boolean;
    showAllLeague?: boolean;
  } = $props();

  const lineupTeams = $derived([...allLeagueTeams, ...otherTeams]);
</script>

{#if showAllStars && allStars.length > 0}
  <section class="grid gap-3" aria-label="All-Star rosters by conference">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <Star size={16} class="hs-gold-text" aria-hidden="true" />
        <h3 class="hs-heading text-[var(--hs-ink)]">All-Star selections</h3>
      </div>
      <span class="hs-badge-stamp">
        <Badge tone={allStarsFinal ? 'accent' : 'neutral'}>
          {allStarsFinal ? 'Selected' : 'Live ballot'}
        </Badge>
      </span>
    </div>

    <div class="grid gap-3 min-[900px]:grid-cols-2">
      {#each allStars as group (group.conference)}
        <article
          class="hs-team-card"
          data-conference={group.conference}
          data-compact={compact ? 'true' : undefined}
        >
          <header class="hs-team-head">
            <div>
              <h4
                class="hs-team-title m-0 font-display font-extrabold uppercase text-[var(--hs-ink)]"
              >
                {group.label}
              </h4>
              <p class="hs-team-sub">
                {group.starters.length} starters, {group.reserves.length} reserves
              </p>
            </div>
            <span
              class="hs-conf-tag inline-flex items-center font-bold text-[var(--hs-ink)]"
              data-conference={group.conference}
            >
              {group.conference === 'east' ? 'East' : 'West'}
            </span>
          </header>

          {#if group.starters.length > 0}
            <div class="grid gap-1.5">
              <p class="hs-group-label m-0 font-bold text-[var(--hs-dim)]">Starters</p>
              <ol class="hs-roster-list" data-tier="starter">
                {#each group.starters as player, i (player.playerId ?? `${group.conference}-s-${i}`)}
                  {@const meta = teamMetaFromMap(teamById, player.teamId, player.teamName)}
                  {@const isUser = player.teamId === userTeamId}
                  <li
                    animate:flip={{ duration: flipDuration }}
                    data-user={isUser ? 'true' : undefined}
                    style={`--row-accent:${meta.colors.primary};--row-i:${i};`}
                  >
                    <span
                      class="hs-slot-chip grid place-items-center font-mono hs-type-label font-extrabold"
                      data-tier="starter"
                    >
                      {['G', 'G', 'F', 'F', 'C'][i] ?? 'S'}
                    </span>
                    <div class="hs-face-sm">
                      <PlayerPortrait
                        playerId={player.playerId ?? ''}
                        displayName={player.displayName ?? 'Player'}
                        variant="circle"
                      />
                    </div>
                    <div class="min-w-0 grid gap-0.5">
                      <div class="flex min-w-0 items-baseline gap-1.5">
                        <strong class="truncate hs-type-body font-bold text-[var(--hs-ink)]">
                          {player.displayName ?? '—'}
                        </strong>
                        <span
                          class="shrink-0 font-mono hs-type-label font-bold text-[var(--hs-dim)]"
                        >
                          {meta.abbr}
                        </span>
                        {#if isUser}
                          <span
                            class="hs-user-dot inline-flex flex-none items-center hs-type-micro font-bold"
                            title="Your franchise">You</span
                          >
                        {/if}
                      </div>
                      <span class="truncate hs-type-label text-[var(--hs-muted)] tabular-nums">
                        {compactStatLine(player.statLine)}
                      </span>
                    </div>
                    <TeamLogo team={meta.identity} {seasonKey} size="xs" />
                  </li>
                {/each}
              </ol>
            </div>
          {/if}

          {#if group.reserves.length > 0}
            <div class="grid gap-1.5">
              <p class="hs-group-label m-0 font-bold text-[var(--hs-dim)]">Reserves</p>
              <ol class="hs-roster-list" data-tier="reserve">
                {#each group.reserves as player, i (player.playerId ?? `${group.conference}-r-${i}`)}
                  {@const meta = teamMetaFromMap(teamById, player.teamId, player.teamName)}
                  {@const isUser = player.teamId === userTeamId}
                  <li
                    animate:flip={{ duration: flipDuration }}
                    data-user={isUser ? 'true' : undefined}
                    style={`--row-accent:${meta.colors.primary};--row-i:${group.starters.length + i};`}
                  >
                    <span
                      class="hs-slot-chip grid place-items-center font-mono hs-type-label font-extrabold"
                      data-tier="reserve">R</span
                    >
                    <div class="hs-face-sm">
                      <PlayerPortrait
                        playerId={player.playerId ?? ''}
                        displayName={player.displayName ?? 'Player'}
                        variant="circle"
                      />
                    </div>
                    <div class="min-w-0 grid gap-0.5">
                      <div class="flex min-w-0 items-baseline gap-1.5">
                        <strong class="truncate hs-type-ui font-semibold text-[var(--hs-ink)]">
                          {player.displayName ?? '—'}
                        </strong>
                        <span
                          class="shrink-0 font-mono hs-type-label font-bold text-[var(--hs-dim)]"
                        >
                          {meta.abbr}
                        </span>
                        {#if isUser}
                          <span
                            class="hs-user-dot inline-flex flex-none items-center hs-type-micro font-bold"
                            title="Your franchise">You</span
                          >
                        {/if}
                      </div>
                      <span class="truncate hs-type-label text-[var(--hs-muted)] tabular-nums">
                        {compactStatLine(player.statLine)}
                      </span>
                    </div>
                    <TeamLogo team={meta.identity} {seasonKey} size="xs" />
                  </li>
                {/each}
              </ol>
            </div>
          {/if}

          {#if group.starters.length === 0 && group.reserves.length === 0}
            <p class="m-0 py-3 text-xs text-[var(--hs-muted)]">No selections recorded yet.</p>
          {/if}
        </article>
      {/each}
    </div>
  </section>
{/if}

{#if showAllLeague && lineupTeams.length > 0}
  <section class="grid gap-3" aria-label="All-League positional teams">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        {#if lineupTeams.some((t) => t.id.toLowerCase().includes('defens'))}
          <Shield size={16} class="hs-gold-text" aria-hidden="true" />
        {:else}
          <Sparkles size={16} class="hs-gold-text" aria-hidden="true" />
        {/if}
        <h3 class="hs-heading text-[var(--hs-ink)]">All-League teams</h3>
      </div>
      <span class="hs-badge-stamp">
        <Badge tone={regularFinal ? 'accent' : 'neutral'}>
          {regularFinal ? 'Final' : 'Projected'}
        </Badge>
      </span>
    </div>

    <div
      class={[
        'grid gap-3',
        compact ? 'min-[760px]:grid-cols-2' : 'min-[760px]:grid-cols-2 min-[1180px]:grid-cols-3',
      ]}
    >
      {#each lineupTeams as team (team.id)}
        {@const hasUser = team.players.some((p) => p.teamId === userTeamId)}
        <article class="hs-team-card" data-user-group={hasUser ? 'true' : undefined}>
          <header class="hs-team-head">
            <div class="min-w-0">
              <h4
                class="hs-team-title m-0 font-display font-extrabold uppercase text-[var(--hs-ink)]"
              >
                {team.title}
              </h4>
              <p class="hs-team-sub">
                {team.players.length > 0
                  ? `${team.players.length} selection${team.players.length === 1 ? '' : 's'}`
                  : 'Pending qualification'}
              </p>
            </div>
            {#if hasUser}
              <Badge tone="primary">Your team</Badge>
            {/if}
          </header>

          {#if team.players.length === 0}
            <p class="m-0 py-3 text-xs text-[var(--hs-muted)]">Not enough qualified players yet.</p>
          {:else}
            <ol class="hs-roster-list" data-tier="league">
              {#each team.players as player, i (player.playerId ?? `${team.id}-${i}`)}
                {@const meta = teamMetaFromMap(teamById, player.teamId, player.teamName)}
                {@const isUser = player.teamId === userTeamId}
                <li
                  animate:flip={{ duration: flipDuration }}
                  data-user={isUser ? 'true' : undefined}
                  style={`--row-accent:${meta.colors.primary};--row-i:${i};`}
                >
                  <span
                    class="hs-slot-chip grid place-items-center font-mono hs-type-label font-extrabold"
                    data-tier="league"
                  >
                    {slotLabelForHonorTeam(team, i)}
                  </span>
                  <div class="hs-face-sm">
                    <PlayerPortrait
                      playerId={player.playerId ?? ''}
                      displayName={player.displayName ?? 'Player'}
                      variant="circle"
                    />
                  </div>
                  <div class="min-w-0 grid gap-0.5">
                    <div class="flex min-w-0 items-baseline gap-1.5">
                      <strong class="truncate hs-type-ui font-bold text-[var(--hs-ink)]">
                        {player.displayName ?? '—'}
                      </strong>
                      <span class="shrink-0 font-mono hs-type-label font-bold text-[var(--hs-dim)]">
                        {meta.abbr}
                      </span>
                      {#if isUser}
                        <span
                          class="hs-user-dot inline-flex flex-none items-center hs-type-micro font-bold"
                          title="Your franchise">You</span
                        >
                      {/if}
                    </div>
                    <span class="truncate hs-type-label text-[var(--hs-muted)] tabular-nums">
                      {compactStatLine(player.statLine)}
                    </span>
                  </div>
                  <TeamLogo team={meta.identity} {seasonKey} size="xs" />
                </li>
              {/each}
            </ol>
          {/if}
        </article>
      {/each}
    </div>
  </section>
{/if}

<style>
  .hs-team-card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    min-width: 0;
    padding: 0.95rem 1rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: linear-gradient(170deg, var(--hs-surface-2) 0%, var(--hs-surface-1) 68%);
    box-shadow: inset 0 1px 0 rgb(243 241 235 / 0.05);
    animation: hs-team-card-in 520ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
  }

  .hs-team-card:nth-child(2) {
    animation-delay: 90ms;
  }

  .hs-team-card:nth-child(3) {
    animation-delay: 180ms;
  }

  .hs-team-card::after {
    content: '';
    position: absolute;
    inset: -45% -30%;
    background: linear-gradient(
      105deg,
      transparent 40%,
      rgb(255 246 220 / 0.12) 50%,
      transparent 60%
    );
    translate: -130% 0;
    opacity: 0;
    pointer-events: none;
    animation: hs-team-card-sheen 1.15s ease-out 220ms backwards;
  }

  .hs-badge-stamp {
    display: inline-flex;
    filter: drop-shadow(0 0 8px color-mix(in oklab, var(--hs-gold) 40%, transparent));
    animation: hs-badge-stamp 560ms cubic-bezier(0.34, 1.56, 0.64, 1) 120ms both;
  }

  .hs-team-card[data-conference='east'] {
    background:
      radial-gradient(65% 80% at 100% 0%, rgb(59 130 246 / 0.14) 0%, transparent 65%),
      linear-gradient(170deg, var(--hs-surface-2) 0%, var(--hs-surface-1) 70%);
  }

  .hs-team-card[data-conference='west'] {
    background:
      radial-gradient(65% 80% at 100% 0%, rgb(239 68 68 / 0.12) 0%, transparent 65%),
      linear-gradient(170deg, var(--hs-surface-2) 0%, var(--hs-surface-1) 70%);
  }

  .hs-team-card[data-user-group='true'] {
    border-color: color-mix(in oklab, var(--hs-rim) 48%, var(--hs-line));
  }

  .hs-team-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
    padding-bottom: 0.55rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-team-title {
    font-size: 1.28rem;
    line-height: 0.96;
    letter-spacing: 0.01em;
  }

  .hs-team-sub {
    margin: 0.2rem 0 0;
    font-size: var(--hs-text-label);
    color: var(--hs-muted);
  }

  .hs-conf-tag {
    padding: 0.18rem 0.52rem;
    border-radius: 0.22rem;
    font-size: var(--hs-text-micro);
    background: rgb(243 241 235 / 0.08);
  }

  .hs-conf-tag[data-conference='east'] {
    background: rgb(59 130 246 / 0.2);
    color: #93c5fd;
  }

  .hs-conf-tag[data-conference='west'] {
    background: rgb(239 68 68 / 0.2);
    color: #fca5a5;
  }

  .hs-group-label {
    font-size: var(--hs-text-micro);
  }

  .hs-roster-list {
    display: grid;
    gap: 0.3rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-roster-list li {
    display: grid;
    grid-template-columns: 1.6rem 2.3rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.55rem;
    padding: 0.38rem 0.5rem;
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.54);
    border: 1px solid var(--hs-line-soft);
    animation-name: hs-team-row-in;
    animation-duration: 440ms;
    animation-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
    animation-fill-mode: backwards;
    animation-delay: calc(110ms + var(--row-i, 0) * 42ms);
  }

  .hs-roster-list[data-tier='starter'] li {
    background: rgb(255 255 255 / 0.035);
    border-color: var(--hs-line);
  }

  .hs-roster-list li[data-user='true'] {
    background: color-mix(in oklab, var(--hs-rim) 18%, rgb(8 10 14 / 0.68));
    border-color: color-mix(in oklab, var(--hs-rim) 55%, var(--hs-line));
    box-shadow: inset 3px 0 0 var(--hs-rim);
  }

  .hs-slot-chip {
    width: 1.55rem;
    height: 1.55rem;
    border-radius: 0.22rem;
    background: var(--hs-surface-3);
    color: var(--hs-gold-bright);
  }

  .hs-slot-chip[data-tier='reserve'] {
    color: var(--hs-muted);
  }

  .hs-face-sm {
    width: 2.3rem;
    height: 2.3rem;
    flex: none;
  }

  .hs-user-dot {
    padding: 0.05rem 0.35rem;
    border-radius: 0.18rem;
    background: var(--hs-rim);
    color: var(--hs-rim-ink);
    line-height: 1.25;
  }

  @media (max-width: 440px) {
    .hs-team-card {
      padding: 0.8rem 0.78rem;
    }

    .hs-roster-list li {
      grid-template-columns: 1.45rem 2.05rem minmax(0, 1fr) auto;
      gap: 0.42rem;
      padding: 0.34rem 0.4rem;
    }

    .hs-face-sm {
      width: 2.05rem;
      height: 2.05rem;
    }
  }

  @keyframes hs-team-card-in {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes hs-team-card-sheen {
    0% {
      translate: -130% 0;
      opacity: 0;
    }
    18% {
      opacity: 1;
    }
    100% {
      translate: 130% 0;
      opacity: 0;
    }
  }

  @keyframes hs-team-row-in {
    from {
      opacity: 0;
      transform: translateX(-10px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @keyframes hs-badge-stamp {
    0% {
      opacity: 0;
      transform: scale(1.65) rotate(-7deg);
    }
    100% {
      opacity: 1;
      transform: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-team-card,
    .hs-badge-stamp,
    .hs-roster-list li {
      animation: none;
    }

    .hs-team-card::after {
      display: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-team-card {
      gap: 0.854rem;
      padding: 1.159rem 1.22rem;
    }
    .hs-team-head {
      gap: 0.732rem;
      padding-bottom: 0.671rem;
    }
    .hs-team-title {
      font-size: 1.4336rem;
    }
    .hs-conf-tag {
      padding: 0.2196rem 0.6344rem;
    }
    .hs-roster-list {
      gap: 0.366rem;
    }
    .hs-roster-list li {
      gap: 0.671rem;
      padding: 0.4636rem 0.61rem;
    }
    .hs-slot-chip {
      width: 1.922rem;
      height: 1.922rem;
      font-size: 0.8731rem;
    }
    .hs-face-sm {
      width: 2.852rem;
      height: 2.852rem;
    }
    .hs-user-dot {
      padding: 0.061rem 0.427rem;
      font-size: 0.7937rem;
    }
  }
</style>
