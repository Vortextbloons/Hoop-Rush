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

  <section class="hs-staff-panel" aria-labelledby="hs-staff-budget-heading">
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

    <div class="hs-staff-stats hs-staff-stats-4">
      <div class="hs-staff-stat">
        <span class="hs-staff-stat-label">Staff budget</span>
        <strong class="hs-staff-stat-value">
          {userStaffTeam === null
            ? '—'
            : formatMoneyForScenario(userStaffTeam.budgetDollars, scenarioId)}
        </strong>
      </div>
      <div class="hs-staff-stat">
        <span class="hs-staff-stat-label">Committed</span>
        <strong class="hs-staff-stat-value">
          {userStaffTeam === null ? '—' : formatMoneyForScenario(committed, scenarioId)}
        </strong>
        {#if userStaffTeam !== null}
          <span class="hs-staff-stat-note">
            {String(Math.round((committed / Math.max(1, userStaffTeam.budgetDollars)) * 100))}% of
            budget
          </span>
        {/if}
      </div>
      <div class="hs-staff-stat">
        <span class="hs-staff-stat-label">Head coach</span>
        <strong class="hs-staff-stat-value">
          {userStaffTeam?.staff['head-coach']?.displayName ?? 'Vacant'}
        </strong>
        {#if userStaffTeam?.staff['head-coach']?.personality}
          <span class="hs-staff-stat-note">
            {userStaffTeam.staff['head-coach'].personality}
          </span>
        {/if}
      </div>
      <div class="hs-staff-stat">
        <span class="hs-staff-stat-label">Performance tier</span>
        <strong class="hs-staff-stat-value">{performedTier}</strong>
        <span class="hs-staff-stat-note">Injury prevention &amp; recovery</span>
      </div>
    </div>

    {#if userStaffTeam !== null}
      <div class="hs-staff-roles">
        {#each staffRoles as role (role)}
          {@const member = userStaffTeam.staff[role]}
          <article class="hs-staff-card">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <span class="hs-kicker">{STAFF_ROLE_LABELS[role]}</span>
                <strong
                  class="block truncate font-display text-xl leading-tight font-extrabold uppercase"
                >
                  {member?.displayName ?? 'Vacant'}
                </strong>
                {#if member !== null}
                  <span class="hs-staff-card-sub">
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
              <div class="hs-staff-card-attrs">
                <span class="hs-staff-attr">
                  <strong>{formatMoneyForScenario(member.salaryDollars, scenarioId)}</strong>/yr
                </span>
                <span class="hs-staff-attr">
                  <strong>{member.yearsRemaining}</strong> yr{member.yearsRemaining === 1
                    ? ''
                    : 's'}
                </span>
                <span class="hs-staff-attr"
                  >Dev <strong>{member.attributes.development}</strong></span
                >
                <span class="hs-staff-attr"
                  >Tactics <strong>{member.attributes.tactics}</strong></span
                >
                <span class="hs-staff-attr"
                  >Prevent <strong>{member.attributes.prevention}</strong></span
                >
                <span class="hs-staff-attr"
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
              {move.kind === 'hire' ? 'Hired' : 'Fired'} · {run.teams.find(
                (team) => team.teamId === move.teamId,
              )?.abbreviation ?? move.teamId}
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
      <div class="hs-staff-stats hs-staff-stats-3">
        <div class="hs-staff-stat">
          <span class="hs-staff-stat-label">Injured / rotation</span>
          <strong class="hs-staff-stat-value">
            {String(crisisEvaluation.injuredCount)} / {String(crisisEvaluation.rotationInjured)}
          </strong>
        </div>
        <div class="hs-staff-stat">
          <span class="hs-staff-stat-label">Healthy bodies</span>
          <strong class="hs-staff-stat-value">
            {String(crisisEvaluation.availableHealthy)}
          </strong>
        </div>
        <div class="hs-staff-stat">
          <span class="hs-staff-stat-label">Hardship signings</span>
          <strong class="hs-staff-stat-value">
            {String(userCrisisState?.hardshipSignings ?? 0)}
          </strong>
        </div>
      </div>
      {#if crisisEvaluation.disabledPlayer !== null}
        <Alert tone="warning" title="Disabled Player Exception filed">
          {crisisEvaluation.disabledPlayer.player.displayName} ({crisisEvaluation.disabledPlayer
            .injuryLabel}) is out {String(crisisEvaluation.disabledPlayer.gamesOut)} games. The exception
          allowance is one contract, applied automatically when the roster needs an emergency body.
        </Alert>
      {:else if crisisEvaluation.level === 'stable'}
        <p class="m-0 text-sm leading-relaxed text-[var(--hs-muted)]">
          No emergency exception active. When the roster falls into a hardship window, the front
          office signs a role-matched replacement automatically.
        </p>
      {:else}
        <p class="m-0 text-sm leading-relaxed text-[var(--hs-muted)]">
          Short-handed window active. Load management caps heavy legs and the front office watches
          for a hardship signing trigger.
        </p>
      {/if}
      <div class="hs-staff-foot">
        <span>Load-managed games {String(userCrisisState?.loadManagedGames ?? 0)}</span>
        <span>
          DPE granted {String(
            userCrisisState?.disabledExceptionSeasonYear === run.seasonYear ? 1 : 0,
          )}
        </span>
        <span>Crisis episodes {String(userCrisisState?.crisisEpisodes ?? 0)}</span>
      </div>
    </section>

    <section class="hs-staff-panel" aria-labelledby="hs-staff-era-heading">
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
      <div class="hs-staff-stats hs-staff-stats-2">
        <div class="hs-staff-stat">
          <span class="hs-staff-stat-label">Salary cap</span>
          <strong class="hs-staff-stat-value">{formatMillions(era.salaryCapDollars)}</strong>
          <span class="hs-staff-stat-note">Tax {formatMillions(era.taxLineDollars)}</span>
        </div>
        <div class="hs-staff-stat">
          <span class="hs-staff-stat-label">Second apron</span>
          <strong class="hs-staff-stat-value">{formatMillions(era.secondApronDollars)}</strong>
        </div>
        <div class="hs-staff-stat">
          <span class="hs-staff-stat-label">Pace</span>
          <strong class="hs-staff-stat-value">{era.pace.toFixed(1)}</strong>
        </div>
        <div class="hs-staff-stat">
          <span class="hs-staff-stat-label">Three-point rate</span>
          <strong class="hs-staff-stat-value">{`${(era.threePointRate * 100).toFixed(1)}%`}</strong>
        </div>
      </div>
      <p class="m-0 text-sm leading-relaxed text-[var(--hs-muted)]">
        Year-interpolated historical anchors set league pace, shot mix, cap growth, and contract
        repricing from your {String(run.header.startedSeasonYear)} opening season. Forward evolution keeps
        the style curve drifting across long runs.
      </p>
      <div class="hs-staff-era-foot">
        <span class="hs-staff-era-chip">
          <Briefcase size={14} aria-hidden="true" />
          Cap growth ×{era.capGrowthFactorFromOpening.toFixed(3)} from opening season
        </span>
        <span class="hs-staff-era-chip">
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
      radial-gradient(
        72% 72% at 100% 0%,
        color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 18px 38px -30px rgb(0 0 0 / 0.94);
  }
  .hs-staff-stats {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-staff-stats-4 {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .hs-staff-stats-3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .hs-staff-stats-2 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .hs-staff-stat {
    display: grid;
    align-content: start;
    gap: 0.15rem;
    min-width: 0;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.4rem;
    background: rgb(10 12 17 / 0.55);
  }
  .hs-staff-stat-label {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-staff-stat-value {
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-staff-stat-note {
    color: var(--hs-muted);
    font-size: 0.75rem;
    line-height: 1.35;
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
    border-radius: 0.5rem;
    background:
      radial-gradient(
        72% 72% at 100% 0%,
        color-mix(in oklab, var(--hs-rim) 12%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 14px 30px -24px rgb(0 0 0 / 0.94);
  }
  .hs-staff-card-sub {
    display: block;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    line-height: 1.35;
  }
  .hs-staff-card-attrs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-top: 0.3rem;
  }
  .hs-staff-attr {
    display: inline-flex;
    align-items: baseline;
    gap: 0.32rem;
    padding: 0.16rem 0.55rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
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
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hs-line-soft);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-staff-era-foot {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }
  .hs-staff-era-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.35rem 0.65rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    font-size: 0.8rem;
    white-space: nowrap;
  }
  @media (max-width: 760px) {
    .hs-staff-stats-4,
    .hs-staff-stats-3 {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .hs-staff-stat-value {
      font-size: 1.2rem;
    }
  }
</style>
