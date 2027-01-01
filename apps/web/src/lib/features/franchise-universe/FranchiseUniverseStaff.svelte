<script lang="ts">
  import type { FranchiseCrisisLevel, FranchiseStaffMember, FranchiseStaffRole, UniverseState } from '@hoop-rush/data-contracts';
  import {
    STAFF_ROLE_LABELS,
    crisisLevelLabel,
    eraEconomicSnapshot,
    evaluateTeamCrisis,
    performanceStaffQualityTier,
  } from '@hoop-rush/engine';
  import { ClipboardList, HeartPulse, Search, Sparkles, TrendingUp, Users } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import { formatMillions } from '#lib/format.js';
  import { formatMoneyForScenario } from './universe-presentation.js';
  import { staffQualityLabel } from './universe-health-presentation.js';
  import { useUniverseController } from './universe-context.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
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
  const budgetRemaining = $derived(userStaffTeam === null ? null : userStaffTeam.budgetDollars - committed);
  const budgetPct = $derived(
    userStaffTeam === null || userStaffTeam.budgetDollars <= 0
      ? 0
      : Math.min(100, Math.round((committed / userStaffTeam.budgetDollars) * 100)),
  );
  const recentMoves = $derived(staffSnapshot === undefined ? [] : [...staffSnapshot.hireLog].reverse().slice(0, 6));
  const headCoach = $derived(userStaffTeam?.staff['head-coach'] ?? null);
  const otherRoles: FranchiseStaffRole[] = ['assistant-coach', 'development-coach', 'performance-staff', 'scout'];
  const performedTier = $derived(staffQualityLabel(performanceStaffQualityTier(userStaffTeam?.staff['performance-staff']?.quality ?? 50)));

  const ROLE_ICONS = {
    'head-coach': ClipboardList,
    'assistant-coach': Users,
    'development-coach': TrendingUp,
    'performance-staff': HeartPulse,
    scout: Search,
  } as const;

  const ROLE_ATTRIBUTES: Record<FranchiseStaffRole, Array<keyof FranchiseStaffMember['attributes']>> = {
    'head-coach': ['tactics', 'crunchIq', 'development'],
    'assistant-coach': ['tactics', 'adaptability', 'development'],
    'development-coach': ['development', 'adaptability', 'tactics'],
    'performance-staff': ['prevention', 'recovery', 'development'],
    scout: ['scouting', 'adaptability', 'tactics'],
  };

  const ATTRIBUTE_LABELS: Record<keyof FranchiseStaffMember['attributes'], string> = {
    development: 'Development',
    tactics: 'Tactics',
    crunchIq: 'Crunch time',
    ego: 'Ego',
    adaptability: 'Adaptability',
    scouting: 'Scouting',
    prevention: 'Prevention',
    recovery: 'Recovery',
  };

  const PERSONALITY_LABELS: Record<string, string> = {
    'championship-or-bust': 'Championship or bust',
    'ego-driven': 'Ego-driven',
    'development-first': 'Development-first',
    'mad-scientist': 'Mad scientist',
    'player-friendly': 'Player-friendly',
    'old-school': 'Traditionalist',
    analytics: 'Analytics-led',
    'defensive-mind': 'Defensive mind',
    'offensive-architect': 'Offensive architect',
    'details-nerd': 'Detail-oriented',
    'gym-rat': 'Development specialist',
    'skills-teacher': 'Skills teacher',
    mentor: 'Mentor',
    'tough-love': 'Tough love',
    'prevention-first': 'Prevention-first',
    'recovery-scientist': 'Recovery specialist',
    'load-manager': 'Workload specialist',
    'film-junkie': 'Film junkie',
    'numbers-analyst': 'Numbers analyst',
    'road-warrior': 'Road warrior',
    'international-eye': 'International eye',
  };

  function personalityLabel(member: FranchiseStaffMember): string {
    return PERSONALITY_LABELS[member.personality] ?? member.personality.replaceAll('-', ' ');
  }

  function specialtyLabel(member: FranchiseStaffMember): string {
    const entries = Object.entries(member.attributes) as Array<[keyof FranchiseStaffMember['attributes'], number]>;
    entries.sort((left, right) => right[1] - left[1]);
    const top = entries[0];
    return top === undefined ? personalityLabel(member) : ATTRIBUTE_LABELS[top[0]];
  }

  function meterTone(value: number): 'positive' | 'warning' | 'negative' {
    if (value >= 70) return 'positive';
    if (value >= 45) return 'warning';
    return 'negative';
  }

  function crisisTone(level: FranchiseCrisisLevel): 'positive' | 'accent' | 'negative' {
    if (level === 'stable') return 'positive';
    if (level === 'short-handed') return 'accent';
    return 'negative';
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <header class="flex flex-wrap items-end justify-between gap-2">
    <div class="min-w-0">
      <h2 class="hs-title m-0">Staff</h2>
      <p class="hs-staff-subtitle">
        The coaching and operations group behind {run.teams.find((t) => t.teamId === run.userTeamId)?.displayName ?? 'your team'}.
      </p>
    </div>
    <Badge tone="neutral">{run.seasonKey}</Badge>
  </header>

  {#if staffSnapshot === undefined || crisisSnapshot === undefined}
    <p class="hs-staff-note">
      Your staff room comes online with your first advance — budgets, performance staffing, and era economics initialize then.
    </p>
  {/if}

  {#if userStaffTeam !== null}
    <!-- Featured head coach + budget, one row -->
    <div class="hs-staff-feature">
      <article class="hs-staff-headcoach">
        <div class="hs-staff-role-line" data-featured="true">
          {@const HCIcon = ROLE_ICONS['head-coach']}
          <HCIcon size={15} aria-hidden="true" />
          <span>Head Coach</span>
        </div>
        <div class="hs-staff-head-flex">
          <div class="min-w-0 flex-1">
            <strong class="hs-staff-head-name">{headCoach?.displayName ?? 'Vacant'}</strong>
            {#if headCoach !== null}
              <span class="hs-staff-head-sub">
                {personalityLabel(headCoach)} · strongest suit: {specialtyLabel(headCoach).toLowerCase()}
                {#if headCoach.preferredScheme}
                  · prefers {headCoach.preferredScheme.replaceAll('-', ' ')}
                {/if}
              </span>
              <div class="hs-staff-bars">
                {#each ROLE_ATTRIBUTES['head-coach'] as attr (attr)}
                  <span class="hs-staff-bar">
                    <span class="hs-staff-bar-label">{ATTRIBUTE_LABELS[attr]} <strong>{headCoach.attributes[attr]}</strong></span>
                    <Meter
                      value={headCoach.attributes[attr]}
                      min={0}
                      max={100}
                      size="sm"
                      tone={meterTone(headCoach.attributes[attr])}
                      ariaLabel={`${ATTRIBUTE_LABELS[attr]} for ${headCoach.displayName}`}
                      valueText={`${headCoach.attributes[attr]} out of 100`}
                    />
                  </span>
                {/each}
              </div>
            {/if}
          </div>
          {#if headCoach !== null}
            <div class="hs-staff-head-ovr">
              <strong>{headCoach.quality}</strong>
              <span>overall</span>
            </div>
          {/if}
        </div>
        {#if headCoach !== null}
          <div class="hs-staff-money-row">
            <span>{formatMoneyForScenario(headCoach.salaryDollars, scenarioId)} / yr</span>
            <span>{headCoach.yearsRemaining} yr{headCoach.yearsRemaining === 1 ? '' : 's'} left</span>
            <span>Performance tier: {performedTier}</span>
          </div>
        {/if}
      </article>

      <section class="hs-staff-budget" aria-label="Staff budget">
        <span class="hs-staff-role-line">Staff budget</span>
        <div class="hs-staff-budget-line">
          <strong>{formatMoneyForScenario(committed, scenarioId)}</strong>
          <span>/ {formatMoneyForScenario(userStaffTeam.budgetDollars, scenarioId)}</span>
        </div>
        <Meter
          value={budgetPct}
          min={0}
          max={100}
          size="sm"
          tone={budgetPct >= 95 ? 'negative' : budgetPct >= 80 ? 'warning' : 'positive'}
          ariaLabel="Staff budget used"
          valueText={`${budgetPct} percent of budget committed`}
        />
        <p class="hs-staff-budget-note">
          {#if budgetRemaining !== null}
            {formatMoneyForScenario(Math.max(0, budgetRemaining), scenarioId)} remaining · {budgetPct}% committed
          {/if}
        </p>
        <p class="hs-staff-budget-note hs-staff-budget-note-dim">Staffing is managed automatically — moves are logged below.</p>
      </section>
    </div>

    <!-- Remaining four roles: a tidy 2 × 2, never 4 + orphan -->
    <div class="hs-staff-grid">
      {#each otherRoles as role (role)}
        {@const member = userStaffTeam.staff[role]}
        {@const Icon = ROLE_ICONS[role]}
        <article class="hs-staff-card">
          <div class="hs-staff-card-head">
            <span class="hs-staff-role-line">
              <Icon size={14} aria-hidden="true" />
              <span>{STAFF_ROLE_LABELS[role]}</span>
            </span>
            {#if member !== null}
              <Badge tone={member.quality >= 78 ? 'positive' : member.quality >= 55 ? 'accent' : 'neutral'}>
                {member.quality} overall
              </Badge>
            {/if}
          </div>
          <strong class="hs-staff-card-name">{member?.displayName ?? 'Vacant'}</strong>
          {#if member !== null}
            <span class="hs-staff-card-sub">
              {personalityLabel(member)} · strongest suit: {specialtyLabel(member).toLowerCase()}
            </span>
            <div class="hs-staff-bars">
              {#each ROLE_ATTRIBUTES[role] as attr (attr)}
                <span class="hs-staff-bar">
                  <span class="hs-staff-bar-label">{ATTRIBUTE_LABELS[attr]} <strong>{member.attributes[attr]}</strong></span>
                  <Meter
                    value={member.attributes[attr]}
                    min={0}
                    max={100}
                    size="sm"
                    tone={meterTone(member.attributes[attr])}
                    ariaLabel={`${ATTRIBUTE_LABELS[attr]} for ${member.displayName}`}
                    valueText={`${member.attributes[attr]} out of 100`}
                  />
                </span>
              {/each}
            </div>
            <div class="hs-staff-money-row">
              <span>{formatMoneyForScenario(member.salaryDollars, scenarioId)} / yr</span>
              <span>{member.yearsRemaining} yr{member.yearsRemaining === 1 ? '' : 's'} left</span>
            </div>
          {/if}
        </article>
      {/each}
    </div>

    {#if recentMoves.length > 0}
      <section class="hs-staff-moves" aria-label="Recent staff moves">
        <h3 class="hs-staff-moves-title">Recent league staff moves</h3>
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
      </section>
    {/if}
  {:else}
    <p class="hs-staff-note">No staff snapshot for your team yet.</p>
  {/if}

  <!-- Secondary context, collapsed: roster emergencies live in the Training
       Room (Locker Room), league economy in Universe Settings. -->
  <details class="hs-staff-secondary">
    <summary>
      Roster emergencies &amp; league economy
      <span class="hs-staff-secondary-hint">Crisis plan, {run.seasonYear} era model</span>
    </summary>
    <div class="hs-staff-secondary-grid">
      <section class="hs-staff-mini" aria-label="Roster emergency plan">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="hs-staff-mini-title">Roster emergency plan</h3>
          <Badge tone={crisisTone(crisisEvaluation.level)}>
            <HeartPulse size={12} aria-hidden="true" />
            {crisisLevelLabel(crisisEvaluation.level)}
          </Badge>
        </div>
        <p class="hs-staff-mini-line">
          Injured/rotation {crisisEvaluation.injuredCount}/{crisisEvaluation.rotationInjured} · Healthy bodies {crisisEvaluation.availableHealthy}
          · Hardship signings {userCrisisState?.hardshipSignings ?? 0}
        </p>
        {#if crisisEvaluation.disabledPlayer !== null}
          <p class="hs-staff-mini-line">
            Disabled Player Exception filed for {crisisEvaluation.disabledPlayer.player.displayName} ({crisisEvaluation.disabledPlayer
              .injuryLabel}), out {crisisEvaluation.disabledPlayer.gamesOut} games — applied automatically when a replacement is needed.
          </p>
        {:else if crisisEvaluation.level === 'stable'}
          <p class="hs-staff-mini-line">
            No emergency exception active. A hardship signing triggers automatically in a short-handed window.
          </p>
        {:else}
          <p class="hs-staff-mini-line">
            Short-handed window active — load management caps heavy legs while the front office watches for a hardship trigger.
          </p>
        {/if}
        <div class="hs-staff-mini-actions">
          <Button size="sm" tone="secondary" onclick={() => controller.setTeamSection('locker-room')}>Open Training Room</Button>
        </div>
      </section>

      <section class="hs-staff-mini" aria-label="League economy">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="hs-staff-mini-title">{run.seasonYear} era model</h3>
          <Badge tone={era.evolved ? 'accent' : 'neutral'}>
            <Sparkles size={12} aria-hidden="true" />
            {era.evolved ? 'Evolving' : 'Fitted'}
          </Badge>
        </div>
        <p class="hs-staff-mini-line">
          Cap {formatMillions(era.salaryCapDollars)} · Tax {formatMillions(era.taxLineDollars)} · Second apron {formatMillions(
            era.secondApronDollars,
          )}
        </p>
        <p class="hs-staff-mini-line">
          Pace {era.pace.toFixed(1)} · Threes {(era.threePointRate * 100).toFixed(1)}% · Cap growth ×{era.capGrowthFactorFromOpening.toFixed(
            3,
          )} from {run.header.startedSeasonYear}
        </p>
        <div class="hs-staff-mini-actions">
          <Button size="sm" tone="secondary" onclick={() => controller.setUniverseSettingsOpen(true)}>Universe Settings</Button>
        </div>
      </section>
    </div>
  </details>
</div>

<style>
  .hs-staff-subtitle {
    margin: 0.3rem 0 0;
    font-size: 0.88rem;
    color: var(--hs-muted);
  }
  .hs-staff-note {
    margin: 0;
    padding: 0.8rem 0.95rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius);
    font-size: 0.88rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }
  .hs-staff-feature {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 900px) {
    .hs-staff-feature {
      grid-template-columns: minmax(0, 1.6fr) minmax(15rem, 1fr);
    }
  }
  .hs-staff-headcoach,
  .hs-staff-budget,
  .hs-staff-card,
  .hs-staff-moves,
  .hs-staff-mini {
    position: relative;
    display: grid;
    align-content: start;
    gap: 0.55rem;
    min-width: 0;
    overflow: hidden;
    padding: 1rem 1.1rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.56rem;
    background:
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 12%, transparent) 0%, transparent 64%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 18px 38px -30px rgb(0 0 0 / 0.94);
  }
  .hs-staff-headcoach {
    border-color: color-mix(in oklab, var(--hs-rim) 45%, var(--hs-line));
  }
  .hs-staff-role-line {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--hs-rim-text);
  }
  .hs-staff-role-line[data-featured='true'] {
    font-size: 0.8rem;
  }
  .hs-staff-head-flex {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    min-width: 0;
  }
  .hs-staff-head-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: clamp(1.7rem, 3.5vw, 2.4rem);
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-staff-head-sub,
  .hs-staff-card-sub {
    display: block;
    margin-top: 0.3rem;
    font-size: 0.85rem;
    line-height: 1.4;
    color: var(--hs-muted);
  }
  .hs-staff-head-ovr {
    display: grid;
    flex: none;
    justify-items: center;
    padding: 0.45rem 0.7rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: var(--hs-radius);
    background: rgb(8 10 14 / 0.55);
  }
  .hs-staff-head-ovr strong {
    font-family: var(--hs-font-display);
    font-size: 2rem;
    font-weight: 800;
    line-height: 1;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-staff-head-ovr span {
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-staff-bars {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
    gap: 0.45rem 1.1rem;
    margin-top: 0.65rem;
  }
  .hs-staff-bar {
    display: grid;
    gap: 0.18rem;
    min-width: 0;
  }
  .hs-staff-bar-label {
    display: flex;
    justify-content: space-between;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-staff-bar-label strong {
    color: var(--hs-ink);
  }
  .hs-staff-money-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 1.1rem;
    margin-top: 0.7rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--hs-line-soft);
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    color: var(--hs-muted);
  }
  .hs-staff-budget-line {
    display: flex;
    align-items: baseline;
    gap: 0.45rem;
    flex-wrap: wrap;
  }
  .hs-staff-budget-line strong {
    font-family: var(--hs-font-display);
    font-size: 2.2rem;
    font-weight: 800;
    line-height: 1;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-staff-budget-line span {
    font-family: var(--hs-font-mono);
    font-size: 0.85rem;
    color: var(--hs-muted);
  }
  .hs-staff-budget-note {
    margin: 0;
    font-size: 0.85rem;
    color: var(--hs-muted);
  }
  .hs-staff-budget-note-dim {
    font-size: 0.78rem;
    color: var(--hs-dim);
  }
  .hs-staff-grid {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 720px) {
    .hs-staff-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .hs-staff-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }
  .hs-staff-card-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-staff-moves-title,
  .hs-staff-mini-title {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--hs-ink);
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
  .hs-staff-secondary {
    min-width: 0;
    padding: 0.75rem 0.95rem;
    border: 1px dashed var(--hs-line-strong);
    border-radius: 0.56rem;
  }
  .hs-staff-secondary summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.4rem 0.7rem;
    cursor: pointer;
    font-family: var(--hs-font-display);
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-staff-secondary-hint {
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 400;
    letter-spacing: 0;
    text-transform: none;
    color: var(--hs-muted);
  }
  .hs-staff-secondary-grid {
    display: grid;
    gap: 0.75rem;
    margin-top: 0.75rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 900px) {
    .hs-staff-secondary-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .hs-staff-mini-line {
    margin: 0;
    font-size: 0.85rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }
  .hs-staff-mini-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
</style>
