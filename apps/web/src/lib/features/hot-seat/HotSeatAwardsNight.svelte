<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import {
    ChevronLeft,
    ChevronRight,
    Crown,
    FastForward,
    Pause,
    Play,
    Sparkles,
    Star,
    Trophy,
  } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatAwardTeams from './HotSeatAwardTeams.svelte';
  import HotSeatAwardsRecapDialog from './HotSeatAwardsRecapDialog.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    archiveToAwardsView,
    awardsNightSlideHoldMs,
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

  // Confetti for every award reveal, with an extra wave for a user award or the
  // Finals MVP. Positions and timing are fixed so the celebration is
  // deterministic on every replay.
  const AWARD_CONFETTI = [
    { x: 4, delay: 0, duration: 2200, rotate: 260, drift: -26, tone: 'gold', shape: 'shard' },
    { x: 8, delay: 140, duration: 2500, rotate: -300, drift: 18, tone: 'team', shape: 'rect' },
    { x: 13, delay: 60, duration: 1950, rotate: 310, drift: -14, tone: 'white', shape: 'streamer' },
    { x: 18, delay: 300, duration: 2350, rotate: -240, drift: 28, tone: 'gold', shape: 'dot' },
    { x: 23, delay: 110, duration: 2050, rotate: 280, drift: -20, tone: 'ink', shape: 'rect' },
    { x: 29, delay: 240, duration: 2450, rotate: -330, drift: 16, tone: 'gold', shape: 'streamer' },
    { x: 34, delay: 40, duration: 1900, rotate: 240, drift: -30, tone: 'team', shape: 'shard' },
    { x: 39, delay: 360, duration: 2300, rotate: -260, drift: 22, tone: 'gold', shape: 'rect' },
    { x: 44, delay: 90, duration: 2150, rotate: 300, drift: -18, tone: 'white', shape: 'dot' },
    { x: 50, delay: 200, duration: 2400, rotate: -290, drift: 24, tone: 'team', shape: 'streamer' },
    { x: 56, delay: 30, duration: 1800, rotate: 250, drift: -22, tone: 'gold', shape: 'shard' },
    { x: 61, delay: 320, duration: 2500, rotate: -340, drift: 14, tone: 'ink', shape: 'rect' },
    { x: 66, delay: 120, duration: 2000, rotate: 320, drift: -16, tone: 'gold', shape: 'dot' },
    {
      x: 71,
      delay: 260,
      duration: 2350,
      rotate: -250,
      drift: 30,
      tone: 'white',
      shape: 'streamer',
    },
    { x: 76, delay: 70, duration: 2100, rotate: 280, drift: -24, tone: 'team', shape: 'rect' },
    { x: 81, delay: 340, duration: 2400, rotate: -310, drift: 20, tone: 'gold', shape: 'shard' },
    { x: 86, delay: 160, duration: 1900, rotate: 230, drift: -28, tone: 'ink', shape: 'dot' },
    { x: 90, delay: 280, duration: 2300, rotate: -270, drift: 24, tone: 'gold', shape: 'rect' },
    { x: 94, delay: 50, duration: 2050, rotate: 340, drift: -12, tone: 'team', shape: 'streamer' },
    { x: 98, delay: 180, duration: 2450, rotate: -220, drift: 16, tone: 'gold', shape: 'shard' },
  ] as const;

  const HIGHLIGHT_CONFETTI = [
    { x: 10, delay: 420, duration: 2700, rotate: 380, drift: 22, tone: 'gold', shape: 'streamer' },
    { x: 20, delay: 520, duration: 2400, rotate: -360, drift: -18, tone: 'white', shape: 'shard' },
    { x: 31, delay: 460, duration: 2850, rotate: 320, drift: 26, tone: 'gold', shape: 'dot' },
    {
      x: 42,
      delay: 560,
      duration: 2550,
      rotate: -400,
      drift: -22,
      tone: 'gold',
      shape: 'streamer',
    },
    { x: 54, delay: 480, duration: 2750, rotate: 360, drift: 18, tone: 'white', shape: 'rect' },
    { x: 63, delay: 540, duration: 2450, rotate: -340, drift: -16, tone: 'gold', shape: 'shard' },
    { x: 72, delay: 500, duration: 2800, rotate: 390, drift: 24, tone: 'gold', shape: 'streamer' },
    { x: 82, delay: 580, duration: 2500, rotate: -370, drift: -20, tone: 'white', shape: 'dot' },
    { x: 91, delay: 450, duration: 2650, rotate: 340, drift: 20, tone: 'gold', shape: 'shard' },
    { x: 16, delay: 640, duration: 2600, rotate: -330, drift: -14, tone: 'gold', shape: 'rect' },
    { x: 47, delay: 680, duration: 2900, rotate: 370, drift: 16, tone: 'gold', shape: 'streamer' },
    { x: 80, delay: 620, duration: 2700, rotate: -350, drift: -24, tone: 'white', shape: 'rect' },
  ] as const;

  // Shards flung outward from the opened envelope.
  const BURST_SPARKS = [
    {
      dx: '0px',
      dy: '-98px',
      rotate: '0deg',
      delay: '0ms',
      duration: 860,
      tone: 'gold',
      shape: 'star',
    },
    {
      dx: '50px',
      dy: '-84px',
      rotate: '45deg',
      delay: '30ms',
      duration: 820,
      tone: 'white',
      shape: 'rect',
    },
    {
      dx: '86px',
      dy: '-48px',
      rotate: '90deg',
      delay: '15ms',
      duration: 790,
      tone: 'gold',
      shape: 'streamer',
    },
    {
      dx: '106px',
      dy: '4px',
      rotate: '130deg',
      delay: '55ms',
      duration: 880,
      tone: 'team',
      shape: 'shard',
    },
    {
      dx: '88px',
      dy: '54px',
      rotate: '180deg',
      delay: '20ms',
      duration: 830,
      tone: 'gold',
      shape: 'rect',
    },
    {
      dx: '48px',
      dy: '86px',
      rotate: '225deg',
      delay: '70ms',
      duration: 900,
      tone: 'white',
      shape: 'dot',
    },
    {
      dx: '0px',
      dy: '100px',
      rotate: '270deg',
      delay: '35ms',
      duration: 850,
      tone: 'gold',
      shape: 'star',
    },
    {
      dx: '-48px',
      dy: '86px',
      rotate: '315deg',
      delay: '85ms',
      duration: 870,
      tone: 'team',
      shape: 'streamer',
    },
    {
      dx: '-88px',
      dy: '54px',
      rotate: '360deg',
      delay: '10ms',
      duration: 810,
      tone: 'gold',
      shape: 'rect',
    },
    {
      dx: '-106px',
      dy: '4px',
      rotate: '400deg',
      delay: '60ms',
      duration: 890,
      tone: 'white',
      shape: 'shard',
    },
    {
      dx: '-86px',
      dy: '-48px',
      rotate: '445deg',
      delay: '45ms',
      duration: 840,
      tone: 'gold',
      shape: 'streamer',
    },
    {
      dx: '-50px',
      dy: '-84px',
      rotate: '490deg',
      delay: '95ms',
      duration: 910,
      tone: 'team',
      shape: 'dot',
    },
    {
      dx: '132px',
      dy: '-86px',
      rotate: '520deg',
      delay: '120ms',
      duration: 1020,
      tone: 'gold',
      shape: 'shard',
    },
    {
      dx: '-128px',
      dy: '78px',
      rotate: '580deg',
      delay: '140ms',
      duration: 1040,
      tone: 'gold',
      shape: 'rect',
    },
    {
      dx: '122px',
      dy: '98px',
      rotate: '640deg',
      delay: '110ms',
      duration: 1000,
      tone: 'white',
      shape: 'star',
    },
    {
      dx: '-120px',
      dy: '-100px',
      rotate: '700deg',
      delay: '150ms',
      duration: 1060,
      tone: 'gold',
      shape: 'streamer',
    },
  ] as const;

  const RISING_EMBERS = [
    { x: 5, delay: 0, duration: 3200, drift: -16, size: 4, tone: 'gold' },
    { x: 13, delay: 600, duration: 2800, drift: 12, size: 3, tone: 'white' },
    { x: 21, delay: 1100, duration: 3600, drift: -10, size: 5, tone: 'team' },
    { x: 30, delay: 300, duration: 3000, drift: 18, size: 3, tone: 'gold' },
    { x: 39, delay: 1500, duration: 3400, drift: -14, size: 4, tone: 'white' },
    { x: 48, delay: 800, duration: 2700, drift: 10, size: 3, tone: 'team' },
    { x: 57, delay: 1700, duration: 3700, drift: -18, size: 5, tone: 'gold' },
    { x: 66, delay: 450, duration: 3100, drift: 14, size: 3, tone: 'white' },
    { x: 74, delay: 1300, duration: 2900, drift: -12, size: 4, tone: 'gold' },
    { x: 82, delay: 900, duration: 3500, drift: 16, size: 3, tone: 'team' },
    { x: 90, delay: 2000, duration: 3000, drift: -10, size: 4, tone: 'gold' },
    { x: 96, delay: 250, duration: 3300, drift: 12, size: 3, tone: 'white' },
  ] as const;

  const ENVELOPE_SPARKS = [
    { x: 3, y: 16, size: 0.56, delay: 0, duration: 2400 },
    { x: 92, y: 6, size: 0.42, delay: 400, duration: 2800 },
    { x: 82, y: 88, size: 0.6, delay: 900, duration: 2600 },
    { x: 12, y: 86, size: 0.4, delay: 1300, duration: 3000 },
    { x: 50, y: -9, size: 0.34, delay: 600, duration: 2200 },
    { x: 101, y: 46, size: 0.32, delay: 200, duration: 2700 },
    { x: -1, y: 54, size: 0.36, delay: 800, duration: 2500 },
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
    readonly championTeamId: string | null;
    readonly isReplay: boolean;
    readonly isArchive: boolean;
    readonly slides: readonly AwardsNightSlide[];
  }

  let open = $state(false);
  let recapOpen = $state(false);
  let autoPlay = $state(false);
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
  const isCelebration = $derived(
    currentSlide?.kind === 'winner' && (currentSlide.isUserTeam || currentSlide.isFinalsMvp),
  );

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
    readonly championTeamId: string | null;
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
    recapOpen = false;
    autoPlay = true;
    open = true;
  }

  // Auto-open once per (runId, seasonKey) right when regular season finishes and playoffs begin with 0 games played.
  $effect(() => {
    if (suppressed || open || recapOpen) return;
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
      championTeamId: null,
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
        championTeamId: hasChamp ? (run.playoffs?.championTeamId ?? null) : null,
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
        championTeamId: archive.championTeamId ?? null,
        isReplay: true,
        isArchive: true,
      });
    }
  });

  function finishCeremony(): void {
    if (presentation === null) return;
    if (!presentation.isArchive) {
      markAwardsNightSeen(run.runId, presentation.seasonKey);
    }
    autoPlay = false;
    recapOpen = true;
  }

  function closePresentation(): void {
    if (presentation !== null && !presentation.isArchive) {
      markAwardsNightSeen(run.runId, presentation.seasonKey);
    }
    autoPlay = false;
    open = false;
    recapOpen = false;
  }

  function closeRecap(): void {
    if (presentation !== null && !presentation.isArchive) {
      markAwardsNightSeen(run.runId, presentation.seasonKey);
    }
    autoPlay = false;
    recapOpen = false;
    open = false;
  }

  function replayFromRecap(): void {
    if (presentation === null) return;
    recapOpen = false;
    slideIndex = 0;
    autoPlay = true;
    open = true;
  }

  function handleOpenChange(next: boolean): void {
    if (!next) closePresentation();
  }

  function nextSlide(): void {
    autoPlay = false;
    if (isLast) {
      finishCeremony();
      return;
    }
    slideIndex += 1;
  }

  function prevSlide(): void {
    autoPlay = false;
    if (isFirst) return;
    slideIndex -= 1;
  }

  function goToSlide(index: number): void {
    if (index < 0 || index >= totalSlides) return;
    autoPlay = false;
    slideIndex = index;
  }

  function toggleAutoPlay(): void {
    autoPlay = !autoPlay;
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

  // Drives the ceremony automatically; any manual step pauses auto-play.
  $effect(() => {
    if (!open || !autoPlay || presentation === null || currentSlide === null) return;
    const hold = awardsNightSlideHoldMs(currentSlide);
    const timer = setTimeout(() => {
      if (isLast) {
        finishCeremony();
        return;
      }
      slideIndex += 1;
    }, hold);
    return () => clearTimeout(timer);
  });
</script>

<svelte:window onkeydown={handleKeydown} />

<DialogShell
  {open}
  onOpenChange={handleOpenChange}
  layout="center"
  size="xl"
  contentClass="hs-dialog hs-theme hs-awards-night-dialog"
  overlayClass="hs-awards-night-overlay"
  closeLabel="Dismiss Awards Night"
  showClose={false}
>
  {#snippet header()}
    {#if presentation !== null}
      <div class="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="hs-gold-seal hs-ceremony-brand inline-flex items-center gap-1 rounded-[0.2rem] px-2 py-0.5 text-xs font-bold"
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
        {#if !isLast}
          <Button size="sm" tone="ghost" onclick={finishCeremony}>
            <FastForward size={14} aria-hidden="true" />
            Skip to recap
          </Button>
        {/if}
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
              onclick={() => goToSlide(idx)}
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
        data-celebrate={isCelebration ? 'true' : undefined}
        style={`--aw-color:${stageTeamColors.primary};--aw-color-2:${stageTeamColors.secondary};`}
      >
        <div class="hs-ceremony-fx" aria-hidden="true">
          {#if currentSlide.kind === 'winner' || currentSlide.kind === 'finale' || currentSlide.kind === 'intro'}
            <span class="hs-ceremony-rays"></span>
          {/if}
          <span class="hs-ceremony-sweep"></span>
          <span class="hs-ceremony-flash"></span>
          <div class="hs-ceremony-embers">
            {#each RISING_EMBERS as ember, index (index)}
              <span
                data-tone={ember.tone}
                style={`--ex:${ember.x}%;--edelay:${ember.delay}ms;--edur:${ember.duration}ms;--edrift:${ember.drift}px;--esize:${ember.size}px;`}
              ></span>
            {/each}
          </div>
        </div>

        {#if currentSlide.kind === 'winner'}
          <div class="hs-envelope-reveal" aria-hidden="true">
            <span class="hs-envelope-beam"></span>
            <span class="hs-envelope-pulse"></span>
            <div class="hs-envelope-open">
              <span class="hs-envelope-open-back"></span>
              <span class="hs-envelope-open-letter"></span>
              <span class="hs-envelope-open-front"></span>
              <span class="hs-envelope-open-flap"></span>
              <span class="hs-envelope-open-seal"></span>
            </div>
          </div>
          <span class="hs-ceremony-ring" aria-hidden="true"></span>
          <div class="hs-ceremony-sparks" aria-hidden="true">
            {#each BURST_SPARKS as spark, index (index)}
              <i
                data-tone={spark.tone}
                data-shape={spark.shape}
                style={`--bx:${spark.dx};--by:${spark.dy};--brot:${spark.rotate};--sdelay:${spark.delay};--sdur:${spark.duration}ms;`}
              ></i>
            {/each}
          </div>
        {/if}

        {#if currentSlide.kind === 'intro'}
          <div class="hs-ceremony-center hs-ceremony-intro">
            <div class="hs-envelope-hero" aria-hidden="true">
              <span class="hs-envelope-hero-rays"></span>
              <div class="hs-envelope-float">
                <div class="hs-envelope">
                  <span class="hs-envelope-pocket"></span>
                  <span class="hs-envelope-flap"></span>
                  <span class="hs-envelope-seal">
                    <TeamLogo
                      team={teamIdentityOf(userTeam)}
                      seasonKey={currentSlide.seasonKey}
                      size="md"
                      eager
                    />
                  </span>
                </div>
              </div>
              <div class="hs-envelope-orbit">
                {#each ENVELOPE_SPARKS as spark, index (index)}
                  <i
                    style={`--ox:${spark.x}%;--oy:${spark.y}%;--osize:${spark.size}rem;--odelay:${spark.delay}ms;--odur:${spark.duration}ms;`}
                  ></i>
                {/each}
              </div>
            </div>
            <p
              class="hs-ceremony-kicker m-0 font-mono text-xs font-semibold text-[var(--hs-gold-bright)]"
            >
              {currentSlide.seasonKey}
              {currentSlide.isArchive ? 'Season Archive' : 'Regular Season Complete'}
            </p>
            <h2 class="hs-ceremony-hero-title">
              {currentSlide.isArchive ? 'Awards Night Recap' : 'The Envelopes Are Sealed'}
            </h2>
            <span class="hs-ceremony-rule" aria-hidden="true"></span>
            <p
              class="hs-ceremony-lead m-0 max-w-128 text-sm leading-relaxed text-[var(--hs-muted)]"
            >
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

            <div class="hs-ceremony-copy relative z-[2] grid min-w-0 gap-2.5 content-center">
              <div class="hs-ceremony-meta flex flex-wrap items-center gap-2">
                <span
                  class="hs-gold-seal hs-ceremony-pill inline-flex items-center gap-1.5 rounded-[0.22rem] px-2.5 py-1 text-xs font-bold"
                >
                  {#if currentSlide.isFinalsMvp}
                    <Trophy size={13} aria-hidden="true" />
                  {:else}
                    <Crown size={13} aria-hidden="true" />
                  {/if}
                  {currentSlide.award.title}
                </span>
                {#if currentSlide.isUserTeam}
                  <span class="hs-ceremony-pill">
                    <Badge tone="primary">
                      <Sparkles size={11} aria-hidden="true" />
                      Your franchise
                    </Badge>
                  </span>
                {/if}
              </div>

              <div
                class="hs-ceremony-team flex items-center gap-2 text-sm font-semibold text-[#e2e5ec]"
              >
                <TeamLogo team={meta.identity} seasonKey={presentation.seasonKey} size="sm" eager />
                <span>{meta.name}</span>
              </div>

              <h2 class="hs-ceremony-winner-name">
                {currentSlide.award.displayName ?? '—'}
              </h2>

              {#if chips.length > 0}
                <div class="hs-ceremony-chips mt-1 flex flex-wrap gap-2">
                  {#each chips as chip, ci (ci)}
                    <span
                      class="hs-ceremony-chip"
                      data-gold={currentSlide.isFinalsMvp ? 'true' : undefined}
                      style={`--chip-i:${ci};`}
                    >
                      <strong>{chip.value}</strong>
                      {#if chip.label}<em>{chip.label}</em>{/if}
                    </span>
                  {/each}
                </div>
              {:else}
                <p class="hs-ceremony-statline m-0 text-sm text-[var(--hs-muted)]">
                  {currentSlide.award.statLine}
                </p>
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
          <div class="grid gap-3 hs-ceremony-scroll hs-ceremony-roster">
            <div class="hs-ceremony-scroll-head flex items-center gap-2">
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
          <div class="grid gap-3 hs-ceremony-scroll hs-ceremony-roster">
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
          <div class="hs-ceremony-center hs-ceremony-finale">
            <span class="hs-ceremony-ring" aria-hidden="true"></span>
            <div class="hs-finale-crest">
              <Trophy size={30} class="hs-gold-text" aria-hidden="true" />
            </div>
            <p
              class="hs-ceremony-kicker m-0 font-mono text-xs font-semibold text-[var(--hs-gold-bright)]"
            >
              {currentSlide.seasonKey}
            </p>
            <h2 class="hs-ceremony-hero-title">
              {currentSlide.isArchive ? 'Ceremony complete' : 'Playoffs tip off now'}
            </h2>
            <span class="hs-ceremony-rule" aria-hidden="true"></span>
            <p
              class="hs-ceremony-lead m-0 max-w-120 text-sm leading-relaxed text-[var(--hs-muted)]"
            >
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

        {#if currentSlide.kind === 'winner' || currentSlide.kind === 'finale'}
          <div
            class="hs-ceremony-confetti"
            data-rich={isCelebration ? 'true' : undefined}
            aria-hidden="true"
          >
            {#each AWARD_CONFETTI as piece, index (index)}
              <i
                data-tone={piece.tone}
                data-shape={piece.shape}
                style={`--x:${piece.x}%;--delay:${piece.delay}ms;--dur:${piece.duration}ms;--rot:${piece.rotate}deg;--drift:${piece.drift}px;`}
              ></i>
            {/each}
            {#if isCelebration}
              {#each HIGHLIGHT_CONFETTI as piece, index (index)}
                <i
                  class="hs-confetti-extra"
                  data-tone={piece.tone}
                  data-shape={piece.shape}
                  style={`--x:${piece.x}%;--delay:${piece.delay}ms;--dur:${piece.duration}ms;--rot:${piece.rotate}deg;--drift:${piece.drift}px;`}
                ></i>
              {/each}
            {/if}
          </div>
        {/if}
      </div>
    {/key}

    <footer class="hs-ceremony-footer">
      <div class="hs-ceremony-footer-cluster">
        <Button size="sm" tone="secondary" disabled={isFirst} onclick={prevSlide}>
          <ChevronLeft size={15} aria-hidden="true" />
          Back
        </Button>
        <Button size="sm" tone="secondary" aria-pressed={autoPlay} onclick={toggleAutoPlay}>
          {#if autoPlay}
            <Pause size={14} aria-hidden="true" />
            Pause
          {:else}
            <Play size={14} aria-hidden="true" />
            Auto-play
          {/if}
        </Button>
      </div>
      <span class="hs-ceremony-footer-status">
        {slideIndex + 1} / {totalSlides}
        <span class="hidden sm:inline"> · {currentSlide.label}</span>
      </span>
      <div class="hs-ceremony-footer-cluster hs-ceremony-footer-end">
        <Button size="sm" tone="primary" onclick={nextSlide}>
          {#if isLast}
            View recap
            <Trophy size={14} aria-hidden="true" />
          {:else}
            Next
            <ChevronRight size={15} aria-hidden="true" />
          {/if}
        </Button>
      </div>
    </footer>
  {/if}
</DialogShell>

{#if presentation !== null}
  <HotSeatAwardsRecapDialog
    open={recapOpen}
    {run}
    seasonKey={presentation.seasonKey}
    view={presentation.view}
    slides={presentation.slides}
    championTeamId={presentation.championTeamId}
    isReplay={presentation.isReplay}
    isArchive={presentation.isArchive}
    onOpenChange={(nextOpen) => {
      if (!nextOpen) closeRecap();
    }}
    onreplay={replayFromRecap}
  />
{/if}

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

  .hs-ceremony-brand {
    position: relative;
    overflow: hidden;
  }

  .hs-ceremony-brand::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(
      100deg,
      transparent 30%,
      rgb(255 255 255 / 0.55) 50%,
      transparent 70%
    );
    translate: -130% 0;
    animation: hs-brand-sheen 4.4s ease-in-out 900ms infinite;
    pointer-events: none;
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
    transition:
      background-color 240ms ease,
      box-shadow 240ms ease,
      transform 240ms ease;
  }

  .hs-ceremony-step[data-state='done'] {
    background: color-mix(in oklab, var(--hs-gold) 68%, transparent);
  }

  .hs-ceremony-step[data-state='current'] {
    background: linear-gradient(90deg, var(--hs-gold) 0%, var(--hs-gold-bright) 100%);
    box-shadow: 0 0 14px color-mix(in oklab, var(--hs-gold) 78%, transparent);
    transform: scaleY(1.45);
    animation: hs-step-pulse 1.8s ease-in-out infinite;
  }

  .hs-ceremony-step:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-ceremony-stage {
    --fx: 1;
    --fy: 1;
    --bscale: 1;
    --rays-opacity: 0.4;
    position: relative;
    min-height: 20rem;
    padding: 1.35rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        64% 96% at 50% 0%,
        color-mix(in oklab, var(--aw-color, var(--hs-rim)) 26%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(160deg, #151923 0%, #0b0e14 100%);
    isolation: isolate;
    animation: hs-ceremony-stage-in 520ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .hs-ceremony-stage[data-celebrate='true'] {
    --rays-opacity: 0.58;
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

  .hs-ceremony-fx {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-ceremony-rays {
    position: absolute;
    left: 50%;
    top: 44%;
    width: min(62rem, 150%);
    aspect-ratio: 1;
    translate: -50% -50%;
    background: repeating-conic-gradient(
      from 0deg,
      color-mix(in oklab, var(--hs-gold-bright) 36%, transparent) 0deg 6deg,
      transparent 6deg 20deg,
      color-mix(in oklab, var(--aw-color, var(--hs-gold)) 30%, transparent) 20deg 25deg,
      transparent 25deg 42deg
    );
    -webkit-mask-image: radial-gradient(circle, #000 0%, rgb(0 0 0 / 0.55) 36%, transparent 68%);
    mask-image: radial-gradient(circle, #000 0%, rgb(0 0 0 / 0.55) 36%, transparent 68%);
    animation:
      hs-rays-spin 30s linear infinite,
      hs-rays-in 800ms ease-out both;
  }

  .hs-ceremony-sweep {
    position: absolute;
    top: -20%;
    bottom: -20%;
    left: 0;
    width: 38%;
    background: linear-gradient(
      90deg,
      transparent 0%,
      rgb(255 246 218 / 0.16) 46%,
      rgb(255 255 255 / 0.24) 52%,
      transparent 100%
    );
    skew: -16deg;
    translate: -130% 0;
    opacity: 0;
    animation: hs-ceremony-sweep 920ms cubic-bezier(0.2, 0.8, 0.3, 1) 60ms both;
  }

  .hs-ceremony-flash {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      circle at 50% 45%,
      rgb(255 247 221 / 0.92) 0%,
      rgb(247 217 137 / 0.42) 26%,
      transparent 64%
    );
    mix-blend-mode: screen;
    opacity: 0;
    animation: hs-ceremony-flash 680ms ease-out both;
  }

  .hs-ceremony-embers {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  .hs-ceremony-embers span {
    position: absolute;
    bottom: -0.8rem;
    left: var(--ex);
    width: var(--esize);
    height: var(--esize);
    border-radius: 999px;
    background: var(--hs-gold-bright);
    box-shadow: 0 0 0.55rem rgb(247 217 137 / 0.85);
    opacity: 0;
    animation: hs-ember-rise var(--edur) linear var(--edelay) infinite;
  }

  .hs-ceremony-embers span[data-tone='white'] {
    background: #fff6dd;
    box-shadow: 0 0 0.55rem rgb(255 246 221 / 0.8);
  }

  .hs-ceremony-embers span[data-tone='team'] {
    background: var(--aw-color, var(--hs-rim));
    box-shadow: 0 0 0.55rem color-mix(in oklab, var(--aw-color, var(--hs-rim)) 80%, transparent);
  }

  .hs-ceremony-scroll {
    position: relative;
    z-index: 2;
    max-height: 54vh;
    overflow-y: auto;
    padding-right: 0.2rem;
  }

  .hs-ceremony-scroll-head {
    animation: hs-rise-in 460ms cubic-bezier(0.16, 1, 0.3, 1) 60ms both;
  }

  .hs-ceremony-center {
    position: relative;
    z-index: 2;
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 0.85rem;
    min-height: 17.5rem;
    text-align: center;
  }

  .hs-ceremony-kicker {
    animation: hs-rise-in 500ms cubic-bezier(0.16, 1, 0.3, 1) 220ms both;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .hs-ceremony-rule {
    display: block;
    width: 5.5rem;
    height: 2px;
    border-radius: 999px;
    background: linear-gradient(90deg, transparent, var(--hs-gold-bright), transparent);
    transform-origin: center;
    animation: hs-rule-grow 700ms cubic-bezier(0.16, 1, 0.3, 1) 260ms both;
  }

  .hs-ceremony-lead {
    animation: hs-rise-in 520ms cubic-bezier(0.16, 1, 0.3, 1) 320ms both;
  }

  /* Sealed envelope hero (intro slide) */
  .hs-envelope-hero {
    position: relative;
    display: grid;
    place-items: center;
    width: clamp(10.5rem, 58vw, 18rem);
    margin: 0.5rem auto 0.25rem;
    animation: hs-rise-in 520ms cubic-bezier(0.16, 1, 0.3, 1) 20ms both;
  }

  .hs-envelope-hero-rays {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 185%;
    aspect-ratio: 1;
    translate: -50% -50%;
    background: repeating-conic-gradient(
      from 0deg,
      color-mix(in oklab, var(--hs-gold-bright) 34%, transparent) 0deg 8deg,
      transparent 8deg 26deg
    );
    -webkit-mask-image: radial-gradient(circle, #000 0%, rgb(0 0 0 / 0.5) 38%, transparent 68%);
    mask-image: radial-gradient(circle, #000 0%, rgb(0 0 0 / 0.5) 38%, transparent 68%);
    opacity: 0.45;
    animation:
      hs-rays-spin 26s linear infinite,
      hs-rays-in 800ms ease-out both;
    pointer-events: none;
  }

  .hs-envelope-float {
    position: relative;
    z-index: 1;
    width: 100%;
    animation: hs-envelope-bob 5.5s ease-in-out 700ms infinite;
  }

  .hs-envelope {
    position: relative;
    width: 100%;
    aspect-ratio: 1.56;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 55%, #2a2f3d);
    border-radius: 0.55rem;
    background:
      linear-gradient(135deg, rgb(255 255 255 / 0.07), transparent 42%),
      linear-gradient(160deg, #222a3c 0%, #131a27 55%, #0c1018 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.18),
      0 26px 50px -22px rgb(0 0 0 / 0.95),
      0 0 46px -10px color-mix(in oklab, var(--hs-gold) 36%, transparent);
    animation: hs-envelope-pop 640ms cubic-bezier(0.2, 1.2, 0.3, 1) both;
  }

  .hs-envelope-pocket {
    position: absolute;
    inset: 0;
    z-index: 1;
    background:
      linear-gradient(
        to bottom right,
        transparent calc(50% - 0.7px),
        rgb(247 217 137 / 0.22) 50%,
        transparent calc(50% + 0.7px)
      ),
      linear-gradient(
        to bottom left,
        transparent calc(50% - 0.7px),
        rgb(247 217 137 / 0.22) 50%,
        transparent calc(50% + 0.7px)
      );
  }

  .hs-envelope-flap {
    position: absolute;
    inset: 0 0 auto;
    height: 58%;
    z-index: 2;
    clip-path: polygon(0 0, 100% 0, 50% 100%);
    background:
      linear-gradient(180deg, rgb(255 255 255 / 0.09), transparent 38%),
      linear-gradient(165deg, #303b54 0%, #1c2436 62%, #151c2b 100%);
    filter: drop-shadow(0 3px 5px rgb(0 0 0 / 0.55));
  }

  .hs-envelope-seal {
    position: absolute;
    left: 50%;
    top: 49%;
    z-index: 3;
    display: grid;
    place-items: center;
    width: 36%;
    aspect-ratio: 1;
    translate: -50% -50%;
    animation: hs-seal-pulse 2.4s ease-in-out 700ms infinite;
  }

  .hs-envelope-seal :global(.team-logo) {
    width: 100%;
    height: 100%;
    filter: drop-shadow(0 2px 4px rgb(0 0 0 / 0.55));
  }

  .hs-envelope-orbit {
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
  }

  .hs-envelope-orbit i {
    position: absolute;
    left: var(--ox);
    top: var(--oy);
    width: var(--osize);
    height: var(--osize);
    background: var(--hs-gold-bright);
    clip-path: polygon(50% 0%, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0% 50%, 38% 38%);
    opacity: 0.55;
    filter: drop-shadow(0 0 6px rgb(247 217 137 / 0.9));
    animation: hs-envelope-twinkle var(--odur) ease-in-out var(--odelay) infinite;
  }

  /* Winner envelope opening reveal */
  .hs-envelope-reveal {
    position: absolute;
    inset: 0;
    z-index: 6;
    display: grid;
    place-items: center;
    overflow: hidden;
    pointer-events: none;
    animation: hs-envelope-overlay 780ms ease-out both;
  }

  .hs-envelope-beam {
    position: absolute;
    left: 50%;
    top: 50%;
    width: clamp(10rem, 48vw, 22rem);
    height: 66%;
    translate: -50% -100%;
    transform-origin: 50% 100%;
    background: linear-gradient(
      to top,
      rgb(255 236 190 / 0.95) 0%,
      rgb(255 236 190 / 0.32) 46%,
      transparent 88%
    );
    clip-path: polygon(36% 100%, 64% 100%, 100% 0, 0 0);
    filter: blur(10px);
    mix-blend-mode: screen;
    animation: hs-beam-burst 760ms ease-out both;
  }

  .hs-envelope-pulse {
    position: absolute;
    left: 50%;
    top: 50%;
    width: min(11rem, 52vw);
    aspect-ratio: 1;
    translate: -50% -50%;
    border-radius: 999px;
    border: 2px solid rgb(247 217 137 / 0.92);
    box-shadow:
      0 0 40px rgb(247 217 137 / 0.5),
      inset 0 0 30px rgb(247 217 137 / 0.32);
    animation: hs-ring-burst 760ms cubic-bezier(0.16, 0.8, 0.3, 1) 120ms both;
  }

  .hs-envelope-open {
    position: relative;
    z-index: 2;
    width: clamp(8rem, 34vw, 12rem);
    aspect-ratio: 1.5;
    perspective: 30rem;
    animation: hs-open-envelope 700ms cubic-bezier(0.2, 0.9, 0.25, 1) both;
  }

  .hs-envelope-open-back,
  .hs-envelope-open-front,
  .hs-envelope-open-flap,
  .hs-envelope-open-letter,
  .hs-envelope-open-seal {
    position: absolute;
    display: block;
  }

  .hs-envelope-open-back {
    inset: 0;
    z-index: 1;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 62%, transparent);
    border-radius: 0.4rem;
    background: linear-gradient(160deg, #2a344e 0%, #121827 100%);
    box-shadow:
      0 0 34px rgb(247 217 137 / 0.42),
      inset 0 1px 0 rgb(255 255 255 / 0.2);
  }

  .hs-envelope-open-letter {
    left: 9%;
    right: 9%;
    top: 8%;
    height: 78%;
    z-index: 2;
    border-radius: 0.16rem;
    background: linear-gradient(180deg, #fff7dd 0%, #f2d489 48%, #d8a83f 100%);
    box-shadow: 0 0 26px rgb(247 217 137 / 0.78);
    translate: 0 14%;
    opacity: 0;
    animation: hs-open-letter 700ms cubic-bezier(0.2, 0.9, 0.25, 1) both;
  }

  .hs-envelope-open-front {
    inset: 0;
    z-index: 3;
    top: 26%;
    border-radius: 0 0 0.4rem 0.4rem;
    clip-path: polygon(0 0, 50% 46%, 100% 0, 100% 100%, 0 100%);
    background: linear-gradient(170deg, #27314a 0%, #141b2b 72%);
  }

  .hs-envelope-open-flap {
    inset: 0 0 auto;
    height: 60%;
    z-index: 4;
    clip-path: polygon(0 0, 100% 0, 50% 100%);
    background: linear-gradient(180deg, #33405b 0%, #1d2639 100%);
    transform-origin: 50% 0%;
    backface-visibility: hidden;
    animation: hs-open-flap 700ms cubic-bezier(0.3, 0.9, 0.3, 1) both;
  }

  .hs-envelope-open-seal {
    left: 50%;
    top: 49%;
    z-index: 5;
    width: 24%;
    aspect-ratio: 1;
    translate: -50% -50%;
    border-radius: 999px;
    background: radial-gradient(circle at 35% 30%, #fff3c9 0%, var(--hs-gold) 56%, #7a4f12 100%);
    box-shadow:
      0 0 0 2px rgb(0 0 0 / 0.35),
      0 0 18px rgb(247 217 137 / 0.72);
    animation: hs-open-seal 700ms ease-in both;
  }

  .hs-ceremony-ring {
    position: absolute;
    left: 50%;
    top: 45%;
    z-index: 1;
    width: min(18rem, 66vw);
    aspect-ratio: 1;
    translate: -50% -50%;
    border-radius: 999px;
    border: 2px solid color-mix(in oklab, var(--hs-gold-bright) 80%, transparent);
    box-shadow: 0 0 34px color-mix(in oklab, var(--hs-gold) 42%, transparent);
    opacity: 0;
    pointer-events: none;
    animation: hs-ring-burst 920ms cubic-bezier(0.16, 0.8, 0.3, 1) 220ms both;
  }

  .hs-ceremony-sparks {
    position: absolute;
    inset: 0;
    z-index: 4;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-ceremony-sparks i {
    position: absolute;
    left: 50%;
    top: 46%;
    width: 0.4rem;
    height: 0.8rem;
    border-radius: 1px;
    background: var(--hs-gold-bright);
    opacity: 0;
    box-shadow: 0 0 8px rgb(247 217 137 / 0.55);
    animation: hs-spark-fly var(--sdur, 880ms) cubic-bezier(0.14, 0.72, 0.3, 1)
      calc(180ms + var(--sdelay, 0ms)) both;
  }

  .hs-ceremony-sparks i[data-tone='white'] {
    background: #fff6dd;
  }

  .hs-ceremony-sparks i[data-tone='team'] {
    background: var(--aw-color, var(--hs-rim));
  }

  .hs-ceremony-sparks i[data-shape='dot'] {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 999px;
  }

  .hs-ceremony-sparks i[data-shape='streamer'] {
    width: 0.26rem;
    height: 1.15rem;
    border-radius: 999px;
  }

  .hs-ceremony-sparks i[data-shape='shard'] {
    width: 0.46rem;
    height: 0.68rem;
    clip-path: polygon(50% 0, 100% 100%, 0 100%);
  }

  .hs-ceremony-sparks i[data-shape='star'] {
    width: 0.58rem;
    height: 0.58rem;
    clip-path: polygon(50% 0%, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0% 50%, 38% 38%);
  }

  .hs-finale-crest {
    display: grid;
    place-items: center;
    width: 4.5rem;
    height: 4.5rem;
    border-radius: 999px;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 68%, transparent);
    background: radial-gradient(circle, rgb(230 179 75 / 0.24) 0%, rgb(230 179 75 / 0.06) 70%);
    box-shadow: 0 0 32px -6px color-mix(in oklab, var(--hs-gold) 55%, transparent);
    animation: hs-crest-pop 620ms cubic-bezier(0.34, 1.56, 0.64, 1) both;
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
    text-wrap: balance;
    animation: hs-title-rise 620ms cubic-bezier(0.16, 1, 0.3, 1) 120ms both;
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
    animation: hs-watermark-slam 680ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .hs-ceremony-logo-ghost {
    position: absolute;
    top: -1rem;
    right: 0;
    opacity: 0.16;
    transform: scale(1.45);
    animation: hs-ghost-in 820ms cubic-bezier(0.16, 1, 0.3, 1) 100ms both;
  }

  .hs-ceremony-copy {
    animation: none;
  }

  .hs-ceremony-meta {
    animation: hs-rise-in 480ms cubic-bezier(0.16, 1, 0.3, 1) 200ms both;
  }

  .hs-ceremony-pill {
    display: inline-flex;
  }

  .hs-ceremony-team {
    animation: hs-rise-in 500ms cubic-bezier(0.16, 1, 0.3, 1) 260ms both;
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
    text-wrap: balance;
    overflow-wrap: anywhere;
    animation: hs-name-slam 620ms cubic-bezier(0.16, 1, 0.3, 1) 240ms both;
  }

  .hs-ceremony-stage[data-celebrate='true'] .hs-ceremony-winner-name {
    color: #fff8e7;
    text-shadow:
      0 6px 24px rgb(0 0 0 / 0.78),
      0 0 34px rgb(247 217 137 / 0.32);
  }

  .hs-ceremony-chips {
    animation: none;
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
    animation: hs-chip-pop 480ms cubic-bezier(0.34, 1.56, 0.64, 1)
      calc(420ms + var(--chip-i, 0) * 70ms) both;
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

  .hs-ceremony-statline {
    animation: hs-rise-in 480ms cubic-bezier(0.16, 1, 0.3, 1) 380ms both;
  }

  .hs-ceremony-cutout {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 16rem;
    margin-bottom: -1.35rem;
    transform-origin: 50% 100%;
    mask-image: linear-gradient(to top, transparent 0%, #000 16%, #000 100%);
    -webkit-mask-image: linear-gradient(to top, transparent 0%, #000 16%, #000 100%);
    animation: hs-cutout-rise 680ms cubic-bezier(0.16, 1, 0.3, 1) 180ms both;
  }

  .hs-ceremony-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem 0.75rem;
    padding-top: 0.2rem;
  }

  .hs-ceremony-footer-cluster {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .hs-ceremony-footer-status {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .hs-ceremony-confetti {
    position: absolute;
    inset: 0;
    z-index: 5;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-ceremony-confetti i {
    position: absolute;
    top: -1.2rem;
    left: var(--x);
    width: 0.4rem;
    height: 0.84rem;
    border-radius: 1px;
    background: var(--hs-gold-bright);
    opacity: 0;
    animation: hs-confetti-fall var(--dur) cubic-bezier(0.2, 0.6, 0.35, 1)
      calc(180ms + var(--delay)) both;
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

  .hs-ceremony-confetti i[data-tone='white'] {
    background: #fff6dd;
  }

  .hs-ceremony-confetti i[data-shape='dot'] {
    width: 0.48rem;
    height: 0.48rem;
    border-radius: 999px;
  }

  .hs-ceremony-confetti i[data-shape='streamer'] {
    width: 0.24rem;
    height: 1.35rem;
    border-radius: 999px;
  }

  .hs-ceremony-confetti i[data-shape='shard'] {
    width: 0.5rem;
    height: 0.68rem;
    clip-path: polygon(50% 0, 100% 100%, 0 100%);
  }

  .hs-ceremony-confetti i[data-shape='rect'] {
    width: 0.44rem;
    height: 0.76rem;
  }

  .hs-ceremony-confetti i[data-tone='gold'][data-shape='streamer'],
  .hs-ceremony-confetti i[data-tone='white'][data-shape='streamer'] {
    box-shadow: 0 0 8px rgb(247 217 137 / 0.5);
  }

  .hs-ceremony-confetti[data-rich='true'] i[data-tone='gold'] {
    box-shadow: 0 0 10px rgb(247 217 137 / 0.62);
  }

  @keyframes hs-ceremony-stage-in {
    0% {
      opacity: 0;
      transform: translateY(14px) scale(0.972);
      filter: blur(8px);
    }
    55% {
      opacity: 1;
      filter: blur(0);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1);
      filter: none;
    }
  }

  @keyframes hs-ceremony-sweep {
    0% {
      translate: -130% 0;
      opacity: 0;
    }
    16% {
      opacity: 1;
    }
    100% {
      translate: 360% 0;
      opacity: 0;
    }
  }

  @keyframes hs-ceremony-flash {
    0% {
      opacity: 0;
    }
    16% {
      opacity: 0.82;
    }
    100% {
      opacity: 0;
    }
  }

  @keyframes hs-rays-spin {
    to {
      rotate: 360deg;
    }
  }

  @keyframes hs-rays-in {
    from {
      opacity: 0;
      scale: 0.82;
    }
    to {
      opacity: var(--rays-opacity, 0.42);
      scale: 1;
    }
  }

  @keyframes hs-ember-rise {
    0% {
      opacity: 0;
      transform: translate3d(0, 0, 0) scale(0.6);
    }
    12% {
      opacity: 0.9;
    }
    70% {
      opacity: 0.65;
    }
    100% {
      opacity: 0;
      transform: translate3d(calc(var(--edrift) * var(--fx, 1)), calc(-20rem * var(--fy, 1)), 0)
        scale(1.15);
    }
  }

  @keyframes hs-envelope-bob {
    0%,
    100% {
      transform: translateY(0) rotate(-1.2deg);
    }
    50% {
      transform: translateY(-5px) rotate(1.1deg);
    }
  }

  @keyframes hs-envelope-pop {
    0% {
      opacity: 0;
      transform: translateY(16px) scale(0.68) rotate(-4deg);
    }
    60% {
      opacity: 1;
      transform: translateY(-3px) scale(1.04) rotate(1deg);
    }
    100% {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes hs-seal-pulse {
    0%,
    100% {
      scale: 1;
    }
    50% {
      scale: 1.06;
    }
  }

  @keyframes hs-envelope-twinkle {
    0%,
    100% {
      opacity: 0.18;
      scale: 0.55;
      rotate: 0deg;
    }
    50% {
      opacity: 1;
      scale: 1.15;
      rotate: 45deg;
    }
  }

  @keyframes hs-envelope-overlay {
    0%,
    68% {
      opacity: 1;
      visibility: visible;
    }
    100% {
      opacity: 0;
      visibility: hidden;
    }
  }

  @keyframes hs-open-envelope {
    0% {
      opacity: 0;
      translate: 0 14px;
      scale: 0.55;
      rotate: -4deg;
    }
    18% {
      opacity: 1;
      translate: 0 0;
      scale: 1.04;
      rotate: 0deg;
    }
    55% {
      opacity: 1;
      translate: 0 -4px;
      scale: 1.08;
      rotate: 0deg;
    }
    78% {
      opacity: 1;
      translate: 0 -10px;
      scale: 1.4;
      rotate: 0deg;
    }
    100% {
      opacity: 0;
      translate: 0 -20px;
      scale: 1.8;
      rotate: 0deg;
    }
  }

  @keyframes hs-open-flap {
    0%,
    22% {
      transform: rotateX(0deg);
    }
    55%,
    100% {
      transform: rotateX(178deg);
    }
  }

  @keyframes hs-open-letter {
    0%,
    26% {
      translate: 0 14%;
      opacity: 0;
    }
    42% {
      opacity: 1;
    }
    70%,
    100% {
      translate: 0 -52%;
      opacity: 0.85;
    }
  }

  @keyframes hs-open-seal {
    0%,
    22% {
      opacity: 1;
      scale: 1;
      rotate: 0deg;
    }
    36% {
      opacity: 1;
      scale: 1.28;
      rotate: 10deg;
    }
    52%,
    100% {
      opacity: 0;
      scale: 0.35;
      rotate: 30deg;
    }
  }

  @keyframes hs-beam-burst {
    0% {
      opacity: 0;
      scale: 0.4 0.2;
    }
    24% {
      opacity: 0.95;
      scale: 1 1.05;
    }
    60% {
      opacity: 0.55;
      scale: 1.15 1;
    }
    100% {
      opacity: 0;
      scale: 1.4 0.7;
    }
  }

  @keyframes hs-ring-burst {
    0% {
      opacity: 0;
      scale: 0.2;
    }
    14% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      scale: 2.6;
    }
  }

  @keyframes hs-spark-fly {
    0% {
      opacity: 0;
      translate: 0 0;
      rotate: 0deg;
      scale: 0.3;
    }
    10% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      translate: calc(var(--bx) * var(--bscale, 1)) calc(var(--by) * var(--bscale, 1));
      rotate: var(--brot);
      scale: 0.9;
    }
  }

  @keyframes hs-title-rise {
    0% {
      opacity: 0;
      transform: translateY(14px) scale(0.94);
      letter-spacing: 0.06em;
      filter: blur(7px);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1);
      letter-spacing: -0.015em;
      filter: blur(0);
    }
  }

  @keyframes hs-rise-in {
    from {
      opacity: 0;
      transform: translateY(12px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes hs-rule-grow {
    from {
      opacity: 0;
      transform: scaleX(0);
    }
    to {
      opacity: 1;
      transform: scaleX(1);
    }
  }

  @keyframes hs-crest-pop {
    0% {
      opacity: 0;
      transform: scale(0.4) rotate(-16deg);
    }
    70% {
      opacity: 1;
      transform: scale(1.12) rotate(3deg);
    }
    100% {
      opacity: 1;
      transform: scale(1) rotate(0deg);
    }
  }

  @keyframes hs-watermark-slam {
    0% {
      opacity: 0;
      transform: translateX(-26px) scale(1.25) rotate(-4deg);
    }
    100% {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes hs-ghost-in {
    0% {
      opacity: 0;
      transform: scale(2) rotate(-24deg);
    }
    100% {
      opacity: 0.16;
      transform: scale(1.45) rotate(0deg);
    }
  }

  @keyframes hs-name-slam {
    0% {
      opacity: 0;
      transform: translateY(16px) scale(1.24);
      letter-spacing: 0.04em;
      filter: blur(10px);
    }
    55% {
      opacity: 1;
      filter: blur(0);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1);
      letter-spacing: -0.015em;
      filter: blur(0);
    }
  }

  @keyframes hs-chip-pop {
    0% {
      opacity: 0;
      transform: translateY(10px) scale(0.82);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes hs-cutout-rise {
    0% {
      opacity: 0;
      transform: translateY(30px) scale(0.88) rotate(-1.5deg);
      filter: blur(8px);
    }
    60% {
      opacity: 1;
      filter: blur(0);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1) rotate(0deg);
      filter: blur(0);
    }
  }

  @keyframes hs-confetti-fall {
    0% {
      opacity: 0;
      translate: 0 0;
      rotate: 0deg;
      scale: 0.6;
    }
    8% {
      opacity: 1;
      scale: 1;
    }
    76% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      translate: calc(var(--drift) * var(--fx, 1)) calc(18rem * var(--fy, 1));
      rotate: var(--rot);
      scale: 0.9;
    }
  }

  @keyframes hs-step-pulse {
    0%,
    100% {
      box-shadow: 0 0 10px color-mix(in oklab, var(--hs-gold) 55%, transparent);
    }
    50% {
      box-shadow: 0 0 18px color-mix(in oklab, var(--hs-gold-bright) 85%, transparent);
    }
  }

  @keyframes hs-brand-sheen {
    0% {
      translate: -130% 0;
    }
    38%,
    100% {
      translate: 130% 0;
    }
  }

  @media (max-width: 600px) {
    :global(.hs-awards-night-dialog) {
      padding: 0.95rem 0.9rem;
    }

    .hs-ceremony-stage {
      --fx: 0.72;
      --fy: 0.78;
      --bscale: 0.6;
      min-height: 16rem;
      padding: 1rem 0.9rem;
    }

    .hs-envelope-hero {
      width: clamp(10rem, 58vw, 15rem);
      margin-top: 0.4rem;
    }

    .hs-envelope-open {
      width: clamp(7.25rem, 36vw, 10rem);
    }

    .hs-ceremony-winner {
      grid-template-columns: 1fr;
      justify-items: center;
      gap: 0.6rem;
      text-align: center;
      min-height: 15rem;
    }

    .hs-ceremony-copy {
      justify-items: center;
    }

    .hs-ceremony-meta,
    .hs-ceremony-team,
    .hs-ceremony-chips {
      justify-content: center;
    }

    .hs-ceremony-cutout {
      order: -1;
      height: 9.5rem;
      margin-bottom: 0;
    }

    .hs-ceremony-watermark {
      left: 0.35rem;
      font-size: 8.5rem;
    }

    .hs-ceremony-confetti i {
      width: 0.34rem;
      height: 0.72rem;
    }

    .hs-ceremony-sparks i {
      width: 0.34rem;
      height: 0.7rem;
    }

    .hs-ceremony-footer-status {
      order: -1;
      flex: 1 1 100%;
    }
  }

  @media (max-width: 380px) {
    .hs-ceremony-lead {
      font-size: 0.8rem;
    }

    .hs-ceremony-chip strong {
      font-size: 1.32rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-ceremony-fx,
    .hs-envelope-reveal,
    .hs-ceremony-confetti,
    .hs-ceremony-sparks,
    .hs-envelope-orbit {
      display: none;
    }

    .hs-ceremony-stage,
    .hs-ceremony-stage *,
    .hs-ceremony-stage *::before,
    .hs-ceremony-stage *::after,
    .hs-ceremony-step {
      animation: none !important;
    }

    .hs-ceremony-brand::after {
      animation: none !important;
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
    .hs-envelope-hero {
      width: 19rem;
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
