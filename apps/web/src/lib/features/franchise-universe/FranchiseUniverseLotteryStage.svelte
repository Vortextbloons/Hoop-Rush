<script lang="ts">
  import './styles/lottery-stage.css';
  import type {
    FranchiseId,
    UniverseLotteryRevealedPick,
    UniverseLotteryRevealView,
    UniverseState,
    FranchiseUniverseTeam,
  } from '@hoop-rush/data-contracts';
  import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, Clock3, Minus, Sparkles } from '@lucide/svelte';
  import DraftActionBar from '#lib/components/basketball/draft/DraftActionBar.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import CelebrationConfetti from '#lib/components/screens/CelebrationConfetti.svelte';
  import CelebrationSparks from '#lib/components/screens/CelebrationSparks.svelte';
  import CeremonyControls from '#lib/components/screens/CeremonyControls.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import type { CeremonyDeck } from '#lib/ui/ceremony.svelte.js';
  import { teamColorsOf } from './universe-presentation.js';
  import { identityForTeam, movementDir } from './universe-presentation-teams.js';
  import { lotteryDrawDurationMs } from './universe-draft-flow.js';

  import { LOTTERY_SPARKS as SPARKS, LOTTERY_CONFETTI as CONFETTI } from './universe-awards-night-fx.js';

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
    deck,
    onresults,
    oncontinue,
  }: {
    lottery: UniverseLotteryRevealView | null;
    draftYear: number;
    run: UniverseState;
    teamById: ReadonlyMap<FranchiseId, FranchiseUniverseTeam>;
    drawingPick?: number | null;
    revealMode?: 'initial' | 'single' | 'bulk';
    autoRunning?: boolean;
    skipping?: boolean;
    deck: CeremonyDeck;
    onresults: () => void;
    oncontinue: () => void;
  } = $props();

  const total = $derived(lottery?.totalEntries ?? 14);
  const revealedCount = $derived(lottery?.revealCount ?? 0);
  const complete = $derived(lottery?.fullyRevealed ?? false);
  const picks = $derived(lottery?.picks ?? []);
  const nextPickNumber = $derived(Math.min(total, revealedCount + 1));
  const remaining = $derived(Math.max(1, total - revealedCount));
  const drawing = $derived(drawingPick !== null);

  const spotlight = $derived.by((): UniverseLotteryRevealedPick | null => {
    if (picks.length === 0) return null;
    if (complete) return picks[0] ?? null;
    return picks[picks.length - 1] ?? null;
  });

  const spotlightColors = $derived(spotlight === null ? null : teamColorsOf(spotlight.teamId));
  const spotlightIdentity = $derived(
    spotlight === null ? null : identityForTeam(spotlight.teamId, teamById.get(spotlight.teamId), spotlight.displayName),
  );
  const spotlightOwnerTeam = $derived(spotlight === null ? null : (teamById.get(spotlight.ownerTeamId) ?? null));
  const spotlightOwnerIdentity = $derived(
    spotlight === null
      ? null
      : identityForTeam(spotlight.ownerTeamId, spotlightOwnerTeam, spotlightOwnerTeam?.displayName ?? spotlight.ownerTeamId),
  );
  const spotlightOwnerName = $derived.by(() => {
    if (spotlight === null) return '';
    return (
      spotlightOwnerTeam?.displayName ??
      (spotlight.ownerTeamId === spotlight.teamId ? spotlight.displayName : spotlight.ownerTeamId.slice(0, 3).toUpperCase())
    );
  });
  const spotlightConveyed = $derived(spotlight !== null && spotlight.ownerTeamId !== spotlight.teamId);
  const spotlightOriginalAbbr = $derived.by(() => {
    if (spotlight === null) return '';
    return teamById.get(spotlight.teamId)?.abbreviation ?? spotlight.teamId.slice(0, 3).toUpperCase();
  });
  const spotlightMovement = $derived(spotlight?.movement ?? 0);
  const spotlightMovementDir = $derived(movementDir(spotlightMovement));
  const spotlightMovementText = $derived.by(() => {
    if (spotlight === null) return '';
    if (spotlight.movement > 0) return `Jumped ${spotlight.movement}`;
    if (spotlight.movement < 0) return `Slid ${Math.abs(spotlight.movement)}`;
    return 'Held its slot';
  });
  const spotlightIsUserFranchise = $derived(spotlight !== null && spotlight.teamId === run.userTeamId);
  const spotlightIsUserPick = $derived(spotlight !== null && spotlight.ownerTeamId === run.userTeamId);
  const spotlightIsUser = $derived(spotlightIsUserFranchise || spotlightIsUserPick);
  const spotlightIsWinner = $derived(spotlight !== null && spotlight.finalPick === 1);
  const animated = $derived(spotlight !== null && revealMode !== 'initial');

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
  const burstSparks = $derived(
    SPARKS.slice(0, sparkLimit).map((spark) => ({
      sx: spark.sx,
      sy: spark.sy,
      rot: spark.rot,
      delay: spark.delay,
      dur: spark.dur,
      tone: spark.tone,
      shape: 'streamer',
    })),
  );
  const burstConfetti = $derived(
    CONFETTI.slice(0, confettiLimit).map((piece) => ({
      x: piece.x,
      delay: piece.delay,
      dur: piece.dur,
      rot: piece.rot,
      drift: piece.drift,
      tone: piece.tone,
      w: piece.w,
      h: piece.h,
    })),
  );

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
            <span class="ui-draft-badge" data-tone="gold">
              <Sparkles size={12} aria-hidden="true" />
              No. 1 overall
            </span>
          {:else if drawingPick <= 4}
            <span class="ui-draft-badge">Top-four pick</span>
          {:else}
            <span class="ui-draft-badge">Lottery pick</span>
          {/if}
          <span class="ui-draft-badge">Pick {drawingPick} of {total}</span>
        {:else if spotlight !== null}
          {#if spotlight.finalPick === 1}
            <span class="ui-draft-badge" data-tone="gold">
              <Sparkles size={12} aria-hidden="true" />
              Lottery winner
            </span>
          {:else if spotlight.finalPick <= 4}
            <span class="ui-draft-badge">Top-four pick</span>
          {:else}
            <span class="ui-draft-badge">Lottery pick</span>
          {/if}
          {#if spotlightIsUserPick}
            <span class="ui-draft-badge" data-tone="you">Your pick</span>
          {:else if spotlightIsUserFranchise}
            <span class="ui-draft-badge" data-tone="you">Your franchise</span>
          {/if}
        {:else}
          <span class="ui-draft-badge">{total} teams</span>
          <span class="ui-draft-badge">4 top picks</span>
        {/if}
      </div>
    </div>

    <div class="hs-lot-actions">
      {#if !complete}
        <div class="hs-lot-actions-copy">
          <span class="hs-lot-actions-label hs-type-ui font-bold">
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
        <CeremonyControls
          class="hs-lot-ceremony"
          {deck}
          showDots={true}
          showPlayPause={true}
          showSkip={!skipping}
          showStatus={skipping}
          status={skipping ? 'Skipping to final order…' : null}
          nextLabel={revealedCount === 0 ? 'Reveal pick #1' : `Reveal pick #${nextPickNumber}`}
          finishLabel="Final order locked"
          playLabel={revealedCount === 0 ? 'Run lottery' : 'Resume lottery'}
          pauseLabel="Pause auto-draw"
          skipLabel="Skip to final order"
          progressLabel="Lottery progress"
          aria-label="Lottery controls"
        />
      {:else}
        <div class="hs-lot-actions-copy">
          <span class="hs-lot-actions-label hs-type-ui font-bold">Final order locked</span>
          <span class="hs-lot-actions-hint">
            All {total} picks are set. Review the final lottery order, then meet the class.
          </span>
        </div>
        {#snippet continueIcon()}
          <ArrowRight size={15} aria-hidden="true" />
        {/snippet}
        <DraftActionBar primary={{ label: 'Meet the top five', icon: continueIcon, onclick: oncontinue }}>
          {#snippet leading()}
            <span class="ui-draft-badge" data-tone="good">
              <Check size={14} strokeWidth={3} aria-hidden="true" />
              All {total} picks set
            </span>
          {/snippet}
          {#snippet utilities()}
            <Button tone="secondary" size="sm" onclick={onresults}>View results</Button>
          {/snippet}
        </DraftActionBar>
      {/if}
    </div>

    <div class="hs-lot-body">
      {#if drawingPick !== null}
        {#key drawingPick}
          <div class="hs-lot-draw">
            <div class="hs-lot-draw-copy">
              <p class="hs-lot-kicker m-0 hs-type-label font-bold uppercase">The envelope draw</p>
              <div class="hs-lot-draw-title flex gap-2 font-display uppercase">
                <span>Pick</span>
                <strong>#{drawingPick}</strong>
              </div>
              <p class="hs-lot-draw-status flex items-center font-display font-bold uppercase">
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
                <span
                  class="hs-lot-envelope-seal grid place-items-center rounded-full font-display hs-type-body font-extrabold leading-none"
                  >{draftYear}</span
                >
                <span class="hs-lot-draw-envelope-year font-display hs-type-label font-extrabold uppercase whitespace-nowrap"
                  >NBA Draft Lottery</span
                >
              </div>
            </div>
          </div>
        {/key}
      {:else if spotlight !== null && spotlightIdentity !== null}
        {#key `${revealedCount}:${String(spotlight.finalPick)}:${revealMode}`}
          <div class="hs-lot-reveal" data-winner={spotlightIsWinner ? 'true' : undefined} data-user={spotlightIsUser ? 'true' : undefined}>
            {#if animated}
              <div class="hs-lot-burst" aria-hidden="true">
                <span class="hs-lot-flash"></span>
                <span class="hs-lot-shock" data-ring="1"></span>
                <span class="hs-lot-shock" data-ring="2"></span>
                <span class="hs-lot-shock" data-ring="3"></span>
                <CelebrationSparks sparks={burstSparks} originX="34%" originY="56%" />
                <CelebrationConfetti pieces={burstConfetti} fall="43rem" />
              </div>
            {/if}

            <span class="hs-lot-watermark font-display font-extrabold" aria-hidden="true">{spotlight.finalPick}</span>
            <span class="hs-lot-ghost-logo" aria-hidden="true">
              <TeamLogo team={spotlightIdentity} seasonKey={run.seasonKey} size="hero" />
            </span>

            <div class="hs-lot-card">
              <div class="hs-lot-hero">
                <div class="hs-lot-hero-main">
                  <div class="hs-lot-pickline">
                    <span class="hs-lot-pickword font-display font-extrabold leading-none uppercase">Pick</span>
                    <span class="hs-lot-picknum font-display font-extrabold">#{spotlight.finalPick}</span>
                  </div>
                  <div class="hs-lot-team">
                    <span class="hs-lot-team-logo">
                      <TeamLogo team={spotlightIdentity} seasonKey={run.seasonKey} size="lg" eager />
                    </span>
                    <div class="min-w-0">
                      <h3 class="hs-lot-team-name m-0 font-display font-extrabold uppercase">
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
                  <span class="hs-lot-odds-kicker hs-type-micro font-bold uppercase">Pre-lottery slot</span>
                  <div class="hs-lot-odds-main flex items-baseline justify-between gap-3">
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
                    <span class="hs-lot-owner-label hs-type-micro font-bold uppercase">Pick owner</span>
                    <span class="hs-lot-owner-logo">
                      <TeamLogo team={spotlightOwnerIdentity} seasonKey={run.seasonKey} size="xs" />
                    </span>
                    <strong>{spotlightOwnerName}</strong>
                  </div>
                {:else}
                  <span class="hs-lot-foot-mark font-mono hs-type-micro font-semibold uppercase" aria-hidden="true">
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
            <div class="grid gap-2 min-w-0">
              <p class="hs-lot-kicker m-0 hs-type-label font-bold uppercase">
                {draftYear} NBA Draft Lottery
              </p>
              <h3 class="hs-lot-idle-title m-0 font-display font-extrabold uppercase">
                Fourteen envelopes.<br />
                <span>Four top picks.</span>
              </h3>
              <p class="hs-lot-idle-desc">
                Four teams jump into the top four; everyone else waits on the board. Run the draw automatically, reveal picks one by one, or
                skip straight to the final order.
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
                    <span
                      class="hs-lot-envelope-seal grid place-items-center rounded-full font-display hs-type-body font-extrabold leading-none"
                      >{draftYear}</span
                    >
                    <span class="hs-lot-envelope-rule"></span>
                  </div>
                {/each}
              </div>
            </div>
          </div>
        {/key}
      {/if}
    </div>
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
