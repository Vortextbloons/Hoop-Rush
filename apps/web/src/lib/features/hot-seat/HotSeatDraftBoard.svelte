<script lang="ts">
  import { untrack } from 'svelte';
  import type {
    FranchiseId,
    HotSeatDraftBoardEntry,
    HotSeatDraftBoardView,
    HotSeatDraftPickResult,
    HotSeatState,
    Position,
  } from '@hoop-rush/data-contracts';
  import { ArrowRight, BellRing, Check, Eye, Sparkles, Sun } from '@lucide/svelte';
  import { flip } from 'svelte/animate';
  import HotSeatDraftTradeBuilder from './HotSeatDraftTradeBuilder.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import { userTeamOf } from './hot-seat-presentation.js';
  import { flipDurationMs } from './hot-seat-motion.js';

  const flipDuration = flipDurationMs();

  let {
    run,
    draftBoard,
    initialView = 'board',
  }: {
    run: HotSeatState;
    draftBoard: HotSeatDraftBoardView;
    initialView?: 'board' | 'trades';
  } = $props();

  const controller = useHotSeatController();

  type PositionFilter = 'ALL' | Position;
  type DraftBoardView = 'board' | 'trades';

  const VIEW_OPTIONS: readonly { readonly value: DraftBoardView; readonly label: string }[] = [
    { value: 'board', label: 'Prospect board' },
    { value: 'trades', label: 'Trade for picks' },
  ];

  let view = $state<DraftBoardView>(untrack(() => initialView));
  let draftSearch = $state('');
  let draftPosFilter = $state<PositionFilter>('ALL');
  let selectedProspectId = $state<string | null>(null);

  const teamById = $derived(new Map(run.teams.map((team) => [team.teamId, team])));
  const userTeam = $derived(userTeamOf(run));
  const filteredProspects = $derived.by(() => {
    const entries = draftBoard.entries;
    const query = draftSearch.trim().toLowerCase();
    return entries.filter((entry) => {
      if (entry.drafted) return false;
      if (draftPosFilter !== 'ALL' && entry.scouted.primaryPosition !== draftPosFilter) {
        return false;
      }
      if (query !== '' && !entry.scouted.displayName.toLowerCase().includes(query)) return false;
      return true;
    });
  });

  const selectedProspect = $derived.by((): HotSeatDraftBoardEntry | null => {
    const entries = draftBoard.entries;
    if (selectedProspectId !== null) {
      const chosen = entries.find(
        (entry) => entry.scouted.prospectId === selectedProspectId && !entry.drafted,
      );
      if (chosen !== undefined) return chosen;
    }
    return filteredProspects[0] ?? null;
  });

  const workoutIds = $derived(new Set(run.draft?.workoutProspectIds ?? []));
  const currentSlot = $derived.by(() => {
    if (draftBoard.currentPickNumber === null) return null;
    return (
      draftBoard.order.find((slot) => slot.pickNumber === draftBoard.currentPickNumber) ?? null
    );
  });
  const currentTeam = $derived.by(() => {
    if (currentSlot === null) return null;
    return teamById.get(currentSlot.teamId) ?? null;
  });
  const nextUserSlot = $derived.by(() => {
    if (draftBoard.nextUserPickNumber === null) return null;
    return (
      draftBoard.order.find((slot) => slot.pickNumber === draftBoard.nextUserPickNumber) ?? null
    );
  });
  const userPickCount = $derived(
    draftBoard.picks.filter((pick) => pick.teamId === run.userTeamId).length,
  );

  const filterOptions: readonly { readonly value: PositionFilter; readonly label: string }[] = [
    { value: 'ALL', label: 'All' },
    { value: 'PG', label: 'PG' },
    { value: 'SG', label: 'SG' },
    { value: 'SF', label: 'SF' },
    { value: 'PF', label: 'PF' },
    { value: 'C', label: 'C' },
  ];

  function ovrPct(value: number): number {
    return Math.min(100, Math.max(0, ((value - 40) / 59) * 100));
  }

  function scoutingLabel(scoutingLevel: string, workedOut: boolean): string {
    if (workedOut || scoutingLevel === 'full-workout') return 'Full workout';
    if (scoutingLevel === 'unscouted') return 'Unscouted';
    return 'Basic scouting';
  }

  function portraitIdForEntry(entry: HotSeatDraftBoardEntry): string {
    return entry.historicalPlayerId ?? entry.scouted.prospectId;
  }

  function portraitIdForPick(pick: HotSeatDraftPickResult): string {
    return pick.historicalPlayerId ?? pick.prospectId;
  }

  function portraitForPick(pick: HotSeatDraftPickResult) {
    return draftBoard.entries.find((entry) => entry.scouted.prospectId === pick.prospectId)
      ?.portrait;
  }

  function abbrOf(teamId: FranchiseId): string {
    return teamById.get(teamId)?.abbreviation ?? teamId.slice(0, 3).toUpperCase();
  }

  function dispatchScout(prospectId: string, displayName: string): void {
    void controller.dispatch(
      { type: 'scout-hot-seat-prospect', prospectId },
      { busyLabel: `Working out ${displayName}…` },
    );
  }

  function dispatchDraftPick(prospectId: string, displayName: string): void {
    void controller.dispatch(
      { type: 'make-hot-seat-draft-pick', prospectId },
      { busyLabel: `Drafting ${displayName}…` },
    );
  }

  const summerInviteCount = $derived(draftBoard.summerLeagueInviteIds?.length ?? 0);
  const summerInvitesRemaining = $derived(Math.max(0, 10 - summerInviteCount));
  const udfaSignedCount = $derived(draftBoard.udfaSignedProspectIds?.length ?? 0);
  const undraftedEntries = $derived(draftBoard.entries.filter((entry) => entry.undrafted));
  const summerLineByProspectId = $derived(
    new Map((draftBoard.summerLeagueLines ?? []).map((line) => [line.prospectId, line])),
  );
  const userTwoWayCount = $derived(
    run.players.filter(
      (player) => player.teamId === run.userTeamId && player.rosterSlot === 'two-way',
    ).length,
  );

  function dispatchInvite(prospectId: string, displayName: string): void {
    void controller.dispatch(
      { type: 'invite-hot-seat-summer-league', prospectId },
      { busyLabel: `Inviting ${displayName} to summer league…` },
    );
  }

  function dispatchSignUdfa(
    prospectId: string,
    displayName: string,
    contractKind: 'standard' | 'two-way',
  ): void {
    void controller.dispatch(
      { type: 'sign-hot-seat-udfa', prospectId, contractKind },
      {
        busyLabel: `Signing UDFA ${displayName}${contractKind === 'two-way' ? ' to a two-way deal' : ''}…`,
      },
    );
  }

  function formatCombineValue(value: number | null | undefined, suffix = ''): string {
    if (value === null || value === undefined) return '—';
    return `${value}${suffix}`;
  }

  function scoreLabel(score: number | null | undefined): string {
    if (score === null || score === undefined) return 'Needs workout';
    return String(score);
  }
