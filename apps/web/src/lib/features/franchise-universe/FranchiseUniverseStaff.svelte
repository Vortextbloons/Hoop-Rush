<script lang="ts">
  import type { FranchiseCrisisLevel, FranchiseStaffRole, UniverseState } from '@hoop-rush/data-contracts';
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
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { formatMillions } from '#lib/format.js';
  import { formatMoneyForScenario } from './universe-presentation.js';
  import { staffQualityLabel } from './universe-health-presentation.js';

  let { run }: { run: UniverseState } = $props();

  const scenarioId = $derived(run.header.scenarioId);
  const staffSnapshot = $derived(run.franchiseSystems?.staff);
  const crisisSnapshot = $derived(run.franchiseSystems?.crisis);
  const userStaffTeam = $derived(staffSnapshot?.teams.find((team) => team.teamId === run.userTeamId) ?? null);
  const crisisEvaluation = $derived(evaluateTeamCrisis(run, run.userTeamId));
  const userCrisisState = $derived(crisisSnapshot?.teams.find((team) => team.teamId === run.userTeamId) ?? null);
  const era = $derived(
    eraEconomicSnapshot({ seasonYear: run.seasonYear, baseSeasonYear: run.header.startedSeasonYear, eraEvolution: true }),
  );
  const committed = $derived(
    userStaffTeam === null
      ? 0
      : (Object.keys(STAFF_ROLE_LABELS) as FranchiseStaffRole[]).reduce(
          (sum, role) => sum + (userStaffTeam.staff[role]?.salaryDollars ?? 0),
          0,
        ),
  );
  const recentMoves = $derived(staffSnapshot === undefined ? [] : [...staffSnapshot.hireLog].reverse().slice(0, 6));
  const staffRoles = Object.keys(STAFF_ROLE_LABELS) as FranchiseStaffRole[];
  const performedTier = $derived(staffQualityLabel(performanceStaffQualityTier(userStaffTeam?.staff['performance-staff']?.quality ?? 50)));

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
      Your staff market, injury-crisis office, and year-fitted era model initialize when the season advances. Staff budgets, performance
      staffing, and era economics are locked to this run&apos;s seed and calendar.
    </Alert>
  {/if}

  <section class="hs-staff-panel" aria-labelledby="hs-staff-budget-heading">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Basketball operations</p>
        <h3 id="hs-staff-budget-heading" class="m-0 mt-0.5 font-display text-2xl leading-none font-extrabold uppercase">Staff room</h3>
      </div>
      <Badge tone="neutral">{run.seasonKey}</Badge>
    </div>

    <StatGrid columns={4} mobile={2}>
      <StatTile
        label="Staff budget"
        value={userStaffTeam === null ? '—' : formatMoneyForScenario(userStaffTeam.budgetDollars, scenarioId)}
        surface="tile"
      />
      <StatTile
        label="Committed"
        value={userStaffTeam === null ? '—' : formatMoneyForScenario(committed, scenarioId)}
        note={userStaffTeam === null
          ? null
          : `${String(Math.round((committed / Math.max(1, userStaffTeam.budgetDollars)) * 100))}% of budget`}
        surface="tile"
      />
      <StatTile
        label="Head coach"
        value={userStaffTeam?.staff['head-coach']?.displayName ?? 'Vacant'}
        note={userStaffTeam?.staff['head-coach']?.personality ?? null}
        surface="tile"
      />
      <StatTile label="Performance tier" value={performedTier} note="Injury prevention & recovery" surface="tile" />
    </StatGrid>
    {#if userStaffTeam !== null}
      <div class="hs-staff-roles">
        {#each staffRoles as role (role)}
          {@const member = userStaffTeam.staff[role]}
          <article class="hs-staff-card">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <span class="hs-kicker">{STAFF_ROLE_LABELS[role]}</span>
                <strong class="block truncate font-display text-xl leading-tight font-extrabold uppercase">
                  {member?.displayName ?? 'Vacant'}
                </strong>
                {#if member !== null}
                  <span class="hs-staff-card-sub text-[var(--hs-muted)] font-mono hs-type-label">
                    {member.personality}
                    {#if member.preferredScheme}
                      · prefers {member.preferredScheme.replaceAll('-', ' ')}
                    {/if}
                  </span>
                {/if}
              </div>
              {#if member !== null}
                <Badge tone={member.quality >= 78 ? 'positive' : member.quality >= 55 ? 'accent' : 'neutral'}>
                  {member.quality} Q
                </Badge>
              {/if}
            </div>
            {#if member !== null}
              <div class="hs-staff-card-attrs">
                <span
                  class="hs-staff-attr inline-flex items-baseline rounded-full text-[var(--hs-muted)] font-mono hs-type-label tabular-nums whitespace-nowrap"
                >
                  <strong>{formatMoneyForScenario(member.salaryDollars, scenarioId)}</strong>/yr
                </span>
                <span
                  class="hs-staff-attr inline-flex items-baseline rounded-full text-[var(--hs-muted)] font-mono hs-type-label tabular-nums whitespace-nowrap"
                >
                  <strong>{member.yearsRemaining}</strong> yr{member.yearsRemaining === 1 ? '' : 's'}
                </span>
                <span
                  class="hs-staff-attr inline-flex items-baseline rounded-full text-[var(--hs-muted)] font-mono hs-type-label tabular-nums whitespace-nowrap"
                  >Dev <strong>{member.attributes.development}</strong></span
                >
                <span
                  class="hs-staff-attr inline-flex items-baseline rounded-full text-[var(--hs-muted)] font-mono hs-type-label tabular-nums whitespace-nowrap"
                  >Tactics <strong>{member.attributes.tactics}</strong></span
                >
                <span
                  class="hs-staff-attr inline-flex items-baseline rounded-full text-[var(--hs-muted)] font-mono hs-type-label tabular-nums whitespace-nowrap"
                  >Prevent <strong>{member.attributes.prevention}</strong></span
                >
                <span
                  class="hs-staff-attr inline-flex items-baseline rounded-full text-[var(--hs-muted)] font-mono hs-type-label tabular-nums whitespace-nowrap"
                  >Recover <strong>{member.attributes.recovery}</strong></span
                >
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
          <div class="hs-staff-move">
            <span class="min-w-0 truncate">
              <strong>{move.displayName}</strong>
              <span class="text-[var(--hs-muted)]"> · {STAFF_ROLE_LABELS[move.role]}</span>
            </span>
            <Badge tone={move.kind === 'hire' ? 'positive' : 'negative'}>
              {move.kind === 'hire' ? 'Hired' : 'Fired'} · {run.teams.find((team) => team.teamId === move.teamId)?.abbreviation ??
                move.teamId}
            </Badge>
          </div>
        {/each}
      </div>
    {/if}
  </section>

  <div class="grid gap-4 xl:grid-cols-2">
    <section class="hs-staff-panel" aria-labelledby="hs-staff-crisis-heading">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="hs-kicker">Injury crisis office</p>
          <h3 id="hs-staff-crisis-heading" class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase">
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
          surface="tile"
        />
        <StatTile label="Healthy bodies" value={String(crisisEvaluation.availableHealthy)} surface="tile" />
        <StatTile label="Hardship signings" value={String(userCrisisState?.hardshipSignings ?? 0)} surface="tile" />
      </StatGrid>
      {#if crisisEvaluation.disabledPlayer !== null}
        <Alert tone="warning" title="Disabled Player Exception filed">
          {crisisEvaluation.disabledPlayer.player.displayName} ({crisisEvaluation.disabledPlayer.injuryLabel}) is out {String(
            crisisEvaluation.disabledPlayer.gamesOut,
          )} games. The exception allowance is one contract, applied automatically when the roster needs an emergency body.
        </Alert>
      {:else if crisisEvaluation.level === 'stable'}
        <p class="m-0 text-sm leading-relaxed text-[var(--hs-muted)]">
          No emergency exception active. When the roster falls into a hardship window, the front office signs a role-matched replacement
          automatically.
        </p>
      {:else}
        <p class="m-0 text-sm leading-relaxed text-[var(--hs-muted)]">
          Short-handed window active. Load management caps heavy legs and the front office watches for a hardship signing trigger.
        </p>
      {/if}
      <div class="hs-staff-foot flex flex-wrap text-[var(--hs-muted)] font-mono hs-type-ui tabular-nums">
        <span>Load-managed games {String(userCrisisState?.loadManagedGames ?? 0)}</span>
        <span>
          DPE granted {String(userCrisisState?.disabledExceptionSeasonYear === run.seasonYear ? 1 : 0)}
        </span>
        <span>Crisis episodes {String(userCrisisState?.crisisEpisodes ?? 0)}</span>
      </div>
    </section>

    <section class="hs-staff-panel" aria-labelledby="hs-staff-era-heading">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="hs-kicker">League economy &amp; style</p>
          <h3 id="hs-staff-era-heading" class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase">
            {run.seasonYear} era model
          </h3>
        </div>
        <Badge tone={era.evolved ? 'accent' : 'neutral'}>
          <Sparkles size={12} aria-hidden="true" />
          {era.evolved ? 'Evolving' : 'Fitted'}
        </Badge>
      </div>
      <StatGrid columns={4} mobile={2}>
        <StatTile
          label="Salary cap"
          value={formatMillions(era.salaryCapDollars)}
          note={`Tax ${formatMillions(era.taxLineDollars)}`}
          surface="tile"
        />
        <StatTile label="Second apron" value={formatMillions(era.secondApronDollars)} surface="tile" />
        <StatTile label="Pace" value={era.pace.toFixed(1)} surface="tile" />
        <StatTile label="Three-point rate" value={`${(era.threePointRate * 100).toFixed(1)}%`} surface="tile" />
      </StatGrid>
      <p class="m-0 text-sm leading-relaxed text-[var(--hs-muted)]">
        Year-interpolated historical anchors set league pace, shot mix, cap growth, and contract repricing from your {String(
          run.header.startedSeasonYear,
        )} opening season. Forward evolution keeps the style curve drifting across long runs.
      </p>
      <div class="hs-staff-era-foot">
        <span class="hs-staff-era-chip inline-flex items-center rounded-full text-[var(--hs-muted)] hs-type-ui whitespace-nowrap">
          <Briefcase size={14} aria-hidden="true" />
          Cap growth ×{era.capGrowthFactorFromOpening.toFixed(3)} from opening season
        </span>
        <span class="hs-staff-era-chip inline-flex items-center rounded-full text-[var(--hs-muted)] hs-type-ui whitespace-nowrap">
          <ShieldCheck size={14} aria-hidden="true" />
          Contract model active
        </span>
      </div>
    </section>
  </div>
</div>

<style>
  /* Same rim-lit card surface as the showcase/team-option/dossier cards. */
  .hs-staff-panel {
    position: relative;
    display: grid;
    align-content: start;
    gap: 0.9rem;
    min-width: 0;
    overflow: hidden;
    padding: 1rem 1.1rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.56rem;
    background:
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%, transparent 64%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 18px 38px -30px rgb(0 0 0 / 0.94);
  }
  .hs-staff-roles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
    gap: 0.65rem;
  }
  .hs-staff-card {
    display: grid;
    align-content: start;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background:
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 12%, transparent) 0%, transparent 64%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 14px 30px -24px rgb(0 0 0 / 0.94);
  }
  .hs-staff-card-sub {
    display: block;
    line-height: 1.35;
  }
  .hs-staff-card-attrs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-top: 0.3rem;
  }
  .hs-staff-attr {
    gap: 0.32rem;
    padding: 0.1rem 0.2rem;
  }
  .hs-staff-attr strong {
    color: var(--hs-ink);
    font-weight: 800;
  }
  .hs-staff-move {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.75rem;
    padding: 0.45rem 0.1rem;
    border-bottom: 1px solid var(--hs-line-soft);
    font-size: 0.9rem;
  }
  .hs-staff-foot {
    gap: 0.4rem 1rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-staff-era-foot {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }
  .hs-staff-era-chip {
    gap: 0.45rem;
    padding: 0.15rem 0.25rem;
  }
  @media (max-width: 760px) {
  }
</style>
