<script lang="ts">
  import { untrack } from 'svelte';
  import { Dialog } from 'bits-ui';
  import {
    UNIVERSE_DEFAULT_SETTINGS,
    UNIVERSE_SETTING_CATEGORIES,
    UNIVERSE_SETTING_DEFINITIONS,
    labelForUniverseSettingValue,
    universeSettingDefinitionFor,
    type UniverseSettingDefinition,
    type UniverseSettingKey,
    type UniverseSettings,
  } from '@hoop-rush/data-contracts';
  import { Check, Handshake, HeartPulse, Lock, RotateCcw, SlidersHorizontal, Sparkles } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';

  export interface UniverseSettingsApplyResult {
    readonly ok: boolean;
    readonly message?: string;
  }

  let {
    open,
    onOpenChange,
    values,
    mode,
    historyKnown = true,
    busy = false,
    locked = false,
    incomingOfferPolicyNote = null,
    zLayer = 'default',
    onApply,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Snapshot the editor starts from (pending setup values, or the save's resolved rules). */
    values: UniverseSettings;
    mode: 'setup' | 'save';
    /** False on legacy saves whose history choice was never recorded. */
    historyKnown?: boolean;
    busy?: boolean;
    /** Rebuild Rush scenarios own a locked preset: view only. */
    locked?: boolean;
    /** Staff incoming-offer policy, surfaced beside the trade-offers slider in a save. */
    incomingOfferPolicyNote?: string | null;
    zLayer?: 'default' | 'top';
    onApply: (draft: UniverseSettings) => Promise<UniverseSettingsApplyResult> | UniverseSettingsApplyResult;
  } = $props();

  const TIMING_LABELS: Readonly<Record<UniverseSettingDefinition['effectiveTiming'], string>> = {
    'creation-only': 'Set at creation',
    'next-game': 'Applies from the next game',
    'next-new-injury': 'Applies to the next new injury',
    'next-market-check': 'Applies at the next market check',
    'next-progression': 'Applies from the next progression phase',
  };

  const CATEGORY_DESCRIPTIONS: Readonly<Record<UniverseSettingDefinition['category'], { setup: string; save: string }>> = {
    'careers-draft': {
      setup: 'Real careers and future rookie classes — both are seeded when this save is created.',
      save: 'Career paths and draft classes were set at creation and stay locked in this save.',
    },
    health: {
      setup: 'League-wide rules for your team and every CPU team. Training load and staff quality keep their own homes.',
      save: 'League-wide rules for your team and every CPU team. Training load and staff quality stay team-specific in the Locker Room.',
    },
    'trade-offers': {
      setup: 'How often rivals come to you. CPU-to-CPU deals and deadline rules keep their own behavior.',
      save: 'How often rivals come to you. CPU-to-CPU deals, rumors and the deadline keep their own behavior.',
    },
  };

  let draft = $state<UniverseSettings>(untrack(() => ({ ...values })));
  let snapshot = $state<UniverseSettings>(untrack(() => ({ ...values })));
  let applying = $state(false);
  let applyError = $state<string | null>(null);
  let wasOpen = false;

  // Each opening starts from a fresh temporary copy; closing discards it.
  $effect(() => {
    if (open && !wasOpen) {
      snapshot = { ...values };
      draft = { ...values };
      applyError = null;
    }
    wasOpen = open;
  });

  // Resettable = not locked in this dialog's mode: during setup every row
  // (including creation-only rules) resets; in a save only live-editable rows do.
  const resettableDefinitions = $derived(UNIVERSE_SETTING_DEFINITIONS.filter((definition) => !isLocked(definition)));

  function isLocked(definition: UniverseSettingDefinition): boolean {
    return locked || (mode === 'save' && definition.editPolicy === 'creation-only');
  }

  function isDependencyDisabled(definition: UniverseSettingDefinition): boolean {
    return (definition.key === 'injurySeverity' || definition.key === 'injuryDuration') && draft.injuryFrequency === 0;
  }

  function lockedReasonFor(definition: UniverseSettingDefinition): string {
    if (locked) return 'Locked by this Rebuild Rush challenge.';
    if (definition.key === 'historyDrift' && !historyKnown) {
      return 'Unknown on this older save — set at creation and locked.';
    }
    return 'Set at creation — locked for this save.';
  }

  const changedKeys = $derived(
    UNIVERSE_SETTING_DEFINITIONS.map((definition) => definition.key).filter((key) => draft[key] !== snapshot[key]),
  );
  const changedCount = $derived(changedKeys.length);
  const resettableAtDefaults = $derived(resettableDefinitions.every((definition) => draft[definition.key] === definition.default));
  // Applied custom values (snapshot) vs today's defaults — distinct from unsaved edits.
  const snapshotCustomCount = $derived(
    UNIVERSE_SETTING_DEFINITIONS.filter((definition) => snapshot[definition.key] !== UNIVERSE_DEFAULT_SETTINGS[definition.key]).length,
  );
  const footerHint = $derived(
    applying
      ? mode === 'save'
        ? 'Saving…'
        : 'Applying…'
      : changedCount > 0
        ? `${String(changedCount)} setting${changedCount === 1 ? '' : 's'} changed`
        : mode === 'save'
          ? 'No changes to apply.'
          : snapshotCustomCount > 0
            ? `${String(snapshotCustomCount)} custom setting${snapshotCustomCount === 1 ? '' : 's'} applied`
            : 'Default rules.',
  );

  function defaultPosition(definition: UniverseSettingDefinition): string {
    return `${String(((definition.default - definition.min) / (definition.max - definition.min)) * 100)}%`;
  }

  function valueTextFor(definition: UniverseSettingDefinition, value: number): string {
    const stop = labelForUniverseSettingValue(definition, value);
    const parts = [`${definition.label} ${String(value)}${definition.unit ?? ''}`];
    if (stop !== null) parts.push(stop);
    if (isLocked(definition)) parts.push('locked, set at creation');
    if (isDependencyDisabled(definition)) parts.push('unavailable while injury frequency is off');
    return parts.join(', ');
  }

  function setValue(key: UniverseSettingKey, next: number): void {
    const definition = universeSettingDefinitionFor(key);
    if (isLocked(definition) || busy || applying) return;
    draft = { ...draft, [key]: Math.max(definition.min, Math.min(definition.max, Math.round(next))) };
    applyError = null;
  }

  function resetRow(key: UniverseSettingKey): void {
    const definition = universeSettingDefinitionFor(key);
    if (isLocked(definition) || busy || applying) return;
    setValue(key, definition.default);
  }

  function resetAll(): void {
    if (busy || applying) return;
    const next = { ...draft };
    for (const definition of resettableDefinitions) next[definition.key] = definition.default;
    draft = next;
    applyError = null;
  }

  async function apply(): Promise<void> {
    if (busy || applying || changedCount === 0 || locked) return;
    applying = true;
    applyError = null;
    try {
      const result = await onApply({ ...draft });
      if (result.ok) {
        onOpenChange(false);
      } else {
        applyError = result.message ?? 'Those settings could not be applied. Your changes are still here — try again.';
      }
    } catch (cause) {
      applyError = cause instanceof Error ? cause.message : 'Those settings could not be applied. Try again.';
    } finally {
      applying = false;
    }
  }
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="lg"
  layout="sheet"
  grabHandle
  {zLayer}
  maxWidth="min(44rem, calc(100vw - 1rem))"
  width="min(44rem, calc(100vw - 1rem))"
  closeLabel="Close universe settings"
  contentClass="hs-theme hs-dialog us-dialog"
  overlayClass="hs-dialog-overlay"
  footerClass="us-dialog-foot"
>
  {#snippet header()}
    <div class="us-title-row">
      <span class="us-title-icon" aria-hidden="true">
        <SlidersHorizontal size={18} />
      </span>
      <div class="min-w-0">
        <p class="hs-kicker m-0">{mode === 'setup' ? 'New save · setup' : 'This save · league rules'}</p>
        <Dialog.Title>
          <span class="us-title">Universe Settings</span>
        </Dialog.Title>
      </div>
    </div>
    <Dialog.Description class="us-desc">
      {UNIVERSE_SETTING_DEFINITIONS.length} rules for careers, health and trade offers — the same balance for you and every CPU team where it
      applies. The middle of each slider is today's game; push a rule either way and the season will feel it.
    </Dialog.Description>
  {/snippet}

  <div class="us-body">
    {#if applyError !== null}
      <Alert tone="danger" title="Settings not applied">{applyError}</Alert>
    {/if}

    {#each UNIVERSE_SETTING_CATEGORIES as category (category.id)}
      {@const definitions = UNIVERSE_SETTING_DEFINITIONS.filter((definition) => definition.category === category.id)}
      <section class="us-section" aria-labelledby={`us-${category.id}-heading`}>
        <div class="us-section-head">
          <span class="us-section-kicker inline-flex items-center hs-type-micro font-extrabold uppercase">
            {#if category.id === 'careers-draft'}
              <Sparkles size={14} aria-hidden="true" />
            {:else if category.id === 'health'}
              <HeartPulse size={14} aria-hidden="true" />
            {:else}
              <Handshake size={14} aria-hidden="true" />
            {/if}
            {category.label}
          </span>
          <h3 id={`us-${category.id}-heading`} class="us-section-title m-0 font-extrabold leading-none uppercase">
            {category.id === 'careers-draft' ? 'History & rookies' : category.id === 'health' ? 'Bodies on the line' : 'The phone rings'}
          </h3>
          <p class="us-section-desc">{CATEGORY_DESCRIPTIONS[category.id][mode]}</p>
        </div>

        <div class="us-rows">
          {#each definitions as definition (definition.key)}
            {@const value = draft[definition.key]}
            {@const locked = isLocked(definition)}
            {@const dependencyDisabled = isDependencyDisabled(definition)}
            {@const changed = value !== snapshot[definition.key]}
            {@const atDefault = value === definition.default}
            {@const stopLabel =
              definition.key === 'historyDrift' && mode === 'save' && !historyKnown
                ? 'Unknown'
                : labelForUniverseSettingValue(definition, value)}
            {@const progress = ((value - definition.min) / (definition.max - definition.min)) * 100}
            <div
              class="us-row"
              data-locked={locked ? 'true' : undefined}
              data-changed={changed ? 'true' : undefined}
              data-off={dependencyDisabled ? 'true' : undefined}
            >
              <div class="us-row-head">
                <div class="us-row-copy">
                  <label class="us-row-label" for={`us-${definition.key}`}>{definition.label}</label>
                  <span class="us-row-pills">
                    {#if atDefault}
                      <Badge tone="neutral">Default</Badge>
                    {/if}
                    {#if changed}
                      <Badge tone="accent">Changed</Badge>
                    {/if}
                    {#if locked}
                      <Badge tone="neutral">
                        <Lock size={10} aria-hidden="true" /> Locked
                      </Badge>
                    {/if}
                  </span>
                </div>
                <div class="us-value">
                  <span class="us-value-number tabular-nums">{value}<small>{definition.unit ?? ''}</small></span>
                  <span class="us-value-sub">{stopLabel ?? ''}</span>
                </div>
              </div>

              <p class="us-row-help">{definition.help}</p>

              <div class="us-slider-line">
                <span class="us-endpoint">{definition.minLabel}</span>
                <div class="us-slider-cell">
                  <input
                    id={`us-${definition.key}`}
                    class="ui-range us-range"
                    type="range"
                    min={definition.min}
                    max={definition.max}
                    step={definition.step}
                    {value}
                    style={`--ui-range-progress: ${String(progress)}%;`}
                    disabled={locked || dependencyDisabled || busy || applying}
                    aria-valuetext={valueTextFor(definition, value)}
                    aria-describedby={`us-${definition.key}-meta`}
                    oninput={(event) => setValue(definition.key, event.currentTarget.valueAsNumber)}
                  />
                  <div class="us-track-meta" aria-hidden="true">
                    <span
                      class="us-default-tick"
                      style={`left:${defaultPosition(definition)}`}
                      data-active={atDefault ? 'true' : undefined}
                    >
                      <i></i>Default {definition.default}{definition.unit ?? ''}
                    </span>
                  </div>
                </div>
                <span class="us-endpoint us-endpoint-end">{definition.maxLabel}</span>
              </div>

              <div class="us-row-foot" id={`us-${definition.key}-meta`}>
                <span class="us-timing">{TIMING_LABELS[definition.effectiveTiming]}</span>
                {#if locked}
                  <span class="us-locked-note">
                    <Lock size={12} aria-hidden="true" />
                    {lockedReasonFor(definition)}
                  </span>
                {:else if dependencyDisabled}
                  <span class="us-locked-note">Injuries are off — this value is kept, ready when frequency rises.</span>
                {/if}
                {#if definition.key === 'incomingTradeOffers' && incomingOfferPolicyNote !== null}
                  <span class="us-policy-note">{incomingOfferPolicyNote}</span>
                {/if}
                {#if !locked && !atDefault}
                  <button
                    type="button"
                    class="us-reset-row"
                    disabled={busy || applying}
                    aria-label={`Reset ${definition.label} to default ${String(definition.default)}${definition.unit ?? ''}`}
                    onclick={() => resetRow(definition.key)}
                  >
                    <RotateCcw size={12} aria-hidden="true" /> Reset
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </section>
    {/each}
  </div>

  {#snippet footer()}
    <span class="us-footer-hint" aria-live="polite">{footerHint}</span>
    <span class="us-footer-actions">
      <Button size="sm" tone="ghost" disabled={busy || applying || resettableAtDefaults} onclick={resetAll}>
        <RotateCcw size={14} aria-hidden="true" /> Reset all
      </Button>
      <Button size="sm" tone="secondary" disabled={applying} onclick={() => onOpenChange(false)}>Cancel</Button>
      <Button size="sm" tone="primary" loading={applying} disabled={busy || applying || changedCount === 0} onclick={() => void apply()}>
        <Check size={15} aria-hidden="true" />
        {mode === 'setup' ? 'Apply settings' : 'Apply changes'}
      </Button>
    </span>
  {/snippet}
</DialogShell>

<style>
  :global(.ui-dialog-sheet.hs-dialog.us-dialog) {
    --ui-dialog-pad-top: 1rem;
    --ui-dialog-pad-inline-start: 1.15rem;
    --ui-dialog-pad-inline-end: 1.15rem;
    --ui-dialog-pad-bottom: 1.1rem;
    --ui-dialog-footer-bg: #0b0f16;
    --ui-dialog-footer-line: var(--hs-line-soft, rgb(243 241 235 / 0.08));
    --ui-dialog-footer-pad-block: 0.65rem;
    --ui-dialog-footer-pad-inline: 1.15rem;
    max-height: 92dvh;
    overflow-x: hidden;
    overscroll-behavior: contain;
    border-radius: 0.6rem;
    background:
      radial-gradient(70% 45% at 0% 0%, color-mix(in oklab, var(--hs-rim) 16%, transparent), transparent 70%),
      radial-gradient(55% 40% at 100% 100%, color-mix(in oklab, var(--hs-gold) 8%, transparent), transparent 70%), #0b0f16;
    box-shadow:
      0 42px 110px -32px rgb(0 0 0 / 0.96),
      0 0 0 1px rgb(255 255 255 / 0.04);
  }

  .us-title-row {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }

  .us-title-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 2.15rem;
    height: 2.15rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.16));
    border-radius: 0.45rem;
    background: var(--hs-surface-2, rgb(255 255 255 / 0.04));
    color: var(--hs-rim-text, var(--hs-select));
  }

  .us-title {
    display: block;
    margin-top: 0.1rem;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.65rem;
    font-weight: 800;
    line-height: 0.95;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }

  :global(.us-desc) {
    margin: 0.55rem 0 0;
    max-width: 62ch;
    color: var(--hs-muted);
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .us-body {
    display: grid;
    gap: 0.8rem;
    margin-top: 0.85rem;
    min-width: 0;
  }

  .us-section {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.8rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: var(--hs-radius-lg);
    background: rgb(10 13 18 / 0.72);
  }

  .us-section-head {
    display: grid;
    gap: 0.15rem;
  }

  .us-section-kicker {
    gap: 0.35rem;
    color: var(--hs-rim-text, var(--hs-select));
    letter-spacing: 0.08em;
  }

  .us-section-title {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.35rem;
    color: var(--hs-ink);
  }

  .us-section-desc {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .us-rows {
    display: grid;
    gap: 0.5rem;
  }

  .us-row {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
    padding: 0.65rem 0.75rem 0.55rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.1));
    border-left: 3px solid var(--hs-line-soft, rgb(243 241 235 / 0.1));
    border-radius: 0.4rem;
    background: rgb(255 255 255 / 0.025);
    transition:
      border-color 150ms ease,
      opacity 150ms ease;
  }

  .us-row[data-changed='true'] {
    border-left-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 5%, transparent);
  }

  .us-row[data-locked='true'],
  .us-row[data-off='true'] {
    opacity: 0.72;
  }

  .us-row-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .us-row-copy {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.5rem;
    min-width: 0;
  }

  .us-row-label {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.12rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: var(--hs-ink);
    cursor: pointer;
  }

  .us-row-pills {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .us-value {
    display: grid;
    justify-items: end;
    flex: none;
    min-width: 4.2rem;
    text-align: right;
  }

  .us-value-number {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.7rem;
    font-weight: 800;
    line-height: 0.95;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }

  .us-value-number small {
    margin-left: 0.1rem;
    font-size: 0.8rem;
    color: var(--hs-muted);
  }

  .us-value-sub {
    min-height: 1em;
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--hs-rim-text, var(--hs-select));
  }

  .us-row-help {
    margin: 0;
    max-width: 62ch;
    color: var(--hs-muted);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .us-slider-line {
    display: grid;
    grid-template-columns: minmax(5.5rem, auto) minmax(0, 1fr) minmax(5.5rem, auto);
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .us-endpoint {
    font-size: 0.68rem;
    font-weight: 700;
    line-height: 1.25;
    color: var(--hs-dim, #8b94a5);
  }

  .us-endpoint-end {
    text-align: right;
  }

  .us-range {
    --color-primary: var(--hs-select);
    min-width: 0;
  }

  .us-range:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .us-slider-cell {
    display: grid;
    min-width: 0;
  }

  .us-track-meta {
    position: relative;
    height: 1rem;
  }

  .us-default-tick {
    position: absolute;
    top: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    transform: translateX(-50%);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    white-space: nowrap;
    color: var(--hs-dim, #8b94a5);
  }

  .us-default-tick i {
    width: 0.42rem;
    height: 0.42rem;
    flex: none;
    border-radius: 1px;
    background: var(--hs-dim, #8b94a5);
    transform: rotate(45deg);
  }

  .us-default-tick[data-active='true'] {
    color: var(--hs-rim-text, var(--hs-select));
  }

  .us-default-tick[data-active='true'] i {
    background: var(--hs-select);
  }

  .us-row-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.8rem;
    min-height: 1.15rem;
  }

  .us-timing {
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--hs-dim, #8b94a5);
  }

  .us-locked-note,
  .us-policy-note {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.68rem;
    font-weight: 600;
    line-height: 1.35;
    color: var(--hs-muted);
  }

  .us-policy-note {
    color: var(--hs-gold-bright, #f5ca60);
  }

  .us-reset-row {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    margin-left: auto;
    padding: 0.25rem 0.45rem;
    border: 1px solid transparent;
    border-radius: 0.3rem;
    background: transparent;
    color: var(--hs-rim-text, var(--hs-select));
    font: inherit;
    font-size: 0.7rem;
    font-weight: 700;
    cursor: pointer;
  }

  .us-reset-row:hover:not(:disabled) {
    border-color: var(--hs-line-soft, rgb(243 241 235 / 0.14));
    background: rgb(255 255 255 / 0.04);
  }

  .us-reset-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }

  .us-reset-row:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  :global(.ui-dialog-footer.us-dialog-foot) {
    justify-content: space-between;
    gap: 0.6rem;
  }

  .us-footer-hint {
    color: var(--hs-muted);
    font-size: 0.7rem;
    font-weight: 600;
  }

  .us-footer-actions {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.45rem;
  }

  @media (max-width: 639px) {
    .us-slider-line {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas:
        'slider slider'
        'min max';
    }

    .us-slider-cell {
      grid-area: slider;
    }

    .us-endpoint {
      grid-area: min;
    }

    .us-endpoint-end {
      grid-area: max;
    }

    .us-value-number {
      font-size: 1.45rem;
    }

    :global(.ui-dialog-footer.us-dialog-foot) {
      flex-wrap: wrap;
    }

    .us-footer-actions {
      width: 100%;
    }

    .us-footer-actions :global(.ui-btn) {
      flex: 1 1 auto;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .us-row {
      transition: none;
    }
  }
</style>
