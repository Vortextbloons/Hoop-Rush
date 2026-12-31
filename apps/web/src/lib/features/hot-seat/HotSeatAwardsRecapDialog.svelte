<script lang="ts">
  import type { HotSeatState } from '@hoop-rush/data-contracts';
  import { Dialog } from 'bits-ui';
  import { ArrowRight, Crown, RotateCcw, Sparkles, Trophy } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import HotSeatAwardTeams from './HotSeatAwardTeams.svelte';
  import {
    compactStatLine,
    teamLookupOf,
    type AwardsNightSlide,
    type HotSeatAwardsView,
  } from './hot-seat-awards.js';
  import { teamColorsOf, userTeamOf } from './hot-seat-presentation.js';
  import { teamMetaFromMap } from './hot-seat-presentation-teams.js';

  type WinnerSlide = Extract<AwardsNightSlide, { kind: 'winner' }>;
  type AllStarsSlide = Extract<AwardsNightSlide, { kind: 'all-stars' }>;
  type HonorTeamsSlide = Extract<AwardsNightSlide, { kind: 'honor-teams' }>;

  interface UserHonorRow {
    readonly key: string;
    readonly displayName: string;
    readonly labels: readonly string[];
  }

  let {
    open,
    run,
    seasonKey,
    view,
    slides,
    championTeamId,
    isReplay,
    isArchive,
    onOpenChange,
    onreplay,
  }: {
    open: boolean;
    run: HotSeatState;
    seasonKey: string;
    view: HotSeatAwardsView;
    slides: readonly AwardsNightSlide[];
    championTeamId: string | null;
    isReplay: boolean;
    isArchive: boolean;
    onOpenChange: (open: boolean) => void;
    onreplay: () => void;
  } = $props();

  const teamById = $derived(teamLookupOf(run));
  const userTeam = $derived(userTeamOf(run));
  const userColors = $derived(teamColorsOf(run.userTeamId));

  const winnerSlides = $derived(
    slides.filter((slide): slide is WinnerSlide => slide.kind === 'winner'),
  );
  const allStarsSlide = $derived(
    slides.find((slide): slide is AllStarsSlide => slide.kind === 'all-stars') ?? null,
  );
  const honorSlide = $derived(
    slides.find((slide): slide is HonorTeamsSlide => slide.kind === 'honor-teams') ?? null,
  );

  const allStarCount = $derived(
    allStarsSlide === null
      ? 0
      : allStarsSlide.conferences.reduce(
          (sum, group) => sum + group.starters.length + group.reserves.length,
          0,
        ),
  );
  const allLeagueCount = $derived(
    honorSlide === null ? 0 : honorSlide.teams.reduce((sum, team) => sum + team.players.length, 0),
  );
  const hasHonorTeams = $derived(
    (allStarsSlide !== null && allStarsSlide.conferences.length > 0) ||
      (honorSlide !== null && honorSlide.teams.length > 0),
  );
  const hasAnyHonors = $derived(winnerSlides.length > 0 || allStarCount > 0 || allLeagueCount > 0);

  const userHardware = $derived.by(() => {
    const byPlayer = new Map<string, { key: string; displayName: string; labels: string[] }>();
    const add = (playerId: string | null | undefined, displayName: string, label: string) => {
      const key = playerId ?? `name:${displayName}`;
      const existing = byPlayer.get(key);
      if (existing !== undefined) {
        if (!existing.labels.includes(label)) existing.labels.push(label);
        return;
      }
      byPlayer.set(key, { key, displayName, labels: [label] });
    };

    let awardCount = 0;
    let teamSpotCount = 0;

    for (const slide of winnerSlides) {
      if (!slide.isUserTeam) continue;
      awardCount += 1;
      add(slide.award.playerId, slide.award.displayName ?? '—', slide.award.title);
    }

    if (allStarsSlide !== null) {
      for (const group of allStarsSlide.conferences) {
        const conferenceLabel = group.conference === 'east' ? 'East' : 'West';
        for (const player of [...group.starters, ...group.reserves]) {
          if (player.teamId !== run.userTeamId) continue;
          teamSpotCount += 1;
          add(player.playerId, player.displayName ?? '—', `${conferenceLabel} All-Star`);
        }
      }
    }

    if (honorSlide !== null) {
      for (const team of honorSlide.teams) {
        for (const player of team.players) {
          if (player.teamId !== run.userTeamId) continue;
          teamSpotCount += 1;
          add(player.playerId, player.displayName ?? '—', team.title);
        }
      }
    }

    return {
      rows: [...byPlayer.values()] as readonly UserHonorRow[],
      awardCount,
      teamSpotCount,
    };
  });

  const totalUserHonors = $derived(userHardware.awardCount + userHardware.teamSpotCount);
  const hasUserHardware = $derived(totalUserHonors > 0);
  const userWonTitle = $derived(championTeamId !== null && championTeamId === run.userTeamId);

  const championMeta = $derived(
    championTeamId === null ? null : teamMetaFromMap(teamById, championTeamId),
  );
