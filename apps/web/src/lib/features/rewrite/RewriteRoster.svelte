<script lang="ts">
  import type { RewriteRunState, RewriteScenario, RewriteTier } from '@hoop-rush/data-contracts';
  import { computeRewriteMinutePlan, rewritePlayerIdentityFit } from '@hoop-rush/engine';
  import {
    Activity,
    AlertTriangle,
    ArrowDown,
    ArrowUp,
    CircleDot,
    HeartPulse,
    ShieldCheck,
  } from '@lucide/svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import CourtCanvas from '#lib/components/basketball/CourtCanvas.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import PlayerHero from '#lib/components/basketball/PlayerHero.svelte';
  import {
    formatHeightLabel,
    keyAttributesForRatings,
    type PlayerHeroStat,
    type PlayerHeroTag,
    type PlayerHeroVital,
  } from '#lib/components/basketball/player-hero.ts';
  import {
    REWRITE_TIER_OPTIONS,
    fatigueTone,
    freshnessLabel,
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
  const plan = $derived(computeRewriteMinutePlan(scenario, run.coaching));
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
    const totals: Record<string, { primary: number; secondary: number; count: number }> =
      Object.fromEntries(POSITIONS.map((pos) => [pos, { primary: 0, secondary: 0, count: 0 }]));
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
  const keyAttributes = $derived(
    selectedRow === null ? [] : keyAttributesForRatings(selectedRow.player.detailedRatings),
  );

  // Hero presentation is shared; tags/vitals/stats below are Rewrite-owned
  // (injury, development focus, minute plan vs. real anchors).
  const heroTags = $derived.by((): PlayerHeroTag[] => {
    const row = selectedRow;
    if (row === null) return [];
    const tags: PlayerHeroTag[] = [];
    if (row.player.isRookie) tags.push({ label: 'ROOKIE' });
    if (run.coaching.developmentPlayerId === row.player.playerId) {
      tags.push({ label: 'DEV FOCUS', tone: 'lime' });
    }
    if (row.injuryGames > 0) tags.push({ label: `OUT ${row.injuryGames}G`, tone: 'red' });
    return tags;
  });
  const heroVitals = $derived.by((): PlayerHeroVital[] => {
    const row = selectedRow;
    if (row === null) return [];
    return [
      { label: 'HT', value: formatHeightLabel(row.player.heightInches) },
      { label: 'WT', value: String(row.player.weightLbs ?? '—') },
      { label: 'AGE', value: String(row.player.age) },
      { label: 'FIT', value: `${row.fit}%` },
    ];
  });
  const heroStats = $derived.by((): PlayerHeroStat[] => {
    const row = selectedRow;
    if (row === null) return [];
    const conditionTone = fatigueTone(row.fatigue);
    return [
      {
        label: 'MIN / REAL',
        value: String(Math.round(row.expectedMinutes)),
        subValue: row.realMinutes.toFixed(1),
      },
      {
        label: 'CONDITION',
        value: freshnessLabel(row.fatigue),
        tone: conditionTone === 'accent' ? 'default' : conditionTone,
      },
      {
        label: 'REAL PPG',
        value: row.player.anchors ? row.player.anchors.pointsPerGame.toFixed(1) : '—',
        tone: 'accent',
      },
      {
        label: 'USG / 3PT',
        value: `${row.player.tendencies.usageRate.toFixed(0)}%`,
        subValue: `${row.player.tendencies.threePointRate.toFixed(0)}%`,
      },
    ];
  });

  function selectPlayer(playerId: string): void {
    selectedPlayerId = playerId;
  }
</script>

<div class="grid gap-3 text-[var(--rw-ink)]">
  <!-- Compact Franchise Status Header (Screenshot 4 top bar) -->
  <div
    class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-3.5 py-2.5"
  >
    <div class="flex items-center gap-2.5">
      <TeamLogo {team} seasonKey={scenario.seasonKey} size="md" eager />
      <div>
        <p class="bcast-kicker">ROSTER & ROTATIONS · {scenario.seasonKey}</p>
        <h2 class="mt-0.5 font-display text-[1.45rem] leading-none font-extrabold uppercase">
          {team.displayName}
        </h2>
      </div>
    </div>

    <div
      class="flex flex-wrap gap-x-2.5 gap-y-1.5 font-mono text-[0.58rem] font-bold text-[var(--rw-muted)]"
    >
      <span
        class="inline-flex items-center gap-1 rounded-[0.18rem] border border-[var(--rw-line-soft)] bg-[#111218] px-2 py-1 [&>b]:text-white"
      >
        FIT <b>{Math.round(run.identityFit)}%</b>
      </span>
      <span
        class="inline-flex items-center gap-1 rounded-[0.18rem] border border-[var(--rw-line-soft)] bg-[#111218] px-2 py-1 [&>b]:text-white"
      >
        AVG FATIGUE <b>{avgFatigue}%</b>
      </span>
      <span
        class={[
          'inline-flex items-center gap-1 rounded-[0.18rem] border border-[var(--rw-line-soft)] bg-[#111218] px-2 py-1 [&>b]:text-white',
          injuredCount > 0 && '[&>b]:text-[var(--rw-bad)]',
        ]}
      >
        INJURED <b>{injuredCount}</b>
      </span>
      <span
        class="inline-flex items-center gap-1 rounded-[0.18rem] border border-[var(--rw-line-soft)] bg-[#111218] px-2 py-1 [&>b]:text-white max-[640px]:hidden"
      >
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

  <!-- Selected Player Hero Inspector (shared presentation; Rewrite owns the data) -->
  {#if selectedRow !== null}
    <PlayerHero
      player={selectedRow.player}
      overall={selectedRow.player.summaryRatings.overallRating}
      kicker={`${team.abbreviation} · ${formatPositions(selectedRow.player.positions.playable)}`}
      tags={heroTags}
      vitals={heroVitals}
      tierLabel={tierLabel(selectedRow.tier)}
      tierHighlight={selectedRow.tier === 'star'}
      attributes={keyAttributes}
      stats={heroStats}
      legacyMask
    />
  {/if}

  <!-- Expectation flags strip -->
  {#if plan.warnings.length > 0}
    <div
      class="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded border border-amber-500/35 bg-amber-500/10 px-3 py-2"
      aria-live="polite"
    >
      <p
        class="m-0 inline-flex items-center gap-1.5 font-mono text-[0.58rem] font-extrabold text-[var(--rw-warn)]"
      >
        <AlertTriangle size={14} aria-hidden="true" /> ROTATION FLAGS ({plan.warnings.length})
      </p>
      <div class="flex flex-wrap gap-1.5">
        {#each plan.warnings as warning (warning.playerId)}
          <button
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-[0.16rem] border border-amber-500/35 bg-[#16171d] px-2 py-1 text-[0.68rem] text-[#f8f9fb]"
            onclick={() => selectPlayer(warning.playerId)}
          >
            <strong>{playerOf(team, warning.playerId)?.displayName ?? warning.playerId}</strong>
            <span class="font-mono text-[0.56rem] text-[var(--rw-warn)]">
              {Math.round(warning.expectedMinutes)}m vs {Math.round(warning.realMinutes)}m real
            </span>
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if viewMode === 'court'}
    <!-- Court View -->
    <Panel as="section" padding="sm" aria-labelledby="rw-court-title">
      <div
        class="mb-3 flex items-start justify-between gap-3 [&_h3]:mt-0.5 [&_h3]:font-display [&_h3]:text-[1.35rem] [&_h3]:leading-none [&_h3]:font-extrabold [&_h3]:uppercase"
      >
        <div>
          <p class="bcast-kicker">AUTO STARTING FIVE</p>
          <h3
            id="rw-court-title"
            class="mt-0.5 font-display text-[1.35rem] leading-none font-extrabold uppercase"
          >
            On the Floor
          </h3>
        </div>
        <span
          class="grid h-[1.9rem] w-[1.9rem] place-items-center rounded-[0.2rem] border border-[var(--rw-line)] bg-[#111218] text-[var(--rw-muted)]"
          aria-hidden="true"
        >
          <CircleDot size={16} />
        </span>
      </div>
      <div class="overflow-hidden rounded">
        <CourtCanvas
          ariaLabel="Projected starting five on the court"
          style="--court-radius: 0.35rem; --court-min-height: 360px; --court-min-height-sm: 440px; --court-slot-width: 90px; --court-slot-width-sm: 112px; --court-band-inset: 12%; --court-line: rgba(255,255,255,0.58); --court-key-line: rgba(255,255,255,0.46);"
        >
          {#snippet slot({ index, label })}
            {@const player = starterPlayers[index] ?? null}
            {#if player}
              {@const healthEntry = health?.players[player.playerId]}
              {@const tier = run.coaching.tiers[player.playerId] ?? 'rotation'}
              <button
                type="button"
                class="grid cursor-pointer justify-items-center gap-1 border-0 bg-transparent p-0 text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.8)]"
                data-out={(healthEntry?.injuryGamesRemaining ?? 0) > 0 ? 'true' : undefined}
                data-selected={selectedRow?.player.playerId === player.playerId
                  ? 'true'
                  : undefined}
                aria-label={`Inspect ${player.displayName}`}
                onclick={() => selectPlayer(player.playerId)}
              >
                <div
                  class="relative grid place-items-center [&>em]:absolute [&>em]:-top-[0.45rem] [&>em]:-left-2 [&>em]:rounded-[0.14rem] [&>em]:bg-[#d4f536] [&>em]:px-1 [&>em]:py-0.5 [&>em]:font-mono [&>em]:text-[0.5rem] [&>em]:font-extrabold [&>em]:text-[#0b0d10] [&>em]:not-italic [&>em]:[text-shadow:none]"
                >
                  <PlayerFace
                    {player}
                    size="court"
                    ring={selectedRow?.player.playerId === player.playerId ? 'lime' : 'strong'}
                    eager
                    legacyMask
                  />
                  <em>{label}</em>
                </div>
                <span
                  class="max-w-[6.8rem] overflow-hidden font-display text-[0.82rem] font-extrabold whitespace-nowrap uppercase text-ellipsis"
                >
                  {player.displayName}
                </span>
                <span class="font-mono text-[0.52rem] font-bold text-[#f8f9fb]">
                  {player.summaryRatings.overallRating} OVR · {Math.round(
                    plan.expectedMinutes[player.playerId] ?? 0,
                  )}M
                </span>
                {#if (healthEntry?.injuryGamesRemaining ?? 0) > 0}
                  <span
                    class="rounded-[0.12rem] px-1 py-0.5 font-mono text-[0.48rem] font-extrabold [text-shadow:none] bg-red-500 text-white"
                  >
                    OUT {healthEntry?.injuryGamesRemaining}
                  </span>
                {:else if tier === 'star'}
                  <span
                    class="rounded-[0.12rem] px-1 py-0.5 font-mono text-[0.48rem] font-extrabold [text-shadow:none] bg-[#d4f536] text-[#0b0d10]"
                  >
                    STAR
                  </span>
                {/if}
              </button>
            {:else}
              <div
                class="grid cursor-pointer justify-items-center gap-1 border-0 bg-transparent p-0 text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.8)]"
              >
                <div
                  class="relative grid place-items-center [&>em]:absolute [&>em]:-top-[0.45rem] [&>em]:-left-2 [&>em]:rounded-[0.14rem] [&>em]:bg-[#d4f536] [&>em]:px-1 [&>em]:py-0.5 [&>em]:font-mono [&>em]:text-[0.5rem] [&>em]:font-extrabold [&>em]:text-[#0b0d10] [&>em]:not-italic [&>em]:[text-shadow:none]"
                >
                  <span>+</span><em>{label}</em>
                </div>
              </div>
            {/if}
          {/snippet}
        </CourtCanvas>
      </div>
      <p
        class="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.72rem] text-[var(--rw-muted)]"
      >
        Starters are set automatically from your minute tiers and positional fit. Tap any starter to
        inspect their attributes above.
      </p>
    </Panel>
  {:else}
    <!-- Minutes Per Position Balance Bars (Screenshot 5!) -->
    <Panel as="section" padding="sm" aria-labelledby="rw-pos-title">
      <div class="mb-2 flex flex-wrap items-baseline justify-between gap-1.5">
        <h3 id="rw-pos-title" class="m-0 font-display text-[1.12rem] font-extrabold tracking-wide">
          MINUTES PER POSITION
        </h3>
        <span class="font-mono text-[0.54rem] font-bold tracking-[0.08em] text-[var(--rw-dim)]">
          TARGET: 48 MIN PRIMARY
        </span>
      </div>
      <div class="grid gap-1.5">
        {#each positionMinutes as p (p.pos)}
          <div class="grid grid-cols-[2.1rem_minmax(0,1fr)_2.2rem_3.4rem] items-center gap-2.5">
            <span
              class="font-display text-[0.92rem] font-extrabold tracking-[0.04em] text-[var(--rw-ink)]"
            >
              {p.pos}
            </span>
            <div class="relative h-[0.45rem] rounded-full bg-[#272a36]">
              <span
                class="block h-full rounded-full transition-[width] duration-300 {p.balanced
                  ? 'bg-[linear-gradient(90deg,#16a34a,#4ade80)]'
                  : 'bg-[linear-gradient(90deg,#d97706,#f59e0b)]'}"
                data-balanced={p.balanced ? 'true' : 'false'}
                style:width={`${p.pct}%`}
              ></span>
              <i
                class="absolute -top-[0.2rem] -bottom-[0.2rem] w-0.5 bg-white/55"
                style:left="66.6%"
              ></i>
            </div>
            <span class="text-right font-mono text-[0.68rem] font-extrabold text-white">
              {p.primary}
            </span>
            <span
              class="text-right font-mono text-[0.52rem] text-[var(--rw-dim)]"
              title="Secondary eligible minutes"
            >
              {p.secondary} SEC
            </span>
          </div>
        {/each}
      </div>
    </Panel>

    <!-- Volt-Lime Highlighted Rotation Board (Screenshots 4 & 5!) -->
    <Panel as="section" padding="sm" aria-labelledby="rw-roster-table-title">
      <div
        class="mb-3 flex items-start justify-between gap-3 [&_h3]:mt-0.5 [&_h3]:font-display [&_h3]:text-[1.35rem] [&_h3]:leading-none [&_h3]:font-extrabold [&_h3]:uppercase"
      >
        <div>
          <p class="bcast-kicker">DRAG SLIDERS OR TAP – / + TO ADJUST MINUTES</p>
          <h3
            id="rw-roster-table-title"
            class="mt-0.5 font-display text-[1.35rem] leading-none font-extrabold uppercase"
          >
            Rotation Board
          </h3>
        </div>
        <div class="flex items-center gap-2">
          {#if pinnedCount > 0 && onResetMinutes}
            <Button
              size="sm"
              tone="secondary"
              class="border-[rgb(212_245_54/0.45)] bg-[rgb(212_245_54/0.12)] font-mono text-[0.56rem] font-extrabold tracking-[0.06em] text-[#d4f536] uppercase hover:bg-[#d4f536] hover:text-[#0b0d10]"
              disabled={busy}
              onclick={() => onResetMinutes()}
            >
              Reset Auto ({pinnedCount})
            </Button>
          {/if}
          <span
            class="grid h-[1.9rem] w-[1.9rem] place-items-center rounded-[0.2rem] border border-[var(--rw-line)] bg-[#111218] text-[var(--rw-muted)]"
            aria-hidden="true"
          >
            <Activity size={16} />
          </span>
        </div>
      </div>

      <div class="overflow-x-auto rounded-[0.22rem] border border-[var(--rw-line)]">
        <table
          class="rw-roster-table w-full min-w-176 border-collapse text-[0.76rem] [&_tbody_td]:px-2 [&_tbody_td]:py-1.5 [&_tbody_td]:text-left [&_tbody_td]:align-middle [&_tbody_th]:px-2 [&_tbody_th]:py-1.5 [&_tbody_th]:text-left [&_tbody_th]:align-middle [&_thead_th]:border-b [&_thead_th]:border-[var(--rw-line-strong)] [&_thead_th]:bg-[#0d0e13] [&_thead_th]:px-2 [&_thead_th]:py-2 [&_thead_th]:font-mono [&_thead_th]:text-[0.54rem] [&_thead_th]:font-extrabold [&_thead_th]:tracking-[0.08em] [&_thead_th]:text-[var(--rw-muted)] [&_thead_th]:uppercase"
        >
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Pos</th>
              <th scope="col" class="text-center">OVR</th>
              <th scope="col">Tier</th>
              <th scope="col">Minutes</th>
              <th scope="col" class="text-right">Real</th>
              <th scope="col">Fatigue</th>
              <th scope="col" class="text-right">Fit</th>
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
                  <div class="flex items-center gap-2">
                    <PlayerFace
                      player={row.player}
                      size="sm"
                      ring={selected ? 'none' : 'soft'}
                      legacyMask
                    />
                    <div class="grid min-w-34">
                      <span class="inline-flex items-center gap-1 font-bold leading-[1.15]">
                        {row.player.displayName}
                        {#if row.player.isRookie}<em
                            class="grid h-3.5 w-3.5 place-items-center rounded-[0.14rem] bg-[#272a36] font-mono text-[0.5rem] font-extrabold text-[#d4f536] not-italic"
                          >
                            R
                          </em>{/if}
                      </span>
                      <span class="font-mono text-[0.54rem] text-[var(--rw-muted)]">
                        age {row.player.age}
                        {#if row.injuryGames > 0}
                          · <b class="text-[var(--rw-bad)]">
                            {row.injuryLabel ?? 'OUT'} ({row.injuryGames}G)
                          </b>
                        {/if}
                      </span>
                    </div>
                  </div>
                </th>
                <td class="font-mono text-[0.64rem] font-extrabold text-[var(--rw-muted)]">
                  {row.player.positions.playable[0] ?? 'SF'}
                </td>
                <td class="text-center font-display text-[1.12rem] font-extrabold tabular-nums">
                  {row.player.summaryRatings.overallRating}
                </td>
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
                      <span
                        class="inline-flex min-w-7 flex-none items-center font-mono text-[0.56rem] font-extrabold text-[var(--rw-good)]"
                      >
                        <ArrowUp size={10} />{delta}
                      </span>
                    {:else if delta < -1}
                      <span
                        class="inline-flex min-w-7 flex-none items-center font-mono text-[0.56rem] font-extrabold text-[var(--rw-bad)]"
                      >
                        <ArrowDown size={10} />{Math.abs(delta)}
                      </span>
                    {:else}
                      <span
                        class="inline-flex min-w-7 flex-none items-center font-mono text-[0.56rem] font-extrabold invisible"
                        aria-hidden="true"
                      ></span>
                    {/if}
                  </div>
                </td>
                <td class="text-right font-mono text-[0.62rem] font-bold text-[var(--rw-real)]">
                  {row.realMinutes.toFixed(1)}
                </td>
                <td>
                  <div class="grid min-w-22 gap-1">
                    <Meter
                      value={row.fatigue}
                      max={100}
                      size="sm"
                      tone={fatigueTone(row.fatigue)}
                      ariaLabel={`Fatigue for ${row.player.displayName}`}
                      valueText={`${freshnessLabel(row.fatigue)} ${Math.round(row.fatigue)}%`}
                    />
                    <span
                      class="inline-flex items-center gap-1 font-mono text-[0.52rem] font-extrabold tracking-[0.04em] uppercase [&>i]:inline-block [&>i]:h-1.5 [&>i]:w-1.5 [&>i]:rounded-full [&>i]:bg-current data-[tone=accent]:text-[var(--rw-warn)] data-[tone=negative]:text-[var(--rw-bad)] data-[tone=positive]:text-[var(--rw-good)] data-[tone=warning]:text-[var(--rw-warn)]"
                      data-tone={fatigueTone(row.fatigue)}
                    >
                      <i aria-hidden="true"></i>
                      {freshnessLabel(row.fatigue)}
                    </span>
                  </div>
                </td>
                <td class="text-right font-display text-[0.96rem] font-extrabold">{row.fit}%</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

      <p
        class="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[0.72rem] text-[var(--rw-muted)]"
      >
        <HeartPulse size={13} aria-hidden="true" />
        Use the sliders or <strong>– / +</strong> to pin exact target minutes (0–40). Unpinned
        teammates automatically absorb the remainder to keep total team minutes at 240. Changing a
        player’s tier releases their manual pin.
        {#if plan.warnings.length === 0}
          <span class="inline-flex items-center gap-1 font-bold text-[var(--rw-good)]">
            <ShieldCheck size={13} aria-hidden="true" /> All roles aligned.
          </span>
        {/if}
      </p>
    </Panel>
  {/if}
</div>

<style>
  /* Rotation table row states + signature volt-lime selected row */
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
  .rw-roster-table tbody tr[data-selected='true'] {
    background: #d4f536 !important;
    color: #0b0d10 !important;
    border-bottom: 2px solid #0b0d10 !important;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.45);
  }
  .rw-roster-table tbody tr[data-selected='true'] :global(.player-face) {
    border: 2px solid #0b0d10 !important;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
  }
  .rw-roster-table tbody tr[data-selected='true'] :is(th, td, span, b, strong) {
    color: #0b0d10 !important;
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
  .rw-roster-table tbody tr[data-selected='true'] :global(.ui-meter-track) {
    background: #0b0d10 !important;
    height: 0.52rem !important;
    padding: 1.5px !important;
    border-radius: 999px !important;
  }
  .rw-roster-table tbody tr[data-selected='true'] [data-tone] {
    background: #0b0d10;
    padding: 0.12rem 0.38rem;
    border-radius: 0.16rem;
    width: fit-content;
  }
  .rw-roster-table tbody tr[data-selected='true'] [data-tone='positive'] {
    color: #4ade80 !important;
  }
  .rw-roster-table tbody tr[data-selected='true'] [data-tone='accent'],
  .rw-roster-table tbody tr[data-selected='true'] [data-tone='warning'] {
    color: #fbbf24 !important;
  }
  .rw-roster-table tbody tr[data-selected='true'] [data-tone='negative'] {
    color: #f87171 !important;
  }
  /* Minute tier pills */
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
  /* Minute stepper + slider (variable-driven fill; pinned = lime) */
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
    border: 1px solid var(--min-line, rgb(255 255 255 / 0.18));
    border-radius: 999px;
    background: linear-gradient(
      to right,
      var(--min-fill, #f8f9fb) 0 var(--rw-min-pct),
      var(--min-rest, #0a0b0f) var(--rw-min-pct) 100%
    );
  }
  .rw-min-slider::-webkit-slider-thumb {
    box-sizing: border-box;
    width: 0.88rem;
    height: 0.88rem;
    margin-top: -0.27rem;
    border: 2px solid var(--min-thumb-line, #0b0d10);
    border-radius: 999px;
    background: var(--min-thumb, #d4f536);
    appearance: none;
    -webkit-appearance: none;
  }
  .rw-min-slider::-moz-range-track {
    height: 0.42rem;
    border: 1px solid var(--min-line, rgb(255 255 255 / 0.18));
    border-radius: 999px;
    background: var(--min-rest, #0a0b0f);
  }
  .rw-min-slider::-moz-range-progress {
    height: 0.42rem;
    border-radius: 999px;
    background: var(--min-fill, #f8f9fb);
  }
  .rw-min-slider::-moz-range-thumb {
    width: 0.88rem;
    height: 0.88rem;
    border: 2px solid var(--min-thumb-line, #0b0d10);
    border-radius: 999px;
    background: var(--min-thumb, #d4f536);
  }
  .rw-min-ctrl[data-pinned='true'] {
    --min-fill: #d4f536;
  }
  .rw-pin-dot {
    display: inline-block;
    width: 0.3rem;
    height: 0.3rem;
    margin-left: 0.12rem;
    border-radius: 999px;
    background: var(--min-thumb, #d4f536);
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
  .rw-roster-table tbody tr[data-selected='true'] .rw-min-ctrl {
    --min-line: rgb(11 13 16 / 0.32);
    --min-fill: #0b0d10;
    --min-rest: rgb(11 13 16 / 0.2);
    --min-thumb: #0b0d10;
    --min-thumb-line: #d4f536;
    --min-track-rest: rgb(11 13 16 / 0.22);
    --min-track-line: rgb(11 13 16 / 0.28);
  }
  .rw-min-track {
    flex: 1;
    height: 0.42rem;
    border: 1px solid var(--min-track-line, rgb(255 255 255 / 0.14));
    border-radius: 999px;
    background: var(--min-track-rest, #0a0b0f);
    overflow: hidden;
  }
  .rw-min-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--min-fill, #f8f9fb);
  }
  .rw-min-val {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 800;
    min-width: 1.85rem;
    text-align: right;
    white-space: nowrap;
  }
</style>
