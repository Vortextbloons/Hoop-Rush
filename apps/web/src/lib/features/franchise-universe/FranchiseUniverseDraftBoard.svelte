<script lang="ts">
  import { untrack } from 'svelte';
  import './styles/draft-board.css';
  import type { UniverseDraftBoardView, UniverseScoutReport, UniverseState } from '@hoop-rush/data-contracts';
  import { BellRing, Check, Eye, Sparkles, Sun } from '@lucide/svelte';
  import { flip } from 'svelte/animate';
  import DraftTradeBuilder from './draft/DraftTradeBuilder.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import RatingRing from '#lib/components/basketball/RatingRing.svelte';
  import DraftProspectRow from '#lib/components/basketball/draft/DraftProspectRow.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import CardGrid from '#lib/components/ui/CardGrid.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Tabs from '#lib/components/ui/Tabs.svelte';
  import { useUniverseController } from './universe-context.js';
  import { userTeamOf } from './universe-presentation.js';
  import { gradeToneOf, pairedRoleLabelOf, upsideLabelOf } from './universe-presentation-teams.ts';
  import {
    draftSlotForPick,
    filterDraftProspects,
    formatCombineValue,
    formatHeightInches,
    formatWeightLbs,
    appearanceForPick,
    contextualScoutLinesOf,
    portraitIdForEntry,
    portraitIdForPick,
    scoreLabel,
    scoutingLabel,
    selectDraftProspect,
    summerInvitesRemainingOf,
    summerLineByProspectIdOf,
    teamAbbrOf,
    udfaSignedCountOf,
    undraftedEntriesOf,
    userPickCountOf,
    userTwoWayCountOf,
    type PositionFilter,
  } from './universe-draft-presenter.ts';
  import { prospectTraitLabel } from './universe-flavor.js';
  import { flipDurationMs } from './universe-motion.js';
  import {
    boundedString,
    isRecord,
    pickEnum,
    readViewPrefs,
    rememberScroll,
    scrollTopOf,
    stringIdOf,
    viewPrefKey,
    writeViewPrefs,
  } from './universe-view-prefs.js';

  const flipDuration = flipDurationMs();

  let {
    run,
    draftBoard,
    initialView = 'board',
    onViewChange = null,
  }: {
    run: UniverseState;
    draftBoard: UniverseDraftBoardView;
    initialView?: 'board' | 'trades';
    onViewChange?: ((view: 'board' | 'trades') => void) | null;
  } = $props();

  const controller = useUniverseController();

  type DraftBoardView = 'board' | 'trades';

  const VIEW_OPTIONS: readonly { readonly value: DraftBoardView; readonly label: string }[] = [
    { value: 'board', label: 'Prospect board' },
    { value: 'trades', label: 'Trade for picks' },
  ];

  const DRAFT_BOARD_POSITIONS: readonly PositionFilter[] = ['ALL', 'PG', 'SG', 'SF', 'PF', 'C'];
  const draftBoardPrefsKey = untrack(() => viewPrefKey('draft-board', `${run.runId}:${String(draftBoard.draftYear)}`));
  const draftBoardPrefs = readViewPrefs(
    draftBoardPrefsKey,
    { search: '', position: 'ALL' as PositionFilter, selectedProspectId: null as string | null, scrollTop: 0 },
    (raw) => {
      if (!isRecord(raw)) return null;
      return {
        search: boundedString(raw.search),
        position: pickEnum(raw.position, DRAFT_BOARD_POSITIONS, 'ALL'),
        selectedProspectId: stringIdOf(raw.selectedProspectId),
        scrollTop: scrollTopOf(raw.scrollTop) ?? 0,
      };
    },
  );

  let view = $state<DraftBoardView>(untrack(() => initialView));
  let draftSearch = $state(draftBoardPrefs.search);
  let draftPosFilter = $state<PositionFilter>(draftBoardPrefs.position);
  let selectedProspectId = $state<string | null>(draftBoardPrefs.selectedProspectId);

  function writeDraftBoardPrefs(): void {
    writeViewPrefs(draftBoardPrefsKey, {
      search: draftSearch,
      position: draftPosFilter,
      selectedProspectId,
      scrollTop: draftBoardPrefs.scrollTop,
    });
  }

  function setDraftView(next: DraftBoardView): void {
    view = next;
    onViewChange?.(next);
  }

  $effect(writeDraftBoardPrefs);
  function saveScroll(top: number) {
    draftBoardPrefs.scrollTop = top;
    writeDraftBoardPrefs();
  }

  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const userTeam = $derived(userTeamOf(run));
  const filteredProspects = $derived(filterDraftProspects(draftBoard.entries, draftSearch, draftPosFilter));

  const selectedProspect = $derived(selectDraftProspect(draftBoard.entries, selectedProspectId, filteredProspects));

  // The presenter falls back when the stored pick was drafted/simmed away;
  // adopt that fallback so the active row, detail card, and saved preference
  // agree instead of resurrecting a stale id on every mount. Converges in
  // one step because the guard makes the second run a no-op.
  $effect(() => {
    const fallbackId = selectedProspect?.scouted.prospectId;
    if (fallbackId !== undefined && fallbackId !== selectedProspectId) {
      selectedProspectId = fallbackId;
    }
  });

  // Restore the saved scroll position after the mounted list has laid out
  // (first frame), not synchronously inside the mount attachment.
  function prospectListScroll(node: HTMLElement) {
    let restore: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      restore = rememberScroll(draftBoardPrefs.scrollTop, saveScroll)(node);
    });
    return () => {
      cancelAnimationFrame(frame);
      restore?.();
    };
  }

  const workoutIds = $derived(new Set(run.draft?.workoutProspectIds ?? []));
  const currentSlot = $derived(draftSlotForPick(draftBoard, draftBoard.currentPickNumber));
  const currentTeam = $derived.by(() => {
    if (currentSlot === null) return null;
    return teamById.get(currentSlot.teamId) ?? null;
  });
  const nextUserSlot = $derived(draftSlotForPick(draftBoard, draftBoard.nextUserPickNumber));
  const userPickCount = $derived(userPickCountOf(draftBoard, run.userTeamId));

  const filterOptions: readonly { readonly value: PositionFilter; readonly label: string }[] = [
    { value: 'ALL', label: 'All' },
    { value: 'PG', label: 'PG' },
    { value: 'SG', label: 'SG' },
    { value: 'SF', label: 'SF' },
    { value: 'PF', label: 'PF' },
    { value: 'C', label: 'C' },
  ];

  function dispatchScout(prospectId: string, displayName: string): void {
    void controller.dispatch({ type: 'scout-hot-seat-prospect', prospectId }, { busyLabel: `Working out ${displayName}…` });
  }

  function dispatchDraftPick(prospectId: string, displayName: string): void {
    void controller.dispatch({ type: 'make-hot-seat-draft-pick', prospectId }, { busyLabel: `Drafting ${displayName}…` });
  }

  const summerInvitesRemaining = $derived(summerInvitesRemainingOf(draftBoard));
  const udfaSignedCount = $derived(udfaSignedCountOf(draftBoard));
  const undraftedEntries = $derived(undraftedEntriesOf(draftBoard.entries));
  const summerLineByProspectId = $derived(summerLineByProspectIdOf(draftBoard));
  const userTwoWayCount = $derived(userTwoWayCountOf(run));
  const tickerPicks = $derived([...draftBoard.picks].reverse().slice(0, 24));

  function dispatchInvite(prospectId: string, displayName: string): void {
    void controller.dispatch(
      { type: 'invite-hot-seat-summer-league', prospectId },
      { busyLabel: `Inviting ${displayName} to summer league…` },
    );
  }

  function dispatchSignUdfa(prospectId: string, displayName: string, contractKind: 'standard' | 'two-way'): void {
    void controller.dispatch(
      { type: 'sign-hot-seat-udfa', prospectId, contractKind },
      { busyLabel: `Signing UDFA ${displayName}${contractKind === 'two-way' ? ' to a two-way deal' : ''}…` },
    );
  }

  function combineConfidenceLabel(confidence: UniverseScoutReport['combineConfidence'] | undefined): string {
    if (confidence === undefined) return 'Not scouted yet';
    if (confidence === 'verified') return 'Combine verified';
    if (confidence === 'reported') return 'Combine reported';
    if (confidence === 'partial') return 'Combine partial';
    return 'No combine yet';
  }

  function bodyTypeLabelOf(bodyType: string | undefined): string {
    if (bodyType === undefined) return '—';
    return bodyType.charAt(0).toUpperCase() + bodyType.slice(1);
  }

  function scoreTone(score: number | null): 'good' | 'mid' | 'low' | 'unknown' {
    if (score === null) return 'unknown';
    if (score >= 70) return 'good';
    if (score >= 45) return 'mid';
    return 'low';
  }

  function meterToneOf(score: number | null): 'positive' | 'warning' | 'negative' | 'muted' {
    const tone = scoreTone(score);
    return tone === 'good' ? 'positive' : tone === 'mid' ? 'warning' : tone === 'low' ? 'negative' : 'muted';
  }