</script>

<DialogShell
  {open}
  {onOpenChange}
  layout="center"
  size="fill"
  padding="default"
  width="min(52rem, calc(100vw - 2rem))"
  maxWidth="min(52rem, calc(100vw - 2rem))"
  contentClass="hs-dialog hs-theme hs-awards-recap-dialog"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close awards recap"
>
  {#snippet header()}
    <div class="hs-ar-heading">
      <p class="hs-ar-kicker">Awards Night recap{isReplay ? ' · Replay' : ''}</p>
      <Dialog.Title>
        <span class="hs-ar-title">{seasonKey} honors</span>
      </Dialog.Title>
      <Dialog.Description class="sr-only">
        {seasonKey} award winners, All-Star rosters, and All-League selections.
      </Dialog.Description>
    </div>
  {/snippet}

  <div class="hs-ar-scroll">
    <div
      class="hs-ar-hero"
      data-user={hasUserHardware ? 'true' : undefined}
      style={`--hero-primary:${userColors.primary};--hero-secondary:${userColors.secondary};`}
    >
      <span class="hs-ar-hero-crest">
        {#if userWonTitle}
          <Trophy size={24} aria-hidden="true" />
        {:else if hasUserHardware}
          <Sparkles size={22} aria-hidden="true" />
        {:else}
          <Trophy size={22} aria-hidden="true" />
        {/if}
      </span>
      <div class="hs-ar-hero-copy">
        <span class="hs-ar-hero-kicker">
          {#if userWonTitle}
            Champions &amp; hardware
          {:else if hasUserHardware}
            Your hardware
          {:else}
            {userTeam.displayName}
          {/if}
        </span>
        <strong class="hs-ar-hero-title">
          {#if hasUserHardware}
            {userTeam.displayName} took home {totalUserHonors} honor{totalUserHonors === 1
              ? ''
              : 's'}
          {:else}
            {seasonKey} honors locked in
          {/if}
        </strong>
        <span class="hs-ar-hero-meta">
          {winnerSlides.length} major award{winnerSlides.length === 1 ? '' : 's'}
          · {allStarCount} All-Star{allStarCount === 1 ? '' : 's'}
          · {allLeagueCount} All-League selection{allLeagueCount === 1 ? '' : 's'}
          {#if championMeta !== null}
            · {championMeta.name} won the title
          {/if}
        </span>
      </div>
      {#if hasUserHardware}
        <span class="hs-ar-hero-tag">{userTeam.abbreviation}</span>
      {/if}
    </div>

    {#if userHardware.rows.length > 0}
      <section class="hs-ar-section hs-ar-user-section" aria-label="Your hardware">
        <div class="hs-ar-section-head">
          <h3>Your hardware</h3>
          <span>
            {userHardware.awardCount} award{userHardware.awardCount === 1 ? '' : 's'} ·
            {userHardware.teamSpotCount} team spot{userHardware.teamSpotCount === 1 ? '' : 's'}
          </span>
        </div>
        <ul class="hs-ar-user-list">
          {#each userHardware.rows as row (row.key)}
            <li>
              <strong>{row.displayName}</strong>
              <span class="hs-ar-user-labels">
                {#each row.labels as label (label)}
                  <span class="hs-ar-chip">{label}</span>
                {/each}
              </span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if winnerSlides.length > 0}
      <section class="hs-ar-section" aria-label="Award winners">
        <div class="hs-ar-section-head">
          <h3>Award winners</h3>
          <span>{winnerSlides.length} honor{winnerSlides.length === 1 ? '' : 's'}</span>
        </div>
        <ul class="hs-ar-winner-grid">
          {#each winnerSlides as slide (slide.id)}
            {@const meta = teamMetaFromMap(teamById, slide.award.teamId, slide.award.teamName)}
            <li
              class="hs-ar-winner"
              data-user={slide.isUserTeam ? 'true' : undefined}
              data-gold={slide.isFinalsMvp ? 'true' : undefined}
              style={`--row-primary:${meta.colors.primary};--row-secondary:${meta.colors.secondary};`}
            >
              <span class="hs-ar-winner-logo">
                <TeamLogo team={meta.identity} {seasonKey} size="xs" />
              </span>
              <span class="hs-ar-winner-copy">
                <span class="hs-ar-winner-award">
                  {#if slide.isFinalsMvp}
                    <Trophy size={11} aria-hidden="true" />
                  {:else}
                    <Crown size={11} aria-hidden="true" />
                  {/if}
                  {slide.award.title}
                </span>
                <strong>{slide.award.displayName ?? '—'}</strong>
                <span class="hs-ar-winner-meta" title={compactStatLine(slide.award.statLine, 6)}>
                  {meta.abbr} · {compactStatLine(slide.award.statLine)}
                </span>
              </span>
              {#if slide.isUserTeam}
                <span class="hs-ar-winner-tag">Your team</span>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if hasHonorTeams}
      <section class="hs-ar-section hs-ar-teams" aria-label="All-Star and All-League teams">
        {#if allStarsSlide !== null && allStarsSlide.conferences.length > 0}
          <HotSeatAwardTeams
            allStars={allStarsSlide.conferences}
            showAllLeague={false}
            {teamById}
            userTeamId={run.userTeamId}
            {seasonKey}
            regularFinal={view.regularFinal}
            allStarsFinal={allStarsSlide.allStarsFinal}
            compact
          />
        {/if}
        {#if honorSlide !== null && honorSlide.teams.length > 0}
          <HotSeatAwardTeams
            showAllStars={false}
            allLeagueTeams={honorSlide.teams}
            {teamById}
            userTeamId={run.userTeamId}
            {seasonKey}
            regularFinal={view.regularFinal}
            allStarsFinal={view.allStarsFinal}
            compact
          />
        {/if}
      </section>
    {/if}

    {#if !hasAnyHonors}
      <p class="hs-ar-empty">No awards or honor teams were recorded for the {seasonKey} season.</p>
    {/if}
  </div>

  {#snippet footer()}
    <div class="hs-ar-actions">
      <Button size="sm" tone="ghost" onclick={onreplay}>
        <RotateCcw size={14} aria-hidden="true" />
        Replay ceremony
      </Button>
      <div class="hs-ar-actions-end">
        <Button size="sm" tone="secondary" onclick={() => onOpenChange(false)}>Close</Button>
        <Button size="sm" tone="primary" onclick={() => onOpenChange(false)}>
          {isArchive ? 'Done' : 'Enter playoffs'}
          <ArrowRight size={14} aria-hidden="true" />
        </Button>
      </div>
    </div>
  {/snippet}
</DialogShell>

<style>
  :global(.ui-dialog-center.hs-awards-recap-dialog) {
    --ui-dialog-pad-top: 1.15rem;
    --ui-dialog-pad-inline-start: max(1.25rem, env(safe-area-inset-left));
    --ui-dialog-pad-inline-end: max(1.25rem, env(safe-area-inset-right));
    --ui-dialog-pad-bottom: max(1.15rem, env(safe-area-inset-bottom));
    --ui-dialog-footer-pad-block: 0.7rem;
    --ui-dialog-footer-pad-inline: 1.25rem;
    --ui-dialog-footer-bg: #0b0e14;
    --ui-dialog-footer-line: var(--hs-line-soft);
    --ui-dialog-footer-gap: 0.5rem;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    gap: 0.85rem;
    max-height: 90dvh;
    overflow: hidden;
    border-color: color-mix(in oklab, var(--hs-gold) 42%, var(--hs-line-strong));
    background: linear-gradient(170deg, #13161f 0%, #090b10 100%);
    box-shadow: 0 34px 88px -24px rgb(0 0 0 / 0.96);
  }

  .hs-ar-heading {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }

  .hs-ar-kicker {
    margin: 0;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hs-ar-title {
    display: block;
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.7rem, 4vw, 2.35rem);
    font-weight: 800;
    line-height: 0.95;
    letter-spacing: -0.01em;
    text-transform: uppercase;
  }

  .hs-ar-scroll {
    display: grid;
    gap: 0.9rem;
    min-height: 0;
    padding-right: 0.2rem;
    overflow-y: auto;
    scrollbar-width: thin;
  }

  .hs-ar-hero {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.85rem;
    min-width: 0;
    padding: 0.85rem 0.95rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 58%, var(--hs-line));
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        80% 130% at 100% 0%,
        color-mix(in oklab, var(--hero-primary, #e6b34b) 38%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(150deg, #211b11 0%, #101218 62%, #0b0d12 100%);
  }

  .hs-ar-hero-crest {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 3.3rem;
    height: 3.3rem;
    border: 1px solid rgb(247 217 137 / 0.42);
    border-radius: 999px;
    background: rgb(8 10 15 / 0.6);
    color: var(--hs-gold-bright);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.2);
  }

  .hs-ar-hero-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }

  .hs-ar-hero-kicker {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-ar-hero-title {
    overflow: hidden;
    color: #fff8e7;
    font-family: var(--hs-font-display);
    font-size: clamp(1.35rem, 3.2vw, 1.85rem);
    font-weight: 800;
    line-height: 0.98;
    letter-spacing: 0.01em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-ar-hero-meta {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    line-height: 1.4;
  }

  .hs-ar-hero-tag {
    display: inline-flex;
    flex: none;
    align-items: center;
    margin-left: auto;
    padding: 0.2rem 0.5rem;
    border-radius: 0.2rem;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.698rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .hs-ar-section {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
  }

  .hs-ar-section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
  }

  .hs-ar-section-head h3 {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .hs-ar-section-head span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 600;
  }

  .hs-ar-user-section {
    padding: 0.7rem 0.8rem;
    border: 1px solid color-mix(in oklab, var(--hs-select) 42%, var(--hs-line-soft));
    border-radius: var(--hs-radius);
    background: color-mix(in oklab, var(--hs-select) 7%, rgb(8 10 14 / 0.45));
  }

  .hs-ar-user-list {
    display: grid;
    gap: 0.35rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-ar-user-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.55rem;
    min-width: 0;
  }

  .hs-ar-user-list strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.98rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }

  .hs-ar-user-labels {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    min-width: 0;
  }

  .hs-ar-chip {
    display: inline-flex;
    align-items: center;
    padding: 0.12rem 0.4rem;
    border: 1px solid color-mix(in oklab, var(--hs-gold) 36%, var(--hs-line-soft));
    border-radius: 0.2rem;
    background: color-mix(in oklab, var(--hs-gold) 9%, rgb(8 10 14 / 0.4));
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-ar-winner-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-ar-winner {
    display: grid;
    grid-template-columns: 1.9rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.5rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 3px solid transparent;
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.45);
  }

  .hs-ar-winner[data-gold='true'] {
    border-color: color-mix(in oklab, var(--hs-gold) 32%, var(--hs-line-soft));
    border-left-color: var(--hs-gold);
    background: color-mix(in oklab, var(--hs-gold) 8%, rgb(8 10 14 / 0.55));
  }

  .hs-ar-winner[data-user='true'] {
    border-color: color-mix(in oklab, var(--row-primary, var(--hs-select)) 66%, #fff);
    border-left-color: var(--row-primary, var(--hs-select));
    background:
      linear-gradient(
        90deg,
        color-mix(in oklab, var(--row-primary, var(--hs-select)) 34%, transparent) 0%,
        color-mix(in oklab, var(--row-secondary, var(--hs-select)) 12%, transparent) 100%
      ),
      rgb(10 13 19 / 0.82);
  }

  .hs-ar-winner-logo {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.8rem;
    height: 1.8rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.06);
  }

  .hs-ar-winner-copy {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }

  .hs-ar-winner-award {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    overflow: hidden;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-ar-winner-copy strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.02rem;
    font-weight: 800;
    line-height: 1.02;
    letter-spacing: 0.01em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .hs-ar-winner-meta {
    overflow: hidden;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-ar-winner-tag {
    display: inline-flex;
    flex: none;
    align-items: center;
    padding: 0.16rem 0.4rem;
    border-radius: 0.2rem;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.6rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .hs-ar-teams {
    gap: 0.85rem;
  }

  .hs-ar-empty {
    margin: 0;
    padding: 0.85rem;
    border: 1px dashed var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    color: var(--hs-muted);
    font-size: 0.78rem;
    text-align: center;
  }

  .hs-ar-actions {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-width: 0;
  }

  .hs-ar-actions-end {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-left: auto;
  }

  @media (max-width: 640px) {
    :global(.ui-dialog-center.hs-awards-recap-dialog) {
      --ui-dialog-pad-top: 0.9rem;
      --ui-dialog-pad-inline-start: max(0.8rem, env(safe-area-inset-left));
      --ui-dialog-pad-inline-end: max(0.8rem, env(safe-area-inset-right));
      --ui-dialog-pad-bottom: max(0.9rem, env(safe-area-inset-bottom));
      --ui-dialog-footer-pad-inline: 0.8rem;
      max-height: 94dvh;
    }

    .hs-ar-winner-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-ar-hero {
      gap: 0.65rem;
      padding: 0.7rem 0.75rem;
    }

    .hs-ar-hero-crest {
      width: 2.75rem;
      height: 2.75rem;
    }

    .hs-ar-hero-tag {
      display: none;
    }
  }
</style>
