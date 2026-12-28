<script lang="ts">
  import { ArrowRight, GraduationCap, RotateCcw, ShieldCheck } from '@lucide/svelte';
  import type {
    HoopLegacyCareerContractChoice,
    HoopLegacyDevelopmentFocus,
    HoopLegacyOffseasonPlanId,
    HoopLegacyRiseRatingKeyFacts,
  } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
  import type { HoopLegacyOffseasonView } from './hoop-legacy-view.js';

  let {
    offseason,
    onAdvance,
    onRetry,
    onSelectPlan,
    onToggleCustomFocus,
    onSelectDevelopmentFocus,
    onSelectUpgradeFocus,
    onChangeUpgradePoints,
    onSelectContractChoice,
    onToggleRetirement,
  }: {
    offseason: HoopLegacyOffseasonView;
    onAdvance: () => void | Promise<void>;
    onRetry: () => void | Promise<void>;
    onSelectPlan?: (planId: HoopLegacyOffseasonPlanId | null) => void;
    onToggleCustomFocus?: (rating: HoopLegacyRiseRatingKeyFacts) => void;
    onSelectDevelopmentFocus: (focus: HoopLegacyDevelopmentFocus | null) => void;
    onSelectUpgradeFocus: (focus: HoopLegacyDevelopmentFocus | null) => void;
    onChangeUpgradePoints: (points: number) => void;
    onSelectContractChoice: (choice: HoopLegacyCareerContractChoice) => void;
    onToggleRetirement: (retire: boolean) => void;
  } = $props();

  function focusOf(event: Event): HoopLegacyDevelopmentFocus | null {
    const value = (event.currentTarget as HTMLSelectElement).value;
    return value === '' ? null : (value as HoopLegacyDevelopmentFocus);
  }

  function pointsOf(event: Event): number {
    return Number((event.currentTarget as HTMLInputElement).value);
  }

  const training = $derived(offseason.training);
  const plans = $derived(offseason.plans);
  const contract = $derived(offseason.contract);
  const namedPlans = $derived(
    (plans?.options ?? []).filter((option) => option.planId !== 'custom'),
  );
  const customPlan = $derived((plans?.options ?? []).find((option) => option.planId === 'custom'));
  const customSelected = $derived(plans?.selectedPlanId === 'custom');
</script>

