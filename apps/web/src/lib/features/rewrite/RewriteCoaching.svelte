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
  import Button from '#lib/components/ui/Button.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import RewriteTeamBadge from './RewriteTeamBadge.svelte';
  import {
    REWRITE_EMPHASIS_OPTIONS,
    REWRITE_FOCUS_OPTIONS,
    emphasisLabel,
    focusLabel,
    formatOne,
    rewriteGameplanPreview,
    rewriteNextUserFixture,
    systemName,
    systemTagline,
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

<div class="rw-coaching">
  <div class="rw-coaching-top">
    <section class="rw-coach-card" aria-labelledby="rw-coach-title">
      <div class="rw-coach-head">
        <div class="rw-coach-mark" aria-hidden="true">
          {scenario.coachName
            .split(/\s+/)
            .map((part) => part[0] ?? '')
            .join('')
            .slice(0, 3)}
        </div>
        <div>
          <p class="rw-kicker">Head coach · {scenario.seasonKey}</p>
          <h2 id="rw-coach-title" class="rw-coach-name">{scenario.coachName}</h2>
          <p class="rw-coach-sub">
            <span class="rw-native-tag"
              ><BadgeCheck size={13} aria-hidden="true" /> Native system</span
            >
            {systemName(scenario.nativeSystem)} · {scenario.teamName}
          </p>
        </div>
      </div>
      <p class="rw-coach-note">
        The real coach and system are the preset. You can switch archetypes at an Identity Fit cost;
        win the title in a non-native system to earn the Revisionist stamp.
      </p>
    </section>

    <section class="rw-gauges-card" aria-labelledby="rw-gauges-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">System execution</p>
          <h2 id="rw-gauges-title" class="rw-card-title">Two separate gauges</h2>
        </div>
      </div>
      <div class="rw-gauge-row">
        <div class="rw-gauge-head">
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
        <p class="rw-gauge-note">
          How naturally this roster matches {systemName(draft.systemId)}. Low fit adds turnovers and
          hurts shot quality until the team adjusts.
        </p>
      </div>
      <div class="rw-gauge-row">
        <div class="rw-gauge-head">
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
        <p class="rw-gauge-note">
          Cohesion built through games together. Injuries and lineup shakeups dip it. Win a title at
          95%+ for the Peak Form achievement.
        </p>
      </div>
    </section>
  </div>

  <section class="rw-system-card" aria-labelledby="rw-system-title">
    <div class="rw-card-head">
      <div>
        <p class="rw-kicker">Team system</p>
        <h3 id="rw-system-title" class="rw-card-title">Choose the archetype</h3>
      </div>
      <span class="rw-card-icon" aria-hidden="true"><ShieldQuestion size={16} /></span>
    </div>
    <div class="rw-system-grid" role="group" aria-label="Team system archetype">
      {#each REWRITE_SYSTEMS as system (system.id)}
        {@const selected = draft.systemId === system.id}
        {@const native = system.id === scenario.nativeSystem}
        <button
          type="button"
          class="rw-system-option"
          aria-pressed={selected}
          data-selected={selected ? 'true' : undefined}
          onclick={() => setSystem(system.id)}
        >
          <span class="rw-system-option-top">
            <strong>{system.name}</strong>
            {#if native}<em>Native</em>{/if}
          </span>
          <span class="rw-system-option-tag">{system.tagline}</span>
        </button>
      {/each}
    </div>
    {#if !isNativeDraft}
      <div class="rw-revisionist-callout">
        <Sparkles size={16} aria-hidden="true" />
        <div>
          <p class="rw-revisionist-title">Going rogue: {systemName(draft.systemId)}</p>
          <p class="rw-revisionist-copy">
            This is not {scenario.coachName}’s {systemName(scenario.nativeSystem)} system. Identity Fit
            drops to {Math.round(displayFit)}% and the team pays early execution penalties until it
            adjusts. Win the championship anyway for the Revisionist stamp and end-of-season
            callout.
          </p>
        </div>
      </div>
    {:else if draft.systemId !== run.coaching.systemId}
      <div class="rw-revisionist-callout" data-native="true">
        <BadgeCheck size={16} aria-hidden="true" />
        <p class="rw-revisionist-copy">
          Back to {scenario.coachName}’s native {systemName(scenario.nativeSystem)}. Identity Fit
          returns to its high starting level.
        </p>
      </div>
    {/if}
  </section>

  <section class="rw-sliders-card" aria-labelledby="rw-sliders-title">
    <div class="rw-card-head">
      <div>
        <p class="rw-kicker">Gameplan · five sliders</p>
        <h3 id="rw-sliders-title" class="rw-card-title">Set the team’s identity</h3>
      </div>
      <span class="rw-card-icon" aria-hidden="true"><SlidersHorizontal size={16} /></span>
    </div>
    <div class="rw-slider-list">
      {#each preview.sliders as slider (slider.id)}
        <div class="rw-slider-row">
          <div class="rw-slider-top">
            <label class="rw-slider-label" for={`rw-slider-${slider.id}`}>{slider.label}</label>
            <span class="rw-slider-value">{slider.value} / 4</span>
          </div>
          <input
            id={`rw-slider-${slider.id}`}
            class="ui-range rw-range"
            type="range"
            min="0"
            max="4"
            step="1"
            value={slider.value}
            style={`--ui-range-progress: ${(slider.value / 4) * 100}%`}
            aria-valuetext={`${slider.value} of 4`}
            oninput={(event) => setSlider(slider.id, Number(event.currentTarget.value))}
          />
          <div class="rw-slider-ends" aria-hidden="true">
            <span>{slider.lowLabel}</span>
            <span>{slider.highLabel}</span>
          </div>
          <p class="rw-slider-effect">
            <strong>Predicted effect:</strong>
            {slider.predictedEffect}
          </p>
          <p class="rw-slider-tradeoff">{slider.tradeoff}</p>
        </div>
      {/each}
    </div>
  </section>

  <div class="rw-coaching-grid">
    <section class="rw-emphasis-card" aria-labelledby="rw-default-emphasis-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Default point of emphasis</p>
          <h3 id="rw-default-emphasis-title" class="rw-card-title">Sim 10 stays fast</h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Target size={16} /></span>
      </div>
      <p class="rw-card-desc">
        Applies automatically during Sim 10 stretches. Override it below for one opponent when you
        want a specific matchup call.
      </p>
      <div class="rw-focus-options" role="group" aria-label="Default point of emphasis">
        {#each REWRITE_EMPHASIS_OPTIONS as option (option.value)}
          <button
            type="button"
            class="rw-focus-option"
            aria-pressed={draft.defaultEmphasis === option.value}
            data-selected={draft.defaultEmphasis === option.value ? 'true' : undefined}
            onclick={() => mutate((next) => (next.defaultEmphasis = option.value))}
          >
            <strong>{option.label}</strong>
            <span>{option.hint}</span>
          </button>
        {/each}
      </div>

      <div class="rw-matchup-override">
        <div class="rw-matchup-override-head">
          <div>
            <p class="rw-kicker">Next-opponent override</p>
            {#if fixture !== null && opponent !== null}
              <p class="rw-matchup-override-title">
                {fixture.userHome ? 'vs' : '@'}
                {opponent.displayName}
                <RewriteTeamBadge team={opponent} size="sm" />
              </p>
            {:else}
              <p class="rw-matchup-override-title">No game on the schedule</p>
            {/if}
          </div>
          {#if overrideActive}
            <button type="button" class="rw-link-btn" onclick={() => void onSetEmphasis(null)}>
              Clear override
            </button>
          {/if}
        </div>
        {#if fixture !== null}
          <p class="rw-matchup-override-active">
            Effective call:
            <strong>{emphasisLabel(effectiveEmphasis)}</strong>
            {#if overrideActive}
              <span class="rw-override-tag">one-game override</span>
            {:else}
              <span class="rw-default-tag">from default</span>
            {/if}
          </p>
          <div
            class="rw-emphasis-options"
            role="group"
            aria-label="Next opponent emphasis override"
          >
            {#each REWRITE_EMPHASIS_OPTIONS as option (option.value)}
              <button
                type="button"
                class="rw-emphasis-pill"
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
          <p class="rw-card-desc rw-override-note">
            Overrides apply to this opponent only and clear automatically after the game.
          </p>
        {/if}
      </div>
    </section>

    <section class="rw-training-card" aria-labelledby="rw-training-focus-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Standing training focus</p>
          <h3 id="rw-training-focus-title" class="rw-card-title">Between games</h3>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Dumbbell size={16} /></span>
      </div>
      <p class="rw-card-desc">
        Stays active across single games and Sim 10 stretches. Every focus trades a team boost for
        cumulative training load.
      </p>
      <div class="rw-focus-options" role="group" aria-label="Standing training focus">
        {#each REWRITE_FOCUS_OPTIONS as option (option.value)}
          <button
            type="button"
            class="rw-focus-option"
            aria-pressed={draft.trainingFocus === option.value}
            data-selected={draft.trainingFocus === option.value ? 'true' : undefined}
            onclick={() => setFocus(option.value)}
          >
            <strong>{option.label}</strong>
            <span>{option.hint}</span>
          </button>
        {/each}
      </div>

      <div class="rw-training-readout">
        <div class="rw-gauge-head">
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
        <p class="rw-gauge-note">{trainingLabel(trainingLoad)}. {preview.focus.fatigueNote}</p>
        {#if preview.focus.trainingLoad !== trainingLoad}
          <p class="rw-training-projection">
            Predicted next step: <strong>{Math.round(preview.focus.trainingLoad)} / 100</strong>
            with
            {focusLabel(draft.trainingFocus)}.
          </p>
        {/if}
      </div>

      <div class="rw-dev-player">
        <label class="rw-slider-label" for="rw-development-player"
          >Development player (optional)</label
        >
        <select
          id="rw-development-player"
          class="rw-select"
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
        <p class="rw-card-desc rw-override-note">
          Name one player to prioritize in training. {scenario.characterName} is the obvious place to
          start in {scenario.seasonKey}.
        </p>
      </div>
    </section>
  </div>

  <div class="rw-save-bar" data-dirty={dirty ? 'true' : undefined}>
    <div class="rw-save-status">
      {#if dirty}
        <span class="rw-save-dot" aria-hidden="true"></span>
        <span>{dirtyLabel} · preview shown before locking</span>
      {:else}
        <BadgeCheck size={15} aria-hidden="true" />
        <span>Coaching plan locked in</span>
      {/if}
    </div>
    <div class="rw-save-actions">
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
  .rw-kicker {
    margin: 0;
    color: #959ca9;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .rw-coaching {
    display: grid;
    gap: 1rem;
    color: #f8f9fb;
  }

  .rw-coaching-top {
    display: grid;
    gap: 1rem;
  }

  @media (min-width: 900px) {
    .rw-coaching-top {
      grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
    }
  }

  .rw-coach-card,
  .rw-gauges-card,
  .rw-system-card,
  .rw-sliders-card,
  .rw-emphasis-card,
  .rw-training-card {
    min-width: 0;
    padding: 1.05rem 1.1rem;
    border: 1px solid rgba(255, 255, 255, 0.11);
    border-radius: 0.28rem;
    background: #16171d;
  }

  .rw-coach-card {
    display: grid;
    gap: 0.8rem;
    align-content: start;
    border-color: color-mix(in oklab, var(--rw-accent) 32%, rgba(255, 255, 255, 0.11));
    background:
      radial-gradient(
        90% 100% at 100% 0%,
        color-mix(in oklab, var(--rw-accent) 12%, transparent) 0%,
        transparent 55%
      ),
      #16171d;
  }

  .rw-coach-head {
    display: flex;
    align-items: center;
    gap: 0.85rem;
  }

  .rw-coach-mark {
    display: grid;
    flex: none;
    place-items: center;
    width: 3.6rem;
    height: 3.6rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 55%, rgba(255, 255, 255, 0.14));
    border-radius: 0.22rem;
    background: color-mix(in oklab, var(--rw-accent) 20%, #14151c);
    color: #fff;
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    letter-spacing: 0.03em;
  }

  .rw-coach-name {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.8rem, 3vw, 2.3rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-coach-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.45rem;
    margin: 0.4rem 0 0;
    color: #b2b8c4;
    font-size: 0.78rem;
  }

  .rw-native-tag {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.14rem 0.4rem;
    border: 1px solid rgb(139 216 180 / 0.35);
    border-radius: 999px;
    color: #4ade80;
    background: rgb(139 216 180 / 0.08);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-coach-note {
    margin: 0;
    color: #959ca9;
    font-size: 0.78rem;
    line-height: 1.55;
  }

  .rw-card-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.75rem;
  }

  .rw-card-title {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-card-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 0.18rem;
    color: #9ca3b0;
    background: #111218;
  }

  .rw-card-desc {
    margin: 0 0 0.7rem;
    color: #959ca9;
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .rw-gauge-row + .rw-gauge-row {
    margin-top: 0.9rem;
    padding-top: 0.85rem;
    border-top: 1px solid rgba(255, 255, 255, 0.07);
  }

  .rw-gauge-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.35rem;
    color: #c4cfd9;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .rw-gauge-head strong {
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: 1.35rem;
    line-height: 1;
    letter-spacing: 0;
  }

  .rw-gauge-note {
    margin: 0.4rem 0 0;
    color: #8c93a1;
    font-size: 0.74rem;
    line-height: 1.5;
  }

  .rw-system-grid {
    display: grid;
    gap: 0.5rem;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  }

  .rw-system-option {
    display: grid;
    gap: 0.2rem;
    padding: 0.65rem 0.7rem;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 0.2rem;
    background: #111218;
    color: #b2b8c4;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .rw-system-option:hover {
    border-color: rgba(255, 255, 255, 0.32);
  }

  .rw-system-option:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }

  .rw-system-option[data-selected='true'] {
    border-color: #d4f536;
    background: rgb(212 245 54 / 0.14);
    color: #fff;
  }

  .rw-system-option-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .rw-system-option-top strong {
    font-family: var(--font-display);
    font-size: 1.02rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .rw-system-option-top em {
    padding: 0.1rem 0.3rem;
    border-radius: 999px;
    background: rgb(139 216 180 / 0.12);
    color: #4ade80;
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-system-option-tag {
    color: #899aa9;
    font-size: 0.68rem;
    line-height: 1.35;
  }

  .rw-revisionist-callout {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    margin-top: 0.75rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid color-mix(in oklab, var(--rw-accent) 52%, rgba(255, 255, 255, 0.14));
    border-radius: 0.2rem;
    background: color-mix(in oklab, var(--rw-accent) 11%, #111218);
    color: #f1e7dc;
  }

  .rw-revisionist-callout[data-native='true'] {
    border-color: rgb(139 216 180 / 0.32);
    background: rgb(139 216 180 / 0.07);
    color: #86efac;
  }

  .rw-revisionist-callout :global(svg) {
    flex: none;
    margin-top: 0.14rem;
  }

  .rw-revisionist-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .rw-revisionist-copy {
    margin: 0.2rem 0 0;
    color: #b8beca;
    font-size: 0.76rem;
    line-height: 1.5;
  }

  .rw-slider-list {
    display: grid;
    gap: 0.95rem;
  }

  @media (min-width: 900px) {
    .rw-slider-list {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: 1.5rem;
    }
    .rw-slider-row:last-child {
      grid-column: 1 / -1;
    }
  }

  .rw-slider-row {
    display: grid;
    gap: 0.3rem;
    padding: 0.75rem 0.8rem;
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 0.2rem;
    background: #111218;
  }

  .rw-slider-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .rw-slider-label {
    color: #f8f9fb;
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 700;
    letter-spacing: 0.035em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-slider-value {
    color: #f8f9fb;
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 700;
  }

  .rw-range {
    margin-top: 0.2rem;
  }

  .rw-slider-ends {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    color: #737b8b;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .rw-slider-effect {
    margin: 0.25rem 0 0;
    color: #c4c9d4;
    font-size: 0.75rem;
    line-height: 1.45;
  }

  .rw-slider-effect strong {
    color: #f8f9fb;
    font-weight: 600;
  }

  .rw-slider-tradeoff {
    margin: 0;
    color: #858c9b;
    font-size: 0.71rem;
    line-height: 1.45;
  }

  .rw-coaching-grid {
    display: grid;
    gap: 1rem;
  }

  @media (min-width: 960px) {
    .rw-coaching-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
    }
  }

  .rw-focus-options {
    display: grid;
    gap: 0.45rem;
  }

  .rw-focus-option {
    display: grid;
    gap: 0.15rem;
    padding: 0.58rem 0.68rem;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 0.2rem;
    background: #111218;
    color: #b2b8c4;
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .rw-focus-option:hover {
    border-color: rgba(255, 255, 255, 0.32);
  }

  .rw-focus-option:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }

  .rw-focus-option[data-selected='true'] {
    border-color: #d4f536;
    background: rgb(212 245 54 / 0.12);
    color: #fff;
  }

  .rw-focus-option strong {
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .rw-focus-option span {
    color: #8c93a1;
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .rw-matchup-override {
    margin-top: 0.9rem;
    padding-top: 0.85rem;
    border-top: 1px solid rgba(255, 255, 255, 0.07);
  }

  .rw-matchup-override-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.4rem 0.75rem;
  }

  .rw-matchup-override-title {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: 1.18rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .rw-matchup-override-active {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin: 0.5rem 0 0;
    color: #b2b8c4;
    font-size: 0.76rem;
  }

  .rw-matchup-override-active strong {
    color: #f8f9fb;
  }

  .rw-override-tag,
  .rw-default-tag {
    padding: 0.12rem 0.35rem;
    border-radius: 999px;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-override-tag {
    background: color-mix(in oklab, var(--rw-accent) 28%, #1d1f28);
    color: #fff;
  }

  .rw-default-tag {
    background: #252834;
    color: #9ca3b0;
  }

  .rw-emphasis-options {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-top: 0.55rem;
  }

  .rw-emphasis-pill {
    min-height: 2rem;
    padding: 0.3rem 0.55rem;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 0.4rem;
    background: #1d1f28;
    color: #b2b8c4;
    font-family: var(--font-display);
    font-size: 0.84rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    cursor: pointer;
    outline: none;
    transition:
      border-color 150ms ease,
      background-color 150ms ease,
      color 150ms ease;
  }

  .rw-emphasis-pill:hover:not(:disabled) {
    border-color: rgba(255, 255, 255, 0.32);
    color: #f8f9fb;
  }

  .rw-emphasis-pill:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }

  .rw-emphasis-pill[data-active='true'] {
    border-color: #d4f536;
    background: #d4f536;
    color: #0b0d10;
  }

  .rw-override-note {
    margin: 0.5rem 0 0;
    font-size: 0.7rem;
  }

  .rw-training-readout {
    margin-top: 0.85rem;
    padding: 0.75rem 0.8rem;
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 0.2rem;
    background: #111218;
  }

  .rw-training-projection {
    margin: 0.4rem 0 0;
    color: #b2b8c4;
    font-size: 0.74rem;
  }

  .rw-training-projection strong {
    color: #f8f9fb;
  }

  .rw-dev-player {
    display: grid;
    gap: 0.35rem;
    margin-top: 0.85rem;
    padding-top: 0.85rem;
    border-top: 1px solid rgba(255, 255, 255, 0.07);
  }

  .rw-select {
    width: 100%;
    min-height: 2.5rem;
    padding: 0.45rem 0.65rem;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 0.18rem;
    background: #111218;
    color: #f8f9fb;
    font-size: 0.8rem;
    outline: none;
  }

  .rw-select:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
  }

  .rw-link-btn {
    min-height: 2rem;
    padding: 0.25rem 0.1rem;
    border: 0;
    background: transparent;
    color: #b2b8c4;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
    outline: none;
  }

  .rw-link-btn:hover {
    color: #fff;
  }

  .rw-link-btn:focus-visible {
    outline: 2px solid var(--color-ring);
    outline-offset: 2px;
    border-radius: 0.25rem;
  }

  .rw-save-bar {
    position: sticky;
    bottom: 0.75rem;
    z-index: 5;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0.75rem 0.9rem;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 0.25rem;
    background: rgb(16 17 22 / 0.95);
    box-shadow: 0 16px 36px -20px rgb(0 0 0 / 0.8);
    backdrop-filter: blur(8px);
  }

  .rw-save-bar[data-dirty='true'] {
    border-color: color-mix(in oklab, var(--rw-accent) 58%, rgba(255, 255, 255, 0.14));
  }

  .rw-save-status {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    color: #b2b8c4;
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .rw-save-dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 999px;
    background: var(--rw-accent);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--rw-accent) 24%, transparent);
  }

  .rw-save-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }
</style>
