<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { Trophy } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { buildUniverseDraftRecap, type DraftPickStatus, type DraftRecapPick } from './universe-draft-recap.ts';
  import { portraitByPlayerIdOf } from './universe-presentation.js';

  let { run }: { run: UniverseState } = $props();

  const recap = $derived(buildUniverseDraftRecap(run));
  const portraitByPlayerId = $derived(portraitByPlayerIdOf(run));
  let profilePlayerId = $state<string | null>(null);
  const profilePlayer = $derived(
    profilePlayerId === null ? null : (run.players.find((player) => player.playerId === profilePlayerId) ?? null),
  );

  function statusLabel(status: DraftPickStatus): string {
    switch (status) {
      case 'on-roster':
        return 'On roster';
      case 'elsewhere':
        return 'Elsewhere';
      case 'not-in-league':
        return 'Out of league';
    }
  }

  function statusTone(status: DraftPickStatus): 'positive' | 'neutral' | 'negative' {
    switch (status) {
      case 'on-roster':
        return 'positive';
      case 'elsewhere':
        return 'neutral';
      case 'not-in-league':
        return 'negative';
    }
  }

  function verdictTone(verdict: DraftRecapPick['verdict']): 'positive' | 'primary' | 'neutral' | 'negative' {
    switch (verdict) {
      case 'Steal':
      case 'Solid value':
        return 'positive';
      case 'Slight reach':
        return 'neutral';
      case 'Reach':
        return 'negative';
      case 'Fair':
        return 'primary';
    }
  }

  function developmentDelta(pick: DraftRecapPick): string | null {
    if (pick.currentOverall === null) return null;
    const delta = pick.currentOverall - pick.trueOverall;
    return `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta)} OVR`;
  }

  function openPick(pick: DraftRecapPick): void {
    if (pick.currentPlayerId !== null) profilePlayerId = pick.currentPlayerId;
  }
</script>

