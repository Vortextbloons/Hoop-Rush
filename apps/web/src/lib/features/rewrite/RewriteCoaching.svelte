<script lang="ts">
  import {
    REWRITE_SYSTEMS,
    type RewriteCoaching,
    type RewriteEmphasis,
    type RewriteFocus,
    type RewriteRunState,
    type RewriteScenario,
    type RewriteSystemId,
  } from '@hoop-rush/data-contracts';
  import {
    BadgeCheck,
    Save,
    RotateCcw,
    SlidersHorizontal,
    Target,
    Dumbbell,
    ShieldQuestion,
    Sparkles,
  } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import TeamBadge from '#lib/components/TeamBadge.svelte';
  import {
    REWRITE_EMPHASIS_OPTIONS,
    REWRITE_FOCUS_OPTIONS,
    emphasisLabel,
    focusLabel,
    rewriteGameplanPreview,
    rewriteNextUserFixture,
    systemName,
    teamOf,
    trainingLabel,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
    busy = false,
    onSave,
    onSetEmphasis,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    busy?: boolean;
    onSave: (coaching: RewriteCoaching) => Promise<void>;
    onSetEmphasis: (emphasis: RewriteEmphasis | null) => Promise<void>;
  } = $props();

  const team = $derived(userTeamOf(scenario));
  const fixture = $derived(rewriteNextUserFixture(run, scenario));
  const opponent = $derived(fixture === null ? null : teamOf(scenario, fixture.opponentTeamId));
  const health = $derived(run.health[scenario.teamId]);

  // svelte-ignore state_referenced_locally
  let draft = $state<RewriteCoaching>(cloneCoaching(run.coaching));
  let dirty = $state(false);
  let saving = $state(false);
  // svelte-ignore state_referenced_locally
  let lastSavedRunId = $state(run.runId);

  function cloneCoaching(coaching: RewriteCoaching): RewriteCoaching {
    return {
      ...coaching,
      gameplan: { ...coaching.gameplan },
      tiers: { ...coaching.tiers },
      ...(coaching.minuteTargets === undefined
        ? {}
        : { minuteTargets: { ...coaching.minuteTargets } }),
    };
  }

  $effect(() => {
    if (run.runId !== lastSavedRunId) {
      lastSavedRunId = run.runId;
      draft = cloneCoaching(run.coaching);
      dirty = false;
    }
  });

  const preview = $derived(rewriteGameplanPreview(scenario, draft));
  const isNativeDraft = $derived(draft.systemId === scenario.nativeSystem);
  const systemChanged = $derived(draft.systemId !== run.coaching.systemId);
  const displayFit = $derived.by(() => {
    if (!systemChanged) return run.identityFit;
    if (isNativeDraft) return 92;
    return Math.round((40 + (run.completedRegularSlots / 82) * 48) * 10) / 10;
  });
  const displayMastery = $derived.by(() => {
    if (!systemChanged) return run.playbookMastery;
    return Math.round(Math.max(20, run.playbookMastery * 0.55) * 10) / 10;
  });
  const overrideActive = $derived(
    fixture !== null &&
      run.emphasisOverride !== null &&
      run.emphasisOverride.gameId === fixture.gameId,
  );
  const effectiveEmphasis = $derived<RewriteEmphasis>(
    overrideActive && run.emphasisOverride !== null
      ? run.emphasisOverride.emphasis
      : draft.defaultEmphasis,
  );
  const trainingLoad = $derived(health?.trainingLoad ?? 0);
  const dirtyLabel = $derived(
    draft.systemId !== run.coaching.systemId
      ? `System changed to ${systemName(draft.systemId)}`
      : 'Coaching plan updated',
  );

  function mutate(mutator: (next: RewriteCoaching) => void): void {
    const next = cloneCoaching(draft);
    mutator(next);
    draft = next;
    dirty = true;
  }

  function setSlider(
    id: 'pace' | 'helpDefense' | 'crashBoards' | 'runSets' | 'defensiveAggression',
    value: number,
  ): void {
    mutate((next) => {
      next.gameplan[id] = value;
    });
  }

  function setFocus(focus: RewriteFocus): void {
    mutate((next) => {
      next.trainingFocus = focus;
    });
  }

  function setSystem(systemId: RewriteSystemId): void {
    if (systemId === draft.systemId) return;
    mutate((next) => {
      next.systemId = systemId;
    });
  }

  function resetDraft(): void {
    draft = cloneCoaching(run.coaching);
    dirty = false;
  }

  async function applyPlan(): Promise<void> {
    if (!dirty || saving || busy) return;
    saving = true;
    try {
      await onSave(cloneCoaching(draft));
      dirty = false;
    } finally {
      saving = false;
    }
  }

  const developmentOptions = $derived(
    [...team.roster].sort(
      (left, right) =>
        left.age - right.age ||
        right.summaryRatings.overallRating - left.summaryRatings.overallRating,
    ),
  );
