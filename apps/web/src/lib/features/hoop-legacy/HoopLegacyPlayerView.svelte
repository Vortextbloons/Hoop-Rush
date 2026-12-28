<script lang="ts">
  import type { HoopLegacyRiseRatingKeyFacts } from '@hoop-rush/data-contracts';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { HoopLegacyPlaystyleTendencyKey } from '@hoop-rush/data-contracts';
  import HoopLegacyCapBreakerPanel from './HoopLegacyCapBreakerPanel.svelte';
  import HoopLegacyDataTable from './HoopLegacyDataTable.svelte';
  import HoopLegacyDevelopmentPanel from './HoopLegacyDevelopmentPanel.svelte';
  import HoopLegacyOverallChip from './HoopLegacyOverallChip.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
  import HoopLegacyPlaystylePanel from './HoopLegacyPlaystylePanel.svelte';
  import type {
    HoopLegacyPlayerDestinationView,
    HoopLegacyViewAction,
  } from './hoop-legacy-view.js';

  let {
    view,
    onClaimCapBreaker = () => undefined,
    onSelectCapBreakerGrant = () => undefined,
    onSelectCapBreakerRating = () => undefined,
    onSpendCapBreaker = () => undefined,
    onRetryCapBreaker = () => undefined,
    onPlaystyleTendencyChange = () => undefined,
    onClearPlaystyleTendency = () => undefined,
    onSavePlaystyle = () => undefined,
    onRetryPlaystyle = () => undefined,
  }: {
    readonly view: HoopLegacyPlayerDestinationView;
    readonly onClaimCapBreaker?: HoopLegacyViewAction;
    readonly onSelectCapBreakerGrant?: (grantId: string) => void;
    readonly onSelectCapBreakerRating?: (rating: HoopLegacyRiseRatingKeyFacts) => void;
    readonly onSpendCapBreaker?: HoopLegacyViewAction;
    readonly onRetryCapBreaker?: HoopLegacyViewAction;
    readonly onPlaystyleTendencyChange?: (
      key: HoopLegacyPlaystyleTendencyKey,
      value: number,
    ) => void;
    readonly onClearPlaystyleTendency?: (key: HoopLegacyPlaystyleTendencyKey) => void;
    readonly onSavePlaystyle?: HoopLegacyViewAction;
    readonly onRetryPlaystyle?: HoopLegacyViewAction;
  } = $props();

  const allRatings = $derived(view.ratingGroups.flatMap((group) => group.ratings));
  const topRating = $derived(
    allRatings.length === 0
      ? null
      : allRatings.reduce((best, rating) => (rating.value > best.value ? rating : best)),
  );
  const roomiestRating = $derived.by(() => {
    let best: (typeof allRatings)[number] | null = null;
    let bestRoom = 0;
    for (const rating of allRatings) {
      if (rating.cap === null) continue;
      const room = rating.cap - rating.value;
      if (room > bestRoom) {
        best = rating;
        bestRoom = room;
      }
    }
    return best === null ? null : { rating: best, room: bestRoom };
  });
  const atCapCount = $derived(
    allRatings.filter((rating) => rating.cap !== null && rating.value >= rating.cap).length,
  );

  function clampPercent(value: number): number {
    return Math.min(100, Math.max(0, value));
  }

  function ratingFill(rating: (typeof allRatings)[number]): string {
    return `${String(clampPercent(rating.value))}%`;
  }

  function capTick(rating: (typeof allRatings)[number]): string | null {
    return rating.cap === null ? null : `${String(clampPercent(rating.cap))}%`;
  }

  function ratingRoomLabel(rating: (typeof allRatings)[number]): string {
    if (rating.cap === null) return '—';
    const room = rating.cap - rating.value;
    return room > 0 ? `+${String(room)} to cap` : 'At cap';
  }
</script>

