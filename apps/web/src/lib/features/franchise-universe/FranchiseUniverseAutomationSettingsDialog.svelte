<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { Dialog } from 'bits-ui';
  import type { UniverseAutomationSettings, UniverseState } from '@hoop-rush/data-contracts';
  import { resolveUniverseSettings, universeAutomationSettingsOf } from '@hoop-rush/engine';
  import { historyDriftLabelFor, universeSettingsChangedCount } from './entry/universe-entry-model.js';
  import { CalendarDays, ClipboardList, Handshake, HeartPulse, Monitor, SlidersHorizontal, UserCog } from '@lucide/svelte';
  import { LITE_TOGGLE_EVENT, isLiteMode, setLiteModePreference } from '#lib/device-capabilities.js';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import TogglePill from '#lib/components/ui/TogglePill.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { useUniverseController } from './universe-context.js';
  import { themeVarsForScenario } from './universe-presentation.js';

  let { run, open, onOpenChange }: { run: UniverseState; open: boolean; onOpenChange: (open: boolean) => void } = $props();

  const controller = useUniverseController();

  type OffseasonKey =
    'offseasonOptions' | 'offseasonExtensions' | 'offseasonFreeAgency' | 'autoCompleteOffseason' | 'autoProgression' | 'autoNextSeason';

  type SeasonKey = 'autoDraft' | 'autoRotation' | 'autoHealth';
  type DutyKey = OffseasonKey | SeasonKey;

  const seasonRows: readonly { readonly key: SeasonKey; readonly label: string; readonly description: string }[] = [
    {
      key: 'autoDraft',
      label: 'Rookie draft',
      description: 'Staff reveals the lottery and runs the draft, including your picks, then opens the offseason.',
    },
    {
      key: 'autoRotation',
      label: 'Rotation & game plan',
      description: 'Staff keeps your starters, minutes, and best-fit system in sync with your roster. Your development focus stays yours.',
    },
    {
      key: 'autoHealth',
      label: 'Health & rest',
      description: 'Staff lightens training when load runs high and rests heavily fatigued players for the next game when depth allows.',
    },
  ];

  const offseasonRows: readonly { readonly key: OffseasonKey; readonly label: string; readonly description: string }[] = [
    {
      key: 'offseasonOptions',
      label: 'Team options',
      description: 'Staff exercises or declines your pending team options with a front-office read.',
    },
    {
      key: 'offseasonExtensions',
      label: 'Early extensions',
      description: 'Staff handles extension decisions for eligible players on your roster.',
    },
    {
      key: 'offseasonFreeAgency',
      label: 'Free agency',
      description: 'Staff submits legal bids in each free-agency wave within your cap sheet.',
    },
    {
      key: 'autoCompleteOffseason',
      label: 'Advance the offseason',
      description: 'Staff works through delegated offseason steps. It stops wherever you kept a duty manual.',
    },
    { key: 'autoProgression', label: 'Run progression', description: 'Staff runs player growth, aging, and retirements for you.' },
    { key: 'autoNextSeason', label: 'Roll next season', description: 'Staff starts the next season after progression.' },
  ];

  const offerPolicies: readonly {
    readonly value: UniverseAutomationSettings['incomingOffers'];
    readonly label: string;
    readonly description: string;
  }[] = [
    { value: 'review', label: 'Review every offer', description: 'Live offers wait in the Trade Room until you answer them.' },
    {
      value: 'decline-unneeded',
      label: 'Decline offers missing a need',
      description: 'Staff keeps packages that upgrade a roster hole at workable value.',
    },
    { value: 'decline-all', label: 'Decline all offers', description: 'The inbox stays clear; every rival pitch is logged as declined.' },
  ];

  let draft = $state<UniverseAutomationSettings>(untrack(() => universeAutomationSettingsOf(run)));
  let syncedRevision = $state<number | null>(null);
  let liteActive = $state(false);

  function syncLiteMode(): void {
    try {
      liteActive = isLiteMode();
    } catch {
      liteActive = false;
    }
  }

  onMount(() => {
    syncLiteMode();
    const onChange = () => syncLiteMode();
    window.addEventListener(LITE_TOGGLE_EVENT, onChange);
    return () => window.removeEventListener(LITE_TOGGLE_EVENT, onChange);
  });

  function toggleLiteMode(): void {
    const next = liteActive ? 'off' : 'on';
    setLiteModePreference(next);
    liteActive = next === 'on';
  }

  $effect(() => {
    if (!open) {
      syncedRevision = null;
      return;
    }
    const revision = run.revision;
    if (syncedRevision !== revision) {
      const settings = universeAutomationSettingsOf(run);
      draft = settings;
      syncedRevision = revision;
    }
  });

  async function apply(patch: Partial<UniverseAutomationSettings>): Promise<void> {
    if (controller.busy) return;
    const previous = draft;
    const next = { ...draft, ...patch };
    draft = next;
    const ok = await controller.dispatch(
      { type: 'set-hot-seat-automation-settings', settings: next },
      { busyLabel: 'Saving staff settings…' },
    );
    if (!ok) draft = previous;
  }

  function toggle(key: DutyKey): void {
    void apply({ [key]: !draft[key] } as Partial<UniverseAutomationSettings>);
  }

  const resolvedUniverseSettings = $derived(resolveUniverseSettings(run));
  const universeSettingsChanged = $derived(universeSettingsChangedCount(resolvedUniverseSettings.values));
  const universeSettingsSummary = $derived(
    [
      resolvedUniverseSettings.historyDriftKnown
        ? historyDriftLabelFor(resolvedUniverseSettings.values.historyDrift)
        : 'History unknown on this older save',
      `Injuries ${String(resolvedUniverseSettings.values.injuryFrequency)}%`,
      `Offers ${String(resolvedUniverseSettings.values.incomingTradeOffers)}`,
    ].join(' · '),
  );
