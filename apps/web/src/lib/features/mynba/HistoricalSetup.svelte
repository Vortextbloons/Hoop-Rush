<script lang="ts">
  import { onMount } from 'svelte';
  import { ArrowRight, ShieldCheck } from '@lucide/svelte';
  import DraftActionBar from '#lib/components/basketball/draft/DraftActionBar.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import ScenarioShelf from '#lib/components/screens/ScenarioShelf.svelte';
  import type { MyNbaHistoricalScenario, MyNbaSetupComponentProps } from './my-nba-types.js';

  let { controller, onstart, onteamchange }: MyNbaSetupComponentProps = $props();

  let scenarios = $state<readonly MyNbaHistoricalScenario[]>([]);
  let loading = $state(true);
  let loadError = $state<string | null>(null);
  let selectedId = $state<string | null>(null);

  const selected = $derived(scenarios.find((s) => s.scenarioId === selectedId) ?? null);

  function reportTeam(scenario: MyNbaHistoricalScenario | null): void {
    onteamchange?.(
      scenario === null
        ? null
        : {
            teamId: scenario.teamId,
            name: scenario.teamName,
            seasonKey: scenario.seasonKey,
          },
    );
  }

  async function load(): Promise<void> {
    loading = true;
    loadError = null;
    try {
      scenarios = await controller.listHistoricalScenarios();
      selectedId ??= scenarios[0]?.scenarioId ?? null;
      if (selectedId !== null && !scenarios.some((s) => s.scenarioId === selectedId)) {
        selectedId = scenarios[0]?.scenarioId ?? null;
      }
    } catch (cause) {
      loadError = cause instanceof Error ? cause.message : String(cause);
      scenarios = [];
    } finally {
      loading = false;
    }
    reportTeam(scenarios.find((entry) => entry.scenarioId === selectedId) ?? null);
  }

  onMount(() => {
    void load();
  });

  function select(scenarioId: string): void {
    selectedId = scenarioId;
    reportTeam(scenarios.find((entry) => entry.scenarioId === scenarioId) ?? null);
  }

  function start(): void {
    if (selected === null || controller.busy) return;
    onstart({ kind: 'historical', scenarioId: selected.scenarioId });
  }
</script>

