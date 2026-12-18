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

  function meterWidth(rating: (typeof allRatings)[number]): string {
    const scale = rating.cap ?? 100;
    const ratio = scale <= 0 ? 0 : rating.value / scale;
    return `${String(Math.min(100, Math.max(0, ratio * 100)))}%`;
  }
</script>

<div data-hl-destination="player">
  <Panel as="section" padding="none" class="overflow-hidden" aria-label="Current athlete">
    <div class="grid sm:grid-cols-[13rem_minmax(0,1fr)]">
      <div class="hl-visual relative min-h-44 rounded-none border-0">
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
        <p class="hl-kick hl-kick--sans">Your player · {view.positionLabel}</p>
        <h2 class="hl-title hl-title--sm" style="margin-top:0">{view.displayName}</h2>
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
        {#if topRating !== null}
          <dl class="hl-facts mt-3 sm:grid-cols-3" aria-label="Rating headlines">
            <div>
              <dt>Top rating</dt>
              <dd>
                {topRating.label} <strong class="text-[var(--hl-gold)]">{topRating.value}</strong>
              </dd>
            </div>
            {#if roomiestRating !== null}
              <div>
                <dt>Most room to grow</dt>
                <dd>
                  {roomiestRating.rating.label}
                  <strong class="text-[var(--hl-gold)]">+{roomiestRating.room} to cap</strong>
                </dd>
              </div>
            {/if}
            {#if allRatings.some((rating) => rating.cap !== null)}
              <div>
                <dt>At cap</dt>
                <dd><strong>{atCapCount}</strong> of {allRatings.length} skills</dd>
              </div>
            {/if}
          </dl>
        {/if}
        {#if view.ratingGroups.length === 0}
          <p class="hl-note">No committed ratings are saved for this athlete yet.</p>
        {:else}
          <div class="mt-3 grid gap-5">
            {#each view.ratingGroups as group (group.id)}
              <section aria-label={group.label}>
                <h4 class="hl-kick">{group.label}</h4>
                <div class="hl-scroll mt-2">
                  <HoopLegacyDataTable
                    variant="player"
                    caption={`${group.label} ratings and development caps`}
                    headers={['Attribute', 'Rating', 'Cap', 'Room to grow']}
                  >
                    {#each group.ratings as rating (rating.label)}
                      <tr>
                        <th scope="row">{rating.label}</th>
                        <td>{rating.value}</td>
                        <td>
                          {rating.cap === null ? '—' : rating.cap}
                          {#if rating.note !== null}
                            <span class="hl-muted"> {rating.note}</span>
                          {/if}
                        </td>
                        <td>
                          <span class="flex items-center gap-2">
                            <span class="hl-meter min-w-16 flex-1" aria-hidden="true">
                              <span
                                style:width={meterWidth(rating)}
                                style:background={rating.cap !== null && rating.value >= rating.cap
                                  ? 'var(--hl-gold)'
                                  : undefined}
                              ></span>
                            </span>
                            {#if rating.cap === null}
                              <span class="hl-muted text-xs">No cap saved</span>
                            {:else if rating.cap - rating.value > 0}
                              <span class="text-xs">+{rating.cap - rating.value} to cap</span>
                            {:else}
                              <span class="text-xs font-bold text-[var(--hl-gold)]">At cap</span>
                            {/if}
                          </span>
                        </td>
                      </tr>
                    {/each}
                  </HoopLegacyDataTable>
                </div>
              </section>
            {/each}
          </div>
        {/if}
      </Panel>

      {#if view.developmentRecap}
        <HoopLegacyDevelopmentPanel recap={view.developmentRecap} />
      {/if}
    </div>

    <aside>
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
