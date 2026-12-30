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
    ArrowUpRight,
    Check,
    ChevronsRight,
    Clock3,
    Lock,
    Minus,
    Sparkles,
    Ticket,
  } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  let {
    lottery,
    draftYear,
    run,
    teamById,
    revealPending = null,
    onreveal,
  }: {
    lottery: HotSeatLotteryRevealView | null;
    draftYear: number;
    run: HotSeatState;
    teamById: ReadonlyMap<FranchiseId, HotSeatTeam>;
    revealPending?: 'one' | 'all' | null;
    onreveal: (mode: 'one' | 'all') => void;
  } = $props();

  const SPARKS = [
    { sx: '-78px', sy: '-64px', rot: '-54deg', delay: '0ms', dur: '1050ms', tone: 'gold' },
    { sx: '64px', sy: '-82px', rot: '38deg', delay: '40ms', dur: '980ms', tone: 'white' },
    { sx: '-38px', sy: '-104px', rot: '-20deg', delay: '80ms', dur: '1120ms', tone: 'team' },
    { sx: '98px', sy: '-48px', rot: '74deg', delay: '25ms', dur: '900ms', tone: 'gold' },
    { sx: '-106px', sy: '-24px', rot: '-80deg', delay: '70ms', dur: '1020ms', tone: 'white' },
    { sx: '42px', sy: '-116px', rot: '18deg', delay: '105ms', dur: '1180ms', tone: 'gold' },
    { sx: '-20px', sy: '-72px', rot: '52deg', delay: '130ms', dur: '940ms', tone: 'white' },
    { sx: '86px', sy: '-92px', rot: '-34deg', delay: '55ms', dur: '1080ms', tone: 'team' },
    { sx: '-64px', sy: '-88px', rot: '64deg', delay: '150ms', dur: '990ms', tone: 'gold' },
    { sx: '8px', sy: '-128px', rot: '-8deg', delay: '95ms', dur: '1220ms', tone: 'white' },
    { sx: '118px', sy: '-22px', rot: '88deg', delay: '140ms', dur: '960ms', tone: 'gold' },
    { sx: '-122px', sy: '-60px', rot: '-42deg', delay: '165ms', dur: '1060ms', tone: 'team' },
    { sx: '54px', sy: '-54px', rot: '30deg', delay: '180ms', dur: '920ms', tone: 'white' },
    { sx: '-86px', sy: '-102px', rot: '72deg', delay: '200ms', dur: '1140ms', tone: 'gold' },
  ] as const;

  const total = $derived(lottery?.totalEntries ?? 14);
  const revealedCount = $derived(lottery?.revealCount ?? 0);
  const complete = $derived(lottery?.fullyRevealed ?? false);
  const picks = $derived(lottery?.picks ?? []);
  const pickByFinal = $derived(new Map(picks.map((pick) => [pick.finalPick, pick])));
  const slots = $derived(Array.from({ length: total }, (_, index) => index + 1));
  const nextPickNumber = $derived(Math.min(total, revealedCount + 1));
  const remaining = $derived(Math.max(1, total - revealedCount));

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

  const stageStyle = $derived.by(() => {
    const colors = spotlightColors ?? {
      primary: 'var(--hs-rim)',
      secondary: 'var(--hs-rim-2)',
    };
    return `--pick-primary:${colors.primary};--pick-secondary:${colors.secondary};`;
  });

  const liveSummary = $derived.by(() => {
    if (spotlight === null) {
      return `${String(draftYear)} NBA Draft Lottery. No picks revealed yet.`;
    }
    const destination = spotlightConveyed ? `, owned by ${spotlightOwnerName}` : '';
    return `Pick ${String(spotlight.finalPick)}: ${spotlight.displayName}${destination}, ${spotlightMovementText.toLowerCase()}.`;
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
</script>

<section class="hs-lottery" aria-label="Draft lottery">
  <span class="sr-only" role="status" aria-live="polite">{liveSummary}</span>

  <div class="hs-lottery-grid">
    <div class="hs-lottery-stage" data-state={complete ? 'complete' : 'active'} style={stageStyle}>
      {#if spotlight !== null && spotlightIdentity !== null}
        {#key `${revealedCount}:${spotlight.finalPick}`}
          <div class="hs-lottery-fx" aria-hidden="true">
            <span class="hs-lottery-watermark">{spotlight.finalPick}</span>
            <span class="hs-lottery-orb"></span>
            <span class="hs-lottery-sweep"></span>
            {#if spotlight.finalPick === 1}
              {#each SPARKS as spark (spark.delay)}
                <span
                  class="hs-lottery-spark"
                  data-tone={spark.tone}
                  style={`--spark-sx:${spark.sx};--spark-sy:${spark.sy};--spark-rot:${spark.rot};--spark-delay:${spark.delay};--spark-dur:${spark.dur};`}
                ></span>
              {/each}
            {/if}
          </div>

          <div class="hs-lottery-card" data-complete={complete ? 'true' : undefined}>
            <div class="hs-lottery-card-head">
              <span class="hs-lottery-live">
                {#if complete}
                  <Check size={13} strokeWidth={3} aria-hidden="true" />
                  Lottery set
                {:else}
                  <span class="hs-lottery-live-dot" aria-hidden="true"></span>
                  Pick #{spotlight.finalPick} revealed
                {/if}
              </span>
              <div class="hs-lottery-tags">
                {#if spotlight.finalPick === 1}
                  <span class="hs-lottery-tag" data-tone="gold">
                    <Sparkles size={12} aria-hidden="true" />
                    Lottery winner
                  </span>
                {:else if spotlight.finalPick <= 4}
                  <span class="hs-lottery-tag">Top-four pick</span>
                {:else}
                  <span class="hs-lottery-tag">Lottery pick</span>
                {/if}
                {#if spotlight.ownerTeamId === run.userTeamId}
                  <span class="hs-lottery-tag" data-tone="you">Your pick</span>
                {:else if spotlight.teamId === run.userTeamId}
                  <span class="hs-lottery-tag" data-tone="you">Your franchise</span>
                {/if}
              </div>
            </div>

            <div class="hs-lottery-hero">
              <div class="min-w-0">
                <div class="hs-lottery-pickline">
                  <span class="hs-lottery-pickword">Pick</span>
                  <span class="hs-lottery-picknum">#{spotlight.finalPick}</span>
                </div>
                <div class="hs-lottery-team">
                  <span class="hs-lottery-team-logo">
                    <TeamLogo team={spotlightIdentity} seasonKey={run.seasonKey} size="lg" eager />
                  </span>
                  <div class="min-w-0">
                    <h3 class="hs-lottery-team-name">
                      {teamById.get(spotlight.teamId)?.displayName ?? spotlight.displayName}
                    </h3>
                    {#if spotlightConveyed}
                      <p class="hs-lottery-team-note">
                        Via {spotlightOriginalAbbr} · pick owned by {spotlightOwnerName}
                      </p>
                    {:else if spotlight.protectedRetained}
                      <p class="hs-lottery-team-note">Protected · retained by original team</p>
                    {:else}
                      <p class="hs-lottery-team-note">Original pick retained</p>
                    {/if}
                  </div>
                </div>
              </div>

              <div class="hs-lottery-odds" aria-label="Lottery odds">
                <div class="hs-lottery-odds-row">
                  <span>Pre-lottery</span>
                  <strong>#{spotlight.preLotterySlot}</strong>
                </div>
                <div class="hs-lottery-odds-row">
                  <span>No. 1 odds</span>
                  <strong>{spotlight.oddsPct.toFixed(1)}%</strong>
                </div>
                <div class="hs-lottery-odds-track" aria-hidden="true">
                  <span style={`width:${Math.min(100, (spotlight.oddsPct / 14) * 100)}%`}></span>
                </div>
              </div>
            </div>

            <div class="hs-lottery-card-foot">
              <div class="hs-lottery-move" data-dir={spotlightMovementDir}>
                <span class="hs-lottery-move-icon" aria-hidden="true">
                  {#if spotlightMovementDir === 'up'}
                    <ArrowUpRight size={18} strokeWidth={2.6} />
                  {:else if spotlightMovementDir === 'down'}
                    <ArrowDownRight size={18} strokeWidth={2.6} />
                  {:else}
                    <Minus size={18} strokeWidth={2.6} />
                  {/if}
                </span>
                <span class="hs-lottery-move-copy">
                  <strong>
                    {spotlightMovement === 0
                      ? spotlightMovementText
                      : `${spotlightMovementText} spot${Math.abs(spotlightMovement) === 1 ? '' : 's'}`}
                  </strong>
                  <span>Entered at pre-lottery #{spotlight.preLotterySlot}</span>
                </span>
              </div>

              {#if spotlightConveyed && spotlightOwnerIdentity !== null}
                <div class="hs-lottery-owner">
                  <span class="hs-lottery-owner-label">Pick owner</span>
                  <span class="hs-lottery-owner-logo">
                    <TeamLogo team={spotlightOwnerIdentity} seasonKey={run.seasonKey} size="xs" />
                  </span>
                  <strong>{spotlightOwnerName}</strong>
                </div>
              {/if}
            </div>
          </div>
        {/key}
      {:else}
        <div class="hs-lottery-fx" aria-hidden="true">
          <span class="hs-lottery-watermark">14</span>
          <span class="hs-lottery-orb"></span>
          <span class="hs-lottery-sweep"></span>
        </div>
        <div class="hs-lottery-card hs-lottery-idle">
          <div class="hs-lottery-card-head">
            <span class="hs-lottery-live">
              <span class="hs-lottery-live-dot" aria-hidden="true"></span>
              Lottery night
            </span>
            <div class="hs-lottery-tags">
              <span class="hs-lottery-tag">{total} teams</span>
              <span class="hs-lottery-tag">4 top picks</span>
            </div>
          </div>
          <div class="hs-lottery-idle-body">
            <p class="hs-lottery-idle-kicker">{draftYear} NBA Draft Lottery</p>
            <h3 class="hs-lottery-idle-title">
              Fourteen envelopes.<br />
              <span>Four top picks.</span>
            </h3>
            <p class="hs-lottery-idle-copy">
              Reveal the lottery one pick at a time or open the whole board. Every pick stays sealed
              until you are ready.
            </p>
          </div>
        </div>
      {/if}

      <div class="hs-lottery-actions">
        {#if !complete}
          <div class="hs-lottery-actions-copy">
            <span class="hs-lottery-actions-label">
              {spotlight === null
                ? 'The envelopes are sealed'
                : `Pick #${spotlight.finalPick} is in the books`}
            </span>
            <span class="hs-lottery-actions-hint">
              {spotlight === null
                ? 'Start with the No. 1 pick'
                : `Next up: Pick #${nextPickNumber} · ${remaining} left`}
            </span>
          </div>
          <div class="hs-lottery-actions-buttons">
            <Button
              tone="primary"
              size="md"
              loading={revealPending === 'one'}
              disabled={revealPending !== null}
              onclick={() => onreveal('one')}
            >
              {#if revealPending !== 'one'}
                <Ticket size={15} aria-hidden="true" />
              {/if}
              {revealedCount === 0 ? 'Reveal No. 1 pick' : `Reveal pick #${nextPickNumber}`}
            </Button>
            <Button
              tone="secondary"
              size="md"
              loading={revealPending === 'all'}
              disabled={revealPending !== null}
              onclick={() => onreveal('all')}
            >
              {#if revealPending !== 'all'}
                <ChevronsRight size={16} aria-hidden="true" />
              {/if}
              {revealedCount === 0 ? `Reveal all ${total}` : `Reveal remaining ${remaining}`}
            </Button>
          </div>
        {:else}
          <div class="hs-lottery-actions-copy">
            <span class="hs-lottery-actions-label">Lottery complete</span>
            <span class="hs-lottery-actions-hint">
              The draft board is unlocked and the order is locked in.
            </span>
          </div>
          <div class="hs-lottery-done-chip">
            <Check size={14} strokeWidth={3} aria-hidden="true" />
            All {total} picks set
          </div>
        {/if}
      </div>
    </div>

    <aside class="hs-lottery-board" aria-label="Lottery order">
      <div class="hs-lottery-board-head">
        <div>
          <span class="hs-lottery-board-kicker">Lottery order</span>
          <strong class="hs-lottery-board-count">
            {revealedCount}<span> / {total} revealed</span>
          </strong>
        </div>
        <div
          class="hs-lottery-progress"
          role="progressbar"
          aria-label="Lottery picks revealed"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={revealedCount}
        >
          {#each slots as slot (slot)}
            <span data-filled={slot <= revealedCount ? 'true' : undefined}></span>
          {/each}
        </div>
      </div>

      <ol class="hs-lottery-board-list">
        {#each slots as slot (slot)}
          {@const entry = pickByFinal.get(slot) ?? null}
          {#if entry !== null}
            {@const colors = teamColorsOf(entry.teamId)}
            {#key entry.finalPick}
              <li
                class="hs-lottery-row"
                data-top={slot <= 4 ? 'true' : undefined}
                data-user={entry.ownerTeamId === run.userTeamId ? 'true' : undefined}
                style={`--row-primary:${colors.primary};--row-secondary:${colors.secondary};`}
              >
                <span class="hs-lottery-row-pick">#{slot}</span>
                <span class="hs-lottery-row-logo">
                  <TeamLogo
                    team={identityFor(
                      entry.teamId,
                      teamById.get(entry.teamId)?.displayName ?? entry.displayName,
                    )}
                    seasonKey={run.seasonKey}
                    size="xs"
                  />
                </span>
                <span class="hs-lottery-row-copy">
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
                  class="hs-lottery-row-move"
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
                    <ArrowDownRight
                      size={13}
                      strokeWidth={2.6}
                      aria-hidden="true"
                    />{entry.movement}
                  {:else}
                    <Minus size={13} strokeWidth={2.6} aria-hidden="true" />
                  {/if}
                </span>
              </li>
            {/key}
          {:else}
            <li class="hs-lottery-row" data-sealed="true" data-top={slot <= 4 ? 'true' : undefined}>
              <span class="hs-lottery-row-pick">#{slot}</span>
              <span class="hs-lottery-row-lock" aria-hidden="true">
                <Lock size={12} />
              </span>
              <span class="hs-lottery-row-copy">
                <strong>Sealed envelope</strong>
                <span>{slot <= 4 ? 'Top-four pick' : 'Lottery pick'}</span>
              </span>
              <span class="hs-lottery-row-dots" aria-hidden="true">
                <i></i><i></i><i></i>
              </span>
            </li>
          {/if}
        {/each}
      </ol>

      {#if lottery !== null && lottery.conveyances.length > 0}
        <Disclosure
          summary="Pick conveyances & protections"
          meta={`${lottery.conveyances.length} note${lottery.conveyances.length === 1 ? '' : 's'}`}
          class="hs-lottery-notes"
        >
          <ul class="m-0 grid list-none gap-1.5 p-0">
            {#each lottery.conveyances as conv (conv.pickId)}
              <li class="flex items-start gap-2 text-[0.72rem] leading-snug text-[var(--hs-muted)]">
                <Clock3 size={12} class="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{conv.note}</span>
              </li>
            {/each}
          </ul>
        </Disclosure>
      {/if}
    </aside>
  </div>
</section>

<style>
  .hs-lottery {
    min-width: 0;
  }

  .hs-lottery-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.18fr) minmax(18.5rem, 0.82fr);
    gap: 0.9rem;
    align-items: stretch;
    min-width: 0;
  }

  .hs-lottery-stage {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 29.5rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--pick-primary) 40%, var(--hs-line));
    border-radius: 0.65rem;
    background:
      radial-gradient(
        86% 92% at 84% 12%,
        color-mix(in oklab, var(--pick-primary) 62%, transparent) 0%,
        transparent 64%
      ),
      radial-gradient(
        62% 72% at 5% 100%,
        color-mix(in oklab, var(--pick-secondary) 42%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(152deg, #1a202d 0%, #0b0e15 58%, #07090d 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.14),
      0 26px 60px -34px rgb(0 0 0 / 0.96);
    isolation: isolate;
  }

  .hs-lottery-stage::before {
    content: '';
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(255 255 255 / 0.035) 1px, transparent 1px),
      linear-gradient(90deg, rgb(255 255 255 / 0.035) 1px, transparent 1px);
    background-size:
      100% 2.4rem,
      2.4rem 100%;
    mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.55), transparent 72%);
    -webkit-mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.55), transparent 72%);
    pointer-events: none;
    z-index: -1;
  }

  .hs-lottery-fx {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    z-index: 0;
  }

  .hs-lottery-watermark {
    position: absolute;
    top: -3.6rem;
    right: -0.6rem;
    font-family: var(--hs-font-display);
    font-size: clamp(14rem, 24vw, 21rem);
    font-weight: 800;
    line-height: 0.8;
    letter-spacing: -0.06em;
    color: rgb(255 255 255 / 0.075);
    text-shadow: 0 0 70px color-mix(in oklab, var(--pick-primary) 35%, transparent);
    user-select: none;
    animation: hs-lottery-watermark-in 620ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .hs-lottery-watermark::before {
    content: '#';
    margin-right: 0.04em;
    font-size: 0.46em;
    vertical-align: top;
    opacity: 0.72;
  }

  .hs-lottery-orb {
    position: absolute;
    top: -18%;
    right: -8%;
    width: 24rem;
    height: 24rem;
    border-radius: 999px;
    background: radial-gradient(
      circle,
      color-mix(in oklab, var(--pick-primary) 58%, transparent) 0%,
      transparent 68%
    );
    filter: blur(8px);
    opacity: 0.72;
    animation: hs-lottery-orb-in 800ms ease-out both;
  }

  .hs-lottery-sweep {
    position: absolute;
    top: -20%;
    bottom: -20%;
    left: -35%;
    width: 36%;
    transform: skewX(-15deg);
    background: linear-gradient(
      90deg,
      transparent 0%,
      rgb(255 255 255 / 0.16) 48%,
      transparent 100%
    );
    animation: hs-lottery-sweep 920ms cubic-bezier(0.2, 0.8, 0.3, 1) 80ms both;
  }

  .hs-lottery-spark {
    position: absolute;
    top: 31%;
    left: 23%;
    width: 0.42rem;
    height: 0.78rem;
    border-radius: 2px;
    opacity: 0;
    background: #ffffff;
    animation: hs-lottery-spark var(--spark-dur) cubic-bezier(0.14, 0.72, 0.3, 1) var(--spark-delay)
      both;
  }

  .hs-lottery-spark[data-tone='gold'] {
    background: var(--hs-gold-bright);
  }

  .hs-lottery-spark[data-tone='team'] {
    background: var(--pick-secondary);
  }

  .hs-lottery-card {
    position: relative;
    z-index: 1;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 1.1rem;
    min-width: 0;
    padding: 1.15rem 1.25rem 1.2rem;
    animation: hs-lottery-card-in 560ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .hs-lottery-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem;
    animation: hs-lottery-rise 460ms cubic-bezier(0.16, 1, 0.3, 1) 80ms both;
  }

  .hs-lottery-live {
    display: inline-flex;
    align-items: center;
    gap: 0.42rem;
    color: #f4f6fb;
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-lottery-live-dot {
    width: 0.46rem;
    height: 0.46rem;
    border-radius: 999px;
    background: #ff4d4d;
    box-shadow: 0 0 0 0 rgb(255 77 77 / 0.55);
    animation: hs-lottery-live-pulse 1.8s ease-out infinite;
  }

  .hs-lottery-tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .hs-lottery-tag {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.2rem 0.5rem;
    border: 1px solid rgb(255 255 255 / 0.2);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.5);
    color: #eef1f7;
    font-size: 0.67rem;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0.015em;
    backdrop-filter: blur(6px);
  }

  .hs-lottery-tag[data-tone='gold'] {
    border-color: color-mix(in oklab, var(--hs-gold) 72%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 22%, rgb(8 10 15 / 0.72));
    color: var(--hs-gold-bright);
  }

  .hs-lottery-tag[data-tone='you'] {
    border-color: color-mix(in oklab, var(--hs-rim) 76%, #ffffff);
    background: var(--hs-rim);
    color: var(--hs-rim-ink);
  }

  .hs-lottery-hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: end;
    gap: 0.9rem 1rem;
    margin-top: auto;
    min-width: 0;
  }

  .hs-lottery-pickline {
    display: flex;
    align-items: flex-start;
    gap: 0.35rem;
    min-width: 0;
    animation: hs-lottery-rise 480ms cubic-bezier(0.16, 1, 0.3, 1) 120ms both;
  }

  .hs-lottery-pickword {
    padding-top: 0.5rem;
    color: rgb(244 246 251 / 0.68);
    font-family: var(--hs-font-display);
    font-size: clamp(1.15rem, 2vw, 1.5rem);
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-lottery-picknum {
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(4.6rem, 9.5vw, 7.1rem);
    font-weight: 800;
    line-height: 0.78;
    letter-spacing: -0.035em;
    text-shadow: 0 14px 34px rgb(0 0 0 / 0.55);
    animation: hs-lottery-number-in 640ms cubic-bezier(0.16, 1, 0.3, 1) 30ms both;
  }

  .hs-lottery-team {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-width: 0;
    margin-top: 0.55rem;
    animation: hs-lottery-rise 520ms cubic-bezier(0.16, 1, 0.3, 1) 210ms both;
  }

  .hs-lottery-team-logo {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 4.15rem;
    height: 4.15rem;
    padding: 0.45rem;
    border: 1px solid rgb(255 255 255 / 0.28);
    border-radius: 999px;
    background:
      radial-gradient(circle at 36% 28%, rgb(255 255 255 / 0.3) 0%, rgb(255 255 255 / 0.06) 62%),
      rgb(8 10 15 / 0.52);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 14px 28px -14px rgb(0 0 0 / 0.8);
    animation: hs-lottery-logo-in 620ms cubic-bezier(0.34, 1.56, 0.64, 1) 100ms both;
  }

  .hs-lottery-team-name {
    margin: 0;
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(1.7rem, 3.2vw, 2.5rem);
    font-weight: 800;
    line-height: 0.92;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    text-wrap: balance;
    text-shadow: 0 8px 22px rgb(0 0 0 / 0.5);
  }

  .hs-lottery-team-note {
    margin: 0.28rem 0 0;
    color: rgb(240 243 249 / 0.78);
    font-size: 0.75rem;
    font-weight: 600;
    line-height: 1.3;
  }

  .hs-lottery-odds {
    display: grid;
    gap: 0.34rem;
    width: 8.4rem;
    padding: 0.62rem 0.7rem 0.66rem;
    border: 1px solid rgb(255 255 255 / 0.16);
    border-radius: 0.45rem;
    background: rgb(7 9 14 / 0.62);
    backdrop-filter: blur(8px);
    animation: hs-lottery-rise 480ms cubic-bezier(0.16, 1, 0.3, 1) 260ms both;
  }

  .hs-lottery-odds-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    color: rgb(244 246 251 / 0.62);
    font-size: 0.68rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-lottery-odds-row strong {
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0;
    font-variant-numeric: tabular-nums;
  }

  .hs-lottery-odds-track {
    height: 0.28rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(255 255 255 / 0.12);
  }

  .hs-lottery-odds-track span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hs-gold) 0%, var(--hs-gold-bright) 100%);
    transform-origin: left center;
    animation: hs-lottery-bar-in 680ms cubic-bezier(0.16, 1, 0.3, 1) 340ms both;
  }

  .hs-lottery-card-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem 1rem;
    padding-top: 0.85rem;
    border-top: 1px solid rgb(255 255 255 / 0.14);
    animation: hs-lottery-rise 460ms cubic-bezier(0.16, 1, 0.3, 1) 320ms both;
  }

  .hs-lottery-move {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
    color: #f4f6fb;
  }

  .hs-lottery-move-icon {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid rgb(255 255 255 / 0.2);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.5);
  }

  .hs-lottery-move[data-dir='up'] .hs-lottery-move-icon {
    border-color: color-mix(in oklab, var(--hs-good) 72%, transparent);
    background: color-mix(in oklab, var(--hs-good) 24%, rgb(8 10 15 / 0.6));
    color: #b9f7d2;
  }

  .hs-lottery-move[data-dir='down'] .hs-lottery-move-icon {
    border-color: rgb(255 255 255 / 0.3);
    background: rgb(8 10 15 / 0.56);
    color: #ffffff;
  }

  .hs-lottery-move-copy {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
    line-height: 1.15;
  }

  .hs-lottery-move-copy strong {
    font-size: 0.82rem;
    font-weight: 700;
  }

  .hs-lottery-move-copy span {
    color: rgb(240 243 249 / 0.64);
    font-size: 0.69rem;
    font-weight: 500;
  }

  .hs-lottery-owner {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    color: #f4f6fb;
    font-size: 0.74rem;
  }

  .hs-lottery-owner-label {
    color: rgb(244 246 251 / 0.58);
    font-size: 0.67rem;
    font-weight: 600;
  }

  .hs-lottery-owner-logo {
    display: inline-flex;
    flex: none;
    width: 1.45rem;
    height: 1.45rem;
    padding: 0.12rem;
    border-radius: 999px;
    background: rgb(255 255 255 / 0.12);
  }

  .hs-lottery-owner strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-lottery-idle-body {
    display: grid;
    flex: 1 1 auto;
    align-content: center;
    gap: 0.6rem;
    max-width: 30rem;
    padding: 1.2rem 0 1.6rem;
  }

  .hs-lottery-idle-kicker {
    margin: 0;
    color: var(--hs-gold-bright);
    font-size: 0.74rem;
    font-weight: 700;
    letter-spacing: 0.045em;
    text-transform: uppercase;
  }

  .hs-lottery-idle-title {
    margin: 0;
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(2.5rem, 5.2vw, 3.7rem);
    font-weight: 800;
    line-height: 0.88;
    letter-spacing: -0.015em;
    text-transform: uppercase;
    text-wrap: balance;
    animation: hs-lottery-rise 560ms cubic-bezier(0.16, 1, 0.3, 1) 80ms both;
  }

  .hs-lottery-idle-title span {
    color: color-mix(in oklab, var(--pick-primary) 46%, #ffffff);
  }

  .hs-lottery-idle-copy {
    margin: 0.25rem 0 0;
    max-width: 26rem;
    color: rgb(240 243 249 / 0.72);
    font-size: 0.84rem;
    line-height: 1.55;
    animation: hs-lottery-rise 520ms cubic-bezier(0.16, 1, 0.3, 1) 180ms both;
  }

  .hs-lottery-actions {
    position: relative;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.7rem 1rem;
    padding: 0.85rem 1.25rem 0.95rem;
    border-top: 1px solid rgb(255 255 255 / 0.12);
    background: rgb(6 8 12 / 0.62);
    backdrop-filter: blur(10px);
  }

  .hs-lottery-actions-copy {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hs-lottery-actions-label {
    color: #f4f6fb;
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1.25;
  }

  .hs-lottery-actions-hint {
    color: rgb(240 243 249 / 0.6);
    font-size: 0.7rem;
    font-weight: 500;
    line-height: 1.3;
  }

  .hs-lottery-actions-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .hs-lottery-done-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem 0.7rem;
    border: 1px solid color-mix(in oklab, var(--hs-good) 58%, transparent);
    border-radius: 999px;
    background: color-mix(in oklab, var(--hs-good) 18%, rgb(6 8 12 / 0.6));
    color: #c8f8dd;
    font-size: 0.74rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .hs-lottery-board {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.8rem 0.75rem 0.75rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.55rem;
    background: linear-gradient(180deg, rgb(20 24 32 / 0.9) 0%, rgb(10 12 17 / 0.92) 100%);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.05);
  }

  .hs-lottery-board-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.8rem;
    padding: 0 0.2rem 0.15rem;
  }

  .hs-lottery-board-kicker {
    display: block;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.045em;
    text-transform: uppercase;
  }

  .hs-lottery-board-count {
    display: block;
    margin-top: 0.12rem;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-lottery-board-count span {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.68rem;
    font-weight: 600;
  }

  .hs-lottery-progress {
    display: grid;
    flex: 1 1 7rem;
    grid-template-columns: repeat(14, minmax(0, 1fr));
    gap: 0.16rem;
    max-width: 9.5rem;
    padding-bottom: 0.18rem;
  }

  .hs-lottery-progress span {
    height: 0.3rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.13);
    transition: background-color 240ms ease;
  }

  .hs-lottery-progress span[data-filled='true'] {
    background: linear-gradient(90deg, var(--hs-rim) 0%, var(--hs-gold-bright) 100%);
  }

  .hs-lottery-board-list {
    display: grid;
    flex: 1 1 auto;
    align-content: start;
    gap: 0.2rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-lottery-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.42rem;
    min-width: 0;
    min-height: 2.08rem;
    padding: 0.25rem 0.48rem 0.25rem 0.35rem;
    overflow: hidden;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background: rgb(9 11 15 / 0.66);
    color: var(--hs-ink);
    animation: hs-lottery-row-in 440ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .hs-lottery-row[data-sealed='true'] {
    border-style: dashed;
    border-color: rgb(243 241 235 / 0.11);
    background:
      linear-gradient(100deg, transparent 0%, rgb(243 241 235 / 0.055) 44%, transparent 70%),
      rgb(8 10 14 / 0.48);
    background-size: 240% 100%;
    animation: hs-lottery-sealed-shimmer 3.2s ease-in-out infinite;
  }

  .hs-lottery-row[data-top='true']:not([data-sealed='true'])::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 2px;
    background: var(--hs-gold);
  }

  .hs-lottery-row[data-user='true'] {
    border-color: color-mix(in oklab, var(--row-primary, var(--hs-rim)) 68%, #ffffff);
    background:
      linear-gradient(
        90deg,
        color-mix(in oklab, var(--row-primary, var(--hs-rim)) 34%, transparent) 0%,
        color-mix(in oklab, var(--row-secondary, var(--hs-rim-2)) 12%, transparent) 100%
      ),
      rgb(10 13 19 / 0.82);
    box-shadow: inset 0 0 0 1px
      color-mix(in oklab, var(--row-primary, var(--hs-rim)) 26%, transparent);
  }

  .hs-lottery-row[data-user='true'] .hs-lottery-row-pick {
    color: #ffffff;
  }

  .hs-lottery-row-pick {
    flex: none;
    width: 1.8rem;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
  }

  .hs-lottery-row[data-sealed='true'] .hs-lottery-row-pick {
    color: rgb(243 241 235 / 0.36);
  }

  .hs-lottery-row-logo {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 1.6rem;
    height: 1.6rem;
    padding: 0.12rem;
    border: 1px solid rgb(243 241 235 / 0.12);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.07);
  }

  .hs-lottery-row-lock {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.6rem;
    height: 1.6rem;
    border: 1px solid rgb(243 241 235 / 0.1);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    color: rgb(243 241 235 / 0.4);
  }

  .hs-lottery-row-copy {
    display: grid;
    flex: 1 1 auto;
    gap: 0.04rem;
    min-width: 0;
    line-height: 1.15;
  }

  .hs-lottery-row-copy strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.76rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-lottery-row-copy span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.64rem;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-lottery-row[data-sealed='true'] .hs-lottery-row-copy strong {
    color: rgb(243 241 235 / 0.5);
    font-weight: 600;
  }

  .hs-lottery-row[data-sealed='true'] .hs-lottery-row-copy span {
    color: rgb(243 241 235 / 0.3);
  }

  .hs-lottery-row-move {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.05rem;
    padding: 0.16rem 0.32rem;
    border-radius: 0.25rem;
    font-family: var(--hs-font-display);
    font-size: 0.86rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-lottery-row-move[data-dir='up'] {
    background: color-mix(in oklab, var(--hs-good) 18%, transparent);
    color: #7de3a7;
  }

  .hs-lottery-row-move[data-dir='down'] {
    background: rgb(243 241 235 / 0.07);
    color: #d3d9e4;
  }

  .hs-lottery-row-move[data-dir='flat'] {
    background: transparent;
    color: rgb(243 241 235 / 0.42);
  }

  .hs-lottery-row-dots {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.16rem;
    padding-right: 0.15rem;
  }

  .hs-lottery-row-dots i {
    width: 0.26rem;
    height: 0.26rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.22);
    animation: hs-lottery-dot 1.5s ease-in-out infinite;
  }

  .hs-lottery-row-dots i:nth-child(2) {
    animation-delay: 160ms;
  }

  .hs-lottery-row-dots i:nth-child(3) {
    animation-delay: 320ms;
  }

  .hs-lottery-board :global(.hs-lottery-notes) {
    margin-top: 0.15rem;
  }

  @keyframes hs-lottery-row-in {
    from {
      opacity: 0;
      transform: translateX(14px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @keyframes hs-lottery-card-in {
    from {
      opacity: 0;
      transform: translateY(16px) scale(0.975);
      filter: blur(5px);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
      filter: blur(0);
    }
  }

  @keyframes hs-lottery-watermark-in {
    from {
      opacity: 0;
      transform: translateX(42px) scale(1.16);
    }
    to {
      opacity: 1;
      transform: translateX(0) scale(1);
    }
  }

  @keyframes hs-lottery-orb-in {
    from {
      opacity: 0;
      transform: scale(0.7);
    }
    to {
      opacity: 0.72;
      transform: scale(1);
    }
  }

  @keyframes hs-lottery-sweep {
    0% {
      left: -38%;
      opacity: 0;
    }
    18% {
      opacity: 1;
    }
    100% {
      left: 112%;
      opacity: 0;
    }
  }

  @keyframes hs-lottery-spark {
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

  @keyframes hs-lottery-rise {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes hs-lottery-number-in {
    from {
      opacity: 0;
      transform: translateY(26px) scale(0.9);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes hs-lottery-logo-in {
    from {
      opacity: 0;
      transform: scale(0.55) rotate(-10deg);
    }
    to {
      opacity: 1;
      transform: scale(1) rotate(0deg);
    }
  }

  @keyframes hs-lottery-bar-in {
    from {
      transform: scaleX(0);
    }
    to {
      transform: scaleX(1);
    }
  }

  @keyframes hs-lottery-live-pulse {
    0% {
      box-shadow: 0 0 0 0 rgb(255 77 77 / 0.55);
    }
    70% {
      box-shadow: 0 0 0 0.45rem rgb(255 77 77 / 0);
    }
    100% {
      box-shadow: 0 0 0 0 rgb(255 77 77 / 0);
    }
  }

  @keyframes hs-lottery-sealed-shimmer {
    0%,
    100% {
      background-position: 140% 0;
    }
    50% {
      background-position: -40% 0;
    }
  }

  @keyframes hs-lottery-dot {
    0%,
    100% {
      opacity: 0.28;
    }
    50% {
      opacity: 0.85;
    }
  }

  @media (max-width: 960px) {
    .hs-lottery-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-lottery-stage {
      min-height: 25rem;
    }

    .hs-lottery-board {
      max-height: none;
    }
  }

  @media (max-width: 560px) {
    .hs-lottery-card {
      padding: 1rem 0.95rem 1.05rem;
    }

    .hs-lottery-hero {
      grid-template-columns: minmax(0, 1fr);
      align-items: start;
    }

    .hs-lottery-odds {
      grid-template-columns: 1fr 1fr;
      width: 100%;
    }

    .hs-lottery-odds-track {
      grid-column: 1 / -1;
    }

    .hs-lottery-actions {
      padding: 0.8rem 0.95rem 0.9rem;
    }

    .hs-lottery-actions-buttons {
      width: 100%;
    }

    .hs-lottery-actions-buttons :global(.ui-btn) {
      flex: 1 1 auto;
    }

    .hs-lottery-idle-title {
      font-size: clamp(2.15rem, 11vw, 2.9rem);
    }

    .hs-lottery-board {
      padding: 0.7rem 0.6rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-lottery-row[data-sealed='true'],
    .hs-lottery-live-dot,
    .hs-lottery-row-dots i {
      animation: none;
    }

    .hs-lottery-spark {
      display: none;
    }

    .hs-lottery-row,
    .hs-lottery-card,
    .hs-lottery-watermark,
    .hs-lottery-orb,
    .hs-lottery-sweep,
    .hs-lottery-card-head,
    .hs-lottery-pickline,
    .hs-lottery-picknum,
    .hs-lottery-team,
    .hs-lottery-team-logo,
    .hs-lottery-odds,
    .hs-lottery-odds-track span,
    .hs-lottery-card-foot {
      animation: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-lottery-grid {
      gap: 1.098rem;
    }
    .hs-lottery-card {
      gap: 1.342rem;
      padding: 1.403rem 1.525rem 1.464rem;
    }
    .hs-lottery-card-head {
      gap: 0.671rem;
    }
    .hs-lottery-live {
      gap: 0.5124rem;
      font-size: 0.9144rem;
    }
    .hs-lottery-tags {
      gap: 0.427rem;
    }
    .hs-lottery-tag {
      gap: 0.366rem;
      padding: 0.244rem 0.61rem;
      font-size: 0.8509rem;
    }
    .hs-lottery-hero {
      gap: 1.098rem 1.22rem;
    }
    .hs-lottery-pickline {
      gap: 0.427rem;
    }
    .hs-lottery-pickword {
      padding-top: 0.61rem;
    }
    .hs-lottery-team {
      gap: 0.854rem;
    }
    .hs-lottery-team-logo {
      width: 5.146rem;
      height: 5.146rem;
      padding: 0.549rem;
    }
    .hs-lottery-team-note {
      font-size: 0.915rem;
    }
    .hs-lottery-odds {
      gap: 0.4148rem;
      padding: 0.7564rem 0.854rem 0.8052rem;
    }
    .hs-lottery-odds-row {
      gap: 0.61rem;
      font-size: 0.8636rem;
    }
    .hs-lottery-odds-row strong {
      font-size: 1.4rem;
    }
    .hs-lottery-card-foot {
      gap: 0.732rem 1.22rem;
      padding-top: 1.037rem;
    }
    .hs-lottery-move {
      gap: 0.671rem;
    }
    .hs-lottery-move-icon {
      width: 2.48rem;
      height: 2.48rem;
    }
    .hs-lottery-move-copy {
      gap: 0.061rem;
    }
    .hs-lottery-move-copy strong {
      font-size: 1.0004rem;
    }
    .hs-lottery-move-copy span {
      font-size: 0.8763rem;
    }
    .hs-lottery-owner {
      gap: 0.488rem;
      font-size: 0.9398rem;
    }
    .hs-lottery-owner-label {
      font-size: 0.8509rem;
    }
    .hs-lottery-owner-logo {
      width: 1.798rem;
      height: 1.798rem;
      padding: 0.1464rem;
    }
    .hs-lottery-idle-body {
      gap: 0.732rem;
      padding: 1.464rem 0 1.952rem;
    }
    .hs-lottery-idle-kicker {
      font-size: 0.9398rem;
    }
    .hs-lottery-idle-copy {
      font-size: 1.0248rem;
    }
    .hs-lottery-actions {
      gap: 0.854rem 1.22rem;
      padding: 1.037rem 1.525rem 1.159rem;
    }
    .hs-lottery-actions-copy {
      gap: 0.122rem;
    }
    .hs-lottery-actions-label {
      font-size: 0.976rem;
    }
    .hs-lottery-actions-hint {
      font-size: 0.889rem;
    }
    .hs-lottery-actions-buttons {
      gap: 0.61rem;
    }
    .hs-lottery-done-chip {
      gap: 0.488rem;
      padding: 0.488rem 0.854rem;
      font-size: 0.9398rem;
    }
    .hs-lottery-board {
      gap: 0.732rem;
      padding: 0.976rem 0.915rem 0.915rem;
    }
    .hs-lottery-board-head {
      gap: 0.976rem;
      padding: 0 0.244rem 0.183rem;
    }
    .hs-lottery-board-kicker {
      font-size: 0.8636rem;
    }
    .hs-lottery-board-count {
      font-size: 1.6585rem;
    }
    .hs-lottery-board-count span {
      font-size: 0.8636rem;
    }
    .hs-lottery-progress {
      gap: 0.1952rem;
      padding-bottom: 0.2196rem;
    }
    .hs-lottery-board-list {
      gap: 0.244rem;
    }
    .hs-lottery-row {
      gap: 0.5124rem;
      padding: 0.305rem 0.5856rem 0.305rem 0.427rem;
    }
    .hs-lottery-row-pick {
      font-size: 1.288rem;
    }
    .hs-lottery-row-logo {
      width: 1.984rem;
      height: 1.984rem;
      padding: 0.1464rem;
    }
    .hs-lottery-row-lock {
      width: 1.984rem;
      height: 1.984rem;
    }
    .hs-lottery-row-copy {
      gap: 0.0488rem;
    }
    .hs-lottery-row-copy strong {
      font-size: 0.9272rem;
    }
    .hs-lottery-row-copy span {
      font-size: 0.8128rem;
    }
    .hs-lottery-row-move {
      gap: 0.061rem;
      padding: 0.1952rem 0.3904rem;
      font-size: 1.0492rem;
    }
    .hs-lottery-row-dots {
      gap: 0.1952rem;
      padding-right: 0.183rem;
    }
  }
</style>
