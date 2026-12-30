<script lang="ts">
  import type { HotSeatDraftPickResult, HotSeatState } from '@hoop-rush/data-contracts';
  import { onDestroy } from 'svelte';
  import { ChevronRight, FastForward, Sparkles } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  let { run }: { run: HotSeatState } = $props();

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
    if (currentPick.pickNumber === 1) return 4300;
    if (currentPick.pickNumber <= 14) return 3500;
    return 2900;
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

  function holdForPick(pick: HotSeatDraftPickResult): number {
    if (pick.pickNumber === 1) return 4300;
    if (pick.pickNumber <= 14) return 3500;
    return 2900;
  }

  function scheduleTimer(): void {
    clearTimer();
    const pick = current;
    if (pick === null) return;
    timer = setTimeout(() => {
      timer = null;
      advance();
    }, holdForPick(pick));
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

  function handleKeydown(event: KeyboardEvent): void {
    if (!open) return;
    if (event.key === 'ArrowRight') {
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
    >
      {#key revealKey}
        <div class="hs-theater-fx" aria-hidden="true">
          <span class="hs-theater-watermark">#{pick.pickNumber}</span>
          <span class="hs-theater-orb"></span>
          <span class="hs-theater-beam"></span>
          {#if currentIsTopPick || currentIsUser}
            {#each SPARKS as spark (spark.delay)}
              <span
                class="hs-theater-spark"
                data-tone={spark.tone}
                style={`--spark-sx:${spark.sx};--spark-sy:${spark.sy};--spark-rot:${spark.rot};--spark-delay:${spark.delay};--spark-dur:${spark.dur};`}
              ></span>
            {/each}
          {/if}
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
              <div class="min-w-0">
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
              <span class="hs-theater-fact" data-emphasis="true">
                <em>Scout OVR</em>
                <strong>{pick.scoutedOverall}</strong>
              </span>
            </div>
          </div>

          <div class="hs-theater-portrait-wrap">
            <span class="hs-theater-portrait-ring" aria-hidden="true"></span>
            <span class="hs-theater-portrait-glow" aria-hidden="true"></span>
            <div class="hs-theater-portrait">
              <HotSeatPortrait
                playerId={pick.historicalPlayerId ?? pick.prospectId}
                displayName={pick.prospectName}
                variant="cutout"
                frame="card"
                eager
              />
            </div>
          </div>
        </div>

        <div class="hs-theater-footer">
          <div class="hs-theater-timer">
            <span class="hs-theater-timer-label">
              <span class="hs-theater-timer-dot" aria-hidden="true"></span>
              Auto-advancing
            </span>
            <span class="hs-theater-timer-track" aria-hidden="true"><i></i></span>
          </div>
          <div class="hs-theater-controls">
            <Button size="sm" tone="secondary" onclick={advance}>
              {remainingCount > 0 ? 'Skip pick' : 'Close'}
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
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }

  .hs-theater-live {
    display: inline-flex;
    align-items: center;
    gap: 0.36rem;
    color: #f4f6fb;
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.045em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-theater-live-dot {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 999px;
    background: #ff4d4d;
    animation: hs-theater-pulse 1.8s ease-out infinite;
  }

  .hs-theater-topbar-meta {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-theater-progress-label {
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-theater-progress-dots {
    display: inline-flex;
    align-items: center;
    gap: 0.18rem;
  }

  .hs-theater-progress-dots i {
    width: 0.34rem;
    height: 0.34rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.18);
  }

  .hs-theater-progress-dots i[data-state='done'] {
    background: color-mix(in oklab, var(--hs-rim) 64%, #ffffff);
  }

  .hs-theater-progress-dots i[data-state='current'] {
    width: 0.86rem;
    background: var(--hs-select);
  }

  .hs-theater-stage {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 29rem;
    overflow: hidden;
    background:
      radial-gradient(
        76% 96% at 82% 12%,
        color-mix(in oklab, var(--pick-primary) 64%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        52% 72% at 2% 100%,
        color-mix(in oklab, var(--pick-secondary) 38%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(150deg, #1a202d 0%, #0b0e15 56%, #07090d 100%);
    isolation: isolate;
  }

  .hs-theater-stage::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(255 255 255 / 0.036) 1px, transparent 1px),
      linear-gradient(90deg, rgb(255 255 255 / 0.036) 1px, transparent 1px);
    background-size:
      100% 2.6rem,
      2.6rem 100%;
    mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.6), transparent 74%);
    -webkit-mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.6), transparent 74%);
    pointer-events: none;
    z-index: -1;
  }

  .hs-theater-fx {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    z-index: 0;
  }

  .hs-theater-watermark {
    position: absolute;
    top: -4rem;
    right: -1.3rem;
    color: rgb(255 255 255 / 0.075);
    font-family: var(--hs-font-display);
    font-size: clamp(17rem, 34vw, 28rem);
    font-weight: 800;
    line-height: 0.8;
    letter-spacing: -0.06em;
    text-shadow: 0 0 80px color-mix(in oklab, var(--pick-primary) 40%, transparent);
    user-select: none;
    animation: hs-theater-watermark-in 720ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .hs-theater-orb {
    position: absolute;
    top: -24%;
    right: -6%;
    width: 30rem;
    height: 30rem;
    border-radius: 999px;
    background: radial-gradient(
      circle,
      color-mix(in oklab, var(--pick-primary) 62%, transparent) 0%,
      transparent 68%
    );
    filter: blur(10px);
    opacity: 0.76;
  }

  .hs-theater-beam {
    position: absolute;
    top: -24%;
    bottom: -24%;
    left: -42%;
    width: 38%;
    transform: skewX(-14deg);
    background: linear-gradient(
      90deg,
      transparent 0%,
      rgb(255 255 255 / 0.2) 48%,
      transparent 100%
    );
    animation: hs-theater-beam 1100ms cubic-bezier(0.2, 0.8, 0.3, 1) 120ms both;
  }

  .hs-theater-spark {
    position: absolute;
    top: 34%;
    right: 24%;
    width: 0.46rem;
    height: 0.86rem;
    border-radius: 2px;
    opacity: 0;
    background: #ffffff;
    animation: hs-theater-spark var(--spark-dur) cubic-bezier(0.14, 0.72, 0.3, 1) var(--spark-delay)
      both;
  }

  .hs-theater-spark[data-tone='gold'] {
    background: var(--hs-gold-bright);
  }

  .hs-theater-spark[data-tone='team'] {
    background: var(--pick-secondary);
  }

  .hs-theater-reveal {
    position: relative;
    z-index: 1;
    display: grid;
    flex: 1 1 auto;
    grid-template-columns: minmax(0, 1.15fr) minmax(13rem, 0.85fr);
    align-items: center;
    gap: 0.8rem 1.2rem;
    min-width: 0;
    padding: 1.4rem 1.6rem 1.2rem;
    animation: hs-theater-reveal-in 560ms cubic-bezier(0.16, 1, 0.3, 1) both;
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
    animation: hs-theater-rise 460ms cubic-bezier(0.16, 1, 0.3, 1) 80ms both;
  }

  .hs-theater-tag {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.22rem 0.52rem;
    border: 1px solid rgb(255 255 255 / 0.2);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.5);
    color: #eef1f7;
    font-size: 0.68rem;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0.02em;
    backdrop-filter: blur(6px);
  }

  .hs-theater-tag[data-tone='live'] {
    border-color: rgb(255 255 255 / 0.34);
    background: rgb(255 255 255 / 0.13);
    color: #ffffff;
  }

  .hs-theater-tag[data-tone='you'] {
    border-color: color-mix(in oklab, var(--hs-select) 70%, #ffffff);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  .hs-theater-teamline {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    margin-top: 0.2rem;
    animation: hs-theater-rise 480ms cubic-bezier(0.16, 1, 0.3, 1) 130ms both;
  }

  .hs-theater-team-logo {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 3.35rem;
    height: 3.35rem;
    padding: 0.42rem;
    border: 1px solid rgb(255 255 255 / 0.26);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.52);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.24),
      0 12px 24px -12px rgb(0 0 0 / 0.85);
    animation: hs-theater-logo-in 620ms cubic-bezier(0.34, 1.56, 0.64, 1) 140ms both;
  }

  .hs-theater-team-kicker {
    margin: 0;
    color: rgb(244 246 251 / 0.6);
    font-size: 0.66rem;
    font-weight: 600;
    letter-spacing: 0.028em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-theater-team-name {
    margin: 0.1rem 0 0;
    overflow: hidden;
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(1.25rem, 2.1vw, 1.55rem);
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.015em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-theater-selects {
    margin: 0.45rem 0 0;
    color: rgb(238 242 249 / 0.78);
    font-size: 0.8rem;
    font-weight: 500;
    line-height: 1.4;
    animation: hs-theater-rise 460ms cubic-bezier(0.16, 1, 0.3, 1) 200ms both;
  }

  .hs-theater-prospect {
    margin: 0;
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(2.7rem, 5.4vw, 4.25rem);
    font-weight: 800;
    line-height: 0.86;
    letter-spacing: -0.018em;
    text-transform: uppercase;
    text-wrap: balance;
    text-shadow: 0 12px 32px rgb(0 0 0 / 0.58);
    animation: hs-theater-name-in 640ms cubic-bezier(0.16, 1, 0.3, 1) 220ms both;
  }

  .hs-theater-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin-top: 0.55rem;
    animation: hs-theater-rise 480ms cubic-bezier(0.16, 1, 0.3, 1) 320ms both;
  }

  .hs-theater-fact {
    display: grid;
    min-width: 4rem;
    gap: 0.08rem;
    padding: 0.44rem 0.65rem 0.42rem;
    border: 1px solid rgb(255 255 255 / 0.16);
    border-radius: 0.38rem;
    background: rgb(8 10 15 / 0.54);
    line-height: 1;
    backdrop-filter: blur(8px);
  }

  .hs-theater-fact em {
    color: rgb(244 246 251 / 0.58);
    font-size: 0.58rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.055em;
    text-transform: uppercase;
  }

  .hs-theater-fact strong {
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: 1.3rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    font-variant-numeric: tabular-nums;
  }

  .hs-theater-fact[data-emphasis='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 52%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 14%, rgb(8 10 15 / 0.62));
  }

  .hs-theater-fact[data-emphasis='true'] strong {
    color: var(--hs-gold-bright);
  }

  .hs-theater-portrait-wrap {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    align-self: stretch;
    min-height: 23rem;
    margin: -0.5rem -0.5rem -1.2rem 0;
  }

  .hs-theater-portrait-glow {
    position: absolute;
    right: 8%;
    bottom: 12%;
    left: 8%;
    height: 62%;
    border-radius: 999px;
    background: radial-gradient(
      ellipse at center,
      color-mix(in oklab, var(--pick-primary) 72%, transparent) 0%,
      transparent 70%
    );
    filter: blur(22px);
    opacity: 0.72;
    animation: hs-theater-glow-in 900ms ease-out 180ms both;
  }

  .hs-theater-portrait-ring {
    position: absolute;
    top: 6%;
    left: 50%;
    width: 15.5rem;
    height: 15.5rem;
    border: 1px solid rgb(255 255 255 / 0.16);
    border-radius: 999px;
    transform: translateX(-50%);
    box-shadow:
      0 0 0 1.15rem rgb(255 255 255 / 0.035),
      0 0 0 2.4rem rgb(255 255 255 / 0.018);
    animation: hs-theater-ring-in 760ms cubic-bezier(0.16, 1, 0.3, 1) 160ms both;
  }

  .hs-theater-portrait {
    position: relative;
    z-index: 1;
    width: clamp(14rem, 22vw, 17.5rem);
    height: clamp(19rem, 30vw, 24rem);
    animation: hs-theater-portrait-in 700ms cubic-bezier(0.16, 1, 0.3, 1) 170ms both;
  }

  .hs-theater-footer {
    position: relative;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0.72rem 1.1rem 0.82rem;
    border-top: 1px solid rgb(255 255 255 / 0.12);
    background: rgb(6 8 12 / 0.66);
    backdrop-filter: blur(10px);
  }

  .hs-theater-timer {
    display: grid;
    flex: 1 1 10rem;
    gap: 0.3rem;
    max-width: 16rem;
  }

  .hs-theater-timer-label {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: rgb(243 241 235 / 0.62);
    font-size: 0.66rem;
    font-weight: 600;
    letter-spacing: 0.025em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-theater-timer-dot {
    width: 0.34rem;
    height: 0.34rem;
    border-radius: 999px;
    background: var(--hs-select);
  }

  .hs-theater-timer-track {
    display: block;
    height: 0.2rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.13);
  }

  .hs-theater-timer-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hs-rim) 0%, var(--hs-select) 100%);
    transform-origin: left center;
    animation: hs-theater-timer var(--pick-hold, 3200ms) linear both;
  }

  .hs-theater-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  @keyframes hs-theater-reveal-in {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.985);
      filter: blur(4px);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
      filter: blur(0);
    }
  }

  @keyframes hs-theater-watermark-in {
    from {
      opacity: 0;
      transform: translateX(50px) scale(1.12);
    }
    to {
      opacity: 1;
      transform: translateX(0) scale(1);
    }
  }

  @keyframes hs-theater-beam {
    0% {
      left: -44%;
      opacity: 0;
    }
    16% {
      opacity: 1;
    }
    100% {
      left: 116%;
      opacity: 0;
    }
  }

  @keyframes hs-theater-spark {
    0% {
      opacity: 0;
      transform: translate(0, 0) scale(0.3) rotate(0deg);
    }
    12% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translate(var(--spark-sx), var(--spark-sy)) scale(0.9) rotate(var(--spark-rot));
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

  @keyframes hs-theater-name-in {
    from {
      opacity: 0;
      transform: translateY(22px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes hs-theater-logo-in {
    from {
      opacity: 0;
      transform: scale(0.6) rotate(-8deg);
    }
    to {
      opacity: 1;
      transform: scale(1) rotate(0deg);
    }
  }

  @keyframes hs-theater-portrait-in {
    from {
      opacity: 0;
      transform: translateY(34px) scale(0.9);
      filter: blur(5px);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
      filter: blur(0);
    }
  }

  @keyframes hs-theater-ring-in {
    from {
      opacity: 0;
      transform: translateX(-50%) scale(0.7);
    }
    to {
      opacity: 1;
      transform: translateX(-50%) scale(1);
    }
  }

  @keyframes hs-theater-glow-in {
    from {
      opacity: 0;
      transform: scale(0.8);
    }
    to {
      opacity: 0.72;
      transform: scale(1);
    }
  }

  @keyframes hs-theater-timer {
    from {
      transform: scaleX(1);
    }
    to {
      transform: scaleX(0);
    }
  }

  @keyframes hs-theater-pulse {
    0% {
      box-shadow: 0 0 0 0 rgb(255 77 77 / 0.55);
    }
    70% {
      box-shadow: 0 0 0 0.42rem rgb(255 77 77 / 0);
    }
    100% {
      box-shadow: 0 0 0 0 rgb(255 77 77 / 0);
    }
  }

  @media (max-width: 760px) {
    :global(.ui-dialog-center.hs-draft-theater-dialog) {
      width: calc(100vw - 1rem) !important;
      max-width: calc(100vw - 1rem) !important;
    }

    .hs-theater-reveal {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.4rem;
      padding: 1rem 1rem 0.8rem;
      text-align: left;
    }

    .hs-theater-portrait-wrap {
      order: -1;
      min-height: 13.5rem;
      margin: -0.7rem 0 -0.4rem;
    }

    .hs-theater-portrait {
      width: 11.5rem;
      height: 15rem;
    }

    .hs-theater-portrait-ring {
      top: 4%;
      width: 11rem;
      height: 11rem;
    }

    .hs-theater-prospect {
      font-size: clamp(2.3rem, 11vw, 3.2rem);
    }

    .hs-theater-stage {
      min-height: 0;
    }

    .hs-theater-footer {
      padding: 0.7rem 0.85rem 0.8rem;
    }

    .hs-theater-timer {
      max-width: none;
    }

    .hs-theater-controls {
      width: 100%;
    }

    .hs-theater-controls :global(.ui-btn) {
      flex: 1 1 auto;
    }
  }

  @media (max-width: 460px) {
    .hs-theater-topbar-meta {
      display: none;
    }

    .hs-theater-progress-dots {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-theater-reveal,
    .hs-theater-watermark,
    .hs-theater-beam,
    .hs-theater-tags,
    .hs-theater-teamline,
    .hs-theater-team-logo,
    .hs-theater-selects,
    .hs-theater-prospect,
    .hs-theater-facts,
    .hs-theater-portrait,
    .hs-theater-portrait-ring,
    .hs-theater-portrait-glow,
    .hs-theater-timer-track i,
    .hs-theater-live-dot {
      animation: none;
    }

    .hs-theater-spark {
      display: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    :global(.hs-draft-theater-header) {
      padding: 0.8784rem 1.22rem 0.854rem;
    }
    .hs-theater-topbar {
      gap: 0.976rem;
    }
    .hs-theater-topbar-left,
    .hs-theater-topbar-right {
      gap: 0.671rem;
    }
    .hs-theater-live {
      gap: 0.4392rem;
      font-size: 0.8636rem;
    }
    .hs-theater-topbar-meta {
      font-size: 0.8636rem;
    }
    .hs-theater-progress-label {
      font-size: 0.8636rem;
    }
    .hs-theater-progress-dots {
      gap: 0.2196rem;
    }
    .hs-theater-reveal {
      gap: 0.976rem 1.464rem;
      padding: 1.708rem 1.952rem 1.464rem;
    }
    .hs-theater-copy {
      gap: 0.671rem;
    }
    .hs-theater-tags {
      gap: 0.427rem;
    }
    .hs-theater-tag {
      gap: 0.366rem;
      padding: 0.2684rem 0.6344rem;
      font-size: 0.8636rem;
    }
    .hs-theater-teamline {
      gap: 0.793rem;
    }
    .hs-theater-team-logo {
      width: 4.154rem;
      height: 4.154rem;
      padding: 0.5124rem;
    }
    .hs-theater-team-kicker {
      font-size: 0.8382rem;
    }
    .hs-theater-selects {
      font-size: 0.976rem;
    }
    .hs-theater-facts {
      gap: 0.549rem;
    }
    .hs-theater-fact {
      gap: 0.0976rem;
      padding: 0.5368rem 0.793rem 0.5124rem;
    }
    .hs-theater-fact em {
      font-size: 0.7656rem;
    }
    .hs-theater-fact strong {
      font-size: 1.456rem;
    }
    .hs-theater-footer {
      gap: 0.793rem 1.22rem;
      padding: 0.8784rem 1.342rem 1.0004rem;
    }
    .hs-theater-timer {
      gap: 0.366rem;
    }
    .hs-theater-timer-label {
      gap: 0.427rem;
      font-size: 0.8382rem;
    }
    .hs-theater-controls {
      gap: 0.488rem;
    }
  }
</style>
