<script lang="ts">
  import { ArrowRight, GraduationCap, RotateCcw, ShieldCheck } from '@lucide/svelte';
  import type {
    HoopLegacyCareerContractChoice,
    HoopLegacyDevelopmentFocus,
  } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { HoopLegacyOffseasonView } from './hoop-legacy-view.js';

  let {
    offseason,
    onAdvance,
    onRetry,
    onSelectDevelopmentFocus,
    onSelectUpgradeFocus,
    onChangeUpgradePoints,
    onSelectContractChoice,
    onToggleRetirement,
  }: {
    offseason: HoopLegacyOffseasonView;
    onAdvance: () => void | Promise<void>;
    onRetry: () => void | Promise<void>;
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
  const contract = $derived(offseason.contract);
</script>

<Panel as="section" padding="lg" class="hl-offseason" aria-label="Offseason decisions">
  <div class="hl-offseason-head">
    <div>
      <p class="hl-kicker">Offseason · {offseason.seasonLabel}</p>
      <h2 class="hl-offseason-title">{offseason.headline}</h2>
      <p class="hl-offseason-copy">{offseason.description}</p>
    </div>
    <Badge
      tone={offseason.status === 'active'
        ? 'positive'
        : offseason.status === 'free-agent'
          ? 'accent'
          : 'neutral'}
    >
      {offseason.statusLabel}
    </Badge>
  </div>

  <p class="hl-offseason-status">{offseason.statusDetail}</p>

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

  {#if training !== null}
    <div class="hl-offseason-grid">
      <section class="hl-offseason-card" aria-label="Training plan">
        <SectionHeading
          eyebrow="Player development"
          title="Set the summer plan"
          level={3}
          size="sm"
          description="The focus guides natural growth. Banked points buy a targeted rating upgrade."
        />
        <label class="hl-field">
          <span>Development focus</span>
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
          <small>
            {training.focusOptions.find((option) => option.id === training.selectedFocus)
              ?.description ?? 'Natural growth spreads across the whole game.'}
          </small>
        </label>

        <div class="hl-banked">
          <span class="hl-banked-icon" aria-hidden="true"><GraduationCap size={18} /></span>
          <span>
            <strong>{training.bankedPoints} banked development points</strong>
            <span>{training.upgradeNote}</span>
          </span>
        </div>

        {#if training.maxUpgradePoints > 0}
          <div class="hl-upgrade">
            <label class="hl-field">
              <span>Spend points on</span>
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
              <span>Points to spend · {training.upgradePoints}</span>
              <span class="hl-points-row">
                <input
                  class="hl-range"
                  type="range"
                  min="0"
                  max={training.maxUpgradePoints}
                  step="1"
                  value={training.upgradePoints}
                  oninput={(event) => onChangeUpgradePoints(pointsOf(event))}
                />
                <input
                  class="hl-number"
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
              <p class="hl-upgrade-preview">
                {training.upgradePoints} point{training.upgradePoints === 1 ? '' : 's'} toward
                {training.focusOptions
                  .find((option) => option.id === training.upgradeFocus)
                  ?.label.toLowerCase()}. Higher ratings cost more points.
              </p>
            {/if}
          </div>
        {/if}
      </section>

      <section class="hl-offseason-card" aria-label="Contract decision">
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
          <fieldset class="hl-contract-options">
            <legend class="sr-only">Contract choice</legend>
            <label class="hl-contract-option" data-selected={contract.selected === 're-sign'}>
              <input
                type="radio"
                name="hl-contract-choice"
                value="re-sign"
                checked={contract.selected === 're-sign'}
                onchange={() => onSelectContractChoice('re-sign')}
              />
              <span class="hl-contract-icon" aria-hidden="true"><ShieldCheck size={18} /></span>
              <span>
                <strong>Re-sign with the {contract.team.label}</strong>
                <span>A new one-year deal keeps the athlete in place.</span>
              </span>
            </label>
            <label
              class="hl-contract-option"
              data-selected={contract.selected === 'test-free-agency'}
            >
              <input
                type="radio"
                name="hl-contract-choice"
                value="test-free-agency"
                checked={contract.selected === 'test-free-agency'}
                onchange={() => onSelectContractChoice('test-free-agency')}
              />
              <span class="hl-contract-icon" aria-hidden="true"><ArrowRight size={18} /></span>
              <span>
                <strong>Test free agency</strong>
                <span>Another team can sign the athlete. If none does, the career stalls.</span>
              </span>
            </label>
          </fieldset>
        {:else}
          <p class="hl-contract-none">
            The current deal does not expire this offseason. The athlete stays on the roster.
          </p>
        {/if}

        {#if offseason.canRetire}
          <label class="hl-retire" data-selected={offseason.retirementRequested}>
            <input
              type="checkbox"
              checked={offseason.retirementRequested}
              onchange={(event) => onToggleRetirement(event.currentTarget.checked)}
            />
            <span>
              <strong>Retire after this season</strong>
              <span>The playing career ends; the league can still run.</span>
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

  <div class="hl-offseason-actions">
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
  <p class="hl-offseason-note">{offseason.actionNote}</p>
</Panel>

<style>
  :global(.hl-offseason) {
    border-color: #2b4560;
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-gold) 7%, transparent), transparent 48%),
      var(--hl-panel);
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-sans);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-offseason-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hl-offseason-title {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: clamp(1.7rem, 3.4vw, 2.3rem);
    font-weight: 900;
    letter-spacing: -0.01em;
    line-height: 0.98;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-offseason-copy,
  .hl-offseason-status {
    max-width: 58rem;
    margin: 0.45rem 0 0;
    color: var(--hl-muted);
    font-size: 0.84rem;
    line-height: 1.55;
  }

  .hl-offseason-status {
    margin-top: 0.7rem;
    color: var(--hl-focus);
    font-size: 0.78rem;
    font-weight: 600;
  }

  .hl-offseason-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.9fr);
    align-items: start;
    gap: 1rem;
    margin-top: 1rem;
  }

  .hl-offseason-card {
    display: grid;
    align-content: start;
    gap: 0.8rem;
    padding: 0.9rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.8rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
  }

  .hl-field {
    display: grid;
    gap: 0.3rem;
    color: var(--hl-paper);
    font-size: 0.78rem;
    font-weight: 700;
  }

  .hl-field small {
    color: var(--hl-muted);
    font-size: 0.72rem;
    font-weight: 400;
    line-height: 1.45;
  }

  .hl-select,
  .hl-number {
    width: 100%;
    min-height: 2.5rem;
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.55rem;
    color: var(--hl-paper);
    background: var(--hl-panel-raised);
    font: inherit;
  }

  .hl-select:focus-visible,
  .hl-number:focus-visible,
  .hl-range:focus-visible {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-banked {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.65rem;
    border: 1px solid color-mix(in srgb, var(--hl-blue) 40%, var(--hl-line));
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-blue) 8%, transparent);
  }

  .hl-banked-icon {
    display: grid;
    width: 2rem;
    height: 2rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.45rem;
    color: var(--hl-gold);
    background: var(--hl-panel-raised);
  }

  .hl-banked > span:last-child {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hl-banked strong {
    color: var(--hl-paper);
    font-size: 0.8rem;
  }

  .hl-banked span span {
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-upgrade {
    display: grid;
    gap: 0.65rem;
    padding-top: 0.7rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-points-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 4.5rem;
    align-items: center;
    gap: 0.6rem;
  }

  .hl-range {
    width: 100%;
    accent-color: var(--hl-blue);
  }

  .hl-upgrade-preview,
  .hl-contract-none {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-contract-options {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .hl-contract-option,
  .hl-retire {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.7rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.7rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
    cursor: pointer;
  }

  .hl-contract-option[data-selected='true'],
  .hl-retire[data-selected='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 8%, transparent);
  }

  .hl-contract-option:has(input:focus-visible),
  .hl-retire:has(input:focus-visible) {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-contract-option input,
  .hl-retire input {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .hl-contract-icon {
    display: grid;
    width: 2rem;
    height: 2rem;
    flex: 0 0 auto;
    place-items: center;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.45rem;
    color: var(--hl-focus);
    background: var(--hl-panel-raised);
  }

  .hl-contract-option > span:last-child,
  .hl-retire > span:last-child {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }

  .hl-contract-option strong,
  .hl-retire strong {
    color: var(--hl-paper);
    font-size: 0.8rem;
    line-height: 1.2;
  }

  .hl-contract-option span span,
  .hl-retire span span {
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hl-retire {
    margin-top: 0.2rem;
  }

  .hl-offseason-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.625rem;
    margin-top: 1rem;
  }

  .hl-offseason-note {
    margin: 0.7rem 0 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  @media (max-width: 760px) {
    .hl-offseason-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
