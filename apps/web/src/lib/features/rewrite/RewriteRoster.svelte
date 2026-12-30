<script lang="ts">
  import type { RewriteRunState, RewriteScenario, RewriteTier } from '@hoop-rush/data-contracts';
  import { computeRewriteMinutePlan, rewritePlayerIdentityFit } from '@hoop-rush/engine';
  import { AlertTriangle } from '@lucide/svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import { formatPositions } from '#lib/player-positions.js';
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
  import RewriteRosterList from './RewriteRosterList.svelte';
  import RewriteRosterPositions from './RewriteRosterPositions.svelte';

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

  type RosterSection = 'rotation' | 'players' | 'positions';
  const rosterSectionOptions: readonly { readonly value: RosterSection; readonly label: string }[] =
    [
      { value: 'rotation', label: 'Rotation Board' },
      { value: 'players', label: 'Player List' },
      { value: 'positions', label: 'Position Minutes' },
    ];
  let rosterSection = $state<RosterSection>('rotation');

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

<div class="grid gap-3.5 text-[var(--rw-ink)]">
  <!-- Selected Player 2K-style band (shared presentation; Rewrite owns the data) -->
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
      class="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 rounded border border-amber-500/35 bg-amber-500/10 px-3 py-1.5"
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

  <!-- 2K-style view tab strip: roster management tabs lead, team telemetry sits right. -->
  <div class="rw-roster-viewbar">
    <div class="rw-view-tabs">
      <SegmentedControl
        label="Roster section"
        value={rosterSection}
        size="md"
        options={rosterSectionOptions}
        onchange={(next) => (rosterSection = next)}
      />
    </div>

    <div class="flex flex-wrap items-center gap-2" aria-label="Team roster summary">
      <span class="rw-summary-chip">FIT <b>{Math.round(run.identityFit)}%</b></span>
      <span class="rw-summary-chip">AVG FATIGUE <b>{avgFatigue}%</b></span>
      <span class="rw-summary-chip" data-warn={injuredCount > 0 ? 'true' : undefined}>
        INJURED <b>{injuredCount}</b>
      </span>
    </div>
  </div>

  {#if rosterSection === 'players'}
    <RewriteRosterList
      {rosterRows}
      {pinnedTargets}
      selectedPlayerId={selectedRow?.player.playerId ?? null}
      onSelect={selectPlayer}
    />
  {:else if rosterSection === 'positions'}
    <RewriteRosterPositions {positionMinutes} />
  {:else}
    <RewriteRosterBoard
      {rosterRows}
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

<style>
  .rw-roster-viewbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem 0.9rem;
    padding: 0.42rem 0.5rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.25rem;
    background: #0d0e13;
  }

  /* Off-white active tab echoes 2K's roster-view strip without leaving the Rewrite skin. */
  .rw-view-tabs {
    display: inline-flex;
    min-width: 0;
  }
  .rw-view-tabs :global(.ui-segmented) {
    border-color: var(--rw-line-strong);
    background: #08090d;
  }
  .rw-view-tabs :global(button) {
    min-height: 2.15rem;
    padding: 0.42rem 0.9rem;
    font-size: 0.7rem;
    white-space: nowrap;
  }
  .rw-view-tabs :global(button[aria-pressed='true']) {
    background: #f4f1e8;
    color: #0b0d10;
  }

  .rw-summary-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.32rem 0.55rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.16rem;
    background: #111218;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    line-height: 1.1;
    white-space: nowrap;
  }
  .rw-summary-chip b {
    color: #ffffff;
  }
  .rw-summary-chip[data-warn='true'] b {
    color: var(--rw-bad);
  }

  @media (max-width: 680px) {
    .rw-roster-viewbar {
      align-items: stretch;
    }
    .rw-view-tabs {
      display: flex;
      width: 100%;
    }
    .rw-view-tabs :global(.ui-segmented) {
      width: 100%;
    }
    .rw-view-tabs :global(button) {
      flex: 1;
      padding-inline: 0.4rem;
    }
  }
</style>
