<script lang="ts">
  import type {
    FranchiseId,
    HotSeatLotteryRevealedPick,
    HotSeatLotteryRevealView,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import {
    ArrowDownRight,
    ArrowRight,
    ArrowUpRight,
    Check,
    ChevronsRight,
    Clock3,
    FastForward,
    Lock,
    Minus,
    Sparkles,
    Ticket,
  } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';
  import { lotteryDrawDurationMs } from './hot-seat-draft-flow.js';

  // Deterministic bursts: every reveal replays identically, no random values.
  const SPARKS = [
    { sx: '-310px', sy: '-170px', rot: '-46deg', delay: '30ms', dur: '980ms', tone: 'gold' },
    { sx: '280px', sy: '-190px', rot: '34deg', delay: '70ms', dur: '1050ms', tone: 'white' },
    { sx: '-150px', sy: '-230px', rot: '-18deg', delay: '110ms', dur: '1120ms', tone: 'team' },
    { sx: '360px', sy: '-90px', rot: '68deg', delay: '50ms', dur: '920ms', tone: 'gold' },
    { sx: '-380px', sy: '-60px', rot: '-74deg', delay: '95ms', dur: '1040ms', tone: 'white' },
    { sx: '180px', sy: '-250px', rot: '14deg', delay: '150ms', dur: '1200ms', tone: 'gold' },
    { sx: '-60px', sy: '-160px', rot: '52deg', delay: '170ms', dur: '960ms', tone: 'white' },
    { sx: '310px', sy: '-210px', rot: '-30deg', delay: '60ms', dur: '1100ms', tone: 'team' },
    { sx: '-240px', sy: '-200px', rot: '58deg', delay: '210ms', dur: '1020ms', tone: 'gold' },
    { sx: '40px', sy: '-270px', rot: '-6deg', delay: '130ms', dur: '1240ms', tone: 'white' },
    { sx: '410px', sy: '-40px', rot: '82deg', delay: '185ms', dur: '980ms', tone: 'gold' },
    { sx: '-420px', sy: '-120px', rot: '-40deg', delay: '230ms', dur: '1080ms', tone: 'team' },
    { sx: '210px', sy: '-130px', rot: '26deg', delay: '260ms', dur: '940ms', tone: 'white' },
    { sx: '-290px', sy: '-110px', rot: '70deg', delay: '280ms', dur: '1160ms', tone: 'gold' },
    { sx: '120px', sy: '-200px', rot: '-58deg', delay: '320ms', dur: '1000ms', tone: 'team' },
    { sx: '-120px', sy: '-280px', rot: '22deg', delay: '350ms', dur: '1220ms', tone: 'white' },
    { sx: '330px', sy: '-150px', rot: '-16deg', delay: '300ms', dur: '1060ms', tone: 'gold' },
    { sx: '-350px', sy: '-210px', rot: '48deg', delay: '380ms', dur: '1140ms', tone: 'white' },
  ] as const;

  const CONFETTI = [
    {
      x: '4%',
      delay: '40ms',
      dur: '1900ms',
      drift: '-28px',
      rot: '320deg',
      tone: 'gold',
      w: '.34rem',
      h: '1.05rem',
    },
    {
      x: '9%',
      delay: '210ms',
      dur: '2300ms',
      drift: '18px',
      rot: '-280deg',
      tone: 'team',
      w: '.5rem',
      h: '.5rem',
    },
    {
      x: '14%',
      delay: '90ms',
      dur: '1750ms',
      drift: '-16px',
      rot: '260deg',
      tone: 'white',
      w: '.28rem',
      h: '1.2rem',
    },
    {
      x: '20%',
      delay: '330ms',
      dur: '2450ms',
      drift: '30px',
      rot: '-340deg',
      tone: 'gold',
      w: '.5rem',
      h: '.75rem',
    },
    {
      x: '26%',
      delay: '140ms',
      dur: '2000ms',
      drift: '-22px',
      rot: '300deg',
      tone: 'secondary',
      w: '.3rem',
      h: '1.1rem',
    },
    {
      x: '32%',
      delay: '420ms',
      dur: '2250ms',
      drift: '18px',
      rot: '-240deg',
      tone: 'gold',
      w: '.5rem',
      h: '.5rem',
    },
    {
      x: '38%',
      delay: '20ms',
      dur: '1800ms',
      drift: '-30px',
      rot: '350deg',
      tone: 'white',
      w: '.28rem',
      h: '1.3rem',
    },
    {
      x: '44%',
      delay: '260ms',
      dur: '2550ms',
      drift: '24px',
      rot: '-300deg',
      tone: 'team',
      w: '.48rem',
      h: '.78rem',
    },
    {
      x: '50%',
      delay: '110ms',
      dur: '1950ms',
      drift: '-18px',
      rot: '280deg',
      tone: 'gold',
      w: '.5rem',
      h: '.5rem',
    },
    {
      x: '56%',
      delay: '380ms',
      dur: '2350ms',
      drift: '28px',
      rot: '-360deg',
      tone: 'white',
      w: '.3rem',
      h: '1.2rem',
    },
    {
      x: '62%',
      delay: '70ms',
      dur: '2100ms',
      drift: '-26px',
      rot: '320deg',
      tone: 'secondary',
      w: '.5rem',
      h: '.7rem',
    },
    {
      x: '68%',
      delay: '300ms',
      dur: '2500ms',
      drift: '22px',
      rot: '-260deg',
      tone: 'gold',
      w: '.3rem',
      h: '1.15rem',
    },
    {
      x: '74%',
      delay: '180ms',
      dur: '1850ms',
      drift: '-20px',
      rot: '340deg',
      tone: 'team',
      w: '.5rem',
      h: '.5rem',
    },
    {
      x: '79%',
      delay: '470ms',
      dur: '2300ms',
      drift: '26px',
      rot: '-300deg',
      tone: 'gold',
      w: '.48rem',
      h: '.8rem',
    },
    {
      x: '84%',
      delay: '60ms',
      dur: '2000ms',
      drift: '-14px',
      rot: '290deg',
      tone: 'white',
      w: '.28rem',
      h: '1.25rem',
    },
    {
      x: '89%',
      delay: '360ms',
      dur: '2600ms',
      drift: '20px',
      rot: '-330deg',
      tone: 'gold',
      w: '.5rem',
      h: '.5rem',
    },
    {
      x: '93%',
      delay: '150ms',
      dur: '2150ms',
      drift: '-24px',
      rot: '310deg',
      tone: 'team',
      w: '.3rem',
      h: '1.1rem',
    },
    {
      x: '97%',
      delay: '520ms',
      dur: '2400ms',
      drift: '14px',
      rot: '-250deg',
      tone: 'white',
      w: '.48rem',
      h: '.78rem',
    },
    {
      x: '7%',
      delay: '560ms',
      dur: '2200ms',
      drift: '22px',
      rot: '-320deg',
      tone: 'secondary',
      w: '.5rem',
      h: '.5rem',
    },
    {
      x: '17%',
      delay: '640ms',
      dur: '2500ms',
      drift: '-20px',
      rot: '300deg',
      tone: 'gold',
      w: '.3rem',
      h: '1.2rem',
    },
    {
      x: '35%',
      delay: '580ms',
      dur: '2350ms',
      drift: '24px',
      rot: '-280deg',
      tone: 'white',
      w: '.48rem',
      h: '.78rem',
    },
    {
      x: '53%',
      delay: '700ms',
      dur: '2600ms',
      drift: '-22px',
      rot: '330deg',
      tone: 'gold',
      w: '.5rem',
      h: '.5rem',
    },
    {
      x: '71%',
      delay: '610ms',
      dur: '2250ms',
      drift: '18px',
      rot: '-310deg',
      tone: 'white',
      w: '.3rem',
      h: '1.15rem',
    },
    {
      x: '87%',
      delay: '760ms',
      dur: '2550ms',
      drift: '-26px',
      rot: '280deg',
      tone: 'secondary',
      w: '.5rem',
      h: '.7rem',
    },
    {
      x: '24%',
      delay: '820ms',
      dur: '2150ms',
      drift: '16px',
      rot: '-350deg',
      tone: 'team',
      w: '.3rem',
      h: '1.25rem',
    },
    {
      x: '66%',
      delay: '860ms',
      dur: '2400ms',
      drift: '-18px',
      rot: '310deg',
      tone: 'gold',
      w: '.48rem',
      h: '.78rem',
    },
  ] as const;

  const TOTAL_LAMPS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

  let {
    lottery,
    draftYear,
    run,
    teamById,
    drawingPick = null,
    revealMode = 'initial',
    autoRunning = false,
    skipping = false,
    onauto,
    onstep,
    onskip,
    onresults,
    oncontinue,
  }: {
    lottery: HotSeatLotteryRevealView | null;
    draftYear: number;
    run: HotSeatState;
    teamById: ReadonlyMap<FranchiseId, HotSeatTeam>;
    drawingPick?: number | null;
    revealMode?: 'initial' | 'single' | 'bulk';
    autoRunning?: boolean;
    skipping?: boolean;
    onauto: () => void;
    onstep: () => void;
    onskip: () => void;
    onresults: () => void;
    oncontinue: () => void;
  } = $props();

  const total = $derived(lottery?.totalEntries ?? 14);
  const revealedCount = $derived(lottery?.revealCount ?? 0);
  const complete = $derived(lottery?.fullyRevealed ?? false);
  const picks = $derived(lottery?.picks ?? []);
  const pickByFinal = $derived(new Map(picks.map((pick) => [pick.finalPick, pick])));
  const slots = $derived(Array.from({ length: total }, (_, index) => index + 1));
  const nextPickNumber = $derived(Math.min(total, revealedCount + 1));
  const remaining = $derived(Math.max(1, total - revealedCount));
  const drawing = $derived(drawingPick !== null);

  const spotlight = $derived.by((): HotSeatLotteryRevealedPick | null => {
    if (picks.length === 0) return null;
    if (complete) return picks[0] ?? null;
    return picks[picks.length - 1] ?? null;
  });

  const spotlightColors = $derived(spotlight === null ? null : teamColorsOf(spotlight.teamId));
  const spotlightIdentity = $derived(
    spotlight === null ? null : identityFor(spotlight.teamId, spotlight.displayName),
  );
  const spotlightOwnerTeam = $derived(
    spotlight === null ? null : (teamById.get(spotlight.ownerTeamId) ?? null),
  );
  const spotlightOwnerIdentity = $derived(
    spotlight === null
      ? null
      : identityFor(
          spotlight.ownerTeamId,
          spotlightOwnerTeam?.displayName ?? spotlight.ownerTeamId,
        ),
  );
  const spotlightOwnerName = $derived.by(() => {
    if (spotlight === null) return '';
    return (
      spotlightOwnerTeam?.displayName ??
      (spotlight.ownerTeamId === spotlight.teamId
        ? spotlight.displayName
        : spotlight.ownerTeamId.slice(0, 3).toUpperCase())
    );
  });
  const spotlightConveyed = $derived(
    spotlight !== null && spotlight.ownerTeamId !== spotlight.teamId,
  );
  const spotlightOriginalAbbr = $derived.by(() => {
    if (spotlight === null) return '';
    return (
      teamById.get(spotlight.teamId)?.abbreviation ?? spotlight.teamId.slice(0, 3).toUpperCase()
    );
  });
  const spotlightMovement = $derived(spotlight?.movement ?? 0);
  const spotlightMovementDir = $derived(movementDir(spotlightMovement));
  const spotlightMovementText = $derived.by(() => {
    if (spotlight === null) return '';
    if (spotlight.movement > 0) return `Jumped ${spotlight.movement}`;
    if (spotlight.movement < 0) return `Slid ${Math.abs(spotlight.movement)}`;
    return 'Held its slot';
  });
  const spotlightIsUserFranchise = $derived(
    spotlight !== null && spotlight.teamId === run.userTeamId,
  );
  const spotlightIsUserPick = $derived(
    spotlight !== null && spotlight.ownerTeamId === run.userTeamId,
  );
  const spotlightIsUser = $derived(spotlightIsUserFranchise || spotlightIsUserPick);
  const spotlightIsWinner = $derived(spotlight !== null && spotlight.finalPick === 1);
  const animated = $derived(spotlight !== null && revealMode !== 'initial');
  const latestPickNumber = $derived(complete ? revealedCount : (spotlight?.finalPick ?? null));

  const sparkLimit = $derived.by(() => {
    if (spotlight === null) return 0;
    if (spotlight.finalPick === 1) return SPARKS.length;
    if (spotlightIsUser) return 16;
    if (spotlight.finalPick <= 4) return 12;
    return 0;
  });
  const confettiLimit = $derived.by(() => {
    if (spotlight === null) return 0;
    if (spotlight.finalPick === 1) return CONFETTI.length;
    if (spotlightIsUser) return 22;
    if (spotlight.finalPick <= 4) return 14;
    return 0;
  });

  const stagePhase = $derived(drawing ? 'drawing' : spotlight !== null ? 'revealed' : 'idle');
  const stageTier = $derived.by(() => {
    const finalPick = drawingPick ?? spotlight?.finalPick ?? null;
    if (finalPick === null) return 'idle';
    if (finalPick === 1) return 'winner';
    if (finalPick <= 4) return 'top';
    return 'lottery';
  });
  const drawingIsTop = $derived(drawingPick !== null && drawingPick <= 4);

  const stageStyle = $derived.by(() => {
    const colors = drawing
      ? { primary: '#e6b34b', secondary: '#4c7ea8' }
      : (spotlightColors ?? { primary: '#4c7ea8', secondary: '#737b8a' });
    const drawMs = lotteryDrawDurationMs(drawingPick ?? 1, false);
    return `--pick-primary:${colors.primary};--pick-secondary:${colors.secondary};--draw-ms:${String(drawMs)}ms;`;
  });

  const liveSummary = $derived.by(() => {
    if (drawingPick !== null) {
      return `${String(draftYear)} NBA Draft Lottery. Opening the envelope for Pick ${String(drawingPick)}.`;
    }
    if (autoRunning) {
      return `${String(draftYear)} NBA Draft Lottery. Auto-draw in progress, ${String(revealedCount)} of ${String(total)} picks revealed.`;
    }
    if (spotlight === null) {
      return `${String(draftYear)} NBA Draft Lottery. No picks revealed yet.`;
    }
    const destination = spotlightConveyed ? `, owned by ${spotlightOwnerName}` : '';
    return `Pick ${String(spotlight.finalPick)}: ${spotlight.displayName}${destination}, ${spotlightMovementText.toLowerCase()}.`;
  });

  const liveStatus = $derived.by(() => {
    if (complete) return 'Lottery set';
    if (drawing) return 'Envelope opening';
    if (spotlight !== null) return `Pick #${String(spotlight.finalPick)} revealed`;
    return 'Lottery night';
  });

  function identityFor(teamId: FranchiseId, fallbackName: string) {
    const team = teamById.get(teamId);
    if (team !== undefined) return teamIdentityOf(team);
    const cleaned = fallbackName
      .replace(/[^A-Za-z]/g, '')
      .slice(0, 3)
      .toUpperCase();
    return {
      teamId,
      abbreviation: cleaned || teamId.slice(0, 3).toUpperCase(),
      colors: teamColorsOf(teamId),
    };
  }

  function movementDir(movement: number): 'up' | 'down' | 'flat' {
    if (movement > 0) return 'up';
    if (movement < 0) return 'down';
    return 'flat';
  }

  function ownerAbbrFor(entry: HotSeatLotteryRevealedPick): string {
    return (
      teamById.get(entry.ownerTeamId)?.abbreviation ?? entry.ownerTeamId.slice(0, 3).toUpperCase()
    );
  }

  function orderRowDelay(index: number): string {
    if (revealMode !== 'bulk') return '0ms';
    return `${String(index * 36)}ms`;
  }
</script>

<section class="hs-lottery" aria-label="Draft lottery">
  <span class="sr-only" role="status" aria-live="polite">{liveSummary}</span>

  <div
    class="hs-lottery-stage"
    data-state={complete ? 'complete' : 'active'}
    data-phase={stagePhase}
    data-tier={stageTier}
    data-user={spotlightIsUser && !drawing ? 'true' : undefined}
    data-reveal={revealMode}
    data-animate={animated ? 'true' : undefined}
    style={stageStyle}
  >
    <div class="hs-lot-arena" aria-hidden="true">
      <span class="hs-lot-beam" data-beam="1"></span>
      <span class="hs-lot-beam" data-beam="2"></span>
      <span class="hs-lot-beam" data-beam="3"></span>
      <span class="hs-lot-beam" data-beam="4"></span>
      <span class="hs-lot-floor"></span>
      <div class="hs-lot-rig">
        {#each TOTAL_LAMPS as lamp (lamp)}
          <i></i>
        {/each}
      </div>
    </div>

    <div class="hs-lot-stage-head">
      <span class="hs-lot-live" data-live={!complete ? 'true' : undefined}>
        {#if complete}
          <Check size={13} strokeWidth={3} aria-hidden="true" />
          {liveStatus}
        {:else}
          <span class="hs-lot-live-dot" aria-hidden="true"></span>
          {liveStatus}
        {/if}
      </span>
      <div class="hs-lot-tags">
        {#if drawingPick !== null}
          {#if drawingPick === 1}
            <span class="hs-lot-tag" data-tone="gold">
              <Sparkles size={12} aria-hidden="true" />
              No. 1 overall
            </span>
          {:else if drawingPick <= 4}
            <span class="hs-lot-tag">Top-four pick</span>
          {:else}
            <span class="hs-lot-tag">Lottery pick</span>
          {/if}
          <span class="hs-lot-tag">Pick {drawingPick} of {total}</span>
        {:else if spotlight !== null}
          {#if spotlight.finalPick === 1}
            <span class="hs-lot-tag" data-tone="gold">
              <Sparkles size={12} aria-hidden="true" />
              Lottery winner
            </span>
          {:else if spotlight.finalPick <= 4}
            <span class="hs-lot-tag">Top-four pick</span>
          {:else}
            <span class="hs-lot-tag">Lottery pick</span>
          {/if}
          {#if spotlightIsUserPick}
            <span class="hs-lot-tag" data-tone="you">Your pick</span>
          {:else if spotlightIsUserFranchise}
            <span class="hs-lot-tag" data-tone="you">Your franchise</span>
          {/if}
        {:else}
          <span class="hs-lot-tag">{total} teams</span>
          <span class="hs-lot-tag">4 top picks</span>
        {/if}
      </div>
    </div>

    <div class="hs-lot-body">
      {#if drawingPick !== null}
        {#key drawingPick}
          <div class="hs-lot-draw">
            <div class="hs-lot-draw-copy">
              <p class="hs-lot-kicker">The envelope draw</p>
              <div class="hs-lot-draw-title">
                <span>Pick</span>
                <strong>#{drawingPick}</strong>
              </div>
              <p class="hs-lot-draw-status">
                <span class="hs-lot-draw-dots" aria-hidden="true"><i></i><i></i><i></i></span>
                Opening the envelope
              </p>
              <div class="hs-lot-draw-progress" aria-hidden="true">
                <span></span>
              </div>
              <p class="hs-lot-draw-hint">
                {#if drawingPick === 1}
                  The room goes quiet. The No. 1 pick is about to hit the board.
                {:else if drawingIsTop}
                  A top-four envelope is on the table. Hold your breath.
                {:else}
                  Pick #{drawingPick} is coming out of the envelope.
                {/if}
              </p>
            </div>

            <div class="hs-lot-draw-visual" aria-hidden="true">
              <span class="hs-lot-draw-halo"></span>
              <span class="hs-lot-draw-ring" data-ring="1"></span>
              <span class="hs-lot-draw-ring" data-ring="2"></span>
              <span class="hs-lot-draw-ring" data-ring="3"></span>
              <div class="hs-lot-draw-envelope">
                <span class="hs-lot-envelope-seal">{draftYear}</span>
                <span class="hs-lot-draw-envelope-year">NBA Draft Lottery</span>
              </div>
            </div>
          </div>
        {/key}
      {:else if spotlight !== null && spotlightIdentity !== null}
        {#key `${revealedCount}:${String(spotlight.finalPick)}:${revealMode}`}
          <div
            class="hs-lot-reveal"
            data-winner={spotlightIsWinner ? 'true' : undefined}
            data-user={spotlightIsUser ? 'true' : undefined}
          >
            {#if animated}
              <div class="hs-lot-burst" aria-hidden="true">
                <span class="hs-lot-flash"></span>
                <span class="hs-lot-shock" data-ring="1"></span>
                <span class="hs-lot-shock" data-ring="2"></span>
                <span class="hs-lot-shock" data-ring="3"></span>
                {#each SPARKS.slice(0, sparkLimit) as spark, index (index)}
                  <span
                    class="hs-lot-spark"
                    data-tone={spark.tone}
                    style={`--spark-sx:${spark.sx};--spark-sy:${spark.sy};--spark-rot:${spark.rot};--spark-delay:${spark.delay};--spark-dur:${spark.dur};`}
                  ></span>
                {/each}
                {#each CONFETTI.slice(0, confettiLimit) as piece, index (index)}
                  <i
                    class="hs-lot-confetti"
                    data-tone={piece.tone}
                    style={`--confetti-x:${piece.x};--confetti-delay:${piece.delay};--confetti-dur:${piece.dur};--confetti-drift:${piece.drift};--confetti-rot:${piece.rot};--confetti-w:${piece.w};--confetti-h:${piece.h};`}
                  ></i>
                {/each}
              </div>
            {/if}

            <span class="hs-lot-watermark" aria-hidden="true">{spotlight.finalPick}</span>
            <span class="hs-lot-ghost-logo" aria-hidden="true">
              <TeamLogo team={spotlightIdentity} seasonKey={run.seasonKey} size="hero" />
            </span>

            <div class="hs-lot-card">
              <div class="hs-lot-hero">
                <div class="hs-lot-hero-main">
                  <div class="hs-lot-pickline">
                    <span class="hs-lot-pickword">Pick</span>
                    <span class="hs-lot-picknum">#{spotlight.finalPick}</span>
                  </div>
                  <div class="hs-lot-team">
                    <span class="hs-lot-team-logo">
                      <TeamLogo
                        team={spotlightIdentity}
                        seasonKey={run.seasonKey}
                        size="lg"
                        eager
                      />
                    </span>
                    <div class="min-w-0">
                      <h3 class="hs-lot-team-name">
                        {teamById.get(spotlight.teamId)?.displayName ?? spotlight.displayName}
                      </h3>
                      {#if spotlightConveyed}
                        <p class="hs-lot-team-note">
                          Via {spotlightOriginalAbbr} · pick owned by {spotlightOwnerName}
                        </p>
                      {:else if spotlight.protectedRetained}
                        <p class="hs-lot-team-note">Protected · retained by original team</p>
                      {:else}
                        <p class="hs-lot-team-note">Original pick retained</p>
                      {/if}
                    </div>
                  </div>
                </div>

                <aside class="hs-lot-odds" aria-label="Lottery odds">
                  <span class="hs-lot-odds-kicker">Pre-lottery slot</span>
                  <div class="hs-lot-odds-main">
                    <strong>#{spotlight.preLotterySlot}</strong>
                    <span>entered here</span>
                  </div>
                  <div class="hs-lot-odds-row">
                    <span>No. 1 odds</span>
                    <strong>{spotlight.oddsPct.toFixed(1)}%</strong>
                  </div>
                  <div class="hs-lot-odds-track" aria-hidden="true">
                    <span style={`width:${Math.min(100, (spotlight.oddsPct / 14) * 100)}%`}></span>
                  </div>
                </aside>
              </div>

              <div class="hs-lot-foot">
                <div class="hs-lot-move" data-dir={spotlightMovementDir}>
                  <span class="hs-lot-move-icon" aria-hidden="true">
                    {#if spotlightMovementDir === 'up'}
                      <ArrowUpRight size={18} strokeWidth={2.6} />
                    {:else if spotlightMovementDir === 'down'}
                      <ArrowDownRight size={18} strokeWidth={2.6} />
                    {:else}
                      <Minus size={18} strokeWidth={2.6} />
                    {/if}
                  </span>
                  <span class="hs-lot-move-copy">
                    <strong>
                      {spotlightMovement === 0
                        ? spotlightMovementText
                        : `${spotlightMovementText} spot${Math.abs(spotlightMovement) === 1 ? '' : 's'}`}
                    </strong>
                    <span>Entered at pre-lottery #{spotlight.preLotterySlot}</span>
                  </span>
                </div>

                {#if spotlightConveyed && spotlightOwnerIdentity !== null}
                  <div class="hs-lot-owner">
                    <span class="hs-lot-owner-label">Pick owner</span>
                    <span class="hs-lot-owner-logo">
                      <TeamLogo team={spotlightOwnerIdentity} seasonKey={run.seasonKey} size="xs" />
                    </span>
                    <strong>{spotlightOwnerName}</strong>
                  </div>
                {:else}
                  <span class="hs-lot-foot-mark" aria-hidden="true">
                    Pick {spotlight.finalPick} / {total}
                  </span>
                {/if}
              </div>
            </div>
          </div>
        {/key}
      {:else}
        {#key `idle-${draftYear}`}
          <div class="hs-lot-idle">
            <div class="hs-lot-idle-copy">
              <p class="hs-lot-kicker">{draftYear} NBA Draft Lottery</p>
              <h3 class="hs-lot-idle-title">
                Fourteen envelopes.<br />
                <span>Four top picks.</span>
              </h3>
              <p class="hs-lot-idle-desc">
                Four teams jump into the top four; everyone else waits on the board. Run the draw
                automatically, reveal picks one by one, or skip straight to the final order.
              </p>
              <div class="hs-lot-idle-stats">
                <span class="hs-lot-idle-stat"><strong>{total}</strong> teams</span>
                <span class="hs-lot-idle-stat"><strong>4</strong> top picks</span>
                <span class="hs-lot-idle-stat"><strong>1</strong> order</span>
              </div>
            </div>

            <div class="hs-lot-idle-visual" aria-hidden="true">
              <span class="hs-lot-idle-glow"></span>
              <div class="hs-lot-fan">
                {#each [1, 2, 3, 4, 5] as slot (slot)}
                  <div class="hs-lot-envelope" data-slot={slot}>
                    <span class="hs-lot-envelope-seal">{draftYear}</span>
                    <span class="hs-lot-envelope-rule"></span>
                  </div>
                {/each}
              </div>
            </div>
          </div>
        {/key}
      {/if}
    </div>

    <div class="hs-lot-actions">
      {#if !complete}
        <div class="hs-lot-actions-copy">
          <span class="hs-lot-actions-label">
            {drawingPick !== null
              ? `Pick #${drawingPick} is on the clock`
              : autoRunning
                ? 'Lottery in progress'
                : spotlight === null
                  ? 'The envelopes are sealed'
                  : `Pick #${spotlight.finalPick} is in the books`}
          </span>
          <span class="hs-lot-actions-hint">
            {drawingPick !== null
              ? `Opening the envelope · Pick ${drawingPick} of ${total}`
              : autoRunning
                ? `${revealedCount} of ${total} picks revealed · next envelope coming up`
                : spotlight === null
                  ? 'Run the full lottery or reveal one pick at a time'
                  : `${revealedCount} of ${total} picks set · ${remaining} left`}
          </span>
        </div>
        <div class="hs-lot-actions-buttons">
          {#if drawingPick !== null || autoRunning}
            <Button
              tone="secondary"
              size="md"
              loading={skipping}
              disabled={skipping}
              onclick={onskip}
            >
              {#if !skipping}
                <FastForward size={15} aria-hidden="true" />
              {/if}
              Skip to final order
            </Button>
          {:else}
            <Button tone="primary" size="md" disabled={skipping} onclick={onauto}>
              <ChevronsRight size={16} aria-hidden="true" />
              {revealedCount === 0 ? 'Run lottery' : 'Resume lottery'}
            </Button>
            <Button tone="secondary" size="md" disabled={skipping} onclick={onstep}>
              <Ticket size={15} aria-hidden="true" />
              {revealedCount === 0 ? 'Reveal pick #1' : `Reveal pick #${nextPickNumber}`}
            </Button>
            <Button tone="ghost" size="md" loading={skipping} disabled={skipping} onclick={onskip}>
              {#if !skipping}
                <FastForward size={15} aria-hidden="true" />
              {/if}
              Skip to final order
            </Button>
          {/if}
        </div>
      {:else}
        <div class="hs-lot-actions-copy">
          <span class="hs-lot-actions-label">Final order locked</span>
          <span class="hs-lot-actions-hint">
            All {total} picks are set. Review the final lottery order, then meet the class.
          </span>
        </div>
        <div class="hs-lot-actions-buttons">
          <span class="hs-lot-done-chip">
            <Check size={14} strokeWidth={3} aria-hidden="true" />
            All {total} picks set
          </span>
          <Button tone="secondary" size="md" onclick={onresults}>View results</Button>
          <Button tone="primary" size="md" onclick={oncontinue}>
            Meet the top five
            <ArrowRight size={15} aria-hidden="true" />
          </Button>
        </div>
      {/if}
    </div>
  </div>

  <div class="hs-lottery-order" aria-label="Lottery order board">
    <div class="hs-lottery-order-head">
      <div class="hs-order-heading">
        <span class="hs-order-kicker">
          {complete ? 'Final lottery order' : 'Lottery order'}
        </span>
        <span class="hs-order-count">
          <strong>{revealedCount}</strong> / {total} revealed
        </span>
      </div>
      <div
        class="hs-order-progress"
        role="progressbar"
        aria-label="Lottery picks revealed"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={revealedCount}
      >
        {#each slots as slot (slot)}
          <span
            data-filled={slot <= revealedCount ? 'true' : undefined}
            data-latest={slot === latestPickNumber ? 'true' : undefined}
          ></span>
        {/each}
      </div>
    </div>

    <ol class="hs-order-grid">
      {#each slots as slot, slotIndex (slot)}
        {@const entry = pickByFinal.get(slot) ?? null}
        {#if entry !== null}
          {@const colors = teamColorsOf(entry.teamId)}
          {#key entry.finalPick}
            <li
              class="hs-order-card"
              data-top={slot <= 4 ? 'true' : undefined}
              data-user={entry.ownerTeamId === run.userTeamId ? 'true' : undefined}
              data-latest={slot === latestPickNumber ? 'true' : undefined}
              data-animate={revealMode !== 'initial' ? 'true' : undefined}
              style={`--row-primary:${colors.primary};--row-secondary:${colors.secondary};--order-delay:${orderRowDelay(slotIndex)};`}
            >
              <span class="hs-order-pick">#{slot}</span>
              <span class="hs-order-logo">
                <TeamLogo
                  team={identityFor(
                    entry.teamId,
                    teamById.get(entry.teamId)?.displayName ?? entry.displayName,
                  )}
                  seasonKey={run.seasonKey}
                  size="xs"
                />
              </span>
              <span class="hs-order-copy">
                <strong>
                  {teamById.get(entry.teamId)?.displayName ?? entry.displayName}
                </strong>
                <span>
                  {#if entry.ownerTeamId !== entry.teamId}
                    To {ownerAbbrFor(entry)} ·
                  {/if}
                  {entry.preLotterySlot === slot
                    ? `Held at #${entry.preLotterySlot}`
                    : `From #${entry.preLotterySlot}`}
                  {#if entry.protectedRetained}· Protected{/if}
                </span>
              </span>
              <span
                class="hs-order-move"
                data-dir={movementDir(entry.movement)}
                aria-label={entry.movement > 0
                  ? `Jumped ${entry.movement}`
                  : entry.movement < 0
                    ? `Slid ${Math.abs(entry.movement)}`
                    : 'Held slot'}
              >
                {#if entry.movement > 0}
                  <ArrowUpRight size={13} strokeWidth={2.6} aria-hidden="true" />+{entry.movement}
                {:else if entry.movement < 0}
                  <ArrowDownRight size={13} strokeWidth={2.6} aria-hidden="true" />{entry.movement}
                {:else}
                  <Minus size={13} strokeWidth={2.6} aria-hidden="true" />
                {/if}
              </span>
            </li>
          {/key}
        {:else}
          <li
            class="hs-order-card"
            data-sealed="true"
            data-top={slot <= 4 ? 'true' : undefined}
            data-latest={slot === nextPickNumber && revealedCount > 0 ? 'true' : undefined}
          >
            <span class="hs-order-pick">#{slot}</span>
            <span class="hs-order-lock" aria-hidden="true">
              <Lock size={12} />
            </span>
            <span class="hs-order-copy">
              <strong>Sealed envelope</strong>
              <span>{slot <= 4 ? 'Top-four pick' : 'Lottery pick'}</span>
            </span>
            <span class="hs-order-dots" aria-hidden="true">
              <i></i><i></i><i></i>
            </span>
          </li>
        {/if}
      {/each}
    </ol>
  </div>

  {#if lottery !== null && lottery.conveyances.length > 0}
    <Disclosure
      summary="Pick conveyances & protections"
      meta={`${lottery.conveyances.length} note${lottery.conveyances.length === 1 ? '' : 's'}`}
      class="hs-lottery-notes"
    >
      <ul class="hs-lottery-notes-list">
        {#each lottery.conveyances as conv (conv.pickId)}
          <li>
            <Clock3 size={12} aria-hidden="true" />
            <span>{conv.note}</span>
          </li>
        {/each}
      </ul>
    </Disclosure>
  {/if}
</section>

<style>
  .hs-lottery {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }

  /* --------------------------------------------------------------------------
   * The stage: an arena bowl with sweeping color beams and a top light rig.
   * ------------------------------------------------------------------------ */
  .hs-lottery-stage {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 33.5rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--pick-primary, var(--hs-rim)) 46%, var(--hs-line));
    border-radius: 0.72rem;
    background:
      radial-gradient(
        88% 110% at 78% 8%,
        color-mix(in oklab, var(--pick-primary, var(--hs-rim)) 46%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        56% 80% at 4% 100%,
        color-mix(in oklab, var(--pick-secondary, var(--hs-rim-2)) 30%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(152deg, #1a202d 0%, #0b0e15 56%, #06080c 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.16),
      0 34px 72px -38px rgb(0 0 0 / 0.98);
    isolation: isolate;
  }

  .hs-lottery-stage[data-tier='winner'] {
    border-color: color-mix(in oklab, var(--hs-gold) 64%, #fff);
    background:
      radial-gradient(
        78% 104% at 76% 6%,
        color-mix(in oklab, var(--pick-primary, var(--hs-rim)) 58%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        52% 76% at 4% 100%,
        color-mix(in oklab, var(--hs-gold) 30%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(152deg, #1d1c18 0%, #0c0c0e 58%, #06070a 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.2),
      0 0 0 1px color-mix(in oklab, var(--hs-gold) 22%, transparent),
      0 40px 90px -38px color-mix(in oklab, var(--hs-gold) 34%, rgb(0 0 0 / 0.98));
  }

  .hs-lottery-stage[data-user='true'] {
    border-color: color-mix(in oklab, var(--pick-primary, var(--hs-rim)) 76%, #fff);
  }

  .hs-lottery-stage[data-phase='drawing'] {
    border-color: color-mix(in oklab, var(--hs-gold) 46%, var(--hs-line));
  }

  .hs-lottery-stage[data-animate='true'] {
    animation: hs-lot-stage-hit 720ms ease-out both;
  }

  .hs-lot-arena {
    position: absolute;
    inset: 0;
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-lot-arena::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(255 255 255 / 0.032) 1px, transparent 1px),
      linear-gradient(90deg, rgb(255 255 255 / 0.032) 1px, transparent 1px);
    background-size:
      100% 2.6rem,
      2.6rem 100%;
    mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.68), transparent 78%);
  }

  .hs-lot-arena::after {
    content: '';
    position: absolute;
    inset: 0;
    background:
      radial-gradient(120% 84% at 50% 112%, rgb(0 0 0 / 0.72) 0%, transparent 58%),
      linear-gradient(180deg, rgb(6 8 12 / 0.2) 0%, transparent 24%, rgb(6 8 12 / 0.3) 100%);
  }

  .hs-lot-beam {
    position: absolute;
    top: -26%;
    left: var(--beam-x, 50%);
    width: 32%;
    height: 152%;
    transform-origin: 50% 0;
    background: linear-gradient(
      to bottom,
      color-mix(in oklab, var(--beam-color, var(--pick-primary, var(--hs-rim))) 52%, transparent),
      color-mix(in oklab, var(--beam-color, var(--pick-primary, var(--hs-rim))) 16%, transparent)
        46%,
      transparent 78%
    );
    clip-path: polygon(47% 0, 53% 0, 100% 100%, 0 100%);
    filter: blur(9px);
    opacity: 0.5;
    mix-blend-mode: screen;
    animation: hs-lot-beam-sway var(--beam-dur, 12s) ease-in-out var(--beam-delay, 0s) infinite
      alternate;
  }

  .hs-lot-beam[data-beam='1'] {
    --beam-x: 22%;
    --beam-rot: -26deg;
    --beam-dur: 11s;
    --beam-delay: -2s;
    --beam-color: var(--pick-primary);
  }
  .hs-lot-beam[data-beam='2'] {
    --beam-x: 42%;
    --beam-rot: -8deg;
    --beam-dur: 14s;
    --beam-delay: -7s;
    --beam-color: var(--hs-gold);
    width: 24%;
    opacity: 0.34;
  }
  .hs-lot-beam[data-beam='3'] {
    --beam-x: 62%;
    --beam-rot: 8deg;
    --beam-dur: 13s;
    --beam-delay: -4s;
    --beam-color: var(--pick-secondary);
    width: 26%;
    opacity: 0.38;
  }
  .hs-lot-beam[data-beam='4'] {
    --beam-x: 78%;
    --beam-rot: 26deg;
    --beam-dur: 12s;
    --beam-delay: -9s;
    --beam-color: var(--pick-primary);
  }

  .hs-lot-floor {
    position: absolute;
    right: -12%;
    bottom: -46%;
    left: -12%;
    height: 72%;
    border-radius: 50%;
    background: radial-gradient(
      closest-side,
      color-mix(in oklab, var(--pick-primary, var(--hs-rim)) 42%, transparent) 0%,
      color-mix(in oklab, var(--pick-secondary, var(--hs-rim-2)) 18%, transparent) 46%,
      transparent 78%
    );
    filter: blur(22px);
    opacity: 0.85;
  }

  .hs-lot-rig {
    position: absolute;
    top: 0.15rem;
    right: 0;
    left: 0;
    display: flex;
    justify-content: center;
    gap: clamp(1rem, 4.2vw, 3.8rem);
  }

  .hs-lot-rig i {
    width: 0.34rem;
    height: 0.34rem;
    border-radius: 999px;
    background: #fff2c9;
    box-shadow:
      0 0 8px 3px color-mix(in oklab, var(--hs-gold) 72%, transparent),
      0 0 26px 10px color-mix(in oklab, var(--hs-gold) 24%, transparent);
    opacity: 0.9;
  }

  .hs-lot-stage-head {
    position: relative;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem;
    padding: 1rem 1.3rem 0;
  }

  .hs-lot-live {
    display: inline-flex;
    align-items: center;
    gap: 0.42rem;
    color: #f7f8fc;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.055em;
    text-transform: uppercase;
  }

  .hs-lot-live-dot {
    width: 0.46rem;
    height: 0.46rem;
    border-radius: 999px;
    background: #ff544f;
    box-shadow: 0 0 0 3px rgb(255 84 79 / 0.2);
    animation: hs-lot-pulse 1.35s ease-out infinite;
  }

  .hs-lot-tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.35rem;
  }

  .hs-lot-tag {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.22rem 0.52rem;
    border: 1px solid rgb(255 255 255 / 0.2);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.55);
    color: #eef1f7;
    font-size: 0.67rem;
    font-weight: 700;
    line-height: 1.2;
    backdrop-filter: blur(6px);
  }

  .hs-lot-tag[data-tone='gold'] {
    border-color: color-mix(in oklab, var(--hs-gold) 76%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 24%, rgb(8 10 15 / 0.78));
    color: var(--hs-gold-bright);
  }

  .hs-lot-tag[data-tone='you'] {
    border-color: color-mix(in oklab, var(--hs-rim) 68%, #fff);
    background: var(--hs-rim);
    color: var(--hs-rim-ink);
  }

  .hs-lot-body {
    position: relative;
    z-index: 2;
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
  }

  .hs-lot-kicker {
    margin: 0;
    color: var(--hs-gold-bright);
    font-size: 0.74rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  /* --------------------------------------------------------------------------
   * Idle: envelope fan ready for the draw.
   * ------------------------------------------------------------------------ */
  .hs-lot-idle {
    display: grid;
    grid-template-columns: minmax(0, 1.08fr) minmax(17rem, 0.92fr);
    align-items: center;
    gap: 1.5rem;
    width: 100%;
    padding: 0.5rem clamp(0.5rem, 3.4vw, 2.6rem) 1.2rem;
    animation: hs-lot-content-in 520ms var(--hs-ease-out) both;
  }

  .hs-lot-idle-copy {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
  }

  .hs-lot-idle-title {
    margin: 0;
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(2.5rem, 5.5vw, 4.6rem);
    font-weight: 800;
    line-height: 0.88;
    letter-spacing: -0.02em;
    text-transform: uppercase;
    text-wrap: balance;
  }

  .hs-lot-idle-title span {
    color: var(--hs-gold-bright);
  }

  .hs-lot-idle-desc {
    margin: 0.2rem 0 0;
    max-width: 42ch;
    color: rgb(240 243 249 / 0.78);
    font-size: 0.86rem;
    line-height: 1.5;
  }

  .hs-lot-idle-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.42rem;
    margin-top: 0.4rem;
  }

  .hs-lot-idle-stat {
    display: inline-flex;
    align-items: baseline;
    gap: 0.32rem;
    padding: 0.3rem 0.62rem;
    border: 1px solid rgb(255 255 255 / 0.15);
    border-radius: 0.28rem;
    background: rgb(6 9 14 / 0.52);
    color: rgb(240 243 249 / 0.7);
    font-size: 0.67rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-lot-idle-stat strong {
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 0.9;
  }

  .hs-lot-idle-visual {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 21rem;
  }

  .hs-lot-idle-glow {
    position: absolute;
    width: 80%;
    aspect-ratio: 1;
    border-radius: 999px;
    background: radial-gradient(
      circle,
      color-mix(in oklab, var(--hs-gold) 30%, transparent) 0%,
      transparent 66%
    );
    filter: blur(8px);
  }

  .hs-lot-fan {
    position: relative;
    width: 19rem;
    height: 16.5rem;
    animation: hs-lot-fan-breathe 4.8s ease-in-out infinite alternate;
  }

  .hs-lot-envelope {
    position: absolute;
    bottom: 0.4rem;
    left: 50%;
    width: 9.6rem;
    height: 12.8rem;
    margin-left: -4.8rem;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 0.55);
    border-radius: 0.42rem;
    background: linear-gradient(155deg, #fdf7e8 0%, #e3d5b6 58%, #b9a680 100%);
    box-shadow:
      0 22px 36px -20px rgb(0 0 0 / 0.95),
      inset 0 1px 0 rgb(255 255 255 / 0.8);
    transform: translate(var(--fan-x, 0), var(--fan-y, 0)) rotate(var(--fan-rot, 0deg));
    transform-origin: 50% 115%;
  }

  .hs-lot-envelope::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
    clip-path: polygon(0 0, 50% 48%, 100% 0);
    background: linear-gradient(165deg, #fffaf0 0%, #d8c9a9 100%);
    border-bottom: 1px solid rgb(92 72 36 / 0.22);
    box-shadow: 0 10px 16px -10px rgb(0 0 0 / 0.45);
  }

  .hs-lot-envelope::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 2;
    background: linear-gradient(180deg, transparent 42%, rgb(70 52 22 / 0.16) 100%);
    pointer-events: none;
  }

  .hs-lot-envelope[data-slot='1'] {
    --fan-x: -8.7rem;
    --fan-y: 2.1rem;
    --fan-rot: -35deg;
    z-index: 1;
    filter: brightness(0.62) saturate(0.8);
  }
  .hs-lot-envelope[data-slot='2'] {
    --fan-x: -4.5rem;
    --fan-y: 0.55rem;
    --fan-rot: -17deg;
    z-index: 2;
    filter: brightness(0.8) saturate(0.9);
  }
  .hs-lot-envelope[data-slot='3'] {
    --fan-x: 4.5rem;
    --fan-y: 0.55rem;
    --fan-rot: 17deg;
    z-index: 2;
    filter: brightness(0.8) saturate(0.9);
  }
  .hs-lot-envelope[data-slot='4'] {
    --fan-x: 8.7rem;
    --fan-y: 2.1rem;
    --fan-rot: 35deg;
    z-index: 1;
    filter: brightness(0.62) saturate(0.8);
  }
  .hs-lot-envelope[data-slot='5'] {
    --fan-x: 0rem;
    --fan-y: -0.55rem;
    --fan-rot: 0deg;
    z-index: 5;
    box-shadow:
      0 30px 44px -22px rgb(0 0 0 / 0.98),
      0 0 0 1px color-mix(in oklab, var(--hs-gold) 32%, transparent),
      inset 0 1px 0 rgb(255 255 255 / 0.85);
  }

  .hs-lot-envelope-seal {
    position: absolute;
    top: 58%;
    left: 50%;
    z-index: 4;
    display: grid;
    place-items: center;
    width: 3rem;
    height: 3rem;
    border: 1px solid #7b4e19;
    border-radius: 999px;
    background: radial-gradient(circle at 34% 28%, #fff2c0 0%, #e3ae49 54%, #8d5a1f 100%);
    box-shadow:
      0 5px 10px -4px rgb(0 0 0 / 0.7),
      inset 0 1px 0 rgb(255 255 255 / 0.5),
      inset 0 0 0 3px rgb(123 78 25 / 0.16);
    color: #3a270c;
    font-family: var(--hs-font-display);
    font-size: 0.86rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
    transform: translate(-50%, -50%);
  }

  .hs-lot-envelope[data-slot='1'] .hs-lot-envelope-seal,
  .hs-lot-envelope[data-slot='4'] .hs-lot-envelope-seal {
    opacity: 0.55;
  }

  .hs-lot-envelope-rule {
    position: absolute;
    bottom: 1.1rem;
    left: 50%;
    z-index: 4;
    width: 2.4rem;
    height: 1px;
    background: rgb(62 44 18 / 0.38);
    transform: translateX(-50%);
  }

  /* --------------------------------------------------------------------------
   * Drawing: the envelope takes the spotlight and the room holds its breath.
   * ------------------------------------------------------------------------ */
  .hs-lot-draw {
    display: grid;
    grid-template-columns: minmax(0, 1.02fr) minmax(0, 0.98fr);
    align-items: center;
    gap: 1.5rem;
    width: 100%;
    padding: 0.2rem clamp(1.1rem, 4vw, 3.2rem) 1.1rem;
    animation: hs-lot-draw-in 460ms var(--hs-ease-out) both;
  }

  .hs-lot-draw-copy {
    display: grid;
    justify-items: start;
    gap: 0.45rem;
    min-width: 0;
    padding-left: clamp(0rem, 2.6vw, 2.4rem);
  }

  .hs-lot-draw-title {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    font-family: var(--hs-font-display);
    text-transform: uppercase;
  }

  .hs-lot-draw-title span {
    padding-top: clamp(0.55rem, 1vw, 0.9rem);
    color: rgb(255 255 255 / 0.62);
    font-size: clamp(1.3rem, 2.2vw, 1.9rem);
    font-weight: 800;
    letter-spacing: 0.07em;
    line-height: 1;
  }

  .hs-lot-draw-title strong {
    color: #fff;
    font-size: clamp(5.8rem, 13vw, 11rem);
    font-weight: 800;
    letter-spacing: -0.045em;
    line-height: 0.76;
    text-shadow: 0 0 64px color-mix(in oklab, var(--pick-primary) 68%, transparent);
    animation: hs-lot-draw-number 760ms ease-in-out infinite alternate;
  }

  .hs-lot-draw-status {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin: 0.25rem 0 0;
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(1.15rem, 2.1vw, 1.6rem);
    font-weight: 700;
    letter-spacing: 0.045em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .hs-lot-draw-dots {
    display: inline-flex;
    gap: 0.2rem;
  }

  .hs-lot-draw-dots i {
    width: 0.4rem;
    height: 0.4rem;
    border-radius: 999px;
    background: var(--hs-gold-bright);
    animation: hs-lot-dot 1s ease-in-out infinite;
  }
  .hs-lot-draw-dots i:nth-child(2) {
    animation-delay: 140ms;
  }
  .hs-lot-draw-dots i:nth-child(3) {
    animation-delay: 280ms;
  }

  .hs-lot-draw-progress {
    width: min(25rem, 100%);
    height: 0.34rem;
    margin-top: 0.4rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(255 255 255 / 0.13);
  }

  .hs-lot-draw-progress span {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hs-gold), #fff3c7);
    box-shadow: 0 0 16px color-mix(in oklab, var(--hs-gold) 78%, transparent);
    animation: hs-lot-draw-fill var(--draw-ms, 1600ms) cubic-bezier(0.2, 0.7, 0.2, 1) both;
  }

  .hs-lot-draw-hint {
    margin: 0.15rem 0 0;
    max-width: 38ch;
    color: rgb(240 243 249 / 0.7);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .hs-lot-draw-visual {
    position: relative;
    display: grid;
    place-items: center;
    min-height: 21.5rem;
  }

  .hs-lot-draw-halo {
    position: absolute;
    width: min(29rem, 96%);
    aspect-ratio: 1;
    border-radius: 999px;
    background: conic-gradient(
      from 0deg,
      transparent 0deg,
      color-mix(in oklab, var(--hs-gold) 44%, transparent) 38deg,
      transparent 84deg,
      transparent 180deg,
      color-mix(in oklab, var(--hs-gold) 34%, transparent) 220deg,
      transparent 268deg
    );
    filter: blur(12px);
    opacity: 0.95;
    animation: hs-lot-spin 6.5s linear infinite;
  }

  .hs-lot-draw-ring {
    position: absolute;
    border-radius: 999px;
    pointer-events: none;
  }

  .hs-lot-draw-ring[data-ring='1'] {
    width: 16.5rem;
    height: 16.5rem;
    border: 1px dashed rgb(255 255 255 / 0.24);
    animation: hs-lot-spin 22s linear infinite reverse;
  }

  .hs-lot-draw-ring[data-ring='2'] {
    width: 20.5rem;
    height: 20.5rem;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 44%, transparent);
    animation: hs-lot-ring-pulse 1.45s ease-out infinite;
  }

  .hs-lot-draw-ring[data-ring='3'] {
    width: 24rem;
    height: 24rem;
    border: 1px solid rgb(255 255 255 / 0.12);
    animation: hs-lot-ring-pulse 1.45s ease-out 0.45s infinite;
  }

  .hs-lot-draw-envelope {
    position: relative;
    z-index: 3;
    width: clamp(10.4rem, 16vw, 12.8rem);
    aspect-ratio: 4 / 5.1;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 0.6);
    border-radius: 0.48rem;
    background: linear-gradient(155deg, #fffaf0 0%, #eadfc8 55%, #c9b992 100%);
    box-shadow:
      0 34px 54px -24px rgb(0 0 0 / 0.96),
      0 0 0 1px color-mix(in oklab, var(--hs-gold) 32%, transparent),
      0 0 70px -8px color-mix(in oklab, var(--hs-gold) 42%, transparent),
      inset 0 1px 0 rgb(255 255 255 / 0.85);
    animation: hs-lot-envelope-float 860ms ease-in-out infinite alternate;
  }

  .hs-lot-draw-envelope::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
    clip-path: polygon(0 0, 50% 47%, 100% 0);
    background: linear-gradient(165deg, #fffcf4 0%, #d9caac 100%);
    border-bottom: 1px solid rgb(90 70 34 / 0.25);
    box-shadow: 0 12px 18px -10px rgb(0 0 0 / 0.5);
  }

  .hs-lot-draw-envelope::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 2;
    background:
      linear-gradient(115deg, transparent 30%, rgb(255 255 255 / 0.5) 46%, transparent 60%),
      linear-gradient(180deg, transparent 45%, rgb(66 48 18 / 0.2) 100%);
    background-size:
      240% 100%,
      100% 100%;
    animation: hs-lot-envelope-sheen 1.25s ease-in-out infinite;
  }

  .hs-lot-draw-envelope .hs-lot-envelope-seal {
    z-index: 5;
    top: 57%;
    width: 4.1rem;
    height: 4.1rem;
    font-size: 1.08rem;
    box-shadow:
      0 10px 18px -8px rgb(0 0 0 / 0.8),
      inset 0 1px 0 rgb(255 255 255 / 0.55),
      inset 0 0 0 4px rgb(123 78 25 / 0.16),
      0 0 0 5px rgb(255 255 255 / 0.32);
  }

  .hs-lot-draw-envelope-year {
    position: absolute;
    bottom: 1rem;
    left: 50%;
    z-index: 4;
    color: rgb(58 39 12 / 0.72);
    font-family: var(--hs-font-display);
    font-size: 0.68rem;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    white-space: nowrap;
    transform: translateX(-50%);
  }

  /* --------------------------------------------------------------------------
   * Reveal: pick number slams in over a team-color takeover.
   * ------------------------------------------------------------------------ */
  .hs-lot-reveal {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    width: 100%;
    min-width: 0;
    padding: 0.1rem clamp(1rem, 3.2vw, 2.5rem) 1.1rem;
  }

  .hs-lot-watermark {
    position: absolute;
    top: 48%;
    right: 3%;
    z-index: 0;
    color: rgb(255 255 255 / 0.055);
    font-family: var(--hs-font-display);
    font-size: clamp(15rem, 32vw, 28rem);
    font-weight: 800;
    letter-spacing: -0.06em;
    line-height: 0.72;
    pointer-events: none;
    user-select: none;
    transform: translateY(-52%);
    -webkit-text-stroke: 1px color-mix(in oklab, var(--pick-primary) 34%, transparent);
  }

  .hs-lottery-stage[data-animate='true'] .hs-lot-watermark {
    animation: hs-lot-watermark-in 860ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .hs-lot-ghost-logo {
    position: absolute;
    top: 50%;
    right: clamp(1.5rem, 7vw, 6rem);
    z-index: 0;
    width: clamp(14rem, 24vw, 21rem);
    aspect-ratio: 1;
    opacity: 0.11;
    filter: grayscale(0.2) brightness(2);
    pointer-events: none;
    transform: translateY(-50%);
  }

  .hs-lot-ghost-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }

  .hs-lot-card {
    position: relative;
    z-index: 2;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    justify-content: flex-end;
    gap: 0.75rem;
    width: 100%;
    min-width: 0;
    padding-top: 1.3rem;
  }

  .hs-lottery-stage[data-animate='true'] .hs-lot-card {
    animation: hs-lot-card-in 500ms var(--hs-ease-out) 30ms both;
  }

  .hs-lot-hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
    gap: 0.9rem 1.5rem;
    min-width: 0;
  }

  .hs-lot-hero-main {
    min-width: 0;
  }

  .hs-lot-pickline {
    display: flex;
    align-items: flex-start;
    gap: clamp(0.35rem, 0.7vw, 0.6rem);
    min-width: 0;
  }

  .hs-lot-pickword {
    padding-top: clamp(0.45rem, 0.9vw, 0.9rem);
    color: rgb(255 255 255 / 0.64);
    font-family: var(--hs-font-display);
    font-size: clamp(1.25rem, 2.1vw, 1.9rem);
    font-weight: 800;
    letter-spacing: 0.07em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-lot-picknum {
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(5.6rem, 11.5vw, 10rem);
    font-weight: 800;
    letter-spacing: -0.045em;
    line-height: 0.76;
    text-shadow: 0 16px 44px rgb(0 0 0 / 0.5);
  }

  .hs-lot-reveal[data-winner='true'] .hs-lot-picknum {
    background: linear-gradient(180deg, #fff7dd 0%, #f5ca60 54%, #c88925 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    -webkit-text-fill-color: transparent;
    text-shadow: none;
    filter: drop-shadow(0 14px 32px rgb(0 0 0 / 0.5));
  }

  .hs-lottery-stage[data-animate='true'] .hs-lot-picknum {
    animation: hs-lot-pick-slam 620ms cubic-bezier(0.16, 1, 0.3, 1) 90ms both;
  }

  .hs-lot-team {
    display: flex;
    align-items: center;
    gap: clamp(0.75rem, 1.4vw, 1.1rem);
    min-width: 0;
    margin-top: clamp(0.55rem, 1vw, 0.8rem);
  }

  .hs-lot-team-logo {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: clamp(4.25rem, 6.2vw, 5.5rem);
    height: clamp(4.25rem, 6.2vw, 5.5rem);
  }

  .hs-lot-team-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }

  .hs-lottery-stage[data-animate='true'] .hs-lot-team-logo {
    animation: hs-lot-logo-pop 500ms cubic-bezier(0.16, 1, 0.3, 1) 180ms both;
  }

  .hs-lot-team-name {
    margin: 0;
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(2.1rem, 4.5vw, 4rem);
    font-weight: 800;
    letter-spacing: -0.015em;
    line-height: 0.88;
    text-transform: uppercase;
    text-wrap: balance;
    text-shadow: 0 8px 26px rgb(0 0 0 / 0.5);
  }

  .hs-lot-team-note {
    margin: 0.32rem 0 0;
    color: rgb(244 246 251 / 0.8);
    font-size: clamp(0.72rem, 0.86vw, 0.85rem);
    font-weight: 600;
    line-height: 1.35;
  }

  .hs-lottery-stage[data-animate='true'] .hs-lot-team-name {
    animation: hs-lot-team-rise 520ms var(--hs-ease-out) 245ms both;
  }

  .hs-lot-odds {
    display: grid;
    gap: 0.28rem;
    min-width: clamp(10rem, 15vw, 12.5rem);
    padding: 0.8rem 0.92rem;
    border: 1px solid rgb(255 255 255 / 0.16);
    border-radius: 0.45rem;
    background: rgb(6 9 14 / 0.56);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08);
    backdrop-filter: blur(10px);
  }

  .hs-lot-odds-kicker {
    color: rgb(240 243 249 / 0.64);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-lot-odds-main {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hs-lot-odds-main strong {
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(2.2rem, 3.2vw, 3rem);
    font-weight: 800;
    line-height: 0.88;
  }

  .hs-lot-odds-main span {
    color: rgb(240 243 249 / 0.64);
    font-size: 0.62rem;
    font-weight: 600;
  }

  .hs-lot-odds-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.6rem;
    color: rgb(240 243 249 / 0.72);
    font-size: 0.68rem;
  }

  .hs-lot-odds-row strong {
    color: #fff;
    font-family: var(--hs-font-mono);
    font-variant-numeric: tabular-nums;
  }

  .hs-lot-odds-track {
    height: 0.32rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(255 255 255 / 0.12);
  }

  .hs-lot-odds-track span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--pick-primary), #fff);
  }

  .hs-lottery-stage[data-animate='true'] .hs-lot-odds-track span {
    transform-origin: left center;
    animation: hs-lot-odds-grow 680ms cubic-bezier(0.16, 1, 0.3, 1) 420ms both;
  }

  .hs-lot-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding-top: 0.7rem;
    border-top: 1px solid rgb(255 255 255 / 0.12);
  }

  .hs-lot-move {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    color: #e7ebf3;
    font-size: 0.76rem;
  }

  .hs-lot-move[data-dir='up'] {
    color: #86efac;
  }

  .hs-lot-move[data-dir='down'] {
    color: #fca5a5;
  }

  .hs-lot-move-icon {
    display: inline-grid;
    place-items: center;
    width: 2.15rem;
    height: 2.15rem;
    border: 1px solid currentColor;
    border-radius: 999px;
    background: rgb(8 10 15 / 0.4);
  }

  .hs-lot-move-copy {
    display: grid;
    gap: 0.08rem;
  }

  .hs-lot-move-copy strong {
    font-size: 0.78rem;
  }

  .hs-lot-move-copy span {
    color: rgb(240 243 249 / 0.68);
    font-size: 0.66rem;
  }

  .hs-lot-owner {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: #eef1f7;
    font-size: 0.72rem;
  }

  .hs-lot-owner-label {
    color: rgb(240 243 249 / 0.64);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .hs-lot-owner-logo {
    display: inline-flex;
    width: 1.5rem;
    height: 1.5rem;
  }

  .hs-lot-owner-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }

  .hs-lot-foot-mark {
    color: rgb(240 243 249 / 0.56);
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  /* Reveal burst layer */
  .hs-lot-burst {
    position: absolute;
    inset: -5rem -3rem -2.5rem;
    z-index: 4;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-lot-flash {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      circle at 34% 52%,
      #fff 0%,
      color-mix(in oklab, var(--pick-primary) 72%, #fff) 24%,
      color-mix(in oklab, var(--pick-primary) 28%, transparent) 48%,
      transparent 72%
    );
    opacity: 0;
    animation: hs-lot-flash 620ms ease-out both;
  }

  .hs-lot-shock {
    position: absolute;
    top: 55%;
    left: 34%;
    width: 12rem;
    height: 12rem;
    margin: -6rem 0 0 -6rem;
    border: 2px solid rgb(255 255 255 / 0.72);
    border-radius: 999px;
    opacity: 0;
    animation: hs-lot-shock 1050ms cubic-bezier(0.16, 1, 0.3, 1) var(--shock-delay, 0ms) both;
  }

  .hs-lot-shock[data-ring='1'] {
    --shock-delay: 60ms;
    border-color: color-mix(in oklab, var(--hs-gold) 82%, #fff);
  }
  .hs-lot-shock[data-ring='2'] {
    --shock-delay: 170ms;
    border-color: color-mix(in oklab, var(--pick-primary) 78%, #fff);
  }
  .hs-lot-shock[data-ring='3'] {
    --shock-delay: 290ms;
    border-color: rgb(255 255 255 / 0.5);
  }

  .hs-lot-spark {
    position: absolute;
    top: 56%;
    left: 34%;
    width: 0.44rem;
    height: 1.15rem;
    border-radius: 999px;
    background: currentColor;
    opacity: 0;
    animation: hs-lot-spark var(--spark-dur, 1000ms) cubic-bezier(0.16, 1, 0.3, 1)
      var(--spark-delay, 0ms) both;
  }

  .hs-lot-spark[data-tone='gold'] {
    color: var(--hs-gold-bright);
    box-shadow: 0 0 12px color-mix(in oklab, var(--hs-gold) 80%, transparent);
  }
  .hs-lot-spark[data-tone='white'] {
    color: #fff;
  }
  .hs-lot-spark[data-tone='team'] {
    color: var(--pick-primary);
    box-shadow: 0 0 12px color-mix(in oklab, var(--pick-primary) 80%, transparent);
  }

  .hs-lot-confetti {
    position: absolute;
    top: -1.5rem;
    left: var(--confetti-x, 50%);
    width: var(--confetti-w, 0.4rem);
    height: var(--confetti-h, 1rem);
    border-radius: 0.1rem;
    background: currentColor;
    opacity: 0;
    animation: hs-lot-confetti var(--confetti-dur, 2000ms) cubic-bezier(0.2, 0.55, 0.35, 1)
      var(--confetti-delay, 0ms) both;
  }

  .hs-lot-confetti[data-tone='gold'] {
    color: var(--hs-gold-bright);
  }
  .hs-lot-confetti[data-tone='white'] {
    color: #f4f1e9;
  }
  .hs-lot-confetti[data-tone='team'] {
    color: var(--pick-primary);
  }
  .hs-lot-confetti[data-tone='secondary'] {
    color: var(--pick-secondary);
  }

  /* --------------------------------------------------------------------------
   * Stage footer and the order rail underneath.
   * ------------------------------------------------------------------------ */
  .hs-lot-actions {
    position: relative;
    z-index: 6;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.85rem 1.25rem;
    border-top: 1px solid rgb(255 255 255 / 0.11);
    background: rgb(4 6 10 / 0.62);
    backdrop-filter: blur(10px);
  }

  .hs-lot-actions-copy {
    display: grid;
    gap: 0.12rem;
  }

  .hs-lot-actions-label {
    color: #f5f7fb;
    font-size: 0.76rem;
    font-weight: 700;
  }

  .hs-lot-actions-hint {
    color: rgb(240 243 249 / 0.66);
    font-size: 0.7rem;
  }

  .hs-lot-actions-buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .hs-lot-done-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.35rem 0.65rem;
    border: 1px solid rgb(46 201 113 / 0.45);
    border-radius: 999px;
    background: rgb(46 201 113 / 0.12);
    color: #86efac;
    font-size: 0.72rem;
    font-weight: 700;
  }

  .hs-lottery-order {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.9rem 1rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        60% 150% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 10%, transparent) 0%,
        transparent 62%
      ),
      var(--hs-surface-1);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.035);
  }

  .hs-lottery-order-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }

  .hs-order-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.6rem;
  }

  .hs-order-kicker {
    color: var(--hs-muted);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-order-count {
    color: var(--hs-muted);
    font-size: 0.74rem;
  }

  .hs-order-count strong {
    margin-right: 0.12rem;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.38rem;
    font-weight: 800;
    line-height: 1;
  }

  .hs-order-progress {
    display: flex;
    flex: 1 1 15rem;
    gap: 0.2rem;
    max-width: 25rem;
    min-width: 9rem;
  }

  .hs-order-progress span {
    flex: 1 1 0;
    height: 0.32rem;
    border-radius: 999px;
    background: var(--hs-surface-3);
    transition: background-color 260ms ease;
  }

  .hs-order-progress span[data-filled='true'] {
    background: var(--hs-gold);
  }

  .hs-order-progress span[data-latest='true'] {
    background: var(--hs-gold-bright);
    box-shadow: 0 0 9px -1px color-mix(in oklab, var(--hs-gold) 62%, transparent);
  }

  .hs-order-grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 0.38rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-order-card {
    position: relative;
    display: grid;
    grid-template-columns: 1.9rem 1.8rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.42rem 0.5rem;
    overflow: hidden;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
    color: var(--hs-ink);
  }

  .hs-order-card[data-sealed='true'] {
    border-style: dashed;
    background: rgb(8 10 14 / 0.38);
    color: var(--hs-muted);
  }

  .hs-order-card[data-top='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 36%, var(--hs-line));
  }

  .hs-order-card[data-sealed='true'][data-top='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 24%, var(--hs-line-soft));
    background: color-mix(in oklab, var(--hs-gold) 4%, rgb(8 10 14 / 0.38));
  }

  .hs-order-card[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-rim) 72%, #fff);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--hs-rim) 26%, transparent);
  }

  .hs-order-card[data-latest='true'] {
    border-color: var(--hs-gold);
    border-style: solid;
    background: linear-gradient(
      180deg,
      color-mix(in oklab, var(--row-primary, var(--hs-rim)) 22%, rgb(16 19 26 / 0.94)),
      rgb(8 10 14 / 0.94)
    );
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--hs-gold) 34%, transparent),
      0 0 22px -8px color-mix(in oklab, var(--hs-gold) 58%, transparent);
  }

  .hs-order-card[data-latest='true']::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 3px;
    background: var(--hs-gold-bright);
  }

  .hs-order-card[data-sealed='true'][data-latest='true'] {
    border-color: color-mix(in oklab, var(--hs-select) 44%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-select) 5%, rgb(8 10 14 / 0.38));
    box-shadow: none;
  }

  .hs-order-card[data-sealed='true'][data-latest='true']::before {
    background: var(--hs-select);
  }

  .hs-order-card[data-animate='true'] {
    animation: hs-lot-order-in 480ms var(--hs-ease-out) var(--order-delay, 0ms) both;
  }

  .hs-order-pick {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    text-align: center;
  }

  .hs-order-card[data-top='true']:not([data-sealed='true']) .hs-order-pick {
    color: var(--hs-gold-bright);
  }

  .hs-order-card[data-latest='true'] .hs-order-pick {
    color: #fff;
  }

  .hs-order-logo,
  .hs-order-lock {
    display: inline-grid;
    place-items: center;
    width: 1.8rem;
    height: 1.8rem;
  }

  .hs-order-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }

  .hs-order-copy {
    display: grid;
    gap: 0.06rem;
    min-width: 0;
  }

  .hs-order-copy strong {
    overflow: hidden;
    font-size: 0.74rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-order-copy span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.63rem;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-order-move {
    display: inline-flex;
    align-items: center;
    gap: 0.14rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 700;
  }

  .hs-order-move[data-dir='up'] {
    color: #7ee2a8;
  }

  .hs-order-move[data-dir='down'] {
    color: #fca5a5;
  }

  .hs-order-dots {
    display: inline-flex;
    gap: 0.16rem;
  }

  .hs-order-dots i {
    width: 0.27rem;
    height: 0.27rem;
    border-radius: 999px;
    background: var(--hs-line-strong);
  }

  :global(.hs-lottery-notes) {
    min-width: 0;
  }

  .hs-lottery-notes-list {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-lottery-notes-list li {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-size: 0.74rem;
    line-height: 1.4;
  }

  .hs-lottery-notes-list li :global(svg) {
    flex: none;
    margin-top: 0.15rem;
  }

  /* --------------------------------------------------------------------------
   * Keyframes.
   * ------------------------------------------------------------------------ */
  @keyframes hs-lot-pulse {
    0% {
      box-shadow: 0 0 0 0 rgb(255 84 79 / 0.44);
    }
    70% {
      box-shadow: 0 0 0 0.42rem rgb(255 84 79 / 0);
    }
    100% {
      box-shadow: 0 0 0 0 rgb(255 84 79 / 0);
    }
  }

  @keyframes hs-lot-beam-sway {
    from {
      transform: translateX(-50%) rotate(calc(var(--beam-rot, 0deg) - 9deg));
    }
    to {
      transform: translateX(-50%) rotate(calc(var(--beam-rot, 0deg) + 9deg));
    }
  }

  @keyframes hs-lot-fan-breathe {
    from {
      transform: translateY(0.18rem);
    }
    to {
      transform: translateY(-0.4rem);
    }
  }

  @keyframes hs-lot-content-in {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes hs-lot-draw-in {
    from {
      opacity: 0;
      transform: scale(0.985);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes hs-lot-draw-number {
    from {
      transform: scale(0.985);
      text-shadow: 0 0 40px color-mix(in oklab, var(--pick-primary) 46%, transparent);
    }
    to {
      transform: scale(1.015);
      text-shadow: 0 0 82px color-mix(in oklab, var(--pick-primary) 80%, transparent);
    }
  }

  @keyframes hs-lot-dot {
    0%,
    100% {
      opacity: 0.35;
      transform: translateY(0);
    }
    50% {
      opacity: 1;
      transform: translateY(-0.2rem);
    }
  }

  @keyframes hs-lot-draw-fill {
    from {
      width: 0%;
    }
    to {
      width: 100%;
    }
  }

  @keyframes hs-lot-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes hs-lot-ring-pulse {
    0% {
      opacity: 0.75;
      transform: scale(0.82);
    }
    100% {
      opacity: 0;
      transform: scale(1.22);
    }
  }

  @keyframes hs-lot-envelope-float {
    from {
      transform: translateY(0.28rem) rotate(-2.6deg);
    }
    to {
      transform: translateY(-0.55rem) rotate(2.6deg);
    }
  }

  @keyframes hs-lot-envelope-sheen {
    0% {
      background-position:
        140% 0,
        0 0;
    }
    100% {
      background-position:
        -80% 0,
        0 0;
    }
  }

  @keyframes hs-lot-flash {
    0% {
      opacity: 0;
    }
    13% {
      opacity: 0.42;
    }
    100% {
      opacity: 0;
    }
  }

  @keyframes hs-lot-shock {
    0% {
      opacity: 0.85;
      transform: scale(0.25);
    }
    100% {
      opacity: 0;
      transform: scale(2.7);
    }
  }

  @keyframes hs-lot-spark {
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

  @keyframes hs-lot-confetti {
    0% {
      opacity: 0;
      transform: translate3d(0, -0.5rem, 0) rotate(0deg);
    }
    8% {
      opacity: 1;
    }
    82% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translate3d(var(--confetti-drift, 0px), 43rem, 0)
        rotate(var(--confetti-rot, 360deg));
    }
  }

  @keyframes hs-lot-pick-slam {
    0% {
      opacity: 0;
      filter: blur(8px);
      transform: scale(1.7) translateY(0.12em);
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

  @keyframes hs-lot-logo-pop {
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

  @keyframes hs-lot-team-rise {
    0% {
      opacity: 0;
      transform: translateY(0.55em);
    }
    100% {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes hs-lot-watermark-in {
    0% {
      opacity: 0;
      transform: translateY(-46%) scale(1.2);
    }
    100% {
      opacity: 1;
      transform: translateY(-52%) scale(1);
    }
  }

  @keyframes hs-lot-card-in {
    0% {
      opacity: 0;
      transform: translateY(14px);
    }
    100% {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes hs-lot-odds-grow {
    from {
      transform: scaleX(0);
    }
    to {
      transform: scaleX(1);
    }
  }

  @keyframes hs-lot-order-in {
    0% {
      opacity: 0;
      transform: translateY(8px) scale(0.985);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes hs-lot-stage-hit {
    0% {
      filter: brightness(1);
    }
    12% {
      filter: brightness(1.22);
    }
    100% {
      filter: brightness(1);
    }
  }

  /* --------------------------------------------------------------------------
   * Responsive.
   * ------------------------------------------------------------------------ */
  @media (max-width: 1679px) {
    .hs-order-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  @media (max-width: 1023px) {
    .hs-order-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 900px) {
    .hs-lottery-stage {
      min-height: 31rem;
    }
    .hs-lot-idle {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.4rem;
    }
    .hs-lot-idle-visual {
      min-height: 15.5rem;
    }
    .hs-lot-fan {
      height: 14.2rem;
      transform: scale(0.84);
    }
    .hs-lot-draw-visual {
      min-height: 18.5rem;
    }
  }

  @media (max-width: 760px) {
    .hs-lottery-stage {
      min-height: 0;
    }
    .hs-lot-stage-head {
      padding: 0.9rem 0.95rem 0;
    }
    .hs-lot-idle {
      padding: 0.7rem 1rem 1.1rem;
    }
    .hs-lot-draw {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.2rem;
      padding: 0.3rem 1rem 1rem;
    }
    .hs-lot-draw-copy {
      justify-items: center;
      padding-left: 0;
      text-align: center;
    }
    .hs-lot-draw-visual {
      order: -1;
      min-height: 15.5rem;
    }
    .hs-lot-draw-envelope {
      width: 8.4rem;
    }
    .hs-lot-draw-ring[data-ring='1'] {
      width: 12.5rem;
      height: 12.5rem;
    }
    .hs-lot-draw-ring[data-ring='2'] {
      width: 15.5rem;
      height: 15.5rem;
    }
    .hs-lot-draw-ring[data-ring='3'] {
      width: 18rem;
      height: 18rem;
    }
    .hs-lot-draw-title strong {
      font-size: clamp(5.2rem, 24vw, 7.5rem);
    }
    .hs-lot-reveal {
      padding: 0.2rem 0.95rem 1rem;
    }
    .hs-lot-watermark {
      top: 38%;
      right: -2%;
      font-size: clamp(11rem, 44vw, 18rem);
    }
    .hs-lot-ghost-logo {
      top: 34%;
      right: 2%;
      width: 12rem;
      opacity: 0.08;
    }
    .hs-lot-card {
      padding-top: 0.8rem;
    }
    .hs-lot-hero {
      grid-template-columns: minmax(0, 1fr);
      align-items: start;
      gap: 0.65rem;
    }
    .hs-lot-odds {
      min-width: 0;
      padding: 0.6rem 0.72rem;
    }
    .hs-lot-odds-main strong {
      font-size: 2rem;
    }
    .hs-lot-actions {
      padding: 0.8rem 0.95rem;
      align-items: flex-start;
    }
    .hs-lot-actions-buttons {
      width: 100%;
    }
    .hs-lot-actions-buttons :global(button) {
      flex: 1 1 auto;
    }
    .hs-lottery-order {
      padding: 0.8rem;
    }
  }

  @media (max-width: 620px) {
    .hs-order-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 430px) {
    .hs-lot-idle-visual {
      min-height: 13.2rem;
    }
    .hs-lot-fan {
      height: 13.2rem;
      transform: scale(0.72);
    }
    .hs-lot-team-name {
      font-size: clamp(1.85rem, 11vw, 2.6rem);
    }
    .hs-lot-picknum {
      font-size: clamp(5rem, 27vw, 7rem);
    }
    .hs-lot-actions-buttons :global(button) {
      flex: 1 1 100%;
    }
    .hs-lot-actions-buttons {
      flex-direction: column;
      align-items: stretch;
    }
    .hs-lot-done-chip {
      justify-content: center;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-lottery-stage *,
    .hs-lottery-stage *::before,
    .hs-lottery-stage *::after {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
