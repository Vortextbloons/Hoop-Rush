<script lang="ts">
  import type { RewriteRunState, RewriteScenario, RewriteTier } from '@hoop-rush/data-contracts';
  import { computeRewriteMinutePlan, rewritePlayerIdentityFit } from '@hoop-rush/engine';
  import { ShieldCheck } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import TabPanelHost from '#lib/components/ui/TabPanelHost.svelte';
  import MinutesBoard from '#lib/components/basketball/MinutesBoard.svelte';
  import PlayerSpotlight from '#lib/components/basketball/PlayerSpotlight.svelte';
  import RosterList from '#lib/components/basketball/RosterList.svelte';
  import RotationPreview from '#lib/components/basketball/RotationPreview.svelte';
  import { keyAttributesForRatings } from '#lib/components/basketball/player-hero.ts';
  import { formatPositions } from '#lib/player-positions.js';
  import {
    cycleRosterIndex,
    splitPlayerName,
    type MinutesBoardGroup,
    type MinutesBoardRow,
    type RosterListBadge,
    type RosterListRow,
    type RotationPreviewModel,
    type RotationPreviewRow,
    type SpotlightBadge,
    type SpotlightProduction,
    type SpotlightStatusCell,
  } from '#lib/ui/player-view.js';
  import {
    REWRITE_TIER_OPTIONS,
    fatigueTone,
    freshnessLabel,
    playerOf,
    tierLabel,
    userTeamOf,
  } from './rewrite-presentation.js';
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

  const MAX_PLAYER_MINUTES = 40;
  const MINUTE_BUDGET = 240;

  const pinnedTargets = $derived(run.coaching.minuteTargets ?? {});
  const pinnedCount = $derived(Object.keys(pinnedTargets).length);

  const team = $derived(userTeamOf(scenario));
  const plan = $derived(computeRewriteMinutePlan(scenario, run.coaching));
  const health = $derived(run.health[scenario.teamId]);
  const warningsByPlayer = $derived(
    new Map(plan.warnings.map((warning) => [warning.playerId, warning])),
  );

  type RosterSection = 'roster' | 'rotation';
  const rosterSectionOptions: readonly { readonly value: RosterSection; readonly label: string }[] =
    [
      { value: 'roster', label: 'Roster' },
      { value: 'rotation', label: 'Rotation & minutes' },
    ];
  let rosterSection = $state<RosterSection>('roster');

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
  const rowById = $derived(
    new Map<string, (typeof rosterRows)[number]>(
      rosterRows.map((row) => [row.player.playerId, row]),
    ),
  );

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
  const selectedIndex = $derived.by(() => {
    if (rosterRows.length === 0) return 0;
    if (selectedPlayerId === null) return 0;
    const index = rosterRows.findIndex((row) => row.player.playerId === selectedPlayerId);
    return index >= 0 ? index : 0;
  });
  const selectedRow = $derived(rosterRows[selectedIndex] ?? null);

  function selectPlayer(playerId: string): void {
    selectedPlayerId = playerId;
  }

  function selectWarningPlayer(playerId: string): void {
    selectedPlayerId = playerId;
    rosterSection = 'roster';
  }

  function cyclePlayer(delta: number): void {
    if (rosterRows.length === 0) return;
    const nextIndex = cycleRosterIndex(selectedIndex, delta, rosterRows.length);
    selectedPlayerId = rosterRows[nextIndex]?.player.playerId ?? null;
  }

  /* ── Roster list + spotlight view models ─────────────────────────────── */

  function tierBadgeKind(tier: RewriteTier): RosterListBadge['kind'] {
    if (tier === 'star') return 'starter';
    if (tier === 'rotation') return 'slot';
    return 'neutral';
  }

  const listRows = $derived.by((): RosterListRow[] =>
    rosterRows.map((row) => {
      const badges: RosterListBadge[] = [
        {
          label: tierLabel(row.tier),
          kind: tierBadgeKind(row.tier),
        },
      ];
      if (row.player.isRookie) badges.push({ label: 'Rookie', kind: 'neutral' });
      if (row.injuryGames > 0) {
        badges.push({
          label: `${row.injuryLabel ?? 'Out'} (${row.injuryGames}G)`,
          kind: 'out',
        });
      }
      if (row.warning !== null) {
        badges.push({
          label: row.warning.kind === 'star-underused' ? 'Low star min' : 'Bench heavy',
          kind: 'warn',
        });
      }
      return {
        id: row.player.playerId,
        name: row.player.displayName,
        portraitId: row.player.playerId,
        meta: `${formatPositions(row.player.positions.playable)} · Age ${row.player.age}`,
        overall: Math.round(row.player.summaryRatings.overallRating),
        minutes: Math.round(row.expectedMinutes),
        injured: row.injuryGames > 0,
        badges,
      };
    }),
  );

  const selectedBadges = $derived.by((): SpotlightBadge[] => {
    const row = selectedRow;
    if (row === null) return [];
    const badges: SpotlightBadge[] = [];
    if (row.player.isRookie) badges.push({ label: 'Rookie', tone: 'neutral' });
    if (run.coaching.developmentPlayerId === row.player.playerId) {
      badges.push({ label: 'Dev focus', tone: 'accent' });
    }
    if (row.injuryGames > 0) {
      badges.push({
        label: row.injuryLabel
          ? `${row.injuryLabel} · Out ${row.injuryGames}G`
          : `Out ${row.injuryGames}G`,
        tone: 'negative',
      });
    }
    if (row.warning !== null) {
      badges.push({
        label: row.warning.kind === 'star-underused' ? 'Low star min' : 'Bench heavy',
        tone: 'accent',
      });
    }
    return badges;
  });

  function conditionColor(row: NonNullable<typeof selectedRow>): string {
    const tone = fatigueTone(row.fatigue);
    if (tone === 'positive') return 'var(--ui-good)';
    if (tone === 'negative') return 'var(--ui-bad)';
    return 'var(--ui-warn)';
  }

  const selectedStatusCells = $derived.by((): SpotlightStatusCell[] => {
    const row = selectedRow;
    if (row === null) return [];
    return [
      { label: 'Planned', value: String(Math.round(row.expectedMinutes)), unit: 'MIN' },
      { label: 'Real', value: row.realMinutes.toFixed(1), unit: 'MIN' },
      {
        label: 'Condition',
        value: freshnessLabel(row.fatigue),
        dotColor: conditionColor(row),
      },
      { label: 'Fit', value: `${row.fit}%` },
    ];
  });

  function pctLabel(value: number | null | undefined, fallback = '—'): string {
    return value === null || value === undefined || !Number.isFinite(value)
      ? fallback
      : `${(value * 100).toFixed(1)}%`;
  }

  function pctWidth(value: number | null | undefined): number {
    return value === null || value === undefined || !Number.isFinite(value)
      ? 0
      : Math.max(0, Math.min(100, Math.round(value * 100)));
  }

  const selectedProduction = $derived.by((): SpotlightProduction => {
    const row = selectedRow;
    const player = row?.player;
    const anchors = player?.anchors;
    if (row === null || player === undefined || anchors === undefined) {
      return {
        meta: 'No real-season benchmarks',
        headline: [],
        sectionKicker: 'Real history',
        sectionTitle: 'What he really did',
        emptyTitle: 'No real-season line',
        emptyCopy: 'Real per-game benchmarks are unavailable for this player.',
      };
    }
    const perGame = (value: number | undefined): string =>
      value !== undefined && Number.isFinite(value) ? value.toFixed(1) : '—';
    return {
      meta: `${anchors.gamesPlayed} real GP`,
      sectionKicker: 'Real season · benchmarks',
      sectionTitle: 'What he really did',
      headline: [
        {
          key: 'pts',
          label: 'PTS',
          name: 'Points per game',
          value: perGame(anchors.pointsPerGame),
        },
        {
          key: 'reb',
          label: 'REB',
          name: 'Rebounds per game',
          value: perGame(anchors.reboundsPerGame),
        },
        {
          key: 'ast',
          label: 'AST',
          name: 'Assists per game',
          value: perGame(anchors.assistsPerGame),
        },
      ],
      secondary: [
        {
          key: 'stl',
          label: 'STL',
          name: 'Steals per game',
          value: perGame(anchors.stealsPerGame),
        },
        {
          key: 'blk',
          label: 'BLK',
          name: 'Blocks per game',
          value: perGame(anchors.blocksPerGame),
        },
        {
          key: 'tov',
          label: 'TOV',
          name: 'Turnovers per game',
          value: perGame(anchors.turnoversPerGame),
        },
        {
          key: 'min',
          label: 'MIN',
          name: 'Minutes per game',
          value: perGame(anchors.minutesPerGame),
        },
      ],
      splits: [
        {
          key: 'fg',
          label: 'FG%',
          name: 'Field goal percentage',
          value: pctLabel(anchors.fieldGoalPct),
          barWidth: pctWidth(anchors.fieldGoalPct),
        },
        {
          key: '3p',
          label: '3P%',
          name: 'Three-point percentage',
          value: pctLabel(anchors.threePointPct),
          barWidth: pctWidth(anchors.threePointPct),
        },
        {
          key: 'ft',
          label: 'FT%',
          name: 'Free throw percentage',
          value: pctLabel(anchors.freeThrowPct),
          barWidth: pctWidth(anchors.freeThrowPct),
        },
      ],
    };
  });

  const selectedAttributes = $derived(
    selectedRow === null ? [] : keyAttributesForRatings(selectedRow.player.detailedRatings),
  );

  /* ── Rotation board + preview view models ────────────────────────────── */

  const canEditMinutes = $derived(onSetMinutes !== undefined);

  function toMinutesRow(row: (typeof rosterRows)[number]): MinutesBoardRow {
    return {
      id: row.player.playerId,
      name: row.player.displayName,
      portraitId: row.player.playerId,
      meta: formatPositions(row.player.positions.playable),
      overall: Math.round(row.player.summaryRatings.overallRating),
      minutes: Math.round(row.expectedMinutes),
      injured: row.injuryGames > 0,
      locked: pinnedTargets[row.player.playerId] !== undefined,
    };
  }

  const rotationGroups = $derived.by((): MinutesBoardGroup[] => {
    const starterIds = plan.starters;
    const starterSet = new Set(starterIds);
    const starters = starterIds
      .map((id) => rowById.get(id))
      .filter((row): row is (typeof rosterRows)[number] => row !== undefined)
      .map(toMinutesRow);
    const reserves = rosterRows
      .filter((row) => !starterSet.has(row.player.playerId))
      .sort(
        (left, right) =>
          right.expectedMinutes - left.expectedMinutes ||
          right.player.summaryRatings.overallRating - left.player.summaryRatings.overallRating ||
          left.player.displayName.localeCompare(right.player.displayName),
      )
      .map(toMinutesRow);
    return [
      { key: 'starters', label: 'Starters', rows: starters },
      { key: 'reserves', label: 'Reserves', rows: reserves },
    ];
  });

  function toPreviewRow(row: (typeof rosterRows)[number]): RotationPreviewRow {
    return {
      id: row.player.playerId,
      name: row.player.displayName,
      portraitId: row.player.playerId,
      overall: Math.round(row.player.summaryRatings.overallRating),
      projectedMinutes: Math.round(row.expectedMinutes),
      injured: row.injuryGames > 0,
      developmentFocus: run.coaching.developmentPlayerId === row.player.playerId,
      fatigue: Math.round(row.fatigue),
    };
  }

  const previewModel = $derived.by((): RotationPreviewModel => {
    const starterIds = plan.starters;
    const starterSet = new Set(starterIds);
    const starterRows = starterIds
      .map((id) => rowById.get(id))
      .filter((row): row is (typeof rosterRows)[number] => row !== undefined)
      .map(toPreviewRow);
    const reserveRows = rosterRows
      .filter((row) => !starterSet.has(row.player.playerId))
      .map(toPreviewRow);
    const totalMinutes = rosterRows.reduce((sum, row) => sum + Math.round(row.expectedMinutes), 0);
    return {
      starters: starterRows,
      reserves: reserveRows,
      warnings: plan.warnings.map((warning) => warning.message),
      totalMinutes,
    };
  });

  function handleMinutes(playerId: string, minutes: number): void {
    if (busy) return;
    onSetMinutes?.(playerId, minutes);
  }

  function toggleMinuteLock(playerId: string): void {
    if (busy) return;
    const row = rowById.get(playerId);
    if (row === undefined) return;
    if (pinnedTargets[playerId] !== undefined) {
      onClearMinutes?.(playerId);
    } else {
      onSetMinutes?.(playerId, Math.round(row.expectedMinutes));
    }
  }

  type PresetKind = 'real' | 'even' | 'heavy';

  const rotationPool = $derived(
    rosterRows
      .filter((row) => row.expectedMinutes > 0)
      .sort((left, right) => right.expectedMinutes - left.expectedMinutes),
  );
  const pinnedSum = $derived(Object.values(pinnedTargets).reduce((sum, value) => sum + value, 0));
  const autoPool = $derived(Math.max(0, MINUTE_BUDGET - pinnedSum));
  const hasRealPreset = $derived(rosterRows.some((row) => Math.round(row.realMinutes) > 0));

  function presetRecord(kind: PresetKind): Record<string, number> {
    const record: Record<string, number> = {};
    if (kind === 'real') {
      for (const row of rosterRows) {
        const minutes = Math.round(row.realMinutes);
        if (minutes > 0) record[row.player.playerId] = Math.min(MAX_PLAYER_MINUTES, minutes);
      }
      return record;
    }
    const topTen = rotationPool.slice(0, 10);
    for (const row of rosterRows) {
      const rank = topTen.indexOf(row);
      record[row.player.playerId] =
        kind === 'even' ? (rank >= 0 ? 24 : 0) : rank < 0 ? 0 : rank < 5 ? 34 : 14;
    }
    return record;
  }

  function sameTargets(left: Record<string, number>, right: Record<string, number>): boolean {
    const leftKeys = Object.keys(left);
    if (leftKeys.length !== Object.keys(right).length) return false;
    return leftKeys.every((key) => right[key] === left[key]);
  }

  const activePreset = $derived.by((): PresetKind | null => {
    if (pinnedCount === 0) return null;
    for (const kind of ['real', 'even', 'heavy'] as const) {
      if (sameTargets(pinnedTargets, presetRecord(kind))) return kind;
    }
    return null;
  });

  function applyPreset(kind: PresetKind): void {
    if (busy || onSetMinuteTargets === undefined) return;
    onSetMinuteTargets(presetRecord(kind));
  }