</script>

<div class="grid gap-4 text-[#f8f9fb]">
  <div class="grid gap-4 min-[900px]:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
    <Panel
      as="section"
      padding="md"
      class="rw-coach-card grid content-start gap-3"
      aria-labelledby="rw-coach-title"
    >
      <div class="flex items-center gap-3.5">
        <div
          class="grid h-14 w-14 flex-none place-items-center rounded-[0.22rem] border border-[color-mix(in_oklab,var(--rw-accent)_55%,rgb(255_255_255/0.14))] bg-[color-mix(in_oklab,var(--rw-accent)_20%,#14151c)] font-display text-[1.35rem] font-extrabold tracking-[0.03em] text-white"
          aria-hidden="true"
        >
          {scenario.coachName
            .split(/\s+/)
            .map((part) => part[0] ?? '')
            .join('')
            .slice(0, 3)}
        </div>
        <div>
          <p class="bcast-kicker">Head coach · {scenario.seasonKey}</p>
          <h2
            id="rw-coach-title"
            class="mt-0.5 mb-0 font-display text-[clamp(1.8rem,3vw,2.3rem)] leading-none font-extrabold tracking-[0.01em] uppercase"
          >
            {scenario.coachName}
          </h2>
          <p
            class="mt-1.5 mb-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.78rem] text-[#b2b8c4]"
          >
            <Badge
              tone="positive"
              class="border-[rgb(139_216_180/0.35)] bg-[rgb(139_216_180/0.08)] text-[0.6875rem] text-[#4ade80]"
            >
              <BadgeCheck size={13} aria-hidden="true" /> Native system
            </Badge>
            {systemName(scenario.nativeSystem)} · {scenario.teamName}
          </p>
        </div>
      </div>
      <p class="m-0 text-[0.78rem] leading-[1.55] text-[#959ca9]">
        The real coach and system are the preset. You can switch archetypes at an Identity Fit cost;
        win the title in a non-native system to earn the Revisionist stamp.
      </p>
    </Panel>

    <Panel as="section" padding="md" aria-labelledby="rw-gauges-title">
      <div class="bcast-panel-head">
        <div>
          <p class="bcast-kicker">System execution</p>
          <h2
            id="rw-gauges-title"
            class="mt-0.5 font-display text-[1.5rem] leading-none font-extrabold tracking-[0.015em] uppercase"
          >
            Two separate gauges
          </h2>
        </div>
      </div>
      <div>
        <div
          class="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 font-mono text-[0.6875rem] font-bold tracking-[0.07em] text-[#c4cfd9] uppercase [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:leading-none [&>strong]:tracking-normal [&>strong]:text-[#f8f9fb]"
        >
          <span>Identity Fit</span>
          <strong>{Math.round(displayFit)}%</strong>
        </div>
        <Meter
          value={displayFit}
          max={100}
          ariaLabel="Identity fit"
          valueText={`${Math.round(displayFit)} percent`}
          tone={displayFit >= 85 ? 'positive' : displayFit >= 65 ? 'accent' : 'warning'}
        />
        <p class="mt-1.5 mb-0 text-[0.74rem] leading-[1.5] text-[#8c93a1]">
          How naturally this roster matches {systemName(draft.systemId)}. Low fit adds turnovers and
          hurts shot quality until the team adjusts.
        </p>
      </div>
      <div class="mt-3.5 border-t border-white/[0.07] pt-3.5">
        <div
          class="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 font-mono text-[0.6875rem] font-bold tracking-[0.07em] text-[#c4cfd9] uppercase [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:leading-none [&>strong]:tracking-normal [&>strong]:text-[#f8f9fb]"
        >
          <span>Playbook Mastery / Peak Form</span>
          <strong>{Math.round(displayMastery)}%</strong>
        </div>
        <Meter
          value={displayMastery}
          max={100}
          ariaLabel="Playbook mastery"
          valueText={`${Math.round(displayMastery)} percent`}
          tone={displayMastery >= 95 ? 'positive' : displayMastery >= 65 ? 'primary' : 'accent'}
        />
        <p class="mt-1.5 mb-0 text-[0.74rem] leading-[1.5] text-[#8c93a1]">
          Cohesion built through games together. Injuries and lineup shakeups dip it. Win a title at
          95%+ for the Peak Form achievement.
        </p>
      </div>
    </Panel>
  </div>

  <Panel as="section" padding="md" aria-labelledby="rw-system-title">
    <div class="bcast-panel-head">
      <div>
        <p class="bcast-kicker">Team system</p>
        <h3
          id="rw-system-title"
          class="mt-0.5 font-display text-[1.5rem] leading-none font-extrabold tracking-[0.015em] uppercase"
        >
          Choose the archetype
        </h3>
      </div>
      <span
        class="grid h-8 w-8 flex-none place-items-center rounded-[0.18rem] border border-white/15 bg-[#111218] text-[#9ca3b0]"
        aria-hidden="true"
      >
        <ShieldQuestion size={16} />
      </span>
    </div>
    <div
      class="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(10rem,1fr))]"
      role="group"
      aria-label="Team system archetype"
    >
      {#each REWRITE_SYSTEMS as system (system.id)}
        {@const selected = draft.systemId === system.id}
        {@const native = system.id === scenario.nativeSystem}
        <button
          type="button"
          class="grid cursor-pointer gap-0.5 rounded-[0.2rem] border border-white/15 bg-[#111218] px-3 py-2.5 text-left text-[#b2b8c4] transition-colors outline-none hover:border-white/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-ring)] data-[selected=true]:border-[#d4f536] data-[selected=true]:bg-[rgb(212_245_54/0.14)] data-[selected=true]:text-white"
          aria-pressed={selected}
          data-selected={selected ? 'true' : undefined}
          onclick={() => setSystem(system.id)}
        >
          <span class="flex items-center justify-between gap-1.5">
            <strong
              class="font-display text-[1.02rem] leading-[1.1] font-bold tracking-[0.03em] uppercase"
            >
              {system.name}
            </strong>
            {#if native}<em
                class="rounded-full bg-[rgb(139_216_180/0.12)] px-1.5 py-0.5 font-mono text-[0.6875rem] font-bold tracking-[0.05em] text-[#4ade80] not-italic uppercase"
              >
                Native
              </em>{/if}
          </span>
          <span class="text-[0.6875rem] leading-[1.35] text-[#899aa9]">{system.tagline}</span>
        </button>
      {/each}
    </div>
    {#if !isNativeDraft}
      <div
        class="mt-3 flex items-start gap-2 rounded-[0.2rem] border border-[color-mix(in_oklab,var(--rw-accent)_52%,rgb(255_255_255/0.14))] bg-[color-mix(in_oklab,var(--rw-accent)_11%,#111218)] px-3 py-2.5 text-[#f1e7dc] data-[native=true]:border-[rgb(139_216_180/0.32)] data-[native=true]:bg-[rgb(139_216_180/0.07)] data-[native=true]:text-[#86efac] [&>svg]:mt-0.5 [&>svg]:flex-none"
      >
        <Sparkles size={16} aria-hidden="true" />
        <div>
          <p
            class="m-0 font-display text-[1.05rem] leading-[1.1] font-bold tracking-[0.03em] uppercase"
          >
            Going rogue: {systemName(draft.systemId)}
          </p>
          <p class="mt-0.5 mb-0 text-[0.76rem] leading-[1.5] text-[#b8beca]">
            This is not {scenario.coachName}'s {systemName(scenario.nativeSystem)} system. Identity Fit
            drops to {Math.round(displayFit)}% and the team pays early execution penalties until it
            adjusts. Win the championship anyway for the Revisionist stamp and end-of-season
            callout.
          </p>
        </div>
      </div>
    {:else if draft.systemId !== run.coaching.systemId}
      <div
        class="mt-3 flex items-start gap-2 rounded-[0.2rem] border border-[color-mix(in_oklab,var(--rw-accent)_52%,rgb(255_255_255/0.14))] bg-[color-mix(in_oklab,var(--rw-accent)_11%,#111218)] px-3 py-2.5 text-[#f1e7dc] data-[native=true]:border-[rgb(139_216_180/0.32)] data-[native=true]:bg-[rgb(139_216_180/0.07)] data-[native=true]:text-[#86efac] [&>svg]:mt-0.5 [&>svg]:flex-none"
        data-native="true"
      >
        <BadgeCheck size={16} aria-hidden="true" />
        <p class="mt-0.5 mb-0 text-[0.76rem] leading-[1.5] text-[#b8beca]">
          Back to {scenario.coachName}'s native {systemName(scenario.nativeSystem)}. Identity Fit
          returns to its high starting level.
        </p>
      </div>
    {/if}
  </Panel>

  <Panel as="section" padding="md" aria-labelledby="rw-sliders-title">
    <div class="bcast-panel-head">
      <div>
        <p class="bcast-kicker">Gameplan · five sliders</p>
        <h3
          id="rw-sliders-title"
          class="mt-0.5 font-display text-[1.5rem] leading-none font-extrabold tracking-[0.015em] uppercase"
        >
          Set the team's identity
        </h3>
      </div>
      <span
        class="grid h-8 w-8 flex-none place-items-center rounded-[0.18rem] border border-white/15 bg-[#111218] text-[#9ca3b0]"
        aria-hidden="true"
      >
        <SlidersHorizontal size={16} />
      </span>
    </div>
    <div
      class="grid gap-4 min-[900px]:grid-cols-2 min-[900px]:gap-x-6 min-[900px]:[&>*:last-child]:col-span-full"
    >
      {#each preview.sliders as slider (slider.id)}
        <div class="grid gap-1 rounded-[0.2rem] border border-white/10 bg-[#111218] px-3 py-3">
          <div class="flex items-baseline justify-between gap-3">
            <label
              class="font-display text-[1.08rem] leading-none font-bold tracking-[0.035em] text-[#f8f9fb] uppercase"
              for={`rw-slider-${slider.id}`}
            >
              {slider.label}
            </label>
            <span class="font-mono text-[0.6875rem] font-bold text-[#f8f9fb]">
              {slider.value} / 4
            </span>
          </div>
          <input
            id={`rw-slider-${slider.id}`}
            class="ui-range mt-0.5"
            type="range"
            min="0"
            max="4"
            step="1"
            value={slider.value}
            style={`--ui-range-progress: ${(slider.value / 4) * 100}%`}
            aria-valuetext={`${slider.value} of 4`}
            oninput={(event) => setSlider(slider.id, Number(event.currentTarget.value))}
          />
          <div
            class="flex justify-between gap-3 font-mono text-[0.6875rem] font-bold tracking-[0.04em] text-[#737b8b] uppercase"
            aria-hidden="true"
          >
            <span>{slider.lowLabel}</span>
            <span>{slider.highLabel}</span>
          </div>
          <p class="mt-1 mb-0 text-[0.75rem] leading-[1.45] text-[#c4c9d4]">
            <strong class="font-semibold text-[#f8f9fb]">Predicted effect:</strong>
            {slider.predictedEffect}
          </p>
          <p class="m-0 text-[0.71rem] leading-[1.45] text-[#858c9b]">{slider.tradeoff}</p>
        </div>
      {/each}
    </div>
  </Panel>

  <div class="grid gap-4 min-[960px]:grid-cols-2 min-[960px]:items-start">
    <Panel as="section" padding="md" aria-labelledby="rw-default-emphasis-title">
      <div class="bcast-panel-head">
        <div>
          <p class="bcast-kicker">Default point of emphasis</p>
          <h3
            id="rw-default-emphasis-title"
            class="mt-0.5 font-display text-[1.5rem] leading-none font-extrabold tracking-[0.015em] uppercase"
          >
            Sim 10 stays fast
          </h3>
        </div>
        <span
          class="grid h-8 w-8 flex-none place-items-center rounded-[0.18rem] border border-white/15 bg-[#111218] text-[#9ca3b0]"
          aria-hidden="true"
        >
          <Target size={16} />
        </span>
      </div>
      <p class="mb-3 text-[0.78rem] leading-[1.5] text-[#959ca9]">
        Applies automatically during Sim 10 stretches. Override it below for one opponent when you
        want a specific matchup call.
      </p>
      <div class="grid gap-1.5" role="group" aria-label="Default point of emphasis">
        {#each REWRITE_EMPHASIS_OPTIONS as option (option.value)}
          <button
            type="button"
            class="grid cursor-pointer gap-0.5 rounded-[0.2rem] border border-white/15 bg-[#111218] px-2.5 py-2 text-left text-[#b2b8c4] transition-colors outline-none hover:border-white/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-ring)] data-[selected=true]:border-[#d4f536] data-[selected=true]:bg-[rgb(212_245_54/0.12)] data-[selected=true]:text-white"
            aria-pressed={draft.defaultEmphasis === option.value}
            data-selected={draft.defaultEmphasis === option.value ? 'true' : undefined}
            onclick={() => mutate((next) => (next.defaultEmphasis = option.value))}
          >
            <strong
              class="font-display text-base leading-[1.1] font-bold tracking-[0.03em] uppercase"
            >
              {option.label}
            </strong>
            <span class="text-[0.72rem] leading-[1.4] text-[#8c93a1]">{option.hint}</span>
          </button>
        {/each}
      </div>

      <div class="mt-3.5 border-t border-white/[0.07] pt-3.5">
        <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
          <div>
            <p class="bcast-kicker">Next-opponent override</p>
            {#if fixture !== null && opponent !== null}
              <p
                class="mt-0.5 mb-0 flex items-center gap-1.5 font-display text-[1.18rem] leading-[1.1] font-bold tracking-[0.03em] uppercase"
              >
                {fixture.userHome ? 'vs' : '@'}
                {opponent.displayName}
                <TeamBadge team={opponent} size="sm" />
              </p>
            {:else}
              <p
                class="mt-0.5 mb-0 flex items-center gap-1.5 font-display text-[1.18rem] leading-[1.1] font-bold tracking-[0.03em] uppercase"
              >
                No game on the schedule
              </p>
            {/if}
          </div>
          {#if overrideActive}
            <Button
              tone="ghost"
              size="sm"
              class="min-h-11 border-0 bg-transparent font-mono text-[0.6875rem] font-bold tracking-[0.06em] text-[#b2b8c4] uppercase underline underline-offset-[3px] hover:text-white"
              onclick={() => void onSetEmphasis(null)}
            >
              Clear override
            </Button>
          {/if}
        </div>
        {#if fixture !== null}
          <p class="mt-2 mb-0 flex flex-wrap items-center gap-1.5 text-[0.76rem] text-[#b2b8c4]">
            Effective call:
            <strong class="text-[#f8f9fb]">{emphasisLabel(effectiveEmphasis)}</strong>
            {#if overrideActive}
              <Badge
                class="border-transparent bg-[color-mix(in_oklab,var(--rw-accent)_28%,#1d1f28)] text-[0.6875rem] text-white"
              >
                one-game override
              </Badge>
            {:else}
              <Badge class="border-transparent bg-[#252834] text-[0.6875rem] text-[#9ca3b0]">
                from default
              </Badge>
            {/if}
          </p>
          <div
            class="mt-2 flex flex-wrap gap-1.5"
            role="group"
            aria-label="Next opponent emphasis override"
          >
            {#each REWRITE_EMPHASIS_OPTIONS as option (option.value)}
              <button
                type="button"
                class="min-h-11 cursor-pointer rounded-[0.4rem] border border-white/15 bg-[#1d1f28] px-3 py-1 font-display text-[0.84rem] font-bold tracking-[0.03em] text-[#b2b8c4] uppercase transition-colors outline-none hover:border-white/35 hover:text-[#f8f9fb] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-ring)] disabled:opacity-50 data-[active=true]:border-[#d4f536] data-[active=true]:bg-[#d4f536] data-[active=true]:text-[#0b0d10]"
                aria-pressed={overrideActive && effectiveEmphasis === option.value}
                data-active={overrideActive && effectiveEmphasis === option.value
                  ? 'true'
                  : undefined}
                onclick={() =>
                  void onSetEmphasis(
                    overrideActive && run.emphasisOverride?.emphasis === option.value
                      ? null
                      : option.value,
                  )}
                disabled={saving}
              >
                {option.label}
              </button>
            {/each}
          </div>
          <p class="mt-2 mb-0 text-[0.7rem] leading-[1.5] text-[#959ca9]">
            Overrides apply to this opponent only and clear automatically after the game.
          </p>
        {/if}
      </div>
    </Panel>

    <Panel as="section" padding="md" aria-labelledby="rw-training-focus-title">
      <div class="bcast-panel-head">
        <div>
          <p class="bcast-kicker">Standing training focus</p>
          <h3
            id="rw-training-focus-title"
            class="mt-0.5 font-display text-[1.5rem] leading-none font-extrabold tracking-[0.015em] uppercase"
          >
            Between games
          </h3>
        </div>
        <span
          class="grid h-8 w-8 flex-none place-items-center rounded-[0.18rem] border border-white/15 bg-[#111218] text-[#9ca3b0]"
          aria-hidden="true"
        >
          <Dumbbell size={16} />
        </span>
      </div>
      <p class="mb-3 text-[0.78rem] leading-[1.5] text-[#959ca9]">
        Stays active across single games and Sim 10 stretches. Every focus trades a team boost for
        cumulative training load.
      </p>
      <div class="grid gap-1.5" role="group" aria-label="Standing training focus">
        {#each REWRITE_FOCUS_OPTIONS as option (option.value)}
          <button
            type="button"
            class="grid cursor-pointer gap-0.5 rounded-[0.2rem] border border-white/15 bg-[#111218] px-2.5 py-2 text-left text-[#b2b8c4] transition-colors outline-none hover:border-white/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-ring)] data-[selected=true]:border-[#d4f536] data-[selected=true]:bg-[rgb(212_245_54/0.12)] data-[selected=true]:text-white"
            aria-pressed={draft.trainingFocus === option.value}
            data-selected={draft.trainingFocus === option.value ? 'true' : undefined}
            onclick={() => setFocus(option.value)}
          >
            <strong
              class="font-display text-base leading-[1.1] font-bold tracking-[0.03em] uppercase"
            >
              {option.label}
            </strong>
            <span class="text-[0.72rem] leading-[1.4] text-[#8c93a1]">{option.hint}</span>
          </button>
        {/each}
      </div>

      <div class="mt-3.5 rounded-[0.2rem] border border-white/10 bg-[#111218] px-3 py-3">
        <div
          class="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 font-mono text-[0.6875rem] font-bold tracking-[0.07em] text-[#c4cfd9] uppercase [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:leading-none [&>strong]:tracking-normal [&>strong]:text-[#f8f9fb]"
        >
          <span>Cumulative training load · {focusLabel(draft.trainingFocus)}</span>
          <strong>{Math.round(trainingLoad)} / 100</strong>
        </div>
        <Meter
          value={trainingLoad}
          max={100}
          ariaLabel="Cumulative training load"
          valueText={`${Math.round(trainingLoad)} out of 100`}
          tone={trainingLoad >= 75 ? 'negative' : trainingLoad >= 55 ? 'warning' : 'positive'}
        />
        <p class="mt-1.5 mb-0 text-[0.74rem] leading-[1.5] text-[#8c93a1]">
          {trainingLabel(trainingLoad)}. {preview.focus.fatigueNote}
        </p>
        {#if preview.focus.trainingLoad !== trainingLoad}
          <p class="mt-1.5 mb-0 text-[0.74rem] text-[#b2b8c4]">
            Predicted next step: <strong class="text-[#f8f9fb]">
              {Math.round(preview.focus.trainingLoad)} / 100
            </strong>
            with
            {focusLabel(draft.trainingFocus)}.
          </p>
        {/if}
      </div>

      <div class="mt-3.5 grid gap-1.5 border-t border-white/[0.07] pt-3.5">
        <label
          class="font-display text-[1.08rem] leading-none font-bold tracking-[0.035em] text-[#f8f9fb] uppercase"
          for="rw-development-player"
        >
          Development player (optional)
        </label>
        <select
          id="rw-development-player"
          class="min-h-10 w-full rounded-[0.18rem] border border-white/15 bg-[#111218] px-2.5 py-2 text-[0.8rem] text-[#f8f9fb] outline-none focus-visible:outline-2 focus-visible:outline-[var(--color-ring)]"
          value={draft.developmentPlayerId ?? ''}
          onchange={(event) =>
            mutate((next) => {
              next.developmentPlayerId = event.currentTarget.value || null;
            })}
        >
          <option value="">No development player</option>
          {#each developmentOptions as player (player.playerId)}
            <option value={player.playerId}>
              {player.displayName} · age {player.age} · {Math.round(
                player.anchors?.minutesPerGame ?? 0,
              )} min
            </option>
          {/each}
        </select>
        <p class="mt-2 mb-0 text-[0.7rem] leading-[1.5] text-[#959ca9]">
          Name one player to prioritize in training. {scenario.characterName} is the obvious place to
          start in {scenario.seasonKey}.
        </p>
      </div>
    </Panel>
  </div>

  <div
    class="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[5] flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded border border-white/15 bg-[rgb(16_17_22/0.95)] px-3.5 py-3 shadow-[0_16px_36px_-20px_rgb(0_0_0/0.8)] backdrop-blur-md data-[dirty=true]:border-[color-mix(in_oklab,var(--rw-accent)_58%,rgb(255_255_255/0.14))]"
    data-dirty={dirty ? 'true' : undefined}
  >
    <div
      class="flex items-center gap-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.04em] text-[#b2b8c4] uppercase"
    >
      {#if dirty}
        <span
          class="h-2 w-2 rounded-full bg-[var(--rw-accent)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--rw-accent)_24%,transparent)]"
          aria-hidden="true"
        ></span>
        <span>{dirtyLabel} · preview shown before locking</span>
      {:else}
        <BadgeCheck size={15} aria-hidden="true" />
        <span>Coaching plan locked in</span>
      {/if}
    </div>
    <div class="flex flex-wrap gap-1.5">
      {#if dirty}
        <Button tone="ghost" disabled={saving || busy} onclick={resetDraft}>
          <RotateCcw size={14} aria-hidden="true" /> Reset
        </Button>
      {/if}
      <Button
        tone="primary"
        loading={saving}
        disabled={!dirty || busy}
        onclick={() => void applyPlan()}
      >
        <Save size={15} aria-hidden="true" /> Apply coaching plan
      </Button>
    </div>
  </div>
</div>

<style>
  /* Coach card only: team-accent lit surface (Panel supplies the shared chrome) */
  .rw-coach-card {
    border-color: color-mix(in oklab, var(--rw-accent) 32%, rgb(255 255 255 / 0.11));
    background:
      radial-gradient(
        90% 100% at 100% 0%,
        color-mix(in oklab, var(--rw-accent) 12%, transparent) 0%,
        transparent 55%
      ),
      #16171d;
  }
</style>
