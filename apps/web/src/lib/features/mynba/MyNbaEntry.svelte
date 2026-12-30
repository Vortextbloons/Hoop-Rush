<script lang="ts">
  import { onMount } from 'svelte';
  import { ArrowRight } from '@lucide/svelte';
  import type { MyNbaSetup } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import TabPanelHost from '#lib/components/ui/TabPanelHost.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import HotSeatEntry from '../hot-seat/HotSeatEntry.svelte';
  import { scenarioMetaOf } from '../hot-seat/hot-seat-presentation.js';
  import FantasyDraftSetup from './FantasyDraftSetup.svelte';
  import HistoricalSetup from './HistoricalSetup.svelte';
  import MyNbaSaveList from './MyNbaSaveList.svelte';
  import type { HotSeatController } from '../hot-seat/hot-seat-controller.svelte.js';
  import {
    MYNBA_KIND_BLURBS,
    MYNBA_KIND_LABELS,
    resolveSaveName,
    validateMyNbaSetup,
  } from './my-nba-setup.js';
  import type { MyNbaKind, MyNbaStartingSeason } from './my-nba-types.js';

  let {
    controller,
    initialVariant = null,
  }: {
    controller: HotSeatController;
    initialVariant?: MyNbaKind | null;
  } = $props();

  let variant = $state<MyNbaKind>(initialVariant ?? 'franchise');
  let saveName = $state('');
  let startError = $state<string | null>(null);

  // Franchise picker state (season/team from listStartingSeasons).
  let seasons = $state<readonly MyNbaStartingSeason[]>([]);
  let seasonsLoading = $state(true);
  let seasonsError = $state<string | null>(null);
  let seasonKey = $state('');
  let userTeamId = $state('');

  const teams = $derived(seasons.find((season) => season.seasonKey === seasonKey)?.teams ?? []);
  const selectedTeamName = $derived(
    teams.find((team) => team.teamId === userTeamId)?.name ?? undefined,
  );
  const canStartFranchise = $derived(
    seasonKey.length > 0 && userTeamId.length > 0 && !controller.busy,
  );
  const variantOptions = [
    { value: 'franchise' as const, label: MYNBA_KIND_LABELS.franchise },
    { value: 'hot-seat' as const, label: MYNBA_KIND_LABELS['hot-seat'] },
    { value: 'historical' as const, label: MYNBA_KIND_LABELS.historical },
    { value: 'fantasy-draft' as const, label: MYNBA_KIND_LABELS['fantasy-draft'] },
  ];

  async function loadSeasons(): Promise<void> {
    seasonsLoading = true;
    seasonsError = null;
    try {
      seasons = await controller.listStartingSeasons();
      if (seasonKey.length === 0) {
        seasonKey = seasons[0]?.seasonKey ?? '';
        userTeamId = seasons[0]?.teams[0]?.teamId ?? '';
      }
    } catch (cause) {
      seasonsError = cause instanceof Error ? cause.message : String(cause);
    } finally {
      seasonsLoading = false;
    }
  }

  onMount(() => {
    void loadSeasons();
    // listSlots never throws (reports through controller.error/slots).
    void controller.listSlots();
  });

  async function handleStart(
    rawSetup: unknown,
    nameOverride?: string,
    teamNameHint?: string,
  ): Promise<void> {
    startError = null;
    if (controller.busy) return;
    const validated = validateMyNbaSetup(rawSetup);
    if (!validated.ok) {
      startError = `Finish the setup above before starting — ${validated.message}`;
      return;
    }
    const setup = validated.setup;
    const name = resolveSaveName(nameOverride ?? saveName, setup, teamNameHint);
    try {
      const ok = await controller.startMyNba(setup, name);
      if (!ok) {
        startError =
          controller.error ?? 'That run could not be created. Your existing saves are unchanged.';
      }
    } catch (cause) {
      startError = cause instanceof Error ? cause.message : String(cause);
    }
  }

  function startFromSetupComponent(setup: MyNbaSetup, name?: string): void {
    void handleStart(setup, name);
  }

  function onSeasonChange(next: string): void {
    seasonKey = next;
    userTeamId = seasons.find((season) => season.seasonKey === next)?.teams[0]?.teamId ?? '';
  }
</script>

