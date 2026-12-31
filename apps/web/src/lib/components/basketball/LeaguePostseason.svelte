<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { Snippet } from 'svelte';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import ChampionshipBanner from '#lib/components/screens/ChampionshipBanner.svelte';
  import PlayoffGameRow from '#lib/components/screens/PlayoffGameRow.svelte';
  import PlayoffSeriesWins from '#lib/components/screens/PlayoffSeriesWins.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { BracketTeamIdentity } from './playoff-bracket.js';
  import type { LeagueSeriesGame, LeagueSeriesView } from './league-postseason.js';

  let {
    eyebrow,
    headline,
    message,
    ariaLabel,
    seedLabel = null,
    seedMuted = false,
    championUser = null,
    otherChampion = null,
    series = null,
    seriesFallback = null,
    manifest = null,
    userTeamId = null,
    teamNameOf,
    teamSeedOf,
    teamIdentityOf,
    winsNeeded = 4,
    onTeamSelect = null,
    onGameSelect = null,
    beforeActions = null,
    actions = null,
    children = null,
  }: {
    eyebrow: string;
    headline: string;
    message: string;
    ariaLabel: string;
    seedLabel?: string | null;
    seedMuted?: boolean;
    championUser?: {
      readonly teamName: string;
      readonly label: string;
      readonly celebrate?: boolean;
    } | null;
    otherChampion?: Snippet | null;
    series?: LeagueSeriesView | null;
    seriesFallback?: Snippet | null;
    manifest?: HoopRushManifest | null;
    userTeamId?: string | null;
    teamNameOf: (teamId: string) => string;
    teamSeedOf: (teamId: string) => number;
    teamIdentityOf: (teamId: string) => BracketTeamIdentity | null;
    winsNeeded?: number;
    onTeamSelect?: ((teamId: string) => void) | null;
    onGameSelect?: ((game: LeagueSeriesGame) => void) | null;
    beforeActions?: Snippet | null;
    actions?: Snippet | null;
    children?: Snippet | null;
  } = $props();

  const sides = $derived(
    series === null
      ? []
      : [
          { teamId: series.highTeamId, wins: series.highWins },
          { teamId: series.lowTeamId, wins: series.lowWins },
        ],
  );
  const gamesNewestFirst = $derived(series === null ? [] : [...series.games].reverse());
</script>

