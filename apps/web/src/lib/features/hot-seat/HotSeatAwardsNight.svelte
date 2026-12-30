<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { ChevronLeft, ChevronRight, Crown, Sparkles, Star, Trophy } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatAwardTeams from './HotSeatAwardTeams.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    archiveToAwardsView,
    buildAwardsNightSlides,
    markAwardsNightSeen,
    parseStatChips,
    resolveHotSeatAwardsView,
    shouldAutoOpenAwardsNight,
    teamLookupOf,
    type AwardsNightSlide,
    type HotSeatAwardsView,
  } from './hot-seat-awards.js';
  import { hotSeatAwardsNightReplay } from './hot-seat-awards-night.svelte.js';
  import { teamColorsOf, teamIdentityOf, userTeamOf } from './hot-seat-presentation.js';

  // Confetti for a user award or the Finals MVP reveal; positions and timing
  // are fixed so the celebration is deterministic on every replay.
  const AWARD_CONFETTI = [
    { x: 5, delay: 0, duration: 1700, rotate: 240, drift: -22, tone: 'gold' },
    { x: 12, delay: 160, duration: 2050, rotate: -280, drift: 16, tone: 'team' },
    { x: 19, delay: 60, duration: 1650, rotate: 310, drift: -12, tone: 'ink' },
    { x: 27, delay: 280, duration: 2200, rotate: -220, drift: 26, tone: 'gold' },
    { x: 34, delay: 110, duration: 1850, rotate: 270, drift: -18, tone: 'team' },
    { x: 42, delay: 360, duration: 2300, rotate: -340, drift: 14, tone: 'gold' },
    { x: 50, delay: 30, duration: 1750, rotate: 230, drift: -26, tone: 'ink' },
    { x: 58, delay: 240, duration: 2100, rotate: -250, drift: 22, tone: 'team' },
    { x: 66, delay: 90, duration: 1950, rotate: 300, drift: -16, tone: 'gold' },
    { x: 74, delay: 330, duration: 2350, rotate: -290, drift: 26, tone: 'ink' },
    { x: 82, delay: 150, duration: 1800, rotate: 330, drift: -20, tone: 'gold' },
    { x: 90, delay: 270, duration: 2250, rotate: -210, drift: 18, tone: 'team' },
    { x: 96, delay: 50, duration: 1900, rotate: 260, drift: -14, tone: 'gold' },
  ] as const;

  let {
    run,
    suppressed = false,
  }: {
    run: HotSeatState;
    suppressed?: boolean;
  } = $props();

  interface ActivePresentation {
    readonly seasonKey: string;
    readonly view: HotSeatAwardsView;
    readonly hasChampion: boolean;
    readonly isReplay: boolean;
    readonly isArchive: boolean;
    readonly slides: readonly AwardsNightSlide[];
  }

  let open = $state(false);
  let slideIndex = $state(0);
  let presentation = $state.raw<ActivePresentation | null>(null);

  // Non-reactive guards avoid re-triggering auto-open or replay loops inside $effect.
  let handledAutoKeys = new Set<string>();
  let handledReplayNonce = 0;

  const teamById = $derived(teamLookupOf(run));
  const userTeam = $derived(userTeamOf(run));
  const currentSlide = $derived(
    presentation !== null
      ? (presentation.slides[slideIndex] ?? presentation.slides[0] ?? null)
      : null,
  );
  const totalSlides = $derived(presentation?.slides.length ?? 0);
  const isFirst = $derived(slideIndex <= 0);
  const isLast = $derived(totalSlides > 0 && slideIndex >= totalSlides - 1);

  const stageTeamColors = $derived.by(() => {
    if (currentSlide?.kind === 'winner') {
      return teamColorsOf(currentSlide.award.teamId);
    }
    return teamColorsOf(run.userTeamId);
  });

  function teamMeta(teamId: string, fallbackName = '') {
    const found = teamById.get(teamId);
    if (found) {
      return {
        identity: teamIdentityOf(found),
        abbr: found.abbreviation,
        name: found.displayName,
        colors: teamColorsOf(found.teamId),
      };
    }
    return {
      identity: {
        teamId: teamId as HotSeatTeam['teamId'],
        abbreviation: teamId.slice(0, 3).toUpperCase(),
        colors: teamColorsOf(teamId),
      },
      abbr: teamId.slice(0, 3).toUpperCase(),
      name: fallbackName || teamId,
      colors: teamColorsOf(teamId),
    };
  }

  function startPresentation(input: {
    readonly seasonKey: string;
    readonly view: HotSeatAwardsView;
    readonly hasChampion: boolean;
    readonly isReplay: boolean;
    readonly isArchive: boolean;
  }): void {
    const slides = buildAwardsNightSlides({
      seasonKey: input.seasonKey,
      view: input.view,
      userTeamId: run.userTeamId,
      hasChampion: input.hasChampion,
      isReplay: input.isReplay,
      isArchive: input.isArchive,
    });
    if (slides.length === 0) return;
    presentation = {
      ...input,
      slides,
    };
    slideIndex = 0;
    open = true;
  }

  // Auto-open once per (runId, seasonKey) right when regular season finishes and playoffs begin with 0 games played.
  $effect(() => {
    if (suppressed || open) return;
    const autoKey = `${run.runId}:${run.seasonKey}`;
    if (handledAutoKeys.has(autoKey)) return;
    const liveView = resolveHotSeatAwardsView(run);
    if (!shouldAutoOpenAwardsNight(run, liveView)) return;
    handledAutoKeys.add(autoKey);
    markAwardsNightSeen(run.runId, run.seasonKey);
    startPresentation({
      seasonKey: run.seasonKey,
      view: liveView,
      hasChampion: false,
      isReplay: false,
      isArchive: false,
    });
  });

  // Listen for manual "Replay Awards Night" triggers from HotSeatAwards.
  $effect(() => {
    const req = hotSeatAwardsNightReplay.request;
    if (req === null || req.nonce === handledReplayNonce) return;
    if (req.runId !== run.runId) return;
    handledReplayNonce = req.nonce;
    hotSeatAwardsNightReplay.clear(req.nonce);

    if (req.seasonKey === run.seasonKey) {
      const liveView = resolveHotSeatAwardsView(run);
      const hasChamp = run.playoffs?.championTeamId != null;
      startPresentation({
        seasonKey: run.seasonKey,
        view: liveView,
        hasChampion: hasChamp,
        isReplay: true,
        isArchive: false,
      });
      return;
    }

    const archive = run.history.find((entry) => entry.seasonKey === req.seasonKey);
    if (archive !== undefined) {
      startPresentation({
        seasonKey: archive.seasonKey,
        view: archiveToAwardsView(archive),
        hasChampion: archive.championTeamId !== null,
        isReplay: true,
        isArchive: true,
      });
    }
  });

  function closePresentation(): void {
    if (presentation !== null && !presentation.isArchive) {
      markAwardsNightSeen(run.runId, presentation.seasonKey);
    }
    open = false;
  }

  function handleOpenChange(next: boolean): void {
    if (!next) closePresentation();
  }

  function nextSlide(): void {
    if (isLast) {
      closePresentation();
      return;
    }
    slideIndex += 1;
  }

  function prevSlide(): void {
    if (isFirst) return;
    slideIndex -= 1;
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (!open) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      nextSlide();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      prevSlide();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<DialogShell
  {open}
  onOpenChange={handleOpenChange}
  layout="center"
  size="xl"
  contentClass="hs-dialog hs-theme hs-awards-night-dialog"
  overlayClass="hs-awards-night-overlay"
  closeLabel="Skip Awards Night"
  showClose={false}
>
  {#snippet header()}
    {#if presentation !== null}
      <div class="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="hs-gold-seal inline-flex items-center gap-1 rounded-[0.2rem] px-2 py-0.5 text-xs font-bold"
          >
            <Trophy size={12} aria-hidden="true" />
            Awards Night
          </span>
          <span class="font-mono text-xs font-semibold text-[var(--hs-muted)]">
            {presentation.seasonKey}
          </span>
          {#if presentation.isReplay}
            <Badge tone="neutral">Replay</Badge>
          {/if}
        </div>
        <Button size="sm" tone="ghost" onclick={closePresentation}>
          {isLast ? 'Close' : 'Skip'}
        </Button>
      </div>

      <ol class="hs-ceremony-progress" aria-label="Awards Night progress">
        {#each presentation.slides as slide, idx (slide.id)}
          <li>
            <button
              type="button"
              class="hs-ceremony-step"
              data-state={idx < slideIndex ? 'done' : idx === slideIndex ? 'current' : 'upcoming'}
              aria-label={`Go to ${slide.label} (${idx + 1} of ${totalSlides})`}
              aria-current={idx === slideIndex ? 'step' : undefined}
              onclick={() => (slideIndex = idx)}
            ></button>
          </li>
        {/each}
      </ol>
    {/if}
  {/snippet}

  {#if presentation !== null && currentSlide !== null}
    {#key currentSlide.id}
      <div
        class="hs-ceremony-stage"
        data-kind={currentSlide.kind}
        data-gold={currentSlide.kind === 'winner' && currentSlide.isFinalsMvp ? 'true' : undefined}
        data-user={currentSlide.kind === 'winner' && currentSlide.isUserTeam ? 'true' : undefined}
        style={`--aw-color:${stageTeamColors.primary};--aw-color-2:${stageTeamColors.secondary};`}
      >
        {#if currentSlide.kind === 'winner' && (currentSlide.isUserTeam || currentSlide.isFinalsMvp)}
          <div class="hs-ceremony-confetti" aria-hidden="true">
            {#each AWARD_CONFETTI as piece, index (index)}
              <i
                data-tone={piece.tone}
                style={`--x:${String(piece.x)}%;--delay:${String(piece.delay)}ms;--dur:${String(piece.duration)}ms;--rot:${String(piece.rotate)}deg;--drift:${String(piece.drift)}px;`}
              ></i>
            {/each}
          </div>
        {/if}
        {#if currentSlide.kind === 'intro'}
          <div class="hs-ceremony-center">
            <div class="hs-logo-plate-hero">
              <TeamLogo
                team={teamIdentityOf(userTeam)}
                seasonKey={currentSlide.seasonKey}
                size="xl"
                eager
              />
            </div>
            <p class="m-0 font-mono text-xs font-semibold text-[var(--hs-gold-bright)]">
              {currentSlide.seasonKey}
              {currentSlide.isArchive ? 'Season Archive' : 'Regular Season Complete'}
            </p>
            <h2 class="hs-ceremony-hero-title">
              {currentSlide.isArchive ? 'Awards Night Recap' : 'The Envelopes Are Sealed'}
            </h2>
            <p class="m-0 max-w-128 text-sm leading-relaxed text-[var(--hs-muted)]">
              {#if currentSlide.winnerCount > 0}
                Presenting {currentSlide.winnerCount} locked league honor{currentSlide.winnerCount ===
                1
                  ? ''
                  : 's'}
                {#if currentSlide.userHighlightCount > 0}
                  — including {currentSlide.userHighlightCount} highlight{currentSlide.userHighlightCount ===
                  1
                    ? ''
                    : 's'} from {userTeam.displayName}.
                {:else}
                  ahead of the postseason tipoff.
                {/if}
              {:else}
                Review the official selections for the {currentSlide.seasonKey} season.
              {/if}
            </p>
          </div>
        {:else if currentSlide.kind === 'winner'}
          {@const meta = teamMeta(currentSlide.award.teamId, currentSlide.award.teamName)}
          {@const chips = parseStatChips(currentSlide.award.statLine, 5)}
          <div class="hs-ceremony-winner">
            <div class="hs-ceremony-backdrop" aria-hidden="true">
              <span class="hs-ceremony-watermark">
                {currentSlide.isFinalsMvp ? '★' : '1'}
              </span>
              <span class="hs-ceremony-logo-ghost">
                <TeamLogo team={meta.identity} seasonKey={presentation.seasonKey} size="hero" />
              </span>
            </div>

            <div class="relative z-[2] grid min-w-0 gap-2.5 content-center">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="hs-gold-seal inline-flex items-center gap-1.5 rounded-[0.22rem] px-2.5 py-1 text-xs font-bold"
                >
                  {#if currentSlide.isFinalsMvp}
                    <Trophy size={13} aria-hidden="true" />
                  {:else}
                    <Crown size={13} aria-hidden="true" />
                  {/if}
                  {currentSlide.award.title}
                </span>
                {#if currentSlide.isUserTeam}
                  <Badge tone="primary">
                    <Sparkles size={11} aria-hidden="true" />
                    Your franchise
                  </Badge>
                {/if}
              </div>

              <div class="flex items-center gap-2 text-sm font-semibold text-[#e2e5ec]">
                <TeamLogo team={meta.identity} seasonKey={presentation.seasonKey} size="sm" eager />
                <span>{meta.name}</span>
              </div>

              <h2 class="hs-ceremony-winner-name">
                {currentSlide.award.displayName ?? '—'}
              </h2>

              {#if chips.length > 0}
                <div class="mt-1 flex flex-wrap gap-2">
                  {#each chips as chip, ci (ci)}
                    <span
                      class="hs-ceremony-chip"
                      data-gold={currentSlide.isFinalsMvp ? 'true' : undefined}
                    >
                      <strong>{chip.value}</strong>
                      {#if chip.label}<em>{chip.label}</em>{/if}
                    </span>
                  {/each}
                </div>
              {:else}
                <p class="m-0 text-sm text-[var(--hs-muted)]">{currentSlide.award.statLine}</p>
              {/if}
            </div>

            <div class="hs-ceremony-cutout" aria-hidden="true">
              <PlayerPortrait
                playerId={currentSlide.award.playerId ?? ''}
                displayName={currentSlide.award.displayName ?? 'Winner'}
                variant="cutout"
                eager
              />
            </div>
          </div>
        {:else if currentSlide.kind === 'all-stars'}
          <div class="grid gap-3 hs-ceremony-scroll">
            <div class="flex items-center gap-2">
              <Star size={16} class="hs-gold-text" aria-hidden="true" />
              <p class="m-0 text-xs font-semibold text-[var(--hs-muted)]">
                {currentSlide.allStarsFinal ? 'Official selections' : 'Season rosters'}
              </p>
            </div>
            <HotSeatAwardTeams
              allStars={currentSlide.conferences}
              showAllLeague={false}
              {teamById}
              userTeamId={run.userTeamId}
              seasonKey={presentation.seasonKey}
              regularFinal={presentation.view.regularFinal}
              allStarsFinal={currentSlide.allStarsFinal}
              compact
            />
          </div>
        {:else if currentSlide.kind === 'honor-teams'}
          <div class="grid gap-3 hs-ceremony-scroll">
            <HotSeatAwardTeams
              showAllStars={false}
              allLeagueTeams={currentSlide.teams}
              {teamById}
              userTeamId={run.userTeamId}
              seasonKey={presentation.seasonKey}
              regularFinal={presentation.view.regularFinal}
              allStarsFinal={presentation.view.allStarsFinal}
              compact
            />
          </div>
        {:else}
          <div class="hs-ceremony-center">
            <div class="hs-finale-crest">
              <Trophy size={30} class="hs-gold-text" aria-hidden="true" />
            </div>
            <p class="m-0 font-mono text-xs font-semibold text-[var(--hs-gold-bright)]">
              {currentSlide.seasonKey}
            </p>
            <h2 class="hs-ceremony-hero-title">
              {currentSlide.isArchive ? 'Ceremony complete' : 'Playoffs tip off now'}
            </h2>
            <p class="m-0 max-w-120 text-sm leading-relaxed text-[var(--hs-muted)]">
              {#if currentSlide.isArchive}
                Browse full award details and season archives anytime from the League tab.
              {:else if currentSlide.hasChampion}
                The championship chapter is complete. Revisit every winner in the League awards tab.
              {:else}
                Regular-season honors are locked in the books. Win four rounds to decide Finals MVP.
              {/if}
            </p>
          </div>
        {/if}
      </div>
    {/key}

    <footer class="hs-ceremony-footer">
      <Button size="sm" tone="secondary" disabled={isFirst} onclick={prevSlide}>
        <ChevronLeft size={15} aria-hidden="true" />
        Back
      </Button>
      <span class="font-mono text-xs font-semibold text-[var(--hs-muted)] tabular-nums">
        {slideIndex + 1} / {totalSlides}
        <span class="hidden sm:inline"> · {currentSlide.label}</span>
      </span>
      <Button size="sm" tone="primary" onclick={nextSlide}>
        {#if isLast}
          {presentation.isArchive ? 'Done' : 'Enter playoffs'}
        {:else}
          Next
          <ChevronRight size={15} aria-hidden="true" />
        {/if}
      </Button>
    </footer>
  {/if}
</DialogShell>

<style>
  :global(.hs-awards-night-overlay) {
    background: rgb(4 6 10 / 0.84) !important;
    backdrop-filter: blur(8px);
  }

  :global(.hs-awards-night-dialog) {
    display: grid;
    gap: 0.9rem;
    padding: 1.15rem 1.25rem;
    border-color: color-mix(in oklab, var(--hs-gold) 36%, var(--hs-line-strong)) !important;
    background: linear-gradient(170deg, #13161f 0%, #090b10 100%) !important;
    box-shadow: 0 36px 96px -24px rgb(0 0 0 / 0.96);
  }

  .hs-ceremony-progress {
    display: flex;
    gap: 0.3rem;
    margin: 0.55rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hs-ceremony-progress li {
    flex: 1 1 0;
  }

  .hs-ceremony-step {
    display: block;
    width: 100%;
    height: 4px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.14);
    cursor: pointer;
    transition: background-color 180ms ease;
  }

  .hs-ceremony-step[data-state='done'] {
    background: color-mix(in oklab, var(--hs-gold) 68%, transparent);
  }

  .hs-ceremony-step[data-state='current'] {
    background: var(--hs-gold-bright);
  }

  .hs-ceremony-step:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-ceremony-stage {
    position: relative;
    min-height: 20rem;
    padding: 1.35rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        64% 96% at 50% 0%,
        color-mix(in oklab, var(--aw-color, var(--hs-rim)) 24%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(160deg, #151923 0%, #0b0e14 100%);
    animation: hs-ceremony-reveal 360ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .hs-ceremony-stage[data-gold='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 62%, var(--hs-line));
    background:
      radial-gradient(
        60% 100% at 86% 78%,
        color-mix(in oklab, var(--aw-color, #e6b34b) 44%, transparent) 0%,
        transparent 72%
      ),
      radial-gradient(50% 80% at 15% 0%, rgb(230 179 75 / 0.22) 0%, transparent 68%),
      linear-gradient(145deg, #1c1811 0%, #0c0e14 100%);
  }

  .hs-ceremony-stage[data-user='true'] {
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--hs-rim) 55%, transparent);
  }

  .hs-ceremony-scroll {
    max-height: 54vh;
    overflow-y: auto;
    padding-right: 0.2rem;
  }

  .hs-ceremony-center {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 0.85rem;
    min-height: 17.5rem;
    text-align: center;
  }

  .hs-finale-crest {
    display: grid;
    place-items: center;
    width: 4.5rem;
    height: 4.5rem;
    border-radius: 999px;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 68%, transparent);
    background: radial-gradient(circle, rgb(230 179 75 / 0.24) 0%, rgb(230 179 75 / 0.06) 70%);
  }

  .hs-ceremony-hero-title {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: clamp(2.1rem, 4.6vw, 3.45rem);
    font-weight: 800;
    line-height: 0.92;
    letter-spacing: -0.015em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }

  .hs-ceremony-winner {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 13.5rem;
    align-items: end;
    gap: 1rem;
    min-height: 17.5rem;
  }

  .hs-ceremony-backdrop {
    position: absolute;
    inset: -1.35rem;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-ceremony-watermark {
    position: absolute;
    bottom: -0.25em;
    left: 0.75rem;
    font-family: var(--hs-font-display);
    font-size: 13rem;
    font-weight: 800;
    line-height: 0.75;
    color: rgb(255 255 255 / 0.045);
    user-select: none;
  }

  .hs-ceremony-logo-ghost {
    position: absolute;
    top: -1rem;
    right: 0;
    opacity: 0.16;
    transform: scale(1.45);
  }

  .hs-ceremony-winner-name {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: clamp(2.3rem, 5vw, 4rem);
    font-weight: 800;
    line-height: 0.88;
    letter-spacing: -0.015em;
    text-transform: uppercase;
    color: var(--hs-ink);
    text-shadow: 0 6px 24px rgb(0 0 0 / 0.78);
  }

  .hs-ceremony-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    padding: 0.38rem 0.65rem;
    border: 1px solid rgb(243 241 235 / 0.22);
    border-radius: 0.22rem;
    background: rgb(9 11 15 / 0.74);
    line-height: 1;
  }

  .hs-ceremony-chip strong {
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--hs-ink);
  }

  .hs-ceremony-chip[data-gold='true'] strong {
    color: var(--hs-gold-bright);
  }

  .hs-ceremony-chip em {
    font-family: var(--hs-font-body);
    font-size: 0.72rem;
    font-weight: 600;
    font-style: normal;
    color: var(--hs-muted);
  }

  .hs-ceremony-cutout {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 16rem;
    margin-bottom: -1.35rem;
    mask-image: linear-gradient(to top, transparent 0%, #000 16%, #000 100%);
    -webkit-mask-image: linear-gradient(to top, transparent 0%, #000 16%, #000 100%);
  }

  .hs-ceremony-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding-top: 0.2rem;
  }

  .hs-ceremony-confetti {
    position: absolute;
    inset: 0;
    z-index: 4;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-ceremony-confetti i {
    position: absolute;
    top: -0.9rem;
    left: var(--x);
    width: 0.42rem;
    height: 0.9rem;
    border-radius: 1px;
    opacity: 0;
    animation: hs-ceremony-confetti-fall var(--dur) cubic-bezier(0.2, 0.6, 0.35, 1) var(--delay)
      forwards;
  }

  .hs-ceremony-confetti i[data-tone='gold'] {
    background: var(--hs-gold-bright);
  }

  .hs-ceremony-confetti i[data-tone='team'] {
    background: var(--aw-color, var(--hs-rim));
  }

  .hs-ceremony-confetti i[data-tone='ink'] {
    background: var(--hs-ink);
  }

  @keyframes hs-ceremony-reveal {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.99);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes hs-ceremony-confetti-fall {
    0% {
      opacity: 0;
      transform: translate3d(0, 0, 0) rotate(0deg);
    }
    10% {
      opacity: 1;
    }
    78% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translate3d(var(--drift), 17rem, 0) rotate(var(--rot));
    }
  }

  @media (max-width: 600px) {
    :global(.hs-awards-night-dialog) {
      padding: 0.95rem 0.9rem;
    }

    .hs-ceremony-stage {
      min-height: 16rem;
      padding: 1rem 0.9rem;
    }

    .hs-ceremony-winner {
      grid-template-columns: 1fr;
      justify-items: center;
      text-align: center;
      min-height: 15rem;
    }

    .hs-ceremony-winner > div:nth-child(2) {
      justify-items: center;
    }

    .hs-ceremony-cutout {
      order: -1;
      height: 9.5rem;
      margin-bottom: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-ceremony-stage,
    .hs-ceremony-confetti i {
      animation: none;
    }

    .hs-ceremony-confetti {
      display: none;
    }

    .hs-ceremony-step {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    :global(.hs-awards-night-dialog) {
      gap: 1.098rem;
      padding: 1.403rem 1.525rem;
    }
    .hs-ceremony-progress {
      gap: 0.366rem;
    }
    .hs-ceremony-stage {
      padding: 1.647rem;
    }
    .hs-ceremony-scroll {
      padding-right: 0.244rem;
    }
    .hs-ceremony-center {
      gap: 1.037rem;
    }
    .hs-finale-crest {
      width: 5.58rem;
      height: 5.58rem;
    }
    .hs-ceremony-winner {
      gap: 1.22rem;
    }
    .hs-ceremony-chip {
      gap: 0.427rem;
      padding: 0.4636rem 0.793rem;
    }
    .hs-ceremony-chip strong {
      font-size: 1.605rem;
    }
    .hs-ceremony-chip em {
      font-size: 0.9144rem;
    }
    .hs-ceremony-footer {
      gap: 0.915rem;
      padding-top: 0.244rem;
    }
  }
</style>
