<script lang="ts">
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
  import Badge from '#lib/components/ui/Badge.svelte';
  import ModeCard from '#lib/components/ui/ModeCard.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import type { BadgeTone } from '#lib/components/ui/types.js';

  const modes = homeModes();
  const tabModes = [...modes].sort(
    (a, b) => (a.discovery.navigationOrder ?? 99) - (b.discovery.navigationOrder ?? 99),
  );
  let selectedId = $state(tabModes[0]?.id ?? '');
  let manifest = $state<HoopRushManifest | null>(null);
  let recent = $state.raw<CompletedRunIndex[]>([]);
  let savedEntries = $state.raw<Record<string, ModeResumeEntry>>({});
  const playersIndexHrefs = new Set(
    modes.filter((mode) => mode.solo?.warmPlayersIndex).map((mode) => mode.solo!.href),
  );
  function warmPlayersIndexForMode(modeHref: string): void {
    if (
      !modes.some((mode) => mode.solo?.href === modeHref && playersIndexHrefs.has(mode.solo.href))
    )
      return;
    if (
      typeof navigator !== 'undefined' &&
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData ===
        true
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
          if (entries.status === 'fulfilled') savedEntries = entries.value;
          if (completed.status === 'fulfilled' && completed.value.length > 0) {
            recent = completed.value.slice(0, 3);
            void getManifest().then(
              (m) => {
                if (!cancelled) manifest = m;
              },
              () => {},
            );
          }
        })
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  });
  function franchiseName(franchiseId: string): string {
    return (
      manifest?.modernFranchiseSlots.find((e) => e.franchiseId === franchiseId)?.displayName ??
      franchiseId
    );
  }
  function toneForMode(modeId: string): 'default' | 'broadcast' | 'gold' {
    if (modeId === 'rewrite') return 'broadcast';
    if (modeId === 'havoc') return 'gold';
    return 'default';
  }
  const imagePositionForMode: Record<string, string> = {
    rewrite: '62% 28%',
    classic: '50% 30%',
    sandbox: '52% 28%',
    havoc: '54% 26%',
    'cap-rush': '54% 24%',
    'full-court': '54% 24%',
  };
  const selectedMode = $derived(tabModes.find((mode) => mode.id === selectedId) ?? tabModes[0]);
  const selectedSaved = $derived(selectedMode ? savedEntries[selectedMode.id] : undefined);
  const selectedTone = $derived(selectedMode ? toneForMode(selectedMode.id) : 'default');
  const selectedTag = $derived.by((): { label: string; tone: BadgeTone } | null => {
    if (!selectedMode) return null;
    if (selectedSaved?.completed) return { label: 'Season complete', tone: 'positive' };
    if (selectedSaved) return { label: 'In progress', tone: 'primary' };
    if (recent[0]?.mode === selectedMode.id) return { label: 'Last played', tone: 'accent' };
    if (selectedMode.id === 'rewrite') return { label: 'New', tone: 'accent' };
    return null;
  });
  const showSavedProgress = $derived.by(() => {
    if (!selectedSaved?.progress) return false;
    return selectedSaved.progress.toLowerCase() !== selectedTag?.label.toLowerCase();
  });
  let heroArtFailed = $state(false);
  $effect(() => {
    void selectedId;
    heroArtFailed = false;
  });
  const heroArtSrc = $derived.by(() => {
    const mode = selectedMode;
    if (!mode) return null;
    const preferred = heroArtFailed ? undefined : mode.discovery.heroArtwork;
    const path = preferred ?? mode.discovery.artwork;
    return path ? staticAsset(`/${path}`) : null;
  });
  function selectMode(modeId: string): void {
    selectedId = modeId;
    const mode = tabModes.find((entry) => entry.id === modeId);
    if (mode?.solo) warmPlayersIndexForMode(mode.solo.href);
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
    (
      document.querySelector(`[data-home-tab="${CSS.escape(nextId)}"]`) as HTMLElement | null
    )?.focus();
  }
</script>

<PageShell
  as="section"
  width="full"
  padding="none"
  class="pb-24 sm:pb-24 md:pb-12"
  aria-label="Hoop Rush home"