{#snippet bankedUpgrade()}
  <div class="flex items-start gap-3">
    <span class="hl-face-fb h-10 w-10 text-[var(--hl-gold)]" aria-hidden="true"
      ><GraduationCap size={18} /></span
    >
    <span class="grid gap-0.5">
      <strong>{training?.bankedPoints ?? 0} banked development points</strong>
      <span class="hl-muted text-sm">{training?.upgradeNote ?? ''}</span>
    </span>
  </div>

  {#if training !== null && training.maxUpgradePoints > 0}
    <div class="mt-4 grid gap-3">
      <label class="hl-field">
        <span class="hl-field-label">Spend points on</span>
        <select
          class="hl-select"
          value={training.upgradeFocus ?? ''}
          onchange={(event) => onSelectUpgradeFocus(focusOf(event))}
        >
          <option value="">Keep them banked</option>
          {#each training.focusOptions as option (option.id)}
            <option value={option.id}>{option.label}</option>
          {/each}
        </select>
      </label>
      <label class="hl-field">
        <span class="hl-field-label">Points to spend · {training.upgradePoints}</span>
        <span class="flex items-center gap-3">
          <input
            class="ui-range min-w-0 flex-1"
            type="range"
            min="0"
            max={training.maxUpgradePoints}
            step="1"
            value={training.upgradePoints}
            oninput={(event) => onChangeUpgradePoints(pointsOf(event))}
          />
          <input
            class="hl-in w-20"
            type="number"
            min="0"
            max={training.maxUpgradePoints}
            step="1"
            value={training.upgradePoints}
            oninput={(event) => onChangeUpgradePoints(pointsOf(event))}
          />
        </span>
      </label>
      {#if training.upgradeFocus !== null && training.upgradePoints > 0}
        <p class="hl-muted text-sm">
          {training.upgradePoints} point{training.upgradePoints === 1 ? '' : 's'} toward
          {training.focusOptions
            .find((option) => option.id === training.upgradeFocus)
            ?.label.toLowerCase()}. Higher ratings cost more points.
        </p>
      {/if}
    </div>
  {/if}
{/snippet}

<Panel as="section" padding="lg" class="hl-game-hero hl-enter" aria-label="Offseason decisions">
  <HoopLegacyPanelHead
    kicker={`Offseason · ${offseason.seasonLabel}`}
    title={offseason.headline}
    level={2}
    titleClass="hl-title"
    roomy
    badgeTone={offseason.status === 'active'
      ? 'positive'
      : offseason.status === 'free-agent'
        ? 'accent'
        : 'neutral'}
    badgeLabel={offseason.statusLabel}
  >
    <p class="hl-copy">{offseason.description}</p>
  </HoopLegacyPanelHead>

  <p class="hl-note">{offseason.statusDetail}</p>

  {#if offseason.error !== null}
    {@const offseasonError = offseason.error}
    <Alert tone="danger" title="The offseason did not finish">
      {offseasonError.message}
      {#snippet actions()}
        {#if offseasonError.recoverable}
          <Button tone="primary" onclick={() => void onRetry()}>
            <RotateCcw size={15} aria-hidden="true" />
            Try again
          </Button>
        {/if}
      {/snippet}
    </Alert>
  {/if}

  {#if plans !== null && offseason.status === 'active'}
    <section class="mt-6" aria-label="Offseason plans">
      <SectionHeading
        eyebrow="Summer review"
        title={plans.reviewLabel}
        level={3}
        size="sm"
        description={plans.reviewNote}
      />
      <p class="hl-note">
        {plans.contextLabel} ·
        <span data-health={plans.health.tone} data-tone={plans.health.tone}
          >{plans.health.label}</span
        >
      </p>
      <fieldset class="hl-fset mt-3">
        <legend class="sr-only">Choose your summer plan</legend>
        <div class="grid gap-3 md:grid-cols-2">
          {#each namedPlans as plan (plan.planId)}
            <label class="hl-opt" data-selected={plan.selected}>
              <input
                type="radio"
                name="hl-plan"
                value={plan.planId}
                checked={plan.selected}
                onchange={() => onSelectPlan?.(plan.planId)}
              />
              <span class="flex flex-wrap items-center justify-between gap-2">
                <strong>{plan.label}</strong>
                {#if plan.recommended}<Badge tone="accent">Recommended</Badge>{/if}
              </span>
              <span class="hl-sub">{plan.summary}</span>
              {#if plan.targetedSkills.length > 0}
                <span class="mt-1 flex flex-wrap gap-1.5">
                  {#each plan.targetedSkills as skill (skill.rating)}
                    <span
                      class="rounded-md border border-[var(--hl-line)] bg-[var(--hl-navy)] px-2 py-1 text-xs"
                    >
                      {skill.label}
                      <b>{skill.current} / {skill.cap}</b>
                      <small class="hl-muted">{skill.headroom} room</small>
                    </span>
                  {/each}
                </span>
              {:else}
                <span class="hl-sub">No skill block · the summer goes to recovery.</span>
              {/if}
              <span class="hl-sub"
                ><b class="text-[var(--hl-paper)]">Why it fits</b> {plan.roleRationale}</span
              >
              <span class="hl-sub"
                ><b class="text-[var(--hl-paper)]">Give up</b> {plan.tradeoff}</span
              >
              <span class="hl-muted flex flex-wrap gap-x-3 text-xs">
                <span
                  >Recovery · {plan.recoveryDays === 0 ? 'none' : `${plan.recoveryDays} days`}</span
                >
                <span>
                  Estimate ·
                  {plan.planId === 'custom'
                    ? 'depends on your picks'
                    : `up to ${plan.projectedGrowth} rating points`}
                </span>
              </span>
            </label>
          {/each}
          {#if customPlan !== undefined}
            <div
              class="hl-card"
              data-selected={customSelected}
              style:border-color={customSelected ? 'var(--hl-gold)' : undefined}
            >
              <label class="hl-opt hl-opt--bare" data-selected={customSelected}>
                <input
                  type="radio"
                  name="hl-plan"
                  value="custom"
                  checked={customSelected}
                  onchange={() => onSelectPlan?.('custom')}
                />
                <span class="flex flex-wrap items-center justify-between gap-2">
                  <strong>{customPlan.label}</strong>
                  <span class="hl-est">Estimate · depends on your picks</span>
                </span>
                <span class="hl-sub">{customPlan.summary}</span>
                <span class="hl-sub"
                  ><b class="text-[var(--hl-paper)]">Give up</b> {customPlan.tradeoff}</span
                >
              </label>
              {#if customSelected}
                <div class="mt-3 border-t border-[var(--hl-line)] pt-3">
                  <p class="hl-muted text-sm">{plans.customNote}</p>
                  <div class="mt-2 flex flex-wrap gap-1.5">
                    {#each plans.customSkills as skill (skill.rating)}
                      <label
                        class="hl-press !flex-row items-center gap-2 !py-1.5"
                        data-selected={skill.selected}
                      >
                        <input
                          type="checkbox"
                          checked={skill.selected}
                          disabled={!skill.selected && plans.customFocus.length >= 3}
                          onchange={() => onToggleCustomFocus?.(skill.rating)}
                        />
                        <span>{skill.label}</span>
                        {#if skill.current !== null && skill.cap !== null}
                          <small class="hl-muted">{skill.current} / {skill.cap}</small>
                        {/if}
                      </label>
                    {/each}
                  </div>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      </fieldset>
      <label class="hl-opt mt-3" data-selected={plans.selectedPlanId === null}>
        <input
          type="radio"
          name="hl-plan"
          value=""
          checked={plans.selectedPlanId === null}
          onchange={() => onSelectPlan?.(null)}
        />
        <strong>No named plan</strong>
        <span class="hl-sub">Keep natural growth without a focused summer block.</span>
      </label>
    </section>
  {/if}

  {#if training !== null}
    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      <section
        class="hl-card"
        aria-label={plans !== null && offseason.status === 'active'
          ? 'Banked development points'
          : 'Training plan'}
      >
        {#if plans !== null && offseason.status === 'active'}
          <SectionHeading
            eyebrow="Player development"
            title="Banked points"
            level={3}
            size="sm"
            description="A targeted upgrade still buys a rating gain on top of the summer plan."
          />
          <div class="mt-4">{@render bankedUpgrade()}</div>
        {:else}
          <SectionHeading
            eyebrow="Player development"
            title="Set the summer plan"
            level={3}
            size="sm"
            description="The focus guides natural growth. Banked points buy a targeted rating upgrade."
          />
          <label class="hl-field mt-4">
            <span class="hl-field-label">Development focus</span>
            <select
              class="hl-select"
              value={training.selectedFocus ?? ''}
              onchange={(event) => onSelectDevelopmentFocus(focusOf(event))}
            >
              <option value="">Balanced · no single focus</option>
              {#each training.focusOptions as option (option.id)}
                <option value={option.id}>{option.label}</option>
              {/each}
            </select>
            <small class="hl-muted text-sm">
              {training.focusOptions.find((option) => option.id === training.selectedFocus)
                ?.description ?? 'Natural growth spreads across the whole game.'}
            </small>
          </label>
          <div class="mt-4">{@render bankedUpgrade()}</div>
        {/if}
      </section>

      <section class="hl-card" aria-label="Contract decision">
        <SectionHeading
          eyebrow="Contract"
          title={contract === null ? 'No contract decision' : 'The deal is up'}
          level={3}
          size="sm"
          description={contract === null
            ? 'No contract decision is due this offseason.'
            : 'Choose whether to stay or test the market. Free agency can leave you without a team.'}
        />

        {#if contract !== null}
          <fieldset class="hl-fset mt-4">
            <legend class="sr-only">Contract choice</legend>
            <label class="hl-opt hl-opt--row" data-selected={contract.selected === 're-sign'}>
              <input
                type="radio"
                name="hl-contract-choice"
                value="re-sign"
                checked={contract.selected === 're-sign'}
                onchange={() => onSelectContractChoice('re-sign')}
              />
              <span class="text-[var(--hl-gold)]" aria-hidden="true"><ShieldCheck size={18} /></span
              >
              <span class="hl-opt-copy">
                <strong>Re-sign with the {contract.team.label}</strong>
                <span class="hl-sub">A new one-year deal keeps the athlete in place.</span>
              </span>
            </label>
            <label
              class="hl-opt hl-opt--row"
              data-selected={contract.selected === 'test-free-agency'}
            >
              <input
                type="radio"
                name="hl-contract-choice"
                value="test-free-agency"
                checked={contract.selected === 'test-free-agency'}
                onchange={() => onSelectContractChoice('test-free-agency')}
              />
              <span class="text-[var(--hl-gold)]" aria-hidden="true"><ArrowRight size={18} /></span>
              <span class="hl-opt-copy">
                <strong>Test free agency</strong>
                <span class="hl-sub"
                  >Another team can sign the athlete. If none does, the career stalls.</span
                >
              </span>
            </label>
          </fieldset>
        {:else}
          <p class="hl-copy">
            The current deal does not expire this offseason. The athlete stays on the roster.
          </p>
        {/if}

        {#if offseason.canRetire}
          <label class="hl-opt hl-opt--row mt-3" data-selected={offseason.retirementRequested}>
            <input
              type="checkbox"
              checked={offseason.retirementRequested}
              onchange={(event) => onToggleRetirement(event.currentTarget.checked)}
            />
            <span class="hl-opt-copy">
              <strong>Retire after this season</strong>
              <span class="hl-sub">The playing career ends; the league can still run.</span>
            </span>
          </label>
        {/if}
      </section>
    </div>
  {/if}

  {#if offseason.status === 'free-agent'}
    <Alert tone="warning" title="Pick a team before the league moves on">
      The athlete is a free agent. The saved offers are on the career home; sign before advancing
      the league.
    </Alert>
  {:else if offseason.status === 'retired'}
    <Alert tone="info" title="The league keeps going">
      The career is retired. Continue the league to preserve the record book and simulate the next
      season without a controlled athlete.
    </Alert>
  {/if}

  {#if offseason.retirementNote !== null}
    <Alert tone="warning" title="Retirement is permanent">
      {offseason.retirementNote}
    </Alert>
  {/if}

  <div class="hl-actions">
    <Button
      tone="primary"
      loading={offseason.busy}
      disabled={!offseason.canAdvance}
      onclick={() => void onAdvance()}
    >
      <ArrowRight size={16} aria-hidden="true" />
      {offseason.busy ? offseason.busyLabel : offseason.actionLabel}
    </Button>
  </div>
  <p class="hl-note">{offseason.actionNote}</p>
</Panel>
