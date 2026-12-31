<script lang="ts">
  import { untrack } from 'svelte';
  import {
    HOT_SEAT_GAME_PLAN_PREPS,
    HOT_SEAT_GAME_PLAN_SCHEMES,
    SCHEME_DEFINITIONS,
    bestPrepFor,
    hotSeatCoachingIdentityFor,
    hotSeatTeamSchemeFor,
    hotSeatTeamSchemeFitFor,
    opponentTendencyProfile,
    prepDescription,
    prepEdgeFor,
    prepLabel,
    recommendedHotSeatScheme,
    teamSchemeFit,
    type HotSeatGamePlanSchemeId,
  } from '@hoop-rush/engine';
  import type {
    FranchisePrepId,
    FranchiseSchemeId,
    HotSeatState,
    HotSeatTeam,
  } from '@hoop-rush/data-contracts';
  import {
    Brain,
    Check,
    Crosshair,
    Dumbbell,
    Hand,
    Save,
    Shield,
    Undo2,
    Waypoints,
    Zap,
  } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { buildHotSeatCalendar } from './hot-seat-calendar.js';
  import { useHotSeatController } from './hot-seat-context.js';
  import { userRosterOf } from './hot-seat-presentation.js';

  let { run }: { run: HotSeatState } = $props();

  const controller = useHotSeatController();
  const roster = $derived(userRosterOf(run));

  const schemeIcons: Record<HotSeatGamePlanSchemeId, typeof Brain> = {
    'pace-and-space': Zap,
    'grit-and-grind': Shield,
    heliocentric: Brain,
    'motion-read-react': Waypoints,
    'inside-out': Dumbbell,
  };
  const prepIcons: Record<(typeof HOT_SEAT_GAME_PLAN_PREPS)[number], typeof Brain> = {
    'blitz-the-alpha': Zap,
    'stay-home-on-shooters': Shield,
    'pack-the-paint': Hand,
    'attack-weak-link': Crosshair,
  };

  function asValidatedScheme(schemeId: FranchiseSchemeId | undefined): HotSeatGamePlanSchemeId {
    if (
      schemeId !== undefined &&
      (HOT_SEAT_GAME_PLAN_SCHEMES as readonly string[]).includes(schemeId)
    ) {
      return schemeId as HotSeatGamePlanSchemeId;
    }
    return recommendedHotSeatScheme(roster);
  }

  let schemeId = $state<HotSeatGamePlanSchemeId>(
    untrack(() => asValidatedScheme(run.coaching.schemeId)),
  );
  let prepId = $state<FranchisePrepId | ''>(untrack(() => run.coaching.prepId ?? ''));
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let announcement = $state('');

  const recommended = $derived(recommendedHotSeatScheme(roster));
  const schemeFits = $derived(
    Object.fromEntries(
      HOT_SEAT_GAME_PLAN_SCHEMES.map((id) => [id, teamSchemeFit(roster, id).fit]),
    ) as Record<HotSeatGamePlanSchemeId, number>,
  );
  const savedScheme = $derived(run.coaching.schemeId);
  const savedPrep = $derived(run.coaching.prepId);
  const dirty = $derived(
    schemeId !== savedScheme || (prepId === '' ? undefined : prepId) !== savedPrep,
  );

  const nextOpponent = $derived.by(
    (): { readonly team: HotSeatTeam; readonly isHome: boolean } | null => {
      if (run.phase === 'regular-season') {
        const next = buildHotSeatCalendar(run).nextGame;
        if (next === null) return null;
        const team = run.teams.find((entry) => entry.teamId === next.opponentTeamId);
        if (team === undefined) return null;
        return { team, isHome: next.isHome === true };
      }
      if (run.phase === 'playoffs' && run.playoffs !== null) {
        for (const series of [...run.playoffs.series].reverse()) {
          if (series.highTeamId !== run.userTeamId && series.lowTeamId !== run.userTeamId) continue;
          const highWins = series.games.filter(
            (game) => game.winnerTeamId === series.highTeamId,
          ).length;
          const lowWins = series.games.filter(
            (game) => game.winnerTeamId === series.lowTeamId,
          ).length;
          if (highWins >= 4 || lowWins >= 4) continue;
          const opponentId =
            series.highTeamId === run.userTeamId ? series.lowTeamId : series.highTeamId;
          const team = run.teams.find((entry) => entry.teamId === opponentId);
          if (team === undefined) return null;
          return { team, isHome: series.highTeamId === run.userTeamId };
        }
      }
      return null;
    },
  );

  const opponentRoster = $derived(
    nextOpponent === null
      ? []
      : run.players.filter((player) => player.teamId === nextOpponent.team.teamId),
  );
  const opponentProfile = $derived(
    nextOpponent === null ? null : opponentTendencyProfile(opponentRoster),
  );
  const opponentBestPrep = $derived(
    opponentProfile === null ? null : bestPrepFor(opponentProfile).prepId,
  );
  const opponentScheme = $derived.by(() => {
    if (nextOpponent === null) return null;
    const scheme = hotSeatTeamSchemeFor(run, nextOpponent.team.teamId);
    const fit = hotSeatTeamSchemeFitFor(run, nextOpponent.team.teamId).fit;
    const identity = hotSeatCoachingIdentityFor(run, nextOpponent.team.teamId);
    return { scheme, fit, identity };
  });
  const prepRows = $derived.by(() => {
    if (opponentProfile === null) return [];
    return HOT_SEAT_GAME_PLAN_PREPS.map((id) => ({
      id,
      label: prepLabel(id),
      description: prepDescription(id),
      edge: prepEdgeFor(id, opponentProfile),
      isBest: id === opponentBestPrep,
    })).sort((left, right) => right.edge - left.edge || left.label.localeCompare(right.label));
  });

  function selectScheme(next: HotSeatGamePlanSchemeId): void {
    schemeId = next;
    error = null;
    announcement = `${SCHEME_DEFINITIONS[next].label} selected. Save the game plan to install it.`;
  }

  function selectPrep(next: FranchisePrepId | ''): void {
    prepId = next;
    error = null;
    announcement =
      next === ''
        ? 'Pre-game prep set to automatic.'
        : `${prepLabel(next)} selected. Save the game plan to lock it in.`;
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
      {
        type: 'set-hot-seat-coaching',
        schemeId,
        prepId: prepId === '' ? null : prepId,
      },
      { busyLabel: 'Saving game plan…', successPrefix: 'Game plan saved.' },
    );
    if (ok) {
      notice = 'Game plan saved. It applies from your next game.';
      announcement = notice;
    } else {
      error =
        controller.error ?? controller.notice?.text ?? 'Game plan could not be saved. Try again.';
    }
  }

  function threatTone(value: number): string {
    if (value >= 0.62) return 'high';
    if (value >= 0.42) return 'mid';
    return 'low';
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  <Panel as="section" padding="md" class="hs-glass hs-glass-rim wr-panel grid content-start gap-4">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Scouting &amp; matchup board</p>
        <h3 class="wr-title">War room</h3>
        <p class="wr-sub">
          Pick the system your team runs and the pre-game counter you want against the next
          opponent. Your staff also handles timeouts, closing fives, and challenges in-game.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        {#if dirty}
          <Button
            size="sm"
            tone="ghost"
            class="hs-fade-enter"
            disabled={controller.busy}
            onclick={discard}
          >
            <Undo2 size={14} aria-hidden="true" /> Discard
          </Button>
        {/if}
        <Button
          size="sm"
          tone={dirty ? 'primary' : 'secondary'}
          disabled={controller.busy || !dirty}
          onclick={() => void save()}
        >
          <Save size={14} aria-hidden="true" /> Save game plan
        </Button>
      </div>
    </div>

    <div class="wr-status">
      <span class="wr-status-chip" data-unsaved={dirty ? 'true' : undefined} role="status">
        {dirty ? 'Unsaved changes' : 'Saved plan'}
      </span>
      {#if notice !== null}
        <span class="wr-notice">{notice}</span>
      {:else if dirty}
        <span>Save to install the system and prep from your next game.</span>
      {:else}
        <span>Active for your next game.</span>
      {/if}
    </div>

    {#if error !== null}
      <Alert tone="danger" title="Game plan not saved">{error}</Alert>
    {/if}

    <dl class="wr-summary" aria-label="Current game plan">
      <div>
        <dt>System</dt>
        <dd>{SCHEME_DEFINITIONS[schemeId].label}</dd>
        <span>{schemeFits[schemeId]} roster fit</span>
      </div>
      <div>
        <dt>Pre-game prep</dt>
        <dd>{prepId === '' ? 'Auto (staff choice)' : prepLabel(prepId)}</dd>
        <span>
          {prepId === '' ? 'Staff picks the best available look' : 'Locked for the next game'}
        </span>
      </div>
      <div>
        <dt>Next opponent</dt>
        <dd>
          {#if nextOpponent === null}
            Offseason
          {:else}
            {nextOpponent.isHome ? 'vs' : '@'} {nextOpponent.team.abbreviation}
          {/if}
        </dd>
        <span>
          {#if nextOpponent === null}
            Prep board unlocks when the next matchup is set
          {:else if opponentScheme !== null}
            Likely {SCHEME_DEFINITIONS[opponentScheme.scheme].label} · {opponentScheme.fit} fit
          {:else}
            Scouting report
          {/if}
        </span>
      </div>
    </dl>

    <div class="wr-layout">
      <section class="wr-block" aria-label="Team system">
        <div class="wr-block-head">
          <div>
            <p class="hs-kicker">Identity</p>
            <h4 class="wr-block-title">Your system</h4>
          </div>
          <span class="wr-block-note">Five identities · fit changes with your roster</span>
        </div>

        <div class="wr-scheme-grid" role="group" aria-label="Choose team scheme">
          {#each HOT_SEAT_GAME_PLAN_SCHEMES as option (option)}
            {@const definition = SCHEME_DEFINITIONS[option]}
            {@const Icon = schemeIcons[option]}
            {@const selected = schemeId === option}
            {@const fit = schemeFits[option]}
            <button
              type="button"
              class="wr-scheme-card"
              aria-pressed={selected}
              disabled={controller.busy}
              onclick={() => selectScheme(option)}
              data-selected={selected ? 'true' : undefined}
            >
              <span class="wr-card-top">
                <span class="wr-card-icon" aria-hidden="true"><Icon size={18} /></span>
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
                <span class="wr-fit-meter" aria-hidden="true">
                  <i style:width={`${fit}%`}></i>
                </span>
                <span class="wr-fit-value">{fit} fit</span>
              </span>
              <span class="wr-trait-row">
                <span class="wr-trait good">+ {definition.strengths[0]}</span>
                <span class="wr-trait bad">− {definition.tradeoffs[0]}</span>
              </span>
            </button>
          {/each}
        </div>
      </section>

      <aside class="wr-scout" aria-label="Opponent scouting report">
        {#if nextOpponent !== null && opponentProfile !== null && opponentScheme !== null}
          <div class="wr-scout-head">
            <p class="hs-kicker">Next matchup · {nextOpponent.isHome ? 'Home' : 'Away'}</p>
            <h4 class="wr-block-title">
              {nextOpponent.team.displayName}
            </h4>
            <p class="wr-scout-identity">
              Opposing staff: <strong>{opponentScheme.identity.label}</strong> · installed {SCHEME_DEFINITIONS[
                opponentScheme.scheme
              ].label} ({opponentScheme.fit} fit)
            </p>
          </div>

          <div class="wr-threat-list" aria-label="Opponent tendencies">
            {#each [['Alpha', opponentProfile.alpha], ['Shooting', opponentProfile.shooting], ['Paint', opponentProfile.paint], ['Weak link', opponentProfile.weakLink]] as const as [label, value] (label)}
              <div class="wr-threat-row">
                <span>{label}</span>
                <div class="wr-threat-track">
                  <i class={`tone-${threatTone(value)}`} style:width={`${Math.round(value * 100)}%`}
                  ></i>
                </div>
                <strong>{Math.round(value * 100)}</strong>
              </div>
            {/each}
          </div>

          <div class="wr-scout-callout">
            <span class="hs-kicker">Opponent leans on</span>
            <strong class="wr-threat-name">
              {opponentProfile.primaryThreat === 'weak-link'
                ? 'Weak-link hunting'
                : opponentProfile.primaryThreat === 'alpha'
                  ? 'Alpha creation'
                  : opponentProfile.primaryThreat === 'shooters'
                    ? 'Perimeter shooting'
                    : 'Paint scoring'}
            </strong>
            <span class="wr-scout-tip">
              Best counter look: <strong>
                {opponentBestPrep === null ? '—' : prepLabel(opponentBestPrep)}
              </strong>
            </span>
          </div>
        {:else}
          <div class="wr-scout-head">
            <p class="hs-kicker">Next matchup</p>
            <h4 class="wr-block-title">Scouting unlocks next game</h4>
            <p class="wr-scout-identity">
              {run.phase === 'playoffs'
                ? 'Finish the current series or advance to the next slate to see the opponent report.'
                : 'Advance to the regular season to see an opponent-specific prep board. Your system choice still saves for the next game.'}
            </p>
          </div>
        {/if}
      </aside>
    </div>

    <section class="wr-block" aria-label="Pre-game prep">
      <div class="wr-block-head">
        <div>
          <p class="hs-kicker">Game plan</p>
          <h4 class="wr-block-title">Pre-game counter</h4>
          <p class="wr-block-copy">
            Your prep changes make and turnover odds against the opponent. Positive edge = your prep
            counters their lean; negative edge feeds their strengths.
          </p>
        </div>
        <button
          type="button"
          class="wr-auto"
          aria-pressed={prepId === ''}
          disabled={controller.busy}
          onclick={() => selectPrep('')}
        >
          <span class="wr-auto-dot" aria-hidden="true"></span>
          <span>
            <strong>Auto</strong>
            <small>Staff picks the best look</small>
          </span>
          {#if prepId === ''}
            <Check size={13} aria-hidden="true" />
          {/if}
        </button>
      </div>

      {#if prepRows.length === 0}
        <p class="wr-empty">
          Pick an opponent to unlock the counter board. Your selected prep stays saved for the next
          game.
        </p>
      {:else}
        <div class="wr-prep-grid" role="group" aria-label="Choose pre-game prep">
          {#each prepRows as row (row.id)}
            {@const Icon = prepIcons[row.id]}
            {@const selected = prepId === row.id}
            {@const edgePct = Math.round((row.edge + 1) * 50)}
            <button
              type="button"
              class="wr-prep-card"
              aria-pressed={selected}
              disabled={controller.busy}
              onclick={() => selectPrep(row.id)}
              data-selected={selected ? 'true' : undefined}
              data-tone={row.edge >= 0.12 ? 'good' : row.edge <= -0.12 ? 'bad' : 'neutral'}
            >
              <span class="wr-prep-top">
                <span class="wr-card-icon" aria-hidden="true"><Icon size={17} /></span>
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
              <span class="wr-prep-desc">{row.description}</span>
              <span class="wr-edge-row">
                <span class="wr-edge-meter" aria-hidden="true">
                  <i style:width={`${edgePct}%`}></i>
                </span>
                <span class="wr-edge-value">
                  {row.edge >= 0 ? '+' : ''}{Math.round(row.edge * 100)}
                </span>
              </span>
              <span class="wr-prep-tag">
                {row.edge >= 0.12
                  ? 'Counters their lean'
                  : row.edge <= -0.12
                    ? 'Feeds their strength'
                    : 'Neutral look'}
              </span>
            </button>
          {/each}
        </div>
      {/if}
    </section>

    {#if dirty}
      <div class="wr-savebar hs-fade-enter" role="region" aria-label="Unsaved game plan">
        <span class="wr-savebar-text">
          <strong>Unsaved game plan</strong>
          <span>
            {SCHEME_DEFINITIONS[schemeId].label} · {prepId === '' ? 'Auto prep' : prepLabel(prepId)}
          </span>
        </span>
        <span class="wr-savebar-actions">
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
    font-family: var(--hs-font-display);
    font-size: 2rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }

  .wr-sub {
    max-width: 64ch;
    margin: 0.4rem 0 0;
    color: var(--hs-muted);
    font-size: 0.78rem;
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
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--hs-line);
    border-radius: 0.2rem;
    padding: 0.25rem 0.5rem;
    background: rgb(18 22 29 / 0.7);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .wr-status-chip[data-unsaved='true'] {
    border-color: rgb(255 218 70 / 0.45);
    background: rgb(255 218 70 / 0.1);
    color: #ffda46;
  }

  .wr-notice {
    color: var(--hs-good);
  }

  .wr-summary {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    margin: 0;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: rgb(9 12 17 / 0.55);
  }

  .wr-summary > div {
    min-width: 0;
    padding: 0.2rem 0.55rem;
    border-left: 2px solid var(--hs-line-soft);
  }

  .wr-summary > div:first-child {
    border-left-color: var(--hs-select);
  }

  .wr-summary dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .wr-summary dd {
    margin: 0.15rem 0 0;
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1.1;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-transform: uppercase;
  }

  .wr-summary span {
    display: block;
    overflow: hidden;
    margin-top: 0.12rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
    line-height: 1.35;
    text-overflow: ellipsis;
  }

  .wr-layout {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(15rem, 0.65fr);
    gap: 0.85rem;
    align-items: start;
  }

  .wr-block,
  .wr-scout {
    display: grid;
    align-content: start;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.85rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        85% 110% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 10%, transparent) 0%,
        transparent 62%
      ),
      var(--hs-surface-well);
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
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }

  .wr-block-note {
    color: var(--hs-muted);
    font-size: 0.68rem;
  }

  .wr-block-copy {
    max-width: 62ch;
    margin: 0.3rem 0 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .wr-scheme-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem;
  }

  .wr-scheme-card,
  .wr-prep-card {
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

  .wr-scheme-card:hover:not(:disabled),
  .wr-prep-card:hover:not(:disabled) {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }

  .wr-scheme-card:focus-visible,
  .wr-prep-card:focus-visible,
  .wr-auto:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .wr-scheme-card[data-selected='true'],
  .wr-prep-card[data-selected='true'] {
    border-color: var(--hs-select);
    background:
      radial-gradient(
        90% 120% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 20%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(180deg, rgb(26 32 42 / 0.96) 0%, rgb(12 15 21 / 0.98) 100%);
    color: var(--hs-ink);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--hs-select) 46%, transparent);
  }

  .wr-scheme-card:disabled,
  .wr-prep-card:disabled,
  .wr-auto:disabled {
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
    display: grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
    flex: none;
    border-radius: 0.3rem;
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-ink);
  }

  .wr-scheme-card[data-selected='true'] .wr-card-icon,
  .wr-prep-card[data-selected='true'] .wr-card-icon {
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

  .wr-scheme-card strong,
  .wr-prep-card strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1.08;
    text-transform: uppercase;
  }

  .wr-card-tagline,
  .wr-prep-desc {
    color: var(--hs-muted);
    font-size: 0.7rem;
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

  .wr-fit-meter,
  .wr-edge-meter {
    position: relative;
    height: 0.35rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }

  .wr-fit-meter i,
  .wr-edge-meter i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--hs-rim);
  }

  .wr-fit-value,
  .wr-edge-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .wr-trait-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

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

  .wr-scout {
    gap: 0.8rem;
    border-color: var(--hs-rim-border);
    background:
      radial-gradient(
        90% 110% at 100% 0%,
        color-mix(in oklab, var(--hs-rim) 16%, transparent) 0%,
        transparent 60%
      ),
      rgb(9 12 17 / 0.68);
  }

  .wr-scout-head {
    display: grid;
    gap: 0.2rem;
  }

  .wr-scout-identity {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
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
    display: grid;
    grid-template-columns: 4.2rem minmax(0, 1fr) 1.6rem;
    align-items: center;
    gap: 0.45rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
  }

  .wr-threat-row strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    text-align: right;
  }

  .wr-threat-track {
    height: 0.35rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }

  .wr-threat-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--hs-rim);
  }

  .wr-threat-track i.tone-high {
    background: var(--hs-bad);
  }

  .wr-threat-track i.tone-mid {
    background: var(--hs-warn);
  }

  .wr-scout-callout {
    display: grid;
    gap: 0.25rem;
    padding: 0.65rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: rgb(8 10 14 / 0.55);
  }

  .wr-threat-name {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .wr-scout-tip {
    color: var(--hs-muted);
    font-size: 0.7rem;
    line-height: 1.4;
  }

  .wr-scout-tip strong {
    color: var(--hs-good);
  }

  .wr-auto {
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

  .wr-auto[aria-pressed='true'] {
    border-color: var(--hs-select);
    color: var(--hs-ink);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--hs-select) 40%, transparent);
  }

  .wr-auto > span:nth-child(2) {
    display: grid;
    text-align: left;
  }

  .wr-auto strong {
    font-size: 0.72rem;
    color: var(--hs-ink);
  }

  .wr-auto small {
    color: var(--hs-muted);
    font-size: 0.6rem;
  }

  .wr-auto-dot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 999px;
    background: var(--hs-dim);
  }

  .wr-auto[aria-pressed='true'] .wr-auto-dot {
    background: var(--hs-select);
  }

  .wr-prep-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.55rem;
  }

  .wr-prep-card[data-tone='bad'] .wr-edge-value {
    color: var(--hs-bad);
  }

  .wr-prep-card[data-tone='good'] .wr-edge-value {
    color: var(--hs-good);
  }

  .wr-prep-card[data-tone='good'] .wr-edge-meter i {
    background: var(--hs-good);
  }

  .wr-prep-card[data-tone='bad'] .wr-edge-meter i {
    background: var(--hs-bad);
  }

  .wr-prep-card[data-tone='neutral'] .wr-edge-meter i {
    background: var(--hs-warn);
  }

  .wr-prep-tag {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .wr-empty {
    margin: 0;
    padding: 0.8rem;
    border: 1px dashed var(--hs-line);
    border-radius: var(--hs-radius-sm);
    color: var(--hs-muted);
    font-size: 0.74rem;
  }

  .wr-savebar {
    position: sticky;
    bottom: calc(var(--bottom-chrome-height, 0px) + 0.6rem);
    z-index: 20;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid color-mix(in oklab, var(--hs-select) 55%, transparent);
    border-radius: var(--hs-radius-sm);
    background: color-mix(in oklab, #12151c 90%, transparent);
    box-shadow: 0 18px 34px -18px rgb(0 0 0 / 0.85);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
  }

  .wr-savebar-text {
    display: grid;
    flex: 1;
    gap: 0.08rem;
    min-width: 12rem;
  }

  .wr-savebar-text strong {
    color: var(--hs-select);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .wr-savebar-text span {
    color: var(--hs-ink);
    font-size: 0.75rem;
    line-height: 1.35;
  }

  .wr-savebar-actions {
    display: inline-flex;
    flex: none;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  @media (max-width: 1023px) {
    .wr-layout {
      grid-template-columns: 1fr;
    }

    .wr-prep-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 620px) {
    .wr-summary {
      grid-template-columns: 1fr;
    }

    .wr-summary > div {
      border-left: 0;
      border-top: 1px solid var(--hs-line-soft);
      padding: 0.35rem 0.2rem;
    }

    .wr-summary > div:first-child {
      border-top: 0;
    }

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

    .wr-scheme-card,
    .wr-prep-card {
      padding: 0.8rem;
    }

    .wr-block-title {
      font-size: 1.55rem;
    }
  }
</style>
