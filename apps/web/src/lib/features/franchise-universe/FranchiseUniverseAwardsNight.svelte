<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import './styles/awards-night.css';
  import { Crown, Sparkles, Star, Trophy } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import CelebrationConfetti from '#lib/components/screens/CelebrationConfetti.svelte';
  import CelebrationSparks from '#lib/components/screens/CelebrationSparks.svelte';
  import CeremonyControls from '#lib/components/screens/CeremonyControls.svelte';
  import FranchiseUniverseAwardTeams from './FranchiseUniverseAwardTeams.svelte';
  import FranchiseUniverseAwardsRecapDialog from './FranchiseUniverseAwardsRecapDialog.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { useCeremonyDeck } from '#lib/ui/ceremony.svelte.js';
  import {
    archiveToAwardsView,
    awardsNightAutoOpenReady,
    awardsNightSlideHoldMs,
    buildAwardsNightSlides,
    markAwardsNightSeen,
    parseStatChips,
    resolveUniverseAwardsView,
    shouldAutoOpenAwardsNight,
    teamLookupOf,
    type AwardsNightSlide,
    type UniverseAwardsView,
  } from './universe-awards.js';
  import { universeAwardsNightReplay } from './universe-awards-night.svelte.js';
  import { appearanceByPlayerIdOf, teamColorsOf, userTeamOf } from './universe-presentation.js';
  import { identityForTeam, teamMetaFromMap } from './universe-presentation-teams.js';
  import { AWARD_CONFETTI, BURST_SPARKS, ENVELOPE_SPARKS, HIGHLIGHT_CONFETTI, RISING_EMBERS } from './universe-awards-night-fx.js';

  let { run }: { run: UniverseState } = $props();

  interface ActivePresentation {
    readonly seasonKey: string;
    readonly view: UniverseAwardsView;
    readonly hasChampion: boolean;
    readonly championTeamId: string | null;
    readonly isReplay: boolean;
    readonly isArchive: boolean;
    readonly slides: readonly AwardsNightSlide[];
  }

  let open = $state(false);
  let recapOpen = $state(false);
  let presentation = $state.raw<ActivePresentation | null>(null);

  // Non-reactive guards avoid re-triggering auto-open or replay loops inside $effect.
  let handledAutoKeys = new Set<string>();
  let handledReplayNonce = 0;

  const teamById = $derived(teamLookupOf(run));
  const appearanceByPlayerId = $derived(appearanceByPlayerIdOf(run));
  const userTeam = $derived(userTeamOf(run));
  const deck = useCeremonyDeck({
    steps: () => presentation?.slides.map((slide) => ({ id: slide.id, label: slide.label, holdMs: awardsNightSlideHoldMs(slide) })) ?? [],
    autoPlay: false,
    onFinish: finishCeremony,
  });
  const currentSlide = $derived(presentation !== null ? (presentation.slides[deck.index] ?? presentation.slides[0] ?? null) : null);
  const isCelebration = $derived(currentSlide?.kind === 'winner' && (currentSlide.isUserTeam || currentSlide.isFinalsMvp));
  const fireworks = $derived(
    BURST_SPARKS.map((spark) => ({
      sx: spark.dx,
      sy: spark.dy,
      rot: spark.rotate,
      delay: spark.delay,
      dur: `${String(spark.duration)}ms`,
      tone: spark.tone,
      shape: spark.shape,
    })),
  );
  const confettiPieces = $derived([
    ...AWARD_CONFETTI.map((piece) => ({
      x: `${String(piece.x)}%`,
      delay: `${String(piece.delay)}ms`,
      dur: `${String(piece.duration)}ms`,
      rot: `${String(piece.rotate)}deg`,
      drift: `${String(piece.drift)}px`,
      tone: piece.tone,
      shape: piece.shape,
    })),
    ...(isCelebration
      ? HIGHLIGHT_CONFETTI.map((piece) => ({
          x: `${String(piece.x)}%`,
          delay: `${String(piece.delay)}ms`,
          dur: `${String(piece.duration)}ms`,
          rot: `${String(piece.rotate)}deg`,
          drift: `${String(piece.drift)}px`,
          tone: piece.tone,
          shape: piece.shape,
        }))
      : []),
  ]);

  const stageTeamColors = $derived.by(() => {
    if (currentSlide?.kind === 'winner') {
      return teamColorsOf(currentSlide.award.teamId);
    }
    return teamColorsOf(run.userTeamId);
  });

  function startPresentation(input: {
    readonly seasonKey: string;
    readonly view: UniverseAwardsView;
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
    presentation = { ...input, slides };
    recapOpen = false;
    open = true;
    deck.start({ autoPlay: true });
  }

  // Auto-open once per (runId, seasonKey) right when regular season finishes and playoffs begin with 0 games played.
  $effect(() => {
    if (open || recapOpen) return;
    const autoKey = `${run.runId}:${run.seasonKey}`;
    if (handledAutoKeys.has(autoKey)) return;
    if (!awardsNightAutoOpenReady(run)) return;
    const liveView = resolveUniverseAwardsView(run);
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

  // Listen for manual "Replay Awards Night" triggers from FranchiseUniverseAwards.
  $effect(() => {
    const req = universeAwardsNightReplay.request;
    if (req === null || req.nonce === handledReplayNonce) return;
    if (req.runId !== run.runId) return;
    handledReplayNonce = req.nonce;
    universeAwardsNightReplay.clear(req.nonce);

    if (req.seasonKey === run.seasonKey) {
      const liveView = resolveUniverseAwardsView(run);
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
    recapOpen = true;
  }

  function closePresentation(): void {
    if (presentation !== null && !presentation.isArchive) {
      markAwardsNightSeen(run.runId, presentation.seasonKey);
    }
    open = false;
    recapOpen = false;
    deck.reset();
  }

  function closeRecap(): void {
    if (presentation !== null && !presentation.isArchive) {
      markAwardsNightSeen(run.runId, presentation.seasonKey);
    }
    recapOpen = false;
    open = false;
    deck.reset();
  }

  function replayFromRecap(): void {
    if (presentation === null) return;
    recapOpen = false;
    open = true;
    deck.replay();
  }

  function handleOpenChange(next: boolean): void {
    if (!next) closePresentation();
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (!open || recapOpen) return;
    deck.handleKeydown(event);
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
  closeLabel="Dismiss Awards Night"
  showClose={false}
>
  {#snippet header()}
    {#if presentation !== null}
      <div class="flex flex-wrap items-center gap-2 pb-1">
        <span class="hs-gold-seal hs-ceremony-brand inline-flex items-center gap-1 rounded-[0.2rem] px-2 py-0.5 text-xs font-bold">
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
    {/if}
  {/snippet}

  {#snippet footer()}
    {#if presentation !== null && currentSlide !== null}
      <div class="hs-ceremony-controls">
        <CeremonyControls {deck} progressLabel="Awards Night progress" finishLabel="View recap" skipLabel="Skip to recap" />
      </div>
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
          <CelebrationSparks sparks={fireworks} />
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
                    <TeamLogo team={identityForTeam(run.userTeamId, userTeam)} seasonKey={currentSlide.seasonKey} size="md" eager />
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
            <p class="hs-ceremony-kicker m-0 font-mono text-xs font-semibold text-[var(--hs-gold-bright)]">
              {currentSlide.seasonKey}
              {currentSlide.isArchive ? 'Season Archive' : 'Regular Season Complete'}
            </p>
            <h2 class="hs-ceremony-hero-title m-0 font-display font-extrabold uppercase text-[var(--hs-ink)]">
              {currentSlide.isArchive ? 'Awards Night Recap' : 'The Envelopes Are Sealed'}
            </h2>
            <span class="hs-ceremony-rule" aria-hidden="true"></span>
            <p class="hs-ceremony-lead m-0 max-w-128 text-sm leading-relaxed text-[var(--hs-muted)]">
              {#if currentSlide.winnerCount > 0}
                Presenting {currentSlide.winnerCount} locked league honor{currentSlide.winnerCount === 1 ? '' : 's'}
                {#if currentSlide.userHighlightCount > 0}
                  — including {currentSlide.userHighlightCount} highlight{currentSlide.userHighlightCount === 1 ? '' : 's'} from {userTeam.displayName}.
                {:else}
                  ahead of the postseason tipoff.
                {/if}
              {:else}
                Review the official selections for the {currentSlide.seasonKey} season.
              {/if}
            </p>
          </div>
        {:else if currentSlide.kind === 'winner'}
          {@const meta = teamMetaFromMap(teamById, currentSlide.award.teamId, currentSlide.award.teamName)}
          {@const chips = parseStatChips(currentSlide.award.statLine, 5)}
          <div class="hs-ceremony-winner">
            <div class="hs-ceremony-backdrop" aria-hidden="true">
              <span class="hs-ceremony-watermark font-display font-extrabold">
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

              <div class="hs-ceremony-team flex items-center gap-2 text-sm font-semibold text-[#e2e5ec]">
                <TeamLogo team={meta.identity} seasonKey={presentation.seasonKey} size="sm" eager />
                <span>{meta.name}</span>
              </div>

              <h2 class="hs-ceremony-winner-name m-0 font-display font-extrabold uppercase text-[var(--hs-ink)]">
                {currentSlide.award.displayName ?? '—'}
              </h2>

              {#if chips.length > 0}
                <div class="hs-ceremony-chips mt-1 flex flex-wrap gap-2">
                  {#each chips as chip, ci (ci)}
                    <span class="hs-ceremony-chip" data-gold={currentSlide.isFinalsMvp ? 'true' : undefined} style={`--chip-i:${ci};`}>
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
                appearance={currentSlide.award.playerId ? appearanceByPlayerId.get(currentSlide.award.playerId) : undefined}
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
            <FranchiseUniverseAwardTeams
              allStars={currentSlide.conferences}
              showAllLeague={false}
              {appearanceByPlayerId}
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
            <FranchiseUniverseAwardTeams
              showAllStars={false}
              allLeagueTeams={currentSlide.teams}
              {appearanceByPlayerId}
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
            <p class="hs-ceremony-kicker m-0 font-mono text-xs font-semibold text-[var(--hs-gold-bright)]">
              {currentSlide.seasonKey}
            </p>
            <h2 class="hs-ceremony-hero-title m-0 font-display font-extrabold uppercase text-[var(--hs-ink)]">
              {currentSlide.isArchive ? 'Ceremony complete' : 'Playoffs tip off now'}
            </h2>
            <span class="hs-ceremony-rule" aria-hidden="true"></span>
            <p class="hs-ceremony-lead m-0 max-w-120 text-sm leading-relaxed text-[var(--hs-muted)]">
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
          <CelebrationConfetti pieces={confettiPieces} rich={isCelebration} />
        {/if}
      </div>
    {/key}
  {/if}
</DialogShell>

{#if presentation !== null}
  <FranchiseUniverseAwardsRecapDialog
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
