<script lang="ts">
  import { onMount } from 'svelte';
  import { resolve } from '$app/paths';
  import { goto } from '$app/navigation';
  import { staticAsset } from '#lib/asset-url.ts';
  import { resolveDynamicPath } from '#lib/paths.ts';
  import { ArrowRight, History, Save, CircleUserRound } from '@lucide/svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import ModeCard from '#lib/components/ui/ModeCard.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { SaveShelfItem } from '#lib/components/league/types.ts';
  import { PRIMARY_MODES, modeAccentVar, type EditionMode } from '#lib/modes/catalog.ts';
  import { getUniversePersistence, listActiveRunIds, persistenceErrorMessage, universeEditionScopeOfKind } from '#lib/persistence.ts';
  import { isSaveKind, profileDisplayName, resumeHrefForKind, summariesToSaveShelfItems } from '#lib/saves/view-models.ts';

  const tabModes: readonly EditionMode[] = PRIMARY_MODES;
  let selectedId = $state<string>(tabModes[0]?.id ?? '');
  const selectedMode = $derived(tabModes.find((mode) => mode.id === selectedId) ?? tabModes[0]);
  const selectedAccent = $derived(selectedMode ? modeAccentVar(selectedMode.accent) : 'var(--color-primary)');

  let failedHeroPaths = $state<string[]>([]);
  const heroArtSrc = $derived.by(() => {
    if (!selectedMode) return null;
    const src = staticAsset(selectedMode.heroArtwork);
    return failedHeroPaths.includes(src) ? staticAsset(selectedMode.artwork) : src;
  });

  function selectMode(modeId: string): void {
    selectedId = modeId;
    const strip = document.querySelector<HTMLElement>('.home-tabs');
    const tab = document.querySelector<HTMLElement>(`[data-home-tab="${CSS.escape(modeId)}"]`);
    if (strip !== null && tab !== null) {
      const delta = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left;
      strip.scrollTo({ left: strip.scrollLeft + delta - (strip.clientWidth - tab.clientWidth) / 2, behavior: 'smooth' });
    }
  }

  // Recent saves for “Your play” — summaries only, loaded on mount so the
  // static/SSR render never touches browser storage.
  const RECENT_LIMIT = 3;
  let recentSaves = $state<SaveShelfItem[]>([]);
  let profileName = $state<string | null>(null);
  let completedCount = $state<number | null>(null);
  let playLoading = $state(true);
  let playError = $state<string | null>(null);
  let busyRunId = $state<string | null>(null);

  async function loadYourPlay(): Promise<void> {
    playLoading = true;
    playError = null;
    try {
      const { repository } = getUniversePersistence();
      const [summaries, history, profile, activeIds] = await Promise.all([
        repository.listSummaries(),
        repository.listHistory(),
        repository.loadProfile(),
        listActiveRunIds(),
      ]);
      recentSaves = summariesToSaveShelfItems(summaries, { activeRunIds: activeIds }).slice(0, RECENT_LIMIT);
      completedCount = history.length;
      profileName = profile === null ? null : profileDisplayName(profile);
    } catch (error) {
      playError = persistenceErrorMessage(error);
    } finally {
      playLoading = false;
    }
  }

  onMount(() => {
    void loadYourPlay();
  });

  async function resumeRecent(item: SaveShelfItem): Promise<void> {
    if (!isSaveKind(item.presetId)) return;
    const kind = item.presetId;
    busyRunId = item.runId;
    playError = null;
    try {
      const { repository } = getUniversePersistence();
      await repository.selectActiveRun(universeEditionScopeOfKind(kind), item.runId);
      await goto(resolveDynamicPath(resumeHrefForKind(kind, item.runId)));
    } catch (error) {
      playError = persistenceErrorMessage(error);
      busyRunId = null;
    }
  }

  function onTabKeydown(event: KeyboardEvent): void {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const index = tabModes.findIndex((mode) => mode.id === selectedId);
    if (index < 0) return;
    event.preventDefault();
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % tabModes.length;
    if (event.key === 'ArrowLeft') next = (index - 1 + tabModes.length) % tabModes.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = tabModes.length - 1;
    const nextMode = tabModes[next];
    if (!nextMode) return;
    selectMode(nextMode.id);
    document.querySelector<HTMLElement>(`[data-home-tab="${CSS.escape(nextMode.id)}"]`)?.focus();
  }
