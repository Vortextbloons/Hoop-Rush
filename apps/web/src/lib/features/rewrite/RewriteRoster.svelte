<script lang="ts">
  import type {
    RewritePlayer,
    RewriteRunState,
    RewriteScenario,
    RewriteTier,
  } from '@hoop-rush/data-contracts';
  import { rewritePlayerIdentityFit } from '@hoop-rush/engine';
  import { Activity, AlertTriangle, CircleDot, HeartPulse, ShieldCheck } from '@lucide/svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import CourtCanvas from '#lib/components/basketball/CourtCanvas.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import RewritePlayerFace from './RewritePlayerFace.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import {
    REWRITE_TIER_OPTIONS,
    fatigueTone,
    freshnessLabel,
    minutePlanFor,
    playerOf,
    tierLabel,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    busy = false,
    onSetTier,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    busy?: boolean;
    onSetTier: (playerId: string, tier: RewriteTier) => void;
  } = $props();

  const team = $derived(userTeamOf(scenario));
  const plan = $derived(minutePlanFor(scenario, run.coaching));
  const health = $derived(run.health[scenario.teamId]);
  const warningsByPlayer = $derived(
    new Map(plan.warnings.map((warning) => [warning.playerId, warning])),
  );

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

  const starterPlayers = $derived(
    plan.starters.map((playerId) => playerOf(team, playerId) ?? null),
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
        label: 'Scoring touch',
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

  function systemFitNote(fit: number): string {
    if (fit >= 85) return 'Natural fit for the system';
    if (fit >= 72) return 'Comfortable, some edges to sharpen';
    return 'Still learning the system';
  }

  function fatigueNote(fatigue: number): string {
    return `${freshnessLabel(fatigue)} · ${Math.round(fatigue)}%`;
  }
</script>

<div class="rw-roster">
  <div class="rw-roster-top">
    <div class="rw-roster-team">
      <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="md" eager />
      <div>
        <p class="rw-kicker">Inherited roster · {scenario.seasonKey}</p>
        <h2 class="rw-roster-title">{team.displayName}</h2>
      </div>
    </div>
    <div class="rw-roster-gauge">
      <div class="rw-roster-gauge-head">
        <span>Team Identity Fit</span>
        <strong>{Math.round(run.identityFit)}%</strong>
      </div>
      <Meter
        value={run.identityFit}
        max={100}
        ariaLabel="Team identity fit"
        valueText={`${Math.round(run.identityFit)} percent`}
        tone="primary"
      />
      <p class="rw-roster-gauge-note">
        {run.coaching.systemId === scenario.nativeSystem
          ? `${scenario.coachName}’s native system. This roster already speaks it.`
          : `Learning ${run.coaching.systemId.replaceAll('-', ' ')} on the fly. Early turnovers and shot quality will soften as fit climbs.`}
      </p>
    </div>
  </div>

  <div class="rw-roster-warnings" aria-live="polite">
    {#if plan.warnings.length === 0}
      <p class="rw-roster-ok">
        <ShieldCheck size={15} aria-hidden="true" /> Minute tiers line up with real-season roles. No expectation
        flags.
      </p>
    {:else}
      <p class="rw-roster-warn-head">
        <AlertTriangle size={15} aria-hidden="true" /> Expectation flags
      </p>
      <ul class="rw-roster-warn-list">
        {#each plan.warnings as warning (warning.playerId)}
          <li data-kind={warning.kind}>
            <strong>{playerOf(team, warning.playerId)?.displayName ?? warning.playerId}</strong>
            <span>{warning.message}</span>
            <em
              >{Math.round(warning.expectedMinutes)} min vs {Math.round(warning.realMinutes)} real</em
            >
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  {#if selectedRow !== null}
    {@const selected = selectedRow}
    <section class="rw-player-hero" aria-label={`Selected player: ${selected.player.displayName}`}>
      <div class="rw-player-portrait">
        <RewritePlayerFace player={selected.player} size="fill" eager />
        <span class="rw-player-portrait-tier" data-tier={selected.tier}
          >{tierLabel(selected.tier)}</span
        >
      </div>
      <div class="rw-player-hero-main">
        <div class="rw-player-hero-id">
          <div class="rw-player-hero-name-wrap">
            <p class="rw-player-hero-kicker">
              {team.abbreviation} · {scenario.seasonKey}
              {#if selected.player.isRookie}<span class="rw-rookie-tag">Rookie</span>{/if}
              {#if run.coaching.developmentPlayerId === selected.player.playerId}
                <span class="rw-dev-tag">Development focus</span>
              {/if}
            </p>
            <h3 class="rw-player-hero-name">{selected.player.displayName}</h3>
            <p class="rw-player-hero-bio">
              {formatPositions(selected.player.positions.playable)}
              <span>·</span> Age {selected.player.age}
              <span>·</span>
              {heightLabel(selected.player.heightInches)}
              {#if selected.player.weightLbs !== null}
                <span>·</span> {selected.player.weightLbs} lbs
              {/if}
            </p>
          </div>
          <div
            class="rw-ovr-ring"
            aria-label={`Overall rating ${selected.player.summaryRatings.overallRating}`}
          >
            <span class="rw-ovr-ring-label">OVR</span>
            <strong>{selected.player.summaryRatings.overallRating}</strong>
          </div>
        </div>
        <div class="rw-player-hero-stats">
          <div class="rw-hero-stat">
            <span>Projected minutes</span>
            <strong>{Math.round(selected.expectedMinutes)}</strong>
            <em>Real baseline {selected.realMinutes.toFixed(1)}</em>
          </div>
          <div class="rw-hero-stat">
            <span>Identity Fit</span>
            <strong>{selected.fit}%</strong>
            <em>{systemFitNote(selected.fit)}</em>
          </div>
          <div class="rw-hero-stat">
            <span>Condition</span>
            <strong>{freshnessLabel(selected.fatigue)}</strong>
            <em
              >{selected.injuryGames > 0
                ? `${selected.injuryLabel ?? 'Injured'} · out ${selected.injuryGames}g`
                : `Fatigue ${Math.round(selected.fatigue)}%`}</em
            >
          </div>
          <div class="rw-hero-stat">
            <span>Projected role</span>
            <strong>{tierLabel(selected.tier)}</strong>
            <em
              >{selected.player.anchors
                ? `${selected.player.anchors.pointsPerGame.toFixed(1)} PPG real`
                : '—'}</em
            >
          </div>
        </div>
        <div class="rw-player-attrs" aria-label="Key attributes">
          {#each keyAttributes as attr (attr.label)}
            <div class="rw-attr">
              <span class="rw-attr-label">{attr.label}</span>
              <div class="rw-attr-track"><span style:width={`${attr.value}%`}></span></div>
              <span class="rw-attr-value">{attr.value}</span>
            </div>
          {/each}
        </div>
      </div>
      <div class="rw-player-hero-side">
        <dl class="rw-player-side-facts">
          <div>
            <dt>Usage</dt>
            <dd>{selected.player.tendencies.usageRate.toFixed(1)}%</dd>
          </div>
          <div>
            <dt>3PT rate</dt>
            <dd>{selected.player.tendencies.threePointRate.toFixed(0)}%</dd>
          </div>
          <div>
            <dt>Real minutes</dt>
            <dd class="rw-real-ink">{selected.realMinutes.toFixed(1)}</dd>
          </div>
          <div>
            <dt>Real scoring</dt>
            <dd class="rw-real-ink">
              {selected.player.anchors ? selected.player.anchors.pointsPerGame.toFixed(1) : '—'}
            </dd>
          </div>
        </dl>
        {#if selected.warning}
          <p class="rw-player-hero-warning">
            <AlertTriangle size={13} aria-hidden="true" />
            {selected.warning.message}
          </p>
        {:else}
          <p class="rw-player-hero-ok">
            <ShieldCheck size={13} aria-hidden="true" /> In line with real-season expectations.
          </p>
        {/if}
      </div>
    </section>
  {/if}

  <div class="rw-roster-layout">
    <section class="rw-court-card" aria-labelledby="rw-court-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Auto starting five</p>
          <h3 id="rw-court-title" class="rw-card-title">On the floor</h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><CircleDot size={16} /></span>
      </div>
      <div class="rw-court-wrap">
        <CourtCanvas
          ariaLabel="Projected starting five on the court"
          class="rw-court"
          style="--court-radius: 0.65rem; --court-min-height: 360px; --court-min-height-sm: 440px; --court-slot-width: 86px; --court-slot-width-sm: 104px; --court-band-inset: 12%; --court-line: rgba(255,255,255,0.52); --court-key-line: rgba(255,255,255,0.42);"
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
                  <RewritePlayerFace {player} size="court" ring="strong" eager />
                  <em>{label}</em>
                </div>
                <span class="rw-court-name">{player.displayName}</span>
                <span class="rw-court-meta">
                  {tierLabel(tier)} · {Math.round(plan.expectedMinutes[player.playerId] ?? 0)} min
                </span>
                {#if (healthEntry?.injuryGamesRemaining ?? 0) > 0}
                  <span class="rw-court-out">OUT {healthEntry?.injuryGamesRemaining}</span>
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
      <p class="rw-court-note">
        Starters are chosen from your minute tiers and positional fit. The coach handles foul
        trouble and tired legs automatically.
      </p>
    </section>

    <section class="rw-roster-table-card" aria-labelledby="rw-roster-table-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Minute tiers & fatigue</p>
          <h3 id="rw-roster-table-title" class="rw-card-title">Rotation board</h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Activity size={16} /></span>
      </div>
      <div class="rw-roster-table-wrap">
        <table class="rw-roster-table">
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col">Tier</th>
              <th scope="col" class="rw-num">Min</th>
              <th scope="col" class="rw-num">Real</th>
              <th scope="col">Fatigue</th>
              <th scope="col" class="rw-num">Fit</th>
            </tr>
          </thead>
          <tbody>
            {#each rosterRows as row (row.player.playerId)}
              <tr
                data-warning={row.warning?.kind}
                data-out={row.injuryGames > 0 ? 'true' : undefined}
                data-selected={selectedRow?.player.playerId === row.player.playerId
                  ? 'true'
                  : undefined}
                onclick={() => selectPlayer(row.player.playerId)}
              >
                <th scope="row">
                  <div class="rw-player-row">
                    <RewritePlayerFace player={row.player} size="sm" ring="soft" />
                    <div class="rw-player-cell">
                      <span class="rw-player-name">
                        {row.player.displayName}
                        {#if row.player.isRookie}<em class="rw-rookie-tag">R</em>{/if}
                      </span>
                      <span class="rw-player-meta">
                        {formatPositions(row.player.positions.playable)} · age {row.player.age}
                        {#if row.injuryGames > 0}
                          · <strong class="rw-out-ink"
                            >{row.injuryLabel ?? 'Out'} ({row.injuryGames}g)</strong
                          >
                        {/if}
                      </span>
                    </div>
                  </div>
                </th>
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
                        onclick={() => onSetTier(row.player.playerId, option.value)}
                      >
                        {option.label}
                      </button>
                    {/each}
                  </div>
                </td>
                <td class="rw-num rw-min-cell">
                  <strong>{Math.round(row.expectedMinutes)}</strong>
                  {#if row.warning}
                    <span class="rw-flag" title={row.warning.message}>
                      <AlertTriangle size={11} aria-hidden="true" />
                    </span>
                  {/if}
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
                      valueText={fatigueNote(row.fatigue)}
                    />
                    <span class="rw-fatigue-label" data-tone={fatigueTone(row.fatigue)}>
                      {freshnessLabel(row.fatigue)}
                    </span>
                  </div>
                </td>
                <td class="rw-num rw-fit-cell">
                  <span data-low={row.fit < 70 ? 'true' : undefined}>{row.fit}%</span>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="rw-table-note">
        <HeartPulse size={13} aria-hidden="true" />
        Real minutes are the expectation baseline. Stars far below their real workload or bench players
        far above it are flagged.
      </p>
    </section>
  </div>
</div>

<style>
  .rw-kicker {
    margin: 0;
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .rw-roster {
    display: grid;
    gap: 1rem;
    color: #f3efe6;
  }

  .rw-roster-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 1rem 1.5rem;
    padding: 1rem 1.15rem;
    border: 1px solid #26323e;
    border-radius: 0.8rem;
    background: #10161d;
  }

  .rw-roster-team {
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }

  .rw-roster-title {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 3vw, 2rem);
    font-weight: 800;
    letter-spacing: 0.012em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-roster-gauge {
    flex: 1 1 17rem;
    max-width: 26rem;
  }

  .rw-roster-gauge-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.3rem;
    color: #b7c3ce;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-roster-gauge-head strong {
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: 1.25rem;
    line-height: 1;
  }

  .rw-roster-gauge-note {
    margin: 0.35rem 0 0;
    color: #8f9eac;
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .rw-roster-warnings {
    padding: 0.75rem 0.9rem;
    border: 1px solid #26323e;
    border-radius: 0.7rem;
    background: #0e151c;
  }

  .rw-roster-ok {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    color: #a8d8bf;
    font-size: 0.78rem;
  }

  .rw-roster-warn-head {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0 0 0.45rem;
    color: #efd59e;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-roster-warn-list {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-roster-warn-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3rem 0.55rem;
    font-size: 0.76rem;
    color: #b7c3ce;
  }

  .rw-roster-warn-list strong {
    color: #f3efe6;
  }

  .rw-roster-warn-list em {
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-style: normal;
    font-weight: 700;
    text-transform: uppercase;
  }

  .rw-player-hero {
    display: grid;
    gap: 1rem;
    padding: 1rem 1.1rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 34%, #26323e);
    border-radius: 0.85rem;
    background:
      radial-gradient(
        70% 110% at 0% 0%,
        color-mix(in oklab, var(--rw-accent) 24%, transparent) 0%,
        transparent 55%
      ),
      linear-gradient(160deg, #131c25 0%, #0d141b 100%);
  }

  @media (min-width: 900px) {
    .rw-player-hero {
      grid-template-columns: 9.5rem minmax(0, 1fr) minmax(11rem, 0.55fr);
      align-items: stretch;
    }
  }

  .rw-player-portrait {
    position: relative;
    min-height: 11rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 50%, #33424f);
    border-radius: 0.8rem;
    background: radial-gradient(
      90% 90% at 50% 0%,
      color-mix(in oklab, var(--rw-accent) 45%, #1a2631) 0%,
      #0d141b 78%
    );
  }

  .rw-player-portrait :global(.rw-face) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    background: transparent;
  }

  .rw-player-portrait :global(.rw-face > div) {
    border-radius: 0;
    background: transparent;
  }

  .rw-player-portrait :global(.rw-face img) {
    object-position: center 12%;
    background: linear-gradient(180deg, #dfe7ee 0%, #b7c4cf 100%);
    transform: scale(1.1);
  }

  .rw-player-portrait :global(.rw-face-fallback),
  .rw-player-portrait :global(.rw-face span.absolute) {
    font-size: 2rem;
    background: transparent;
    color: #fff;
  }

  .rw-player-portrait-tier {
    position: absolute;
    z-index: 2;
    bottom: 0.5rem;
    left: 50%;
    padding: 0.2rem 0.5rem;
    border: 1px solid rgb(255 255 255 / 0.28);
    border-radius: 999px;
    background: rgb(9 14 20 / 0.82);
    color: #f5f1e8;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    transform: translateX(-50%);
    backdrop-filter: blur(4px);
  }

  .rw-player-portrait-tier[data-tier='star'] {
    border-color: color-mix(in oklab, var(--rw-accent) 70%, white 20%);
    background: color-mix(in oklab, var(--rw-accent) 60%, #0b1117);
  }

  .rw-player-hero-main {
    display: grid;
    gap: 0.75rem;
    align-content: start;
    min-width: 0;
  }

  .rw-player-hero-id {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.85rem;
  }

  .rw-player-hero-name-wrap {
    min-width: 0;
  }

  .rw-player-hero-kicker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    color: #9eacba;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .rw-dev-tag {
    padding: 0.12rem 0.35rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 55%, #2c3a47);
    border-radius: 999px;
    color: #fff;
    background: color-mix(in oklab, var(--rw-accent) 24%, #131c25);
  }

  .rw-player-hero-name {
    margin: 0.25rem 0 0;
    color: #fff;
    font-family: var(--font-display);
    font-size: clamp(1.9rem, 3.8vw, 2.8rem);
    font-weight: 800;
    letter-spacing: 0.008em;
    line-height: 0.92;
    text-transform: uppercase;
  }

  .rw-player-hero-bio {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.45rem;
    margin: 0.4rem 0 0;
    color: #b7c3ce;
    font-size: 0.78rem;
  }

  .rw-player-hero-bio span {
    color: #5d7082;
  }

  .rw-ovr-ring {
    display: grid;
    flex: none;
    place-items: center;
    width: 4.4rem;
    height: 4.4rem;
    border-radius: 999px;
    background:
      radial-gradient(circle at center, #101820 0 58%, transparent 60%),
      conic-gradient(var(--rw-accent) 0 78%, #2a3845 78% 100%);
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.08);
  }

  .rw-ovr-ring-label {
    align-self: end;
    color: #9eacba;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-ovr-ring strong {
    align-self: start;
    color: #fff;
    font-family: var(--font-display);
    font-size: 1.65rem;
    font-weight: 800;
    line-height: 0.95;
  }

  .rw-player-hero-stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.5rem;
  }

  @media (max-width: 620px) {
    .rw-player-hero-stats {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .rw-hero-stat {
    display: grid;
    gap: 0.12rem;
    padding: 0.52rem 0.58rem;
    border: 1px solid #22303c;
    border-radius: 0.45rem;
    background: rgb(8 13 18 / 0.5);
  }

  .rw-hero-stat span {
    color: #8596a6;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .rw-hero-stat strong {
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-hero-stat em {
    overflow: hidden;
    color: #93a2b1;
    font-size: 0.64rem;
    font-style: normal;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-player-attrs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.35rem 0.9rem;
  }

  @media (max-width: 520px) {
    .rw-player-attrs {
      grid-template-columns: 1fr;
    }
  }

  .rw-attr {
    display: grid;
    grid-template-columns: 6.4rem minmax(0, 1fr) 1.7rem;
    align-items: center;
    gap: 0.45rem;
  }

  .rw-attr-label {
    color: #a6b3bf;
    font-size: 0.68rem;
  }

  .rw-attr-track {
    height: 0.32rem;
    overflow: hidden;
    border-radius: 999px;
    background: #1b2731;
  }

  .rw-attr-track span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, color-mix(in oklab, var(--rw-accent) 70%, #fff 8%), #f5f1e8);
  }

  .rw-attr-value {
    color: #e7edf2;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .rw-player-hero-side {
    display: grid;
    align-content: start;
    gap: 0.65rem;
    padding-left: 0.9rem;
    border-left: 1px solid #1f2b36;
  }

  @media (max-width: 899px) {
    .rw-player-hero-side {
      padding-top: 0.75rem;
      padding-left: 0;
      border-top: 1px solid #1f2b36;
      border-left: 0;
    }
  }

  .rw-player-side-facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem 0.75rem;
    margin: 0;
  }

  .rw-player-side-facts dt {
    color: #8596a6;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .rw-player-side-facts dd {
    margin: 0.12rem 0 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1.12rem;
    font-weight: 800;
    line-height: 1;
  }

  .rw-player-hero-warning,
  .rw-player-hero-ok {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin: 0;
    padding: 0.5rem 0.55rem;
    border-radius: 0.4rem;
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .rw-player-hero-warning {
    border: 1px solid rgb(231 176 75 / 0.32);
    background: rgb(231 176 75 / 0.07);
    color: #efd59e;
  }

  .rw-player-hero-ok {
    border: 1px solid rgb(139 216 180 / 0.25);
    background: rgb(139 216 180 / 0.06);
    color: #a8d8bf;
  }

  .rw-player-hero-warning :global(svg),
  .rw-player-hero-ok :global(svg) {
    flex: none;
    margin-top: 0.12rem;
  }

  .rw-roster-table tbody tr {
    cursor: pointer;
  }

  .rw-roster-table tbody tr[data-selected='true'] {
    background: color-mix(in oklab, var(--rw-accent) 15%, #0e151c);
    box-shadow: inset 3px 0 0 var(--rw-accent);
  }

  .rw-roster-layout {
    display: grid;
    gap: 1rem;
  }

  @media (min-width: 1024px) {
    .rw-roster-layout {
      grid-template-columns: minmax(20rem, 0.9fr) minmax(0, 1.45fr);
      align-items: start;
    }
  }

  .rw-court-card,
  .rw-roster-table-card {
    min-width: 0;
    padding: 1rem 1.05rem;
    border: 1px solid #26323e;
    border-radius: 0.8rem;
    background: #10161d;
  }

  .rw-card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.75rem;
  }

  .rw-card-title {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-card-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid #2a3845;
    border-radius: 0.45rem;
    color: #9eacba;
    background: #0d141b;
  }

  .rw-court-wrap {
    overflow: hidden;
    border-radius: 0.65rem;
  }

  .rw-court-player {
    display: grid;
    justify-items: center;
    gap: 0.18rem;
    padding: 0;
    border: 0;
    background: transparent;
    color: #fff;
    font: inherit;
    text-align: center;
    text-shadow: 0 1px 2px rgb(0 0 0 / 0.65);
    cursor: pointer;
    outline: none;
  }

  .rw-court-player:focus-visible .rw-court-monogram {
    outline: 3px solid var(--color-ring);
    outline-offset: 3px;
    border-radius: 999px;
  }

  .rw-court-player[data-selected='true'] .rw-court-monogram :global(.rw-face) {
    border-color: #f5f1e8;
    box-shadow:
      0 0 0 3px color-mix(in oklab, var(--rw-accent) 70%, white 10%),
      0 6px 16px rgb(27 14 2 / 0.5);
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
    border-radius: 0.22rem;
    background: #f5f1e8;
    color: #10161d;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-shadow: none;
  }

  .rw-court-name {
    max-width: 6.5rem;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 0.78rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.05;
    text-align: center;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .rw-court-meta {
    color: #f1e9db;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-align: center;
    text-transform: uppercase;
  }

  .rw-court-out {
    padding: 0.08rem 0.25rem;
    border-radius: 0.2rem;
    background: #6a2a2a;
    color: #fff;
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    text-shadow: none;
  }

  .rw-court-player[data-out='true'] .rw-court-monogram {
    filter: grayscale(0.65);
    opacity: 0.86;
  }

  .rw-court-player[data-out='true'] .rw-court-monogram em {
    filter: none;
  }

  .rw-court-note {
    margin: 0.65rem 0 0;
    color: #8f9eac;
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .rw-roster-table-wrap {
    overflow-x: auto;
    border: 1px solid #22303c;
    border-radius: 0.55rem;
  }

  .rw-roster-table {
    width: 100%;
    min-width: 40rem;
    border-collapse: collapse;
    font-size: 0.76rem;
  }

  .rw-roster-table thead th {
    padding: 0.55rem 0.55rem;
    border-bottom: 1px solid #24313d;
    background: #0c1319;
    color: #8293a3;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .rw-roster-table tbody th,
  .rw-roster-table tbody td {
    padding: 0.52rem 0.55rem;
    border-bottom: 1px solid #1b2731;
    text-align: left;
    vertical-align: middle;
  }

  .rw-roster-table tbody tr:last-child th,
  .rw-roster-table tbody tr:last-child td {
    border-bottom: 0;
  }

  .rw-roster-table tbody tr[data-out='true'] {
    background: rgb(106 42 42 / 0.12);
  }

  .rw-roster-table tbody tr[data-warning] {
    background: rgb(231 176 75 / 0.05);
  }

  .rw-roster-table .rw-num {
    text-align: right;
  }

  .rw-player-row {
    display: flex;
    align-items: center;
    gap: 0.55rem;
  }

  .rw-player-cell {
    display: grid;
    gap: 0.12rem;
    min-width: 9rem;
  }

  .rw-player-name {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: #f3efe6;
    font-weight: 700;
    line-height: 1.2;
  }

  .rw-rookie-tag {
    display: inline-grid;
    place-items: center;
    width: 1rem;
    height: 1rem;
    border-radius: 0.2rem;
    background: #263542;
    color: #c9d4de;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-style: normal;
    font-weight: 800;
  }

  .rw-player-meta {
    color: #8495a5;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    line-height: 1.35;
  }

  .rw-out-ink {
    color: #f08a7a;
  }

  .rw-tier-group {
    display: flex;
    flex-wrap: nowrap;
    gap: 0.18rem;
  }

  .rw-tier-pill {
    min-height: 1.65rem;
    padding: 0.18rem 0.38rem;
    border: 1px solid #2b3946;
    border-radius: 0.3rem;
    background: #131c25;
    color: #8c9dac;
    font-family: var(--font-display);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    cursor: pointer;
    outline: none;
    transition:
      background-color 150ms ease,
      border-color 150ms ease,
      color 150ms ease;
  }

  .rw-tier-pill:hover:not(:disabled) {
    color: #f3efe6;
    border-color: #46596b;
  }

  .rw-tier-pill:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 1px;
  }

  .rw-tier-pill[data-active='true'] {
    border-color: color-mix(in oklab, var(--rw-accent) 70%, white 12%);
    background: color-mix(in oklab, var(--rw-accent) 24%, #131c25);
    color: #fff;
  }

  .rw-tier-pill:disabled {
    cursor: wait;
    opacity: 0.55;
  }

  .rw-min-cell {
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: 1rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .rw-flag {
    display: inline-flex;
    margin-left: 0.18rem;
    color: #efd59e;
    vertical-align: -1px;
  }

  .rw-real-min {
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.65rem;
    font-variant-numeric: tabular-nums;
  }

  .rw-fatigue-cell {
    display: grid;
    gap: 0.2rem;
    min-width: 5.5rem;
  }

  .rw-fatigue-label {
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: #a5b3c0;
  }

  .rw-fatigue-label[data-tone='positive'] {
    color: #8bd8b4;
  }

  .rw-fatigue-label[data-tone='warning'] {
    color: #efd59e;
  }

  .rw-fatigue-label[data-tone='negative'] {
    color: #f08a7a;
  }

  .rw-fit-cell span {
    color: #e7edf2;
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rw-fit-cell span[data-low='true'] {
    color: #efd59e;
  }

  .rw-table-note {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin: 0.65rem 0 0;
    color: #8f9eac;
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .rw-table-note :global(svg) {
    flex: none;
    margin-top: 0.15rem;
  }
</style>