<section class="league-postseason" aria-label={ariaLabel}>
  <header class="league-postseason-hero">
    <div class="min-w-0">
      <p class="ui-label">{eyebrow}</p>
      <h1 class="league-postseason-title">{headline}</h1>
      {#if message !== ''}
        <p class="mt-2 max-w-2xl text-sm text-muted-foreground">{message}</p>
      {/if}
    </div>
    {#if seedLabel !== null}
      <span class="seed-pill" data-tone={seedMuted ? 'muted' : undefined}>{seedLabel}</span>
    {/if}
  </header>

  {#if championUser !== null}
    <ChampionshipBanner
      team={championUser.teamName}
      label={championUser.label}
      celebrate={championUser.celebrate ?? true}
    />
  {:else if otherChampion !== null}
    {@render otherChampion()}
  {/if}

  {@render beforeActions?.()}

  {#if actions !== null}
    <Panel padding="none" class="p-4 sm:p-5" aria-label="Postseason action">
      {@render actions()}
    </Panel>
  {/if}

  {#if series !== null}
    <section class="series-panel" aria-label="Your playoff series">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="ui-label text-accent">{series.roundLabel} · {series.statusLabel}</p>
        <p class="font-mono text-[11px] text-muted-foreground uppercase">
          Best of seven · First to {winsNeeded}
        </p>
      </div>

      <div class="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
        {#each sides as side, index (side.teamId)}
          {@const identity = teamIdentityOf(side.teamId)}
          {@const won = side.wins >= winsNeeded}
          {@const isUser = side.teamId === userTeamId}
          <div
            class="series-side {isUser ? 'series-side-user' : ''} {index === 1
              ? 'sm:order-3 sm:text-right'
              : ''}"
          >
            {#if identity !== null && manifest !== null}
              <TeamLogo
                {manifest}
                franchiseId={identity.franchiseId}
                teamExternalId={identity.teamExternalId}
                alt=""
                className="h-8 w-8 {index === 1 ? 'sm:order-2' : ''}"
              />
            {:else}
              <span class="h-8 w-8 shrink-0 rounded-md bg-surface-3" aria-hidden="true"></span>
            {/if}
            <div class="min-w-0 flex-1">
              <p class="font-mono text-[11px] text-muted-foreground uppercase">
                Seed {teamSeedOf(side.teamId)}
              </p>
              {#if onTeamSelect !== null}
                <Button
                  variant="surface"
                  class="block min-w-0 max-w-full truncate text-left text-sm font-bold outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring {index ===
                  1
                    ? 'sm:ml-auto sm:text-right'
                    : ''}"
                  title={teamNameOf(side.teamId)}
                  onclick={() => onTeamSelect(side.teamId)}
                >
                  {teamNameOf(side.teamId)}
                </Button>
              {:else}
                <p class="truncate text-sm font-bold" title={teamNameOf(side.teamId)}>
                  {teamNameOf(side.teamId)}
                </p>
              {/if}
              {#if won}
                <p class="font-mono text-[11px] font-bold text-positive uppercase">Series won</p>
              {/if}
            </div>
            <div class="shrink-0 text-center">
              <PlayoffSeriesWins wins={side.wins} {won} />
            </div>
          </div>
          {#if index === 0}
            <span
              class="hidden text-center font-mono text-[11px] text-muted-foreground uppercase sm:order-2 sm:block"
            >
              vs
            </span>
          {/if}
        {/each}
      </div>

      {#if gamesNewestFirst.length > 0}
        <ol class="mt-4 flex flex-col gap-1.5" aria-label="Games in your playoff series">
          {#each gamesNewestFirst as game, index (game.gameId)}
            <PlayoffGameRow
              ordinal={game.ordinal}
              home={game.userHome}
              won={game.won}
              latest={index === 0}
            >
              {#snippet score()}
                {#if onGameSelect !== null}
                  <Button
                    variant="surface"
                    class="font-display ml-auto rounded text-lg font-extrabold tabular-nums outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                    onclick={() => onGameSelect(game)}
                  >
                    {game.userPoints ?? '—'}–{game.opponentPoints ?? '—'}
                  </Button>
                {:else}
                  <span class="font-display ml-auto text-lg font-extrabold tabular-nums">
                    {game.userPoints ?? '—'}–{game.opponentPoints ?? '—'}
                  </span>
                {/if}
              {/snippet}
              {#if game.flagLabel}
                <span class="font-mono text-[11px] text-muted-foreground uppercase">
                  {game.flagLabel}
                </span>
              {/if}
            </PlayoffGameRow>
          {/each}
        </ol>
      {/if}
    </section>
  {:else}
    {@render seriesFallback?.()}
  {/if}

  {@render children?.()}
</section>

<style>
  .league-postseason {
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
    --league-panel: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface-1));
  }

  .league-postseason-hero {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.1rem;
    border: 1px solid color-mix(in srgb, var(--color-accent) 26%, var(--color-line-soft));
    border-radius: 1rem;
    background:
      radial-gradient(
        100% 140% at 0% 0%,
        color-mix(in srgb, var(--color-accent) 13%, transparent),
        transparent 62%
      ),
      linear-gradient(180deg, var(--color-surface-2), var(--color-surface-1) 78%);
  }

  .league-postseason-title {
    margin: 0.3rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.65rem, 3.4vw, 2.35rem);
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 1.02;
    text-transform: uppercase;
  }

  .seed-pill {
    padding: 0.3rem 0.7rem;
    border: 1px solid color-mix(in srgb, var(--color-accent) 42%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    color: var(--color-accent);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    animation: seed-in 320ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  .seed-pill[data-tone='muted'] {
    border-color: var(--color-line-soft);
    background: var(--color-surface-2);
    color: var(--color-muted-foreground);
  }

  .series-panel {
    padding: 1rem 1.1rem;
    border: 1px solid color-mix(in srgb, var(--color-line-strong) 80%, transparent);
    border-radius: 1rem;
    background: linear-gradient(180deg, var(--league-panel), transparent 70%), var(--color-card);
  }

  .series-side {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.7rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--color-line-soft);
    border-radius: 0.85rem;
    background: var(--color-surface-1);
  }

  .series-side-user {
    border-color: color-mix(in srgb, var(--color-primary) 55%, transparent);
    background: color-mix(in srgb, var(--color-primary) 9%, var(--color-surface-1));
  }

  @keyframes seed-in {
    from {
      transform: translateY(-4px);
      opacity: 0;
    }
    to {
      transform: none;
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .seed-pill {
      animation: none;
    }
  }
</style>