<Panel as="section" padding="md" class="hs-glass hs-draft-recap grid content-start gap-3" aria-label="Draft history recap">
  <header class="hs-draft-recap-head">
    <div class="min-w-0">
      <p class="hs-kicker">Draft ledger</p>
      <h3 class="hs-heading m-0 mt-0.5">Draft history recap</h3>
      <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
        Every pick made in your franchise — class by class, with current development tracking when the player is still in the league.
      </p>
    </div>
    <Badge tone={recap.totalPicks > 0 ? 'primary' : 'neutral'}>
      {recap.totalPicks}
      {recap.totalPicks === 1 ? 'pick' : 'picks'} · {recap.classes.length}
      {recap.classes.length === 1 ? 'class' : 'classes'}
    </Badge>
  </header>

  {#if recap.classes.length === 0}
    <EmptyState surface="none" title="No draft picks yet" message="Make a pick in the draft to start your franchise draft history recap." />
  {:else}
    <div class="hs-draft-classes">
      {#each recap.classes as draftClass (draftClass.draftYear)}
        <section class="hs-draft-class" aria-label={draftClass.label}>
          <header class="hs-draft-class-head">
            <div class="flex flex-wrap items-baseline gap-2">
              <strong class="hs-draft-class-year font-display font-extrabold tabular-nums">{draftClass.draftYear}</strong>
              <h4 class="m-0 font-display text-lg leading-none font-extrabold uppercase">Draft class</h4>
              <span class="text-xs text-[var(--hs-muted)]">
                {draftClass.picks.length}
                {draftClass.picks.length === 1 ? 'pick' : 'picks'}
              </span>
              {#if draftClass.classVerdict !== null}
                <span class="text-xs font-bold text-[var(--hs-gold-bright)]">{draftClass.classVerdict}</span>
              {/if}
            </div>
            {#if draftClass.bestPick !== null}
              <span class="hs-draft-best inline-flex flex-wrap items-center text-[var(--hs-muted)] hs-type-label">
                <Trophy size={11} aria-hidden="true" />
                Best pick: <strong>{draftClass.bestPick.prospectName}</strong>
                ({draftClass.bestPick.trueOverall} OVR)
              </span>
            {/if}
          </header>

          <ul class="hs-draft-picks grid m-0 p-0 list-none">
            {#each draftClass.picks as pick (pick.entryId)}
              {@const clickable = pick.currentPlayerId !== null}
              {@const delta = developmentDelta(pick)}
              <li>
                {#if clickable}
                  <Button
                    variant="surface"
                    class="hs-draft-pick"
                    aria-label={`View ${pick.prospectName} profile`}
                    aria-haspopup="dialog"
                    onclick={() => openPick(pick)}
                  >
                    {@render pickBody(pick, delta)}
                  </Button>
                {:else}
                  <div class="hs-draft-pick" data-inactive="true">
                    {@render pickBody(pick, delta)}
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>
  {/if}
</Panel>

{#snippet pickBody(pick: DraftRecapPick, delta: string | null)}
  <span class="hs-draft-pick-face" data-inactive={pick.status === 'not-in-league' ? 'true' : undefined}>
    {#if pick.currentPlayerId !== null}
      <PlayerPortrait
        playerId={pick.currentPlayerId}
        displayName={pick.prospectName}
        descriptor={portraitByPlayerId.get(pick.currentPlayerId)}
        variant="circle"
      />
    {:else}
      <span class="hs-draft-pick-fallback text-[var(--hs-muted)] font-display hs-type-ui font-extrabold" aria-hidden="true">
        {pick.prospectName
          .split(' ')
          .map((part) => part[0] ?? '')
          .join('')
          .slice(0, 2)
          .toUpperCase()}
      </span>
    {/if}
  </span>
  <span class="hs-draft-pick-id">
    <span class="hs-draft-pick-name">
      <strong>{pick.prospectName}</strong>
      <span class="hs-draft-pick-number font-mono hs-type-micro font-bold">
        {pick.round === 1 ? 'R1' : 'R2'} · #{pick.pickNumber}
      </span>
    </span>
    <span class="hs-draft-pick-meta text-[var(--hs-muted)] hs-type-label truncate">
      {pick.teamName} · {pick.seasonKey}
      {#if pick.currentAge !== null}
        · Age {pick.currentAge}{/if}
    </span>
  </span>
  <span class="hs-draft-pick-ovr">
    <strong>{pick.currentOverall ?? pick.trueOverall}</strong>
    <span>{pick.currentOverall === null ? 'draft OVR' : 'current OVR'}</span>
  </span>
  <span class="hs-draft-pick-side">
    {#if pick.verdict !== 'Fair'}
      <Badge tone={verdictTone(pick.verdict)}>{pick.verdict}</Badge>
    {/if}
    <Badge tone={statusTone(pick.status)}>{statusLabel(pick.status)}</Badge>
    <span class="hs-draft-pick-delta text-[var(--hs-dim)] hs-type-micro tabular-nums whitespace-nowrap">
      {#if delta !== null}
        {delta} vs. draft
      {:else}
        {pick.trueOverall} OVR at draft
      {/if}
    </span>
  </span>
{/snippet}

<FranchiseUniversePlayerProfileDialog {run} player={profilePlayer} onClose={() => (profilePlayerId = null)} />

<style>
  .hs-draft-recap-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem 1rem;
  }

  .hs-draft-classes {
    display: grid;
    gap: 0.9rem;
  }

  .hs-draft-class {
    display: grid;
    gap: 0.45rem;
    padding: 0.75rem 0.75rem 0.35rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius);
    background: var(--hs-surface-well);
  }

  .hs-draft-class-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.35rem 0.75rem;
    padding-bottom: 0.45rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-draft-class-year {
    font-size: 1.65rem;
    line-height: 0.9;
    color: var(--hs-gold-bright);
  }

  .hs-draft-best {
    gap: 0.3rem;
  }

  .hs-draft-best strong {
    color: var(--hs-ink);
  }

  .hs-draft-best :global(svg) {
    color: var(--hs-gold-bright);
  }

  .hs-draft-picks li {
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-draft-picks li:last-child {
    border-bottom: 0;
  }

  :global(.hs-draft-pick) {
    display: grid;
    grid-template-columns: 2.15rem minmax(0, 1fr) auto minmax(6.6rem, auto);
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    min-width: 0;
    padding: 0.45rem 0.25rem;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    touch-action: manipulation;
  }

  :global(button.hs-draft-pick) {
    cursor: pointer;
    border-radius: var(--hs-radius-sm);
  }

  :global(button.hs-draft-pick:hover) {
    background: color-mix(in oklab, var(--hs-rim) 10%, transparent);
  }

  :global(button.hs-draft-pick:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }

  .hs-draft-pick-face {
    display: grid;
    place-items: center;
    width: 2.15rem;
    height: 2.15rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: radial-gradient(circle at 50% 25%, #2a3040 0%, #12151d 85%);
  }

  .hs-draft-pick-face[data-inactive='true'] {
    opacity: 0.55;
  }

  .hs-draft-pick-id {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }

  .hs-draft-pick-name {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem;
    min-width: 0;
  }

  .hs-draft-pick-name strong {
    overflow: hidden;
    font-size: 0.86rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-draft-pick-number {
    color: var(--hs-rim-text);
  }

  .hs-draft-pick-ovr {
    display: grid;
    justify-items: end;
    gap: 0.05rem;
    line-height: 1;
  }

  .hs-draft-pick-ovr strong {
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-draft-pick-ovr span {
    color: var(--hs-dim);
    font-size: 0.55rem;
    text-transform: uppercase;
  }

  .hs-draft-pick-side {
    display: grid;
    justify-items: end;
    gap: 0.22rem;
  }

  @media (max-width: 600px) {
    :global(.hs-draft-pick) {
      grid-template-columns: 2rem minmax(0, 1fr) auto;
      gap: 0.45rem;
    }

    .hs-draft-pick-face {
      width: 2rem;
      height: 2rem;
    }

    .hs-draft-pick-side {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.hs-draft-pick) {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-draft-recap-head {
      gap: 0.732rem 1.22rem;
    }
    .hs-draft-classes {
      gap: 1.098rem;
    }
    .hs-draft-class {
      gap: 0.549rem;
      padding: 0.915rem 0.915rem 0.427rem;
    }
    .hs-draft-class-head {
      gap: 0.427rem 0.915rem;
      padding-bottom: 0.549rem;
    }
    .hs-draft-class-year {
      font-size: 1.7655rem;
    }
    .hs-draft-best {
      gap: 0.366rem;
      font-size: 0.889rem;
    }
    :global(.hs-draft-pick) {
      gap: 0.732rem;
      padding: 0.549rem 0.305rem;
    }
    .hs-draft-pick-face {
      width: 2.666rem;
      height: 2.666rem;
    }
    .hs-draft-pick-fallback {
      font-size: 0.976rem;
    }
    .hs-draft-pick-id {
      gap: 0.0976rem;
    }
    .hs-draft-pick-name {
      gap: 0.427rem;
    }
    .hs-draft-pick-name strong {
      font-size: 1.0492rem;
    }
    .hs-draft-pick-number {
      font-size: 0.8184rem;
    }
    .hs-draft-pick-meta {
      font-size: 0.889rem;
    }
    .hs-draft-pick-ovr {
      gap: 0.061rem;
    }
    .hs-draft-pick-ovr strong {
      font-size: 1.456rem;
    }
    .hs-draft-pick-ovr span {
      font-size: 0.726rem;
    }
    .hs-draft-pick-side {
      gap: 0.2684rem;
    }
    .hs-draft-pick-delta {
      font-size: 0.8184rem;
    }
  }
</style>
