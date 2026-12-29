<script lang="ts">
  import type { RewriteRunState, RewriteScenario, RewriteTier } from '@hoop-rush/data-contracts';
  import { rewritePlayerIdentityFit } from '@hoop-rush/engine';
  import {
    Activity,
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    CircleDot,
    HeartPulse,
    ShieldCheck,
  } from '@lucide/svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import CourtCanvas from '#lib/components/basketball/CourtCanvas.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import RewritePlayerFace from './RewritePlayerFace.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import {
    REWRITE_TIER_OPTIONS,
    fatigueTone,
    freshnessLabel,
    minutePlanFor,
    overallRingColor,
    playerOf,
    tierLabel,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    busy = false,
    onSetTier,
    onSetMinutes = undefined,
    onResetMinutes = undefined,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    busy?: boolean;
    onSetTier: (playerId: string, tier: RewriteTier) => void;
    onSetMinutes?: (playerId: string, minutes: number) => void;
    onResetMinutes?: () => void;
  } = $props();

  const pinnedTargets = $derived(run.coaching.minuteTargets ?? {});
  const pinnedCount = $derived(Object.keys(pinnedTargets).length);

  const team = $derived(userTeamOf(scenario));
  const plan = $derived(minutePlanFor(scenario, run.coaching));
  const health = $derived(run.health[scenario.teamId]);
  const warningsByPlayer = $derived(
    new Map(plan.warnings.map((warning) => [warning.playerId, warning])),
  );

  let viewMode = $state<'rotations' | 'court'>('rotations');

  const rosterRows = $derived.by(() => {
    const tierOrder: Record<RewriteTier, number> = { star: 0, rotation: 1, bench: 2 };
    return [...team.roster]
      .map((player) => {
        const healthEntry = health?.players[player.playerId];
        const tier = run.coaching.tiers[player.playerId] ?? 'bench';
        const expectedMinutes = plan.expectedMinutes[player.playerId] ?? 0;
        const realMinutes = player.anchors?.minutesPerGame ?? 0;
        return {
          player,
          tier,
          expectedMinutes,
          realMinutes,
          fatigue: healthEntry?.fatigue ?? 0,
          injuryGames: healthEntry?.injuryGamesRemaining ?? 0,
          injuryLabel: healthEntry?.injuryLabel ?? null,
          gamesMissed: healthEntry?.gamesMissed ?? 0,
          fit: Math.round(rewritePlayerIdentityFit(scenario, run, player.playerId)),
          warning: warningsByPlayer.get(player.playerId) ?? null,
          minutesDelta: expectedMinutes - realMinutes,
        };
      })
      .sort(
        (left, right) =>
          tierOrder[left.tier] - tierOrder[right.tier] ||
          right.expectedMinutes - left.expectedMinutes ||
          right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
          right.realMinutes - left.realMinutes,
      );
  });

  // Minutes per position balance bars (Screenshot 5 inspiration)
  const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
  const positionMinutes = $derived.by(() => {
    const totals: Record<string, { primary: number; secondary: number; count: number }> = {
      PG: { primary: 0, secondary: 0, count: 0 },
      SG: { primary: 0, secondary: 0, count: 0 },
      SF: { primary: 0, secondary: 0, count: 0 },
      PF: { primary: 0, secondary: 0, count: 0 },
      C: { primary: 0, secondary: 0, count: 0 },
    };
    for (const row of rosterRows) {
      const playable = row.player.positions.playable;
      const primaryPos = playable[0] ?? 'SF';
      if (totals[primaryPos]) {
        totals[primaryPos].primary += row.expectedMinutes;
        totals[primaryPos].count += 1;
      }
      for (const sec of playable.slice(1)) {
        if (totals[sec]) totals[sec].secondary += row.expectedMinutes;
      }
    }
    return POSITIONS.map((pos) => {
      const data = totals[pos] ?? { primary: 0, secondary: 0, count: 0 };
      const balanced = data.primary >= 40 && data.primary <= 56;
      return {
        pos,
        primary: Math.round(data.primary),
        secondary: Math.round(data.secondary),
        count: data.count,
        balanced,
        pct: Math.min(100, (data.primary / 72) * 100),
      };
    });
  });

  const starterPlayers = $derived(
    plan.starters.map((playerId) => playerOf(team, playerId) ?? null),
  );
  const injuredCount = $derived(rosterRows.filter((row) => row.injuryGames > 0).length);
  const avgFatigue = $derived(
    rosterRows.length === 0
      ? 0
      : Math.round(rosterRows.reduce((s, r) => s + r.fatigue, 0) / rosterRows.length),
  );

  let selectedPlayerId = $state<string | null>(null);
  const selectedRow = $derived(
    rosterRows.find((row) => row.player.playerId === selectedPlayerId) ?? rosterRows[0] ?? null,
  );
  const keyAttributes = $derived.by(() => {
    const row = selectedRow;
    if (row === null) return [];
    const r = row.player.detailedRatings;
    return [
      {
        label: 'Scoring',
        value: Math.round((r.insideScoring + r.closeShot + r.midrange + r.threePoint) / 4),
      },
      { label: 'Playmaking', value: Math.round((r.passing + r.ballHandling + r.offensiveIq) / 3) },
      { label: 'Perimeter D', value: r.perimeterDefense },
      { label: 'Interior D', value: Math.round((r.interiorDefense + r.block) / 2) },
      { label: 'Rebounding', value: Math.round((r.offensiveRebound + r.defensiveRebound) / 2) },
      { label: 'Athleticism', value: Math.round((r.speed + r.strength + r.vertical) / 3) },
    ];
  });

  function heightLabel(inches: number | null): string {
    if (inches === null) return '—';
    return `${Math.floor(inches / 12)}'${inches % 12}"`;
  }

  function selectPlayer(playerId: string): void {
    selectedPlayerId = playerId;
  }

  function attrColor(value: number): string {
    if (value >= 88) return '#d4f536';
    if (value >= 78) return '#22c55e';
    if (value >= 66) return '#f5b82e';
    return '#6b7280';
  }
