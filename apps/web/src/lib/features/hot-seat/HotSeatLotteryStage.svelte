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
        color-mix(in oklab, var(--pick-primary) 54%, transparent) 0%,
        transparent 64%
      ),
      radial-gradient(
        62% 72% at 5% 100%,
        color-mix(in oklab, var(--pick-secondary) 34%, transparent) 0%,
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
    z-index: -1;
    pointer-events: none;
    background-image:
      linear-gradient(rgb(255 255 255 / 0.035) 1px, transparent 1px),
      linear-gradient(90deg, rgb(255 255 255 / 0.035) 1px, transparent 1px);
    background-size:
      100% 2.4rem,
      2.4rem 100%;
    mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.55), transparent 72%);
  }
  .hs-lottery-fx {
    display: none;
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
  }
  .hs-lottery-card[data-complete='true'] {
    gap: 0.9rem;
  }
  .hs-lottery-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem;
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
    box-shadow: 0 0 0 3px rgb(255 77 77 / 0.18);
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
  }
  .hs-lottery-tag[data-tone='gold'] {
    border-color: color-mix(in oklab, var(--hs-gold) 72%, transparent);
    background: color-mix(in oklab, var(--hs-gold) 22%, rgb(8 10 15 / 0.72));
    color: var(--hs-gold-bright);
  }
  .hs-lottery-tag[data-tone='you'] {
    border-color: color-mix(in oklab, var(--hs-rim) 76%, #fff);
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
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(4.6rem, 9.5vw, 7.1rem);
    font-weight: 800;
    line-height: 0.78;
    letter-spacing: -0.035em;
    text-shadow: 0 14px 34px rgb(0 0 0 / 0.55);
  }
  .hs-lottery-team {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-width: 0;
    margin-top: 0.55rem;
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
    background: rgb(8 10 15 / 0.52);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.28),
      0 14px 28px -14px rgb(0 0 0 / 0.8);
  }
  .hs-lottery-team-name {
    margin: 0;
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(1.7rem, 3.2vw, 2.5rem);
    font-weight: 800;
    line-height: 0.92;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    text-wrap: balance;
  }
  .hs-lottery-team-note {
    margin: 0.28rem 0 0;
    color: rgb(240 243 249 / 0.78);
    font-size: 0.75rem;
    font-weight: 600;
  }
  .hs-lottery-odds {
    display: grid;
    gap: 0.32rem;
    min-width: 7.5rem;
    text-align: right;
  }
  .hs-lottery-odds-row {
    display: flex;
    justify-content: space-between;
    gap: 0.6rem;
    color: rgb(240 243 249 / 0.72);
    font-size: 0.65rem;
  }
  .hs-lottery-odds-row strong {
    color: #fff;
    font-family: var(--hs-font-mono);
    font-variant-numeric: tabular-nums;
  }
  .hs-lottery-odds-track {
    height: 0.3rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(255 255 255 / 0.1);
  }
  .hs-lottery-odds-track span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--pick-primary);
  }
  .hs-lottery-card-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding-top: 0.7rem;
    border-top: 1px solid rgb(255 255 255 / 0.1);
  }
  .hs-lottery-move {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    color: #e5e9f2;
    font-size: 0.75rem;
  }
  .hs-lottery-move[data-dir='up'] {
    color: #7ee2a8;
  }
  .hs-lottery-move[data-dir='down'] {
    color: #fca5a5;
  }
  .hs-lottery-move-icon {
    display: inline-grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: 999px;
    border: 1px solid currentColor;
    background: rgb(8 10 15 / 0.35);
  }
  .hs-lottery-move-copy {
    display: grid;
    gap: 0.08rem;
  }
  .hs-lottery-move-copy strong {
    font-size: 0.78rem;
  }
  .hs-lottery-move-copy span {
    color: rgb(240 243 249 / 0.68);
    font-size: 0.66rem;
  }
  .hs-lottery-owner {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: #eef1f7;
    font-size: 0.7rem;
  }
  .hs-lottery-owner-label {
    color: rgb(240 243 249 / 0.62);
    font-size: 0.62rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .hs-lottery-owner-logo {
    display: inline-flex;
    width: 1.5rem;
    height: 1.5rem;
  }
  .hs-lottery-idle {
    justify-content: space-between;
  }
  .hs-lottery-idle-body {
    display: grid;
    align-content: center;
    gap: 0.55rem;
    flex: 1;
    padding: 1rem 0;
  }
  .hs-lottery-idle-kicker {
    margin: 0;
    color: var(--pick-primary);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .hs-lottery-idle-title {
    margin: 0;
    color: #fff;
    font-family: var(--hs-font-display);
    font-size: clamp(2rem, 4vw, 3rem);
    font-weight: 800;
    line-height: 0.94;
    text-transform: uppercase;
  }
  .hs-lottery-idle-title span {
    color: var(--hs-muted);
  }
  .hs-lottery-idle-copy {
    margin: 0;
    max-width: 44ch;
    color: rgb(240 243 249 / 0.74);
    font-size: 0.8rem;
    line-height: 1.5;
  }
  .hs-lottery-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.85rem 1rem;
    border-top: 1px solid rgb(255 255 255 / 0.1);
    background: rgb(4 6 10 / 0.45);
  }
  .hs-lottery-actions-copy {
    display: grid;
    gap: 0.12rem;
  }
  .hs-lottery-actions-label {
    color: #f4f6fb;
    font-size: 0.74rem;
    font-weight: 700;
  }
  .hs-lottery-actions-hint {
    color: rgb(240 243 249 / 0.64);
    font-size: 0.68rem;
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
    padding: 0.35rem 0.65rem;
    border: 1px solid rgb(46 201 113 / 0.45);
    border-radius: 999px;
    background: rgb(46 201 113 / 0.12);
    color: #86efac;
    font-size: 0.72rem;
    font-weight: 700;
  }
  .hs-lottery-board {
    display: grid;
    align-content: start;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: var(--hs-surface-1);
  }
  .hs-lottery-board-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.6rem;
  }
  .hs-lottery-board-kicker {
    display: block;
    color: var(--hs-muted);
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-lottery-board-count {
    display: block;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.6rem;
    font-weight: 800;
    line-height: 1;
  }
  .hs-lottery-board-count span {
    color: var(--hs-muted);
    font-size: 0.8rem;
    font-weight: 600;
  }
  .hs-lottery-progress {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.18rem;
  }
  .hs-lottery-progress span {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 999px;
    background: var(--hs-surface-3);
  }
  .hs-lottery-progress span[data-filled='true'] {
    background: var(--hs-select);
  }
  .hs-lottery-board-list {
    display: grid;
    gap: 0.32rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-lottery-row {
    display: grid;
    grid-template-columns: 2rem 1.8rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.42rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
    color: var(--hs-ink);
  }
  .hs-lottery-row[data-top='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 36%, var(--hs-line));
  }
  .hs-lottery-row[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-select) 55%, var(--hs-line));
  }
  .hs-lottery-row[data-sealed='true'] {
    color: var(--hs-muted);
  }
  .hs-lottery-row-pick {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    text-align: center;
  }
  .hs-lottery-row-logo,
  .hs-lottery-row-lock {
    display: inline-grid;
    place-items: center;
    width: 1.8rem;
    height: 1.8rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
  }
  .hs-lottery-row-copy {
    display: grid;
    gap: 0.06rem;
    min-width: 0;
  }
  .hs-lottery-row-copy strong {
    overflow: hidden;
    font-size: 0.74rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-lottery-row-copy span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.64rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-lottery-row-move {
    display: inline-flex;
    align-items: center;
    gap: 0.16rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 700;
  }
  .hs-lottery-row-move[data-dir='up'] {
    color: #7ee2a8;
  }
  .hs-lottery-row-move[data-dir='down'] {
    color: #fca5a5;
  }
  .hs-lottery-row-dots {
    display: inline-flex;
    gap: 0.16rem;
  }
  .hs-lottery-row-dots i {
    width: 0.28rem;
    height: 0.28rem;
    border-radius: 999px;
    background: var(--hs-line-strong);
  }
  :global(.hs-lottery-notes) {
    min-width: 0;
  }
  @media (max-width: 960px) {
    .hs-lottery-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-lottery-stage {
      min-height: 26rem;
    }
  }
  @media (max-width: 560px) {
    .hs-lottery-hero {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-lottery-odds {
      min-width: 0;
      text-align: left;
    }
    .hs-lottery-actions {
      align-items: flex-start;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-lottery-stage,
    .hs-lottery-card {
      animation: none;
    }
  }
</style>