</script>

<section class="hs-draft-board" aria-label="Draft board">
  {#if draftBoard.completed}
    <div class="hs-draft-complete">
      <div class="hs-draft-complete-head">
        <div>
          <p class="hs-draft-complete-kicker">Draft complete</p>
          <h3 class="hs-draft-complete-title">{draftBoard.draftYear} class is in the books</h3>
          <p class="hs-draft-complete-copy">
            {draftBoard.picks.length} picks made
            {#if userPickCount > 0}
              · {userTeam.displayName} added {userPickCount} prospect{userPickCount === 1
                ? ''
                : 's'}
            {/if}
          </p>
        </div>
        <Button
          tone="primary"
          size="sm"
          disabled={controller.busy}
          onclick={() =>
            void controller.dispatch(
              { type: 'run-hot-seat-draft' },
              { busyLabel: 'Opening offseason…' },
            )}
        >
          Start offseason <ArrowRight size={14} aria-hidden="true" />
        </Button>
      </div>

      <div class="hs-draft-recap-grid">
        {#each draftBoard.picks as pick (pick.pickNumber)}
          {@const isUser = pick.teamId === run.userTeamId}
          <div class="hs-draft-recap-row" data-user={isUser ? 'true' : undefined}>
            <span class="hs-draft-recap-pick">#{pick.pickNumber}</span>
            <span class="hs-draft-recap-avatar">
              <PlayerPortrait
                playerId={portraitIdForPick(pick)}
                descriptor={portraitForPick(pick)}
                displayName={pick.prospectName}
                variant="circle"
              />
            </span>
            <span class="hs-draft-recap-copy">
              <strong>{pick.prospectName}</strong>
              <span>{pick.primaryPosition} · {pick.scoutedOverall} OVR</span>
            </span>
            <span class="hs-draft-recap-team">{abbrOf(pick.teamId)}</span>
          </div>
        {/each}
      </div>

      {#if undraftedEntries.length > 0}
        <div class="hs-udfa-deck">
          <div class="hs-udfa-head">
            <div class="min-w-0">
              <p class="hs-draft-panel-kicker">Vegas leftover &amp; free agency</p>
              <h3 class="hs-udfa-title">Undrafted pool</h3>
              <p class="hs-udfa-sub">
                Invite prospects to summer league to see them against pros, then sign up to 3 UDFAs
                — standard veteran-minimum deals or two-way slots ({udfaSignedCount}/3 signed ·
                {userTwoWayCount}/2 two-way slots used · {summerInvitesRemaining} invites left).
              </p>
            </div>
          </div>
          <div class="hs-udfa-grid">
            {#each undraftedEntries as entry (entry.scouted.prospectId)}
              {@const s = entry.scouted}
              {@const line = summerLineByProspectId.get(s.prospectId)}
              <div class="hs-udfa-row" data-signed={entry.udfaSigned ? 'true' : undefined}>
                <span class="hs-udfa-avatar">
                  <PlayerPortrait
                    playerId={portraitIdForEntry(entry)}
                    descriptor={entry.portrait}
                    displayName={s.displayName}
                    variant="circle"
                  />
                </span>
                <span class="hs-udfa-copy">
                  <strong>{s.displayName}</strong>
                  <span>
                    {s.primaryPosition} · {s.age} · {entry.report?.originLabel ?? s.compArchetype}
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
                    <span class="hs-prospect-worked">Signed</span>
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
          </div>
        </div>
      {/if}
    </div>
  {:else}
    <div class="hs-draft-viewbar">
      <SegmentedControl
        label="Draft board view"
        value={view}
        options={VIEW_OPTIONS}
        onchange={(next) => (view = next)}
      />
      <span class="hs-draft-viewbar-note">
        {#if view === 'trades'}
          Target any live or future pick, filter by position, and price the package live.
        {:else}
          {draftBoard.entries.filter((entry) => !entry.drafted).length} prospects on the board ·
          {draftBoard.order.length - draftBoard.picks.length} picks still to make
        {/if}
      </span>
    </div>

    {#if view === 'trades'}
      <HotSeatDraftTradeBuilder {run} {draftBoard} />
    {:else}
      <div class="hs-draft-status" data-clock={draftBoard.onClock ? 'user' : 'league'}>
        <div class="hs-draft-status-main">
          <span class="hs-draft-status-icon" aria-hidden="true">
            <BellRing size={17} />
          </span>
          <div class="min-w-0">
            {#if draftBoard.onClock}
              <p class="hs-draft-status-kicker">Your pick · Round {currentSlot?.round ?? 1}</p>
              <p class="hs-draft-status-title">
                You&rsquo;re on the clock at Pick #{draftBoard.currentPickNumber}
              </p>
            {:else if currentTeam !== null}
              <p class="hs-draft-status-kicker">
                {draftBoard.picks.length === 0 ? 'Draft opens' : 'Next up'} · Round
                {currentSlot?.round ?? 1}
              </p>
              <p class="hs-draft-status-title">
                Pick #{draftBoard.currentPickNumber} · {currentTeam.displayName}
              </p>
            {:else}
              <p class="hs-draft-status-kicker">Draft board</p>
              <p class="hs-draft-status-title">Prospects are on the board</p>
            {/if}
          </div>
        </div>
        <div class="hs-draft-status-side">
          {#if !draftBoard.onClock && nextUserSlot !== null}
            <span class="hs-draft-status-next">
              <strong>Your next pick</strong>
              #{nextUserSlot.pickNumber} · Round {nextUserSlot.round}
            </span>
          {:else if draftBoard.onClock}
            <span class="hs-draft-status-next" data-tone="you">
              <Sparkles size={12} aria-hidden="true" />
              Select your prospect below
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
              <p class="hs-draft-panel-kicker">Big board</p>
              <h3 class="hs-draft-panel-title">Prospect board</h3>
            </div>
            <span class="hs-draft-pool-count">{filteredProspects.length} available</span>
          </div>
          {#if (draftBoard.historicalProspectCount ?? 0) > 0}
            <p class="hs-draft-era-badge">
              {draftBoard.draftYear} real class · {draftBoard.historicalProspectCount} historical prospects
              on the board
            </p>
          {/if}

          <FilterBar
            bind:search={draftSearch}
            searchLabel="Search prospects"
            searchPlaceholder="Search prospect name…"
            options={filterOptions}
            value={draftPosFilter}
            onchange={(next) => (draftPosFilter = next)}
            countLabel={`${draftBoard.entries.filter((entry) => !entry.drafted).length} on board`}
          />

          {#if filteredProspects.length === 0}
            <div class="hs-draft-empty">
              <p class="m-0 text-sm font-semibold text-[var(--hs-ink)]">No prospects match</p>
              <p class="m-0 text-xs text-[var(--hs-muted)]">
                Clear the search or switch positions to see the rest of the board.
              </p>
            </div>
          {:else}
            <div class="hs-draft-prospect-list">
              {#each filteredProspects.slice(0, 40) as entry (entry.scouted.prospectId)}
                {@const s = entry.scouted}
                {@const active = selectedProspect?.scouted.prospectId === s.prospectId}
                {@const workedOut = workoutIds.has(s.prospectId)}
                <button
                  type="button"
                  class="hs-prospect-row"
                  data-active={active ? 'true' : undefined}
                  aria-pressed={active}
                  onclick={() => (selectedProspectId = s.prospectId)}
                >
                  <span class="hs-prospect-row-avatar">
                    <PlayerPortrait
                      playerId={portraitIdForEntry(entry)}
                      descriptor={entry.portrait}
                      displayName={s.displayName}
                      variant="circle"
                    />
                  </span>
                  <span class="hs-prospect-row-body">
                    <span class="hs-prospect-row-title">
                      <strong>{s.displayName}</strong>
                      <span class="hs-prospect-pos">{s.primaryPosition}</span>
                      {#if workedOut}
                        <span class="hs-prospect-worked">Workout</span>
                      {/if}
                    </span>
                    <span class="hs-range-track" aria-hidden="true">
                      <span
                        class="hs-range-band"
                        style:left={`${ovrPct(s.floorOverall)}%`}
                        style:width={`${Math.max(4, ovrPct(s.ceilingOverall) - ovrPct(s.floorOverall))}%`}
                      ></span>
                      <span class="hs-range-pin" style:left={`${ovrPct(s.scoutedOverall)}%`}></span>
                    </span>
                    <span class="hs-prospect-row-meta">
                      Age {s.age} · {entry.report?.archetypeDetail ?? s.compArchetype} · {s.floorOverall}/{s.scoutedOverall}/{s.ceilingOverall}
                      {#if entry.report?.injuryHistoryTier === 'major-red-flag' || entry.report?.injuryHistoryTier === 'recurrent'}
                        · <span class="hs-row-health-flag">
                          {entry.report.injuryHistoryTier.replace('-', ' ')}
                        </span>
                      {/if}
                    </span>
                  </span>
                  <span class="hs-prospect-row-ovr">
                    <strong>{s.scoutedOverall}</strong>
                    <em>OVR</em>
                  </span>
                </button>
              {/each}
            </div>
            {#if filteredProspects.length > 40}
              <p class="hs-draft-list-note">
                Showing the top 40 of {filteredProspects.length} available prospects. Search or filter
                to narrow the board.
              </p>
            {/if}
          {/if}
        </div>

        <aside class="hs-draft-aside">
          {#if selectedProspect !== null}
            {@const s = selectedProspect.scouted}
            {@const workedOut = workoutIds.has(s.prospectId)}
            {@const scouting = scoutingLabel(s.scoutingLevel, workedOut)}
            {#key s.prospectId}
              <article class="hs-prospect-card hs-enter-fast">
                <div class="hs-prospect-card-bg" aria-hidden="true">
                  <span>{s.primaryPosition}</span>
                </div>

                <div class="hs-prospect-card-head">
                  <div class="min-w-0">
                    <p class="hs-prospect-kicker">{s.primaryPosition} · Age {s.age} · {scouting}</p>
                    <h3 class="hs-prospect-name">
                      {s.displayName}{#if selectedProspect.nickname}
                        <span class="hs-prospect-nickname">"{selectedProspect.nickname}"</span>{/if}
                    </h3>
                    <p class="hs-prospect-archetype">
                      {s.compArchetype}{#if selectedProspect.hometown}
                        · {selectedProspect.hometown}{/if}
                    </p>
                    {#if selectedProspect.hypeTag}
                      <p class="hs-prospect-hype"><span>{selectedProspect.hypeTag}</span></p>
                    {/if}
                  </div>
                  <div class="hs-prospect-ovr">
                    <span>Scout OVR</span>
                    <strong>{s.scoutedOverall}</strong>
                  </div>
                </div>

                <div class="hs-prospect-card-body">
                  <div class="hs-prospect-card-portrait">
                    <div class="hs-prospect-card-portrait-inner">
                      <PlayerPortrait
                        playerId={portraitIdForEntry(selectedProspect)}
                        descriptor={selectedProspect.portrait}
                        displayName={s.displayName}
                        variant="cutout"
                        frame="card"
                        eager
                      />
                    </div>
                    {#if workedOut}
                      <span class="hs-prospect-card-stamp">
                        <Check size={12} strokeWidth={3} aria-hidden="true" /> Workout complete
                      </span>
                    {/if}
                  </div>

                  <div class="hs-prospect-card-detail">
                    <div class="hs-prospect-range">
                      <div class="hs-prospect-range-head">
                        <span>Scouting range</span>
                        <strong>{s.floorOverall}–{s.ceilingOverall}</strong>
                      </div>
                      <div class="hs-prospect-range-labels">
                        <span>Floor {s.floorOverall}</span>
                        <span>Mid {s.scoutedOverall}</span>
                        <span>Ceil {s.ceilingOverall}</span>
                      </div>
                      <div class="hs-range-track" aria-hidden="true">
                        <span
                          class="hs-range-band"
                          style:left={`${ovrPct(s.floorOverall)}%`}
                          style:width={`${Math.max(4, ovrPct(s.ceilingOverall) - ovrPct(s.floorOverall))}%`}
                        ></span>
                        <span class="hs-range-pin" style:left={`${ovrPct(s.scoutedOverall)}%`}
                        ></span>
                      </div>
                    </div>

                    <div class="hs-prospect-skills" aria-label="Skill grades">
                      {#each [['Shooting', s.skillTiers.shooting], ['Creation', s.skillTiers.creation], ['Defense', s.skillTiers.defense], ['Rebounding', s.skillTiers.rebounding], ['Athleticism', s.skillTiers.athleticism]] as const as [label, grade] (label)}
                        <div class="hs-prospect-skill">
                          <span>{label}</span>
                          <strong>{grade}</strong>
                        </div>
                      {/each}
                    </div>
                  </div>
                </div>

                <p class="hs-prospect-blurb">{s.blurb}</p>

                {#if selectedProspect.scoutingBio}
                  <p class="hs-prospect-bio">{selectedProspect.scoutingBio}</p>
                {/if}
                {#if selectedProspect.greenFlag || selectedProspect.redFlag}
                  <p class="hs-prospect-flags">
                    {#if selectedProspect.greenFlag}<span data-kind="strength">
                        + {selectedProspect.greenFlag}
                      </span>{/if}
                    {#if selectedProspect.redFlag}<span data-kind="weakness">
                        − {selectedProspect.redFlag}
                      </span>{/if}
                  </p>
                {/if}
                {#if selectedProspect.shadesOf}
                  <p class="hs-prospect-shades">
                    Shades of {selectedProspect.shadesOf.join(' · ')}
                  </p>
                {/if}

                {#if selectedProspect.report !== undefined}
                  {@const r = selectedProspect.report}
                  <div class="hs-scout-report">
                    <div class="hs-scout-report-head">
                      <span>Scout report</span>
                      <span data-confidence={r.combineConfidence}>
                        {r.combineConfidence === 'verified'
                          ? 'Combine verified'
                          : r.combineConfidence === 'reported'
                            ? 'Combine reported'
                            : r.combineConfidence === 'partial'
                              ? 'Combine partial'
                              : 'No combine yet'}
                      </span>
                    </div>
                    <p class="hs-scout-report-origin">{r.archetypeDetail} · {r.originLabel}</p>
                    <div class="hs-scout-chips">
                      {#each r.strengths as strength (strength)}
                        <span class="hs-scout-chip" data-kind="strength">+ {strength}</span>
                      {/each}
                      {#each r.weaknesses as weakness (weakness)}
                        <span class="hs-scout-chip" data-kind="weakness">− {weakness}</span>
                      {/each}
                    </div>
                    <p class="hs-scout-swing">
                      Swing skill: <strong>{r.swingSkill}</strong>
                      {#if r.traits.length > 0}
                        <span class="hs-scout-traits">
                          {#each r.traits as trait (trait)}
                            <span>{trait}</span>
                          {/each}
                        </span>
                      {/if}
                    </p>
                    <div class="hs-scout-meters">
                      <div class="hs-scout-meter">
                        <span>Work ethic</span>
                        <span class="hs-scout-meter-bar" aria-hidden="true">
                          <i style:width={r.workEthicScore === null ? '0%' : `${r.workEthicScore}%`}
                          ></i>
                        </span>
                        <strong>
                          {r.workEthicTier === 'unknown'
                            ? 'Unknown'
                            : `${r.workEthicTier} · ${scoreLabel(r.workEthicScore)}`}
                        </strong>
                      </div>
                      <div class="hs-scout-meter">
                        <span>Character</span>
                        <span class="hs-scout-meter-bar" aria-hidden="true">
                          <i style:width={r.characterScore === null ? '0%' : `${r.characterScore}%`}
                          ></i>
                        </span>
                        <strong>
                          {r.characterTier === 'unknown'
                            ? 'Needs workout'
                            : `${r.characterTier} · ${scoreLabel(r.characterScore)}`}
                        </strong>
                      </div>
                      <div class="hs-scout-meter">
                        <span>Coachability</span>
                        <span class="hs-scout-meter-bar" aria-hidden="true">
                          <i
                            style:width={r.coachabilityScore === null
                              ? '0%'
                              : `${r.coachabilityScore}%`}
                          ></i>
                        </span>
                        <strong>{scoreLabel(r.coachabilityScore)}</strong>
                      </div>
                    </div>
                    <p class="hs-scout-health">
                      <span class="hs-scout-health-label" data-risk={r.injuryHistoryTier}>
                        {r.injuryHistoryTier === 'unknown'
                          ? 'Medicals unknown'
                          : r.injuryHistoryTier.replace('-', ' ')}
                      </span>
                      {r.injuryHistoryNote}
                      {#if r.injuryGamesMissed !== null}
                        · {r.injuryGamesMissed} games missed
                      {/if}
                    </p>
                    <div class="hs-combine-strip" aria-label="Combine measurables">
                      <span>
                        <em>Vert</em><strong>
                          {formatCombineValue(r.combine.verticalInches, '″')}
                        </strong>
                      </span>
                      <span>
                        <em>Lane</em><strong>
                          {formatCombineValue(r.combine.laneAgilitySeconds)}
                        </strong>
                      </span>
                      <span>
                        <em>Sprint</em><strong>
                          {formatCombineValue(r.combine.threeQuarterSprintSeconds)}
                        </strong>
                      </span>
                      <span>
                        <em>Bench</em><strong>
                          {formatCombineValue(r.combine.benchPressReps)}
                        </strong>
                      </span>
                      <span>
                        <em>Wing</em><strong>
                          {formatCombineValue(r.wingspanInches ?? r.combine.wingspanInches, '″')}
                        </strong>
                      </span>
                    </div>
                  </div>
                {/if}

                <div class="hs-prospect-actions">
                  {#if !selectedProspect.summerLeagueInvited}
                    <Button
                      size="sm"
                      tone="ghost"
                      disabled={controller.busy || summerInvitesRemaining === 0}
                      onclick={() => dispatchInvite(s.prospectId, s.displayName)}
                    >
                      <Sun size={14} aria-hidden="true" />
                      Summer league ({summerInvitesRemaining} left)
                    </Button>
                  {:else}
                    <span class="hs-prospect-worked">Vegas invite sent</span>
                  {/if}
                  <Button
                    size="sm"
                    tone="secondary"
                    disabled={controller.busy || workedOut || draftBoard.workoutsRemaining === 0}
                    onclick={() => dispatchScout(s.prospectId, s.displayName)}
                  >
                    <Eye size={14} aria-hidden="true" />
                    {workedOut
                      ? 'Workout complete'
                      : `Workout (${draftBoard.workoutsRemaining} left)`}
                  </Button>
                  {#if draftBoard.onClock}
                    <Button
                      size="sm"
                      tone="primary"
                      disabled={controller.busy}
                      onclick={() => dispatchDraftPick(s.prospectId, s.displayName)}
                    >
                      <Sparkles size={14} aria-hidden="true" />
                      Draft #{draftBoard.currentPickNumber}
                    </Button>
                  {:else if nextUserSlot !== null}
                    <span class="hs-prospect-actions-note">
                      Your next pick: <strong>#{nextUserSlot.pickNumber}</strong>
                    </span>
                  {/if}
                </div>
              </article>
            {/key}
          {:else}
            <div class="hs-draft-aside-empty hs-enter-fast">
              <p class="m-0 text-sm font-semibold text-[var(--hs-ink)]">
                Pick a prospect to inspect
              </p>
              <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
                Select any available player to see their scouting range, skill grades, and workout
                option.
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
                {#each [...draftBoard.picks].reverse().slice(0, 24) as pick (pick.pickNumber)}
                  {@const isUser = pick.teamId === run.userTeamId}
                  <div
                    animate:flip={{ duration: flipDuration }}
                    class="hs-draft-ticker-row"
                    data-user={isUser ? 'true' : undefined}
                  >
                    <span class="hs-draft-ticker-pick">#{pick.pickNumber}</span>
                    <span class="hs-draft-ticker-avatar">
                      <PlayerPortrait
                        playerId={portraitIdForPick(pick)}
                        descriptor={portraitForPick(pick)}
                        displayName={pick.prospectName}
                        variant="circle"
                      />
                    </span>
                    <span class="hs-draft-ticker-copy">
                      <strong>{pick.prospectName}</strong>
                      <span>{pick.primaryPosition} · {pick.scoutedOverall} OVR</span>
                    </span>
                    <span class="hs-draft-ticker-team">{abbrOf(pick.teamId)}</span>
                  </div>
                {/each}
              </div>
            </Disclosure>
          {/if}
        </aside>
      </div>
    {/if}
  {/if}
</section>

<style>
  .hs-draft-board {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }
  .hs-draft-viewbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.9rem;
    padding: 0.45rem 0.55rem 0.45rem 0.65rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.45rem;
    background:
      radial-gradient(
        70% 160% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 13%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(180deg, rgb(17 21 29 / 0.86), rgb(9 12 17 / 0.82));
  }
  .hs-draft-viewbar-note {
    padding-right: 0.2rem;
    color: var(--hs-muted);
    font-size: 0.7rem;
    line-height: 1.35;
  }
  .hs-draft-status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.7rem 1rem;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.45rem;
    background:
      radial-gradient(
        80% 180% at 0% 50%,
        color-mix(in oklab, var(--hs-rim) 18%, transparent) 0%,
        transparent 66%
      ),
      rgb(9 11 16 / 0.72);
  }
  .hs-draft-status[data-clock='user'] {
    border-color: color-mix(in oklab, var(--hs-select) 58%, var(--hs-line));
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--hs-rim) 14%, #0b0e14) 0%,
      #0a0c11 100%
    );
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08);
  }
  .hs-draft-status-main {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-draft-status-icon {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2.1rem;
    height: 2.1rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-muted);
  }
  .hs-draft-status[data-clock='user'] .hs-draft-status-icon {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }
  .hs-draft-status-kicker,
  .hs-draft-panel-kicker,
  .hs-draft-complete-kicker {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }
  .hs-draft-panel-kicker,
  .hs-draft-complete-kicker {
    color: var(--hs-rim-text);
    letter-spacing: 0.04em;
  }
  .hs-draft-status[data-clock='user'] .hs-draft-status-kicker {
    color: var(--hs-select);
  }
  .hs-draft-status-title {
    margin: 0.16rem 0 0;
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.25rem, 2.2vw, 1.55rem);
    font-weight: 800;
    line-height: 1;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .hs-draft-status-side {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.55rem 0.8rem;
  }
  .hs-draft-status-next {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.24rem 0.55rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-muted);
    font-size: 0.69rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
  }
  .hs-draft-status-next strong {
    color: var(--hs-ink);
    font-weight: 700;
  }
  .hs-draft-status-next[data-tone='you'] {
    border-color: color-mix(in oklab, var(--hs-select) 48%, transparent);
    background: color-mix(in oklab, var(--hs-select) 12%, transparent);
    color: var(--hs-select);
  }
  .hs-draft-workouts {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.24rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.035);
    color: var(--hs-muted);
    font-size: 0.69rem;
    line-height: 1.2;
    white-space: nowrap;
  }
  .hs-draft-workouts-label {
    font-weight: 600;
  }
  .hs-draft-workouts strong {
    color: var(--hs-ink);
    font-weight: 700;
  }
  .hs-draft-workout-pips {
    display: inline-flex;
    align-items: center;
    gap: 0.18rem;
  }
  .hs-draft-workout-pips i {
    width: 0.38rem;
    height: 0.38rem;
    border: 1px solid rgb(243 241 235 / 0.34);
    border-radius: 999px;
    background: transparent;
  }
  .hs-draft-workout-pips i[data-used='true'] {
    border-color: var(--hs-select);
    background: var(--hs-select);
  }
  .hs-draft-board-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(24rem, 0.92fr);
    gap: 0.95rem;
    align-items: start;
    min-width: 0;
  }
  .hs-draft-pool,
  .hs-draft-aside {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-draft-pool {
    padding: 0.8rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.55rem;
    background: linear-gradient(180deg, rgb(19 23 31 / 0.88) 0%, rgb(10 12 17 / 0.9) 100%);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.045);
  }
  .hs-draft-pool-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.7rem;
    padding: 0 0.15rem;
  }
  .hs-draft-panel-title,
  .hs-draft-complete-title,
  .hs-udfa-title,
  .hs-prospect-name,
  .hs-scout-report-head {
    margin: 0.16rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }
  .hs-draft-panel-title {
    font-size: 1.5rem;
  }
  .hs-draft-pool-count {
    color: var(--hs-muted);
    font-size: 0.7rem;
  }
  .hs-draft-era-badge {
    margin: 0;
    padding: 0.3rem 0.5rem;
    border: 1px solid rgb(243 241 235 / 0.1);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.035);
    color: var(--hs-muted);
    font-size: 0.68rem;
  }
  .hs-draft-prospect-list {
    display: grid;
    gap: 0.3rem;
    max-height: 34rem;
    overflow-y: auto;
    padding-right: 0.15rem;
  }
  .hs-prospect-row {
    display: grid;
    grid-template-columns: 3rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.7rem;
    width: 100%;
    padding: 0.45rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.025);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .hs-prospect-row:hover,
  .hs-prospect-row[data-active='true'] {
    border-color: color-mix(in oklab, var(--hs-select) 55%, var(--hs-line));
    background: color-mix(in oklab, var(--hs-select) 9%, transparent);
  }
  .hs-prospect-row-avatar {
    display: grid;
    place-items: center;
    width: 3rem;
    height: 3rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-prospect-row-body {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .hs-prospect-row-title {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }
  .hs-prospect-row-title strong {
    overflow: hidden;
    font-size: 0.82rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-prospect-pos {
    padding: 0.06rem 0.3rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.18rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
    font-weight: 700;
  }
  .hs-prospect-worked {
    padding: 0.05rem 0.28rem;
    border-radius: 0.18rem;
    background: rgb(46 201 113 / 0.14);
    color: #86efac;
    font-size: 0.58rem;
    font-weight: 700;
  }
  .hs-prospect-row-meta {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.66rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-row-health-flag {
    color: #fca5a5;
    font-weight: 700;
  }
  .hs-prospect-row-ovr {
    display: grid;
    justify-items: end;
    line-height: 1;
  }
  .hs-prospect-row-ovr strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-prospect-row-ovr em {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.54rem;
    font-style: normal;
  }
  .hs-range-track {
    position: relative;
    display: block;
    height: 0.45rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }
  .hs-range-band {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 999px;
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--hs-rim) 75%, transparent),
      color-mix(in oklab, var(--hs-gold) 70%, transparent)
    );
  }
  .hs-range-pin {
    position: absolute;
    top: -0.12rem;
    width: 0.16rem;
    height: 0.54rem;
    border-radius: 999px;
    background: var(--hs-ink);
    transform: translateX(-50%);
  }
  .hs-draft-list-note,
  .hs-draft-empty,
  .hs-draft-aside-empty {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
  }
  .hs-draft-empty,
  .hs-draft-aside-empty {
    display: grid;
    justify-items: start;
    gap: 0.25rem;
    padding: 0.85rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
  }
  .hs-prospect-card {
    position: relative;
    display: grid;
    gap: 0.85rem;
    overflow: hidden;
    padding: 1.1rem;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 35%, var(--hs-line));
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        75% 55% at 8% 0%,
        color-mix(in oklab, var(--hs-rim) 20%, transparent),
        transparent 65%
      ),
      linear-gradient(160deg, #151a24 0%, #0c0f15 100%);
    box-shadow: var(--hs-shadow-panel);
  }
  .hs-prospect-card-bg {
    position: absolute;
    top: 0.35rem;
    right: 0.8rem;
    color: rgb(243 241 235 / 0.05);
    font-family: var(--hs-font-display);
    font-size: 3.4rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.02em;
    pointer-events: none;
  }
  .hs-prospect-card-head {
    position: relative;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }
  .hs-prospect-kicker {
    margin: 0;
    color: var(--hs-rim-text);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-prospect-name {
    font-size: clamp(1.7rem, 3.2vw, 2.35rem);
    line-height: 0.9;
    letter-spacing: -0.01em;
  }
  .hs-prospect-archetype {
    margin: 0.22rem 0 0;
    color: var(--hs-muted);
    font-size: 0.7rem;
  }
  .hs-prospect-nickname {
    color: var(--hs-accent, var(--hs-muted));
    font-size: 0.62em;
    font-style: italic;
    white-space: nowrap;
  }
  .hs-prospect-hype {
    margin: 0.35rem 0 0;
  }
  .hs-prospect-hype span {
    display: inline-block;
    padding: 0.12rem 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-prospect-bio {
    position: relative;
    margin: 0;
    color: var(--hs-ink);
    font-size: 0.82rem;
    line-height: 1.5;
  }
  .hs-prospect-flags {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 0.8rem;
    margin: 0;
    font-size: 0.68rem;
  }
  .hs-prospect-flags span[data-kind='strength'] {
    color: var(--hs-good, #3f9e63);
  }
  .hs-prospect-flags span[data-kind='weakness'] {
    color: var(--hs-warn, #c0563a);
  }
  .hs-prospect-shades {
    position: relative;
    margin: 0;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }
  .hs-prospect-ovr {
    display: grid;
    justify-items: end;
    flex: none;
  }
  .hs-prospect-ovr span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.56rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-prospect-ovr strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 2.15rem;
    font-weight: 800;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }
  .hs-prospect-card-body {
    position: relative;
    display: grid;
    grid-template-columns: 9.5rem minmax(0, 1fr);
    gap: 1rem;
    align-items: stretch;
  }
  .hs-prospect-card-portrait {
    position: relative;
    display: grid;
    align-content: end;
    justify-items: center;
    min-height: 13.5rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background:
      radial-gradient(
        80% 70% at 50% 96%,
        color-mix(in oklab, var(--hs-rim) 26%, #121722),
        transparent 78%
      ),
      #0d1118;
  }
  .hs-prospect-card-portrait-inner {
    width: 9rem;
    height: 13rem;
  }
  .hs-prospect-card-stamp {
    position: absolute;
    bottom: 0.35rem;
    left: 0.35rem;
    display: inline-flex;
    align-items: center;
    gap: 0.22rem;
    padding: 0.14rem 0.36rem;
    border: 1px solid rgb(46 201 113 / 0.4);
    border-radius: 0.2rem;
    background: rgb(9 13 17 / 0.8);
    color: #86efac;
    font-size: 0.56rem;
    font-weight: 700;
  }
  .hs-prospect-card-detail {
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-prospect-range {
    display: grid;
    gap: 0.28rem;
  }
  .hs-prospect-range-head,
  .hs-prospect-range-labels {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-size: 0.72rem;
  }
  .hs-prospect-range-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.85rem;
  }
  /* Borderless skill readouts divided by hairlines (no boxed tiles). */
  .hs-prospect-skills {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    margin-top: auto;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-prospect-skill {
    display: grid;
    justify-items: center;
    gap: 0.12rem;
    padding: 0.45rem 0.1rem;
  }
  .hs-prospect-skill + .hs-prospect-skill {
    padding-left: 0.4rem;
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-prospect-skill span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-prospect-skill strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    line-height: 1;
  }
  .hs-prospect-blurb {
    position: relative;
    margin: 0;
    color: color-mix(in oklab, var(--hs-ink) 85%, var(--hs-muted));
    font-size: 0.9rem;
    line-height: 1.5;
  }
  .hs-prospect-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    padding-top: 0.1rem;
  }
  .hs-prospect-actions-note {
    color: var(--hs-muted);
    font-size: 0.66rem;
  }
  .hs-scout-report {
    display: grid;
    gap: 0.5rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-scout-report-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    margin: 0;
    font-size: 1rem;
    text-transform: none;
  }
  .hs-scout-report-head span:first-child {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-scout-report-head span:last-child {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 600;
    text-transform: uppercase;
  }
  .hs-scout-report-origin,
  .hs-scout-swing,
  .hs-scout-health {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.78rem;
    line-height: 1.45;
  }
  .hs-scout-swing strong {
    color: var(--hs-ink);
  }
  .hs-scout-chips,
  .hs-scout-traits {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
  .hs-scout-traits span,
  .hs-scout-chip {
    padding: 0.2rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.035);
    font-size: 0.68rem;
    font-weight: 600;
  }
  .hs-scout-chip[data-kind='strength'] {
    border-color: rgb(46 201 113 / 0.3);
    color: #86efac;
  }
  .hs-scout-chip[data-kind='weakness'] {
    border-color: rgb(239 77 77 / 0.3);
    color: #fca5a5;
  }
  .hs-scout-meters {
    display: grid;
    gap: 0.35rem;
  }
  .hs-scout-meter {
    display: grid;
    grid-template-columns: 6.4rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-size: 0.74rem;
  }
  .hs-scout-meter-bar {
    display: block;
    height: 0.45rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }
  .hs-scout-meter-bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--hs-select);
  }
  .hs-scout-meter strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    text-align: right;
  }
  .hs-scout-health-label {
    display: inline-block;
    margin-right: 0.3rem;
    padding: 0.1rem 0.32rem;
    border-radius: 0.2rem;
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-ink);
    font-size: 0.58rem;
    font-weight: 700;
    text-transform: uppercase;
  }
  .hs-scout-health-label[data-risk='unknown'] {
    color: var(--hs-muted);
  }
  /* Borderless combine readouts divided by hairlines (no boxed tiles). */
  .hs-combine-strip {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-combine-strip > span {
    display: grid;
    gap: 0.12rem;
    padding: 0.15rem 0.2rem;
    text-align: center;
  }
  .hs-combine-strip > span + span {
    padding-left: 0.5rem;
    border-left: 1px solid var(--hs-line-soft);
  }
  .hs-combine-strip em {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hs-combine-strip strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.85rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-draft-ticker-list {
    display: grid;
    gap: 0.25rem;
    max-height: 19rem;
    overflow-y: auto;
  }
  .hs-draft-ticker-row,
  .hs-draft-recap-row {
    display: grid;
    grid-template-columns: 2.2rem 2rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    padding: 0.28rem 0.35rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-draft-ticker-pick,
  .hs-draft-recap-pick {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    text-align: center;
  }
  .hs-draft-ticker-row[data-user='true'],
  .hs-draft-recap-row[data-user='true'] {
    background: color-mix(in oklab, var(--hs-select) 8%, transparent);
  }
  .hs-draft-ticker-avatar,
  .hs-draft-recap-avatar {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-draft-ticker-copy,
  .hs-draft-recap-copy {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }
  .hs-draft-ticker-copy strong,
  .hs-draft-recap-copy strong {
    overflow: hidden;
    font-size: 0.7rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-draft-ticker-copy span,
  .hs-draft-recap-copy span {
    color: var(--hs-muted);
    font-size: 0.6rem;
  }
  .hs-draft-ticker-team,
  .hs-draft-recap-team {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    font-weight: 700;
  }
  .hs-draft-complete {
    display: grid;
    gap: 0.8rem;
  }
  .hs-draft-complete-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.7rem;
  }
  .hs-draft-complete-title {
    font-size: 1.6rem;
  }
  .hs-draft-complete-copy {
    margin: 0.25rem 0 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
  }
  .hs-draft-recap-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.25rem 0.75rem;
  }
  .hs-udfa-deck {
    display: grid;
    gap: 0.6rem;
    padding-top: 0.4rem;
    border-top: 1px solid var(--hs-line);
  }
  .hs-udfa-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.6rem;
  }
  .hs-udfa-title {
    margin: 0.12rem 0 0;
    font-size: 1.3rem;
  }
  .hs-udfa-sub {
    margin: 0.25rem 0 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
    line-height: 1.4;
  }
  .hs-udfa-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }
  .hs-udfa-row {
    display: grid;
    grid-template-columns: 2.6rem minmax(0, 1fr) auto;
    align-items: start;
    gap: 0.55rem;
    padding: 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.025);
  }
  .hs-udfa-row[data-signed='true'] {
    border-color: rgb(46 201 113 / 0.3);
  }
  .hs-udfa-avatar {
    display: grid;
    place-items: center;
    width: 2.6rem;
    height: 2.6rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-udfa-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
    color: var(--hs-muted);
    font-size: 0.62rem;
    line-height: 1.35;
  }
  .hs-udfa-copy strong {
    color: var(--hs-ink);
    font-size: 0.75rem;
  }
  .hs-udfa-line[data-standout='true'] {
    color: var(--hs-gold-bright);
    font-weight: 700;
  }
  .hs-udfa-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.3rem;
  }
  .hs-draft-aside :global(.hs-draft-ticker) {
    min-width: 0;
  }
  @media (max-width: 960px) {
    .hs-draft-board-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-draft-prospect-list {
      max-height: 27rem;
    }
  }
  @media (max-width: 760px) {
    .hs-udfa-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 560px) {
    .hs-draft-pool {
      padding: 0.7rem 0.65rem;
    }
    .hs-prospect-row {
      grid-template-columns: 2.5rem minmax(0, 1fr) auto;
      gap: 0.55rem;
    }
    .hs-prospect-row-avatar {
      width: 2.5rem;
      height: 2.5rem;
    }
    .hs-prospect-card {
      padding: 0.8rem 0.8rem 0.85rem;
    }
    .hs-prospect-card-body {
      grid-template-columns: 6.5rem minmax(0, 1fr);
      gap: 0.65rem;
    }
    .hs-prospect-card-portrait {
      min-height: 9.8rem;
    }
    .hs-prospect-card-portrait-inner {
      width: 5.8rem;
      height: 8.6rem;
    }
    .hs-draft-recap-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 480px) {
    .hs-scout-meter {
      grid-template-columns: 4.6rem minmax(0, 1fr) auto;
    }
    .hs-combine-strip {
      gap: 0.22rem;
    }
    .hs-udfa-row {
      grid-template-columns: 2.3rem minmax(0, 1fr);
    }
    .hs-udfa-actions {
      grid-column: 1 / -1;
      justify-content: flex-start;
    }
  }
  @media (max-width: 400px) {
    .hs-prospect-card-body {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-prospect-card-portrait {
      width: 7rem;
      justify-self: start;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-draft-status[data-clock='user'] .hs-draft-status-icon {
      animation: none;
    }
    .hs-prospect-row {
      transition: none;
    }
  }
</style>
