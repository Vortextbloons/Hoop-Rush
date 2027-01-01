<script lang="ts">
  import { untrack } from 'svelte';
  import {
    UNIVERSE_GAME_PLAN_PREPS,
    UNIVERSE_GAME_PLAN_SCHEMES,
    SCHEME_DEFINITIONS,
    bestPrepFor,
    universeCoachingIdentityFor,
    universeTeamSchemeFor,
    universeTeamSchemeFitFor,
    opponentTendencyProfile,
    prepDescription,
    universeAvailableRosterForProfile,
    prepEdgeFor,
    prepLabel,
    recommendedUniverseScheme,
    teamSchemeFit,
    playerSchemeFit,
    type UniverseGamePlanSchemeId,
  } from '@hoop-rush/engine';
  import type { FranchisePrepId, FranchiseSchemeId, UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import { Brain, Check, Crosshair, Dumbbell, Hand, Save, Shield, Undo2, Waypoints, Zap } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { trackStickyControlHeight } from '#lib/actions/bottom-chrome.js';
  import Button from '#lib/components/ui/Button.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { buildUniverseCalendar } from './universe-calendar.js';
  import { useUniverseController } from './universe-context.js';
  import { userRosterOf } from './universe-presentation.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
  const roster = $derived(userRosterOf(run));

  const schemeIcons: Record<UniverseGamePlanSchemeId, typeof Brain> = {
    'pace-and-space': Zap,
    'grit-and-grind': Shield,
    heliocentric: Brain,
    'motion-read-react': Waypoints,
    'inside-out': Dumbbell,
  };
  const prepIcons: Record<(typeof UNIVERSE_GAME_PLAN_PREPS)[number], typeof Brain> = {
    'blitz-the-alpha': Zap,
    'stay-home-on-shooters': Shield,
    'pack-the-paint': Hand,
    'attack-weak-link': Crosshair,
  };

  function asValidatedScheme(schemeId: FranchiseSchemeId | undefined): UniverseGamePlanSchemeId {
    if (schemeId !== undefined && (UNIVERSE_GAME_PLAN_SCHEMES as readonly string[]).includes(schemeId)) {
      return schemeId as UniverseGamePlanSchemeId;
    }
    return recommendedUniverseScheme(roster);
  }

  let schemeId = $state<UniverseGamePlanSchemeId>(untrack(() => asValidatedScheme(run.coaching.schemeId)));
  let prepId = $state<FranchisePrepId | ''>(untrack(() => run.coaching.prepId ?? ''));
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let announcement = $state('');

  const recommended = $derived(recommendedUniverseScheme(roster));
  const schemeFits = $derived(
    Object.fromEntries(UNIVERSE_GAME_PLAN_SCHEMES.map((id) => [id, teamSchemeFit(roster, id).fit])) as Record<
      UniverseGamePlanSchemeId,
      number
    >,
  );
  const savedScheme = $derived(run.coaching.schemeId);
  const savedPrep = $derived(run.coaching.prepId);
  const dirty = $derived(schemeId !== savedScheme || (prepId === '' ? undefined : prepId) !== savedPrep);

  const nextOpponent = $derived.by((): { readonly team: FranchiseUniverseTeam; readonly isHome: boolean } | null => {
    if (run.phase === 'regular-season') {
      const next = buildUniverseCalendar(run).nextGame;
      if (next === null) return null;
      const team = run.teams.find((entry) => entry.teamId === next.opponentTeamId);
      if (team === undefined) return null;
      return { team, isHome: next.isHome === true };
    }
    if (run.phase === 'playoffs' && run.playoffs !== null) {
      for (const series of [...run.playoffs.series].reverse()) {
        if (series.highTeamId !== run.userTeamId && series.lowTeamId !== run.userTeamId) continue;
        const highWins = series.games.filter((game) => game.winnerTeamId === series.highTeamId).length;
        const lowWins = series.games.filter((game) => game.winnerTeamId === series.lowTeamId).length;
        if (highWins >= 4 || lowWins >= 4) continue;
        const opponentId = series.highTeamId === run.userTeamId ? series.lowTeamId : series.highTeamId;
        const team = run.teams.find((entry) => entry.teamId === opponentId);
        if (team === undefined) return null;
        return { team, isHome: series.highTeamId === run.userTeamId };
      }
    }
    return null;
  });

  const opponentRoster = $derived(nextOpponent === null ? [] : run.players.filter((player) => player.teamId === nextOpponent.team.teamId));
  // Prep is built for the rotation that will actually play: injured or
  // resting stars are out of the tendency read (engine §2.4 fix).
  const opponentProfile = $derived.by(() => {
    if (nextOpponent === null) return null;
    const dayOffset =
      run.phase === 'regular-season'
        ? (buildUniverseCalendar(run).nextGame?.dayOffset ?? 0)
        : run.season.games.reduce((max, game) => Math.max(max, game.dayOffset), 0);
    return opponentTendencyProfile(universeAvailableRosterForProfile(run, nextOpponent.team.teamId, opponentRoster, dayOffset));
  });
  // Playoff series adjustment: what the last meeting against this
  // opponent actually did to you, from its recorded box score.
  const seriesAdjustment = $derived.by((): string | null => {
    if (nextOpponent === null || run.phase !== 'playoffs') return null;
    const meetings = run.season.games.filter(
      (game) =>
        game.phase === 'playoff' &&
        ((game.homeTeamId === run.userTeamId && game.awayTeamId === nextOpponent.team.teamId) ||
          (game.awayTeamId === run.userTeamId && game.homeTeamId === nextOpponent.team.teamId)),
    );
    const last = meetings.at(-1);
    if (last === undefined || last.boxScore === undefined) return null;
    const oppLines = last.boxScore.filter((line) => line.teamId === nextOpponent.team.teamId);
    const top = [...oppLines].sort((a, b) => b.points - a.points)[0];
    if (top === undefined) return null;
    const userPts = last.homeTeamId === run.userTeamId ? last.homePoints : last.awayPoints;
    const oppPts = last.homeTeamId === run.userTeamId ? last.awayPoints : last.homePoints;
    const cameFrom = last.homeTeamId === run.userTeamId ? 'at home' : 'on the road';
    return `Last meeting ${cameFrom}: ${top.displayName} went for ${String(top.points)} PTS · ${String(top.rebounds)} REB · ${String(top.assists)} AST in the ${userPts > oppPts ? 'win' : 'loss'} (${String(userPts)}–${String(oppPts)}). Adjust the prep below before Game ${String(meetings.length + 1)}.`;
  });
  const opponentBestPrep = $derived(opponentProfile === null ? null : bestPrepFor(opponentProfile).prepId);
  const opponentScheme = $derived.by(() => {
    if (nextOpponent === null) return null;
    const scheme = universeTeamSchemeFor(run, nextOpponent.team.teamId);
    const fit = universeTeamSchemeFitFor(run, nextOpponent.team.teamId).fit;
    const identity = universeCoachingIdentityFor(run, nextOpponent.team.teamId);
    return { scheme, fit, identity };
  });
  // Tactical preview for the selected system: real fit components and the
  // players who fit / fight the identity most (engine playerSchemeFit).
  const selectedBreakdown = $derived(teamSchemeFit(roster, schemeId));
  const selectedDefinition = $derived(SCHEME_DEFINITIONS[schemeId]);
  const bestFitPlayers = $derived.by(() =>
    [...roster]
      .map((player) => ({ player, fit: Math.round(playerSchemeFit(player, schemeId)) }))
      .sort((left, right) => right.fit - left.fit)
      .slice(0, 3),
  );
  const toughestFitPlayer = $derived.by(() => {
    const rotation = [...roster].sort((a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating).slice(0, 10);
    const mapped = rotation.map((player) => ({ player, fit: Math.round(playerSchemeFit(player, schemeId)) }));
    mapped.sort((left, right) => left.fit - right.fit);
    return mapped[0] ?? null;
  });
  // Court-zone emphasis follows the system's declared offensive identity.
  const zoneEmphasis = $derived.by(() => {
    switch (selectedDefinition.tactics.offense) {
      case 'perimeter':
        return { paint: 0.15, midrange: 0.3, arc: 0.85, corner: 0.7 };
      case 'interior':
        return { paint: 0.9, midrange: 0.35, arc: 0.35, corner: 0.25 };
      case 'ball-movement':
        return { paint: 0.4, midrange: 0.55, arc: 0.55, corner: 0.5 };
      default:
        return { paint: 0.5, midrange: 0.45, arc: 0.45, corner: 0.4 };
    }
  });
  const opponentDangerPlayer = $derived.by(() => {
    if (nextOpponent === null) return null;
    const dayOffset =
      run.phase === 'regular-season'
        ? (buildUniverseCalendar(run).nextGame?.dayOffset ?? 0)
        : run.season.games.reduce((max, game) => Math.max(max, game.dayOffset), 0);
    const available = universeAvailableRosterForProfile(run, nextOpponent.team.teamId, opponentRoster, dayOffset);
    const sorted = [...available].sort(
      (a, b) => b.tendencies.usageRate - a.tendencies.usageRate || b.summaryRatings.overallRating - a.summaryRatings.overallRating,
    );
    return sorted[0] ?? null;
  });

  const prepRows = $derived.by(() => {
    if (opponentProfile === null) return [];
    return UNIVERSE_GAME_PLAN_PREPS.map((id) => ({
      id,
      label: prepLabel(id),
      description: prepDescription(id),
      edge: prepEdgeFor(id, opponentProfile),
      isBest: id === opponentBestPrep,
    })).sort((left, right) => right.edge - left.edge || left.label.localeCompare(right.label));
  });

  function selectScheme(next: UniverseGamePlanSchemeId): void {
    schemeId = next;
    error = null;
    announcement = `${SCHEME_DEFINITIONS[next].label} selected. Save the game plan to install it.`;
  }

  function selectPrep(next: FranchisePrepId | ''): void {
    prepId = next;
    error = null;
    announcement = next === '' ? 'Pre-game prep set to automatic.' : `${prepLabel(next)} selected. Save the game plan to lock it in.`;
  }

  function discard(): void {
    if (controller.busy) return;
    schemeId = asValidatedScheme(run.coaching.schemeId);
    prepId = run.coaching.prepId ?? '';
    error = null;
    notice = null;
    announcement = 'Unsaved War Room changes discarded.';
  }

  async function save(): Promise<void> {
    if (controller.busy || !dirty) return;
    error = null;
    notice = null;
    const ok = await controller.dispatch(
      { type: 'set-hot-seat-coaching', schemeId, prepId: prepId === '' ? null : prepId },
      { busyLabel: 'Saving game plan…', successPrefix: 'Game plan saved.' },
    );
    if (ok) {
      notice = 'Game plan saved. It applies from your next game.';
      announcement = notice;
    } else {
      error = controller.error ?? controller.notice?.text ?? 'Game plan could not be saved. Try again.';
    }
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  <Panel as="section" padding="md" class="hs-glass hs-glass-rim wr-panel grid content-start gap-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h3 class="wr-title font-display font-extrabold leading-none uppercase">Game Plan</h3>
        <p class="wr-sub text-[var(--hs-muted)] hs-type-ui">
          Your system and the pre-game counter for the next opponent. Staff handle timeouts, closing fives, and challenges in-game.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        {#if dirty}
          <Button size="sm" tone="ghost" class="hs-fade-enter" disabled={controller.busy} onclick={discard}>
            <Undo2 size={14} aria-hidden="true" /> Discard
          </Button>
        {/if}
        <Button size="sm" tone={dirty ? 'primary' : 'secondary'} disabled={controller.busy || !dirty} onclick={() => void save()}>
          <Save size={14} aria-hidden="true" /> Save game plan
        </Button>
      </div>
    </div>

    <div class="wr-status">
      <span
        class="wr-status-chip inline-flex items-center text-[var(--hs-muted)] font-mono hs-type-micro font-bold uppercase"
        data-unsaved={dirty ? 'true' : undefined}
        role="status"
      >
        {dirty ? 'Unsaved changes' : 'Saved plan'}
      </span>
      {#if notice !== null}
        <span class="wr-notice" role="status">{notice}</span>
      {:else if dirty}
        <span>Save to install the system and prep from your next game.</span>
      {:else}
        <span>Active for your next game.</span>
      {/if}
    </div>

    {#if error !== null}
      <Alert tone="danger" title="Game plan not saved">{error}</Alert>
    {/if}

    <StatGrid columns={3} mobile={1} gap="sm" class="wr-summary" aria-label="Current game plan">
      <StatTile
        label="System"
        value={SCHEME_DEFINITIONS[schemeId].label}
        note={`${schemeFits[schemeId]} roster fit`}
        size="md"
        surface="tile"
      />
      <StatTile
        label="Pre-game prep"
        value={prepId === '' ? 'Auto (staff choice)' : prepLabel(prepId)}
        note={prepId === '' ? 'Staff picks the best available look' : 'Locked for the next game'}
        size="md"
        surface="tile"
      />
      <StatTile
        label="Next opponent"
        value={nextOpponent === null ? 'Offseason' : `${nextOpponent.isHome ? 'vs' : '@'} ${nextOpponent.team.abbreviation}`}
        note={nextOpponent === null
          ? 'Prep board unlocks when the next matchup is set'
          : opponentScheme !== null
            ? `Likely ${SCHEME_DEFINITIONS[opponentScheme.scheme].label} · ${opponentScheme.fit} fit`
            : 'Scouting report'}
        size="md"
        surface="tile"
      />
    </StatGrid>

    <div class="wr-layout">
      <section class="wr-block" aria-label="Team system">
        <div class="wr-block-head">
          <div>
            <h4 class="wr-block-title font-display font-extrabold leading-none uppercase">Your system</h4>
          </div>
          {#if recommended !== schemeId}
            <Button size="sm" tone="secondary" disabled={controller.busy} onclick={() => selectScheme(recommended)}>
              Apply recommended: {SCHEME_DEFINITIONS[recommended].label}
            </Button>
          {:else}
            <span class="text-[var(--hs-muted)] hs-type-label">Recommended for this roster</span>
          {/if}
        </div>

        <div class="wr-scheme-grid" role="group" aria-label="Choose team scheme">
          {#each UNIVERSE_GAME_PLAN_SCHEMES as option (option)}
            {@const definition = SCHEME_DEFINITIONS[option]}
            {@const Icon = schemeIcons[option]}
            {@const selected = schemeId === option}
            {@const fit = schemeFits[option]}
            <Button
              variant="surface"
              class="wr-scheme-card"
              aria-pressed={selected}
              disabled={controller.busy}
              onclick={() => selectScheme(option)}
              data-selected={selected ? 'true' : undefined}
            >
              <span class="wr-card-top">
                <span class="wr-card-icon grid place-items-center flex-none text-[var(--hs-ink)]" aria-hidden="true"
                  ><Icon size={18} /></span
                >
                <span class="wr-card-badges">
                  {#if option === recommended}
                    <Badge tone="positive">Best fit</Badge>
                  {/if}
                  {#if selected}
                    <span class="wr-selected-check" aria-hidden="true"><Check size={13} /></span>
                  {/if}
                </span>
              </span>
              <strong>{definition.label}</strong>
              <span class="wr-card-tagline">{definition.tagline}</span>
              <span class="wr-fit-row">
                <Meter value={fit} size="sm" tone="primary" />
                <span class="wr-fit-value">{fit} fit</span>
              </span>
              <span class="flex flex-wrap gap-1">
                <span class="wr-trait good">+ {definition.strengths[0]}</span>
                <span class="wr-trait bad">− {definition.tradeoffs[0]}</span>
              </span>
            </Button>
          {/each}
        </div>
      </section>

      <aside class="wr-scout" aria-label="Opponent scouting report">
        {#if nextOpponent !== null && opponentProfile !== null && opponentScheme !== null}
          <div class="wr-scout-head">
            <h4 class="wr-block-title font-display font-extrabold leading-none uppercase">
              {nextOpponent.isHome ? 'vs' : '@'}
              {nextOpponent.team.displayName}
            </h4>
            <p class="wr-scout-identity m-0 text-[var(--hs-muted)] hs-type-label">
              Opposing staff: <strong>{opponentScheme.identity.label}</strong> · installed {SCHEME_DEFINITIONS[opponentScheme.scheme].label} ({opponentScheme.fit}
              fit)
            </p>
          </div>

          <div class="wr-threat-list" aria-label="Opponent tendencies">
            {#each [['Alpha', opponentProfile.alpha], ['Shooting', opponentProfile.shooting], ['Paint', opponentProfile.paint], ['Weak link', opponentProfile.weakLink]] as const as [label, value] (label)}
              <div class="wr-threat-row grid items-center text-[var(--hs-muted)] hs-type-label">
                <span>{label}</span>
                <Meter value={value * 100} size="sm" tone="primary" />
                <strong>{Math.round(value * 100)}</strong>
              </div>
            {/each}
          </div>

          {#if opponentDangerPlayer !== null}
            <div class="wr-danger">
              <span class="wr-danger-label">Most dangerous</span>
              <strong>{opponentDangerPlayer.displayName}</strong>
              <span class="wr-danger-meta">
                {Math.round(opponentDangerPlayer.tendencies.usageRate)}% usage · {Math.round(
                  opponentDangerPlayer.summaryRatings.overallRating,
                )} OVR
              </span>
              <Button size="sm" tone="ghost" onclick={() => controller.openPlayerProfile(opponentDangerPlayer.playerId)}>Scout him</Button>
            </div>
          {/if}

          <div class="wr-scout-callout">
            <span class="wr-danger-label">Opponent leans on</span>
            <strong class="wr-threat-name text-[var(--hs-ink)] font-display hs-type-subhead font-extrabold uppercase">
              {opponentProfile.primaryThreat === 'weak-link'
                ? 'Weak-link hunting'
                : opponentProfile.primaryThreat === 'alpha'
                  ? 'Alpha creation'
                  : opponentProfile.primaryThreat === 'shooters'
                    ? 'Perimeter shooting'
                    : 'Paint scoring'}
            </strong>
            <span class="wr-scout-tip text-[var(--hs-muted)] hs-type-label">
              Best counter look: <strong>
                {opponentBestPrep === null ? '—' : prepLabel(opponentBestPrep)}
              </strong>
            </span>
          </div>
        {:else}
          <div class="wr-scout-head">
            <h4 class="wr-block-title font-display font-extrabold leading-none uppercase">Scouting unlocks next game</h4>
            <p class="wr-scout-identity m-0 text-[var(--hs-muted)] hs-type-label">
              {run.phase === 'playoffs'
                ? 'Finish the current series or advance to the next slate to see the opponent report.'
                : 'Advance to the regular season to see an opponent-specific prep board. Your system choice still saves for the next game.'}
            </p>
          </div>
        {/if}
      </aside>
    </div>

    <section class="wr-preview" aria-label="Tactical preview">
      <div class="wr-preview-court">
        <svg
          viewBox="0 0 200 150"
          role="img"
          aria-label={`Half-court emphasis for ${selectedDefinition.label}: ${selectedDefinition.tactics.offense} offense, ${selectedDefinition.tactics.pace} pace, ${selectedDefinition.tactics.defense} defense`}
          class="wr-court-svg"
        >
          <rect x="4" y="4" width="192" height="142" rx="3" class="wr-court-line" />
          <ellipse cx="100" cy="128" rx="62" ry="34" class="wr-zone" style:opacity={zoneEmphasis.arc} />
          <rect x="72" y="98" width="56" height="48" class="wr-court-line wr-zone-box" style:opacity={Math.max(0.25, zoneEmphasis.paint)} />
          <ellipse cx="100" cy="118" rx="34" ry="20" class="wr-zone-mid" style:opacity={zoneEmphasis.midrange} />
          <rect x="8" y="108" width="26" height="20" class="wr-zone-corner" style:opacity={zoneEmphasis.corner} />
          <rect x="166" y="108" width="26" height="20" class="wr-zone-corner" style:opacity={zoneEmphasis.corner} />
          <circle cx="100" cy="140" r="5" class="wr-court-rim" />
          <path d="M38 146 A62 34 0 0 1 162 146" class="wr-court-line" fill="none" />
          {#if selectedDefinition.tactics.ballMovement === true}
            <path d="M52 96 L88 118 L124 92 L148 116 L100 132 Z" class="wr-court-flow" fill="none" />
          {/if}
          <circle cx="52" cy="96" r="4" class="wr-spot" />
          <circle cx="88" cy="118" r="4" class="wr-spot" />
          <circle cx="124" cy="92" r="4" class="wr-spot" />
          <circle cx="148" cy="116" r="4" class="wr-spot" />
          <circle cx="100" cy="132" r="4" class="wr-spot" />
        </svg>
        <div class="wr-preview-chips">
          <span class="wr-preview-chip">{selectedDefinition.tactics.pace} tempo</span>
          <span class="wr-preview-chip">{selectedDefinition.tactics.offense} offense</span>
          <span class="wr-preview-chip">{selectedDefinition.tactics.defense} defense</span>
          {#if selectedDefinition.tactics.ballMovement === true}
            <span class="wr-preview-chip">Ball movement</span>
          {/if}
        </div>
      </div>
      <div class="wr-preview-body">
        <h4 class="wr-block-title font-display font-extrabold leading-none uppercase">{selectedDefinition.label} preview</h4>
        <p class="wr-preview-tagline">{selectedDefinition.tagline}</p>
        <div class="wr-preview-bars">
          {#each [['Offense fit', selectedBreakdown.offenseFit], ['Defense fit', selectedBreakdown.defenseFit], ['Spacing', selectedBreakdown.spacing], ['Star power', selectedBreakdown.starPower]] as const as [label, value] (label)}
            <span class="wr-preview-bar">
              <span class="wr-preview-bar-label">{label} <strong>{Math.round(value)}</strong></span>
              <Meter
                {value}
                min={0}
                max={100}
                size="sm"
                tone="primary"
                ariaLabel={`${label}: ${Math.round(value)} of 100`}
                valueText={`${Math.round(value)} out of 100`}
              />
            </span>
          {/each}
        </div>
        <p class="wr-preview-fit">
          <span
            ><strong>Best fit:</strong>
            {bestFitPlayers.map((entry) => `${entry.player.displayName} (${entry.fit})`).join(' · ') || '—'}</span
          >
          {#if toughestFitPlayer !== null}
            <span><strong>Toughest fit:</strong> {toughestFitPlayer.player.displayName} ({toughestFitPlayer.fit})</span>
          {/if}
        </p>
        <p class="wr-preview-fit">
          <span class="text-[var(--hs-good)]">+ {selectedDefinition.strengths[0]}</span>
          <span class="text-[var(--hs-warn)]">− {selectedDefinition.tradeoffs[0]}</span>
        </p>
      </div>
    </section>

    <section class="wr-block" aria-label="Pre-game prep">
      <div class="wr-block-head">
        <div>
          <h4 class="wr-block-title font-display font-extrabold leading-none uppercase">Pre-game counter</h4>
          <p class="wr-block-copy text-[var(--hs-muted)] hs-type-label">
            Your prep changes make and turnover odds against the opponent. Positive edge = your prep counters their lean; negative edge
            feeds their strengths.
          </p>
        </div>
        <Button variant="surface" class="wr-auto" aria-pressed={prepId === ''} disabled={controller.busy} onclick={() => selectPrep('')}>
          <span class="wr-auto-dot" aria-hidden="true"></span>
          <span>
            <strong>Auto</strong>
            <small>Staff picks the best look</small>
          </span>
          {#if prepId === ''}
            <Check size={13} aria-hidden="true" />
          {/if}
        </Button>
      </div>

      {#if seriesAdjustment !== null}
        <p class="wr-empty m-0 text-[var(--hs-muted)] hs-type-label" role="note">
          <strong class="text-[var(--hs-ink)]">Series adjustment.</strong>
          {seriesAdjustment}
        </p>
      {/if}

      {#if prepRows.length === 0}
        <p class="wr-empty m-0 text-[var(--hs-muted)] hs-type-label">
          Pick an opponent to unlock the counter board. Your selected prep stays saved for the next game.
        </p>
      {:else}
        <div class="wr-prep-grid" role="group" aria-label="Choose pre-game prep">
          {#each prepRows as row (row.id)}
            {@const Icon = prepIcons[row.id]}
            {@const selected = prepId === row.id}
            {@const edgePct = Math.round((row.edge + 1) * 50)}
            <Button
              variant="surface"
              class="wr-prep-card"
              aria-pressed={selected}
              disabled={controller.busy}
              onclick={() => selectPrep(row.id)}
              data-selected={selected ? 'true' : undefined}
              data-tone={row.edge >= 0.12 ? 'good' : row.edge <= -0.12 ? 'bad' : 'neutral'}
            >
              <span class="wr-prep-top">
                <span class="wr-card-icon grid place-items-center flex-none text-[var(--hs-ink)]" aria-hidden="true"
                  ><Icon size={17} /></span
                >
                <span class="wr-prep-badges">
                  {#if row.isBest}
                    <Badge tone="positive">Best counter</Badge>
                  {/if}
                  {#if selected}
                    <span class="wr-selected-check" aria-hidden="true"><Check size={13} /></span>
                  {/if}
                </span>
              </span>
              <strong>{row.label}</strong>
              <span class="wr-prep-desc text-[var(--hs-muted)] hs-type-label">{row.description}</span>
              <span class="wr-edge-row">
                <Meter value={edgePct} size="sm" tone={row.edge >= 0.12 ? 'positive' : row.edge <= -0.12 ? 'negative' : 'warning'} />
                <span class="wr-edge-value text-[var(--hs-ink)] font-mono hs-type-micro font-bold whitespace-nowrap">
                  {row.edge >= 0 ? '+' : ''}{Math.round(row.edge * 100)}
                </span>
              </span>
              <span class="wr-prep-tag text-[var(--hs-dim)] font-mono font-bold uppercase">
                {row.edge >= 0.12 ? 'Counters their lean' : row.edge <= -0.12 ? 'Feeds their strength' : 'Neutral look'}
              </span>
            </Button>
          {/each}
        </div>
      {/if}
    </section>

    {#if dirty}
      <div class="wr-savebar hs-fade-enter" role="region" aria-label="Unsaved game plan" use:trackStickyControlHeight>
        <span class="wr-savebar-text">
          <strong>Unsaved game plan</strong>
          <span>
            {SCHEME_DEFINITIONS[schemeId].label} · {prepId === '' ? 'Auto prep' : prepLabel(prepId)}
          </span>
        </span>
        <span class="wr-savebar-actions inline-flex flex-none flex-wrap gap-2">
          <Button size="sm" tone="ghost" disabled={controller.busy} onclick={discard}>
            <Undo2 size={14} aria-hidden="true" /> Discard
          </Button>
          <Button size="sm" tone="primary" disabled={controller.busy} onclick={() => void save()}>
            <Save size={14} aria-hidden="true" /> Save game plan
          </Button>
        </span>
      </div>
    {/if}
  </Panel>
</div>

<style>
  .wr-panel {
    min-width: 0;
  }

  .wr-title {
    margin: 0.1rem 0 0;
    font-size: 2rem;
    letter-spacing: 0.01em;
  }

  .wr-sub {
    max-width: 64ch;
    margin: 0.4rem 0 0;
    line-height: 1.45;
  }

  .wr-status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.7rem;
    color: var(--hs-muted);
    font-size: 0.74rem;
  }

  .wr-status-chip {
    border: 1px solid var(--hs-line);
    border-radius: 0.2rem;
    padding: 0.25rem 0.5rem;
    background: rgb(18 22 29 / 0.7);
    letter-spacing: 0.04em;
  }

  .wr-status-chip[data-unsaved='true'] {
    border-color: rgb(255 218 70 / 0.45);
    background: rgb(255 218 70 / 0.1);
    color: #ffda46;
  }

  .wr-notice {
    color: var(--hs-good);
  }

  .wr-summary :global(.ui-stat[data-surface='tile']) {
    border-color: var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(9 12 17 / 0.4);
  }

  .wr-summary :global(.ui-stat-value) {
    overflow: hidden;
    font-family: var(--hs-font-display);
    line-height: 1.1;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .wr-layout {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(15rem, 0.65fr);
    gap: 1.1rem;
    align-items: start;
    padding-top: 0.85rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .wr-block,
  .wr-scout {
    display: grid;
    align-content: start;
    gap: 0.75rem;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
  }

  .wr-block + .wr-scout {
    padding-left: 1.1rem;
    border-left: 1px solid var(--hs-line-soft);
  }

  :global(.wr-panel > .wr-block) {
    padding-top: 0.85rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .wr-block-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .wr-block-title {
    margin: 0.1rem 0 0;
    font-size: 1.35rem;
    letter-spacing: 0.01em;
  }

  .wr-block-copy {
    max-width: 62ch;
    margin: 0.3rem 0 0;
    line-height: 1.45;
  }

  .wr-scheme-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem;
  }

  :global(.wr-scheme-card),
  :global(.wr-prep-card) {
    display: grid;
    align-content: start;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.65rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: linear-gradient(180deg, rgb(23 28 37 / 0.88) 0%, rgb(11 14 19 / 0.94) 100%);
    color: var(--hs-muted);
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 120ms ease,
      background-color 120ms ease,
      color 120ms ease;
  }

  :global(.wr-scheme-card:hover:not(:disabled)),
  :global(.wr-prep-card:hover:not(:disabled)) {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }

  :global(.wr-scheme-card:focus-visible),
  :global(.wr-prep-card:focus-visible),
  :global(.wr-auto:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  :global(.wr-scheme-card[data-selected='true']),
  :global(.wr-prep-card[data-selected='true']) {
    border-color: var(--hs-select);
    background:
      radial-gradient(90% 120% at 0% 0%, color-mix(in oklab, var(--hs-rim) 20%, transparent) 0%, transparent 68%),
      linear-gradient(180deg, rgb(26 32 42 / 0.96) 0%, rgb(12 15 21 / 0.98) 100%);
    color: var(--hs-ink);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--hs-select) 46%, transparent);
  }

  :global(.wr-scheme-card:disabled),
  :global(.wr-prep-card:disabled),
  :global(.wr-auto:disabled) {
    cursor: wait;
    opacity: 0.6;
  }

  .wr-card-top,
  .wr-prep-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .wr-card-icon {
    width: 1.9rem;
    height: 1.9rem;
    border-radius: 0.3rem;
    background: rgb(243 241 235 / 0.06);
  }

  :global(.wr-scheme-card[data-selected='true']) .wr-card-icon,
  :global(.wr-prep-card[data-selected='true']) .wr-card-icon {
    color: var(--hs-select);
  }

  .wr-card-badges,
  .wr-prep-badges {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .wr-selected-check {
    display: grid;
    place-items: center;
    width: 1.3rem;
    height: 1.3rem;
    flex: none;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink, #171409);
  }

  :global(.wr-scheme-card) strong,
  :global(.wr-prep-card) strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1.08;
    text-transform: uppercase;
  }

  .wr-card-tagline,
  .wr-prep-desc {
    line-height: 1.4;
  }

  .wr-fit-row,
  .wr-edge-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    margin-top: 0.1rem;
  }

  /* Fit/edge bars are shared Meter (size sm); tone carries good/bad. */

  .wr-fit-value,
  .wr-trait {
    padding: 0.12rem 0.3rem;
    border-radius: 0.15rem;
    font-size: 0.58rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .wr-trait.good {
    background: color-mix(in oklab, var(--hs-good) 12%, transparent);
    color: var(--hs-good);
  }

  .wr-trait.bad {
    background: color-mix(in oklab, var(--hs-warn) 12%, transparent);
    color: var(--hs-warn);
  }

  .wr-danger {
    display: grid;
    gap: 0.15rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid color-mix(in oklab, var(--hs-bad) 45%, transparent);
    border-left: 3px solid var(--hs-bad);
    border-radius: var(--hs-radius-sm);
    background: color-mix(in oklab, var(--hs-bad) 8%, transparent);
  }
  .wr-danger strong {
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .wr-danger-label {
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-bad-ink);
  }
  .wr-danger-meta {
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    color: var(--hs-muted);
  }
  .wr-preview {
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    padding-top: 0.85rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  @media (min-width: 760px) {
    .wr-preview {
      grid-template-columns: minmax(15rem, 0.85fr) minmax(0, 1.15fr);
    }
  }
  .wr-preview-court {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .wr-court-svg {
    width: 100%;
    height: auto;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: radial-gradient(80% 90% at 50% 100%, rgb(120 72 20 / 0.22), transparent 70%), linear-gradient(180deg, #1a140d, #241a10);
  }
  .wr-court-line {
    fill: none;
    stroke: rgb(243 241 235 / 0.5);
    stroke-width: 1.4;
  }
  .wr-zone {
    fill: var(--hs-rim);
  }
  .wr-zone-mid {
    fill: var(--hs-gold-bright, #f0c75e);
  }
  .wr-zone-corner {
    fill: var(--hs-rim);
  }
  .wr-zone-box {
    fill: var(--hs-rim);
    stroke: rgb(243 241 235 / 0.5);
    stroke-width: 1.4;
  }
  .wr-court-rim {
    fill: none;
    stroke: #e8641c;
    stroke-width: 2;
  }
  .wr-court-flow {
    stroke: rgb(243 241 235 / 0.65);
    stroke-width: 1.4;
    stroke-dasharray: 4 3;
  }
  .wr-spot {
    fill: var(--hs-ink);
  }
  .wr-preview-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .wr-preview-chip {
    padding: 0.18rem 0.55rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .wr-preview-body {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .wr-preview-tagline {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }
  .wr-preview-bars {
    display: grid;
    gap: 0.45rem 1.2rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
  }
  .wr-preview-bar {
    display: grid;
    gap: 0.18rem;
    min-width: 0;
  }
  .wr-preview-bar-label {
    display: flex;
    justify-content: space-between;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .wr-preview-bar-label strong {
    color: var(--hs-ink);
  }
  .wr-preview-fit {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 1.2rem;
    margin: 0;
    font-size: 0.85rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }

  .wr-scout {
    gap: 0.8rem;
  }

  .wr-scout-head {
    display: grid;
    gap: 0.2rem;
  }

  .wr-scout-identity {
    line-height: 1.45;
  }

  .wr-scout-identity strong {
    color: var(--hs-ink);
  }

  .wr-threat-list {
    display: grid;
    gap: 0.38rem;
  }

  .wr-threat-row {
    grid-template-columns: 4.2rem minmax(0, 1fr) 1.6rem;
    gap: 0.45rem;
  }

  .wr-threat-row strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    text-align: right;
  }

  /* Threat bars are shared Meter (size sm, primary tone). */

  .wr-scout-callout {
    display: grid;
    gap: 0.25rem;
    padding-left: 0.7rem;
    border-left: 2px solid var(--hs-rim);
  }

  .wr-threat-name {
    line-height: 1.05;
  }

  .wr-scout-tip {
    line-height: 1.4;
  }

  .wr-scout-tip strong {
    color: var(--hs-good);
  }

  :global(.wr-auto) {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: rgb(23 28 37 / 0.7);
    color: var(--hs-muted);
    cursor: pointer;
    outline: none;
  }

  :global(.wr-auto[aria-pressed='true']) {
    border-color: var(--hs-select);
    color: var(--hs-ink);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--hs-select) 40%, transparent);
  }

  :global(.wr-auto > span:nth-child(2)) {
    display: grid;
    text-align: left;
  }

  :global(.wr-auto) strong {
    font-size: 0.72rem;
    color: var(--hs-ink);
  }

  :global(.wr-auto) small {
    color: var(--hs-muted);
    font-size: 0.6rem;
  }

  .wr-auto-dot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 999px;
    background: var(--hs-dim);
  }

  :global(.wr-auto[aria-pressed='true']) .wr-auto-dot {
    background: var(--hs-select);
  }

  .wr-prep-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.55rem;
  }

  :global(.wr-prep-card[data-tone='bad']) .wr-edge-value {
    color: var(--hs-bad);
  }

  :global(.wr-prep-card[data-tone='good']) .wr-edge-value {
    color: var(--hs-good);
  }

  /* Prep-card edge fill tones come from the Meter tone prop. */

  .wr-prep-tag {
    font-size: 0.55rem;
    letter-spacing: 0.04em;
  }

  .wr-empty {
    padding: 0.8rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
  }

  @media (max-width: 1023px) {
    .wr-layout {
      grid-template-columns: 1fr;
    }

    .wr-block + .wr-scout {
      padding-left: 0;
      padding-top: 0.85rem;
      border-left: 0;
      border-top: 1px solid var(--hs-line-soft);
    }

    .wr-prep-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 620px) {
    .wr-scheme-grid,
    .wr-prep-grid {
      grid-template-columns: 1fr;
    }

    .wr-savebar-actions {
      flex: 1;
      justify-content: flex-end;
    }
  }

  @media (min-width: 1024px) {
    .wr-title {
      font-size: 2.35rem;
    }

    :global(.wr-scheme-card),
    :global(.wr-prep-card) {
      padding: 0.8rem;
    }

    .wr-block-title {
      font-size: 1.55rem;
    }
  }
</style>
