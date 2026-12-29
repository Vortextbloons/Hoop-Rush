<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import { Award, Crown, Star, Trophy } from '@lucide/svelte';
  import RewritePlayerFace from './RewritePlayerFace.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import {
    findPlayer,
    rewriteAwards,
    teamOf,
    type RewriteAwardBoard,
  } from './rewrite-presentation.js';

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

  function isLineupAward(award: RewriteAwardBoard): boolean {
    return LINEUP_IDS.has(award.id);
  }
</script>

<div class="rw-ceremony">
  <section class="rw-ceremony-block" aria-labelledby="rw-ceremony-major-title">
    <div class="rw-ceremony-head">
      <div>
        <p class="rw-kicker">Awards ceremony</p>
        <h2 id="rw-ceremony-major-title" class="rw-ceremony-title">The envelope, please</h2>
      </div>
      <span class="rw-ceremony-count"
        ><Award size={14} aria-hidden="true" /> {awards.length} awards</span
      >
    </div>
    <div class="rw-ceremony-grid">
      {#each majorAwards as award, index (award.id)}
        {@const lineup = isLineupAward(award)}
        <article
          class="rw-award-card"
          data-decided={award.decided ? 'true' : undefined}
          data-user={award.winner?.isUserTeam ||
          award.candidates.some((candidate) => candidate.isUserTeam)
            ? 'true'
            : undefined}
          style={`--rw-award-index: ${index}`}
        >
          <div class="rw-award-head">
            <div>
              <h3 class="rw-award-title">{award.title}</h3>
              <p class="rw-award-subtitle">{award.subtitle}</p>
            </div>
            {#if award.decided && award.winner !== null}
              <span class="rw-award-seal"><Trophy size={13} aria-hidden="true" /> Winner</span>
            {:else if award.decided}
              <span class="rw-award-seal" data-pending="true">No qualifier</span>
            {:else}
              <span class="rw-award-seal" data-pending="true">Pending</span>
            {/if}
          </div>
          {#if !award.decided || award.winner === null}
            <p class="rw-award-pending">
              {award.decided
                ? 'No qualified candidates for this award in this season.'
                : award.description}
            </p>
          {:else}
            {@const winnerPlayer = findPlayer(scenario, award.winner.playerId)?.player ?? null}
            {@const winnerTeam = teamOf(scenario, award.winner.teamId)}
            <div class="rw-award-winner">
              {#if winnerPlayer !== null}
                <RewritePlayerFace player={winnerPlayer} size="xl" ring="soft" eager />
              {:else}
                {@render SparkleBadge()}
              {/if}
              <div class="rw-award-winner-copy">
                <span class="rw-award-winner-tag">
                  <RewriteTeamLogo team={winnerTeam} seasonKey={scenario.seasonKey} size="xs" />
                  {award.winner.isUserTeam ? 'Your team' : award.winner.teamName}
                </span>
                <p class="rw-award-winner-name">{award.winner.displayName}</p>
                <p class="rw-award-winner-line">{award.winner.statLine}</p>
              </div>
            </div>
            <p class="rw-award-summary">{award.winner.summary}</p>
            {#if award.finalists.length > 1}
              <div class="rw-award-finalists">
                <span class="rw-award-finalists-label">Finalists</span>
                <ul>
                  {#each award.finalists.slice(1) as finalist, rank (finalist.playerId ?? finalist.displayName + String(rank))}
                    {@const finalistPlayer =
                      findPlayer(scenario, finalist.playerId)?.player ?? null}
                    <li>
                      <span class="rw-finalist-rank">{rank + 2}</span>
                      {#if finalistPlayer !== null}
                        <RewritePlayerFace player={finalistPlayer} size="xs" />
                      {:else}
                        <span class="rw-finalist-rank" aria-hidden="true">·</span>
                      {/if}
                      <span class="rw-finalist-text">
                        <span class="rw-finalist-name-row">
                          <span class="rw-finalist-name">{finalist.displayName}</span>
                          <span class="rw-finalist-team">{finalist.teamName}</span>
                        </span>
                        <span class="rw-finalist-line">{finalist.statLine}</span>
                      </span>
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
          {/if}
        </article>
      {/each}
    </div>
  </section>

  <section class="rw-ceremony-block" aria-labelledby="rw-ceremony-teams-title">
    <div class="rw-ceremony-head">
      <div>
        <p class="rw-kicker">Positional ballots</p>
        <h2 id="rw-ceremony-teams-title" class="rw-ceremony-title">All-League honors</h2>
      </div>
      <span class="rw-ceremony-count"><Star size={14} aria-hidden="true" /> G · G · F · F · C</span>
    </div>
    <div class="rw-ceremony-teams-grid">
      {#each lineupAwards as award (award.id)}
        {#if isLineupAward(award)}
          <article class="rw-lineup-card">
            <div class="rw-award-head">
              <div>
                <h3 class="rw-award-title">{award.title}</h3>
                <p class="rw-award-subtitle">{award.subtitle}</p>
              </div>
              <span class="rw-award-seal" data-pending={!award.decided}>
                {award.decided ? 'Selected' : 'Pending'}
              </span>
            </div>
            {#if award.candidates.length === 0}
              <p class="rw-award-pending">{award.description}</p>
            {:else}
              <ol class="rw-lineup-list">
                {#each award.candidates.slice(0, 5) as candidate, index (candidate.playerId ?? candidate.displayName + String(index))}
                  {@const lineupPlayer = findPlayer(scenario, candidate.playerId)?.player ?? null}
                  <li data-user={candidate.isUserTeam ? 'true' : undefined}>
                    <span class="rw-lineup-slot">{SLOT_LABELS[index] ?? ''}</span>
                    {#if lineupPlayer !== null}
                      <RewritePlayerFace player={lineupPlayer} size="sm" ring="soft" />
                    {:else}
                      <span class="rw-lineup-slot" aria-hidden="true">·</span>
                    {/if}
                    <span class="rw-lineup-copy">
                      <strong>{candidate.displayName}</strong>
                      <span>{candidate.teamName} · {candidate.statLine}</span>
                    </span>
                    <span class="rw-lineup-score">{candidate.score.toFixed(1)}</span>
                  </li>
                {/each}
              </ol>
            {/if}
          </article>
        {/if}
      {/each}
    </div>
  </section>
</div>

{#snippet SparkleBadge()}
  <Crown size={18} aria-hidden="true" />
{/snippet}

<style>
  .rw-kicker {
    margin: 0;
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .rw-ceremony {
    display: grid;
    gap: 1.35rem;
  }

  .rw-ceremony-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    margin-bottom: 0.8rem;
  }

  .rw-ceremony-title {
    margin: 0.2rem 0 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: clamp(1.7rem, 3vw, 2.3rem);
    font-weight: 800;
    letter-spacing: 0.012em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-ceremony-count {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: #9eacba;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .rw-ceremony-grid {
    display: grid;
    gap: 0.75rem;
  }

  @media (min-width: 720px) {
    .rw-ceremony-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1180px) {
    .rw-ceremony-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .rw-award-card,
  .rw-lineup-card {
    min-width: 0;
    padding: 0.9rem 0.95rem;
    border: 1px solid #26323e;
    border-radius: 0.7rem;
    background: linear-gradient(160deg, #121a22 0%, #0d141b 80%);
    animation: rw-award-in 420ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
    animation-delay: calc(var(--rw-award-index, 0) * 40ms);
  }

  @media (prefers-reduced-motion: reduce) {
    .rw-award-card {
      animation: none;
    }
  }

  @keyframes rw-award-in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .rw-award-card[data-decided='true'] {
    border-color: color-mix(in oklab, #e7b04b 38%, #26323e);
    background:
      radial-gradient(100% 100% at 100% 0%, rgb(231 176 75 / 0.09) 0%, transparent 52%),
      linear-gradient(160deg, #121a22 0%, #0d141b 80%);
  }

  .rw-award-card[data-user='true'] {
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--rw-accent) 45%, transparent);
  }

  .rw-award-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .rw-award-title {
    margin: 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: 0.025em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .rw-award-subtitle {
    margin: 0.22rem 0 0;
    color: #8f9eac;
    font-size: 0.71rem;
    line-height: 1.4;
  }

  .rw-award-seal {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.25rem;
    padding: 0.2rem 0.45rem;
    border: 1px solid rgb(231 176 75 / 0.45);
    border-radius: 999px;
    background: rgb(231 176 75 / 0.08);
    color: #f0cf91;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-award-seal[data-pending='true'] {
    border-color: #2d3d4b;
    background: transparent;
    color: #8192a2;
  }

  .rw-award-pending {
    margin: 0.75rem 0 0;
    color: #8192a2;
    font-size: 0.76rem;
    line-height: 1.5;
  }

  .rw-award-winner {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-top: 0.8rem;
    padding: 0.65rem 0.7rem;
    border-left: 2px solid #e7b04b;
    background: rgb(255 255 255 / 0.035);
    color: #e7b04b;
  }

  .rw-award-winner-copy {
    min-width: 0;
  }

  .rw-award-winner-tag {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-award-winner-name {
    margin: 0.18rem 0 0;
    color: #fff7e8;
    font-family: var(--font-display);
    font-size: clamp(1.45rem, 2.6vw, 1.8rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-award-winner-line {
    margin: 0.3rem 0 0;
    color: #d5dde5;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.45;
  }

  .rw-award-summary {
    margin: 0.55rem 0 0;
    color: #9eacba;
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .rw-award-finalists {
    margin-top: 0.65rem;
    padding-top: 0.55rem;
    border-top: 1px solid #1f2b36;
  }

  .rw-award-finalists-label {
    color: #8293a3;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-award-finalists ul {
    display: grid;
    gap: 0.32rem;
    margin: 0.35rem 0 0;
    padding: 0;
    list-style: none;
  }

  .rw-award-finalists li {
    display: grid;
    grid-template-columns: 1rem 1.5rem minmax(0, 1fr);
    gap: 0.4rem;
    align-items: center;
    color: #b7c3ce;
    font-size: 0.72rem;
  }

  .rw-finalist-rank {
    color: #7f90a0;
    font-family: var(--font-mono);
    font-size: 0.58rem;
  }

  .rw-finalist-text {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }

  .rw-finalist-name-row {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.15rem 0.4rem;
    min-width: 0;
  }

  .rw-finalist-name {
    overflow: hidden;
    color: #e7edf2;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-finalist-team {
    color: #8f9eac;
    font-size: 0.66rem;
  }

  .rw-finalist-line {
    color: #8293a3;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    line-height: 1.4;
  }

  .rw-ceremony-teams-grid {
    display: grid;
    gap: 0.75rem;
  }

  @media (min-width: 900px) {
    .rw-ceremony-teams-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .rw-lineup-list {
    display: grid;
    gap: 0.5rem;
    margin: 0.75rem 0 0;
    padding: 0;
    list-style: none;
  }

  .rw-lineup-list li {
    display: grid;
    grid-template-columns: 1.45rem 2.25rem minmax(0, 1fr) auto;
    gap: 0.45rem;
    align-items: center;
  }

  .rw-lineup-list li[data-user='true'] .rw-lineup-copy strong {
    color: #fff;
  }

  .rw-lineup-slot {
    display: grid;
    place-items: center;
    height: 1.35rem;
    border-radius: 0.25rem;
    background: #1a2631;
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
  }

  .rw-lineup-copy {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }

  .rw-lineup-copy strong {
    overflow: hidden;
    color: #f3efe6;
    font-size: 0.8rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-lineup-copy span {
    overflow: hidden;
    color: #8f9eac;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-lineup-score {
    color: #b7c3ce;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-variant-numeric: tabular-nums;
  }
</style>
