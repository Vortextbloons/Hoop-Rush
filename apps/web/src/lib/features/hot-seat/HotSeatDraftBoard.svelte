<script lang="ts">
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
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import FilterBar from '#lib/components/ui/FilterBar.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { userTeamOf } from './hot-seat-presentation.js';
  import { flipDurationMs } from './hot-seat-motion.js';

  const flipDuration = flipDurationMs();

  let {
    controller,
    run,
    draftBoard,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
    draftBoard: HotSeatDraftBoardView;
  } = $props();

  type PositionFilter = 'ALL' | Position;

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
              <HotSeatPortrait
                playerId={portraitIdForPick(pick)}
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
                — standard veteran-minimum deals or two-way slots ({udfaSignedCount}/3 signed ·{' '}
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
                  <HotSeatPortrait
                    playerId={portraitIdForEntry(entry)}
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
                    Work ethic {scoreLabel(entry.report?.workEthicScore)} ·{' '}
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
            {draftBoard.draftYear} real class · {draftBoard.historicalProspectCount} historical
            prospects on the board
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
                  <HotSeatPortrait
                    playerId={portraitIdForEntry(entry)}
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
              Showing the top 40 of {filteredProspects.length} available prospects. Search or filter to
              narrow the board.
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
                  <h3 class="hs-prospect-name">{s.displayName}</h3>
                  <p class="hs-prospect-archetype">{s.compArchetype}</p>
                </div>
                <div class="hs-prospect-ovr">
                  <span>Scout OVR</span>
                  <strong>{s.scoutedOverall}</strong>
                </div>
              </div>

              <div class="hs-prospect-card-body">
                <div class="hs-prospect-card-portrait">
                  <div class="hs-prospect-card-portrait-inner">
                    <HotSeatPortrait
                      playerId={portraitIdForEntry(selectedProspect)}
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
                      <span class="hs-range-pin" style:left={`${ovrPct(s.scoutedOverall)}%`}></span>
                    </div>
                  </div>

                  <div class="hs-prospect-skills" aria-label="Skill grades">
                    {#each [['SHO', s.skillTiers.shooting], ['CRE', s.skillTiers.creation], ['DEF', s.skillTiers.defense], ['REB', s.skillTiers.rebounding], ['ATH', s.skillTiers.athleticism]] as const as [label, grade] (label)}
                      <div class="hs-prospect-skill">
                        <span>{label}</span>
                        <strong>{grade}</strong>
                      </div>
                    {/each}
                  </div>
                </div>
              </div>

              <p class="hs-prospect-blurb">{s.blurb}</p>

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
                  <p class="hs-scout-report-origin">
                    {r.archetypeDetail} · {r.originLabel} ·{' '}
                    {s.primaryPosition} · Age {s.age}
                    {#if r.wingspanInches !== null}
                      · Wingspan {r.wingspanInches}″
                    {/if}
                  </p>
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
                      <em>Bench</em><strong>{formatCombineValue(r.combine.benchPressReps)}</strong>
                    </span>
                    <span>
                      <em>Wing</em><strong>
                        {formatCombineValue(r.wingspanInches ?? r.combine.wingspanInches, '″')}
                      </strong>
                    </span>
                  </div>
                  <p class="hs-scout-confidence">{r.confidenceNote}</p>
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
            <p class="m-0 text-sm font-semibold text-[var(--hs-ink)]">Pick a prospect to inspect</p>
            <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
              Select any available player to see their scouting range, skill grades, and workout
              option.
            </p>
          </div>
        {/if}

        {#if !draftBoard.completed}
          <HotSeatDraftTradeBuilder {controller} {run} {draftBoard} />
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
                    <HotSeatPortrait
                      playerId={portraitIdForPick(pick)}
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
</section>

<style>
  .hs-draft-board {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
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
        color-mix(in oklab, var(--hs-rim) 20%, transparent) 0%,
        transparent 66%
      ),
      rgb(9 11 16 / 0.72);
    transition:
      border-color 240ms ease,
      background-color 240ms ease;
  }

  .hs-draft-status[data-clock='user'] {
    border-color: color-mix(in oklab, var(--hs-select) 58%, var(--hs-line));
    background:
      radial-gradient(
        74% 190% at 0% 50%,
        color-mix(in oklab, var(--hs-select) 22%, transparent) 0%,
        transparent 66%
      ),
      linear-gradient(90deg, color-mix(in oklab, var(--hs-rim) 16%, #0b0e14) 0%, #0a0c11 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 12px 30px -24px color-mix(in oklab, var(--hs-select) 55%, transparent);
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
    border-color: color-mix(in oklab, var(--hs-select) 58%, transparent);
    background: var(--hs-select);
    color: var(--hs-select-ink);
    animation: hs-draft-bell 2.1s ease-in-out infinite;
  }

  .hs-draft-status-kicker {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 0.03em;
    text-transform: uppercase;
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
    letter-spacing: -0.005em;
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
    grid-template-columns: minmax(0, 1.18fr) minmax(19.5rem, 0.82fr);
    gap: 0.95rem;
    align-items: start;
    min-width: 0;
  }

  .hs-draft-pool {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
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

  .hs-draft-panel-kicker,
  .hs-draft-complete-kicker {
    margin: 0;
    color: var(--hs-rim-text);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-draft-panel-title {
    margin: 0.16rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.005em;
    text-transform: uppercase;
  }

  .hs-draft-pool-count {
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .hs-draft-era-badge {
    margin: 0;
    padding: 0.3rem 0.5rem;
    border: 1px dashed color-mix(in oklab, var(--hs-gold) 55%, transparent);
    border-radius: 999px;
    background: rgb(255 218 70 / 0.06);
    color: var(--hs-gold-bright, #ffec9e);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .hs-draft-prospect-list {
    display: grid;
    gap: 0.3rem;
    max-height: 33rem;
    padding-right: 0.18rem;
    overflow-y: auto;
    scrollbar-gutter: stable;
  }

  .hs-prospect-row {
    display: grid;
    grid-template-columns: 2.85rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.7rem;
    width: 100%;
    padding: 0.5rem 0.6rem 0.5rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.42rem;
    background: rgb(8 10 15 / 0.52);
    color: var(--hs-ink);
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 160ms ease,
      background-color 160ms ease,
      transform 160ms ease;
  }

  .hs-prospect-row:hover {
    border-color: var(--hs-line-strong);
    background: rgb(243 241 235 / 0.055);
  }

  .hs-prospect-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-prospect-row[data-active='true'] {
    border-color: var(--hs-rim);
    background:
      linear-gradient(
        90deg,
        color-mix(in oklab, var(--hs-rim) 22%, transparent) 0%,
        transparent 72%
      ),
      rgb(14 18 25 / 0.9);
    box-shadow:
      inset 3px 0 0 var(--hs-rim),
      inset 0 0 0 1px color-mix(in oklab, var(--hs-rim) 24%, transparent);
  }

  .hs-prospect-row-avatar {
    display: block;
    width: 2.85rem;
    height: 2.85rem;
    padding: 0.12rem;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: radial-gradient(circle at 38% 26%, #303a4c 0%, #10141c 86%);
    box-shadow: 0 8px 18px -10px rgb(0 0 0 / 0.9);
    overflow: hidden;
  }

  .hs-prospect-row[data-active='true'] .hs-prospect-row-avatar {
    border-color: color-mix(in oklab, var(--hs-rim) 70%, #ffffff);
    box-shadow:
      0 0 0 2px color-mix(in oklab, var(--hs-rim) 26%, transparent),
      0 8px 18px -10px rgb(0 0 0 / 0.9);
  }

  .hs-prospect-row-body {
    display: grid;
    gap: 0.28rem;
    min-width: 0;
  }

  .hs-prospect-row-title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.4rem;
    min-width: 0;
  }

  .hs-prospect-row-title strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.86rem;
    font-weight: 700;
    line-height: 1.18;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-prospect-pos {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.34rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 0.22rem;
    background: rgb(243 241 235 / 0.055);
    color: #d7dde8;
    font-size: 0.62rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .hs-prospect-worked {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.36rem;
    border: 1px solid color-mix(in oklab, var(--hs-good) 46%, transparent);
    border-radius: 999px;
    background: color-mix(in oklab, var(--hs-good) 14%, transparent);
    color: #8ee6b2;
    font-size: 0.6rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .hs-prospect-row-meta {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.67rem;
    font-weight: 500;
    line-height: 1.25;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-prospect-row-ovr {
    display: grid;
    justify-items: end;
    gap: 0.02rem;
    min-width: 2.35rem;
  }

  .hs-prospect-row-ovr strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.7rem;
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.015em;
    font-variant-numeric: tabular-nums;
  }

  .hs-prospect-row[data-active='true'] .hs-prospect-row-ovr strong {
    color: color-mix(in oklab, var(--hs-rim) 38%, #ffffff);
  }

  .hs-prospect-row-ovr em {
    color: var(--hs-muted);
    font-size: 0.55rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.06em;
  }

  .hs-draft-list-note {
    margin: 0;
    padding: 0 0.15rem;
    color: var(--hs-muted);
    font-size: 0.67rem;
    line-height: 1.35;
  }

  .hs-draft-empty {
    display: grid;
    place-items: center;
    gap: 0.3rem;
    padding: 2rem 1rem;
    border: 1px dashed var(--hs-line);
    border-radius: 0.45rem;
    text-align: center;
  }

  .hs-draft-aside {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
  }

  .hs-prospect-card {
    position: relative;
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.9rem 0.95rem 0.95rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 34%, var(--hs-line));
    border-radius: 0.55rem;
    background:
      radial-gradient(
        86% 82% at 92% 2%,
        color-mix(in oklab, var(--hs-rim) 24%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(158deg, #171c26 0%, #0c0f15 62%, #080a0e 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 22px 44px -30px rgb(0 0 0 / 0.92);
    isolation: isolate;
  }

  .hs-prospect-card-bg {
    position: absolute;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-prospect-card-bg span {
    position: absolute;
    right: -0.15rem;
    bottom: -1.8rem;
    color: rgb(255 255 255 / 0.045);
    font-family: var(--hs-font-display);
    font-size: 11rem;
    font-weight: 800;
    line-height: 0.8;
    letter-spacing: -0.04em;
    user-select: none;
  }

  .hs-prospect-card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.7rem;
  }

  .hs-prospect-kicker {
    margin: 0;
    color: var(--hs-rim-text);
    font-size: 0.68rem;
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: 0.025em;
    text-transform: uppercase;
  }

  .hs-prospect-name {
    margin: 0.24rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.8rem, 2.8vw, 2.3rem);
    font-weight: 800;
    line-height: 0.9;
    letter-spacing: -0.01em;
    text-transform: uppercase;
  }

  .hs-prospect-archetype {
    margin: 0.3rem 0 0;
    color: var(--hs-muted);
    font-size: 0.74rem;
    font-weight: 500;
  }

  .hs-prospect-ovr {
    display: grid;
    flex: none;
    justify-items: end;
    gap: 0.08rem;
    text-align: right;
  }

  .hs-prospect-ovr span {
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.045em;
    text-transform: uppercase;
  }

  .hs-prospect-ovr strong {
    color: #ffffff;
    font-family: var(--hs-font-display);
    font-size: clamp(3.1rem, 5.2vw, 4rem);
    font-weight: 800;
    line-height: 0.78;
    letter-spacing: -0.02em;
    text-shadow: 0 10px 26px rgb(0 0 0 / 0.5);
    font-variant-numeric: tabular-nums;
  }

  .hs-prospect-card-body {
    display: grid;
    grid-template-columns: 7.7rem minmax(0, 1fr);
    gap: 0.8rem;
    align-items: stretch;
    min-width: 0;
  }

  .hs-prospect-card-portrait {
    position: relative;
    display: grid;
    align-content: end;
    justify-items: center;
    min-height: 11rem;
    padding: 0.3rem 0.25rem 0.45rem;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 24%, var(--hs-line));
    border-radius: 0.5rem;
    background:
      radial-gradient(
        76% 62% at 50% 22%,
        color-mix(in oklab, var(--hs-rim) 38%, #2a3344) 0%,
        transparent 74%
      ),
      linear-gradient(180deg, #1b2230 0%, #0b0e14 100%);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.09);
    overflow: hidden;
  }

  .hs-prospect-card-portrait::before {
    content: '';
    position: absolute;
    top: 0.5rem;
    left: 50%;
    width: 5.2rem;
    height: 5.2rem;
    border: 1px solid rgb(255 255 255 / 0.1);
    border-radius: 999px;
    transform: translateX(-50%);
    box-shadow: 0 0 0 0.55rem rgb(255 255 255 / 0.035);
    pointer-events: none;
  }

  .hs-prospect-card-portrait-inner {
    position: relative;
    z-index: 1;
    width: 6.8rem;
    height: 9.8rem;
  }

  .hs-prospect-card-stamp {
    position: absolute;
    z-index: 2;
    right: 0.35rem;
    bottom: 0.4rem;
    left: 0.35rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    padding: 0.18rem 0.35rem;
    border: 1px solid color-mix(in oklab, var(--hs-good) 58%, transparent);
    border-radius: 999px;
    background: rgb(7 12 10 / 0.88);
    color: #a4efc1;
    font-size: 0.58rem;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
  }

  .hs-prospect-card-detail {
    display: grid;
    align-content: center;
    gap: 0.7rem;
    min-width: 0;
  }

  .hs-prospect-range {
    display: grid;
    gap: 0.34rem;
    min-width: 0;
  }

  .hs-prospect-range-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 600;
  }

  .hs-prospect-range-head strong {
    color: var(--hs-ink);
    font-size: 0.72rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-prospect-range-labels {
    display: flex;
    justify-content: space-between;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .hs-prospect-range-labels span:nth-child(2) {
    color: var(--hs-ink);
  }

  .hs-prospect-skills {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.28rem;
  }

  .hs-prospect-skill {
    display: grid;
    place-items: center;
    gap: 0.08rem;
    padding: 0.3rem 0.14rem 0.28rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.32rem;
    background: rgb(7 9 14 / 0.52);
  }

  .hs-prospect-skill span {
    color: var(--hs-muted);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.055em;
  }

  .hs-prospect-skill strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.08rem;
    font-weight: 800;
    line-height: 1;
  }

  .hs-prospect-blurb {
    margin: 0;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
    color: #c2c9d5;
    font-size: 0.76rem;
    line-height: 1.55;
  }

  .hs-prospect-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
  }

  .hs-prospect-actions-note {
    color: var(--hs-muted);
    font-size: 0.69rem;
    font-weight: 500;
  }

  .hs-prospect-actions-note strong {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-draft-aside-empty {
    display: grid;
    gap: 0.3rem;
    padding: 1rem;
    border: 1px dashed var(--hs-line);
    border-radius: 0.5rem;
    background: rgb(8 10 15 / 0.45);
  }

  .hs-draft-aside :global(.hs-draft-ticker) {
    background: linear-gradient(180deg, rgb(19 23 31 / 0.88) 0%, rgb(10 12 17 / 0.9) 100%);
  }

  .hs-draft-ticker-list {
    display: grid;
    gap: 0.2rem;
    max-height: 14rem;
    overflow-y: auto;
  }

  .hs-draft-ticker-row {
    display: grid;
    grid-template-columns: 2rem 1.85rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    padding: 0.3rem 0.4rem;
    border: 1px solid transparent;
    border-radius: 0.3rem;
    background: rgb(7 9 14 / 0.46);
    animation: hs-draft-row-in 240ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }

  @keyframes hs-draft-row-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .hs-draft-ticker-row[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-rim) 42%, transparent);
    background: color-mix(in oklab, var(--hs-rim) 14%, rgb(7 9 14 / 0.7));
  }

  .hs-draft-ticker-pick {
    color: var(--hs-muted);
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-draft-ticker-avatar {
    display: block;
    width: 1.85rem;
    height: 1.85rem;
    padding: 0.08rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 999px;
    background: #1a202b;
    overflow: hidden;
  }

  .hs-draft-ticker-copy {
    display: grid;
    gap: 0.03rem;
    min-width: 0;
    line-height: 1.15;
  }

  .hs-draft-ticker-copy strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.73rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-draft-ticker-copy span {
    color: var(--hs-muted);
    font-size: 0.62rem;
    font-weight: 500;
  }

  .hs-draft-ticker-team {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.9rem;
    font-weight: 800;
    letter-spacing: 0.02em;
  }

  .hs-draft-complete {
    display: grid;
    gap: 0.85rem;
    min-width: 0;
  }

  .hs-draft-complete-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.8rem;
    padding: 0.95rem 1rem;
    border: 1px solid color-mix(in oklab, var(--hs-good) 34%, var(--hs-line));
    border-radius: 0.5rem;
    background:
      radial-gradient(
        78% 170% at 0% 50%,
        color-mix(in oklab, var(--hs-good) 16%, transparent) 0%,
        transparent 66%
      ),
      rgb(10 13 18 / 0.85);
  }

  .hs-draft-complete-kicker {
    color: #8ee6b2;
  }

  .hs-draft-complete-title {
    margin: 0.2rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.6rem, 2.8vw, 2.1rem);
    font-weight: 800;
    line-height: 0.96;
    text-transform: uppercase;
  }

  .hs-draft-complete-copy {
    margin: 0.3rem 0 0;
    color: var(--hs-muted);
    font-size: 0.78rem;
  }

  .hs-draft-recap-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.3rem;
    max-height: 30rem;
    overflow-y: auto;
  }

  .hs-draft-recap-row {
    display: grid;
    grid-template-columns: 2.1rem 2.35rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.5rem;
    padding: 0.42rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.35rem;
    background: rgb(8 10 15 / 0.52);
    animation: hs-draft-row-in 240ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }

  .hs-draft-recap-row[data-user='true'] {
    border-color: color-mix(in oklab, var(--hs-rim) 54%, transparent);
    background: color-mix(in oklab, var(--hs-rim) 13%, rgb(8 10 15 / 0.64));
  }

  .hs-draft-recap-pick {
    color: var(--hs-muted);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-draft-recap-avatar {
    display: block;
    width: 2.35rem;
    height: 2.35rem;
    padding: 0.1rem;
    border: 1px solid rgb(243 241 235 / 0.14);
    border-radius: 999px;
    background: #1a202b;
    overflow: hidden;
  }

  .hs-draft-recap-copy {
    display: grid;
    gap: 0.04rem;
    min-width: 0;
    line-height: 1.15;
  }

  .hs-draft-recap-copy strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.77rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-draft-recap-copy span {
    color: var(--hs-muted);
    font-size: 0.64rem;
    font-weight: 500;
  }

  .hs-draft-recap-team {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.9rem;
    font-weight: 800;
    letter-spacing: 0.02em;
  }

  @keyframes hs-draft-bell {
    0%,
    100% {
      transform: rotate(0deg);
    }
    8% {
      transform: rotate(-10deg);
    }
    16% {
      transform: rotate(9deg);
    }
    24% {
      transform: rotate(-6deg);
    }
    32% {
      transform: rotate(0deg);
    }
  }

  @media (max-width: 960px) {
    .hs-draft-board-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-draft-prospect-list {
      max-height: 27rem;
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

  /* Broadcast scout report: lower-third chips, meters, and combine strip,
     tinted by the franchise rim color like the pick card above. */
  .hs-scout-report {
    display: grid;
    gap: 0.55rem;
    padding-top: 0.7rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-scout-report-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem 0.6rem;
    color: var(--hs-rim-text);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-scout-report-head span[data-confidence] {
    padding: 0.12rem 0.45rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-muted);
    letter-spacing: 0.02em;
    text-transform: none;
  }

  .hs-scout-report-head span[data-confidence='verified'] {
    border-color: color-mix(in oklab, var(--hs-good) 50%, transparent);
    color: #8ee6b2;
  }

  .hs-scout-report-origin {
    margin: 0;
    color: #c2c9d5;
    font-size: 0.76rem;
    line-height: 1.45;
  }

  .hs-scout-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .hs-scout-chip {
    padding: 0.16rem 0.5rem;
    border-radius: 999px;
    font-size: 0.68rem;
    font-weight: 600;
    line-height: 1.3;
  }

  .hs-scout-chip[data-kind='strength'] {
    border: 1px solid color-mix(in oklab, var(--hs-rim) 55%, transparent);
    background: color-mix(in oklab, var(--hs-rim) 16%, transparent);
    color: #dbeafe;
  }

  .hs-scout-chip[data-kind='weakness'] {
    border: 1px solid rgb(239 77 77 / 0.35);
    background: rgb(239 77 77 / 0.1);
    color: #fca5a5;
  }

  .hs-scout-swing {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.5rem;
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.74rem;
  }

  .hs-scout-swing strong {
    color: var(--hs-ink);
  }

  .hs-scout-traits {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .hs-scout-traits span {
    padding: 0.08rem 0.4rem;
    border: 1px dashed color-mix(in oklab, var(--hs-gold) 55%, transparent);
    border-radius: 999px;
    color: var(--hs-gold-bright);
    font-size: 0.64rem;
    font-weight: 700;
  }

  .hs-scout-meters {
    display: grid;
    gap: 0.4rem;
  }

  .hs-scout-meter {
    display: grid;
    grid-template-columns: 5.6rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.55rem;
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
  }

  .hs-scout-meter strong {
    color: var(--hs-ink);
    font-size: 0.7rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .hs-scout-meter-bar {
    height: 0.42rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.1);
    overflow: hidden;
  }

  .hs-scout-meter-bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hs-rim-2), var(--hs-rim));
    transition: width 300ms var(--hs-ease-out, ease);
  }

  .hs-scout-health {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hs-scout-health-label {
    display: inline-block;
    margin-right: 0.35rem;
    padding: 0.1rem 0.45rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-ink);
    font-size: 0.64rem;
    font-weight: 700;
    text-transform: capitalize;
  }

  .hs-scout-health-label[data-risk='major-red-flag'],
  .hs-scout-health-label[data-risk='recurrent'] {
    border-color: rgb(239 77 77 / 0.5);
    background: rgb(239 77 77 / 0.12);
    color: #fca5a5;
  }

  .hs-scout-health-label[data-risk='clean'] {
    border-color: color-mix(in oklab, var(--hs-good) 45%, transparent);
    color: #8ee6b2;
  }

  .hs-combine-strip {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.3rem;
  }

  .hs-combine-strip > span {
    display: grid;
    place-items: center;
    gap: 0.05rem;
    padding: 0.32rem 0.15rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.32rem;
    background: rgb(7 9 14 / 0.55);
  }

  .hs-combine-strip em {
    color: var(--hs-muted);
    font-size: 0.56rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-combine-strip strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 0.95rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-scout-confidence {
    margin: 0;
    color: var(--hs-dim);
    font-size: 0.68rem;
    line-height: 1.45;
  }

  .hs-row-health-flag {
    color: #fca5a5;
    font-weight: 700;
    text-transform: capitalize;
  }

  .hs-udfa-deck {
    display: grid;
    gap: 0.7rem;
    padding: 0.9rem 0.95rem;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 34%, var(--hs-line));
    border-radius: 0.5rem;
    background:
      radial-gradient(
        80% 120% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 16%, transparent),
        transparent 65%
      ),
      linear-gradient(180deg, rgb(19 23 31 / 0.88), rgb(10 12 17 / 0.9));
  }

  .hs-udfa-head {
    min-width: 0;
  }

  .hs-udfa-title {
    margin: 0.16rem 0 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-udfa-sub {
    margin: 0.3rem 0 0;
    max-width: 44rem;
    color: var(--hs-muted);
    font-size: 0.76rem;
    line-height: 1.5;
  }

  .hs-udfa-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.4rem;
  }

  .hs-udfa-row {
    display: grid;
    grid-template-columns: 2.6rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.6rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.42rem;
    background: rgb(8 10 15 / 0.55);
  }

  .hs-udfa-row[data-signed='true'] {
    border-color: color-mix(in oklab, var(--hs-good) 45%, transparent);
  }

  .hs-udfa-avatar {
    display: block;
    width: 2.6rem;
    height: 2.6rem;
    padding: 0.1rem;
    border: 1px solid rgb(243 241 235 / 0.16);
    border-radius: 999px;
    background: radial-gradient(circle at 38% 26%, #303a4c, #10141c 86%);
    overflow: hidden;
  }

  .hs-udfa-copy {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
    color: var(--hs-muted);
    font-size: 0.7rem;
    line-height: 1.35;
  }

  .hs-udfa-copy strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-size: 0.84rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-udfa-line[data-standout='true'] {
    color: var(--hs-gold-bright);
    font-weight: 700;
  }

  .hs-udfa-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    justify-content: flex-end;
  }

  @media (max-width: 760px) {
    .hs-udfa-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 480px) {
    .hs-scout-meter {
      grid-template-columns: 4.6rem minmax(0, 1fr) auto;
    }

    .hs-combine-strip {
      grid-template-columns: repeat(5, minmax(0, 1fr));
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

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-draft-board {
      gap: 1.037rem;
    }
    .hs-draft-status {
      gap: 0.854rem 1.22rem;
      padding: 0.854rem 1.037rem;
    }
    .hs-draft-status-main {
      gap: 0.793rem;
    }
    .hs-draft-status-icon {
      width: 2.604rem;
      height: 2.604rem;
    }
    .hs-draft-status-kicker {
      font-size: 0.8636rem;
    }
    .hs-draft-status-side {
      gap: 0.671rem 0.976rem;
    }
    .hs-draft-status-next {
      gap: 0.366rem;
      padding: 0.2928rem 0.671rem;
      font-size: 0.8763rem;
    }
    .hs-draft-workouts {
      gap: 0.488rem;
      padding: 0.2928rem 0.671rem;
      font-size: 0.8763rem;
    }
    .hs-draft-workout-pips {
      gap: 0.2196rem;
    }
    .hs-draft-board-grid {
      gap: 1.159rem;
    }
    .hs-draft-pool {
      gap: 0.793rem;
      padding: 0.976rem;
    }
    .hs-draft-pool-head {
      gap: 0.854rem;
      padding: 0 0.183rem;
    }
    .hs-draft-panel-kicker,
    .hs-draft-complete-kicker {
      font-size: 0.8636rem;
    }
    .hs-draft-panel-title {
      font-size: 1.605rem;
    }
    .hs-draft-pool-count {
      font-size: 0.889rem;
    }
    .hs-draft-prospect-list {
      gap: 0.366rem;
      padding-right: 0.2196rem;
    }
    .hs-prospect-row {
      gap: 0.854rem;
      padding: 0.61rem 0.732rem 0.61rem 0.61rem;
    }
    .hs-prospect-row-avatar {
      width: 3.534rem;
      height: 3.534rem;
      padding: 0.1464rem;
    }
    .hs-prospect-row-body {
      gap: 0.3416rem;
    }
    .hs-prospect-row-title {
      gap: 0.366rem 0.488rem;
    }
    .hs-prospect-row-title strong {
      font-size: 1.0492rem;
    }
    .hs-prospect-pos {
      padding: 0.122rem 0.4148rem;
      font-size: 0.8184rem;
    }
    .hs-prospect-worked {
      padding: 0.122rem 0.4392rem;
      font-size: 0.792rem;
    }
    .hs-prospect-row-meta {
      font-size: 0.8509rem;
    }
    .hs-prospect-row-ovr {
      gap: 0.0244rem;
    }
    .hs-prospect-row-ovr strong {
      font-size: 1.819rem;
    }
    .hs-prospect-row-ovr em {
      font-size: 0.726rem;
    }
    .hs-draft-list-note {
      padding: 0 0.183rem;
      font-size: 0.8509rem;
    }
    .hs-draft-empty {
      gap: 0.366rem;
      padding: 2.44rem 1.22rem;
    }
    .hs-draft-aside {
      gap: 0.854rem;
    }
    .hs-prospect-card {
      gap: 0.915rem;
      padding: 1.098rem 1.159rem 1.159rem;
    }
    .hs-prospect-card-head {
      gap: 0.854rem;
    }
    .hs-prospect-kicker {
      font-size: 0.8636rem;
    }
    .hs-prospect-archetype {
      font-size: 0.9398rem;
    }
    .hs-prospect-ovr {
      gap: 0.0976rem;
    }
    .hs-prospect-ovr span {
      font-size: 0.8184rem;
    }
    .hs-prospect-card-body {
      gap: 0.976rem;
    }
    .hs-prospect-card-portrait {
      padding: 0.366rem 0.305rem 0.549rem;
    }
    .hs-prospect-card-portrait::before {
      width: 6.448rem;
      height: 6.448rem;
    }
    .hs-prospect-card-portrait-inner {
      width: 8.432rem;
    }
    .hs-prospect-card-stamp {
      gap: 0.305rem;
      padding: 0.2196rem 0.427rem;
      font-size: 0.7656rem;
    }
    .hs-prospect-card-detail {
      gap: 0.854rem;
    }
    .hs-prospect-range {
      gap: 0.4148rem;
    }
    .hs-prospect-range-head {
      gap: 0.61rem;
      font-size: 0.8636rem;
    }
    .hs-prospect-range-head strong {
      font-size: 0.9144rem;
    }
    .hs-prospect-range-labels {
      gap: 0.488rem;
      font-size: 0.8184rem;
    }
    .hs-prospect-skills {
      gap: 0.3416rem;
    }
    .hs-prospect-skill {
      gap: 0.0976rem;
      padding: 0.366rem 0.1708rem 0.3416rem;
    }
    .hs-prospect-skill span {
      font-size: 0.6864rem;
    }
    .hs-prospect-skill strong {
      font-size: 1.2096rem;
    }
    .hs-prospect-blurb {
      padding-top: 0.793rem;
      font-size: 0.9272rem;
    }
    .hs-prospect-actions {
      gap: 0.549rem;
    }
    .hs-prospect-actions-note {
      font-size: 0.8763rem;
    }
    .hs-draft-aside-empty {
      gap: 0.366rem;
      padding: 1.22rem;
    }
    .hs-draft-ticker-list {
      gap: 0.244rem;
    }
    .hs-draft-ticker-row {
      gap: 0.549rem;
      padding: 0.366rem 0.488rem;
    }
    .hs-draft-ticker-pick {
      font-size: 1.121rem;
    }
    .hs-draft-ticker-avatar {
      width: 2.294rem;
      height: 2.294rem;
      padding: 0.0976rem;
    }
    .hs-draft-ticker-copy {
      gap: 0.0366rem;
    }
    .hs-draft-ticker-copy strong {
      font-size: 0.9271rem;
    }
    .hs-draft-ticker-copy span {
      font-size: 0.8184rem;
    }
    .hs-draft-ticker-team {
      font-size: 1.062rem;
    }
    .hs-draft-complete {
      gap: 1.037rem;
    }
    .hs-draft-complete-head {
      gap: 0.976rem;
      padding: 1.159rem 1.22rem;
    }
    .hs-draft-complete-copy {
      font-size: 0.9516rem;
    }
    .hs-draft-recap-grid {
      gap: 0.366rem;
    }
    .hs-draft-recap-row {
      gap: 0.61rem;
      padding: 0.5124rem 0.61rem;
    }
    .hs-draft-recap-pick {
      font-size: 1.239rem;
    }
    .hs-draft-recap-avatar {
      width: 2.914rem;
      height: 2.914rem;
      padding: 0.122rem;
    }
    .hs-draft-recap-copy {
      gap: 0.0488rem;
    }
    .hs-draft-recap-copy strong {
      font-size: 0.9394rem;
    }
    .hs-draft-recap-copy span {
      font-size: 0.8128rem;
    }
    .hs-draft-recap-team {
      gap: 0.366rem;
      font-size: 1.062rem;
    }
  }
</style>
