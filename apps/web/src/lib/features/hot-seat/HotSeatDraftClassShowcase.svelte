<script lang="ts">
  import type {
    FranchiseId,
    HotSeatDraftBoardEntry,
    HotSeatDraftBoardView,
    HotSeatDraftPickResult,
    HotSeatState,
  } from '@hoop-rush/data-contracts';
  import { ArrowRight, Check, Repeat, Star } from '@lucide/svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { topDraftProspects } from './hot-seat-draft-flow.js';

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
    run: HotSeatState;
    draftBoard: HotSeatDraftBoardView;
    draftYear: number;
    onback: () => void;
    oncontinue: () => void;
    ontrade: () => void;
  } = $props();

  const firstRoundProspects = $derived(topDraftProspects(draftBoard.entries, 30));
  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const pickByProspectId = $derived(
    new Map(draftBoard.picks.map((pick) => [pick.prospectId, pick])),
  );
  const availableCount = $derived(draftBoard.entries.filter((entry) => !entry.drafted).length);

  function portraitIdOf(entry: HotSeatDraftBoardEntry): string {
    return entry.historicalPlayerId ?? entry.scouted.prospectId;
  }

  function pickOf(entry: HotSeatDraftBoardEntry): HotSeatDraftPickResult | null {
    return pickByProspectId.get(entry.scouted.prospectId) ?? null;
  }

  function abbrOf(teamId: FranchiseId): string {
    return teamById.get(teamId)?.abbreviation ?? teamId.slice(0, 3).toUpperCase();
  }

  function upsideLabelOf(s: HotSeatDraftBoardEntry['scouted']): string {
    const spread = s.ceilingOverall - s.floorOverall;
    if (spread >= 14) return 'Boom-or-bust';
    if (spread >= 9) return 'High upside';
    if (spread >= 5) return 'Some upside';
    return 'Steady floor';
  }

  function gradeToneOf(grade: string): string {
    if (grade.startsWith('A')) return '#34d399';
    if (grade.startsWith('B')) return '#a3e635';
    if (grade.startsWith('C')) return '#fbbf24';
    if (grade.startsWith('D')) return '#fb923c';
    return '#f87171';
  }

  function archetypeOf(entry: HotSeatDraftBoardEntry): string {
    return entry.report?.archetypeDetail ?? entry.scouted.compArchetype;
  }

  function originOf(entry: HotSeatDraftBoardEntry): string {
    const s = entry.scouted;
    return [s.primaryPosition, `Age ${String(s.age)}`, archetypeOf(entry)].join(' · ');
  }

  function hometownOf(entry: HotSeatDraftBoardEntry): string {
    return [entry.hometown, entry.country]
      .filter((part) => part !== undefined && part !== '')
      .join(' · ');
  }

  function blurbOf(entry: HotSeatDraftBoardEntry): string {
    return entry.scoutingBio ?? entry.scouted.blurb;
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
    <div class="hs-class-empty">
      <strong>No prospects on the board yet</strong>
      <p>The class will appear here once the draft board finishes loading.</p>
    </div>
  {:else}
    <div class="hs-class-grid">
      <div class="hs-class-rest">
        {#each firstRoundProspects as entry, index (entry.scouted.prospectId)}
          {@const s = entry.scouted}
          {@const pick = pickOf(entry)}
          <article
            class={['hs-class-card hs-class-enter', index === 0 && 'hs-class-card-featured']}
            style={`--enter-delay:${cardDelay(index)};`}
          >
            <header class="hs-class-card-top">
              <span class="hs-class-card-rank">{rankLabel(index + 1)}</span>
              <div class="hs-class-card-top-right">
                <div class="hs-class-badges">
                  {#if pick !== null}
                    <span class="hs-class-drafted">
                      <Check size={11} strokeWidth={3} aria-hidden="true" />
                      #{pick.pickNumber} · {abbrOf(pick.teamId)}
                    </span>
                  {:else if index === 0}
                    <span class="hs-class-leader-badge">
                      <Star size={12} aria-hidden="true" />
                      No. 1 on the big board
                    </span>
                  {:else if entry.hypeTag}
                    <span class="hs-class-hype">{entry.hypeTag}</span>
                  {/if}
                </div>
                <RatingRing overall={s.scoutedOverall} size={index === 0 ? 'md' : 'sm'} />
              </div>
            </header>

            <div class="hs-class-card-body">
              <div class="hs-class-card-portrait">
                <PlayerPortrait
                  playerId={portraitIdOf(entry)}
                  descriptor={entry.portrait}
                  displayName={s.displayName}
                  variant="cutout"
                  frame="card"
                  eager={index === 0}
                />
              </div>

              <div class="hs-class-card-info">
                <p class="hs-class-card-meta">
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
              </div>
            </div>

            <footer class="hs-class-card-foot">
              <div class="hs-class-card-upside">
                <span>Potential</span>
                <strong>{upsideLabelOf(s)}</strong>
              </div>
              <div class="hs-class-card-skills" aria-label="Skill grades">
                {#each SKILL_ROWS as [label, key] (label)}
                  <span title={`${label} ${s.skillTiers[key]}`}>
                    {label}
                    <strong style:color={gradeToneOf(s.skillTiers[key])}>
                      {s.skillTiers[key]}
                    </strong>
                  </span>
                {/each}
              </div>
            </footer>
          </article>
        {/each}
      </div>
    </div>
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

  .hs-class-grid {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
  }

  .hs-class-rest {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.7rem;
    min-width: 0;
  }

  .hs-class-enter {
    animation: hs-class-enter 580ms var(--hs-ease-out) var(--enter-delay, 0ms) both;
  }

  .hs-class-leader-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.34rem;
    padding: 0.25rem 0.58rem;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 74%, transparent);
    border-radius: 0.22rem;
    background: color-mix(in oklab, var(--hs-gold) 22%, rgb(8 10 15 / 0.8));
    color: var(--hs-gold-bright);
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-class-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.32rem;
  }

  .hs-class-hype,
  .hs-class-drafted {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.2rem 0.48rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.55);
    color: #eef1f7;
    font-size: 0.62rem;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-class-drafted {
    border-color: rgb(46 201 113 / 0.45);
    background: rgb(46 201 113 / 0.12);
    color: #86efac;
  }

  .hs-class-flags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.7rem;
    margin: 0;
    font-size: 0.68rem;
    font-weight: 600;
  }

  .hs-class-flags span[data-kind='strength'] {
    color: #86efac;
  }

  .hs-class-flags span[data-kind='weakness'] {
    color: #fca5a5;
  }

  .hs-class-card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
    min-height: 12.5rem;
    padding: 0.75rem 0.8rem 0.75rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 0.56rem;
    background:
      radial-gradient(
        72% 72% at 100% 0%,
        color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 18px 38px -30px rgb(0 0 0 / 0.94);
    transition:
      border-color 160ms ease,
      transform 160ms ease;
  }

  .hs-class-card:hover {
    border-color: color-mix(in oklab, var(--hs-gold) 42%, var(--hs-line));
  }

  .hs-class-card-featured {
    border-color: color-mix(in oklab, var(--hs-gold) 55%, var(--hs-line));
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.09),
      0 0 0 1px color-mix(in oklab, var(--hs-gold) 22%, transparent),
      0 18px 38px -30px rgb(0 0 0 / 0.94);
  }

  .hs-class-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem;
    min-width: 0;
  }

  .hs-class-card-top-right {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .hs-class-card-rank {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.9;
  }

  .hs-class-card-body {
    display: grid;
    grid-template-columns: 7rem minmax(0, 1fr);
    align-items: stretch;
    gap: 0.68rem;
    flex: 1 1 auto;
    min-height: 0;
  }

  .hs-class-card-portrait {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 8.2rem;
    overflow: hidden;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.34rem;
    background:
      radial-gradient(
        84% 74% at 50% 100%,
        color-mix(in oklab, var(--hs-rim) 30%, #131923) 0%,
        transparent 78%
      ),
      #0c1017;
  }

  .hs-class-card-portrait :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }

  .hs-class-card-portrait :global(.hs-portrait-img) {
    transform: scale(1.2);
    transform-origin: center bottom;
  }

  .hs-class-card-info {
    display: grid;
    align-content: start;
    gap: 0.14rem;
    min-width: 0;
  }

  .hs-class-card-meta {
    margin: 0;
    overflow: hidden;
    color: var(--hs-gold-bright);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.035em;
    line-height: 1.3;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-class-card-name {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.5rem, 2.1vw, 1.95rem);
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 0.9;
    text-transform: uppercase;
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
    margin: 0.06rem 0 0;
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-class-card-blurb {
    display: -webkit-box;
    margin: 0.18rem 0 0;
    overflow: hidden;
    color: color-mix(in oklab, var(--hs-ink) 82%, var(--hs-muted));
    font-size: 0.74rem;
    line-height: 1.42;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  .hs-class-card-foot {
    display: grid;
    gap: 0.35rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-class-card-upside {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-size: 0.66rem;
    font-weight: 600;
  }

  .hs-class-card-upside strong {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-class-card-skills {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    margin-top: 0.15rem;
    padding-top: 0.45rem;
    border-top: 1px solid var(--hs-line-soft);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    line-height: 1.3;
    text-align: center;
  }

  .hs-class-card-skills span {
    display: grid;
    justify-items: center;
    gap: 0.08rem;
  }

  .hs-class-card-skills strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
  }

  .hs-class-empty {
    display: grid;
    justify-items: center;
    gap: 0.3rem;
    padding: 2.5rem 1rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius);
    color: var(--hs-muted);
    text-align: center;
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

  @media (max-width: 1180px) {
    .hs-class-rest {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 760px) {
    .hs-class-rest {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-class-card {
      min-height: 0;
    }
    .hs-class-bar-actions {
      width: 100%;
    }
  }

  @media (max-width: 460px) {
    .hs-class-card-body {
      grid-template-columns: 6rem minmax(0, 1fr);
      gap: 0.58rem;
    }
    .hs-class-card-portrait {
      min-height: 9.5rem;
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
    .hs-class-enter {
      animation: none;
    }
    .hs-class-card {
      transition: none;
    }
  }
</style>