</script>

<PageShell as="section" width="full" padding="none" aria-label="Hoop Rush Universe home">
  <section class="home-hero" style="--mode-accent: {selectedAccent}" aria-label="Choose a mode">
    <svg class="hero-court" viewBox="0 0 1200 520" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <circle cx="960" cy="150" r="190" />
      <circle cx="960" cy="150" r="120" />
      <circle cx="960" cy="150" r="34" />
      <line x1="600" y1="0" x2="600" y2="520" />
      <rect x="600" y="150" width="600" height="220" />
    </svg>
    <div class="home-hero-inner">
      <div class="home-tabs" role="tablist" aria-label="Game modes">
        {#each tabModes as mode (mode.id)}
          {@const active = mode.id === selectedId}
          <Button
            variant="surface"
            role="tab"
            id={`home-tab-${mode.id}`}
            aria-selected={active}
            aria-controls="home-mode-panel"
            tabindex={active ? 0 : -1}
            class="home-tab"
            data-home-tab={mode.id}
            data-active={active || undefined}
            onclick={() => selectMode(mode.id)}
            onkeydown={onTabKeydown}
          >
            <span>{mode.label}</span>
          </Button>
        {/each}
      </div>

      {#if selectedMode}
        <div class="home-stage" id="home-mode-panel" role="tabpanel" aria-labelledby={`home-tab-${selectedMode.id}`}>
          {#key selectedMode.id}
            <div class="home-copy">
              <Badge tone="accent">New edition · separate saves</Badge>
              <h1 class="font-display home-title">{selectedMode.label}</h1>
              <p class="home-desc">{selectedMode.description}</p>
              <ul class="home-highlights" aria-label={`${selectedMode.label} highlights`}>
                {#each selectedMode.highlights as highlight (highlight)}
                  <li>{highlight}</li>
                {/each}
              </ul>
              <div class="home-actions">
                <ActionLink href={resolveDynamicPath(selectedMode.href)} tone="primary" class="home-cta">
                  <ArrowRight size={16} strokeWidth={2.75} aria-hidden="true" />
                  {selectedMode.cta}
                </ActionLink>
                {#if selectedMode.secondary}
                  <ActionLink href={resolveDynamicPath(selectedMode.secondary.href)} tone="secondary">
                    {selectedMode.secondary.label}
                  </ActionLink>
                {/if}
                <ActionLink href={resolve('/saves')} tone="ghost">
                  <Save size={16} aria-hidden="true" /> Saves
                </ActionLink>
              </div>
            </div>
            <div class="home-art" aria-hidden="true">
              {#if heroArtSrc}
                <img
                  src={heroArtSrc}
                  alt=""
                  fetchpriority="high"
                  decoding="async"
                  onerror={(event) => failedHeroPaths.push(event.currentTarget.getAttribute('src') ?? '')}
                />
              {/if}
            </div>
          {/key}
        </div>
      {/if}
    </div>
  </section>

  <div class="home-column">
    <section aria-labelledby="modes-heading">
      <SectionHeading
        level={2}
        title="All modes"
        description="Four ways in. Every mode in this edition saves to its own slots here — your legacy runs stay exactly where you left them."
      />
      <div class="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {#each PRIMARY_MODES as mode (mode.id)}
          <ModeCard
            href={resolveDynamicPath(mode.href)}
            imageSrc={staticAsset(mode.artwork)}
            title={mode.label}
            description={mode.description}
            highlights={mode.highlights}
            cta={mode.cta}
            accent={mode.accent}
          />
        {/each}
      </div>

      <Panel as="section" padding="md" class="sandbox-strip mt-4" aria-label="Sandbox free-build mode">
        <div class="sandbox-strip-inner">
          <div>
            <h3 class="font-display text-2xl font-extrabold tracking-tight uppercase">Sandbox, free-build</h3>
            <p class="mt-1 max-w-xl text-[0.9375rem] leading-relaxed text-muted-foreground">
              Classic's open gym: any five peak seasons, no draft order, no rerolls. It has its own door here — or jump in from the Classic
              mode.
            </p>
          </div>
          <ActionLink href={resolve('/sandbox')} tone="secondary">
            Build in Sandbox <ArrowRight size={16} aria-hidden="true" />
          </ActionLink>
        </div>
      </Panel>
    </section>

    <section aria-labelledby="your-play-heading" class="mt-10">
      <SectionHeading level={2} title="Your play" description="Saves, history, and your profile in this edition." />
      <div class="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
        {#if playLoading}
          <LoadingState title="Loading your play" message="Checking recent saves in this edition." variant="text" />
        {:else if playError !== null}
          <Alert tone="danger" title="Your saves couldn’t be loaded">
            {playError}
            <span class="block mt-2">
              <Button tone="secondary" size="sm" onclick={() => void loadYourPlay()}>Try again</Button>
            </span>
          </Alert>
        {:else if recentSaves.length > 0}
          <Panel as="section" padding="md" aria-label="Recent saves">
            <h3 class="font-display text-xl font-bold tracking-tight uppercase">Recent saves</h3>
            <ul class="recent-list">
              {#each recentSaves as item (item.runId)}
                <li class="recent-row">
                  <div class="min-w-0">
                    <p class="recent-name">
                      {item.name}
                      {#if item.isActive}<Badge tone="positive">Active</Badge>{/if}
                    </p>
                    <p class="recent-meta">
                      {item.kind} · {item.phaseLabel}
                      {#if item.seasonLabel}<span> · {item.seasonLabel}</span>{/if}
                      {#if item.record}<span> · {item.record}</span>{/if}
                      <span> · {item.updatedAtLabel}</span>
                    </p>
                  </div>
                  <Button
                    tone="primary"
                    size="sm"
                    loading={busyRunId === item.runId}
                    disabled={busyRunId !== null && busyRunId !== item.runId}
                    onclick={() => void resumeRecent(item)}
                  >
                    {item.isActive ? 'Continue' : 'Resume'}
                  </Button>
                </li>
              {/each}
            </ul>
            <div class="recent-actions">
              <ActionLink href={resolve('/saves')} tone="secondary" size="sm">
                <Save size={15} aria-hidden="true" /> View all saves
              </ActionLink>
              <ActionLink href={resolve('/history')} tone="ghost" size="sm">
                <History size={15} aria-hidden="true" /> Run history
              </ActionLink>
            </div>
          </Panel>
        {:else}
          <EmptyState
            title="No saves in this edition yet"
            message="Universe-edition saves will appear here once a mode writes its first slot. Nothing here reads or changes your legacy saves."
          >
            {#snippet actions()}
              <ActionLink href={resolve('/saves')} tone="primary" size="sm">
                <Save size={15} aria-hidden="true" /> View save slots
              </ActionLink>
              <ActionLink href={resolve('/history')} tone="secondary" size="sm">
                <History size={15} aria-hidden="true" /> Run history
              </ActionLink>
            {/snippet}
          </EmptyState>
        {/if}

        <Panel as="section" padding="md" aria-label="Profile">
          <div class="flex items-center gap-3">
            <CircleUserRound size={28} aria-hidden="true" class="text-muted-foreground" />
            <div>
              <h3 class="font-display text-xl font-bold tracking-tight uppercase">Profile</h3>
              <p class="text-sm text-muted-foreground">
                {#if profileName !== null}
                  Playing as {profileName} in this edition.
                {:else}
                  Badges and completed runs for this edition.
                {/if}
                {#if completedCount !== null}
                  {completedCount === 1 ? '1 completed season' : `${completedCount} completed seasons`} so far.
                {/if}
              </p>
            </div>
          </div>
          <ActionLink href={resolve('/profile')} tone="secondary" size="sm" class="mt-4">Open profile</ActionLink>
        </Panel>
      </div>
    </section>

    <footer class="home-credits">
      <p>
        The New edition starts fresh: its own saves, history, and profile live apart from the legacy edition. Artwork credits and licenses:
        <a href={staticAsset('/images/README.md')}>full credits &amp; licenses</a>.
      </p>
    </footer>
  </div>
</PageShell>

<style>
  .home-hero {
    --mode-accent: var(--color-primary);
    position: relative;
    overflow: hidden;
    border-bottom: 1px solid var(--color-line-soft);
    background:
      radial-gradient(ellipse 55% 85% at 88% 8%, color-mix(in oklab, var(--mode-accent) 15%, transparent), transparent 62%),
      var(--color-background);
    transition: background-color 200ms ease;
  }
  .hero-court {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0.5;
    pointer-events: none;
  }
  .hero-court circle,
  .hero-court line,
  .hero-court rect {
    fill: none;
    stroke: color-mix(in oklab, var(--mode-accent) 22%, transparent);
    stroke-width: 1.5;
  }
  .home-hero-inner {
    position: relative;
    width: 100%;
    max-width: var(--shell-max-width);
    margin-inline: auto;
    padding: 0.875rem 0.875rem 0;
  }
  @media (min-width: 640px) {
    .home-hero-inner {
      padding-inline: 1.5rem;
    }
  }
  .home-tabs {
    display: flex;
    gap: 0.25rem;
    overflow-x: auto;
    scrollbar-width: none;
    border-bottom: 1px solid var(--color-line-soft);
  }
  .home-tabs::-webkit-scrollbar {
    display: none;
  }
  .home-tab {
    flex-shrink: 0;
    min-height: 2.75rem;
    padding: 0.5rem 0.875rem;
    border-bottom: 3px solid transparent;
    margin-bottom: -1px;
    color: var(--color-muted-foreground);
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    white-space: nowrap;
    border-radius: var(--ui-control-radius-sm) var(--ui-control-radius-sm) 0 0;
  }
  .home-tab:hover {
    color: var(--color-foreground);
    background: var(--color-surface-1);
  }
  .home-tab[data-active] {
    color: var(--color-foreground);
    border-bottom-color: var(--mode-accent);
  }
  .home-stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.5rem;
    padding: 1.75rem 0 2rem;
  }
  @media (min-width: 960px) {
    .home-stage {
      grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
      align-items: center;
      padding: 2.25rem 0 2.75rem;
    }
  }
  .home-copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.9rem;
    min-width: 0;
    animation: home-copy-in 260ms ease-out both;
  }
  @keyframes home-copy-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
  .home-title {
    font-size: clamp(3rem, 10vw, 6rem);
    font-weight: 800;
    line-height: 0.92;
    letter-spacing: -0.015em;
    text-transform: uppercase;
  }
  .home-desc {
    max-width: 32rem;
    font-size: 1.0625rem;
    line-height: 1.55;
    color: var(--color-muted-foreground);
  }
  .home-highlights {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem 1.125rem;
    font-weight: 600;
    color: color-mix(in oklab, var(--mode-accent) 72%, white);
  }
  .home-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.625rem;
    margin-top: 0.375rem;
  }
  .home-art {
    position: relative;
    min-height: 13rem;
    border-radius: var(--ui-control-radius);
    overflow: hidden;
    background: var(--color-surface-2);
    box-shadow:
      0 0 0 1px var(--color-line-soft),
      1rem 1rem 0 -0.5rem color-mix(in oklab, var(--mode-accent) 55%, transparent);
  }
  .home-art img {
    width: 100%;
    height: 100%;
    min-height: 13rem;
    max-height: 22rem;
    object-fit: cover;
    object-position: 58% 30%;
    display: block;
  }
  .home-column {
    width: 100%;
    max-width: var(--shell-max-width);
    margin-inline: auto;
    padding: 1.75rem 0.875rem 3rem;
  }
  @media (min-width: 640px) {
    .home-column {
      padding-inline: 1.5rem;
    }
  }
  .sandbox-strip-inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .recent-list {
    display: grid;
    gap: 0.75rem;
    list-style: none;
    margin: 1rem 0 0;
    padding: 0;
  }
  .recent-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--color-line-soft);
  }
  .recent-row:first-child {
    border-top: 0;
    padding-top: 0;
  }
  .recent-name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }
  .recent-meta {
    margin: 0.25rem 0 0;
    color: var(--color-muted-foreground);
    font-size: 0.9375rem;
    font-variant-numeric: tabular-nums;
  }
  .recent-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 1rem;
  }
  .home-credits {
    margin-top: 2.5rem;
    padding-top: 1.25rem;
    border-top: 1px solid var(--color-line-soft);
    font-size: 0.8125rem;
    line-height: 1.6;
    color: var(--color-muted-foreground);
  }
  .home-credits a {
    color: var(--color-foreground);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
</style>
