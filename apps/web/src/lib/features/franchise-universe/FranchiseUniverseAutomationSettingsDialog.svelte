<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { Dialog } from 'bits-ui';
  import type { UniverseAutomationSettings, UniverseState } from '@hoop-rush/data-contracts';
  import {
    UNIVERSE_AUTOMATION_PRESETS,
    UNIVERSE_DEFAULT_AUTOMATION_SETTINGS,
    universeAutomationPresetIdOf,
  } from '@hoop-rush/data-contracts';
  import { resolveUniverseSettings, universeAutomationSettingsOf } from '@hoop-rush/engine';
  import { historyDriftLabelFor, universeSettingsChangedCount } from './entry/universe-entry-model.js';
  import { ChevronDown, HeartPulse, SlidersHorizontal, UserCog } from '@lucide/svelte';
  import { LITE_TOGGLE_EVENT, isLiteMode, setLiteModePreference } from '#lib/device-capabilities.js';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import TogglePill from '#lib/components/ui/TogglePill.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { useUniverseController } from './universe-context.js';
  import { UNIVERSE_PAUSE_CONDITION_META, UNIVERSE_PAUSE_PRESETS } from './universe-pause-conditions.js';
  import { themeVarsForScenario } from './universe-presentation.js';

  let { run, open, onOpenChange }: { run: UniverseState; open: boolean; onOpenChange: (open: boolean) => void } = $props();

  const controller = useUniverseController();

  type OffseasonKey =
    'offseasonOptions' | 'offseasonExtensions' | 'offseasonFreeAgency' | 'autoCompleteOffseason' | 'autoProgression' | 'autoNextSeason';

  type SeasonKey =
    | 'autoDraft'
    | 'autoWorkouts'
    | 'autoUdfaSignings'
    | 'autoSummerLeagueInvites'
    | 'autoRotation'
    | 'autoDevelopmentFocus'
    | 'autoCoachingPlan'
    | 'autoHealth';
  type DutyKey = OffseasonKey | SeasonKey;

  const seasonRows: readonly { readonly key: SeasonKey; readonly label: string; readonly description: string }[] = [
    {
      key: 'autoDraft',
      label: 'Rookie draft',
      description:
        'Staff reveals the lottery and runs the draft, including your picks — upside when rebuilding, ready-now talent when contending — then opens the offseason and signs undrafted free agents into open spots.',
    },
    {
      key: 'autoWorkouts',
      label: 'Draft workouts',
      description: 'Staff spends your remaining workouts on the top prospects on your board before the draft.',
    },
    {
      key: 'autoUdfaSignings',
      label: 'Undrafted signings',
      description:
        'Staff signs undrafted free agents into your open roster spots after the draft. Works on its own if you draft yourself; the rookie-draft switch includes it.',
    },
    {
      key: 'autoSummerLeagueInvites',
      label: 'Summer league invites',
      description:
        'Staff invites your drafted rookies, then your signed UDFAs and the best names left on your board, to summer league until the roster fills.',
    },
    {
      key: 'autoRotation',
      label: 'Rotation & game plan',
      description:
        'Staff keeps your starters, minutes, and the system your coach can actually run in sync with your roster, trimming gassed regulars when the schedule demands. Your development focus stays yours.',
    },
    {
      key: 'autoDevelopmentFocus',
      label: 'Development focus',
      description:
        'Staff keeps the extra reps on your highest-upside young regular (23 and under with real ceiling left) and moves them on as he graduates.',
    },
    {
      key: 'autoCoachingPlan',
      label: 'Practice plan',
      description:
        'Staff aims the training focus at your young core’s weakest skill family and picks the offseason program from your roster’s health and age. Development player and practice intensity stay separate.',
    },
    {
      key: 'autoHealth',
      label: 'Health & rest',
      description:
        'Staff lightens training when the rotation runs tired and rests high-load regulars ahead of busy stretches — never the twelfth man, never uncovering a position.',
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
      description:
        'Staff handles extension decisions for eligible players on your roster — without locking money into fading end-of-bench veterans.',
    },
    {
      key: 'offseasonFreeAgency',
      label: 'Free agency',
      description: 'Staff bids on the free agents your roster actually needs, timed to your window, within your cap sheet.',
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
      description:
        'Staff keeps packages that upgrade a roster hole — injury cover included — at workable value, and won’t swap young upside for a veteran filler.',
    },
    { value: 'decline-all', label: 'Decline all offers', description: 'The inbox stays clear; every rival pitch is logged as declined.' },
    {
      value: 'auto-accept',
      label: 'Auto-accept clear bargains',
      description: 'Staff execute packages that beat your value bar; everything else waits for you.',
    },
  ];

  const aggressivenessOptions: readonly {
    readonly value: UniverseAutomationSettings['aggressiveness'];
    readonly label: string;
    readonly description: string;
  }[] = [
    {
      value: 'conservative',
      label: 'Careful',
      description: 'Rests only the truly gassed, holds need-filler bars high, bids on fit over upside.',
    },
    { value: 'balanced', label: 'Balanced', description: 'The standard staff read. Sensible defaults everywhere.' },
    { value: 'aggressive', label: 'Bold', description: 'Rests earlier, keeps marginal need-fillers, hunts value and upside.' },
  ];

  const autoAcceptRatioOptions: readonly { readonly value: number; readonly label: string }[] = [
    { value: 0, label: 'Even value' },
    { value: 0.1, label: '+10% cushion' },
    { value: 0.25, label: '+25% cushion' },
  ];

  function toggleCheckpoint(phase: UniverseAutomationSettings['checkpointPhases'][number]): void {
    const current = draft.checkpointPhases;
    void apply({ checkpointPhases: current.includes(phase) ? current.filter((entry) => entry !== phase) : [...current, phase] });
  }

  let draft = $state<UniverseAutomationSettings>(untrack(() => universeAutomationSettingsOf(run)));
  const activePresetId = $derived(universeAutomationPresetIdOf(draft));
  let showAdvanced = $state(untrack(() => universeAutomationPresetIdOf(universeAutomationSettingsOf(run))) === 'custom');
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

    <section class="automation-section" aria-labelledby="automation-presets-heading">
      <SectionHeading
        level={3}
        size="sm"
        eyebrow="Staff presets"
        eyebrowTone="muted"
        title="Pick a policy, then tune it"
        headingId="automation-presets-heading"
        description="A preset sets every staff duty at once. Prefer one dial different? Open Advanced below and change it — your mix then reads back as Custom."
        class="automation-section-head"
      />

      <fieldset class="automation-list" disabled={controller.busy}>
        <legend class="sr-only">Staff preset</legend>
        {#each UNIVERSE_AUTOMATION_PRESETS as preset (preset.id)}
          <label class="automation-row cursor-pointer">
            <span class="automation-row-copy">
              <strong>{preset.label}</strong>
              <span>{preset.description}</span>
            </span>
            <input
              type="radio"
              name="staffPreset"
              value={preset.id}
              class="size-5 shrink-0 accent-[var(--hs-select)]"
              checked={activePresetId === preset.id}
              onchange={() => void apply({ ...preset.settings })}
            />
          </label>
        {/each}
      </fieldset>
      {#if activePresetId === 'custom'}
        <p class="automation-section-desc">Custom mix — the individual duties below are yours.</p>
      {/if}
    </section>

    <section class="automation-section" aria-labelledby="automation-universe-heading">
      <SectionHeading
        level={3}
        size="sm"
        eyebrow="Universe rules"
        eyebrowTone="muted"
        title="League rules for this run"
        headingId="automation-universe-heading"
        description={`Careers, health and trade offers for you and every CPU team. ${universeSettingsChanged === 0 ? 'This save runs on default rules.' : `${String(universeSettingsChanged)} setting${universeSettingsChanged === 1 ? '' : 's'} differ from the defaults.`}`}
        class="automation-section-head"
      />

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

    <div class="automation-row">
      <span class="automation-row-copy">
        <strong>Advanced — individual duties</strong>
        <span>Every staff switch, policy, and guardrail, one by one. Presets above set these same dials.</span>
      </span>
      <Button
        size="sm"
        tone="secondary"
        class="shrink-0"
        aria-expanded={showAdvanced}
        aria-label="Toggle advanced individual staff settings"
        onclick={() => (showAdvanced = !showAdvanced)}
      >
        {showAdvanced ? 'Hide' : 'Show'}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
    </div>

    {#if showAdvanced}
      <section class="automation-section" aria-labelledby="automation-season-heading">
        <SectionHeading
          level={3}
          size="sm"
          eyebrow="Season & game day"
          eyebrowTone="muted"
          title="Let staff run the docket"
          headingId="automation-season-heading"
          description="Draft night, lineup prep, and health load are each separate switches. Turn one on and keep the rest in your hands."
          class="automation-section-head"
        />

        <fieldset class="automation-list" disabled={controller.busy}>
          <legend class="sr-only">Staff aggressiveness</legend>
          {#each aggressivenessOptions as option (option.value)}
            <label class="automation-row cursor-pointer">
              <span class="automation-row-copy">
                <strong>{option.label} staff</strong>
                <span>{option.description}</span>
              </span>
              <input
                type="radio"
                name="aggressiveness"
                value={option.value}
                class="size-5 shrink-0 accent-[var(--hs-select)]"
                checked={draft.aggressiveness === option.value}
                onchange={() => void apply({ aggressiveness: option.value })}
              />
            </label>
          {/each}
        </fieldset>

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
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>Playoff star protection</strong>
              <span
                >Health staff never rest 82+ OVR regulars in the playoffs. Fatigue still trims their minutes when rotation staff runs the
                plan.</span
              >
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={draft.playoffStarProtection}
              aria-label={`Playoff star protection: ${draft.playoffStarProtection ? 'on' : 'off'}`}
              disabled={controller.busy}
              onclick={() => void apply({ playoffStarProtection: !draft.playoffStarProtection })}
            >
              {draft.playoffStarProtection ? 'On' : 'Off'}
            </TogglePill>
          </li>
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>Respect role promises</strong>
              <span>
                When rotation staff runs the plan, promised minutes stay whole for players on a role promise. Medical return limits and
                fatigue caps still win.
              </span>
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={draft.respectRolePromises}
              aria-label={`Respect role promises: ${draft.respectRolePromises ? 'on' : 'off'}`}
              disabled={controller.busy}
              onclick={() => void apply({ respectRolePromises: !draft.respectRolePromises })}
            >
              {draft.respectRolePromises ? 'On' : 'Off'}
            </TogglePill>
          </li>
        </ul>
      </section>

      <section class="automation-section" aria-labelledby="automation-offseason-heading">
        <SectionHeading
          level={3}
          size="sm"
          eyebrow="Offseason office"
          eyebrowTone="muted"
          title="Let staff run the desk"
          headingId="automation-offseason-heading"
          description="Each duty is separate. Delegate free agency while keeping extensions, or hand them all over and let the offseason advance itself."
          class="automation-section-head"
        />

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
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>Hold at the draft</strong>
              <span>Delegated staff stops before draft night — even with the rookie draft switched on, the picks stay yours.</span>
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={draft.checkpointPhases.includes('lottery-and-draft')}
              aria-label={`Hold at the draft: ${draft.checkpointPhases.includes('lottery-and-draft') ? 'on' : 'off'}`}
              disabled={controller.busy}
              onclick={() => toggleCheckpoint('lottery-and-draft')}
            >
              {draft.checkpointPhases.includes('lottery-and-draft') ? 'On' : 'Off'}
            </TogglePill>
          </li>
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>Hold before progression</strong>
              <span>Delegated staff stops before player growth and retirements run, so you see the year-end picture first.</span>
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={draft.checkpointPhases.includes('progression-and-retirements')}
              aria-label={`Hold before progression: ${draft.checkpointPhases.includes('progression-and-retirements') ? 'on' : 'off'}`}
              disabled={controller.busy}
              onclick={() => toggleCheckpoint('progression-and-retirements')}
            >
              {draft.checkpointPhases.includes('progression-and-retirements') ? 'On' : 'Off'}
            </TogglePill>
          </li>
        </ul>
      </section>

      <section class="automation-section" aria-labelledby="automation-trade-heading">
        <SectionHeading
          level={3}
          size="sm"
          eyebrow="Trade desk"
          eyebrowTone="muted"
          title="Incoming offers"
          headingId="automation-trade-heading"
          description="Staff filter — or, on the auto-accept policy, execute — incoming offers. Everything staff touch stays in the Trade Room log with a reason."
          class="automation-section-head"
        />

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

        {#if draft.incomingOffers === 'auto-accept'}
          <div class="automation-row">
            <span class="automation-row-copy">
              <strong>Auto-accept bar</strong>
              <span>Only packages returning at least this much more value than they send get executed sight-unseen.</span>
            </span>
            <span class="flex shrink-0 flex-wrap gap-1.5">
              {#each autoAcceptRatioOptions as option (option.value)}
                <TogglePill
                  active={draft.autoAcceptMinRatio === option.value}
                  aria-label={`Auto-accept bar: ${option.label}`}
                  disabled={controller.busy}
                  onclick={() => void apply({ autoAcceptMinRatio: option.value })}
                >
                  {option.label}
                </TogglePill>
              {/each}
            </span>
          </div>
        {/if}

        <ul class="automation-list">
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>Protect first-round picks</strong>
              <span>Staff never auto-decline or auto-accept a package involving a first-round pick. Those always wait for you.</span>
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={draft.protectFirstRoundPicks}
              aria-label={`Protect first-round picks: ${draft.protectFirstRoundPicks ? 'on' : 'off'}`}
              disabled={controller.busy}
              onclick={() => void apply({ protectFirstRoundPicks: !draft.protectFirstRoundPicks })}
            >
              {draft.protectFirstRoundPicks ? 'On' : 'Off'}
            </TogglePill>
          </li>
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>Protect franchise players</strong>
              <span>Staff never auto-accept or auto-decline a package that ships an 85+ OVR player. Those always wait for you.</span>
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={draft.protectStarPlayers}
              aria-label={`Protect franchise players: ${draft.protectStarPlayers ? 'on' : 'off'}`}
              disabled={controller.busy}
              onclick={() => void apply({ protectStarPlayers: !draft.protectStarPlayers })}
            >
              {draft.protectStarPlayers ? 'On' : 'Off'}
            </TogglePill>
          </li>
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>Pause sim for live offers</strong>
              <span>
                On: a fresh rival offer pauses the current sim batch (and holds the offseason close) so you see it — you can always keep
                going without answering; unanswered offers lapse on their own. Off: sim batches keep rolling while offers sit in the inbox
                and their clocks tick.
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
    {/if}

    <section class="automation-section" aria-labelledby="automation-pauses-heading">
      <SectionHeading
        level={3}
        size="sm"
        eyebrow="Simulation"
        eyebrowTone="muted"
        title="Pause while simming"
        headingId="automation-pauses-heading"
        description="Stop a sim batch the moment something that matters happens — injuries, demands, promises slipping, a rival deal, your playoff picture flipping. Saved on this device. The live-offer pause above still governs the inbox short-circuit inside a chunk."
        class="automation-section-head"
      />

      <ul class="automation-list">
        {#each UNIVERSE_PAUSE_PRESETS as preset (preset.id)}
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>{preset.label}</strong>
              <span>{preset.description}</span>
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={controller.pauseSettings.preset === preset.id}
              aria-label={`${preset.label} pause preset`}
              onclick={() => controller.setPausePreset(preset.id)}
            >
              {controller.pauseSettings.preset === preset.id ? 'Active' : 'Use'}
            </TogglePill>
          </li>
        {/each}
        {#each UNIVERSE_PAUSE_CONDITION_META as condition (condition.id)}
          <li class="automation-row">
            <span class="automation-row-copy">
              <strong>{condition.label}</strong>
              <span>{condition.description}</span>
            </span>
            <TogglePill
              class="w-16 shrink-0 justify-center"
              active={controller.pauseSettings.conditions[condition.id]}
              aria-label={`${condition.label}: ${controller.pauseSettings.conditions[condition.id] ? 'on' : 'off'}`}
              onclick={() => controller.setPauseCondition(condition.id, !controller.pauseSettings.conditions[condition.id])}
            >
              {controller.pauseSettings.conditions[condition.id] ? 'On' : 'Off'}
            </TogglePill>
          </li>
        {/each}
      </ul>
    </section>

    <section class="automation-section" aria-labelledby="automation-display-heading">
      <SectionHeading
        level={3}
        size="sm"
        eyebrow="Display"
        eyebrowTone="muted"
        title="This device"
        headingId="automation-display-heading"
        description="Local presentation preferences. They stay on this device instead of the franchise save."
        class="automation-section-head"
      />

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
        <li class="automation-row">
          <span class="automation-row-copy">
            <strong>Sim style</strong>
            <span>Stepped records each game for the replay; quick sims batches without stopping. Saved on this device.</span>
          </span>
          <span class="flex shrink-0 flex-wrap gap-1.5">
            <TogglePill
              active={controller.simPreference === 'stepped'}
              aria-label="Sim style: stepped, record games for replay"
              aria-pressed={controller.simPreference === 'stepped'}
              onclick={() => controller.setSimPreference('stepped')}
            >
              Stepped
            </TogglePill>
            <TogglePill
              active={controller.simPreference === 'quick'}
              aria-label="Sim style: quick sim batches"
              aria-pressed={controller.simPreference === 'quick'}
              onclick={() => controller.setSimPreference('quick')}
            >
              Quick
            </TogglePill>
          </span>
        </li>
      </ul>
    </section>
  </div>

  {#snippet footer()}
    <span class="automation-save-hint">Run settings save immediately; display stays local.</span>
    <span class="flex shrink-0 flex-wrap gap-2">
      <Button
        size="sm"
        tone="ghost"
        disabled={controller.busy || activePresetId === 'manual'}
        aria-label="Reset all staff duties to manual defaults"
        onclick={() => void apply({ ...UNIVERSE_DEFAULT_AUTOMATION_SETTINGS })}
      >
        Reset staff defaults
      </Button>
      <Button size="sm" tone="secondary" disabled={controller.busy} onclick={() => onOpenChange(false)}>Done</Button>
    </span>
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
    background: radial-gradient(70% 45% at 0% 0%, color-mix(in oklab, var(--hs-rim) 16%, transparent), transparent 70%), #0b0f16;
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
    color: var(--hs-rim-text, var(--hs-select));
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
    color: var(--hs-ink);
  }

  :global(.automation-dialog-desc) {
    margin: 0.55rem 0 0;
    max-width: 60ch;
    color: var(--hs-muted);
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
    border-top: 1px solid var(--hs-line-soft);
  }

  .automation-section-head {
    display: grid;
    gap: 0.15rem;
  }

  /* Section heads are shared SectionHeading; desc kept for the Advanced summary note. */
  .automation-section-desc {
    margin: 0.15rem 0 0;
    color: var(--hs-muted);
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
    color: var(--hs-ink);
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
    color: var(--hs-muted);
    font-size: var(--hs-text-ui);
    line-height: 1.42;
  }

  :global(.ui-dialog-footer.automation-dialog-foot) {
    justify-content: space-between;
  }

  .automation-save-hint {
    color: var(--hs-muted);
    font-size: 0.7rem;
  }
</style>
