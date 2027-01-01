<script lang="ts">
  import type { UniverseDraftBoardEntry, UniverseDraftBoardView, UniverseDraftPickResult, UniverseState } from '@hoop-rush/data-contracts';
  import { ArrowRight, Check, Repeat, Star } from '@lucide/svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import CardGrid from '#lib/components/ui/CardGrid.svelte';
  import { topDraftProspects } from './universe-draft-flow.js';
  import { prospectTraitLabel } from './universe-flavor.js';
  import { formatHeightInches, formatWeightLbs } from './universe-draft-presenter.ts';
  import { gradeToneOf, pairedRoleLabelOf, upsideLabelOf } from './universe-presentation-teams.ts';
  import { ownerAbbrOf } from './universe-presentation-teams.ts';

  const SKILL_ROWS = [
    ['SHO', 'shooting'],
    ['CRE', 'creation'],
    ['DEF', 'defense'],
    ['REB', 'rebounding'],
    ['ATH', 'athleticism'],
  ] as const;

  let {
    run,
    draftBoard,
    draftYear,
    onback,
    oncontinue,
    ontrade,
  }: {
    run: UniverseState;
    draftBoard: UniverseDraftBoardView;
    draftYear: number;
    onback: () => void;
    oncontinue: () => void;
    ontrade: () => void;
  } = $props();

  const firstRoundProspects = $derived(topDraftProspects(draftBoard.entries, 30));
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const pickByProspectId = $derived(new Map(draftBoard.picks.map((pick) => [pick.prospectId, pick])));
  const availableCount = $derived(draftBoard.entries.filter((entry) => !entry.drafted).length);

  function portraitIdOf(entry: UniverseDraftBoardEntry): string {
    return entry.historicalPlayerId ?? entry.scouted.prospectId;
  }

  function pickOf(entry: UniverseDraftBoardEntry): UniverseDraftPickResult | null {
    return pickByProspectId.get(entry.scouted.prospectId) ?? null;
  }

  function archetypeOf(entry: UniverseDraftBoardEntry): string {
    return entry.report?.archetypeDetail ?? pairedRoleLabelOf(entry.scouted);
  }

  function hometownOf(entry: UniverseDraftBoardEntry): string {
    return [entry.hometown, entry.country].filter((part) => part !== undefined && part !== '').join(' · ');
  }

  function blurbOf(entry: UniverseDraftBoardEntry): string {
    return entry.scoutingBio ?? entry.scouted.blurb;
  }

  function frameLabelOf(entry: UniverseDraftBoardEntry): string {
    const height = formatHeightInches(entry.heightInches);
    const weight = formatWeightLbs(entry.weightLbs);
    if (height === '—' && weight === '—') return '';
    if (height === '—') return weight;
    if (weight === '—') return height;
    return `${height} · ${weight}`;
  }

  function rankLabel(rank: number): string {
    return `#${String(rank)}`;
  }

  function cardDelay(index: number): string {
    return `${String(90 + Math.min(index, 12) * 75)}ms`;
  }
</script>

