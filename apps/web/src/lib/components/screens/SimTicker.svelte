<script module lang="ts">
  export interface SimTickerItem {
    readonly gameId: string;
    readonly slot: number;
    readonly opponentTeamId: string;
    readonly userHome: boolean;
    readonly scoreLabel: string;
    readonly won: boolean;
    readonly record: { readonly wins: number; readonly losses: number };
  }
</script>

<script lang="ts">
  import { franchiseAbbreviation, type HoopRushManifest } from '@hoop-rush/data-contracts';
  import { flip } from 'svelte/animate';
  import { onMount } from 'svelte';
  import { franchiseIdentityOf } from '#lib/branding.js';
  import { recordLabel } from '#lib/format.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';

  let {
    ticks,
    userTeamId,
    teams,
    manifest,
    ariaLabel = 'Recent simulated results',
  }: {
    ticks: readonly SimTickerItem[];
    userTeamId: string;
    teams: ReadonlyMap<string, { readonly displayName: string }>;
    manifest: HoopRushManifest | null;
    ariaLabel?: string;
  } = $props();

  let flipDuration = $state(220);

  onMount(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => {
      flipDuration = query.matches ? 0 : 220;
    };
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  });

  const identityOf = (teamId: string) =>
    manifest === null ? null : franchiseIdentityOf(manifest, teamId);
  const abbreviationOf = (teamId: string) =>
    identityOf(teamId)?.abbreviation ?? franchiseAbbreviation(teamId);
  const nameOf = (teamId: string) => teams.get(teamId)?.displayName ?? teamId;
</script>

{#if ticks.length > 0}
  <ul class="sim-ticker" aria-label={ariaLabel}>
    {#each ticks as tick (tick.gameId)}
      <li animate:flip={{ duration: flipDuration }}>
        <div class="sim-tick" data-result={tick.won ? 'win' : 'loss'}>
          <div class="sim-tick-meta">
            <span>G{tick.slot}</span>
            <span class="sim-tick-matchup">
              {tick.userHome ? 'vs' : 'at'}
              {abbreviationOf(tick.opponentTeamId)}
            </span>
            <span class="sim-tick-outcome">{tick.won ? 'W' : 'L'}</span>
            <span>{recordLabel(tick.record.wins, tick.record.losses)}</span>
          </div>
          <div class="sim-tick-score">
            <span class="sim-tick-side">
              {#if manifest !== null && identityOf(userTeamId) !== null}
                {@const identity = identityOf(userTeamId)}
                <TeamLogo
                  {manifest}
                  franchiseId={identity!.franchiseId}
                  teamExternalId={identity!.teamExternalId}
                  alt=""
                  className="size-6"
                />
              {/if}
              <span class="sim-tick-abbr" title={nameOf(userTeamId)}>
                {abbreviationOf(userTeamId)}
              </span>
            </span>
            <span class="font-display sim-tick-points">{tick.scoreLabel}</span>
            <span class="sim-tick-side sim-tick-side--away">
              <span class="sim-tick-abbr" title={nameOf(tick.opponentTeamId)}>
                {abbreviationOf(tick.opponentTeamId)}
              </span>
              {#if manifest !== null && identityOf(tick.opponentTeamId) !== null}
                {@const identity = identityOf(tick.opponentTeamId)}
                <TeamLogo
                  {manifest}
                  franchiseId={identity!.franchiseId}
                  teamExternalId={identity!.teamExternalId}
                  alt=""
                  className="size-6"
                />
              {/if}
            </span>
          </div>
        </div>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .sim-ticker {
    display: flex;
    gap: 0.5rem;
    margin-top: 0.75rem;
    overflow-x: auto;
    padding-bottom: 0.25rem;
    scrollbar-width: none;
  }

  .sim-ticker::-webkit-scrollbar {
    display: none;
  }

  .sim-ticker > li {
    display: flex;
    flex: 1 0 11rem;
    min-width: 11rem;
    max-width: 16rem;
  }

  .sim-tick {
    width: 100%;
    border: 1px solid var(--color-line-soft);
    border-left: 3px solid var(--color-line-strong);
    border-radius: 0.625rem;
    background: var(--color-surface-2);
    padding: 0.5rem 0.625rem;
    animation: tick-enter 300ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .sim-tick[data-result='win'] {
    border-left-color: var(--color-positive);
  }

  .sim-tick[data-result='loss'] {
    border-left-color: var(--color-negative);
  }

  .sim-tick-meta,
  .sim-tick-score {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .sim-tick-meta {
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .sim-tick-matchup {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sim-tick-outcome {
    font-weight: 700;
  }

  .sim-tick[data-result='win'] .sim-tick-outcome {
    color: var(--color-positive);
  }

  .sim-tick[data-result='loss'] .sim-tick-outcome {
    color: var(--color-negative);
  }

  .sim-tick-score {
    margin-top: 0.25rem;
    justify-content: space-between;
  }

  .sim-tick-side {
    display: inline-flex;
    flex: 1;
    align-items: center;
    gap: 0.25rem;
    min-width: 0;
  }

  .sim-tick-side--away {
    justify-content: flex-end;
  }

  .sim-tick-abbr {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sim-tick-points {
    font-size: 1rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  @keyframes tick-enter {
    from {
      opacity: 0;
      transform: translateX(-18px);
    }

    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .sim-tick {
      animation: none;
    }
  }
</style>