>
  <section class="home-hero" data-tone={selectedTone} aria-label="Hoop Rush modes">
    <div class="home-hero-backdrop" aria-hidden="true"></div>
    <div class="home-hero-inner">
      <div
        class="home-tabs ui-chip-strip"
        role="tablist"
        aria-label="Game modes"
        onkeydown={onTabKeydown}
      >
        {#each tabModes as mode (mode.id)}
          {@const saved = savedEntries[mode.id]}
          <button
            type="button"
            role="tab"
            id={`home-tab-${mode.id}`}
            aria-selected={mode.id === selectedId}
            aria-controls="home-mode-panel"
            tabindex={mode.id === selectedId ? 0 : -1}
            class="ui-chip home-tab"
            data-home-tab={mode.id}
            onclick={() => selectMode(mode.id)}
            onpointerenter={() => {
              if (mode.solo) warmPlayersIndexForMode(mode.solo.href);
            }}
            onfocus={() => {
              if (mode.solo) warmPlayersIndexForMode(mode.solo.href);
            }}
          >
            <span>{mode.label}</span>
            {#if saved}
              <span
                class="home-tab-dot"
                data-state={saved.completed ? 'complete' : 'active'}
                aria-hidden="true"
              ></span>
              <span class="sr-only">({saved.completed ? 'season complete' : 'in progress'})</span>
            {/if}
          </button>
        {/each}
      </div>

      {#if selectedMode}
        <div
          class="home-stage"
          id="home-mode-panel"
          role="tabpanel"
          aria-labelledby={`home-tab-${selectedMode.id}`}
        >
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
                    href={selectedSaved
                      ? resolve(selectedSaved.href)
                      : resolve(selectedMode.solo.href)}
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
                {/if}
              </div>
              <div class="home-hero-meta" aria-hidden="true">
                <span>Local saves</span>
                <span class="home-hero-meta-dot">·</span>
                <span>No account required</span>
              </div>
            </div>

            <div class="home-art" aria-hidden="true">
              <span class="home-art-glow"></span>
              {#if heroArtSrc}
                <img
                  class="home-art-img"
                  class:home-art-img-fallback={heroArtFailed}
                  src={heroArtSrc}
                  alt=""
                  fetchpriority="high"
                  onerror={() => (heroArtFailed = true)}
                />
              {/if}
            </div>
          {/key}
        </div>
      {/if}
    </div>
  </section>

  <div class="home-column">
    <section id="modes" aria-labelledby="modes-heading">
      <div class="home-section-head">
        <div>
          <p class="ui-label">Modes</p>
          <h2 id="modes-heading" class="font-display home-section-title">All modes</h2>
        </div>
        <span class="ui-micro">{modes.length} ways to play</span>
      </div>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {#each modes as mode (mode.id)}
          {#if mode.solo}
            {@const saved = savedEntries[mode.id]}
            {@const history = mode.solo.history}
            <ModeCard
              href={saved ? resolve(saved.href) : resolve(mode.solo.href)}
              imageSrc={mode.discovery.artwork ? staticAsset(`/${mode.discovery.artwork}`) : null}
              imagePosition={imagePositionForMode[mode.id] ?? '50% 35%'}
              eyebrow={mode.id === 'rewrite' ? 'New' : null}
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
            <ModeCard
              title={mode.label}
              description={mode.description}
              cta={mode.discovery.cta ?? mode.label}
              disabled
            />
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
            <HistoryEntryCard
              href={row.mode === 'classic'
                ? resolve(`classic/result/?runId=${encodeURIComponent(row.runId)}`)
                : resolve(`sandbox/result/?runId=${encodeURIComponent(row.runId)}`)}
            >
              {#snippet title()}
                <span
                  class="font-display block truncate text-lg font-extrabold tracking-tight uppercase"
                >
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
        Photography: Boston City Archives · Ivan Radic · EvanCarroll · dejankrsmanovic · CarbonNYC ·
        DaHuzyBru · arturodonate · Mack Male · jenschapter3 · burdakov.dmitry · Thomas James
        Caldwell · Håkan Dahlström.
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- static asset link -->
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
    background:
      radial-gradient(
        60% 90% at 78% 58%,
        color-mix(in srgb, var(--hero-accent) 18%, transparent) 0%,
        transparent 68%
      ),
      radial-gradient(
        45% 65% at 15% 12%,
        color-mix(in srgb, var(--hero-accent) 8%, transparent) 0%,
        transparent 70%
      ),
      linear-gradient(180deg, #05070b 0%, var(--color-background) 100%);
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
    padding-bottom: 0.25rem;
  }

  .home-tab-dot {
    display: inline-block;
    width: 0.4rem;
    height: 0.4rem;
    border-radius: 999px;
    background: var(--color-primary);
  }

  .home-tab[aria-selected='true'] .home-tab-dot {
    background: currentColor;
    opacity: 0.9;
  }

  .home-tab[aria-selected='false'] .home-tab-dot[data-state='complete'] {
    background: var(--color-positive);
  }

  .home-stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: end;
    gap: 1rem;
    padding-top: 1.15rem;
  }

  .home-copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.85rem;
    min-width: 0;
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

  .home-mode-badge {
    font-size: 0.65rem;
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

  .home-hero-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }

  .home-hero-meta-dot {
    color: var(--hero-accent);
  }

  .home-art {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    height: 17.5rem;
    margin-inline: -0.875rem;
    overflow: hidden;
  }

  .home-art-glow {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      62% 72% at 50% 58%,
      color-mix(in srgb, var(--hero-accent) 26%, transparent) 0%,
      transparent 72%
    );
    pointer-events: none;
  }

  .home-art-img {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
    filter: contrast(1.04) saturate(1.02);
    animation: home-art-in 420ms var(--ease-out, ease-out) both;
  }

  .home-art-img-fallback {
    object-fit: cover;
    object-position: center 25%;
  }

  @keyframes home-art-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: none;
    }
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
    font-size: 0.625rem;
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
      height: 22rem;
      margin-inline: 0;
    }

    .home-column {
      padding: 2.25rem 1.5rem 0;
    }
  }

  @media (min-width: 860px) {
    .home-stage {
      grid-template-columns: minmax(0, 1.15fr) minmax(20rem, 0.85fr);
      align-items: end;
      gap: 2rem;
      min-height: 27.5rem;
      padding-top: 0.75rem;
    }

    .home-copy {
      gap: 1rem;
      align-self: center;
      padding-block: 2rem 2.75rem;
    }

    .home-mode-desc {
      font-size: 1.075rem;
    }

    .home-art {
      height: 28rem;
      justify-content: flex-end;
    }

    .home-art-img {
      object-position: right bottom;
    }

    .home-art-glow {
      background: radial-gradient(
        68% 76% at 62% 52%,
        color-mix(in srgb, var(--hero-accent) 24%, transparent) 0%,
        transparent 72%
      );
    }
  }

  @media (max-width: 480px) {
    .home-hero-actions :global(a.home-cta) {
      flex: 1 1 auto;
      justify-content: center;
    }
  }
</style>
