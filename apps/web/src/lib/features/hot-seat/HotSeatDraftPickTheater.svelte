<script lang="ts">
  import type { HotSeatDraftPickResult, HotSeatState } from '@hoop-rush/data-contracts';
  import { onDestroy } from 'svelte';
  import { ChevronRight, FastForward, MousePointerClick, Sparkles } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import { draftPickRevealHoldMs } from './hot-seat-draft-flow.js';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  let { run }: { run: HotSeatState } = $props();

  // Reduced motion: no slam choreography and no auto-advance — the player
  // clicks through each pick at their own pace.
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const SPARKS = [
    { sx: '-88px', sy: '-74px', rot: '-52deg', delay: '0ms', dur: '1100ms', tone: 'gold' },
    { sx: '82px', sy: '-92px', rot: '40deg', delay: '50ms', dur: '1020ms', tone: 'white' },
    { sx: '-52px', sy: '-124px', rot: '-18deg', delay: '95ms', dur: '1180ms', tone: 'team' },
    { sx: '124px', sy: '-48px', rot: '76deg', delay: '30ms', dur: '960ms', tone: 'gold' },
    { sx: '-132px', sy: '-28px', rot: '-82deg', delay: '85ms', dur: '1080ms', tone: 'white' },
    { sx: '58px', sy: '-138px', rot: '20deg', delay: '125ms', dur: '1240ms', tone: 'gold' },
    { sx: '-26px', sy: '-86px', rot: '48deg', delay: '150ms', dur: '980ms', tone: 'white' },
    { sx: '108px', sy: '-108px', rot: '-32deg', delay: '65ms', dur: '1120ms', tone: 'team' },
    { sx: '-78px', sy: '-102px', rot: '62deg', delay: '180ms', dur: '1040ms', tone: 'gold' },
    { sx: '14px', sy: '-150px', rot: '-10deg', delay: '110ms', dur: '1280ms', tone: 'white' },
    { sx: '144px', sy: '-22px', rot: '88deg', delay: '170ms', dur: '1000ms', tone: 'gold' },
    { sx: '-146px', sy: '-68px', rot: '-44deg', delay: '195ms', dur: '1100ms', tone: 'team' },
    { sx: '72px', sy: '-64px', rot: '28deg', delay: '210ms', dur: '960ms', tone: 'white' },
    { sx: '-100px', sy: '-120px', rot: '74deg', delay: '235ms', dur: '1200ms', tone: 'gold' },
  ] as const;

  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const draftYear = $derived(run.draft?.draftYear ?? run.seasonYear + 1);

  let currentPick = $state.raw<HotSeatDraftPickResult | null>(null);
  let shownCount = $state(0);
  let totalCount = $state(0);
  let remainingCount = $state(0);
  let revealKey = $state(0);

  // Non-reactive queue bookkeeping so the run effect only fires on real state updates.
  let trackedRunId = '';
  let seenPickIds = new Set<string>();
  let pending: HotSeatDraftPickResult[] = [];
  let current: HotSeatDraftPickResult | null = null;
  let shown = 0;
  let total = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const open = $derived(currentPick !== null);
  const currentTeam = $derived.by(() => {
    if (currentPick === null) return null;
    return teamById.get(currentPick.teamId) ?? null;
  });
  const currentIdentity = $derived.by(() => {
    if (currentPick === null) return null;
    if (currentTeam !== null) return teamIdentityOf(currentTeam);
    const name = currentPick.teamName || currentPick.teamId;
    const abbreviation =
      name
        .replace(/[^A-Za-z]/g, '')
        .slice(0, 3)
        .toUpperCase() || currentPick.teamId.slice(0, 3).toUpperCase();
    return {
      teamId: currentPick.teamId,
      abbreviation,
      colors: teamColorsOf(currentPick.teamId),
    };
  });
  const currentColors = $derived(
    currentPick === null
      ? { primary: '#4c7ea8', secondary: '#737b8a' }
      : teamColorsOf(currentPick.teamId),
  );
  const currentIsUser = $derived(currentPick !== null && currentPick.teamId === run.userTeamId);
  const currentIsTopPick = $derived(currentPick !== null && currentPick.pickNumber <= 4);
  const currentTeamName = $derived.by(() => {
    if (currentPick === null) return '';
    return currentTeam?.displayName ?? currentPick.teamName ?? currentPick.teamId;
  });
  const holdMs = $derived.by(() => {
    if (currentPick === null) return 0;
    return draftPickRevealHoldMs(currentPick.pickNumber, currentIsUser, reducedMotion);
  });
  const timerLabel = $derived.by(() => {
    if (reducedMotion) return 'Click anywhere to continue';
    return remainingCount > 0 ? 'Click for next pick' : 'Click anywhere to finish';
  });
  const stageStyle = $derived(
    `--pick-primary:${currentColors.primary};--pick-secondary:${currentColors.secondary};--pick-hold:${holdMs}ms;`,
  );

  $effect(() => {
    const runId = run.runId;
    const picks = run.draft?.picks ?? [];

    if (runId !== trackedRunId) {
      trackedRunId = runId;
      seenPickIds = new Set(picks.map((pick) => pick.pickId));
      clearTimer();
      pending = [];
      current = null;
      shown = 0;
      total = 0;
      currentPick = null;
      shownCount = 0;
      totalCount = 0;
      remainingCount = 0;
      return;
    }

    const fresh = picks
      .filter((pick) => pick.round === 1 && !seenPickIds.has(pick.pickId))
      .sort((left, right) => left.pickNumber - right.pickNumber);
    for (const pick of picks) seenPickIds.add(pick.pickId);
    if (fresh.length === 0) return;

    if (current === null) {
      const [first, ...rest] = fresh;
      if (first === undefined) return;
      pending = rest;
      total = fresh.length;
      shown = 0;
      presentPick(first);
      return;
    }

    pending.push(...fresh);
    total += fresh.length;
    totalCount = total;
    remainingCount = pending.length;
  });

  onDestroy(clearTimer);

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function scheduleTimer(): void {
    clearTimer();
    const pick = current;
    if (pick === null) return;
    const hold = draftPickRevealHoldMs(
      pick.pickNumber,
      pick.teamId === run.userTeamId,
      reducedMotion,
    );
    if (hold <= 0) return;
    timer = setTimeout(() => {
      timer = null;
      advance();
    }, hold);
  }

  function presentPick(pick: HotSeatDraftPickResult): void {
    clearTimer();
    current = pick;
    shown += 1;
    currentPick = pick;
    shownCount = shown;
    totalCount = total;
    remainingCount = pending.length;
    revealKey += 1;
    scheduleTimer();
  }

  function advance(): void {
    if (current === null) return;
    clearTimer();
    const next = pending.shift();
    if (next === undefined) {
      closeTheater();
      return;
    }
    presentPick(next);
  }

  function closeTheater(): void {
    clearTimer();
    pending = [];
    current = null;
    shown = 0;
    total = 0;
    currentPick = null;
    shownCount = 0;
    totalCount = 0;
    remainingCount = 0;
  }

  function handleOpenChange(next: boolean): void {
    if (!next) closeTheater();
  }

  function handleStageClick(event: MouseEvent): void {
    // The footer buttons keep their own actions; clicks anywhere else on
    // the reveal stage move to the next pick.
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, [data-no-advance]')) return;
    advance();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (!open) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      advance();
      return;
    }
    if (event.key === ' ' || event.key === 'Enter') {
      // A focused button already activates on Space/Enter; only step the
      // reveal when focus is on the stage/dialog itself.
      const target = event.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea, [contenteditable]')) return;
      event.preventDefault();
      advance();
    }
  }

  function ordinal(value: number): string {
    const mod100 = value % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
    const mod10 = value % 10;
    if (mod10 === 1) return `${value}st`;
    if (mod10 === 2) return `${value}nd`;
    if (mod10 === 3) return `${value}rd`;
    return `${value}th`;
  }

  function pickTierLabel(pickNumber: number): string {
    if (pickNumber === 1) return 'No. 1 overall';
    if (pickNumber <= 4) return 'Top-four pick';
    if (pickNumber <= 14) return 'Lottery pick';
    return 'First-round pick';
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<DialogShell
  {open}
  onOpenChange={handleOpenChange}
  layout="center"
  size="xl"
  contentClass="hs-dialog hs-theme hs-draft-theater-dialog"
  overlayClass="hs-draft-theater-overlay"
  headerClass="hs-draft-theater-header"
  showClose={false}
  escapeKeydownBehavior="close"
  interactOutsideBehavior="ignore"
>
  {#snippet header()}
    {#if currentPick !== null}
      <div class="hs-theater-topbar">
        <div class="hs-theater-topbar-left">
          <span class="hs-theater-live">
            <span class="hs-theater-live-dot" aria-hidden="true"></span>
            Draft night
          </span>
          <span class="hs-theater-topbar-meta">{draftYear} NBA Draft · Round 1</span>
        </div>
        <div class="hs-theater-topbar-right">
          {#if totalCount > 1}
            <span class="hs-theater-progress-label">Pick {shownCount} of {totalCount}</span>
            <span class="hs-theater-progress-dots" aria-hidden="true">
              {#each Array.from({ length: totalCount }, (_, index) => index) as dot (dot)}
                <i
                  data-state={dot < shownCount - 1
                    ? 'done'
                    : dot === shownCount - 1
                      ? 'current'
                      : 'upcoming'}
                ></i>
              {/each}
            </span>
          {:else}
            <span class="hs-theater-progress-label">Pick {currentPick.pickNumber}</span>
          {/if}
        </div>
      </div>
    {/if}
  {/snippet}

  {#if currentPick !== null && currentIdentity !== null}
    {@const pick = currentPick}
    <div
      class="hs-theater-stage"
      data-user={currentIsUser ? 'true' : undefined}
      data-top={currentIsTopPick ? 'true' : undefined}
      style={stageStyle}
      onclick={handleStageClick}
      title={remainingCount > 0 ? 'Next pick' : 'Finish'}
    >
      {#key revealKey}
        <div class="hs-theater-fx" aria-hidden="true">
          <span class="hs-theater-watermark">#{pick.pickNumber}</span>
          <span class="hs-theater-flash"></span>
          <span class="hs-theater-beam"></span>
          <span class="hs-theater-shock" data-ring="0"></span>
          <span class="hs-theater-shock" data-ring="1"></span>
          <span class="hs-theater-shock" data-ring="2"></span>
          {#each SPARKS as spark (spark.delay)}
            <span
              class="hs-theater-spark"
              data-tone={spark.tone}
              style={`--spark-sx:${spark.sx};--spark-sy:${spark.sy};--spark-rot:${spark.rot};--spark-delay:${spark.delay};--spark-dur:${spark.dur};`}
            ></span>
          {/each}
        </div>

        <div class="hs-theater-reveal">
          <div class="hs-theater-copy">
            <div class="hs-theater-tags">
              <span class="hs-theater-tag" data-tone="live">
                Round {pick.round} · Pick {pick.pickNumber}
              </span>
              <span class="hs-theater-tag">{pickTierLabel(pick.pickNumber)}</span>
              {#if currentIsUser}
                <span class="hs-theater-tag" data-tone="you">
                  <Sparkles size={11} aria-hidden="true" />
                  Your pick
                </span>
              {/if}
            </div>

            <div class="hs-theater-teamline">
              <span class="hs-theater-team-logo">
                <TeamLogo team={currentIdentity} seasonKey={run.seasonKey} size="md" eager />
              </span>
              <div class="hs-theater-team-copy min-w-0">
                <p class="hs-theater-team-kicker">On the clock</p>
                <p class="hs-theater-team-name">{currentTeamName}</p>
              </div>
            </div>

            <p class="hs-theater-selects">
              With the {ordinal(pick.pickNumber)} pick, {currentTeamName} select
            </p>
            <h2 class="hs-theater-prospect">{pick.prospectName}</h2>

            <div class="hs-theater-facts">
              <span class="hs-theater-fact">
                <em>Position</em>
                <strong>{pick.primaryPosition}</strong>
              </span>
              <span class="hs-theater-fact">
                <em>Age</em>
                <strong>{pick.age}</strong>
              </span>
            </div>
          </div>

          <div class="hs-theater-portrait-wrap">
            <span class="hs-theater-portrait-ring" aria-hidden="true"></span>
            <span class="hs-theater-portrait-glow" aria-hidden="true"></span>
            <div class="hs-theater-portrait">
              <PlayerPortrait
                playerId={pick.historicalPlayerId ?? pick.prospectId}
                displayName={pick.prospectName}
                variant="cutout"
                frame="card"
                eager
              />
            </div>
            <div class="hs-theater-ovr">
              <span class="hs-theater-ovr-scaler">
                <RatingRing overall={pick.scoutedOverall} size="lg" />
              </span>
              <span class="hs-theater-ovr-label">Scout</span>
            </div>
          </div>
        </div>

        <div class="hs-theater-footer">
          <div class="hs-theater-timer">
            <span class="hs-theater-timer-label">
              <MousePointerClick size={12} aria-hidden="true" />
              {timerLabel}
            </span>
            <span class="hs-theater-timer-track" aria-hidden="true"><i></i></span>
          </div>
          <div class="hs-theater-controls">
            <Button size="sm" tone="secondary" onclick={advance}>
              {remainingCount > 0 ? 'Next pick' : 'Done'}
              <ChevronRight size={15} aria-hidden="true" />
            </Button>
            {#if remainingCount > 0}
              <Button size="sm" tone="ghost" onclick={closeTheater}>
                <FastForward size={14} aria-hidden="true" />
                Skip all
              </Button>
            {/if}
          </div>
        </div>
      {/key}
    </div>
  {/if}
</DialogShell>

<style>
  :global(.hs-draft-theater-overlay) {
    background: rgb(3 5 9 / 0.88) !important;
    backdrop-filter: blur(10px);
  }
  :global(.ui-dialog-center.hs-draft-theater-dialog) {
    width: min(62rem, calc(100vw - 2rem)) !important;
    max-width: min(62rem, calc(100vw - 2rem)) !important;
    max-height: 92dvh;
    padding: 0 !important;
    overflow-x: hidden;
    overflow-y: auto;
    border-color: rgb(243 241 235 / 0.2) !important;
    border-radius: 0.8rem;
    background: #0a0c11 !important;
    box-shadow:
      0 44px 120px -30px rgb(0 0 0 / 0.98),
      0 0 0 1px rgb(255 255 255 / 0.04);
  }
  :global(.hs-draft-theater-header) {
    margin: 0 !important;
    padding: 0.72rem 1rem 0.7rem;
    border-bottom: 1px solid rgb(243 241 235 / 0.11);
    background: rgb(9 11 16 / 0.92);
  }
  .hs-theater-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.8rem;
  }
  .hs-theater-topbar-left,
  .hs-theater-topbar-right {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem;
  }
  .hs-theater-topbar-meta {
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.03em;
  }
  .hs-theater-live {
    display: inline-flex;
    align-items: center;
    gap: 0.36rem;
    color: #f4f6fb;
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }
  .hs-theater-live-dot {
    width: 0.4rem;
    height: 0.4rem;
    border-radius: 999px;
    background: #ff4d4d;
    box-shadow: 0 0 0 3px rgb(255 77 77 / 0.16);
    animation: hs-theater-live-pulse 1.6s ease-out infinite;
  }
  .hs-theater-progress-label {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 600;
  }
  .hs-theater-progress-dots {
    display: inline-flex;
    align-items: center;
    gap: 0.18rem;
  }
  .hs-theater-progress-dots i {
    width: 0.4rem;
    height: 0.4rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.16);
  }
  .hs-theater-progress-dots i[data-state='done'] {
    background: var(--hs-muted);
  }
  .hs-theater-progress-dots i[data-state='current'] {
    background: var(--hs-select);
    box-shadow: 0 0 0 3px rgb(255 218 70 / 0.16);
  }
  .hs-theater-stage {
    position: relative;
    min-height: 33rem;
    overflow: hidden;
    cursor: pointer;
    background:
      radial-gradient(
        72% 92% at 82% 16%,
        color-mix(in oklab, var(--pick-primary) 52%, transparent) 0%,
        transparent 64%
      ),
      radial-gradient(
        58% 74% at 6% 100%,
        color-mix(in oklab, var(--pick-secondary) 32%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(150deg, #171d29 0%, #0a0d13 60%, #07090d 100%);
  }
  .hs-theater-stage::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    z-index: 3;
    height: 3px;
    background: linear-gradient(90deg, var(--pick-primary), var(--pick-secondary));
    transform-origin: left center;
    animation: hs-theater-bar-in 700ms var(--hs-ease-out, ease-out) both;
  }

  /* Per-pick reveal burst: team-color flash, sweeping beam, expanding shock
     rings and a spark burst off the portrait, over a giant pick-number
     watermark. Replays on every pick because the stage remounts per pick. */
  .hs-theater-fx {
    position: absolute;
    inset: 0;
    z-index: 2;
    overflow: hidden;
    pointer-events: none;
  }
  .hs-theater-watermark {
    position: absolute;
    top: 4%;
    right: 1%;
    color: rgb(255 255 255 / 0.05);
    font-family: var(--hs-font-display);
    font-size: clamp(10rem, 23vw, 18rem);
    font-weight: 800;
    letter-spacing: -0.06em;
    line-height: 0.8;
    user-select: none;
    -webkit-text-stroke: 1px color-mix(in oklab, var(--pick-primary) 40%, transparent);
    animation: hs-theater-watermark-in 860ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  .hs-theater-flash {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      circle at 79% 44%,
      #fff 0%,
      color-mix(in oklab, var(--pick-primary) 62%, #fff) 22%,
      color-mix(in oklab, var(--pick-primary) 24%, transparent) 48%,
      transparent 72%
    );
    opacity: 0;
    animation: hs-theater-flash 680ms ease-out both;
  }
  .hs-theater-beam {
    position: absolute;
    top: -25%;
    bottom: -25%;
    left: 0;
    width: 36%;
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in oklab, var(--pick-primary) 30%, transparent),
      transparent
    );
    opacity: 0;
    will-change: transform, opacity;
    animation: hs-theater-beam 950ms ease-out both;
  }
  .hs-theater-shock {
    position: absolute;
    top: 44%;
    left: 80%;
    width: 11rem;
    height: 11rem;
    margin: -5.5rem 0 0 -5.5rem;
    border: 2px solid rgb(255 255 255 / 0.65);
    border-radius: 999px;
    opacity: 0;
    animation: hs-theater-shock 1000ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  .hs-theater-shock[data-ring='1'] {
    border-color: color-mix(in oklab, var(--hs-gold) 85%, #fff);
    animation-delay: 90ms;
  }
  .hs-theater-shock[data-ring='2'] {
    border-color: color-mix(in oklab, var(--pick-primary) 80%, #fff);
    animation-delay: 200ms;
  }
  .hs-theater-spark {
    position: absolute;
    top: 44%;
    left: 80%;
    width: 0.38rem;
    height: 1rem;
    border-radius: 999px;
    background: currentColor;
    opacity: 0;
    animation: hs-theater-spark var(--spark-dur, 1000ms) cubic-bezier(0.16, 1, 0.3, 1)
      var(--spark-delay, 0ms) both;
  }
  .hs-theater-spark[data-tone='gold'] {
    color: var(--hs-gold-bright);
    box-shadow: 0 0 12px color-mix(in oklab, var(--hs-gold) 80%, transparent);
  }
  .hs-theater-spark[data-tone='white'] {
    color: #fff;
  }
  .hs-theater-spark[data-tone='team'] {
    color: var(--pick-primary);
    box-shadow: 0 0 12px color-mix(in oklab, var(--pick-primary) 80%, transparent);
  }
  .hs-theater-reveal {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(12rem, 17rem);
    align-items: end;
    gap: 1rem;
    min-height: 29rem;
    padding: 1.6rem 1.6rem 1.2rem;
  }
  .hs-theater-copy {
    display: grid;
    align-content: center;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-theater-tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    animation: hs-theater-rise 480ms var(--hs-ease-out, ease-out) both;
  }
  .hs-theater-tag {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    padding: 0.2rem 0.5rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.45);
    color: #eef1f7;
    font-size: 0.65rem;
    font-weight: 700;
    line-height: 1.2;
  }
  .hs-theater-tag[data-tone='live'] {
    border-color: color-mix(in oklab, var(--hs-select) 55%, transparent);
    color: var(--hs-select);
  }
  .hs-theater-tag[data-tone='you'] {
    border-color: transparent;
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }
  .hs-theater-teamline {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    margin-top: 0.15rem;
  }
  .hs-theater-team-logo {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 3.4rem;
    height: 3.4rem;
    animation: hs-theater-logo-pop 520ms cubic-bezier(0.16, 1, 0.3, 1) 140ms both;
  }
  .hs-theater-team-copy {
    animation: hs-theater-rise 520ms var(--hs-ease-out, ease-out) 200ms both;
  }

  .hs-theater-team-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-theater-team-kicker {
    margin: 0;
    color: rgb(240 243 249 / 0.62);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .hs-theater-team-name {
    margin: 0.1rem 0 0;
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(1.5rem, 3vw, 2.2rem);
    font-weight: 800;
    line-height: 0.95;
    text-transform: uppercase;
  }
  .hs-theater-selects {
    margin: 0.45rem 0 0;
    color: rgb(240 243 249 / 0.7);
    font-size: 0.72rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    animation: hs-theater-rise 480ms var(--hs-ease-out, ease-out) 320ms both;
  }
  .hs-theater-prospect {
    margin: 0;
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(2.4rem, 5.2vw, 4.3rem);
    font-weight: 800;
    line-height: 0.86;
    letter-spacing: -0.02em;
    text-wrap: balance;
    text-transform: uppercase;
    text-shadow: 0 12px 30px rgb(0 0 0 / 0.5);
    transform-origin: left center;
    animation: hs-theater-slam 640ms cubic-bezier(0.16, 1, 0.3, 1) 380ms both;
  }
  .hs-theater-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin-top: 0.35rem;
  }
  .hs-theater-fact {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    padding: 0.3rem 0.55rem;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 0.3rem;
    background: rgb(8 10 15 / 0.44);
    color: #f4f6fb;
  }
  .hs-theater-fact em {
    color: rgb(240 243 249 / 0.62);
    font-size: 0.6rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-theater-fact strong {
    font-family: var(--hs-font-mono);
    font-size: 0.76rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-theater-fact {
    animation: hs-theater-rise 440ms var(--hs-ease-out, ease-out) both;
  }
  .hs-theater-fact:nth-child(1) {
    animation-delay: 740ms;
  }
  .hs-theater-fact:nth-child(2) {
    animation-delay: 820ms;
  }
  .hs-theater-portrait-wrap {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 22rem;
    min-width: 0;
  }
  .hs-theater-portrait-ring {
    position: absolute;
    inset: 1.2rem 0 0;
    border: 1px solid color-mix(in oklab, var(--pick-primary) 44%, transparent);
    border-radius: 50%;
    opacity: 0.55;
    animation: hs-theater-ring-in 900ms cubic-bezier(0.16, 1, 0.3, 1) 250ms both;
  }
  .hs-theater-portrait-glow {
    position: absolute;
    inset: 2rem 0 0;
    border-radius: 50%;
    background: radial-gradient(
      circle,
      color-mix(in oklab, var(--pick-primary) 32%, transparent),
      transparent 68%
    );
    filter: blur(10px);
    animation: hs-theater-glow-in 1000ms ease-out 180ms both;
  }
  .hs-theater-portrait {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    transform-origin: bottom center;
    animation: hs-theater-portrait-in 720ms cubic-bezier(0.16, 1, 0.3, 1) 180ms both;
  }
  .hs-theater-ovr {
    position: absolute;
    top: 2%;
    left: -0.75rem;
    z-index: 2;
    display: grid;
    justify-items: center;
    gap: 0.22rem;
    animation: hs-theater-ovr-pop 560ms cubic-bezier(0.16, 1, 0.3, 1) 700ms both;
  }
  .hs-theater-ovr-scaler {
    display: block;
    filter: drop-shadow(0 12px 22px rgb(0 0 0 / 0.55));
  }
  .hs-theater-ovr-label {
    padding: 0.08rem 0.42rem;
    border: 1px solid color-mix(in oklab, var(--hs-select) 55%, transparent);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.72);
    color: var(--hs-select);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.16em;
    line-height: 1.3;
    text-transform: uppercase;
  }
  .hs-theater-portrait :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }
  .hs-theater-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.7rem;
    padding: 0.75rem 1rem;
    border-top: 1px solid rgb(255 255 255 / 0.1);
    background: rgb(5 7 11 / 0.72);
  }
  .hs-theater-timer {
    display: grid;
    gap: 0.28rem;
    min-width: 8rem;
  }
  .hs-theater-timer-label {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-muted);
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-theater-timer-track {
    display: block;
    width: 9rem;
    max-width: 100%;
    height: 0.22rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(255 255 255 / 0.12);
  }
  .hs-theater-timer-track i {
    display: block;
    height: 100%;
    width: 100%;
    border-radius: inherit;
    background: var(--hs-select);
    transform-origin: left center;
    animation: hs-theater-timer var(--pick-hold) linear both;
  }
  .hs-theater-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }
  @keyframes hs-theater-timer {
    from {
      transform: scaleX(1);
    }
    to {
      transform: scaleX(0);
    }
  }
  @keyframes hs-theater-live-pulse {
    0% {
      box-shadow: 0 0 0 0 rgb(255 77 77 / 0.44);
    }
    70% {
      box-shadow: 0 0 0 0.42rem rgb(255 77 77 / 0);
    }
    100% {
      box-shadow: 0 0 0 0 rgb(255 77 77 / 0);
    }
  }
  @keyframes hs-theater-bar-in {
    from {
      opacity: 0.4;
      transform: scaleX(0.15);
    }
    to {
      opacity: 1;
      transform: scaleX(1);
    }
  }
  @keyframes hs-theater-rise {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
  @keyframes hs-theater-logo-pop {
    0% {
      opacity: 0;
      transform: scale(0.52) rotate(-14deg);
    }
    62% {
      opacity: 1;
      transform: scale(1.08) rotate(2deg);
    }
    100% {
      opacity: 1;
      transform: scale(1) rotate(0deg);
    }
  }
  @keyframes hs-theater-slam {
    0% {
      opacity: 0;
      filter: blur(10px);
      transform: scale(1.6) translateY(0.14em);
    }
    55% {
      opacity: 1;
    }
    100% {
      opacity: 1;
      filter: blur(0);
      transform: scale(1) translateY(0);
    }
  }
  @keyframes hs-theater-portrait-in {
    from {
      opacity: 0;
      filter: blur(6px);
      transform: translateY(36px) scale(1.05);
    }
    to {
      opacity: 1;
      filter: blur(0);
      transform: translateY(0) scale(1);
    }
  }
  @keyframes hs-theater-ring-in {
    from {
      opacity: 0;
      transform: scale(0.72);
    }
    to {
      opacity: 0.55;
      transform: scale(1);
    }
  }
  @keyframes hs-theater-glow-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
  @keyframes hs-theater-ovr-pop {
    0% {
      opacity: 0;
      transform: scale(0.4) rotate(-18deg);
    }
    62% {
      opacity: 1;
      transform: scale(1.12) rotate(2deg);
    }
    100% {
      opacity: 1;
      transform: scale(1) rotate(0deg);
    }
  }
  @keyframes hs-theater-watermark-in {
    from {
      opacity: 0;
      transform: translateY(12px) scale(1.18);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  @keyframes hs-theater-flash {
    0% {
      opacity: 0;
    }
    15% {
      opacity: 0.5;
    }
    100% {
      opacity: 0;
    }
  }
  @keyframes hs-theater-beam {
    0% {
      opacity: 0;
      transform: translateX(-170%) rotate(9deg);
    }
    18% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translateX(330%) rotate(9deg);
    }
  }
  @keyframes hs-theater-shock {
    0% {
      opacity: 0.85;
      transform: scale(0.25);
    }
    100% {
      opacity: 0;
      transform: scale(2.7);
    }
  }
  @keyframes hs-theater-spark {
    0% {
      opacity: 0;
      transform: translate(-50%, -50%) rotate(0deg) scale(0.3);
    }
    16% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translate(calc(-50% + var(--spark-sx, 0px)), calc(-50% + var(--spark-sy, 0px)))
        rotate(var(--spark-rot, 0deg)) scale(1);
    }
  }
  @media (max-width: 760px) {
    :global(.ui-dialog-center.hs-draft-theater-dialog) {
      width: calc(100vw - 1rem) !important;
      max-width: calc(100vw - 1rem) !important;
    }
    .hs-theater-stage {
      min-height: 0;
    }
    .hs-theater-reveal {
      grid-template-columns: minmax(0, 1fr);
      min-height: 0;
      gap: 0.4rem;
      padding: 1rem 1rem 0.8rem;
    }
    .hs-theater-portrait-wrap {
      order: -1;
      height: 12rem;
    }
    .hs-theater-watermark {
      top: 1%;
      right: -3%;
      font-size: 9rem;
    }
    .hs-theater-flash {
      background: radial-gradient(
        circle at 50% 16%,
        #fff 0%,
        color-mix(in oklab, var(--pick-primary) 62%, #fff) 22%,
        color-mix(in oklab, var(--pick-primary) 24%, transparent) 48%,
        transparent 72%
      );
    }
    .hs-theater-shock,
    .hs-theater-spark {
      top: 15%;
      left: 50%;
    }
    .hs-theater-ovr {
      top: 0;
      right: 0.25rem;
      left: auto;
    }
    .hs-theater-ovr-scaler {
      transform: scale(0.72);
      transform-origin: top right;
    }
    .hs-theater-controls :global(.ui-btn) {
      flex: 1 1 auto;
    }
  }
  @media (max-width: 460px) {
    .hs-theater-topbar-meta,
    .hs-theater-progress-dots {
      display: none;
    }
    .hs-theater-prospect {
      font-size: 2.2rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-theater-timer-track i,
    .hs-theater-stage::before,
    .hs-theater-live-dot,
    .hs-theater-watermark,
    .hs-theater-flash,
    .hs-theater-beam,
    .hs-theater-shock,
    .hs-theater-spark,
    .hs-theater-tags,
    .hs-theater-team-logo,
    .hs-theater-team-copy,
    .hs-theater-selects,
    .hs-theater-prospect,
    .hs-theater-fact,
    .hs-theater-portrait,
    .hs-theater-portrait-ring,
    .hs-theater-portrait-glow,
    .hs-theater-ovr {
      animation: none !important;
    }
  }
</style>