<div class="hl-enter" data-hl-destination="player">
  <Panel
    as="section"
    padding="none"
    class="hl-game-hero overflow-hidden"
    aria-label="Current athlete"
  >
    <div class="grid sm:grid-cols-[17rem_minmax(0,1fr)]">
      <div class="hl-visual relative min-h-56 rounded-none border-0">
        <PortraitFace
          portraitId={view.portrait.id ?? null}
          franchiseId={view.team.id || null}
          size="fill"
          class="absolute inset-0 h-full w-full"
          fallbackInitials={view.portrait.initials || 'HL'}
        />
        <HoopLegacyOverallChip
          overall={view.overall}
          variant="player"
          ariaLabel={`${String(view.overall)} overall`}
        />
      </div>
      <div class="grid content-center gap-2 p-5">
        <p class="hl-kick hl-kick--sans">MyCAREER · My Player · {view.positionLabel}</p>
        <h2 class="hl-title" style="margin-top:0">{view.displayName}</h2>
        <p class="hl-muted text-sm">
          Age {view.age} · {view.team.label}
          {#if view.potentialLabel !== null}
            · {view.potentialLabel}
          {/if}
        </p>
        <dl class="hl-facts hl-facts--rows mt-2 max-w-md">
          <div>
            <dt>Development plan</dt>
            <dd>{view.planLabel ?? 'Not set'}</dd>
          </div>
          <div>
            <dt>Banked points</dt>
            <dd>{view.bankedPoints === null ? 'Not tracked in this save' : view.bankedPoints}</dd>
          </div>
        </dl>
        <p class="hl-note" style="margin-top:0.3rem">{view.planNote}</p>
        {#if view.buildNote !== null}
          <div><Badge tone="neutral">{view.buildNote}</Badge></div>
        {/if}
        {#if allRatings.length > 0}
          <dl class="hl-stat-grid mt-4" aria-label="Rating headlines">
            {#if topRating !== null}
              <div>
                <dt>Top rating</dt>
                <dd>{topRating.value}</dd>
                <span class="hl-muted truncate text-xs">{topRating.label}</span>
              </div>
            {/if}
            {#if roomiestRating !== null}
              <div>
                <dt>Most room</dt>
                <dd>+{roomiestRating.room}</dd>
                <span class="hl-muted truncate text-xs">{roomiestRating.rating.label}</span>
              </div>
            {/if}
            {#if allRatings.some((rating) => rating.cap !== null)}
              <div>
                <dt>At cap</dt>
                <dd>{atCapCount}<span class="hl-muted text-sm"> / {allRatings.length}</span></dd>
                <span class="hl-muted text-xs">skills</span>
              </div>
            {/if}
          </dl>
        {/if}
      </div>
    </div>
  </Panel>

  <div class="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
    <div class="grid min-w-0 gap-4">
      <Panel as="section" padding="md" aria-label="Effective ratings">
        <HoopLegacyPanelHead
          kicker="Current build"
          title="Effective ratings"
          badgeTone="accent"
          badgeLabel={`${view.ratingGroups.length} areas`}
        />
        <p class="hl-note" style="margin-top:0.4rem">{view.capsNote}</p>
        {#if view.ratingGroups.length === 0}
          <p class="hl-note">No committed ratings are saved for this athlete yet.</p>
        {:else}
          {#if view.ratingGroups.length > 1}
            <nav class="hl-attrs-nav mt-3" aria-label="Attribute categories">
              {#each view.ratingGroups as group (group.id)}
                <a href={`#hl-player-group-${group.id}`}>{group.label}</a>
              {/each}
            </nav>
          {/if}
          <div class="mt-4 grid items-start gap-4 xl:grid-cols-2">
            {#each view.ratingGroups as group (group.id)}
              <section
                id={`hl-player-group-${group.id}`}
                class="hl-anchor hl-attr-group"
                aria-labelledby={`hl-player-group-${group.id}-title`}
              >
                <header class="hl-attr-group-head">
                  <h4 id={`hl-player-group-${group.id}-title`}>{group.label}</h4>
                  <span class="hl-muted text-xs">
                    {group.ratings.length} attributes
                  </span>
                </header>
                <ul class="hl-attr-list">
                  {#each group.ratings as rating (rating.label)}
                    {@const capped = rating.cap !== null && rating.value >= rating.cap}
                    {@const tick = capTick(rating)}
                    <li class="hl-attr-row" data-capped={capped}>
                      <span class="hl-attr-name">
                        {rating.label}
                        {#if rating.note !== null}
                          <small>{rating.note}</small>
                        {/if}
                      </span>
                      <span class="hl-attr-value">{rating.value}</span>
                      <span class="hl-attr-meter">
                        <span class="hl-meter" aria-hidden="true">
                          <span
                            style:width={ratingFill(rating)}
                            style:background={capped ? 'var(--hl-gold)' : undefined}
                          ></span>
                          {#if tick !== null}
                            <span class="hl-meter-cap" style:left={tick}></span>
                          {/if}
                        </span>
                      </span>
                      <span class="hl-attr-cap" data-capped={capped}>
                        {ratingRoomLabel(rating)}
                      </span>
                    </li>
                  {/each}
                </ul>
              </section>
            {/each}
          </div>
        {/if}
      </Panel>

      {#if view.developmentRecap}
        <HoopLegacyDevelopmentPanel recap={view.developmentRecap} />
      {/if}
    </div>

    <aside class="min-w-0 lg:sticky lg:top-[5.25rem]">
      <Panel as="section" padding="md" aria-label="Progression history">
        <HoopLegacyPanelHead kicker="Progression" title="By season" />
        <p class="hl-note" style="margin-top:0.4rem">{view.historyNote}</p>
        {#if view.history.length > 0}
          <div class="hl-scroll mt-2">
            <HoopLegacyDataTable
              variant="player"
              caption="Ratings by completed season"
              headers={['Season', 'OVR', 'GP', 'PTS']}
            >
              {#each view.history as row (row.seasonLabel)}
                <tr>
                  <th scope="row">{row.seasonLabel}<span>{row.teamLabel}</span></th>
                  <td>{row.overall}</td>
                  <td>{row.gamesPlayed}</td>
                  <td>{row.pointsPerGame}</td>
                </tr>
              {/each}
            </HoopLegacyDataTable>
          </div>
        {/if}
      </Panel>
    </aside>
  </div>

  {#if view.playstyle || view.capBreakers !== null}
    <section
      class="mt-4 grid items-start gap-4 lg:grid-cols-2"
      aria-label="Play style and cap breaker tools"
    >
      {#if view.playstyle}
        <HoopLegacyPlaystylePanel
          view={view.playstyle}
          onchange={onPlaystyleTendencyChange}
          onclear={onClearPlaystyleTendency}
          onsave={onSavePlaystyle}
          onretry={onRetryPlaystyle}
        />
      {/if}

      {#if view.capBreakers !== null}
        <HoopLegacyCapBreakerPanel
          view={view.capBreakers}
          onClaim={onClaimCapBreaker}
          onSelectGrant={onSelectCapBreakerGrant}
          onSelectRating={onSelectCapBreakerRating}
          onSpend={onSpendCapBreaker}
          onRetry={onRetryCapBreaker}
        />
      {/if}
    </section>
  {/if}
</div>
