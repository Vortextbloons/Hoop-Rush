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
  import ModeCard from '#lib/components/ui/ModeCard.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';

  const road = Array.from({ length: 82 }, (_, i) => i);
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
    rewrite: '72% 42%',
    classic: '50% 42%',
    sandbox: '50% 45%',
    havoc: '50% 40%',
    'cap-rush': '50% 50%',
    'full-court': '50% 45%',
  };
  // Hero renders are 3:4 portraits; positions keep heads/balls in frame on
  // both the tall desktop panel and the short mobile strip.
  const heroImagePositionForMode: Record<string, string> = {
    rewrite: '62% 34%',
    classic: '55% 22%',
    sandbox: '58% 40%',
    havoc: '66% 16%',
    'cap-rush': '60% 34%',
    'full-court': '62% 30%',
  };
  const selectedMode = $derived(tabModes.find((mode) => mode.id === selectedId) ?? tabModes[0]);
  const selectedSaved = $derived(selectedMode ? savedEntries[selectedMode.id] : undefined);
  const selectedTag = $derived.by(() => {
    if (!selectedMode) return null;
    if (recent[0]?.mode === selectedMode.id) return 'Last played';
    if (selectedSaved) return 'In progress';
    if (selectedMode.id === 'rewrite') return 'Featured';
    return null;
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
  class="pb-24 sm:pb-24 md:pb-10"
  aria-label="Hoop Rush home"
>
  <section class="home-hero" aria-label="Hoop Rush modes">
    <div class="home-stage-lights" aria-hidden="true">
      <span class="home-light home-light-1"></span>
      <span class="home-light home-light-2"></span>
      <span class="home-light home-light-3"></span>
      <span class="home-light home-light-4"></span>
    </div>
    <div class="home-art" aria-hidden="true">
      <span class="home-art-glow"></span>
      {#if heroArtSrc && selectedMode}
        {#key selectedMode.id}
          <img
            class="home-art-img"
            src={heroArtSrc}
            alt=""
            fetchpriority="high"
            style="object-position:{heroImagePositionForMode[selectedMode.id] ?? '50% 50%'}"
            onerror={() => (heroArtFailed = true)}
          />
        {/key}
      {/if}
    </div>
    <div class="home-hero-inner">
      <div class="home-topbar">
        <p class="home-wordmark">Hoop<span>&nbsp;Rush</span></p>
        <div class="home-tabs" role="tablist" aria-label="Game modes" onkeydown={onTabKeydown}>
          {#each tabModes as mode (mode.id)}
            <button
              type="button"
              role="tab"
              id={`home-tab-${mode.id}`}
              aria-selected={mode.id === selectedId}
              aria-controls="home-mode-panel"
              tabindex={mode.id === selectedId ? 0 : -1}
              class="home-tab"
              data-home-tab={mode.id}
              onclick={() => selectMode(mode.id)}
              onpointerenter={() => {
                if (mode.solo) warmPlayersIndexForMode(mode.solo.href);
              }}
              onfocus={() => {
                if (mode.solo) warmPlayersIndexForMode(mode.solo.href);
              }}
            >
              {mode.label}{#if savedEntries[mode.id]}<span class="home-tab-badge" aria-hidden="true"
                ></span><span class="sr-only">(in progress)</span>{/if}
            </button>
          {/each}
        </div>
      </div>

      {#if selectedMode}
        <div
          class="home-hero-copy"
          id="home-mode-panel"
          role="tabpanel"
          aria-labelledby={`home-tab-${selectedMode.id}`}
        >
          {#key selectedMode.id}
            <div class="home-copy-anim">
              {#if selectedTag}
                <p class="home-mode-tag">{selectedTag}</p>
              {/if}
              <h1 id="home-headline" class="font-display home-mode-title">
                {selectedMode.label}
              </h1>
              {#if selectedMode.discovery.highlights}
                <p class="home-highlights">
                  {#each selectedMode.discovery.highlights as highlight, i (highlight)}
                    {#if i > 0}<span class="home-highlight-sep" aria-hidden="true">|</span
                      >{/if}<span>{highlight}</span>
                  {/each}
                </p>
              {/if}
              <p class="home-mode-desc">{selectedMode.description}</p>
              {#if selectedSaved?.progress}
                <p class="home-mode-progress">{selectedSaved.progress}</p>
              {/if}
              <div class="home-hero-actions">
                {#if selectedMode.solo}
                  <ActionLink
                    href={selectedSaved
                      ? resolve(selectedSaved.href)
                      : resolve(selectedMode.solo.href)}
                    tone="primary"
                    class="home-pill-cta"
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
                      tone="ghost"
                      class="home-pill-ghost"
                      aria-label={`${selectedMode.label} run history`}
                    >
                      {selectedMode.solo.history.label ?? 'Run history'}
                    </ActionLink>
                  {/if}
                {/if}
              </div>
            </div>
          {/key}
          <div class="home-hero-meta" aria-hidden="true">
            <span>82-game seasons</span>
            <span class="home-hero-meta-dot">·</span>
            <span>Playoffs</span>
            <span class="home-hero-meta-dot">·</span>
            <span>Local saves</span>
            <span class="home-hero-meta-dot">·</span>
            <span>No account</span>
          </div>
          <div class="home-road" aria-hidden="true">
            {#each road as i (i)}
              <span
                class="home-road-dot {i === 20
                  ? 'bg-negative'
                  : i % 9 === 8
                    ? 'bg-accent'
                    : 'bg-line-soft'}"
              ></span>
            {/each}
            <span class="home-road-label">82 games</span>
          </div>
        </div>
      {/if}
    </div>
  </section>

  <div class="home-column">
    <section id="modes" aria-labelledby="modes-heading">
      <div class="home-section-head">
        <h2 id="modes-heading" class="font-display home-section-title">All modes</h2>
        <span class="home-section-meta">{modes.length} ways to lose a season</span>
      </div>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {#each modes as mode (mode.id)}
          {#if mode.solo}
            {@const saved = savedEntries[mode.id]}
            {@const history = mode.solo.history}
            <ModeCard
              href={saved ? resolve(saved.href) : resolve(mode.solo.href)}
              imageSrc={mode.discovery.artwork ? staticAsset(`/${mode.discovery.artwork}`) : null}
              imagePosition={imagePositionForMode[mode.id] ?? '50% 50%'}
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
                  >
                    {history.label ?? 'Run history'}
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
      <section aria-labelledby="recent-heading" class="home-recent">
        <div class="home-section-head">
          <h2 id="recent-heading" class="font-display home-section-title">Recent challenges</h2>
          <span class="home-section-meta">Last {recent.length} completed runs</span>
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
                  class="font-display block truncate text-base font-extrabold tracking-tight uppercase"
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
        <a href={staticAsset('/images/README.md')}>Full credits &amp; licenses</a>
      </p>
    </footer>
  </div>
</PageShell>

<style>
  .home-hero {
    position: relative;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-bottom: 1px solid var(--color-line-strong);
    background: linear-gradient(180deg, #05070b 0%, var(--color-background) 72%);
  }

  .home-stage-lights {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
  }

  .home-light {
    position: absolute;
    width: 190px;
    height: 20px;
    background: linear-gradient(
      100deg,
      transparent 0%,
      rgb(255 246 232 / 0.85) 18%,
      rgb(255 246 232 / 0.45) 55%,
      transparent 82%
    );
    filter: blur(0.6px);
    transform: skewX(-28deg);
    opacity: 0.7;
  }

  .home-light-1 {
    top: 74px;
    left: 5%;
  }

  .home-light-2 {
    top: 128px;
    left: 37%;
    width: 150px;
    opacity: 0.45;
  }

  .home-light-3 {
    top: 92px;
    right: 16%;
    width: 215px;
  }

  .home-light-4 {
    top: 208px;
    left: 58%;
    width: 130px;
    opacity: 0.32;
  }

  .home-art {
    position: relative;
    order: 2;
    height: 14.5rem;
    overflow: hidden;
    -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 34%);
    mask-image: linear-gradient(to bottom, transparent 0%, #000 34%);
  }

  .home-art-glow {
    position: absolute;
    inset: 10% 0 0 30%;
    background: radial-gradient(
      closest-side,
      color-mix(in srgb, var(--color-primary) 17%, transparent) 0%,
      transparent 72%
    );
    pointer-events: none;
  }

  .home-art-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: brightness(0.94) contrast(1.05) saturate(0.96);
    animation: home-art-in 520ms ease both;
  }

  @keyframes home-art-in {
    from {
      opacity: 0;
      transform: scale(1.045);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .home-hero-inner {
    position: relative;
    z-index: 2;
    order: 1;
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 72rem;
    margin-inline: auto;
    padding: 1.75rem 1rem 2.5rem;
  }

  .home-topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1.5rem;
  }

  .home-wordmark {
    color: var(--color-foreground);
    font-family: var(--font-display);
    font-size: 1.65rem;
    font-weight: 800;
    font-style: italic;
    line-height: 1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .home-wordmark span {
    color: var(--color-primary);
  }

  .home-tabs {
    display: flex;
    gap: 0.15rem;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-mask-image: linear-gradient(to right, #000 88%, transparent 100%);
    mask-image: linear-gradient(to right, #000 88%, transparent 100%);
  }

  .home-tabs::-webkit-scrollbar {
    display: none;
  }

  .home-tab {
    position: relative;
    flex: none;
    min-height: 44px;
    padding: 0.8rem 0.85rem;
    border: 0;
    background: none;
    color: hsl(40 12% 72%);
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    font-weight: 600;
    letter-spacing: 0.01em;
    white-space: nowrap;
    cursor: pointer;
  }

  .home-tab:hover {
    color: var(--color-foreground);
  }

  .home-tab[aria-selected='true'] {
    color: var(--color-foreground);
    font-weight: 800;
    box-shadow: inset 0 -2px 0 var(--color-foreground);
  }

  .home-tab[aria-selected='true']::after {
    content: '';
    position: absolute;
    left: 10%;
    right: 10%;
    bottom: 1px;
    height: 14px;
    background: radial-gradient(
      ellipse at center,
      rgb(255 255 255 / 0.8) 0%,
      rgb(255 255 255 / 0.22) 48%,
      transparent 72%
    );
    filter: blur(1px);
    pointer-events: none;
  }

  .home-tab:focus-visible {
    outline: 2px solid var(--ui-focus);
    outline-offset: -2px;
    border-radius: var(--ui-control-radius-sm, 0.625rem);
  }

  .home-tab-badge {
    display: inline-block;
    width: 6px;
    height: 6px;
    margin-left: 6px;
    border-radius: 50%;
    background: var(--color-primary);
    vertical-align: middle;
  }

  .home-hero-copy {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1.15rem;
    max-width: 36rem;
    margin-top: 2rem;
  }

  .home-copy-anim {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1rem;
    animation: home-copy-in 380ms ease both;
  }

  @keyframes home-copy-in {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  .home-mode-tag {
    display: inline-block;
    padding: 0.32rem 0.62rem;
    border-radius: 3px;
    background: var(--color-primary);
    color: var(--color-primary-foreground);
    font-family: var(--font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.18em;
    text-transform: uppercase;
  }

  .home-mode-title {
    font-size: clamp(3.1rem, 9vw, 5.75rem);
    font-weight: 800;
    font-style: italic;
    line-height: 0.92;
    letter-spacing: 0;
    text-transform: uppercase;
    color: var(--color-foreground);
  }

  .home-highlights {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    color: var(--color-primary);
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 700;
    font-style: italic;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .home-highlight-sep {
    opacity: 0.55;
  }

  .home-mode-desc {
    max-width: 30rem;
    color: hsl(40 14% 84%);
    font-size: 1.0625rem;
    line-height: 1.5;
  }

  .home-mode-progress {
    padding-left: 0.65rem;
    border-left: 3px solid var(--color-primary);
    color: var(--color-accent);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    line-height: 1.5;
    text-transform: uppercase;
  }

  .home-hero-actions a.home-pill-cta {
    min-height: 3rem;
    padding: 0.45rem 1.2rem 0.45rem 0.5rem;
    border-radius: 999px;
    gap: 0.6rem;
    font-size: 0.95rem;
  }

  .home-hero-actions a.home-pill-ghost {
    min-height: 3rem;
    padding: 0.45rem 1.15rem;
    border: 1px solid rgb(255 255 255 / 0.3);
    border-radius: 999px;
    color: var(--color-foreground);
    font-size: 0.9rem;
  }

  .home-cta-icon {
    display: grid;
    flex: none;
    width: 1.8rem;
    height: 1.8rem;
    place-items: center;
    border-radius: 50%;
    background: var(--color-foreground);
    color: var(--color-primary);
  }

  .home-hero-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.65rem;
    margin-top: 0.25rem;
  }

  .home-hero-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    color: hsl(40 12% 78%);
    font-family: var(--font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.18em;
    text-transform: uppercase;
  }

  .home-hero-meta-dot {
    color: var(--color-primary);
  }

  .home-road {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px;
    max-width: 30rem;
  }

  .home-road-dot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 2px;
  }

  .home-road-label {
    margin-left: 0.5rem;
    color: hsl(40 12% 72%);
    font-family: var(--font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.18em;
    text-transform: uppercase;
  }

  .home-column {
    display: flex;
    flex-direction: column;
    gap: 2.75rem;
    max-width: 72rem;
    margin-inline: auto;
    padding: 2.25rem 1rem 0;
  }

  .home-section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
    padding-bottom: 0.65rem;
    border-bottom: 1px solid var(--color-line-soft);
  }

  .home-section-title {
    font-size: 1.35rem;
    font-weight: 800;
    letter-spacing: 0;
    text-transform: uppercase;
  }

  .home-section-meta {
    color: var(--color-muted-foreground);
    font-family: var(--font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    white-space: nowrap;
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
      padding: 2rem 1.5rem 3rem;
    }

    .home-column {
      padding: 2.75rem 1.5rem 0;
    }
  }

  @media (min-width: 900px) {
    .home-hero-inner {
      min-height: 35rem;
      padding-bottom: 3.5rem;
    }

    .home-hero-copy {
      margin-top: clamp(2.5rem, 7vh, 4.5rem);
    }

    .home-art {
      position: absolute;
      top: 0;
      right: 0;
      bottom: 0;
      left: auto;
      order: 0;
      width: min(47%, 660px);
      height: auto;
      -webkit-mask-image:
        linear-gradient(to right, transparent 0%, #000 26%),
        linear-gradient(to top, #000 76%, transparent 100%);
      mask-image:
        linear-gradient(to right, transparent 0%, #000 26%),
        linear-gradient(to top, #000 76%, transparent 100%);
      -webkit-mask-composite: source-in;
      mask-composite: intersect;
    }

    .home-tabs {
      -webkit-mask-image: none;
      mask-image: none;
    }
  }

  @media (max-width: 899px) {
    .home-tabs {
      flex-basis: 100%;
    }
  }

  @media (max-width: 480px) {
    .home-hero-inner {
      padding: 1.4rem 1rem 2rem;
    }

    .home-hero-copy {
      margin-top: 1.25rem;
    }

    .home-light {
      width: 120px;
    }

    .home-light-2,
    .home-light-4 {
      display: none;
    }
  }
</style>