</script>

<div class="rw-roster grid gap-3.5 text-[var(--rw-ink)]">
  {#if plan.warnings.length > 0}
    <Alert tone="warning" title={`Rotation flags (${plan.warnings.length})`}>
      <div class="rw-warning-row">
        {#each plan.warnings as warning (warning.playerId)}
          <button
            type="button"
            class="rw-warning-chip"
            onclick={() => selectWarningPlayer(warning.playerId)}
          >
            <strong>{playerOf(team, warning.playerId)?.displayName ?? warning.playerId}</strong>
            <span
              >{Math.round(warning.expectedMinutes)}m vs {Math.round(warning.realMinutes)}m real</span
            >
          </button>
        {/each}
      </div>
    </Alert>
  {/if}

  <div class="rw-summary-bar" aria-label="Team roster summary">
    <div class="rw-summary-chips">
      <span class="rw-summary-chip">FIT <b>{Math.round(run.identityFit)}%</b></span>
      <span class="rw-summary-chip">AVG FATIGUE <b>{avgFatigue}%</b></span>
      <span class="rw-summary-chip" data-warn={injuredCount > 0 ? 'true' : undefined}>
        INJURED <b>{injuredCount}</b>
      </span>
    </div>
    <div class="rw-summary-note">
      <ShieldCheck size={13} aria-hidden="true" />
      {#if pinnedCount > 0}
        {pinnedCount} pinned · {pinnedSum} min · {autoPool} auto
      {:else}
        Auto rotation · 240 min
      {/if}
    </div>
  </div>

  <TabPanelHost
    label="Roster section"
    value={rosterSection}
    options={rosterSectionOptions}
    onchange={(next) => (rosterSection = next)}
    idPrefix="rw-roster"
    variant="underline"
    fullWidth
  >
    {#if rosterSection === 'roster'}
      {#if selectedRow !== null}
        <div class="rw-roster-workspace">
          <div class="rw-roster-list-col">
            <p class="rw-workspace-hint">
              Pick a row to inspect. Use the arrows or ← → to cycle players.
            </p>
            <RosterList
              rows={listRows}
              selectedId={selectedRow.player.playerId}
              onSelect={selectPlayer}
              ariaLabel="Team roster"
            />
          </div>

          <PlayerSpotlight
            player={{
              id: selectedRow.player.playerId,
              name: selectedRow.player.displayName,
              firstName: splitPlayerName(selectedRow.player.displayName).firstName,
              lastName: splitPlayerName(selectedRow.player.displayName).lastName,
              portraitId: selectedRow.player.playerId,
              positionLabel: formatPositions(selectedRow.player.positions.playable),
              overall: Math.round(selectedRow.player.summaryRatings.overallRating),
              age: selectedRow.player.age,
              heightInches: selectedRow.player.heightInches,
              weightLbs: selectedRow.player.weightLbs,
            }}
            teamAbbreviation={team.abbreviation}
            kicker="Roster viewer"
            roleLabel={tierLabel(selectedRow.tier)}
            roleStarter={selectedRow.tier === 'star'}
            badges={selectedBadges}
            statusCells={selectedStatusCells}
            production={selectedProduction}
            attributes={selectedAttributes}
            cycleLabel={`${selectedIndex + 1} / ${rosterRows.length}`}
            onCycle={cyclePlayer}
          >
            {#snippet meta()}
              <Badge tone="neutral">{tierLabel(selectedRow.tier)}</Badge>
              <span><b>{selectedRow.realMinutes.toFixed(1)}</b> real MPG</span>
              {#if selectedRow.warning !== null}
                <span class="rw-warning-inline">{selectedRow.warning.message}</span>
              {/if}
            {/snippet}
          </PlayerSpotlight>
        </div>
      {/if}
    {:else}
      <div class="rw-rotation-layout">
        <div class="rw-rotation-main">
          <MinutesBoard
            groups={rotationGroups}
            budgetTotal={MINUTE_BUDGET}
            maxPerPlayer={MAX_PLAYER_MINUTES}
            disabled={busy}
            showLock={canEditMinutes}
            onMinutes={handleMinutes}
            onToggleLock={canEditMinutes ? toggleMinuteLock : null}
            message={pinnedCount > 0
              ? `${autoPool} minutes auto-allocated across unpinned players.`
              : undefined}
            note={`Drag, type, or tap − / + to pin minutes (0–${MAX_PLAYER_MINUTES}). Unpinned teammates share the remaining ${MINUTE_BUDGET}; unlock a player (or use Reset auto) to return him to automatic allocation.`}
          >
            {#snippet presets()}
              {#if onSetMinuteTargets !== undefined}
                <div class="rw-presets" aria-label="Quick rotations">
                  <span class="rw-presets-label">Quick rotations</span>
                  <div class="rw-presets-buttons">
                    <button
                      type="button"
                      class="rw-preset-btn"
                      title="Pin every player to his real minutes per game"
                      data-active={activePreset === 'real' ? 'true' : undefined}
                      aria-pressed={activePreset === 'real'}
                      disabled={busy || !hasRealPreset}
                      onclick={() => applyPreset('real')}
                    >
                      Match real minutes
                    </button>
                    <button
                      type="button"
                      class="rw-preset-btn"
                      title="Split 24 minutes evenly across the top ten rotation players"
                      data-active={activePreset === 'even' ? 'true' : undefined}
                      aria-pressed={activePreset === 'even'}
                      disabled={busy || rotationPool.length === 0}
                      onclick={() => applyPreset('even')}
                    >
                      Even top 10
                    </button>
                    <button
                      type="button"
                      class="rw-preset-btn"
                      title="Pin starters for 34 minutes and the next five for 14"
                      data-active={activePreset === 'heavy' ? 'true' : undefined}
                      aria-pressed={activePreset === 'heavy'}
                      disabled={busy || rotationPool.length === 0}
                      onclick={() => applyPreset('heavy')}
                    >
                      Heavy starters
                    </button>
                    {#if pinnedCount > 0 && onResetMinutes}
                      <button
                        type="button"
                        class="rw-preset-btn rw-preset-reset"
                        title="Release every pinned minute target"
                        disabled={busy}
                        onclick={() => onResetMinutes?.()}
                      >
                        Reset auto ({pinnedCount})
                      </button>
                    {/if}
                  </div>
                </div>
              {/if}
            {/snippet}

            {#snippet rowExtras(row)}
              {@const current = rowById.get(row.id)}
              {#if current !== undefined}
                <div
                  class="rw-tier-group"
                  role="group"
                  aria-label={`Minute tier for ${row.name}`}
                  title="Changing tier releases this player's pinned minutes"
                >
                  {#each REWRITE_TIER_OPTIONS as option (option.value)}
                    <button
                      type="button"
                      class="rw-tier-pill"
                      aria-pressed={current.tier === option.value}
                      data-active={current.tier === option.value ? 'true' : undefined}
                      disabled={busy}
                      onclick={() => onSetTier(row.id, option.value)}
                    >
                      {option.label}
                    </button>
                  {/each}
                </div>
              {/if}
            {/snippet}
          </MinutesBoard>
        </div>

        <div class="rw-rotation-side">
          <RotationPreview
            model={previewModel}
            targetTotal={MINUTE_BUDGET}
            kicker="Game plan preview"
            title="What the sim will run"
            description="Uses the same tier weights, pinned minutes and auto-allocation as game simulation. Injured players are auto-replaced."
          />
        </div>
      </div>

      <div class="mt-4">
        <RewriteRosterPositions {positionMinutes} />
      </div>
    {/if}
  </TabPanelHost>
</div>

<style>
  .rw-warning-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .rw-warning-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.25rem 0.5rem;
    border: 1px solid color-mix(in oklab, var(--ui-warn) 40%, transparent);
    border-radius: 0.2rem;
    background: color-mix(in oklab, var(--ui-surface-1) 80%, transparent);
    color: var(--ui-ink);
    font-size: 0.6875rem;
    cursor: pointer;
  }

  .rw-warning-chip span {
    color: var(--ui-warn);
    font-family: var(--ui-font-mono);
  }

  .rw-warning-chip:hover {
    border-color: var(--ui-warn);
  }

  .rw-warning-chip:focus-visible {
    outline: 2px solid var(--ui-focus, var(--ui-accent));
    outline-offset: 2px;
  }

  .rw-summary-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.9rem;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--ui-line);
    border-radius: 0.25rem;
    background: var(--ui-surface-1);
  }

  .rw-summary-chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
  }

  .rw-summary-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.3rem 0.5rem;
    border: 1px solid var(--ui-line-soft);
    border-radius: 0.16rem;
    background: var(--ui-surface-2);
    color: var(--ui-muted);
    font-family: var(--ui-font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    line-height: 1.1;
    white-space: nowrap;
  }

  .rw-summary-chip b {
    color: var(--ui-ink);
  }

  .rw-summary-chip[data-warn='true'] b {
    color: var(--ui-bad);
  }

  .rw-summary-note {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--ui-muted);
    font-family: var(--ui-font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .rw-warning-inline {
    color: var(--ui-warn);
    font-weight: 600;
  }

  .rw-roster-workspace {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.85rem;
    align-items: stretch;
  }

  @media (min-width: 1120px) {
    .rw-roster-workspace {
      grid-template-columns: minmax(22rem, 27.5rem) minmax(0, 1fr);
      gap: 0.9rem;
    }
  }

  .rw-roster-list-col {
    display: grid;
    min-width: 0;
    align-content: start;
    gap: 0.5rem;
  }

  .rw-workspace-hint {
    margin: 0;
    padding: 0 0.125rem;
    color: var(--ui-muted);
    font-size: 0.75rem;
  }

  .rw-rotation-layout {
    display: grid;
    min-width: 0;
    gap: 1rem;
  }

  @media (min-width: 1280px) {
    .rw-rotation-layout {
      grid-template-columns: minmax(0, 1fr) 20.5rem;
      align-items: start;
    }

    .rw-rotation-side {
      position: sticky;
      top: 1rem;
    }
  }

  .rw-rotation-main,
  .rw-rotation-side {
    min-width: 0;
  }

  .rw-presets {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    width: 100%;
  }

  .rw-presets-label {
    color: var(--ui-dim);
    font-family: var(--ui-font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .rw-presets-buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .rw-preset-btn {
    min-height: 2.25rem;
    padding: 0.32rem 0.55rem;
    border: 1px solid var(--ui-accent-border);
    border-radius: 0.18rem;
    background: var(--ui-accent-soft);
    color: var(--ui-accent-text);
    font-family: var(--ui-font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease,
      border-color 120ms ease;
  }

  .rw-preset-btn:hover:not(:disabled) {
    background: var(--ui-accent);
    color: var(--ui-accent-ink);
  }

  .rw-preset-btn[data-active='true'] {
    background: var(--ui-accent);
    color: var(--ui-accent-ink);
  }

  .rw-preset-btn:focus-visible {
    outline: 2px solid var(--ui-focus, var(--ui-accent));
    outline-offset: 2px;
  }

  .rw-preset-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .rw-preset-btn.rw-preset-reset {
    border-color: var(--ui-line-strong);
    background: var(--ui-surface-2);
    color: var(--ui-muted);
  }

  .rw-preset-btn.rw-preset-reset:hover:not(:disabled) {
    border-color: var(--ui-accent);
    background: var(--ui-accent);
    color: var(--ui-accent-ink);
  }

  .rw-tier-group {
    display: inline-flex;
    align-items: center;
    gap: 0.15rem;
    padding: 0.18rem;
    border: 1px solid var(--ui-line-strong);
    border-radius: 0.26rem;
    background: var(--ui-surface-well);
  }

  .rw-tier-pill {
    min-height: 2.25rem;
    padding: 0.18rem 0.55rem;
    border: 0;
    border-radius: 0.18rem;
    background: transparent;
    color: var(--ui-muted);
    font-family: var(--ui-font-display);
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
    background: var(--ui-accent-soft);
    color: var(--ui-ink);
  }

  .rw-tier-pill:focus-visible {
    outline: 2px solid var(--ui-focus, var(--ui-accent));
    outline-offset: 1px;
  }

  .rw-tier-pill[data-active='true'] {
    background: var(--ui-accent);
    color: var(--ui-accent-ink);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--ui-ink) 22%, transparent);
  }

  .rw-tier-pill:disabled {
    cursor: wait;
    opacity: 0.55;
  }

  @media (pointer: coarse), (max-width: 900px) {
    .rw-tier-pill {
      min-height: 2.75rem;
    }
    .rw-preset-btn {
      min-height: 2.75rem;
    }
  }
</style>
