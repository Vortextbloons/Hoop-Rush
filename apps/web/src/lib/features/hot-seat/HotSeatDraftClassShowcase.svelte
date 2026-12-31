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

  const topProspects = $derived(topDraftProspects(draftBoard.entries, 5));
  const hero = $derived(topProspects[0] ?? null);
  const rest = $derived(topProspects.slice(1));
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

  function ovrPct(value: number): number {
    return Math.min(100, Math.max(0, ((value - 40) / 59) * 100));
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

  function heroDelay(): string {
    return '0ms';
  }

  function cardDelay(index: number): string {
    return `${String(90 + index * 75)}ms`;
  }
</script>

<section class="hs-class" aria-label={`Top five prospects for the ${String(draftYear)} draft`}>
  <div class="hs-class-bar">
    <div class="min-w-0">
      <p class="hs-class-bar-kicker">The class · {draftYear} big board</p>
      <p class="hs-class-bar-title">Five names to know before the first pick.</p>
    </div>
    <div class="hs-class-bar-stats" aria-label="Prospect board summary">
      <span><strong>{topProspects.length}</strong> headliners</span>
      <span><strong>{availableCount}</strong> still on the board</span>
      {#if (draftBoard.historicalProspectCount ?? 0) > 0}
        <span><strong>{draftBoard.historicalProspectCount}</strong> real prospects</span>
      {/if}
    </div>
  </div>

  {#if topProspects.length === 0}
    <div class="hs-class-empty">
      <strong>No prospects on the board yet</strong>
      <p>The class will appear here once the draft board finishes loading.</p>
    </div>
  {:else}
    <div class="hs-class-grid">
      {#if hero !== null}
        {@const s = hero.scouted}
        {@const pick = pickOf(hero)}
        {@const hometown = hometownOf(hero)}
        <article class="hs-class-hero hs-class-enter" style={`--enter-delay:${heroDelay()};`}>
          <div class="hs-class-hero-bg" aria-hidden="true">
            <span class="hs-class-hero-rank-ghost">01</span>
            <span class="hs-class-hero-halo"></span>
          </div>

          <header class="hs-class-hero-top">
            <span class="hs-class-leader-badge">
              <Star size={12} aria-hidden="true" />
              No. 1 on the big board
            </span>
            <div class="hs-class-badges">
              {#if pick !== null}
                <span class="hs-class-drafted">
                  <Check size={11} strokeWidth={3} aria-hidden="true" />
                  Drafted #{pick.pickNumber} · {abbrOf(pick.teamId)}
                </span>
              {/if}
              {#if hero.hypeTag}
                <span class="hs-class-hype">{hero.hypeTag}</span>
              {/if}
            </div>
          </header>

          <div class="hs-class-hero-main">
            <div class="hs-class-hero-copy">
              <p class="hs-class-hero-meta">{originOf(hero)}</p>
              <h3 class="hs-class-hero-name">
                {s.displayName}
                {#if hero.nickname}
                  <span>“{hero.nickname}”</span>
                {/if}
              </h3>
              {#if hometown !== ''}
                <p class="hs-class-hero-origin">{hometown}</p>
              {/if}
              <p class="hs-class-hero-blurb">{blurbOf(hero)}</p>

              {#if hero.greenFlag || hero.redFlag}
                <p class="hs-class-flags">
                  {#if hero.greenFlag}
                    <span data-kind="strength">+ {hero.greenFlag}</span>
                  {/if}
                  {#if hero.redFlag}
                    <span data-kind="weakness">− {hero.redFlag}</span>
                  {/if}
                </p>
              {/if}

              <div class="hs-class-range">
                <div class="hs-class-range-head">
                  <span>Scouting range</span>
                  <strong>{s.floorOverall}–{s.ceilingOverall}</strong>
                </div>
                <div class="hs-class-range-track" aria-hidden="true">
                  <span
                    class="hs-class-range-band"
                    style:left={`${ovrPct(s.floorOverall)}%`}
                    style:width={`${Math.max(
                      4,
                      ovrPct(s.ceilingOverall) - ovrPct(s.floorOverall),
                    )}%`}
                  ></span>
                  <span class="hs-class-range-pin" style:left={`${ovrPct(s.scoutedOverall)}%`}
                  ></span>
                </div>
                <div class="hs-class-range-labels">
                  <span>Floor {s.floorOverall}</span>
                  <span>Mid {s.scoutedOverall}</span>
                  <span>Ceil {s.ceilingOverall}</span>
                </div>
              </div>

              <div class="hs-class-skills" aria-label="Skill grades">
                {#each SKILL_ROWS as [label, key] (label)}
                  <div class="hs-class-skill">
                    <span>{label}</span>
                    <strong>{s.skillTiers[key]}</strong>
                  </div>
                {/each}
              </div>
            </div>

            <div class="hs-class-hero-portrait">
              <span class="hs-class-portrait-spot" aria-hidden="true"></span>
              <div class="hs-class-portrait-rig">
                <PlayerPortrait
                  playerId={portraitIdOf(hero)}
                  descriptor={hero.portrait}
                  displayName={s.displayName}
                  variant="cutout"
                  frame="card"
                  eager
                />
              </div>
              <div class="hs-class-hero-ovr">
                <span>Scout OVR</span>
                <strong>{s.scoutedOverall}</strong>
                <em>Ceiling {s.ceilingOverall}</em>
              </div>
            </div>
          </div>
        </article>
      {/if}

      <div class="hs-class-rest">
        {#each rest as entry, index (entry.scouted.prospectId)}
          {@const s = entry.scouted}
          {@const pick = pickOf(entry)}
          <article
            class="hs-class-card hs-class-enter"
            style={`--enter-delay:${cardDelay(index)};`}
          >
            <header class="hs-class-card-top">
              <span class="hs-class-card-rank">{rankLabel(index + 2)}</span>
              <div class="hs-class-badges">
                {#if pick !== null}
                  <span class="hs-class-drafted">
                    <Check size={11} strokeWidth={3} aria-hidden="true" />
                    #{pick.pickNumber} · {abbrOf(pick.teamId)}
                  </span>
                {:else if entry.hypeTag}
                  <span class="hs-class-hype">{entry.hypeTag}</span>
                {/if}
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
                <p class="hs-class-card-archetype">{archetypeOf(entry)}</p>
                <p class="hs-class-card-blurb">{blurbOf(entry)}</p>
              </div>
            </div>

            <footer class="hs-class-card-foot">
              <div class="hs-class-card-ovr">
                <span>OVR</span>
                <strong>{s.scoutedOverall}</strong>
              </div>
              <div class="hs-class-range hs-class-range-compact">
                <div class="hs-class-range-head">
                  <span>Range</span>
                  <strong>{s.floorOverall}–{s.ceilingOverall}</strong>
                </div>
                <div class="hs-class-range-track" aria-hidden="true">
                  <span
                    class="hs-class-range-band"
                    style:left={`${ovrPct(s.floorOverall)}%`}
                    style:width={`${Math.max(
                      4,
                      ovrPct(s.ceilingOverall) - ovrPct(s.floorOverall),
                    )}%`}
                  ></span>
                  <span class="hs-class-range-pin" style:left={`${ovrPct(s.scoutedOverall)}%`}
                  ></span>
                </div>
              </div>
              <div class="hs-class-card-skills" aria-label="Skill grades">
                {#each SKILL_ROWS as [label, key] (label)}
                  <span title={`${label} ${s.skillTiers[key]}`}>
                    {label} <strong>{s.skillTiers[key]}</strong>
                  </span>
                {/each}
              </div>
            </footer>
          </article>
        {/each}
      </div>
    </div>
  {/if}

  <footer class="hs-class-footer">
    <p class="hs-class-footer-note">
      Top five on the {draftYear} big board. Workouts and trades can reshape the order once you enter
      the draft room.
    </p>
    <div class="hs-class-footer-actions">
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
  </footer>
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
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0 0.15rem;
  }

  .hs-class-bar-kicker {
    margin: 0;
    color: var(--hs-gold-bright);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-class-bar-title {
    margin: 0.18rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.45rem, 2.4vw, 2rem);
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 0.95;
    text-transform: uppercase;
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
    grid-template-columns: minmax(0, 1.06fr) minmax(0, 0.94fr);
    gap: 0.7rem;
    align-items: stretch;
    min-width: 0;
  }

  .hs-class-rest {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: 1fr;
    gap: 0.7rem;
    min-width: 0;
  }

  .hs-class-enter {
    animation: hs-class-enter 580ms var(--hs-ease-out) var(--enter-delay, 0ms) both;
  }

  /* --------------------------------------------------------------------------
   * Headliner card.
   * ------------------------------------------------------------------------ */
  .hs-class-hero {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 35rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 38%, var(--hs-line));
    border-radius: 0.68rem;
    background:
      radial-gradient(
        74% 64% at 88% 14%,
        color-mix(in oklab, var(--hs-rim) 42%, transparent) 0%,
        transparent 66%
      ),
      radial-gradient(
        56% 60% at 0% 100%,
        color-mix(in oklab, var(--hs-gold) 20%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(156deg, #1b202c 0%, #0c0f16 56%, #07090d 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.12),
      0 28px 58px -36px rgb(0 0 0 / 0.96);
    isolation: isolate;
  }

  .hs-class-hero::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    background-image:
      linear-gradient(rgb(255 255 255 / 0.03) 1px, transparent 1px),
      linear-gradient(90deg, rgb(255 255 255 / 0.03) 1px, transparent 1px);
    background-size:
      100% 2.4rem,
      2.4rem 100%;
    mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.6), transparent 74%);
    pointer-events: none;
  }

  .hs-class-hero-bg {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-class-hero-rank-ghost {
    position: absolute;
    top: 1.5rem;
    left: 0.9rem;
    color: rgb(255 255 255 / 0.055);
    font-family: var(--hs-font-display);
    font-size: clamp(12rem, 23vw, 20rem);
    font-weight: 800;
    letter-spacing: -0.06em;
    line-height: 0.72;
    -webkit-text-stroke: 1px color-mix(in oklab, var(--hs-gold) 32%, transparent);
  }

  .hs-class-hero-halo {
    position: absolute;
    right: -12%;
    bottom: -22%;
    width: 72%;
    aspect-ratio: 1;
    border-radius: 999px;
    background: radial-gradient(
      circle,
      color-mix(in oklab, var(--hs-rim) 46%, transparent) 0%,
      color-mix(in oklab, var(--hs-gold) 16%, transparent) 44%,
      transparent 70%
    );
    filter: blur(16px);
  }

  .hs-class-hero-top {
    position: relative;
    z-index: 3;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem;
    padding: 1rem 1.05rem 0;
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

  .hs-class-hero-main {
    position: relative;
    z-index: 2;
    display: grid;
    grid-template-columns: minmax(0, 1.04fr) minmax(11rem, 0.96fr);
    align-items: end;
    gap: 0.5rem;
    flex: 1 1 auto;
    min-height: 0;
    padding: 0.5rem 1.1rem 1.1rem;
  }

  .hs-class-hero-copy {
    display: grid;
    gap: 0.35rem;
    align-content: end;
    min-width: 0;
    padding-bottom: 0.1rem;
  }

  .hs-class-hero-meta {
    margin: 0;
    color: var(--hs-gold-bright);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.035em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hs-class-hero-name {
    margin: 0;
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(2.35rem, 4.2vw, 3.65rem);
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 0.86;
    text-transform: uppercase;
    text-wrap: balance;
  }

  .hs-class-hero-name span {
    display: inline-block;
    margin-left: 0.25rem;
    color: var(--hs-gold-bright);
    font-size: 0.48em;
    font-style: italic;
    letter-spacing: 0;
    vertical-align: middle;
    white-space: nowrap;
  }

  .hs-class-hero-origin {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
  }

  .hs-class-hero-blurb {
    margin: 0.15rem 0 0;
    color: color-mix(in oklab, var(--hs-ink) 88%, var(--hs-muted));
    font-size: 0.82rem;
    line-height: 1.5;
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

  .hs-class-range {
    display: grid;
    gap: 0.28rem;
    min-width: 0;
    margin-top: 0.2rem;
  }

  .hs-class-range-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-size: 0.66rem;
    font-weight: 600;
  }

  .hs-class-range-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-class-range-track {
    position: relative;
    height: 0.44rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.1);
  }

  .hs-class-range-band {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 999px;
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--hs-rim) 82%, transparent),
      color-mix(in oklab, var(--hs-gold) 84%, transparent)
    );
  }

  .hs-class-range-pin {
    position: absolute;
    top: -0.12rem;
    width: 0.16rem;
    height: 0.54rem;
    border-radius: 999px;
    background: #fff;
    transform: translateX(-50%);
  }

  .hs-class-range-labels {
    display: flex;
    justify-content: space-between;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-size: 0.6rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-class-skills {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    margin-top: 0.1rem;
    padding-top: 0.45rem;
    border-top: 1px solid rgb(255 255 255 / 0.1);
  }

  .hs-class-skill {
    display: grid;
    justify-items: center;
    gap: 0.1rem;
    padding: 0.2rem 0.1rem;
  }

  .hs-class-skill + .hs-class-skill {
    border-left: 1px solid rgb(255 255 255 / 0.09);
  }

  .hs-class-skill span {
    color: rgb(240 243 249 / 0.62);
    font-family: var(--hs-font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .hs-class-skill strong {
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    line-height: 1;
  }

  .hs-class-hero-portrait {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    align-self: stretch;
    min-width: 0;
    min-height: 22rem;
  }

  .hs-class-portrait-spot {
    position: absolute;
    right: 4%;
    bottom: 2%;
    left: 4%;
    height: 42%;
    border-radius: 50%;
    background: radial-gradient(
      ellipse at center,
      color-mix(in oklab, var(--hs-rim) 46%, transparent) 0%,
      transparent 72%
    );
    filter: blur(12px);
  }

  .hs-class-portrait-rig {
    position: relative;
    z-index: 1;
    width: min(17.5rem, 100%);
    height: 100%;
    min-height: 22rem;
    max-height: 29rem;
  }

  .hs-class-portrait-rig :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }

  .hs-class-hero-ovr {
    position: absolute;
    top: 0.35rem;
    right: 0;
    z-index: 2;
    display: grid;
    justify-items: end;
    gap: 0.05rem;
    padding: 0.45rem 0.62rem 0.5rem;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 42%, rgb(255 255 255 / 0.16));
    border-radius: 0.4rem;
    background: rgb(7 10 15 / 0.74);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.1);
    backdrop-filter: blur(8px);
  }

  .hs-class-hero-ovr span {
    color: rgb(240 243 249 / 0.64);
    font-family: var(--hs-font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hs-class-hero-ovr strong {
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: clamp(2.4rem, 4vw, 3.25rem);
    font-weight: 800;
    line-height: 0.82;
    font-variant-numeric: tabular-nums;
  }

  .hs-class-hero-ovr em {
    color: rgb(240 243 249 / 0.68);
    font-size: 0.6rem;
    font-style: normal;
    font-weight: 600;
    white-space: nowrap;
  }

  /* --------------------------------------------------------------------------
   * Supporting top-five cards.
   * ------------------------------------------------------------------------ */
  .hs-class-card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
    min-height: 16.4rem;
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

  .hs-class-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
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
    grid-template-columns: 6.4rem minmax(0, 1fr);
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
    min-height: 9.6rem;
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
    font-size: 0.6rem;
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
    font-size: clamp(1.35rem, 1.9vw, 1.72rem);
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
    font-size: 0.65rem;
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
    font-size: 0.7rem;
    line-height: 1.42;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }

  .hs-class-card-foot {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 0.3rem 0.6rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-class-card-ovr {
    display: flex;
    align-items: baseline;
    gap: 0.22rem;
  }

  .hs-class-card-ovr span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .hs-class-card-ovr strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 0.85;
    font-variant-numeric: tabular-nums;
  }

  .hs-class-range-compact {
    margin-top: 0;
  }

  .hs-class-range-compact .hs-class-range-track {
    height: 0.34rem;
  }

  .hs-class-range-compact .hs-class-range-pin {
    top: -0.1rem;
    height: 0.46rem;
    width: 0.13rem;
  }

  .hs-class-card-skills {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.15rem 0.5rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.54rem;
    line-height: 1.3;
  }

  .hs-class-card-skills strong {
    color: var(--hs-ink);
    font-weight: 700;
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

  .hs-class-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: rgb(9 12 17 / 0.62);
  }

  .hs-class-footer-note {
    margin: 0;
    max-width: 46ch;
    color: var(--hs-muted);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .hs-class-footer-actions {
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
    .hs-class-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-class-hero {
      min-height: 31rem;
    }
    .hs-class-portrait-rig {
      max-height: 25rem;
      min-height: 19rem;
    }
    .hs-class-hero-portrait {
      min-height: 19rem;
    }
  }

  @media (max-width: 760px) {
    .hs-class-hero {
      min-height: 0;
    }
    .hs-class-hero-main {
      grid-template-columns: minmax(0, 1fr);
      padding: 0.35rem 0.9rem 0.95rem;
    }
    .hs-class-hero-portrait {
      order: -1;
      min-height: 18rem;
      max-height: 21rem;
    }
    .hs-class-portrait-rig {
      width: min(14rem, 78%);
      min-height: 18rem;
      max-height: 21rem;
    }
    .hs-class-hero-ovr {
      top: 0.6rem;
      right: 0.1rem;
    }
    .hs-class-rest {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-class-card {
      min-height: 0;
    }
    .hs-class-footer {
      align-items: flex-start;
    }
    .hs-class-footer-actions {
      width: 100%;
    }
  }

  @media (max-width: 460px) {
    .hs-class-card-body {
      grid-template-columns: 5.2rem minmax(0, 1fr);
      gap: 0.58rem;
    }
    .hs-class-card-portrait {
      min-height: 8.4rem;
    }
    .hs-class-card-blurb {
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
    .hs-class-footer-actions :global(button) {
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