<div class="grid min-w-0 gap-6" data-mynba-entry>
  <header class="grid gap-1.5 pt-1">
    <p class="hs-label m-0">MyNBA · Franchise universe</p>
    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h1 class="hs-title text-[clamp(2rem,3.4vw,2.75rem)] leading-none text-[var(--hs-ink)]">
        MyNBA
      </h1>
      <span
        class="inline-flex items-center rounded-[0.25rem] border border-[var(--hs-line-strong)] bg-[rgb(243_241_235/0.06)] px-2.5 py-0.5 text-[0.75rem] font-semibold text-[var(--hs-muted)]"
      >
        Every run gets its own slot
      </span>
    </div>
    <p class="hs-body m-0 max-w-[62ch]">
      Four ways to run a franchise. Start fresh in any era, or jump back into a saved career — new
      runs never overwrite an existing save.
    </p>
  </header>

  {#if controller.error !== null}
    <Alert tone="danger" title="Something went wrong">
      {controller.error}
    </Alert>
  {/if}
  {#if startError !== null}
    <Alert tone="danger" title="Could not start that run">{startError}</Alert>
  {/if}

  <Panel padding="md" aria-label="Save name">
    <TextField
      label="Save name"
      bind:value={saveName}
      placeholder="e.g. Thunder rebuild"
      hint="Leave blank and we'll name it from your setup. New runs always create a new slot."
      maxlength={48}
      disabled={controller.busy}
    />
  </Panel>

  <TabPanelHost
    label="MyNBA variant"
    value={variant}
    options={variantOptions}
    onchange={(next) => (variant = next)}
    variant="pill"
    idPrefix="mynba-variant"
    reveal={false}
  >
    <div class="grid gap-4">
      <p class="hs-body m-0 max-w-[62ch]">{MYNBA_KIND_BLURBS[variant]}</p>

      {#if variant === 'franchise'}
        {#if seasonsLoading}
          <LoadingState variant="skeleton" lines={3} title="Loading seasons" />
        {:else if seasonsError !== null || seasons.length === 0}
          <EmptyState
            kind="error"
            title="Seasons could not be loaded"
            message={seasonsError ?? 'No starting seasons are available yet.'}
            retry={() => void loadSeasons()}
            retryLabel="Reload seasons"
            surface="none"
          />
        {:else}
          <div class="grid gap-3 sm:grid-cols-2">
            <Select
              label="Season"
              value={seasonKey}
              disabled={controller.busy}
              onchange={(event) => onSeasonChange(event.currentTarget.value)}
            >
              {#each seasons as season (season.seasonKey)}
                <option value={season.seasonKey}>{season.seasonKey}</option>
              {/each}
            </Select>
            <Select label="Your team" bind:value={userTeamId} disabled={controller.busy}>
              {#each teams as team (team.teamId)}
                <option value={team.teamId}>{team.name}</option>
              {/each}
            </Select>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <Button
              tone="primary"
              loading={controller.busy}
              disabled={!canStartFranchise}
              onclick={() =>
                seasonKey.length > 0 &&
                userTeamId.length > 0 &&
                void handleStart(
                  { kind: 'franchise', seasonKey, userTeamId },
                  undefined,
                  selectedTeamName,
                )}
            >
              Start franchise
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
            {#if selectedTeamName !== undefined && seasonKey.length > 0}
              <span class="hs-body">
                {selectedTeamName} · {seasonKey} · ungraded, your clock
              </span>
            {/if}
          </div>
        {/if}
      {:else if variant === 'hot-seat'}
        <HotSeatEntry
          activeRun={null}
          selectedId={controller.selectedScenarioId}
          records={controller.records}
          busy={controller.busy}
          onSelect={(id) => controller.selectScenario(id)}
          onStart={(id) =>
            void handleStart(
              { kind: 'hot-seat', scenarioId: id },
              undefined,
              scenarioMetaOf(id).teamName,
            )}
          onResume={() => {}}
          onOpenFrozenReport={() => {}}
        />
      {:else if variant === 'historical'}
        <HistoricalSetup {controller} onstart={startFromSetupComponent} />
      {:else}
        <FantasyDraftSetup {controller} onstart={startFromSetupComponent} />
      {/if}
    </div>
  </TabPanelHost>

  <MyNbaSaveList {controller} />
</div>