<div class="grid gap-4">
  <p class="hs-body m-0 max-w-[62ch]">
    One real season, graded against what actually happened. Same team, same year — different ending.
    Pick the season you want to rewrite, then coach it through the shared Franchise Universe season.
  </p>

  {#if loading}
    <LoadingState variant="skeleton" lines={4} title="Loading historical seasons" />
  {:else if scenarios.length === 0 || loadError !== null}
    <EmptyState
      kind="error"
      title="No historical seasons available"
      message={loadError ?? 'The historical catalog could not be loaded. Try again in a moment.'}
      retry={() => void load()}
      retryLabel="Reload seasons"
    />
  {:else}
    <ScenarioShelf
      items={scenarios}
      selectedId={selected?.scenarioId ?? scenarios[0]!.scenarioId}
      getId={(view) => view.scenarioId}
      onSelect={select}
      featuredLabel={selected === null
        ? 'Featured historical season'
        : `Featured historical season: ${selected.seasonKey} ${selected.teamName}`}
      featuredGhost={selected === null ? '' : selected.seasonKey.slice(0, 4)}
      stripTitle={`Select Season · ${scenarios.length} Open`}
      stripHint="Tap a season or swipe the strip"
      stripLabel="Choose a historical season"
      headingId="hist-strip-heading"
    >
      {#snippet featured()}
        {@const view = selected ?? scenarios[0]!}
        <div class="hist-featured">
          <div class="grid min-w-0 content-center gap-3.5">
            <div class="flex flex-wrap items-center gap-1.5">
              <Badge tone="accent">Historical challenge</Badge>
              <span class="font-mono hs-type-label font-bold tracking-[0.08em] text-white/70">
                {view.seasonKey}
              </span>
            </div>

            <h3 class="hist-team-name m-0 font-extrabold uppercase">
              {view.teamName}
            </h3>
            <p class="hist-directive font-extrabold uppercase">
              {view.title}
            </p>
            <p class="hist-premise">
              {view.premise}
            </p>

            <div>
              {#snippet startIcon()}
                <ArrowRight size={16} aria-hidden="true" />
              {/snippet}
              <DraftActionBar
                align="start"
                primary={{
                  label: 'Start historical season',
                  icon: startIcon,
                  loading: controller.busy,
                  disabled: controller.busy,
                  onclick: start,
                }}
              />
            </div>
          </div>

          <div class="hist-art" aria-hidden="true">
            <div class="hist-art-logo">
              <TeamLogo franchiseId={view.teamId} seasonKey={view.seasonKey} size="hero" eager />
            </div>
            <div class="hist-art-tag">
              <strong>{view.teamName}</strong>
              <span>{view.seasonKey}</span>
            </div>
          </div>
        </div>
      {/snippet}

      {#snippet card(view, isSelected)}
        <div class="hist-card" data-selected={isSelected ? 'true' : undefined}>
          <div class="hist-card-art" aria-hidden="true">
            <span class="hist-card-logo">
              <TeamLogo franchiseId={view.teamId} seasonKey={view.seasonKey} size="sm" />
            </span>
          </div>
          <div class="hist-card-meta">
            <span>{view.seasonKey}</span>
            <strong>{view.teamName}</strong>
          </div>
        </div>
      {/snippet}

      <p class="hist-footnote">
        <ShieldCheck size={14} aria-hidden="true" />
        Graded after one season against the real outcome, through the shared Franchise Universe season
        engine.
      </p>
    </ScenarioShelf>
  {/if}
</div>

<style>
  .hist-featured {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 1.25rem;
    padding: clamp(1.15rem, 3vw, 2.35rem);
  }

  @media (min-width: 860px) {
    .hist-featured {
      grid-template-columns: minmax(0, 1.15fr) minmax(16rem, 0.85fr);
      align-items: center;
      min-height: 19rem;
      padding-bottom: 1.8rem;
    }
  }

  .hist-team-name {
    font-family: var(--font-display, inherit);
    font-size: clamp(2.2rem, 5.5vw, 3.8rem);
    line-height: 0.9;
    color: #e8f532;
    text-shadow: 0 4px 24px rgb(0 0 0 / 0.45);
  }

  .hist-directive {
    margin: -0.25rem 0 0;
    font-family: var(--font-display, inherit);
    font-size: clamp(1.15rem, 2.4vw, 1.6rem);
    line-height: 1.05;
    color: #fff;
  }

  .hist-premise {
    margin: 0;
    max-width: 34rem;
    font-size: 0.9rem;
    line-height: 1.55;
    color: rgb(255 255 255 / 0.85);
  }

  .hist-art {
    position: relative;
    display: flex;
    min-height: 13rem;
    align-items: center;
    justify-content: center;
  }

  @media (min-width: 860px) {
    .hist-art {
      min-height: 17rem;
      margin-bottom: -1.8rem;
    }
  }

  .hist-art-logo {
    opacity: 0.95;
    filter: drop-shadow(0 10px 28px rgb(0 0 0 / 0.65));
  }

  .hist-art-tag {
    position: absolute;
    bottom: 0.625rem;
    left: 50%;
    display: grid;
    justify-items: center;
    border: 1px solid rgb(255 255 255 / 0.2);
    border-radius: 0.2rem;
    background: rgb(11 13 18 / 0.86);
    padding: 0.375rem 0.75rem;
    white-space: nowrap;
    transform: translateX(-50%);
    backdrop-filter: blur(8px);
  }

  .hist-art-tag strong {
    font-family: var(--font-display, inherit);
    font-size: 1rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    color: #fff;
  }

  .hist-art-tag span {
    font-family: var(--font-mono, monospace);
    font-size: 0.6875rem;
    font-weight: 700;
    color: #d4f536;
  }

  .hist-card {
    position: relative;
    overflow: hidden;
    background: radial-gradient(85% 95% at 50% 100%, #232433 0%, #10121a 88%);
  }

  .hist-card-art {
    position: relative;
    display: flex;
    height: 6.2rem;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }

  .hist-card-meta {
    display: grid;
    gap: 0.125rem;
    background: #0d0e13;
    padding: 0.375rem 0.625rem;
  }

  .hist-card-meta span {
    font-family: var(--font-mono, monospace);
    font-size: 0.6875rem;
    font-weight: 700;
    color: var(--hs-muted, #9ca3b0);
  }

  .hist-card-meta strong {
    overflow: hidden;
    font-family: var(--font-display, inherit);
    font-size: 0.94rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #fff;
  }

  .hist-footnote {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    margin: 0;
    padding-top: 0.75rem;
    border-top: 1px solid var(--hs-line, rgb(255 255 255 / 0.12));
    font-size: 0.74rem;
    line-height: 1.45;
    color: var(--hs-muted, #9ca3b0);
  }
</style>
