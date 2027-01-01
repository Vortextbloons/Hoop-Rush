<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import { homeModes } from '#lib/modes/catalog.js';
  import { loadHomeResumeEntries } from '#lib/modes/resume.js';
  import type { ModeResumeEntry } from '#lib/modes/types.js';
  import { onMount } from 'svelte';
  import { resolve } from '$app/paths';
  import { staticAsset } from '#lib/asset-url.js';
  import type { HoopRushManifest } from '@hoop-rush/data-contracts';
  import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
  import { getManifest, warmPlayersIndex } from '#lib/data.js';
  import TierBadge from '#lib/components/TierBadge.svelte';
  import { variantLabel } from '#lib/draft-presentation.js';
  import { eraName } from '#lib/branding.js';
  import type { CompletedRunIndex } from '@hoop-rush/persistence';
  import { ArrowRight } from '@lucide/svelte';
  import HistoryEntryCard from '#lib/components/basketball/HistoryEntryCard.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import { trackScrollEdges } from '#lib/actions/scroll-edges.js';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import ModeCard from '#lib/components/ui/ModeCard.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import type { BadgeTone } from '#lib/components/ui/types.js';

  const modes = homeModes();
  const tabModes = [...modes].sort((a, b) => (a.discovery.navigationOrder ?? 99) - (b.discovery.navigationOrder ?? 99));
  let selectedId = $state(tabModes[0]?.id ?? '');
  let tabTouched = false;
  let manifest = $state<HoopRushManifest | null>(null);
  let recent = $state.raw<CompletedRunIndex[]>([]);
  let savedEntries = $state.raw<Record<string, ModeResumeEntry>>({});
  let resumeError = $state<string | null>(null);
  const playersIndexHrefs = new Set(modes.filter((mode) => mode.solo?.warmPlayersIndex).map((mode) => mode.solo!.href));
  function warmPlayersIndexForMode(modeHref: string): void {
    if (!modes.some((mode) => mode.solo?.href === modeHref && playersIndexHrefs.has(mode.solo.href))) return;
    if (
      typeof navigator !== 'undefined' &&
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
    )
      return;
    warmPlayersIndex();
  }
  function deferIdle(work: () => void): void {
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      window.requestIdleCallback(() => work(), { timeout: 2000 });
    } else {
      setTimeout(work, 0);
    }
  }
  onMount(() => {
    let cancelled = false;
    deferIdle(() => {
      if (cancelled) return;
      void import('#lib/persistence.js')
        .then(async ({ getPersistence }) => {
          const persistence = getPersistence();
          const [entries, completed] = await Promise.allSettled([
            loadHomeResumeEntries(modes, persistence),
            persistence.challengeRepository.listCompletedRuns(3),
          ]);
          if (cancelled) return;
          if (entries.status === 'fulfilled') {
            savedEntries = entries.value;
            // Returning players land on the mode with a run in progress
            // (then the most recent completed run), not the first tab.
            if (!tabTouched) {
              const inProgress = tabModes.find((mode) => {
                const saved = entries.value[mode.id];
                return saved !== undefined && !saved.completed;
              });
              const recentMode =
                completed.status === 'fulfilled' && completed.value.length > 0
                  ? tabModes.find((mode) => mode.id === completed.value[0]?.mode)
                  : undefined;
              const preferred = inProgress ?? recentMode;
              if (preferred !== undefined) selectedId = preferred.id;
            }
          }
          // Surface a failed resume check instead of letting modes look
          // save-less: missing shortcuts must not read as "no saved runs".
          if (entries.status === 'rejected' || completed.status === 'rejected') {
            resumeError =
              'Your saved runs could not be checked, so resume shortcuts may be missing here. ' +
              'Your saves are unchanged — open a mode to keep playing.';
          }
          if (completed.status === 'fulfilled' && completed.value.length > 0) {
            recent = completed.value.slice(0, 3);
            // Optional label lookup: recent rows fall back to the raw
            // franchise/era ids if the manifest cannot load.
            void getManifest().then(
              (m) => {
                if (!cancelled) manifest = m;
              },
              () => {},
            );
          }
        })
        .catch(() => {
          if (!cancelled) {
            resumeError =
              'Your saved runs could not be checked, so resume shortcuts may be missing here. ' +
              'Your saves are unchanged — open a mode to keep playing.';
          }
        });
    });
    return () => {
      cancelled = true;
    };
  });
  function franchiseName(franchiseId: string): string {
    return manifest?.modernFranchiseSlots.find((e) => e.franchiseId === franchiseId)?.displayName ?? franchiseId;
  }
  function toneForMode(modeId: string): 'default' | 'broadcast' | 'gold' {
    if (modeId === 'havoc') return 'gold';
    if (modeId === 'mynba') return 'gold';
    return 'default';
  }
  const selectedMode = $derived(tabModes.find((mode) => mode.id === selectedId) ?? tabModes[0]);
  const selectedSaved = $derived(selectedMode ? savedEntries[selectedMode.id] : undefined);
  const selectedTone = $derived(selectedMode ? toneForMode(selectedMode.id) : 'default');
  const selectedTag = $derived.by((): { label: string; tone: BadgeTone } | null => {
    if (!selectedMode) return null;
    if (selectedSaved?.completed) return { label: 'Season complete', tone: 'positive' };
    if (selectedSaved) return { label: 'In progress', tone: 'primary' };
    if (recent[0]?.mode === selectedMode.id) return { label: 'Last played', tone: 'accent' };
    if (selectedMode.id === 'mynba') return { label: 'New', tone: 'accent' };
    return null;
  });
  const showSavedProgress = $derived.by(() => {
    if (!selectedSaved?.progress) return false;
    return selectedSaved.progress.toLowerCase() !== selectedTag?.label.toLowerCase();
  });
  let failedHeroPaths = $state<string[]>([]);
  const heroArtSrc = $derived.by(() => {
    if (!selectedMode) return null;
    const { heroArtwork, artwork } = selectedMode.discovery;
    const path = [heroArtwork, artwork].find((candidate) => candidate && !failedHeroPaths.includes(staticAsset(`/${candidate}`)));
    return path ? staticAsset(`/${path}`) : null;
  });
  function selectMode(modeId: string): void {
    tabTouched = true;
    selectedId = modeId;
    const mode = tabModes.find((entry) => entry.id === modeId);
    if (mode?.solo) warmPlayersIndexForMode(mode.solo.href);
    // Keep the active tab visible in the mobile chip strip without
    // scrolling the page itself.
    const strip = document.querySelector<HTMLElement>('.home-tabs');
    const tab = document.querySelector<HTMLElement>(`[data-home-tab="${CSS.escape(modeId)}"]`);
    if (strip !== null && tab !== null) {
      const delta = tab.getBoundingClientRect().left - strip.getBoundingClientRect().left;
      strip.scrollTo({ left: strip.scrollLeft + delta - (strip.clientWidth - tab.clientWidth) / 2, behavior: 'smooth' });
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
    const nextId = tabModes[next]?.id;
    if (!nextId) return;
    selectMode(nextId);
    (document.querySelector(`[data-home-tab="${CSS.escape(nextId)}"]`) as HTMLElement | null)?.focus();
  }
</script>

<PageShell
  as="section"
  width="full"
  padding="none"
  class="pb-[calc(var(--bottom-chrome-height,0px)+1rem)] md:pb-12"
  aria-label="Hoop Rush home"
>
  <section class="home-hero" data-tone={selectedTone} aria-label="Hoop Rush modes">
    <div class="home-hero-backdrop" aria-hidden="true"></div>
    <div class="home-hero-inner">
      <div use:trackScrollEdges class="home-tabs ui-chip-strip scroll-fade-x" role="tablist" aria-label="Game modes">
        {#each tabModes as mode (mode.id)}
          {@const saved = savedEntries[mode.id]}
          <Button
            variant="chip"
            role="tab"
            id={`home-tab-${mode.id}`}
            aria-selected={mode.id === selectedId}
            aria-controls="home-mode-panel"
            tabindex={mode.id === selectedId ? 0 : -1}
            class="home-tab"
            data-home-tab={mode.id}
            onclick={() => selectMode(mode.id)}
            onkeydown={onTabKeydown}
            onpointerenter={() => {
              if (mode.solo) warmPlayersIndexForMode(mode.solo.href);
            }}
            onfocus={() => {
              if (mode.solo) warmPlayersIndexForMode(mode.solo.href);
            }}
          >
            <span>{mode.label}</span>
            {#if saved}
              <span class="home-tab-dot" data-state={saved.completed ? 'complete' : 'active'} aria-hidden="true"></span>
              <span class="sr-only">({saved.completed ? 'season complete' : 'in progress'})</span>
            {/if}
          </Button>
        {/each}
      </div>

      {#if selectedMode}
        <div class="home-stage" id="home-mode-panel" role="tabpanel" aria-labelledby={`home-tab-${selectedMode.id}`}>
          {#key selectedMode.id}
            <div class="home-copy home-copy-anim">
              {#if selectedTag}
                <Badge tone={selectedTag.tone} class="home-mode-badge">{selectedTag.label}</Badge>
              {/if}
              <h1 id="home-headline" class="font-display home-mode-title">
                {selectedMode.label}
              </h1>
              {#if selectedMode.discovery.highlights}
                <p class="home-highlights">
                  {#each selectedMode.discovery.highlights as highlight, i (highlight)}
                    {#if i > 0}<span class="home-highlight-sep" aria-hidden="true">/</span>{/if}
                    <span>{highlight}</span>
                  {/each}
                </p>
              {/if}
              <p class="home-mode-desc">{selectedMode.description}</p>
              {#if showSavedProgress && selectedSaved?.progress}
                <p class="home-mode-progress">{selectedSaved.progress}</p>
              {/if}
              <div class="home-hero-actions">
                {#if selectedMode.solo}
                  <ActionLink
                    href={selectedSaved ? resolve(selectedSaved.href) : resolve(selectedMode.solo.href)}
                    tone="primary"
                    class="home-cta"
                    data-sveltekit-preload-code="hover"
                    onpointerenter={() => warmPlayersIndexForMode(selectedMode.solo!.href)}
                    onfocus={() => warmPlayersIndexForMode(selectedMode.solo!.href)}
                  >
                    <span class="home-cta-icon" aria-hidden="true">
                      <ArrowRight size={15} strokeWidth={2.75} />
                    </span>
                    {selectedSaved?.label ?? `Enter ${selectedMode.label}`}
                  </ActionLink>
                  {#if selectedMode.solo.history}
                    <ActionLink
                      href={resolve(selectedMode.solo.history.href)}
                      tone="secondary"
                      class="home-secondary-cta"
                      aria-label={`${selectedMode.label} run history`}
                    >
                      {selectedMode.solo.history.label ?? 'Run history'}
                    </ActionLink>
                  {/if}
                  {#if selectedMode.id === 'classic'}
                    <ActionLink
                      href={resolve('classic/?variant=sandbox')}
                      tone="secondary"
                      class="home-secondary-cta"
                      aria-label="Sandbox-free Quick Play"
                    >
                      Sandbox-free
                    </ActionLink>
                  {/if}
                {/if}
              </div>
            </div>

            <div class="home-art" aria-hidden="true">
              {#if heroArtSrc}
                <img
                  class="home-art-img"
                  src={heroArtSrc}
                  alt=""
                  fetchpriority="high"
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
    {#if resumeError !== null}
      <Alert tone="danger" title="Saved runs could not be loaded">
        {resumeError}
      </Alert>
    {/if}
    <section id="modes" aria-labelledby="modes-heading">
      <div class="home-section-head">
        <div>
          <h2 id="modes-heading" class="font-display home-section-title">All modes</h2>
        </div>
      </div>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {#each modes as mode (mode.id)}
          {#if mode.solo}
            {@const saved = savedEntries[mode.id]}
            {@const history = mode.solo.history}
            <ModeCard
              href={saved ? resolve(saved.href) : resolve(mode.solo.href)}
              imageSrc={mode.discovery.heroArtwork
                ? staticAsset(`/${mode.discovery.heroArtwork}`)
                : mode.discovery.artwork
                  ? staticAsset(`/${mode.discovery.artwork}`)
                  : null}
              imagePosition="58% 31%"
              eyebrow={mode.id === 'mynba' ? 'New' : null}
              title={mode.label}
              description={mode.description}
              tone={toneForMode(mode.id)}
              cta={saved?.label ?? mode.discovery.cta ?? mode.label}
              progress={saved?.progress ?? null}
              class="h-full"
              data-sveltekit-preload-code="hover"
              onpointerenter={() => warmPlayersIndexForMode(mode.solo!.href)}
              onfocus={() => warmPlayersIndexForMode(mode.solo!.href)}
            >
              {#snippet footer()}
                {#if history}
                  <ActionLink
                    href={resolve(history.href)}
                    aria-label={`${mode.label} run history`}
                    tone="ghost"
                    size="sm"
                    class="home-card-history"
                  >
                    {history.label ?? 'History'}
                  </ActionLink>
                {/if}
              {/snippet}
            </ModeCard>
          {:else}
            <ModeCard title={mode.label} description={mode.description} cta={mode.discovery.cta ?? mode.label} disabled />
          {/if}
        {/each}
      </div>
    </section>

    {#if recent.length > 0}
      <section aria-labelledby="recent-heading">
        <div class="home-section-head">
          <div>
            <p class="ui-label">Recent</p>
            <h2 id="recent-heading" class="font-display home-section-title">Recent challenges</h2>
          </div>
          <span class="ui-micro">Last {recent.length} runs</span>
        </div>
        <ul class="home-recent-list">
          {#each recent as row (row.runId)}
            <HistoryEntryCard href={resolve(`classic/result/?runId=${encodeURIComponent(row.runId)}`)}>
              {#snippet title()}
                <span class="font-display block truncate text-lg font-extrabold tracking-tight uppercase">
                  {#if row.mode === 'classic'}
                    Classic · {variantLabel(row.variant ?? 'ratings')}
                  {:else if row.franchiseId !== null}
                    {franchiseName(row.franchiseId)} · {eraName(manifest, row.eraId)}
                  {:else}
                    {eraName(manifest, row.eraId)} · 5-player lineup
                  {/if}
                </span>
              {/snippet}
              {#snippet meta()}
                <span class="mt-0.5 block text-xs text-muted-foreground">
                  {#if row.franchiseId !== null}{franchiseAbbreviation(row.franchiseId)} ·
                  {/if}completed {new Date(row.completedAtIso).toLocaleDateString()}
                </span>
              {/snippet}
              {#snippet trailing()}
                <span class="flex shrink-0 flex-col items-center gap-1 sm:items-end">
                  <span class="text-stat text-3xl font-extrabold tracking-tight">
                    {row.wins}<span class="text-muted-foreground">–</span>{row.losses}
                  </span>
                  <TierBadge wins={row.wins} />
                </span>
              {/snippet}
            </HistoryEntryCard>
          {/each}
        </ul>
      </section>
    {/if}

    <footer class="home-credits">
      <p>
        Photography: Boston City Archives · Ivan Radic · EvanCarroll · dejankrsmanovic · CarbonNYC · DaHuzyBru · arturodonate · Mack Male ·
        jenschapter3 · burdakov.dmitry · Thomas James Caldwell · Håkan Dahlström · Erik Drost. Franchise Universe hero: LeBron James by
        <a href="https://commons.wikimedia.org/wiki/File:LeBron_James,_25_November_2023_01.jpg"> Erik Drost </a>, CC BY 2.0, via Wikimedia
        Commons.
        <a href={staticAsset('/images/README.md')}>Full credits &amp; licenses</a>
      </p>
    </footer>
  </div>
</PageShell>

<style>
  .home-hero {
    --hero-accent: var(--color-primary);
    position: relative;
    overflow: hidden;
    border-bottom: 1px solid var(--color-line-soft);
    background: #05070b;
  }

  .home-hero[data-tone='broadcast'] {
    --hero-accent: var(--bcast-signal, #d4f536);
  }

  .home-hero[data-tone='gold'] {
    --hero-accent: var(--color-accent);
  }

  .home-hero-backdrop {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: radial-gradient(ellipse at 75% 20%, color-mix(in srgb, var(--hero-accent) 14%, #0b1018), #080b11 72%);
  }

  .home-hero-inner {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: var(--shell-max-width, 80rem);
    margin-inline: auto;
    padding: 0.875rem 0.875rem 0;
  }

  .home-tabs {
    position: relative;
    z-index: 2;
    padding-block: 0.25rem 0.7rem;
    border-bottom: 1px solid var(--color-line-soft);
  }

  .home-tab-dot {
    display: inline-block;
    width: 0.4rem;
    height: 0.4rem;
    border-radius: 999px;
    background: var(--color-primary);
  }

  :global(.home-tab[aria-selected='true']) .home-tab-dot {
    background: currentColor;
    opacity: 0.9;
  }

  :global(.home-tab[aria-selected='false']) .home-tab-dot[data-state='complete'] {
    background: var(--color-positive);
  }

  .home-stage {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }

  .home-copy {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.85rem;
    min-width: 0;
    margin-top: -1.75rem;
    padding-bottom: 1.75rem;
  }

  .home-copy-anim {
    animation: home-copy-in 320ms var(--ease-out, ease-out) both;
  }

  @keyframes home-copy-in {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .home-copy :global(.home-mode-badge) {
    font-size: 0.6875rem;
    padding: 0.25rem 0.65rem;
  }

  .home-mode-title {
    font-size: clamp(2.85rem, 11vw, 5.75rem);
    font-weight: 800;
    font-style: italic;
    line-height: 0.9;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    color: var(--color-foreground);
  }

  .home-highlights {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.5rem;
    color: var(--hero-accent);
    font-family: var(--font-display);
    font-size: clamp(0.95rem, 2.2vw, 1.15rem);
    font-weight: 700;
    font-style: italic;
    letter-spacing: 0.04em;
    line-height: 1.15;
    text-transform: uppercase;
  }

  .home-highlight-sep {
    opacity: 0.45;
  }

  .home-mode-desc {
    max-width: 34rem;
    color: hsl(40 16% 84%);
    font-size: 0.975rem;
    line-height: 1.5;
  }

  .home-mode-progress {
    padding-left: 0.65rem;
    border-left: 3px solid var(--hero-accent);
    color: var(--color-accent);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .home-hero-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    padding-top: 0.2rem;
  }

  .home-hero-actions :global(a.home-cta) {
    min-height: 3rem;
    padding: 0.45rem 1.35rem 0.45rem 0.5rem;
    border-radius: var(--ui-pill-radius, 999px);
    gap: 0.65rem;
    font-size: 1rem;
  }

  .home-hero-actions :global(a.home-secondary-cta) {
    min-height: 3rem;
    padding: 0.45rem 1.15rem;
    border-radius: var(--ui-pill-radius, 999px);
    font-size: 0.9rem;
  }

  .home-cta-icon {
    display: grid;
    flex: none;
    width: 1.95rem;
    height: 1.95rem;
    place-items: center;
    border-radius: 50%;
    background: var(--color-foreground);
    color: var(--color-primary-foreground);
  }

  .home-art {
    position: relative;
    grid-row: 1;
    height: clamp(14rem, 57vw, 24rem);
    overflow: hidden;
    margin-inline: -0.875rem;
  }

  .home-art::after {
    position: absolute;
    inset: 0;
    background: linear-gradient(0deg, #080b11 0%, transparent 46%);
    content: '';
  }

  .home-art-img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 59% 32%;
  }

  .home-column {
    display: flex;
    flex-direction: column;
    gap: 2.5rem;
    width: 100%;
    max-width: var(--shell-max-width, 80rem);
    margin-inline: auto;
    padding: 1.75rem 0.875rem 0;
  }

  .home-section-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
    padding-bottom: 0.65rem;
    border-bottom: 1px solid var(--color-line-soft);
  }

  .home-section-title {
    margin-top: 0.15rem;
    font-size: clamp(1.5rem, 3vw, 1.9rem);
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  :global(.home-card-history) {
    color: var(--color-muted-foreground);
    white-space: nowrap;
  }

  /* All-modes cards stay scannable: two lines max (the hero above carries
     the full description + artwork for the selected mode). */
  .home-column :global(.ui-mode-card-description) {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }

  :global(.home-card-history:hover) {
    color: var(--color-foreground);
  }

  .home-recent-list {
    border-top: 1px solid var(--color-line-soft);
    border-bottom: 1px solid var(--color-line-soft);
  }

  .home-recent-list :global(.ui-history-entry) {
    border: 0;
    border-bottom: 1px solid var(--color-line-soft);
    border-radius: 0;
    box-shadow: none;
    background: transparent;
  }

  .home-recent-list :global(.ui-history-entry-item:last-child .ui-history-entry) {
    border-bottom: 0;
  }

  .home-recent-list :global(.ui-history-entry:hover) {
    background: var(--color-surface-1);
  }

  .home-credits {
    padding-bottom: 0.5rem;
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    line-height: 1.7;
    letter-spacing: 0.04em;
  }

  .home-credits a {
    color: var(--color-primary);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  @media (min-width: 640px) {
    .home-hero-inner {
      padding: 1.15rem 1.5rem 0;
    }

    .home-art {
      margin-inline: -1.5rem;
    }

    .home-column {
      padding: 2.25rem 1.5rem 0;
    }
  }

  @media (min-width: 860px) {
    .home-stage {
      align-items: center;
      min-height: clamp(29rem, 43vw, 37rem);
    }

    .home-copy {
      width: 43%;
      gap: 1rem;
      margin-top: 0;
      padding-block: 3rem;
    }

    .home-mode-desc {
      max-width: 28rem;
      font-size: 1.075rem;
    }

    .home-art {
      position: absolute;
      inset: 0 -1.5rem 0 28%;
      height: auto;
      margin: 0;
    }

    .home-art::after {
      background:
        linear-gradient(90deg, #080b11, rgb(8 11 17 / 65%) 15%, transparent 42%),
        linear-gradient(0deg, #080b11, transparent 28%, transparent 90%, rgb(8 11 17 / 40%));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .home-copy-anim {
      animation: none;
    }
  }

  @media (max-width: 480px) {
    .home-hero-actions :global(a.home-cta),
    .home-hero-actions :global(a.home-secondary-cta) {
      flex: 1 1 100%;
      justify-content: center;
    }
  }
</style>