</script>

<DialogShell
  {open}
  {onOpenChange}
  size="fill"
  layout="sheet"
  grabHandle
  maxWidth="min(40rem, calc(100vw - 1rem))"
  width="min(40rem, calc(100vw - 1rem))"
  closeLabel="Close staff settings"
  contentClass="hs-theme hs-dialog hs-automation-dialog"
  overlayClass="hs-dialog-overlay"
  footerClass="automation-dialog-foot"
>
  {#snippet header()}
    <div class="automation-dialog-title-row">
      <span class="automation-dialog-icon" aria-hidden="true">
        <UserCog size={18} />
      </span>
      <div class="min-w-0">
        <p class="hs-kicker m-0">Front office · settings</p>
        <Dialog.Title>
          <span class="automation-dialog-title">Game settings</span>
        </Dialog.Title>
      </div>
    </div>
    <Dialog.Description class="automation-dialog-desc">
      Hand off the calls you don't want to make, tune the trade desk, and adjust display options for this device. Staff follow your roster,
      cap sheet, and front-office personality — sensible decisions, not perfect ones — and you can take any duty back anytime.
    </Dialog.Description>
  {/snippet}

  <div class="automation-dialog-body" data-scenario={run.header.scenarioId} style={themeVarsForScenario(run.header.scenarioId)}>
    {#if controller.error !== null}
      <Alert tone="danger" title="Staff settings could not be saved">
        {controller.error}
      </Alert>
    {/if}

    <section class="automation-section" aria-labelledby="automation-universe-heading">
      <div class="automation-section-head">
        <span class="automation-section-kicker inline-flex items-center hs-type-micro font-extrabold uppercase">
          <SlidersHorizontal size={14} aria-hidden="true" />
          Universe rules
        </span>
        <h3 id="automation-universe-heading" class="automation-section-title m-0 font-extrabold leading-none uppercase">
          League rules for this run
        </h3>
        <p class="automation-section-desc">
          Careers, health and trade offers for you and every CPU team. {universeSettingsChanged === 0
            ? 'This save runs on default rules.'
            : `${String(universeSettingsChanged)} setting${universeSettingsChanged === 1 ? '' : 's'} differ from the defaults.`}
        </p>
      </div>

      <div class="automation-row">
        <span class="automation-row-copy">
          <strong>Universe Settings</strong>
          <span>{universeSettingsSummary}</span>
        </span>
        <Button
          size="sm"
          tone="secondary"
          class="shrink-0"
          aria-label="Open Universe Settings: careers, health, and trade offer rules for this save"
          onclick={() => controller.setUniverseSettingsOpen(true)}
        >
          <SlidersHorizontal size={14} aria-hidden="true" /> Open
        </Button>
      </div>
    </section>

    <section class="automation-section" aria-labelledby="automation-season-heading">
      <div class="automation-section-head">
        <span class="automation-section-kicker inline-flex items-center hs-type-micro font-extrabold uppercase">
          <CalendarDays size={14} aria-hidden="true" />
          Season &amp; game day
        </span>
        <h3 id="automation-season-heading" class="automation-section-title m-0 font-extrabold leading-none uppercase">
          Let staff run the docket
        </h3>
        <p class="automation-section-desc">
          Draft night, lineup prep, and health load are each separate switches. Turn one on and keep the rest in your hands.
        </p>
      </div>

      <ul class="automation-list">
        {#each seasonRows as row (row.key)}
          <li class="automation-row">
            <span class="automation-row-copy">
              {#if row.key === 'autoHealth'}
                <strong class="automation-row-label">
                  <HeartPulse size={14} aria-hidden="true" />
                  {row.label}
                </strong>
              {:else if row.key === 'autoRotation'}
                <strong class="automation-row-label">
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  {row.label}
                </strong>
              {:else}
                <strong>{row.label}</strong>
              {/if}
              <span>{row.description}</span>
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={draft[row.key]}
              aria-label={`${row.label}: ${draft[row.key] ? 'on' : 'off'}`}
              disabled={controller.busy}
              onclick={() => toggle(row.key)}
            >
              {draft[row.key] ? 'On' : 'Off'}
            </TogglePill>
          </li>
        {/each}
      </ul>
    </section>

    <section class="automation-section" aria-labelledby="automation-offseason-heading">
      <div class="automation-section-head">
        <span class="automation-section-kicker inline-flex items-center hs-type-micro font-extrabold uppercase">
          <ClipboardList size={14} aria-hidden="true" />
          Offseason office
        </span>
        <h3 id="automation-offseason-heading" class="automation-section-title m-0 font-extrabold leading-none uppercase">
          Let staff run the desk
        </h3>
        <p class="automation-section-desc">
          Each duty is separate. Delegate free agency while keeping extensions, or hand them all over and let the offseason advance itself.
        </p>
      </div>

      <ul class="automation-list">
        {#each offseasonRows as row (row.key)}
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>{row.label}</strong>
              <span>
                {row.description}
              </span>
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={draft[row.key]}
              aria-label={`${row.label}: ${draft[row.key] ? 'on' : 'off'}`}
              disabled={controller.busy}
              onclick={() => toggle(row.key)}
            >
              {draft[row.key] ? 'On' : 'Off'}
            </TogglePill>
          </li>
        {/each}
      </ul>
    </section>

    <section class="automation-section" aria-labelledby="automation-trade-heading">
      <div class="automation-section-head">
        <span class="automation-section-kicker inline-flex items-center hs-type-micro font-extrabold uppercase">
          <Handshake size={14} aria-hidden="true" />
          Trade desk
        </span>
        <h3 id="automation-trade-heading" class="automation-section-title m-0 font-extrabold leading-none uppercase">Incoming offers</h3>
        <p class="automation-section-desc">Staff never accept trades. Offers they decline stay in the Trade Room log with a reason.</p>
      </div>

      <fieldset class="automation-list" disabled={controller.busy}>
        <legend class="sr-only">Incoming offer policy</legend>
        {#each offerPolicies as option (option.value)}
          <label class="automation-row cursor-pointer">
            <span class="automation-row-copy">
              <strong>{option.label}</strong>
              <span>{option.description}</span>
            </span>
            <input
              type="radio"
              name="incomingOffers"
              value={option.value}
              class="size-5 shrink-0 accent-[var(--hs-select)]"
              checked={draft.incomingOffers === option.value}
              onchange={() => void apply({ incomingOffers: option.value })}
            />
          </label>
        {/each}
      </fieldset>

      <ul class="automation-list">
        <li class="automation-row">
          <span class="automation-row-copy">
            <strong>Pause sim for live offers</strong>
            <span>
              On: a fresh rival offer pauses the current sim batch (and holds the offseason close) so you see it — you can always keep going
              without answering; unanswered offers lapse on their own. Off: sim batches keep rolling while offers sit in the inbox and their
              clocks tick.
            </span>
          </span>
          <TogglePill
            class="w-16 shrink-0 justify-center"
            active={draft.pauseOnLiveOffer}
            aria-label={`Pause sim for live offers: ${draft.pauseOnLiveOffer ? 'on' : 'off'}`}
            disabled={controller.busy}
            onclick={() => void apply({ pauseOnLiveOffer: !draft.pauseOnLiveOffer })}
          >
            {draft.pauseOnLiveOffer ? 'On' : 'Off'}
          </TogglePill>
        </li>
      </ul>
    </section>

    <section class="automation-section" aria-labelledby="automation-display-heading">
      <div class="automation-section-head">
        <span class="automation-section-kicker inline-flex items-center hs-type-micro font-extrabold uppercase">
          <Monitor size={14} aria-hidden="true" />
          Display
        </span>
        <h3 id="automation-display-heading" class="automation-section-title m-0 font-extrabold leading-none uppercase">This device</h3>
        <p class="automation-section-desc">Local presentation preferences. They stay on this device instead of the franchise save.</p>
      </div>

      <ul class="automation-list">
        <li class="automation-row">
          <span class="automation-row-copy">
            <strong>Lite mode</strong>
            <span>Reduces heavy visual effects for lower-end devices. Saved on this device.</span>
          </span>
          <TogglePill
            class="w-16 shrink-0 justify-center"
            active={liteActive}
            aria-label={`Lite mode: ${liteActive ? 'on' : 'off'}`}
            onclick={toggleLiteMode}
          >
            {liteActive ? 'On' : 'Off'}
          </TogglePill>
        </li>
      </ul>
    </section>
  </div>

  {#snippet footer()}
    <span class="automation-save-hint">Run settings save immediately; display stays local.</span>
    <Button size="sm" tone="secondary" disabled={controller.busy} onclick={() => onOpenChange(false)}>Done</Button>
  {/snippet}
</DialogShell>

<style>
  :global(.ui-dialog-sheet.hs-dialog.hs-automation-dialog) {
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
    background: radial-gradient(70% 45% at 0% 0%, color-mix(in oklab, var(--hs-rim, #007ac1) 16%, transparent), transparent 70%), #0b0f16;
    box-shadow:
      0 42px 110px -32px rgb(0 0 0 / 0.96),
      0 0 0 1px rgb(255 255 255 / 0.04);
  }

  .automation-dialog-title-row {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }

  .automation-dialog-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 2.15rem;
    height: 2.15rem;
    color: var(--hs-rim-text, var(--hs-select, #ffda46));
  }

  .automation-dialog-title {
    display: block;
    margin-top: 0.1rem;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.65rem;
    font-weight: 800;
    line-height: 0.95;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    color: var(--hs-ink, #f3f1eb);
  }

  :global(.automation-dialog-desc) {
    margin: 0.55rem 0 0;
    max-width: 60ch;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .automation-dialog-body {
    display: grid;
    gap: 0.8rem;
    margin-top: 0.85rem;
    min-width: 0;
  }

  .automation-section {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.65rem 0.1rem 0.1rem;
    border-top: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
  }

  .automation-section-head {
    display: grid;
    gap: 0.15rem;
  }

  .automation-section-kicker {
    gap: 0.35rem;
    color: var(--hs-rim-text, var(--hs-select, #ffda46));
    letter-spacing: 0.08em;
  }

  .automation-section-title {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.35rem;
    color: var(--hs-ink, #f3f1eb);
  }

  .automation-section-desc {
    margin: 0.15rem 0 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  .automation-list {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .automation-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.85rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.1));
    border-radius: 0.4rem;
    background: rgb(255 255 255 / 0.025);
  }

  .automation-row-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }

  .automation-row-copy strong {
    color: var(--hs-ink, #f3f1eb);
    font-size: var(--hs-text-body);
    font-weight: 700;
    line-height: 1.25;
  }

  .automation-row-copy strong.automation-row-label {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .automation-row-copy span {
    color: var(--hs-muted, #a8b0be);
    font-size: var(--hs-text-ui);
    line-height: 1.42;
  }

  :global(.ui-dialog-footer.automation-dialog-foot) {
    justify-content: space-between;
  }

  .automation-save-hint {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.7rem;
  }
</style>
