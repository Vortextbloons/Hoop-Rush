<script lang="ts">
  import type {
    FranchiseCrisisLevel,
    FranchiseStaffRole,
    HotSeatState,
  } from '@hoop-rush/data-contracts';
  import {
    STAFF_ROLE_LABELS,
    crisisLevelLabel,
    eraEconomicSnapshot,
    evaluateTeamCrisis,
    performanceStaffQualityTier,
  } from '@hoop-rush/engine';
  import { Briefcase, HeartPulse, ShieldCheck, Sparkles } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { formatMillions } from '#lib/format.js';
  import { formatMoneyForScenario } from './hot-seat-presentation.js';
  import { staffQualityLabel } from './hot-seat-health-presentation.js';

  let { run }: { run: HotSeatState } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const staffSnapshot = $derived(run.franchiseSystems?.staff);
  const crisisSnapshot = $derived(run.franchiseSystems?.crisis);
  const userStaffTeam = $derived(
    staffSnapshot?.teams.find((team) => team.teamId === run.userTeamId) ?? null,
  );
  const crisisEvaluation = $derived(evaluateTeamCrisis(run, run.userTeamId));
  const userCrisisState = $derived(
    crisisSnapshot?.teams.find((team) => team.teamId === run.userTeamId) ?? null,
  );
  const era = $derived(
    eraEconomicSnapshot({
      seasonYear: run.seasonYear,
      baseSeasonYear: run.header.startedSeasonYear,
      eraEvolution: true,
    }),
  );
  const committed = $derived(
    userStaffTeam === null
      ? 0
      : (Object.keys(STAFF_ROLE_LABELS) as FranchiseStaffRole[]).reduce(
          (sum, role) => sum + (userStaffTeam.staff[role]?.salaryDollars ?? 0),
          0,
        ),
  );
  const recentMoves = $derived(
    staffSnapshot === undefined ? [] : [...staffSnapshot.hireLog].reverse().slice(0, 6),
  );
  const staffRoles = Object.keys(STAFF_ROLE_LABELS) as FranchiseStaffRole[];
  const performedTier = $derived(
    staffQualityLabel(
      performanceStaffQualityTier(userStaffTeam?.staff['performance-staff']?.quality ?? 50),
    ),
  );

  function crisisTone(level: FranchiseCrisisLevel): 'positive' | 'accent' | 'negative' {
    if (level === 'stable') return 'positive';
    if (level === 'short-handed') return 'accent';
    return 'negative';
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <header class="min-w-0">
    <p class="hs-kicker">Front office · league operations</p>
    <h2 class="hs-title m-0 mt-0.5">Staff &amp; operations</h2>
  </header>

  {#if staffSnapshot === undefined || crisisSnapshot === undefined}
    <Alert tone="info" title="Operations come online with your first advance">
      Your staff market, injury-crisis office, and year-fitted era model initialize when the season
      advances. Staff budgets, performance staffing, and era economics are locked to this run&apos;s
      seed and calendar.
    </Alert>
  {/if}

  <Panel
    as="section"
    padding="md"
    class="hs-glass hs-glass-rim grid gap-4"
    aria-labelledby="hs-staff-budget-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Basketball operations</p>
        <h3
          id="hs-staff-budget-heading"
          class="m-0 mt-0.5 font-display text-2xl leading-none font-extrabold uppercase"
        >
          Staff room
        </h3>
      </div>
      <Badge tone="neutral">{run.seasonKey}</Badge>
    </div>

    <StatGrid columns={4} mobile={2}>
      <StatTile
        label="Staff budget"
        value={userStaffTeam === null
          ? '—'
          : formatMoneyForScenario(userStaffTeam.budgetDollars, scenarioId)}
      />
      <StatTile
        label="Committed"
        value={userStaffTeam === null ? '—' : formatMoneyForScenario(committed, scenarioId)}
        note={userStaffTeam === null
          ? undefined
          : `${String(Math.round((committed / Math.max(1, userStaffTeam.budgetDollars)) * 100))}% of budget`}
      />
      <StatTile
        label="Head coach"
        value={userStaffTeam?.staff['head-coach']?.displayName ?? 'Vacant'}
        note={userStaffTeam?.staff['head-coach']?.personality ?? undefined}
      />
      <StatTile
        label="Performance tier"
        value={performedTier}
        note="Injury prevention & recovery"
      />
    </StatGrid>

    {#if userStaffTeam !== null}
      <div class="grid gap-2 md:grid-cols-2">
        {#each staffRoles as role (role)}
          {@const member = userStaffTeam.staff[role]}
          <article class="hs-staff-card">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <span class="hs-kicker">{STAFF_ROLE_LABELS[role]}</span>
                <strong
                  class="block truncate font-display text-lg leading-tight font-extrabold uppercase"
                >
                  {member?.displayName ?? 'Vacant'}
                </strong>
                {#if member !== null}
                  <span class="block font-mono text-[0.625rem] text-[var(--hs-muted)]">
                    {member.personality}
                    {#if member.preferredScheme}
                      · prefers {member.preferredScheme.replaceAll('-', ' ')}
                    {/if}
                  </span>
                {/if}
              </div>
              {#if member !== null}
                <Badge
                  tone={member.quality >= 78
                    ? 'positive'
                    : member.quality >= 55
                      ? 'accent'
                      : 'neutral'}
                >
                  {member.quality} Q
                </Badge>
              {/if}
            </div>
            {#if member !== null}
              <div
                class="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[0.625rem] text-[var(--hs-muted)]"
              >
                <span>{formatMoneyForScenario(member.salaryDollars, scenarioId)}/yr</span>
                <span>{member.yearsRemaining} yr{member.yearsRemaining === 1 ? '' : 's'}</span>
                <span>Dev {member.attributes.development}</span>
                <span>Tactics {member.attributes.tactics}</span>
                <span>Prevent {member.attributes.prevention}</span>
                <span>Recover {member.attributes.recovery}</span>
              </div>
            {/if}
          </article>
        {/each}
      </div>
    {/if}

    {#if recentMoves.length > 0}
      <div class="grid gap-1.5 border-t border-[var(--hs-line-soft)] pt-3">
        <p class="hs-kicker">Recent league staff moves</p>
        {#each recentMoves as move, index (`${move.seasonYear}-${move.staffId}-${move.kind}-${index}`)}
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="min-w-0 truncate">
              <strong>{move.displayName}</strong>
              <span class="text-[var(--hs-muted)]"> · {STAFF_ROLE_LABELS[move.role]}</span>
            </span>
            <Badge tone={move.kind === 'hire' ? 'positive' : 'negative'}>
              {move.kind === 'hire' ? 'Hired' : 'Fired'} · {run.teams.find(
                (team) => team.teamId === move.teamId,
              )?.abbreviation ?? move.teamId}
            </Badge>
          </div>
        {/each}
      </div>
    {/if}
  </Panel>

  <div class="grid gap-4 xl:grid-cols-2">
    <Panel
      as="section"
      padding="md"
      class="hs-glass grid content-start gap-3"
      aria-labelledby="hs-staff-crisis-heading"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="hs-kicker">Injury crisis office</p>
          <h3
            id="hs-staff-crisis-heading"
            class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
          >
            Roster emergency plan
          </h3>
        </div>
        <Badge tone={crisisTone(crisisEvaluation.level)}>
          <HeartPulse size={12} aria-hidden="true" />
          {crisisLevelLabel(crisisEvaluation.level)}
        </Badge>
      </div>
      <StatGrid columns={3} mobile={2}>
        <StatTile
          label="Injured / rotation"
          value={`${String(crisisEvaluation.injuredCount)} / ${String(crisisEvaluation.rotationInjured)}`}
        />
        <StatTile label="Healthy bodies" value={String(crisisEvaluation.availableHealthy)} />
        <StatTile
          label="Hardship signings"
          value={String(userCrisisState?.hardshipSignings ?? 0)}
        />
      </StatGrid>
      {#if crisisEvaluation.disabledPlayer !== null}
        <Alert tone="warning" title="Disabled Player Exception filed">
          {crisisEvaluation.disabledPlayer.player.displayName} ({crisisEvaluation.disabledPlayer
            .injuryLabel}) is out {String(crisisEvaluation.disabledPlayer.gamesOut)} games. The exception
          allowance is one contract, applied automatically when the roster needs an emergency body.
        </Alert>
      {:else if crisisEvaluation.level === 'stable'}
        <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
          No emergency exception active. When the roster falls into a hardship window, the front
          office signs a role-matched replacement automatically.
        </p>
      {:else}
        <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
          Short-handed window active. Load management caps heavy legs and the front office watches
          for a hardship signing trigger.
        </p>
      {/if}
      <div class="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[0.625rem] text-[var(--hs-muted)]">
        <span>Load-managed games {String(userCrisisState?.loadManagedGames ?? 0)}</span>
        <span>
          DPE granted {String(
            userCrisisState?.disabledExceptionSeasonYear === run.seasonYear ? 1 : 0,
          )}
        </span>
        <span>Crisis episodes {String(userCrisisState?.crisisEpisodes ?? 0)}</span>
      </div>
    </Panel>

    <Panel
      as="section"
      padding="md"
      class="hs-glass grid content-start gap-3"
      aria-labelledby="hs-staff-era-heading"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="hs-kicker">League economy &amp; style</p>
          <h3
            id="hs-staff-era-heading"
            class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
          >
            {run.seasonYear} era model
          </h3>
        </div>
        <Badge tone={era.evolved ? 'accent' : 'neutral'}>
          <Sparkles size={12} aria-hidden="true" />
          {era.evolved ? 'Evolving' : 'Fitted'}
        </Badge>
      </div>
      <StatGrid columns={2} mobile={2}>
        <StatTile
          label="Salary cap"
          value={formatMillions(era.salaryCapDollars)}
          note={`Tax ${formatMillions(era.taxLineDollars)}`}
        />
        <StatTile label="Second apron" value={formatMillions(era.secondApronDollars)} />
        <StatTile label="Pace" value={era.pace.toFixed(1)} />
        <StatTile label="Three-point rate" value={`${(era.threePointRate * 100).toFixed(1)}%`} />
      </StatGrid>
      <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
        Year-interpolated historical anchors set league pace, shot mix, cap growth, and contract
        repricing from your {String(run.header.startedSeasonYear)} opening season. Forward evolution keeps
        the style curve drifting across long runs.
      </p>
      <div class="flex items-center gap-2 text-[0.625rem] text-[var(--hs-muted)]">
        <Briefcase size={13} aria-hidden="true" />
        <span>Cap growth ×{era.capGrowthFactorFromOpening.toFixed(3)} from opening season</span>
        <ShieldCheck size={13} aria-hidden="true" />
        <span>Contract model active</span>
      </div>
    </Panel>
  </div>
</div>

<style>
  .hs-staff-card {
    display: grid;
    min-width: 0;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(10 12 17 / 0.55);
  }
</style>
