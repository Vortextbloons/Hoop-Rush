<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { HotSeatPlayer, HotSeatState } from '@hoop-rush/data-contracts';
  import { HOT_SEAT_MAX_ROSTER_SIZE, HOT_SEAT_MIN_ROSTER_SIZE } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, Lock, RotateCcw, Save } from '@lucide/svelte';
  import PlayerHero from '#lib/components/basketball/PlayerHero.svelte';
  import {
    formatHeightLabel,
    keyAttributesForRatings,
    type PlayerHeroStat,
    type PlayerHeroTag,
    type PlayerHeroVital,
  } from '#lib/components/basketball/player-hero.ts';
  import CapBar from '#lib/components/CapBar.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import { formatMillions } from '#lib/format.js';
  import {
    capThresholdsForScenario,
    capTierLabel,
    capTierTone,
    deadlineStatusOf,
    displayDollarYearLabel,
    displayDollarsOf,
    formatMoneyForScenario,
    formatPlayerStatsShort,
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  type Tier = 'star' | 'rotation' | 'bench';

  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId ?? 'okc-2012');
  const roster = $derived(userRosterOf(run));
  const deadline = $derived(deadlineStatusOf(run));
  const tradeLockReason = $derived(
    deadline.open
      ? null
      : run.phase === 'regular-season'
        ? 'Trade deadline passed'
        : 'Trades locked during this phase',
  );
  const cap = $derived(controller.capSummary);
  const patienceBoard = $derived(controller.patienceBoard);
  const thresholds = $derived(capThresholdsForScenario(scenarioId));
  const payrollDisplay = $derived(
    cap !== null
      ? displayDollarsOf(cap.payrollDollars, scenarioId)
      : displayDollarsOf(
          roster.reduce((sum, player) => sum + player.contract.salaryDollars, 0),
          scenarioId,
        ),
  );
  const healthPlayers = $derived(run.season.health[run.userTeamId]?.players ?? {});

  let edits = $state<{
    readonly revision: number;
    readonly tiers: Record<string, Tier>;
    readonly minutes: Record<string, string>;
  } | null>(null);
  let inspectedPlayer = $state<HotSeatPlayer | null>(null);
  let pendingShopPlayer = $state<HotSeatPlayer | null>(null);

  const activeEdits = $derived(edits !== null && edits.revision === run.revision ? edits : null);
  const dirty = $derived(activeEdits !== null);

  function requestShopPlayer(player: HotSeatPlayer): void {
    if (!deadline.open || controller.busy) return;
    if (dirty) {
      pendingShopPlayer = player;
      return;
    }
    controller.openShopTarget({ kind: 'player', playerId: player.playerId });
  }

  function confirmDiscardAndShop(): void {
    const player = pendingShopPlayer;
    pendingShopPlayer = null;
    if (player === null) return;
    edits = null;
    controller.openShopTarget({ kind: 'player', playerId: player.playerId });
  }

  function tierOf(playerId: string): Tier {
    return activeEdits?.tiers[playerId] ?? run.coaching.tiers[playerId] ?? 'bench';
  }

  function minuteOf(playerId: string): string {
    if (activeEdits !== null && playerId in activeEdits.minutes) {
      return activeEdits.minutes[playerId] ?? '';
    }
    const pinned = run.coaching.minuteTargets?.[playerId];
    return pinned === undefined ? '' : String(pinned);
  }

  function setTier(playerId: string, value: Tier): void {
    const nextTiers: Record<string, Tier> = { ...(activeEdits?.tiers ?? {}), [playerId]: value };
    edits = {
      revision: run.revision,
      tiers: nextTiers,
      minutes: { ...(activeEdits?.minutes ?? {}) },
    };
  }

  function setMinute(playerId: string, value: string): void {
    const nextMinutes: Record<string, string> = {
      ...(activeEdits?.minutes ?? {}),
      [playerId]: value,
    };
    edits = {
      revision: run.revision,
      tiers: { ...(activeEdits?.tiers ?? {}) },
      minutes: nextMinutes,
    };
  }

  function resetDraft(): void {
    edits = null;
  }

  async function saveRotation(): Promise<void> {
    const tiers: Record<string, Tier> = {};
    const minuteTargets: Record<string, number> = {};
    let hasPinned = false;
    for (const player of roster) {
      tiers[player.playerId] = tierOf(player.playerId);
      const raw = minuteOf(player.playerId).trim();
      if (raw !== '') {
        const parsed = Math.max(0, Math.min(40, Math.round(Number(raw))));
        if (Number.isFinite(parsed)) {
          minuteTargets[player.playerId] = parsed;
          hasPinned = true;
        }
      }
    }
    const ok = await controller.dispatch(
      {
        type: 'set-hot-seat-rotation',
        tiers,
        minuteTargets: hasPinned ? minuteTargets : null,
      },
      { busyLabel: 'Saving rotation…', successPrefix: 'Rotation saved.' },
    );
    if (ok) edits = null;
  }

  function patienceOf(player: HotSeatPlayer) {
    return patienceBoard?.players.find((entry) => entry.playerId === player.playerId) ?? null;
  }

  // Below the season minimum is only a warning outside the offseason:
  // next-season setup refills rosters to the minimum, so an offseason
  // dip during consolidation trades is expected, not a problem.
  const rosterOutOfBounds = $derived(
    roster.length > HOT_SEAT_MAX_ROSTER_SIZE ||
      (run.phase !== 'options-extensions-fa' && roster.length < HOT_SEAT_MIN_ROSTER_SIZE),
  );
  const heroTags = $derived.by((): PlayerHeroTag[] => {
    const p = inspectedPlayer;
    if (p === null) return [];
    const tags: PlayerHeroTag[] = [];
    if (p.contract.rookieScale) tags.push({ label: 'Rookie scale', tone: 'neutral' });
    if (p.contract.birdRights) tags.push({ label: 'Bird rights', tone: 'neutral' });
    if (p.contract.optionType !== 'none') {
      tags.push({
        label: p.contract.optionType === 'team' ? 'Team option' : 'Player option',
        tone: 'neutral',
      });
    }
    const health = healthPlayers[p.playerId];
    if (health && health.injuryGamesRemaining > 0) {
      tags.push({ label: `Out ${health.injuryGamesRemaining}G`, tone: 'red' });
    }
    return tags;
  });
  const heroVitals = $derived.by((): PlayerHeroVital[] => {
    const p = inspectedPlayer;
    if (p === null) return [];
    const out: PlayerHeroVital[] = [{ label: 'AGE', value: String(p.age) }];
    if (p.heightInches !== null) {
      out.push({ label: 'HT', value: formatHeightLabel(p.heightInches) });
    }
    if (p.weightLbs !== null) {
      out.push({ label: 'WT', value: `${p.weightLbs}` });
    }
    return out;
  });
  const heroStats = $derived.by((): PlayerHeroStat[] => {
    const p = inspectedPlayer;
    if (p === null) return [];
    const pat = patienceOf(p);
    return [
      { label: 'SALARY', value: formatMoneyForScenario(p.contract.salaryDollars, scenarioId) },
      { label: 'YEARS', value: `${p.contract.yearsRemaining} yr` },
      {
        label: 'PATIENCE',
        value: String(pat?.patience ?? p.starPatience),
        tone:
          (pat?.patience ?? p.starPatience) >= 65
            ? 'positive'
            : (pat?.patience ?? p.starPatience) >= 45
              ? 'accent'
              : 'negative',
      },
      { label: 'POTENTIAL', value: String(Math.round(p.potentialOverall)) },
    ];
  });
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <Panel
    as="section"
    padding="md"
    class="hs-glass grid gap-3"
    aria-label="Payroll and apron status"
  >
    <div
      class="grid gap-3 lg:grid-cols-[minmax(160px,200px)_minmax(0,1fr)_minmax(240px,auto)] lg:items-center lg:gap-5"
    >
      <div class="flex items-center justify-between gap-3 lg:block">
        <div>
          <p class="hs-kicker">Player payroll ({displayDollarYearLabel(scenarioId)})</p>
          <p class="hs-num mt-0.5 text-3xl font-extrabold">
            {formatMoneyForScenario(
              cap?.payrollDollars ?? roster.reduce((s, p) => s + p.contract.salaryDollars, 0),
              scenarioId,
            )}
          </p>
        </div>
        {#if cap !== null}
          <Badge tone={capTierTone(cap.tier)} class="lg:mt-1">{capTierLabel(cap.tier)}</Badge>
        {/if}
      </div>

      <div class="min-w-0">
        <CapBar
          payrollDollars={payrollDisplay}
          hardLimitDollars={thresholds.secondApronDisplay}
          capLineDollars={thresholds.capLineDisplay}
          firstApronDollars={thresholds.firstApronDisplay}
          ariaLabel="Payroll relative to cap and aprons"
          size="lg"
        />
        <div class="mt-1.5 flex justify-between font-mono text-[0.6875rem] text-[var(--hs-muted)]">
          <span>$0</span>
          <span>Cap {formatMillions(thresholds.capLineDisplay)}</span>
          <span>1st {formatMillions(thresholds.firstApronDisplay)}</span>
          <span>2nd {formatMillions(thresholds.secondApronDisplay)}</span>
        </div>
      </div>

      <StatGrid columns={3} mobile={3}>
        <StatTile
          label="Roster"
          size="sm"
          surface="tile"
          tone={rosterOutOfBounds ? 'negative' : 'default'}
          value={`${roster.length}/${HOT_SEAT_MAX_ROSTER_SIZE}`}
        />
        <StatTile
          label="Expiring"
          size="sm"
          surface="tile"
          value={String(roster.filter((p) => p.contract.yearsRemaining === 1).length)}
        />
        <StatTile
          label="Core"
          size="sm"
          surface="tile"
          value={String(cap?.youngCorePlayerIds.length ?? 0)}
        />
      </StatGrid>
    </div>
  </Panel>

  {#if rosterOutOfBounds}
    <Alert tone="warning" title="Roster size outside target bounds">
      Keep between {HOT_SEAT_MIN_ROSTER_SIZE} and {HOT_SEAT_MAX_ROSTER_SIZE} players (currently {roster.length}).
    </Alert>
  {/if}

  <Panel as="section" padding="md" class="hs-glass grid gap-3">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p class="hs-kicker">Active rotation &amp; contracts</p>
        <h2 class="m-0 font-display text-2xl font-extrabold uppercase">
          {team.displayName} roster
        </h2>
      </div>
      <div class="flex flex-wrap gap-2">
        {#if dirty}
          <Button size="sm" tone="ghost" disabled={controller.busy} onclick={resetDraft}>
            <RotateCcw size={14} aria-hidden="true" /> Reset
          </Button>
        {/if}
        <Button
          size="sm"
          tone={dirty ? 'primary' : 'secondary'}
          disabled={controller.busy || !dirty}
          onclick={() => void saveRotation()}
        >
          <Save size={14} aria-hidden="true" /> Save rotation
        </Button>
      </div>
    </div>

    {#if tradeLockReason !== null}
      <p class="m-0 flex items-center gap-1.5 font-mono text-[0.6875rem] text-[var(--hs-muted)]">
        <Lock size={12} class="shrink-0" aria-hidden="true" />
        <span>Shop disabled: {tradeLockReason}.</span>
      </p>
    {/if}

    <div class="overflow-x-auto">
      <table class="w-full min-w-[51rem] border-collapse text-left text-xs">
        <thead>
          <tr
            class="border-b border-[var(--hs-line)] font-mono text-[0.6875rem] text-[var(--hs-muted)] uppercase"
          >
            <th class="py-2 pr-3">Player</th>
            <th class="px-2 py-2 text-right">OVR</th>
            <th class="px-2 py-2 text-right">Age</th>
            <th class="px-2 py-2">Stats</th>
            <th class="px-2 py-2 text-right">Salary</th>
            <th class="px-2 py-2 text-center">Yrs</th>
            <th class="px-2 py-2 text-center">Patience</th>
            <th class="px-2 py-2">Role</th>
            <th class="px-2 py-2 text-right">Min pin</th>
            <th class="py-2 pl-2 text-right">Trade</th>
          </tr>
        </thead>
        <tbody>
          {#each roster as player (player.playerId)}
            {@const health = healthPlayers[player.playerId]}
            {@const pat = patienceOf(player)}
            {@const currentTier = tierOf(player.playerId)}
            <tr class="border-b border-[var(--hs-line-soft)] last:border-0">
              <td class="py-2 pr-3">
                <button
                  type="button"
                  class="flex cursor-pointer items-center gap-2.5 text-left outline-none hover:text-[#78c0f0] focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]"
                  onclick={() => (inspectedPlayer = player)}
                >
                  <span
                    class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]"
                  >
                    <HotSeatPortrait
                      playerId={player.playerId}
                      displayName={player.displayName}
                      variant="circle"
                    />
                  </span>
                  <span class="min-w-0">
                    <strong class="block font-semibold text-[var(--hs-ink)]">
                      {player.displayName}
                    </strong>
                    <span class="block font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                      {player.positions.primary}
                      {#if player.contract.optionType !== 'none'}
                        · {player.contract.optionType === 'team' ? 'TO' : 'PO'}
                      {/if}
                      {#if player.contract.birdRights}· Bird{/if}
                      {#if health && health.injuryGamesRemaining > 0}
                        · <span class="text-[var(--hs-bad)]"
                          >OUT {health.injuryGamesRemaining}G</span
                        >
                      {/if}
                    </span>
                  </span>
                </button>
              </td>
              <td class="hs-num px-2 py-2 text-right text-lg font-extrabold">
                {Math.round(player.summaryRatings.overallRating)}
              </td>
              <td class="hs-mono-num px-2 py-2 text-right text-[var(--hs-muted)]">
                {player.age}
              </td>
              <td class="hs-mono-num px-2 py-2 whitespace-nowrap text-[var(--hs-muted)]">
                {formatPlayerStatsShort(run, player.playerId)}
              </td>
              <td class="hs-mono-num px-2 py-2 text-right font-semibold">
                {formatMoneyForScenario(player.contract.salaryDollars, scenarioId)}
              </td>
              <td class="hs-mono-num px-2 py-2 text-center">
                {player.contract.yearsRemaining}
              </td>
              <td class="px-2 py-2 text-center">
                <Badge tone={pat ? patienceBandTone(pat.band) : 'neutral'}>
                  <span
                    class="hs-mood-dot mr-1"
                    style:background={moodDotColor(pat ? pat.patience : player.starPatience)}
                    aria-hidden="true"
                  ></span>
                  {pat ? pat.patience : player.starPatience}
                </Badge>
              </td>
              <td class="px-2 py-2">
                <Select
                  label={`Role for ${player.displayName}`}
                  hideLabel
                  size="sm"
                  value={currentTier}
                  disabled={controller.busy}
                  onchange={(event) =>
                    setTier(
                      player.playerId,
                      (event.currentTarget as HTMLSelectElement).value as Tier,
                    )}
                >
                  <option value="star">Star</option>
                  <option value="rotation">Rotation</option>
                  <option value="bench">Bench</option>
                </Select>
              </td>
              <td class="px-2 py-2 text-right">
                <input
                  type="number"
                  min="0"
                  max="40"
                  placeholder="Auto"
                  aria-label={`Minute target for ${player.displayName}`}
                  value={minuteOf(player.playerId)}
                  disabled={controller.busy}
                  oninput={(event) =>
                    setMinute(player.playerId, (event.currentTarget as HTMLInputElement).value)}
                  class="hs-mono-num min-h-9 w-16 rounded-[0.25rem] border border-[var(--hs-line)] bg-[var(--hs-surface-2)] px-2 text-right text-xs text-[var(--hs-ink)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]"
                />
              </td>
              <td class="py-2 pl-2 text-right whitespace-nowrap">
                <Button
                  size="sm"
                  tone="ghost"
                  disabled={!deadline.open || controller.busy}
                  title={tradeLockReason ?? `Shop ${player.displayName} in Trade Room`}
                  aria-label={tradeLockReason !== null
                    ? `Shop ${player.displayName} disabled: ${tradeLockReason}`
                    : `Shop ${player.displayName}`}
                  onclick={() => requestShopPlayer(player)}
                >
                  <ArrowLeftRight size={13} aria-hidden="true" />
                  <span>Shop</span>
                </Button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="m-0 text-xs text-[var(--hs-muted)]">
      Click any player to inspect ratings. Saving role or minute pins immediately updates your saved
      rotation and Coaching projection.
    </p>
  </Panel>
</div>

<ConfirmDialog
  open={pendingShopPlayer !== null}
  onOpenChange={(open) => {
    if (!open) pendingShopPlayer = null;
  }}
  title="Discard unsaved rotation edits?"
  description={pendingShopPlayer !== null
    ? `You have unsaved role or minute changes. Discard them and shop ${pendingShopPlayer.displayName} in the Trade Room?`
    : 'You have unsaved role or minute changes.'}
  confirmLabel="Discard & shop"
  cancelLabel="Keep editing"
  tone="danger"
  onConfirm={confirmDiscardAndShop}
/>

<DialogShell
  open={inspectedPlayer !== null}
  onOpenChange={(open) => {
    if (!open) inspectedPlayer = null;
  }}
  size="xl"
  layout="center"
  closeLabel="Close player profile"
  contentClass="hs-theme hs-dialog"
>
  {#snippet header()}
    <Dialog.Title class="sr-only">{inspectedPlayer?.displayName ?? 'Player profile'}</Dialog.Title>
    <Dialog.Description class="sr-only">
      Ratings, contract details, and patience for the selected player.
    </Dialog.Description>
  {/snippet}
  {#if inspectedPlayer !== null}
    <div class="mt-2">
      <PlayerHero
        player={{ playerId: inspectedPlayer.playerId, displayName: inspectedPlayer.displayName }}
        overall={Math.round(inspectedPlayer.summaryRatings.overallRating)}
        kicker={inspectedPlayer.positions.primary}
        tags={heroTags}
        vitals={heroVitals}
        tierLabel={run.coaching.tiers[inspectedPlayer.playerId] ?? 'bench'}
        attributes={keyAttributesForRatings(inspectedPlayer.detailedRatings)}
        stats={heroStats}
        legacyMask={false}
      />
    </div>
  {/if}
</DialogShell>