<section class="hs-class" aria-label={`First-round prospects for the ${String(draftYear)} draft`}>
  <div class="hs-class-bar">
    <div class="hs-class-bar-actions">
      <Button tone="ghost" size="md" onclick={onback}>Back to lottery</Button>
      <Button tone="secondary" size="md" onclick={ontrade}>
        <Repeat size={14} aria-hidden="true" />
        Trade for a pick
      </Button>
      <Button tone="primary" size="md" onclick={oncontinue}>
        Enter draft room
        <ArrowRight size={15} aria-hidden="true" />
      </Button>
    </div>
    <div class="hs-class-bar-stats" aria-label="Prospect board summary">
      <span><strong>{firstRoundProspects.length}</strong> first-rounders</span>
      <span><strong>{availableCount}</strong> still on the board</span>
      {#if (draftBoard.historicalProspectCount ?? 0) > 0}
        <span><strong>{draftBoard.historicalProspectCount}</strong> real prospects</span>
      {/if}
    </div>
  </div>

  {#if firstRoundProspects.length === 0}
    <div class="hs-class-empty grid text-[var(--hs-muted)] text-center">
      <strong>No prospects on the board yet</strong>
      <p>The class will appear here once the draft board finishes loading.</p>
    </div>
  {:else}
    <CardGrid columns={3} mobile={1} gap="sm" class="hs-class-grid">
      {#each firstRoundProspects as entry, index (entry.scouted.prospectId)}
        {@const s = entry.scouted}
        {@const pick = pickOf(entry)}
        {@const frame = frameLabelOf(entry)}
        <Card
          as="article"
          padding="none"
          class={`hs-class-card hs-class-enter${index === 0 ? ' hs-class-card-featured' : ''}`}
          style={`--enter-delay:${cardDelay(index)};`}
        >
          {#snippet header()}
            <div class="hs-class-card-top">
              <div class="hs-class-card-top-left">
                <span class="hs-class-card-rank">{rankLabel(index + 1)}</span>
                {#if pick !== null}
                  <span class="hs-class-card-status" data-tone="good">
                    <Check size={13} strokeWidth={3} aria-hidden="true" />
                    #{pick.pickNumber} · {ownerAbbrOf(pick.teamId, teamById.get(pick.teamId))}
                  </span>
                {:else if index === 0}
                  <span class="hs-class-card-status" data-tone="gold">
                    <Star size={13} aria-hidden="true" />
                    No. 1 on the big board
                  </span>
                {:else if entry.hypeTag}
                  <span class="hs-class-card-status">{entry.hypeTag}</span>
                {/if}
              </div>
              <RatingRing overall={s.scoutedOverall} size="md" />
            </div>
          {/snippet}

          <div class="hs-class-card-body">
            <div class="hs-class-card-portrait">
              <PlayerPortrait
                playerId={portraitIdOf(entry)}
                appearance={entry.appearance}
                displayName={s.displayName}
                variant="cutout"
                frame="card"
                eager={index === 0}
              />
            </div>

            <div class="hs-class-card-info">
              <p
                class="hs-class-card-meta"
                title={`${s.primaryPosition} · Age ${s.age}${entry.report?.originLabel ? ` · ${entry.report.originLabel}` : ''}`}
              >
                {s.primaryPosition} · Age {s.age}
                {#if entry.report?.originLabel}
                  · {entry.report.originLabel}
                {/if}
              </p>
              <h3 class="hs-class-card-name">
                {s.displayName}
                {#if entry.nickname}
                  <span>“{entry.nickname}”</span>
                {/if}
              </h3>
              <p class="hs-class-card-archetype">
                {archetypeOf(entry)}{#if hometownOf(entry) !== ''}
                  · {hometownOf(entry)}{/if}
              </p>
              <p class="hs-class-card-blurb">{blurbOf(entry)}</p>
              {#if entry.greenFlag || entry.redFlag}
                <p class="hs-class-flags">
                  {#if entry.greenFlag}
                    <span data-kind="strength">+ {entry.greenFlag}</span>
                  {/if}
                  {#if entry.redFlag}
                    <span data-kind="weakness">− {entry.redFlag}</span>
                  {/if}
                </p>
              {/if}
              {#if entry.report !== undefined && entry.report.traits.length > 0}
                <p class="hs-class-traits">
                  {#each entry.report.traits as trait (trait)}
                    <span>{prospectTraitLabel(trait)}</span>
                  {/each}
                </p>
              {/if}
              {#if entry.shadesOf}
                <p class="hs-class-shades">Shades of {entry.shadesOf.join(' · ')}</p>
              {/if}
            </div>
          </div>

          {#snippet footer()}
            <div class="hs-class-card-foot">
              <div class="hs-class-card-upside">
                <span class="hs-class-card-pot-label">Potential</span>
                <strong class="hs-class-card-pot-value">{upsideLabelOf(s)}</strong>
                {#if frame !== ''}
                  <span class="hs-class-card-frame">{frame}</span>
                {/if}
              </div>
              <div class="hs-class-card-skills" aria-label="Skill grades">
                {#each SKILL_ROWS as [label, key] (label)}
                  <span title={`${label} ${s.skillTiers[key]}`}>
                    <em>{label}</em>
                    <strong style:color={gradeToneOf(s.skillTiers[key])}>
                      {s.skillTiers[key]}
                    </strong>
                  </span>
                {/each}
              </div>
            </div>
          {/snippet}
        </Card>
      {/each}
    </CardGrid>
  {/if}
</section>

<style>
  .hs-class {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }

  .hs-class-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0 0.15rem;
  }

  .hs-class-bar-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.36rem;
  }

  .hs-class-bar-stats span {
    display: inline-flex;
    align-items: baseline;
    gap: 0.28rem;
    padding: 0.24rem 0.55rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.48);
    color: var(--hs-muted);
    font-size: 0.66rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-class-bar-stats strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 0.9;
  }

  :global(.hs-class-enter) {
    animation: hs-class-enter 580ms var(--hs-ease-out) var(--enter-delay, 0ms) both;
  }

  /* Cards: bigger type on the same 3-across footprint, no boxes inside the
     card (borderless portrait glow, plain-text status, hairline footer), and
     semantic grade colors (green = A/B, amber = C, red = D/F). */
  :global(.hs-class-card) {
    --ui-card-line: var(--hs-line);
    --ui-card-radius: 0.56rem;
    --ui-card-bg:
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%, transparent 64%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    --ui-card-shadow: inset 0 1px 0 rgb(255 255 255 / 0.055), 0 18px 38px -30px rgb(0 0 0 / 0.94);
    --ui-card-header-gap: 0.4rem;
    --ui-card-body-gap: 0.45rem;
    --ui-card-footer-line: var(--hs-line-soft);
    --ui-card-footer-pad-top: 0.55rem;
    --ui-card-footer-gap: 0;
    position: relative;
    padding: 0.78rem 0.9rem 0.82rem;
    overflow: hidden;
    transition:
      border-color 160ms ease,
      transform 160ms ease;
  }

  :global(.hs-class-card:hover) {
    border-color: color-mix(in oklab, var(--hs-gold) 42%, var(--hs-line));
    transform: translateY(-2px);
  }

  :global(.hs-class-card-featured) {
    --ui-card-line: color-mix(in oklab, var(--hs-gold) 55%, var(--hs-line));
    --ui-card-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.09), 0 0 0 1px color-mix(in oklab, var(--hs-gold) 22%, transparent),
      0 18px 38px -30px rgb(0 0 0 / 0.94);
  }

  .hs-class-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    width: 100%;
    min-width: 0;
  }

  .hs-class-card-top-left {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.55rem;
    min-width: 0;
  }

  .hs-class-card-rank {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.9;
  }

  .hs-class-card-status {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-class-card-status[data-tone='gold'] {
    color: var(--hs-gold-bright);
  }

  .hs-class-card-status[data-tone='good'] {
    color: var(--hs-good);
  }

  .hs-class-card-body {
    display: grid;
    grid-template-columns: clamp(5.9rem, 24%, 8.6rem) minmax(0, 1fr);
    align-items: stretch;
    gap: 0.85rem;
    flex: 1 1 auto;
    min-height: 0;
  }

  .hs-class-card-portrait {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 9.4rem;
    overflow: hidden;
    border-radius: 0.4rem;
    background: radial-gradient(88% 76% at 50% 100%, color-mix(in oklab, var(--hs-rim) 34%, #131923) 0%, transparent 78%), #0b0f16;
  }

  .hs-class-card-portrait :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }

  .hs-class-card-info {
    display: grid;
    align-content: start;
    gap: 0.2rem;
    min-width: 0;
  }

  .hs-class-card-meta {
    margin: 0;
    overflow: hidden;
    color: var(--hs-gold-bright);
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.3;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-class-card-name {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.65rem, 2.1vw, 2.15rem);
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 0.9;
    text-wrap: balance;
  }

  .hs-class-card-name span {
    color: var(--hs-gold-bright);
    font-size: 0.55em;
    font-style: italic;
    letter-spacing: 0;
    white-space: nowrap;
  }

  .hs-class-card-archetype {
    margin: 0.05rem 0 0;
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.86rem;
    font-weight: 600;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-class-card-blurb {
    display: -webkit-box;
    margin: 0.12rem 0 0;
    overflow: hidden;
    color: color-mix(in oklab, var(--hs-ink) 84%, var(--hs-muted));
    font-size: 0.9rem;
    line-height: 1.42;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .hs-class-flags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.8rem;
    margin: 0.1rem 0 0;
    font-size: 0.8rem;
    font-weight: 600;
  }

  .hs-class-flags span[data-kind='strength'] {
    color: var(--hs-good);
  }

  .hs-class-flags span[data-kind='weakness'] {
    color: var(--hs-bad);
  }

  .hs-class-traits {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 0.45rem;
    margin: 0.15rem 0 0;
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--hs-muted);
  }

  .hs-class-traits span {
    padding: 0.08rem 0.4rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    white-space: nowrap;
  }

  .hs-class-shades {
    margin: 0.15rem 0 0;
    font-size: 0.78rem;
    font-style: italic;
    color: var(--hs-muted);
  }

  .hs-class-card-foot {
    display: grid;
    gap: 0.4rem;
    width: 100%;
  }

  .hs-class-card-upside {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.1rem 0.45rem;
    min-width: 0;
  }

  .hs-class-card-pot-label {
    color: var(--hs-muted);
    font-size: 0.78rem;
    font-weight: 600;
  }

  .hs-class-card-pot-value {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-class-card-frame {
    margin-left: auto;
    color: var(--hs-muted);
    font-size: 0.78rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-class-card-skills {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    padding-top: 0.45rem;
    border-top: 1px solid var(--hs-line-soft);
    text-align: center;
  }

  .hs-class-card-skills span {
    display: grid;
    justify-items: center;
    gap: 0.08rem;
    min-width: 0;
  }

  .hs-class-card-skills em {
    color: var(--hs-dim);
    font-size: 0.72rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.2;
  }

  .hs-class-card-skills strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.4rem;
    font-weight: 800;
    line-height: 1;
  }

  .hs-class-empty {
    justify-items: center;
    gap: 0.3rem;
    padding: 2.5rem 1rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius);
  }

  .hs-class-empty strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.4rem;
    text-transform: uppercase;
  }

  .hs-class-empty p {
    margin: 0;
    font-size: 0.8rem;
  }

  .hs-class-bar-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  @keyframes hs-class-enter {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.992);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @media (max-width: 760px) {
    .hs-class-bar-actions {
      width: 100%;
    }
  }

  @media (max-width: 460px) {
    .hs-class-card-body {
      grid-template-columns: 5.75rem minmax(0, 1fr);
      gap: 0.7rem;
    }

    .hs-class-card-portrait {
      min-height: 9.8rem;
    }

    .hs-class-card-name {
      font-size: 1.55rem;
    }

    .hs-class-card-blurb {
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }

    .hs-class-bar-actions :global(button) {
      flex: 1 1 auto;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.hs-class-enter) {
      animation: none;
    }

    :global(.hs-class-card),
    :global(.hs-class-card:hover) {
      transition: none;
      transform: none;
    }
  }
</style>
