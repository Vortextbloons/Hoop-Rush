<script lang="ts">
  import type { HavocMutationDefinition, HoopRushManifest } from '@hoop-rush/data-contracts';
  import Badge from '../../components/ui/Badge.svelte';
  import Button from '../../components/ui/Button.svelte';
  import Panel from '../../components/ui/Panel.svelte';
  import Alert from '../../components/ui/Alert.svelte';
  import PlayerPortrait from '../../components/basketball/PlayerPortrait.svelte';
  import PrecomputeBanner from '../arcade/PrecomputeBanner.svelte';
  import type { HavocController } from './havoc-controller.svelte.ts';
  import { draftToView, formatSigned, havocLineupSlots } from './havoc-view-models.ts';

  let {
    controller,
    definitions = [],
    manifest = null,
  }: { controller: HavocController; definitions?: readonly HavocMutationDefinition[]; manifest?: HoopRushManifest | null } = $props();

  const draft = $derived(controller.havocDraft);
  const view = $derived(draft ? draftToView(draft, definitions, manifest?.eras ?? null) : null);
  const slots = $derived(draft ? havocLineupSlots(draft, definitions, manifest?.eras ?? null) : []);
</script>

{#if draft && view}
  <PrecomputeBanner {controller} />

  <Panel as="section" padding="md" aria-label="Havoc mutation draft">
    <div class="draft-head">
      <div>
        <p class="round-label">{view.roundLabel} · {view.slotLabel} · {view.pickCount} picked</p>
        <h2 class="font-display text-2xl font-bold uppercase">{view.headline}</h2>
        <p class="draft-sub">
          Every card is a real player-season bent by a mutation package. Read the fine print — the downside is part of the deal.
        </p>
      </div>
      <div class="reroll-box">
        <Badge tone={view.canReroll ? 'positive' : 'neutral'}>{view.rerollUsed ? 'Reroll spent' : 'One reroll available'}</Badge>
        {#if !view.complete}
          <Button
            tone="secondary"
            size="sm"
            disabled={!view.canReroll || controller.busy}
            loading={controller.busy}
            onclick={() => controller.rerollOffer()}
            aria-label="Reroll this offer"
          >
            Reroll offer
          </Button>
        {/if}
      </div>
    </div>

    {#if controller.actionError}
      <Alert tone="danger" title="That move was rejected">{controller.actionError}</Alert>
    {/if}

    <h3 class="font-display subhead">Your five so far</h3>
    <div class="lineup" role="list" aria-label="Your mutated five">
      {#each slots as slot (slot.slotIndex)}
        <article class="slot" role="listitem" data-filled={slot.card !== null || undefined}>
          <p class="slot-req">{slot.requirement}<span class="slot-label">{slot.label}</span></p>
          {#if slot.card}
            <div class="slot-player">
              <PlayerPortrait
                displayName={slot.card.displayName}
                playerId={slot.card.playerId}
                playerVersionId={slot.card.playerVersionId ?? undefined}
                size="lg"
                decorative
              />
              <div class="min-w-0">
                <p class="slot-name">{slot.card.displayName}</p>
                <p class="slot-nick">“{slot.card.nickname}”</p>
                <p class="slot-meta">{slot.card.positionsLabel} · {slot.card.seasonLabel ?? '—'} · OVR {slot.card.overall}</p>
              </div>
            </div>
            <p class="slot-mutations">{slot.mutationNames.join(' · ') || 'No mutations'}</p>
          {:else}
            <p class="slot-empty">Empty — pick a {slot.requirement}.</p>
          {/if}
        </article>
      {/each}
    </div>

    {#if view.complete}
      <div class="lock-row">
        <p>Five mutants drafted. Locking freezes the lineup, precomputes the CPU season, and opens your 82-game year.</p>
        <Button
          tone="primary"
          loading={controller.busy}
          disabled={controller.busy || !view.canLock}
          onclick={() => controller.lockLineup()}
          aria-label="Lock lineup and start the season"
        >
          Lock lineup &amp; start season
        </Button>
      </div>
    {:else}
      <h3 class="font-display subhead">Choose your {view.slot} ({view.slotLabel})</h3>
      <ul class="offer">
        {#each view.cards as cardView (cardView.cardId)}
          <li>
            <article class="card">
              <div class="card-top">
                <PlayerPortrait
                  displayName={cardView.displayName}
                  playerId={cardView.playerId}
                  playerVersionId={cardView.playerVersionId ?? undefined}
                  size="lg"
                  decorative
                />
                <div class="min-w-0">
                  <p class="card-name">{cardView.displayName}</p>
                  <p class="card-nick">“{cardView.nickname}”</p>
                  <p class="card-meta">
                    {cardView.positionsLabel} · {cardView.seasonLabel ?? 'Unknown season'}{#if cardView.eraLabel}
                      · {cardView.eraLabel} era{/if}
                    · OVR {cardView.overall}
                  </p>
                  {#if cardView.franchiseLabel}<p class="card-meta">{cardView.franchiseLabel}</p>{/if}
                </div>
                <Badge tone="accent">{cardView.tierLabel}</Badge>
              </div>

              <ul class="mutations" aria-label={`Mutations for ${cardView.displayName}`}>
                {#each cardView.mutations as mutation (mutation.mutationId)}
                  <li>
                    <p class="mutation-name">{mutation.name} <span class="mutation-tier">{mutation.tierLabel}</span></p>
                    {#if mutation.description}<p class="mutation-desc">{mutation.description}</p>{/if}
                    {#if mutation.detail}<p class="mutation-detail">{mutation.detail}</p>{/if}
                    {#if mutation.effects.length > 0}
                      <p class="mutation-effects">{mutation.effects.join('; ')}</p>
                    {/if}
                    {#if mutation.downside}<p class="mutation-downside">Downside: {mutation.downside}</p>{/if}
                  </li>
                {/each}
              </ul>

              <div class="stat-changes" aria-label="Net stat changes">
                <p class="stat-title">Net effect · Height {cardView.heightLabel}</p>
                <p class="stat-line">
                  {#if cardView.statChanges.length === 0}
                    No net stat change
                  {:else}
                    {cardView.statChanges
                      .slice(0, 6)
                      .map((c) => `${c.label} ${formatSigned(c.delta)}`)
                      .join(' · ')}
                  {/if}
                </p>
              </div>

              <Button
                tone="primary"
                size="sm"
                disabled={controller.busy}
                loading={controller.busy}
                onclick={() => controller.pickCard(cardView.cardId)}
                aria-label={`Pick ${cardView.displayName}, ${cardView.mutationNames.join(', ')}, for ${cardView.slot}`}
              >
                Pick {cardView.displayName.split(' ').slice(-1)[0]}
              </Button>
            </article>
          </li>
        {/each}
      </ul>
    {/if}
  </Panel>
{:else}
  <Panel as="section" padding="md" aria-label="Havoc draft">
    <p class="muted">No draft is open. Start a Havoc run to roll your first offer.</p>
  </Panel>
{/if}

<style>
  .draft-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .round-label {
    margin: 0;
    color: var(--color-muted-foreground);
    font-weight: 600;
  }
  .draft-sub {
    color: var(--color-muted-foreground);
    max-width: 40rem;
    margin: 0.375rem 0 0;
  }
  .reroll-box {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    align-items: start;
  }
  .subhead {
    margin: 1.25rem 0 0.625rem;
    font-size: 1.0625rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .lineup {
    display: grid;
    gap: 0.625rem;
    grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
  }
  .slot {
    border: 1px solid var(--color-line-soft);
    border-radius: var(--ui-panel-radius);
    padding: 0.75rem;
    background: var(--color-surface-1);
    min-width: 0;
  }
  .slot[data-filled] {
    border-color: color-mix(in oklab, var(--mode-accent, var(--color-primary)) 50%, var(--color-line-soft));
  }
  .slot-req {
    margin: 0;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 1.125rem;
  }
  .slot-label {
    display: block;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-muted-foreground);
    letter-spacing: 0.04em;
  }
  .slot-player {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    margin-top: 0.5rem;
    min-width: 0;
  }
  .slot-name {
    margin: 0;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .slot-nick,
  .card-nick {
    margin: 0;
    color: var(--mode-accent, var(--color-primary));
    font-style: italic;
    font-size: 0.875rem;
  }
  .slot-meta,
  .card-meta {
    margin: 0.125rem 0 0;
    color: var(--color-muted-foreground);
    font-size: 0.8125rem;
  }
  .slot-mutations {
    margin: 0.5rem 0 0;
    font-size: 0.8125rem;
    font-weight: 600;
  }
  .slot-empty {
    color: var(--color-muted-foreground);
    margin: 0.5rem 0 0;
    font-size: 0.9375rem;
  }
  .offer {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.75rem;
    grid-template-columns: 1fr;
  }
  @media (min-width: 900px) {
    .offer {
      grid-template-columns: repeat(3, 1fr);
    }
  }
  .card {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    padding: 0.875rem;
    border: 1px solid color-mix(in oklab, var(--mode-accent, var(--color-primary)) 35%, var(--color-line-soft));
    border-radius: var(--ui-panel-radius);
    background: var(--color-surface-1);
    min-width: 0;
  }
  .card-top {
    display: flex;
    align-items: start;
    gap: 0.625rem;
  }
  .card-name {
    margin: 0;
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 1.0625rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .card-top > :last-child {
    margin-left: auto;
    flex-shrink: 0;
  }
  .mutations {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .mutations li {
    border-top: 1px solid var(--color-line-soft);
    padding-top: 0.5rem;
  }
  .mutation-name {
    margin: 0;
    font-weight: 700;
  }
  .mutation-tier {
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 600;
  }
  .mutation-desc,
  .mutation-effects,
  .mutation-downside {
    margin: 0.25rem 0 0;
    font-size: 0.875rem;
  }
  .mutation-detail {
    margin: 0.25rem 0 0;
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--mode-accent, var(--color-primary));
  }
  .mutation-downside {
    color: var(--color-muted-foreground);
  }
  .stat-changes {
    margin-top: auto;
    border-top: 1px solid var(--color-line-soft);
    padding-top: 0.5rem;
  }
  .stat-title {
    margin: 0;
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-muted-foreground);
  }
  .stat-line {
    margin: 0.25rem 0 0;
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }
  .lock-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem 1.25rem;
    margin-top: 1.25rem;
  }
  .lock-row p {
    flex: 1 1 16rem;
    margin: 0;
  }
  .muted {
    color: var(--color-muted-foreground);
  }
</style>
