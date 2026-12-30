<script lang="ts">
  import type { RewriteRunState, RewriteScenario, RewriteTier } from '@hoop-rush/data-contracts';
  import { computeRewriteMinutePlan, rewritePlayerIdentityFit } from '@hoop-rush/engine';
  import { AlertTriangle } from '@lucide/svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import { formatPositions } from '#lib/player-positions.js';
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
    fatigueTone,
    freshnessLabel,
    playerOf,
    tierLabel,
    userTeamOf,
  } from './rewrite-presentation.js';
  import RewriteRosterBoard from './RewriteRosterBoard.svelte';
  import RewriteRosterCourt from './RewriteRosterCourt.svelte';

  let {
    scenario,
    run,
    busy = false,
    onSetTier,
    onSetMinutes = undefined,
    onClearMinutes = undefined,
    onSetMinuteTargets = undefined,
    onResetMinutes = undefined,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    busy?: boolean;
    onSetTier: (playerId: string, tier: RewriteTier) => void;
    onSetMinutes?: (playerId: string, minutes: number) => void;
    onClearMinutes?: (playerId: string) => void;
    onSetMinuteTargets?: (targets: Record<string, number>) => void;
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
      class="flex flex-wrap gap-x-2.5 gap-y-1.5 font-mono text-[0.6875rem] font-bold text-[var(--rw-muted)]"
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
        class="m-0 inline-flex items-center gap-1.5 font-mono text-[0.6875rem] font-extrabold text-[var(--rw-warn)]"
      >
        <AlertTriangle size={14} aria-hidden="true" /> ROTATION FLAGS ({plan.warnings.length})
      </p>
      <div class="flex flex-wrap gap-1.5">
        {#each plan.warnings as warning (warning.playerId)}
          <button
            type="button"
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-[0.16rem] border border-amber-500/35 bg-[#16171d] px-2 py-1 text-[0.6875rem] text-[#f8f9fb]"
            onclick={() => selectPlayer(warning.playerId)}
          >
            <strong>{playerOf(team, warning.playerId)?.displayName ?? warning.playerId}</strong>
            <span class="font-mono text-[0.6875rem] text-[var(--rw-warn)]">
              {Math.round(warning.expectedMinutes)}m vs {Math.round(warning.realMinutes)}m real
            </span>
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if viewMode === 'court'}
    <RewriteRosterCourt
      {run}
      starters={starterPlayers}
      {health}
      expectedMinutes={plan.expectedMinutes}
      selectedPlayerId={selectedRow?.player.playerId ?? null}
      onSelect={selectPlayer}
    />
  {:else}
    <RewriteRosterBoard
      {rosterRows}
      {positionMinutes}
      {pinnedTargets}
      {pinnedCount}
      {busy}
      hasWarnings={plan.warnings.length > 0}
      selectedPlayerId={selectedRow?.player.playerId ?? null}
      {onSetTier}
      {onSetMinutes}
      {onClearMinutes}
      {onSetMinuteTargets}
      {onResetMinutes}
      onSelect={selectPlayer}
    />
  {/if}
</div>