</script>

<section class="hs-draft-board" aria-label="Draft board">
  {#if draftBoard.completed}
    <div class="hs-draft-complete">
      <div class="hs-draft-complete-head">
        <div>
          <p class="hs-draft-complete-kicker m-0 text-[var(--hs-muted)] hs-type-label font-bold uppercase">Draft complete</p>
          <h3 class="hs-draft-complete-title">{draftBoard.draftYear} class is in the books</h3>
          <p class="hs-draft-complete-copy text-[var(--hs-muted)] hs-type-label">
            {draftBoard.picks.length} picks made
            {#if userPickCount > 0}
              · {userTeam.displayName} added {userPickCount} prospect{userPickCount === 1 ? '' : 's'}
            {/if}
          </p>
        </div>
      </div>

      <CardGrid columns={2} mobile={1} gap="sm">
        {#each draftBoard.picks as pick (pick.pickNumber)}
          {@const isUser = pick.teamId === run.userTeamId}
          <DraftProspectRow title={pick.prospectName} active={isUser} aria-label={`Pick ${String(pick.pickNumber)}: ${pick.prospectName}`}>
            {#snippet leading()}
              <span class="flex items-center gap-2">
                <span class="text-[var(--hs-dim)] font-mono hs-type-micro font-bold text-center">#{pick.pickNumber}</span>
                <span class="ui-draft-avatar" data-size="sm">
                  <PlayerPortrait
                    playerId={portraitIdForPick(pick)}
                    appearance={appearanceForPick(draftBoard.entries, pick)}
                    displayName={pick.prospectName}
                    variant="circle"
                  />
                </span>
              </span>
            {/snippet}
            {#snippet meta()}{pick.primaryPosition} · {pick.scoutedOverall} OVR{/snippet}
            {#snippet trailing()}
              <span class="text-[var(--hs-muted)] font-mono hs-type-micro font-bold">{teamAbbrOf(teamById, pick.teamId)}</span>
            {/snippet}
          </DraftProspectRow>
        {/each}
      </CardGrid>

      {#if undraftedEntries.length > 0}
        <div class="hs-udfa-deck">
          <div class="hs-udfa-head">
            <div class="min-w-0">
              <p class="hs-draft-panel-kicker">Vegas leftover &amp; free agency</p>
              <h3 class="hs-udfa-title">Undrafted pool</h3>
              <p class="hs-udfa-sub text-[var(--hs-muted)] hs-type-label">
                Invite prospects to summer league to see them against pros, then sign up to 3 UDFAs — standard veteran-minimum deals or
                two-way slots ({udfaSignedCount}/3 signed ·
                {userTwoWayCount}/2 two-way slots used · {summerInvitesRemaining} invites left).
              </p>
            </div>
          </div>
          <CardGrid columns={2} mobile={1} gap="sm">
            {#each undraftedEntries as entry (entry.scouted.prospectId)}
              {@const s = entry.scouted}
              {@const line = summerLineByProspectId.get(s.prospectId)}
              <div class="hs-udfa-row" data-signed={entry.udfaSigned ? 'true' : undefined}>
                <span class="hs-udfa-avatar">
                  <PlayerPortrait
                    playerId={portraitIdForEntry(entry)}
                    appearance={entry.appearance}
                    displayName={s.displayName}
                    variant="circle"
                  />
                </span>
                <span class="hs-udfa-copy grid min-w-0 text-[var(--hs-muted)] hs-type-micro">
                  <strong>{s.displayName}</strong>
                  <span>
                    {s.primaryPosition} · {s.age} · {entry.report?.originLabel ?? pairedRoleLabelOf(s)}
                  </span>
                  <span>
                    Work ethic {scoreLabel(entry.report?.workEthicScore)} ·
                    {entry.report?.injuryHistoryNote ?? 'Medicals pending'}
                  </span>
                  {#if line !== undefined}
                    <span class="hs-udfa-line" data-standout={line.standout ? 'true' : undefined}>
                      Vegas: {line.pointsPerGame} pts · {line.reboundsPerGame} reb · {line.assistsPerGame}
                      ast
                      {#if line.standout}
                        · standout
                      {/if}
                    </span>
                  {/if}
                </span>
                <span class="hs-udfa-actions">
                  {#if !entry.summerLeagueInvited}
                    <Button
                      size="sm"
                      tone="ghost"
                      disabled={controller.busy || summerInvitesRemaining === 0}
                      onclick={() => dispatchInvite(s.prospectId, s.displayName)}
                    >
                      <Sun size={13} aria-hidden="true" /> Invite
                    </Button>
                  {/if}
                  {#if entry.udfaSigned}
                    <span class="ui-draft-badge" data-tone="good" data-size="sm">Signed</span>
                  {:else}
                    <Button
                      size="sm"
                      tone="secondary"
                      disabled={controller.busy || udfaSignedCount >= 3}
                      title="Standard veteran-minimum deal at this season's applicable minimum"
                      onclick={() => dispatchSignUdfa(s.prospectId, s.displayName, 'standard')}
                    >
                      Sign UDFA
                    </Button>
                    <Button
                      size="sm"
                      tone="ghost"
                      disabled={controller.busy || udfaSignedCount >= 3 || userTwoWayCount >= 2}
                      title={userTwoWayCount >= 2
                        ? 'Both two-way slots are taken'
                        : 'Two-way deal — outside the 15-man standard roster, 50-game limit'}
                      onclick={() => dispatchSignUdfa(s.prospectId, s.displayName, 'two-way')}
                    >
                      Two-way
                    </Button>
                  {/if}
                </span>
              </div>
            {/each}
          </CardGrid>
        </div>
      {/if}
    </div>
  {:else}
    <div class="hs-draft-viewbar">
      <Tabs label="Draft board view" value={view} options={VIEW_OPTIONS} onchange={setDraftView} variant="pill" idPrefix="hs-draft-view" />
      <span class="hs-draft-viewbar-note text-[var(--hs-muted)] hs-type-label">
        {#if view === 'trades'}
          Target any live or future pick, filter by position, and price the package live.
        {:else}
          {draftBoard.order.length - draftBoard.picks.length} picks still to make
        {/if}
      </span>
    </div>

    {#if view === 'trades'}
      <div role="tabpanel" id="hs-draft-view-panel-trades" aria-labelledby="hs-draft-view-tab-trades">
        <DraftTradeBuilder {run} {draftBoard} />
      </div>
    {:else}
      <div role="tabpanel" id="hs-draft-view-panel-board" aria-labelledby="hs-draft-view-tab-board">
        <div class="hs-draft-status" data-clock={draftBoard.onClock ? 'user' : 'league'}>
          <div class="hs-draft-status-main">
            <span
              class="hs-draft-status-icon inline-grid flex-none place-items-center rounded-full text-[var(--hs-muted)]"
              aria-hidden="true"
            >
              <BellRing size={17} />
            </span>
            <div class="min-w-0">
              {#if draftBoard.onClock}
                <p class="hs-draft-status-kicker">Your pick · Round {currentSlot?.round ?? 1}</p>
                <p class="hs-draft-status-title text-[var(--hs-ink)] font-display font-extrabold leading-none uppercase truncate">
                  You&rsquo;re on the clock at Pick #{draftBoard.currentPickNumber}
                </p>
              {:else if currentTeam !== null}
                <p class="hs-draft-status-kicker">
                  {draftBoard.picks.length === 0 ? 'Draft opens' : 'Next up'} · Round
                  {currentSlot?.round ?? 1}
                </p>
                <p class="hs-draft-status-title text-[var(--hs-ink)] font-display font-extrabold leading-none uppercase truncate">
                  Pick #{draftBoard.currentPickNumber} · {currentTeam.displayName}
                </p>
              {:else}
                <p class="hs-draft-status-kicker">Draft board</p>
                <p class="hs-draft-status-title text-[var(--hs-ink)] font-display font-extrabold leading-none uppercase truncate">
                  Prospects are on the board
                </p>
              {/if}
            </div>
          </div>
          <div class="hs-draft-status-side">
            {#if !draftBoard.onClock && nextUserSlot !== null}
              <span
                class="hs-draft-status-next inline-flex items-center rounded-full text-[var(--hs-muted)] hs-type-label font-semibold whitespace-nowrap"
              >
                <strong>Your next pick</strong>
                #{nextUserSlot.pickNumber} · Round {nextUserSlot.round}
              </span>
            {/if}
            <span
              class="hs-draft-workouts"
              aria-label={`Workouts: ${draftBoard.workoutsUsed} used, ${draftBoard.workoutsRemaining} remaining`}
            >
              <span class="hs-draft-workouts-label">Workouts</span>
              <span class="hs-draft-workout-pips" aria-hidden="true">
                {#each [0, 1, 2] as slot (slot)}
                  <i data-used={slot < draftBoard.workoutsUsed ? 'true' : undefined}></i>
                {/each}
              </span>
              <strong>{draftBoard.workoutsRemaining} left</strong>
            </span>
          </div>
        </div>

        <div class="hs-draft-board-grid">
          <div class="hs-draft-pool">
            <div class="hs-draft-pool-head">
              <div class="min-w-0">
                <h3 class="hs-draft-panel-title">{draftBoard.draftYear} prospects</h3>
              </div>
              <span class="text-[var(--hs-muted)] hs-type-label">{filteredProspects.length} available</span>
            </div>

            <FilterBar
              bind:search={draftSearch}
              searchLabel="Search prospects"
              searchPlaceholder="Search prospect name…"
              options={filterOptions}
              value={draftPosFilter}
              onchange={(next) => (draftPosFilter = next)}
            />

            {#if filteredProspects.length === 0}
              <div class="hs-draft-empty">
                <p class="m-0 text-sm font-semibold text-[var(--hs-ink)]">No prospects match</p>
                <Button
                  size="sm"
                  tone="secondary"
                  onclick={() => {
                    draftSearch = '';
                    draftPosFilter = 'ALL';
                  }}
                >
                  Clear filters
                </Button>
              </div>
            {:else}
              <div class="hs-draft-prospect-list" {@attach prospectListScroll}>
                {#each filteredProspects.slice(0, 40) as entry (entry.scouted.prospectId)}
                  {@const s = entry.scouted}
                  {@const active = selectedProspect?.scouted.prospectId === s.prospectId}
                  {@const workedOut = workoutIds.has(s.prospectId)}
                  <DraftProspectRow
                    title={s.displayName}
                    {active}
                    aria-pressed={active}
                    aria-label={`${s.displayName}, ${s.primaryPosition}, overall ${String(s.scoutedOverall)}`}
                    onclick={() => (selectedProspectId = s.prospectId)}
                  >
                    {#snippet leading()}
                      <span class="ui-draft-avatar">
                        <PlayerPortrait
                          playerId={portraitIdForEntry(entry)}
                          appearance={entry.appearance}
                          displayName={s.displayName}
                          variant="circle"
                        />
                      </span>
                    {/snippet}
                    {#snippet badges()}
                      <span class="ui-draft-badge" data-tone="plain">{s.primaryPosition}</span>
                      {#if workedOut}
                        <span class="ui-draft-badge" data-tone="good" data-size="sm">Workout</span>
                      {/if}
                    {/snippet}
                    {#snippet meta()}
                      Age {s.age} · {entry.report?.archetypeDetail ?? s.compArchetype} · Floor {s.floorOverall}
                      / Mid {s.scoutedOverall} · {upsideLabelOf(
                        s,
                      )}{#if entry.report?.injuryHistoryTier === 'major-red-flag' || entry.report?.injuryHistoryTier === 'recurrent'}
                        · <span class="font-bold text-[var(--hs-bad-ink)]">
                          {entry.report.injuryHistoryTier.replace('-', ' ')}
                        </span>
                      {/if}
                    {/snippet}
                    {#snippet trailing()}
                      <span class="grid justify-items-end leading-none">
                        <strong class="font-display hs-type-title font-extrabold tabular-nums">
                          {s.scoutedOverall}
                        </strong>
                        <em class="hs-type-micro text-[var(--hs-dim)] not-italic">OVR</em>
                      </span>
                    {/snippet}
                  </DraftProspectRow>
                {/each}
              </div>
              {#if filteredProspects.length > 40}
                <p class="hs-draft-list-note">
                  Showing the top 40 of {filteredProspects.length} available prospects. Search or filter to narrow the board.
                </p>
              {/if}
            {/if}
          </div>

          <aside class="hs-draft-aside">
            {#if selectedProspect !== null}
              {@const s = selectedProspect.scouted}
              {@const workedOut = workoutIds.has(s.prospectId)}
              {@const scouting = scoutingLabel(s.scoutingLevel, workedOut)}
              {@const report = selectedProspect.report}
              {#key s.prospectId}
                <article class="hs-prospect-card hs-enter-fast">
                  <div class="hs-prospect-card-bg font-display font-extrabold leading-none" aria-hidden="true">
                    <span>{s.primaryPosition}</span>
                  </div>

                  <header class="hs-prospect-card-head">
                    <div class="hs-prospect-head-main">
                      <p class="hs-prospect-kicker">
                        {s.primaryPosition} · Age {s.age} · {scouting}
                        {#if workedOut}
                          <span class="hs-prospect-done">
                            <Check size={12} strokeWidth={3} aria-hidden="true" /> Workout complete
                          </span>
                        {/if}
                      </p>
                      <h3 class="hs-prospect-name">
                        {s.displayName}{#if selectedProspect.nickname}
                          <span class="hs-prospect-nickname">“{selectedProspect.nickname}”</span>{/if}
                      </h3>
                      <p class="hs-prospect-archetype">
                        {pairedRoleLabelOf(s)}{#if selectedProspect.hometown}
                          · {selectedProspect.hometown}{/if}
                      </p>
                      {#if selectedProspect.hypeTag}
                        <p class="hs-prospect-hype">{selectedProspect.hypeTag}</p>
                      {/if}
                    </div>

                    <dl
                      class="hs-physicals"
                      title={combineConfidenceLabel(report?.combineConfidence)}
                      aria-label={`Physicals — ${combineConfidenceLabel(report?.combineConfidence)}`}
                    >
                      <div>
                        <dt>Height</dt>
                        <dd>{formatHeightInches(selectedProspect.heightInches)}</dd>
                      </div>
                      <div>
                        <dt>Wingspan</dt>
                        <dd>{formatCombineValue(report?.wingspanInches ?? report?.combine.wingspanInches, '″')}</dd>
                      </div>
                      <div>
                        <dt>Vert</dt>
                        <dd>{formatCombineValue(report?.combine.verticalInches, '″')}</dd>
                      </div>
                      <div>
                        <dt>Weight</dt>
                        <dd>{formatWeightLbs(selectedProspect.weightLbs)}</dd>
                      </div>
                      <div>
                        <dt>Reach</dt>
                        <dd>{formatCombineValue(report?.combine.standingReachInches, '″')}</dd>
                      </div>
                      <div>
                        <dt>Lane</dt>
                        <dd>{formatCombineValue(report?.combine.laneAgilitySeconds)}</dd>
                      </div>
                      <div>
                        <dt>Build</dt>
                        <dd>{bodyTypeLabelOf(report?.bodyType)}</dd>
                      </div>
                      <div>
                        <dt>Sprint</dt>
                        <dd>{formatCombineValue(report?.combine.threeQuarterSprintSeconds)}</dd>
                      </div>
                      <div>
                        <dt>Bench</dt>
                        <dd>{formatCombineValue(report?.combine.benchPressReps)}</dd>
                      </div>
                    </dl>

                    <span class="hs-prospect-ring">
                      <RatingRing overall={s.scoutedOverall} size="lg" />
                    </span>
                  </header>

                  <div class="hs-prospect-card-body">
                    <div class="hs-prospect-card-portrait">
                      <PlayerPortrait
                        playerId={portraitIdForEntry(selectedProspect)}
                        appearance={selectedProspect.appearance}
                        displayName={s.displayName}
                        variant="cutout"
                        frame="card"
                        eager
                      />
                    </div>

                    <div class="hs-prospect-card-detail">
                      <div class="hs-prospect-range-head">
                        <span>Potential</span>
                        <strong>{upsideLabelOf(s)}</strong>
                      </div>

                      <div class="hs-prospect-skills" aria-label="Skill grades">
                        {#each [['Shooting', s.skillTiers.shooting], ['Creation', s.skillTiers.creation], ['Defense', s.skillTiers.defense], ['Rebounding', s.skillTiers.rebounding], ['Athleticism', s.skillTiers.athleticism]] as const as [label, grade] (label)}
                          <div class="hs-prospect-skill">
                            <span>{label}</span>
                            <strong style:color={gradeToneOf(grade)}>{grade}</strong>
                          </div>
                        {/each}
                      </div>

                      <p class="hs-prospect-blurb">{s.blurb}</p>
                      {#if selectedProspect.greenFlag || selectedProspect.redFlag}
                        <p class="hs-prospect-flags">
                          {#if selectedProspect.greenFlag}<span data-kind="strength">+ {selectedProspect.greenFlag}</span>{/if}
                          {#if selectedProspect.redFlag}<span data-kind="weakness">− {selectedProspect.redFlag}</span>{/if}
                        </p>
                      {/if}
                    </div>
                  </div>

                  {#if selectedProspect.scoutingBio}
                    <p class="hs-prospect-bio">{selectedProspect.scoutingBio}</p>
                  {/if}
                  {#if selectedProspect.shadesOf}
                    <p class="hs-prospect-shades">Shades of {selectedProspect.shadesOf.join(' · ')}</p>
                  {/if}

                  {#if report !== undefined}
                    {@const scoutLines = contextualScoutLinesOf(report)}
                    <section class="hs-prospect-section hs-scout-report" aria-label="Scout report">
                      <div class="hs-prospect-section-head">
                        <h4>Scout report</h4>
                      </div>
                      <p class="hs-scout-origin">{report.archetypeDetail} · {report.originLabel}</p>
                      <div class="hs-scout-reads" aria-label="Strengths and weaknesses">
                        {#each scoutLines.strengths as strength (strength)}
                          <span data-kind="strength"><i aria-hidden="true">+</i>{strength}</span>
                        {/each}
                        {#each scoutLines.weaknesses as weakness (weakness)}
                          <span data-kind="weakness"><i aria-hidden="true">−</i>{weakness}</span>
                        {/each}
                      </div>
                      {#if scoutLines.comboLine !== null}
                        <p class="hs-scout-combo">{scoutLines.comboLine}</p>
                      {/if}
                      <p class="hs-scout-swing">
                        Swing skill <strong>{report.swingSkill}</strong> — {scoutLines.swingLine}
                        {#if report.traits.length > 0}
                          <span class="hs-scout-traits">
                            {#each report.traits as trait (trait)}<span>{prospectTraitLabel(trait)}</span>{/each}
                          </span>
                        {/if}
                      </p>
                      <div class="hs-scout-meters">
                        <div class="hs-scout-meter" data-tone={scoreTone(report.workEthicScore)}>
                          <span>Work ethic</span>
                          <Meter value={report.workEthicScore ?? 0} size="md" tone={meterToneOf(report.workEthicScore)} />
                          <strong>
                            {report.workEthicTier === 'unknown'
                              ? 'Unknown'
                              : `${report.workEthicTier} · ${scoreLabel(report.workEthicScore)}`}
                          </strong>
                        </div>
                        <div class="hs-scout-meter" data-tone={scoreTone(report.characterScore)}>
                          <span>Character</span>
                          <Meter value={report.characterScore ?? 0} size="md" tone={meterToneOf(report.characterScore)} />
                          <strong>
                            {report.characterTier === 'unknown'
                              ? 'Needs workout'
                              : `${report.characterTier} · ${scoreLabel(report.characterScore)}`}
                          </strong>
                        </div>
                        <div class="hs-scout-meter" data-tone={scoreTone(report.coachabilityScore)}>
                          <span>Coachability</span>
                          <Meter value={report.coachabilityScore ?? 0} size="md" tone={meterToneOf(report.coachabilityScore)} />
                          <strong>{scoreLabel(report.coachabilityScore)}</strong>
                        </div>
                        <div class="hs-scout-meter" data-tone={scoreTone(report.competitivenessScore)}>
                          <span>Competitiveness</span>
                          <Meter value={report.competitivenessScore ?? 0} size="md" tone={meterToneOf(report.competitivenessScore)} />
                          <strong>{scoreLabel(report.competitivenessScore)}</strong>
                        </div>
                      </div>
                      <p class="hs-scout-health" data-risk={report.injuryHistoryTier}>
                        <strong>
                          {report.injuryHistoryTier === 'unknown' ? 'Medicals unknown' : report.injuryHistoryTier.replace('-', ' ')}
                        </strong>
                        <span>
                          {report.injuryHistoryNote}{#if report.injuryGamesMissed !== null}
                            · {report.injuryGamesMissed} games missed{/if}
                        </span>
                      </p>
                    </section>
                  {/if}

                  <div class="hs-prospect-actions">
                    {#if !selectedProspect.summerLeagueInvited}
                      <Button
                        tone="ghost"
                        disabled={controller.busy || summerInvitesRemaining === 0}
                        onclick={() => dispatchInvite(s.prospectId, s.displayName)}
                      >
                        <Sun size={15} aria-hidden="true" />
                        Summer league ({summerInvitesRemaining} left)
                      </Button>
                    {:else}
                      <span class="hs-prospect-sent">
                        <Check size={14} strokeWidth={3} aria-hidden="true" /> Vegas invite sent
                      </span>
                    {/if}
                    <Button
                      tone="secondary"
                      disabled={controller.busy || workedOut || draftBoard.workoutsRemaining === 0}
                      onclick={() => dispatchScout(s.prospectId, s.displayName)}
                    >
                      <Eye size={15} aria-hidden="true" />
                      {workedOut ? 'Workout complete' : `Workout (${draftBoard.workoutsRemaining} left)`}
                    </Button>
                    {#if draftBoard.onClock}
                      <Button tone="primary" disabled={controller.busy} onclick={() => dispatchDraftPick(s.prospectId, s.displayName)}>
                        <Sparkles size={15} aria-hidden="true" />
                        Draft #{draftBoard.currentPickNumber}
                      </Button>
                    {:else if nextUserSlot !== null}
                      <span class="hs-prospect-next">
                        Your next pick: <strong>#{nextUserSlot.pickNumber}</strong>
                      </span>
                    {/if}
                  </div>
                </article>
              {/key}
            {:else}
              <div class="hs-draft-aside-empty hs-enter-fast">
                <p class="m-0 text-sm font-semibold text-[var(--hs-ink)]">Pick a prospect to inspect</p>
                <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
                  Select any available player to see their scouting range, skill grades, and workout option.
                </p>
              </div>
            {/if}

            {#if draftBoard.picks.length > 0}
              <Disclosure
                summary="Draft ticker"
                meta={`${draftBoard.picks.length} pick${draftBoard.picks.length === 1 ? '' : 's'} made`}
                class="hs-draft-ticker"
              >
                <div class="hs-draft-ticker-list">
                  {#each tickerPicks as pick (pick.pickNumber)}
                    {@const isUser = pick.teamId === run.userTeamId}
                    <div animate:flip={{ duration: flipDuration }} class="hs-draft-ticker-row" data-user={isUser ? 'true' : undefined}>
                      <span class="text-[var(--hs-dim)] font-mono hs-type-micro font-bold text-center">#{pick.pickNumber}</span>
                      <span class="hs-draft-ticker-avatar">
                        <PlayerPortrait
                          playerId={portraitIdForPick(pick)}
                          appearance={appearanceForPick(draftBoard.entries, pick)}
                          displayName={pick.prospectName}
                          variant="circle"
                        />
                      </span>
                      <span class="hs-draft-ticker-copy">
                        <strong>{pick.prospectName}</strong>
                        <span>{pick.primaryPosition} · {pick.scoutedOverall} OVR</span>
                      </span>
                      <span class="text-[var(--hs-muted)] font-mono hs-type-micro font-bold">{teamAbbrOf(teamById, pick.teamId)}</span>
                    </div>
                  {/each}
                </div>
              </Disclosure>
            {/if}
          </aside>
        </div>
      </div>
    {/if}
  {/if}
</section>