</script>

<div class="rw-roster">
  <!-- Compact Franchise Status Header (Screenshot 4 top bar) -->
  <div class="rw-roster-topbar">
    <div class="rw-roster-team">
      <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="md" eager />
      <div>
        <p class="rw-kicker">ROSTER & ROTATIONS · {scenario.seasonKey}</p>
        <h2 class="rw-roster-title">{team.displayName}</h2>
      </div>
    </div>

    <div class="rw-roster-chips">
      <span class="rw-chip">FIT <b>{Math.round(run.identityFit)}%</b></span>
      <span class="rw-chip">AVG FATIGUE <b>{avgFatigue}%</b></span>
      <span class="rw-chip" class:rw-chip-warn={injuredCount > 0}>
        INJURED <b>{injuredCount}</b>
      </span>
      <span class="rw-chip rw-chip-pos">
        {#each positionMinutes as p, i (p.pos)}
          {p.pos}:<b>{p.count}</b>{#if i < positionMinutes.length - 1}&nbsp;{/if}
        {/each}
      </span>
    </div>

    <SegmentedControl
      label="Roster view"
      value={viewMode}
      options={[
        { value: 'rotations', label: 'Rotations' },
        { value: 'court', label: 'Court View' },
      ]}
      onchange={(next) => (viewMode = next)}
    />
  </div>

  <!-- Selected Player Hero Inspector (Screenshots 4 & 5!) -->
  {#if selectedRow !== null}
    {@const selected = selectedRow}
    {@const ovr = selected.player.summaryRatings.overallRating}
    {@const ringColor = overallRingColor(ovr)}
    <section class="rw-hero" aria-label={`Selected player: ${selected.player.displayName}`}>
      <div class="rw-hero-portrait">
        <RewritePlayerFace player={selected.player} size="fill" variant="cutout" eager />
        <span class="rw-hero-tier" data-tier={selected.tier}>{tierLabel(selected.tier)}</span>
      </div>

      <div class="rw-hero-main">
        <div class="rw-hero-top">
          <div class="rw-hero-id">
            <p class="rw-hero-kicker">
              {team.abbreviation} · {formatPositions(selected.player.positions.playable)}
              {#if selected.player.isRookie}<span class="rw-tag">ROOKIE</span>{/if}
              {#if run.coaching.developmentPlayerId === selected.player.playerId}
                <span class="rw-tag rw-tag-lime">DEV FOCUS</span>
              {/if}
              {#if selected.injuryGames > 0}
                <span class="rw-tag rw-tag-red">
                  OUT {selected.injuryGames}G
                </span>
              {/if}
            </p>
            <h3 class="rw-hero-name">{selected.player.displayName}</h3>
            <p class="rw-hero-vitals">
              HT <b>{heightLabel(selected.player.heightInches)}</b>
              <span>/</span>
              WT <b>{selected.player.weightLbs ?? '—'}</b>
              <span>/</span>
              AGE <b>{selected.player.age}</b>
              <span>/</span>
              FIT <b>{selected.fit}%</b>
            </p>
          </div>

          <div
            class="rw-ovr-ring"
            style={`--rw-ring-color:${ringColor}; --rw-ring-pct:${Math.min(100, Math.max(20, ovr))}%`}
            aria-label={`Overall rating ${ovr}`}
          >
            <div class="rw-ovr-inner">
              <span>OVR</span>
              <strong>{ovr}</strong>
            </div>
          </div>
        </div>

        <div class="rw-hero-attrs" aria-label="Key attributes">
          {#each keyAttributes as attr (attr.label)}
            <div class="rw-attr">
              <span class="rw-attr-label">{attr.label}</span>
              <div class="rw-attr-track">
                <span style:width={`${attr.value}%`} style:background={attrColor(attr.value)}
                ></span>
              </div>
              <span class="rw-attr-val">{attr.value}</span>
            </div>
          {/each}
        </div>
      </div>

      <aside class="rw-hero-stats">
        <div class="rw-hero-stat">
          <span>MIN / REAL</span>
          <strong>
            {Math.round(selected.expectedMinutes)}
            <em>/ {selected.realMinutes.toFixed(1)}</em>
          </strong>
        </div>
        <div class="rw-hero-stat">
          <span>CONDITION</span>
          <strong data-tone={fatigueTone(selected.fatigue)}>
            {freshnessLabel(selected.fatigue)}
          </strong>
        </div>
        <div class="rw-hero-stat">
          <span>REAL PPG</span>
          <strong class="rw-gold">
            {selected.player.anchors ? selected.player.anchors.pointsPerGame.toFixed(1) : '—'}
          </strong>
        </div>
        <div class="rw-hero-stat">
          <span>USG / 3PT</span>
          <strong>
            {selected.player.tendencies.usageRate.toFixed(0)}% / {selected.player.tendencies.threePointRate.toFixed(
              0,
            )}%
          </strong>
        </div>
      </aside>
    </section>
  {/if}

  <!-- Expectation flags strip -->
  {#if plan.warnings.length > 0}
    <div class="rw-warn-strip" aria-live="polite">
      <p class="rw-warn-head">
        <AlertTriangle size={14} aria-hidden="true" /> ROTATION FLAGS ({plan.warnings.length})
      </p>
      <div class="rw-warn-items">
        {#each plan.warnings as warning (warning.playerId)}
          <button type="button" class="rw-warn-chip" onclick={() => selectPlayer(warning.playerId)}>
            <strong>{playerOf(team, warning.playerId)?.displayName ?? warning.playerId}</strong>
            <span
              >{Math.round(warning.expectedMinutes)}m vs {Math.round(warning.realMinutes)}m real</span
            >
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if viewMode === 'court'}
    <!-- Court View -->
    <section class="rw-panel rw-court-panel" aria-labelledby="rw-court-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">AUTO STARTING FIVE</p>
          <h3 id="rw-court-title" class="rw-card-title">On the Floor</h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><CircleDot size={16} /></span>
      </div>
      <div class="rw-court-wrap">
        <CourtCanvas
          ariaLabel="Projected starting five on the court"
          class="rw-court"
          style="--court-radius: 0.35rem; --court-min-height: 360px; --court-min-height-sm: 440px; --court-slot-width: 90px; --court-slot-width-sm: 112px; --court-band-inset: 12%; --court-line: rgba(255,255,255,0.58); --court-key-line: rgba(255,255,255,0.46);"
        >
          {#snippet slot({ index, label })}
            {@const player = starterPlayers[index] ?? null}
            {#if player}
              {@const healthEntry = health?.players[player.playerId]}
              {@const tier = run.coaching.tiers[player.playerId] ?? 'rotation'}
              <button
                type="button"
                class="rw-court-player"
                data-out={(healthEntry?.injuryGamesRemaining ?? 0) > 0 ? 'true' : undefined}
                data-selected={selectedRow?.player.playerId === player.playerId
                  ? 'true'
                  : undefined}
                aria-label={`Inspect ${player.displayName}`}
                onclick={() => selectPlayer(player.playerId)}
              >
                <div class="rw-court-monogram">
                  <RewritePlayerFace
                    {player}
                    size="court"
                    ring={selectedRow?.player.playerId === player.playerId ? 'lime' : 'strong'}
                    eager
                  />
                  <em>{label}</em>
                </div>
                <span class="rw-court-name">{player.displayName}</span>
                <span class="rw-court-meta">
                  {player.summaryRatings.overallRating} OVR · {Math.round(
                    plan.expectedMinutes[player.playerId] ?? 0,
                  )}M
                </span>
                {#if (healthEntry?.injuryGamesRemaining ?? 0) > 0}
                  <span class="rw-court-out">OUT {healthEntry?.injuryGamesRemaining}</span>
                {:else if tier === 'star'}
                  <span class="rw-court-star">STAR</span>
                {/if}
              </button>
            {:else}
              <div class="rw-court-player rw-court-empty">
                <div class="rw-court-monogram"><span>+</span><em>{label}</em></div>
              </div>
            {/if}
          {/snippet}
        </CourtCanvas>
      </div>
      <p class="rw-panel-note">
        Starters are set automatically from your minute tiers and positional fit. Tap any starter to
        inspect their attributes above.
      </p>
    </section>
  {:else}
    <!-- Minutes Per Position Balance Bars (Screenshot 5!) -->
    <section class="rw-panel rw-pos-panel" aria-labelledby="rw-pos-title">
      <div class="rw-pos-head">
        <h3 id="rw-pos-title" class="rw-pos-title">MINUTES PER POSITION</h3>
        <span class="rw-pos-legend">TARGET: 48 MIN PRIMARY</span>
      </div>
      <div class="rw-pos-grid">
        {#each positionMinutes as p (p.pos)}
          <div class="rw-pos-row">
            <span class="rw-pos-label">{p.pos}</span>
            <div class="rw-pos-track">
              <span
                class="rw-pos-fill"
                data-balanced={p.balanced ? 'true' : 'false'}
                style:width={`${p.pct}%`}
              ></span>
              <i class="rw-pos-target" style:left="66.6%"></i>
            </div>
            <span class="rw-pos-num">{p.primary}</span>
            <span class="rw-pos-sec" title="Secondary eligible minutes">{p.secondary} SEC</span>
          </div>
        {/each}
      </div>
    </section>

    <!-- Volt-Lime Highlighted Rotation Board (Screenshots 4 & 5!) -->
    <section class="rw-panel rw-table-panel" aria-labelledby="rw-roster-table-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">DRAG SLIDERS OR TAP – / + TO ADJUST MINUTES</p>
          <h3 id="rw-roster-table-title" class="rw-card-title">Rotation Board</h3>
        </div>
        <div class="rw-board-head-right">
          {#if pinnedCount > 0 && onResetMinutes}
            <button
              type="button"
              class="rw-reset-mins-btn"
              disabled={busy}
              onclick={() => onResetMinutes()}
            >
              Reset Auto ({pinnedCount})
            </button>
          {/if}
          <span class="rw-card-icon" aria-hidden="true"><Activity size={16} /></span>
        </div>
      </div>

      <div class="rw-roster-table-wrap">
        <table class="rw-roster-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Pos</th>
              <th scope="col" class="rw-center">OVR</th>
              <th scope="col">Tier</th>
              <th scope="col">Minutes</th>
              <th scope="col" class="rw-num">Real</th>
              <th scope="col">Fatigue</th>
              <th scope="col" class="rw-num">Fit</th>
            </tr>
          </thead>
          <tbody>
            {#each rosterRows as row (row.player.playerId)}
              {@const selected = selectedRow?.player.playerId === row.player.playerId}
              {@const delta = Math.round(row.minutesDelta)}
              {@const currentMin = Math.round(row.expectedMinutes)}
              {@const isPinned = pinnedTargets[row.player.playerId] !== undefined}
              <tr
                data-warning={row.warning?.kind}
                data-out={row.injuryGames > 0 ? 'true' : undefined}
                data-selected={selected ? 'true' : undefined}
                onclick={() => selectPlayer(row.player.playerId)}
              >
                <th scope="row">
                  <div class="rw-player-row">
                    <RewritePlayerFace
                      player={row.player}
                      size="sm"
                      ring={selected ? 'none' : 'soft'}
                    />
                    <div class="rw-player-cell">
                      <span class="rw-player-name">
                        {row.player.displayName}
                        {#if row.player.isRookie}<em class="rw-rookie">R</em>{/if}
                      </span>
                      <span class="rw-player-meta">
                        age {row.player.age}
                        {#if row.injuryGames > 0}
                          · <b class="rw-out-ink">{row.injuryLabel ?? 'OUT'} ({row.injuryGames}G)</b
                          >
                        {/if}
                      </span>
                    </div>
                  </div>
                </th>
                <td class="rw-pos-col">{row.player.positions.playable[0] ?? 'SF'}</td>
                <td class="rw-center rw-ovr-col">{row.player.summaryRatings.overallRating}</td>
                <td>
                  <div
                    class="rw-tier-group"
                    role="group"
                    aria-label={`Minute tier for ${row.player.displayName}`}
                  >
                    {#each REWRITE_TIER_OPTIONS as option (option.value)}
                      <button
                        type="button"
                        class="rw-tier-pill"
                        aria-pressed={row.tier === option.value}
                        data-active={row.tier === option.value ? 'true' : undefined}
                        disabled={busy}
                        onclick={(event) => {
                          event.stopPropagation();
                          onSetTier(row.player.playerId, option.value);
                        }}
                      >
                        {option.label}
                      </button>
                    {/each}
                  </div>
                </td>
                <td>
                  <div
                    class="rw-min-ctrl"
                    data-pinned={isPinned ? 'true' : undefined}
                    role="presentation"
                    onclick={(event) => event.stopPropagation()}
                  >
                    {#if onSetMinutes}
                      <button
                        type="button"
                        class="rw-min-step"
                        aria-label={`Decrease minutes for ${row.player.displayName}`}
                        disabled={busy || currentMin <= 0}
                        onclick={() =>
                          onSetMinutes(row.player.playerId, Math.max(0, currentMin - 1))}
                      >
                        –
                      </button>
                      <input
                        type="range"
                        class="rw-min-slider"
                        min="0"
                        max="40"
                        step="1"
                        value={currentMin}
                        style={`--rw-min-pct:${(currentMin / 40) * 100}%`}
                        aria-label={`Minutes for ${row.player.displayName}`}
                        disabled={busy}
                        onchange={(event) =>
                          onSetMinutes(row.player.playerId, Number(event.currentTarget.value))}
                      />
                      <button
                        type="button"
                        class="rw-min-step"
                        aria-label={`Increase minutes for ${row.player.displayName}`}
                        disabled={busy || currentMin >= 40}
                        onclick={() =>
                          onSetMinutes(row.player.playerId, Math.min(40, currentMin + 1))}
                      >
                        +
                      </button>
                    {:else}
                      <div class="rw-min-track">
                        <span
                          class="rw-min-fill"
                          style:width={`${Math.min(100, (row.expectedMinutes / 40) * 100)}%`}
                        ></span>
                      </div>
                    {/if}
                    <strong
                      class="rw-min-val"
                      title={isPinned ? 'Pinned target' : 'Auto-allocated'}
                    >
                      {currentMin}{#if isPinned}<i class="rw-pin-dot" aria-hidden="true"></i>{/if}
                    </strong>
                    {#if delta > 1}
                      <span class="rw-delta rw-delta-up"><ArrowUp size={10} />{delta}</span>
                    {:else if delta < -1}
                      <span class="rw-delta rw-delta-down"
                        ><ArrowDown size={10} />{Math.abs(delta)}</span
                      >
                    {:else}
                      <span class="rw-delta rw-delta-flat" aria-hidden="true"></span>
                    {/if}
                  </div>
                </td>
                <td class="rw-num rw-real-min">{row.realMinutes.toFixed(1)}</td>
                <td>
                  <div class="rw-fatigue-cell">
                    <Meter
                      value={row.fatigue}
                      max={100}
                      size="sm"
                      tone={fatigueTone(row.fatigue)}
                      ariaLabel={`Fatigue for ${row.player.displayName}`}
                      valueText={`${freshnessLabel(row.fatigue)} ${Math.round(row.fatigue)}%`}
                    />
                    <span class="rw-fatigue-label" data-tone={fatigueTone(row.fatigue)}>
                      <i class="rw-fatigue-dot" aria-hidden="true"></i>
                      {freshnessLabel(row.fatigue)}
                    </span>
                  </div>
                </td>
                <td class="rw-num rw-fit-col">{row.fit}%</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

      <p class="rw-panel-note">
        <HeartPulse size={13} aria-hidden="true" />
        Use the sliders or <strong>– / +</strong> to pin exact target minutes (0–40). Unpinned
        teammates automatically absorb the remainder to keep total team minutes at 240. Changing a
        player’s tier releases their manual pin.
        {#if plan.warnings.length === 0}
          <span class="rw-ok-inline"
            ><ShieldCheck size={13} aria-hidden="true" /> All roles aligned.</span
          >
        {/if}
      </p>
    </section>
  {/if}
</div>

<style>
  .rw-kicker {
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-gold {
    color: var(--rw-real) !important;
  }

  .rw-roster {
    display: grid;
    gap: 0.75rem;
    color: var(--rw-ink);
  }

  /* Top Bar */
  .rw-roster-topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0.7rem 0.9rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.25rem;
    background: var(--rw-bg-elev);
  }

  .rw-roster-team {
    display: flex;
    align-items: center;
    gap: 0.65rem;
  }

  .rw-roster-title {
    margin: 0.1rem 0 0;
    font-family: var(--font-display);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-roster-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 0.65rem;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
  }

  .rw-chip {
    padding: 0.22rem 0.48rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.18rem;
    background: #111218;
  }

  .rw-chip b {
    color: #ffffff;
  }

  .rw-chip-warn b {
    color: var(--rw-bad);
  }

  @media (max-width: 640px) {
    .rw-chip-pos {
      display: none;
    }
  }

  /* Selected Player Hero Banner */
  .rw-hero {
    display: grid;
    gap: 0.9rem;
    padding: 0.9rem 1rem;
    border: 1px solid var(--rw-line-strong);
    border-radius: 0.3rem;
    background:
      radial-gradient(
        60% 120% at 8% 10%,
        color-mix(in oklab, var(--rw-accent) 28%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(135deg, #1b1d25 0%, #111218 100%);
  }

  @media (min-width: 880px) {
    .rw-hero {
      grid-template-columns: 9.5rem minmax(0, 1fr) 11.5rem;
      align-items: center;
    }
  }

  .rw-hero-portrait {
    position: relative;
    height: 10.5rem;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    border-bottom: 2px solid var(--rw-lime);
    background: radial-gradient(
      85% 95% at 50% 85%,
      color-mix(in oklab, var(--rw-accent) 34%, #222530) 0%,
      transparent 76%
    );
    overflow: hidden;
  }

  .rw-hero-tier {
    position: absolute;
    z-index: 2;
    bottom: 0.35rem;
    left: 0.35rem;
    padding: 0.14rem 0.42rem;
    border-radius: 0.14rem;
    background: #0b0d10;
    color: #f8f9fb;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-hero-tier[data-tier='star'] {
    background: var(--rw-lime);
    color: #0b0d10;
  }

  .rw-hero-main {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
  }

  .rw-hero-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .rw-hero-id {
    min-width: 0;
  }

  .rw-hero-kicker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .rw-tag {
    padding: 0.08rem 0.32rem;
    border-radius: 0.14rem;
    background: #252834;
    color: #f8f9fb;
    font-size: 0.5rem;
    font-weight: 800;
  }

  .rw-tag-lime {
    background: var(--rw-lime);
    color: #0b0d10;
  }

  .rw-tag-red {
    background: var(--rw-bad);
    color: #ffffff;
  }

  .rw-hero-name {
    margin: 0.15rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.85rem, 4vw, 2.85rem);
    font-weight: 800;
    line-height: 0.9;
    text-transform: uppercase;
  }

  .rw-hero-vitals {
    margin: 0.35rem 0 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
  }

  .rw-hero-vitals b {
    color: #ffffff;
  }

  .rw-hero-vitals span {
    margin-inline: 0.25rem;
    color: var(--rw-dim);
  }

  /* Signature OVR Ring Gauge (Screenshot 4) */
  .rw-ovr-ring {
    flex: none;
    display: grid;
    place-items: center;
    width: 4.9rem;
    height: 4.9rem;
    border-radius: 999px;
    background: conic-gradient(
      var(--rw-ring-color) 0 var(--rw-ring-pct),
      #2a2d3a var(--rw-ring-pct) 100%
    );
    padding: 0.42rem;
    box-shadow: 0 8px 20px -8px rgb(0 0 0 / 0.8);
  }

  .rw-ovr-inner {
    display: grid;
    place-items: center;
    align-content: center;
    width: 100%;
    height: 100%;
    border-radius: 999px;
    background: #14151c;
    line-height: 1;
  }

  .rw-ovr-inner span {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-ovr-inner strong {
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 1.85rem;
    font-weight: 800;
  }

  .rw-hero-attrs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.35rem 1rem;
  }

  @media (max-width: 520px) {
    .rw-hero-attrs {
      grid-template-columns: 1fr;
    }
  }

  .rw-attr {
    display: grid;
    grid-template-columns: 5.8rem minmax(0, 1fr) 1.7rem;
    align-items: center;
    gap: 0.45rem;
  }

  .rw-attr-label {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .rw-attr-track {
    height: 0.34rem;
    border-radius: 999px;
    background: #272a36;
    overflow: hidden;
  }

  .rw-attr-track span {
    display: block;
    height: 100%;
    border-radius: 999px;
  }

  .rw-attr-val {
    color: #ffffff;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 800;
    text-align: right;
  }

  .rw-hero-stats {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .rw-hero-stat {
    display: grid;
    gap: 0.1rem;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.2rem;
    background: #101116;
  }

  .rw-hero-stat span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-hero-stat strong {
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .rw-hero-stat strong em {
    color: var(--rw-muted);
    font-size: 0.72em;
    font-style: normal;
  }

  .rw-hero-stat strong[data-tone='positive'] {
    color: var(--rw-good);
  }
  .rw-hero-stat strong[data-tone='warning'] {
    color: var(--rw-warn);
  }
  .rw-hero-stat strong[data-tone='negative'] {
    color: var(--rw-bad);
  }

  /* Warning strip */
  .rw-warn-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem 0.85rem;
    padding: 0.55rem 0.75rem;
    border: 1px solid rgb(245 158 11 / 0.35);
    border-radius: 0.25rem;
    background: rgb(245 158 11 / 0.09);
  }

  .rw-warn-head {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    color: var(--rw-warn);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
  }

  .rw-warn-items {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .rw-warn-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.2rem 0.5rem;
    border: 1px solid rgb(245 158 11 / 0.35);
    border-radius: 0.16rem;
    background: #16171d;
    color: #f8f9fb;
    font-size: 0.68rem;
    cursor: pointer;
  }

  .rw-warn-chip span {
    color: var(--rw-warn);
    font-family: var(--font-mono);
    font-size: 0.56rem;
  }

  /* Shared Panels */
  .rw-panel {
    min-width: 0;
    padding: 0.9rem 1rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.28rem;
    background: var(--rw-bg-elev);
  }

  .rw-card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.7rem;
  }

  .rw-card-title {
    margin: 0.12rem 0 0;
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-card-icon {
    display: grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.2rem;
    color: var(--rw-muted);
    background: #111218;
  }

  /* Minutes Per Position Balance Bars (Screenshot 5) */
  .rw-pos-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
    margin-bottom: 0.55rem;
  }

  .rw-pos-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.12rem;
    font-weight: 800;
    letter-spacing: 0.05em;
  }

  .rw-pos-legend {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .rw-pos-grid {
    display: grid;
    gap: 0.45rem;
  }

  .rw-pos-row {
    display: grid;
    grid-template-columns: 2.1rem minmax(0, 1fr) 2.2rem 3.4rem;
    align-items: center;
    gap: 0.65rem;
  }

  .rw-pos-label {
    color: var(--rw-ink);
    font-family: var(--font-display);
    font-size: 0.92rem;
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .rw-pos-track {
    position: relative;
    height: 0.45rem;
    border-radius: 999px;
    background: #272a36;
  }

  .rw-pos-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    transition: width 240ms ease;
  }

  .rw-pos-fill[data-balanced='true'] {
    background: linear-gradient(90deg, #16a34a, #4ade80);
  }

  .rw-pos-fill[data-balanced='false'] {
    background: linear-gradient(90deg, #d97706, #f59e0b);
  }

  .rw-pos-target {
    position: absolute;
    top: -0.2rem;
    bottom: -0.2rem;
    width: 2px;
    background: rgb(255 255 255 / 0.55);
  }

  .rw-pos-num {
    color: #ffffff;
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 800;
    text-align: right;
  }

  .rw-pos-sec {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    text-align: right;
  }

  /* Rotation Table with Electric Volt-Lime Active Row (Screenshots 4 & 5!) */
  .rw-roster-table-wrap {
    overflow-x: auto;
    border: 1px solid var(--rw-line);
    border-radius: 0.22rem;
  }

  .rw-roster-table {
    width: 100%;
    min-width: 44rem;
    border-collapse: collapse;
    font-size: 0.76rem;
  }

  .rw-roster-table thead th {
    padding: 0.52rem 0.55rem;
    border-bottom: 1px solid var(--rw-line-strong);
    background: #0d0e13;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-align: left;
    text-transform: uppercase;
  }

  .rw-roster-table tbody tr {
    cursor: pointer;
    border-bottom: 1px solid rgb(255 255 255 / 0.11);
    background: #171922;
    transition: background-color 110ms ease;
  }

  .rw-roster-table tbody tr:nth-child(even):not([data-selected='true']):not([data-out='true']) {
    background: #12141b;
  }

  .rw-roster-table tbody tr:hover:not([data-selected='true']) {
    background: #232735;
  }

  .rw-roster-table tbody tr[data-out='true']:not([data-selected='true']) {
    background: rgb(239 68 68 / 0.13);
  }

  /* SIGNATURE ELECTRIC LIME ACTIVE ROW — crisp separation for every child */
  .rw-roster-table tbody tr[data-selected='true'] {
    background: #d4f536 !important;
    color: #0b0d10 !important;
    border-bottom: 2px solid #0b0d10 !important;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.45);
  }

  .rw-roster-table tbody tr[data-selected='true'] :global(.rw-face) {
    border: 2px solid #0b0d10 !important;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
  }

  .rw-roster-table tbody tr[data-selected='true'] th,
  .rw-roster-table tbody tr[data-selected='true'] td,
  .rw-roster-table tbody tr[data-selected='true'] .rw-player-name,
  .rw-roster-table tbody tr[data-selected='true'] .rw-player-meta,
  .rw-roster-table tbody tr[data-selected='true'] .rw-ovr-col,
  .rw-roster-table tbody tr[data-selected='true'] .rw-pos-col,
  .rw-roster-table tbody tr[data-selected='true'] .rw-min-val,
  .rw-roster-table tbody tr[data-selected='true'] .rw-real-min,
  .rw-roster-table tbody tr[data-selected='true'] .rw-fit-col {
    color: #0b0d10 !important;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-min-track {
    background: rgb(11 13 16 / 0.22);
    border: 1px solid rgb(11 13 16 / 0.28);
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-min-fill {
    background: #0b0d10;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-tier-group {
    border: 1.5px solid rgb(11 13 16 / 0.35);
    background: rgb(11 13 16 / 0.14);
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-tier-pill {
    color: rgb(11 13 16 / 0.85);
    font-weight: 800;
  }

  .rw-roster-table
    tbody
    tr[data-selected='true']
    .rw-tier-pill:hover:not(:disabled):not([data-active='true']) {
    background: rgb(11 13 16 / 0.14);
    color: #0b0d10;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-tier-pill[data-active='true'] {
    background: #0b0d10;
    color: #d4f536;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
  }

  /* Keep semantic fatigue bar colors vividly visible inside a dark capsule on the lime row */
  .rw-roster-table tbody tr[data-selected='true'] :global(.ui-meter-track) {
    background: #0b0d10 !important;
    height: 0.52rem !important;
    padding: 1.5px !important;
    border-radius: 999px !important;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-fatigue-label {
    background: #0b0d10;
    padding: 0.12rem 0.38rem;
    border-radius: 0.16rem;
    width: fit-content;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-fatigue-label[data-tone='positive'] {
    color: #4ade80 !important;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-fatigue-label[data-tone='accent'],
  .rw-roster-table tbody tr[data-selected='true'] .rw-fatigue-label[data-tone='warning'] {
    color: #fbbf24 !important;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-fatigue-label[data-tone='negative'] {
    color: #f87171 !important;
  }

  .rw-roster-table tbody th,
  .rw-roster-table tbody td {
    padding: 0.45rem 0.55rem;
    text-align: left;
    vertical-align: middle;
  }

  .rw-roster-table .rw-num {
    text-align: right;
  }

  .rw-roster-table .rw-center {
    text-align: center;
  }

  .rw-player-row {
    display: flex;
    align-items: center;
    gap: 0.55rem;
  }

  .rw-player-cell {
    display: grid;
    min-width: 8.5rem;
  }

  .rw-player-name {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-weight: 700;
    line-height: 1.15;
  }

  .rw-rookie {
    display: inline-grid;
    place-items: center;
    width: 0.95rem;
    height: 0.95rem;
    border-radius: 0.14rem;
    background: #272a36;
    color: #d4f536;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    font-weight: 800;
  }

  .rw-player-meta {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
  }

  .rw-out-ink {
    color: var(--rw-bad);
  }

  .rw-pos-col {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-weight: 800;
  }

  .rw-ovr-col {
    font-family: var(--font-display);
    font-size: 1.12rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rw-tier-group {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    padding: 0.18rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 0.26rem;
    background: #0a0b0f;
  }

  .rw-tier-pill {
    min-height: 1.6rem;
    padding: 0.18rem 0.52rem;
    border: 0;
    border-radius: 0.18rem;
    background: transparent;
    color: #8c93a5;
    font-family: var(--font-display);
    font-size: 0.72rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    line-height: 1;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease;
  }

  .rw-tier-pill:hover:not(:disabled):not([data-active='true']) {
    background: rgb(255 255 255 / 0.09);
    color: #f8f9fb;
  }

  .rw-tier-pill:focus-visible {
    outline: 2px solid var(--rw-lime);
    outline-offset: 1px;
  }

  .rw-tier-pill[data-active='true'] {
    background: #3b4257;
    color: #ffffff;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.22);
  }

  .rw-tier-pill:first-child[data-active='true'] {
    background: rgb(212 245 54 / 0.22);
    color: #d4f536;
    box-shadow: inset 0 0 0 1px rgb(212 245 54 / 0.65);
  }

  .rw-tier-pill:disabled {
    cursor: wait;
    opacity: 0.55;
  }

  .rw-board-head-right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .rw-reset-mins-btn {
    padding: 0.3rem 0.62rem;
    border: 1px solid rgb(212 245 54 / 0.45);
    border-radius: 0.2rem;
    background: rgb(212 245 54 / 0.12);
    color: #d4f536;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
  }

  .rw-reset-mins-btn:hover:not(:disabled) {
    background: #d4f536;
    color: #0b0d10;
  }

  .rw-min-ctrl {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 11.4rem;
  }

  .rw-min-step {
    display: grid;
    place-items: center;
    flex: none;
    width: 1.4rem;
    height: 1.4rem;
    border: 1px solid rgb(255 255 255 / 0.22);
    border-radius: 0.16rem;
    background: #0a0b0f;
    color: #f8f9fb;
    font-family: var(--font-mono);
    font-size: 0.85rem;
    font-weight: 800;
    line-height: 1;
    cursor: pointer;
  }

  .rw-min-step:hover:not(:disabled) {
    border-color: #d4f536;
    color: #d4f536;
  }

  .rw-min-step:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .rw-min-slider {
    --rw-min-pct: 50%;
    flex: 1;
    min-width: 4.6rem;
    height: 1.25rem;
    margin: 0;
    background: transparent;
    cursor: pointer;
    appearance: none;
    -webkit-appearance: none;
  }

  .rw-min-slider::-webkit-slider-runnable-track {
    height: 0.42rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 999px;
    background: linear-gradient(
      to right,
      #f8f9fb 0 var(--rw-min-pct),
      #0a0b0f var(--rw-min-pct) 100%
    );
  }

  .rw-min-slider::-webkit-slider-thumb {
    box-sizing: border-box;
    width: 0.88rem;
    height: 0.88rem;
    margin-top: -0.27rem;
    border: 2px solid #0b0d10;
    border-radius: 999px;
    background: #d4f536;
    appearance: none;
    -webkit-appearance: none;
  }

  .rw-min-slider::-moz-range-track {
    height: 0.42rem;
    border: 1px solid rgb(255 255 255 / 0.18);
    border-radius: 999px;
    background: #0a0b0f;
  }

  .rw-min-slider::-moz-range-progress {
    height: 0.42rem;
    border-radius: 999px;
    background: #f8f9fb;
  }

  .rw-min-slider::-moz-range-thumb {
    width: 0.88rem;
    height: 0.88rem;
    border: 2px solid #0b0d10;
    border-radius: 999px;
    background: #d4f536;
  }

  .rw-min-ctrl[data-pinned='true'] .rw-min-slider::-webkit-slider-runnable-track {
    background: linear-gradient(
      to right,
      #d4f536 0 var(--rw-min-pct),
      #0a0b0f var(--rw-min-pct) 100%
    );
  }

  .rw-min-ctrl[data-pinned='true'] .rw-min-slider::-moz-range-progress {
    background: #d4f536;
  }

  .rw-pin-dot {
    display: inline-block;
    width: 0.3rem;
    height: 0.3rem;
    margin-left: 0.12rem;
    border-radius: 999px;
    background: #d4f536;
    vertical-align: super;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-min-step {
    border-color: rgb(11 13 16 / 0.4);
    background: rgb(11 13 16 / 0.14);
    color: #0b0d10;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-min-step:hover:not(:disabled) {
    background: #0b0d10;
    color: #d4f536;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-min-slider::-webkit-slider-runnable-track {
    border-color: rgb(11 13 16 / 0.32);
    background: linear-gradient(
      to right,
      #0b0d10 0 var(--rw-min-pct),
      rgb(11 13 16 / 0.2) var(--rw-min-pct) 100%
    );
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-min-slider::-webkit-slider-thumb {
    border-color: #d4f536;
    background: #0b0d10;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-min-slider::-moz-range-track {
    border-color: rgb(11 13 16 / 0.32);
    background: rgb(11 13 16 / 0.2);
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-min-slider::-moz-range-progress {
    background: #0b0d10;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-min-slider::-moz-range-thumb {
    border-color: #d4f536;
    background: #0b0d10;
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-pin-dot {
    background: #0b0d10;
  }

  .rw-min-track {
    flex: 1;
    height: 0.42rem;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 999px;
    background: #0a0b0f;
    overflow: hidden;
  }

  .rw-min-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: #f8f9fb;
  }

  .rw-min-val {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 800;
    min-width: 1.85rem;
    text-align: right;
    white-space: nowrap;
  }

  .rw-delta {
    display: inline-flex;
    align-items: center;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    min-width: 1.85rem;
    flex: none;
  }

  .rw-delta-flat {
    visibility: hidden;
  }

  .rw-delta-up {
    color: var(--rw-good);
  }

  .rw-delta-down {
    color: var(--rw-bad);
  }

  .rw-roster-table tbody tr[data-selected='true'] .rw-delta-up,
  .rw-roster-table tbody tr[data-selected='true'] .rw-delta-down {
    color: #0b0d10;
  }

  .rw-real-min {
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
  }

  .rw-fatigue-cell {
    display: grid;
    gap: 0.24rem;
    min-width: 5.5rem;
  }

  .rw-fatigue-label {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--rw-muted);
  }

  .rw-fatigue-dot {
    display: inline-block;
    width: 0.38rem;
    height: 0.38rem;
    border-radius: 999px;
    background: currentColor;
  }

  .rw-fatigue-label[data-tone='positive'] {
    color: var(--rw-good);
  }
  .rw-fatigue-label[data-tone='warning'] {
    color: var(--rw-warn);
  }
  .rw-fatigue-label[data-tone='negative'] {
    color: var(--rw-bad);
  }

  .rw-fit-col {
    font-family: var(--font-display);
    font-size: 0.96rem;
    font-weight: 800;
  }

  /* Court */
  .rw-court-wrap {
    overflow: hidden;
    border-radius: 0.25rem;
  }

  .rw-court-player {
    display: grid;
    justify-items: center;
    gap: 0.18rem;
    padding: 0;
    border: 0;
    background: transparent;
    color: #ffffff;
    cursor: pointer;
    text-shadow: 0 1px 3px rgb(0 0 0 / 0.8);
  }

  .rw-court-monogram {
    position: relative;
    display: grid;
    place-items: center;
  }

  .rw-court-monogram em {
    position: absolute;
    top: -0.45rem;
    left: -0.5rem;
    padding: 0.1rem 0.28rem;
    border-radius: 0.14rem;
    background: #d4f536;
    color: #0b0d10;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    font-weight: 800;
    text-shadow: none;
  }

  .rw-court-name {
    max-width: 6.8rem;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 0.82rem;
    font-weight: 800;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .rw-court-meta {
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    color: #f8f9fb;
  }

  .rw-court-out,
  .rw-court-star {
    padding: 0.08rem 0.3rem;
    border-radius: 0.12rem;
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    text-shadow: none;
  }

  .rw-court-out {
    background: #ef4444;
    color: #ffffff;
  }

  .rw-court-star {
    background: #d4f536;
    color: #0b0d10;
  }

  .rw-panel-note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.65rem;
    margin: 0.65rem 0 0;
    color: var(--rw-muted);
    font-size: 0.72rem;
  }

  .rw-ok-inline {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    color: var(--rw-good);
    font-weight: 700;
  }
</style>
