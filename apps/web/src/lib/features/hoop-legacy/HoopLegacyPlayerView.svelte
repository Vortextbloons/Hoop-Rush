<script lang="ts">
  import type { HoopLegacyRiseRatingKeyFacts } from '@hoop-rush/data-contracts';
  import PortraitFace from '#lib/components/PortraitFace.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { HoopLegacyPlaystyleTendencyKey } from '@hoop-rush/data-contracts';
  import HoopLegacyCapBreakerPanel from './HoopLegacyCapBreakerPanel.svelte';
  import HoopLegacyDevelopmentPanel from './HoopLegacyDevelopmentPanel.svelte';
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

<div class="hl-player" data-hl-destination="player">
  <Panel as="section" padding="none" class="hl-player-hero" aria-label="Current athlete">
    <div class="hl-player-portrait">
      <PortraitFace
        portraitId={view.portrait.id ?? null}
        franchiseId={view.team.id || null}
        size="xl"
        class="hl-player-face"
        fallbackInitials={view.portrait.initials || 'HL'}
      />
      <span class="hl-player-ovr" aria-label={`${String(view.overall)} overall`}>
        <strong>{view.overall}</strong>
        <span>OVR</span>
      </span>
    </div>
    <div class="hl-player-copy">
      <p class="hl-kicker">Your player · {view.positionLabel}</p>
      <h2>{view.displayName}</h2>
      <p class="hl-player-meta">
        Age {view.age} · {view.team.label}
        {#if view.potentialLabel !== null}
          · {view.potentialLabel}
        {/if}
      </p>
      <div class="hl-player-facts">
        <div><span>Development plan</span><strong>{view.planLabel ?? 'Not set'}</strong></div>
        <div>
          <span>Banked points</span>
          <strong
            >{view.bankedPoints === null ? 'Not tracked in this save' : view.bankedPoints}</strong
          >
        </div>
      </div>
      <p class="hl-player-note">{view.planNote}</p>
      {#if view.buildNote !== null}
        <Badge tone="neutral">{view.buildNote}</Badge>
      {/if}
    </div>
  </Panel>

  <div class="hl-player-grid">
    <div class="hl-player-main">
      <Panel as="section" padding="md" class="hl-ratings" aria-label="Effective ratings">
        <div class="hl-panel-head">
          <div>
            <p class="hl-kicker">Current build</p>
            <h3>Effective ratings</h3>
          </div>
          <Badge tone="accent">{view.ratingGroups.length} areas</Badge>
        </div>
        <p class="hl-panel-note">{view.capsNote}</p>
        {#if topRating !== null}
          <dl class="hl-rating-headlines" aria-label="Rating headlines">
            <div>
              <dt>Top rating</dt>
              <dd>
                {topRating.label} <strong>{topRating.value}</strong>
              </dd>
            </div>
            {#if roomiestRating !== null}
              <div>
                <dt>Most room to grow</dt>
                <dd>
                  {roomiestRating.rating.label}
                  <strong>+{roomiestRating.room} to cap</strong>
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
          <p class="hl-ratings-empty">No committed ratings are saved for this athlete yet.</p>
        {:else}
          <div class="hl-ratings-scroll">
            {#each view.ratingGroups as group (group.id)}
              <section class="hl-rating-group" aria-label={group.label}>
                <h4>{group.label}</h4>
                <table>
                  <caption class="sr-only">{group.label} ratings and development caps</caption>
                  <thead>
                    <tr>
                      <th scope="col">Attribute</th>
                      <th scope="col">Rating</th>
                      <th scope="col">Cap</th>
                      <th scope="col">Room to grow</th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each group.ratings as rating (rating.label)}
                      <tr>
                        <th scope="row">{rating.label}</th>
                        <td>{rating.value}</td>
                        <td>
                          {rating.cap === null ? '—' : rating.cap}
                          {#if rating.note !== null}
                            <span class="hl-cap-note">{rating.note}</span>
                          {/if}
                        </td>
                        <td class="hl-growth-cell">
                          <span class="hl-growth-meter" aria-hidden="true">
                            <span
                              class="hl-growth-fill"
                              data-at-cap={rating.cap !== null && rating.value >= rating.cap}
                              style:width={meterWidth(rating)}
                            ></span>
                          </span>
                          {#if rating.cap === null}
                            <span class="hl-growth-text">No cap saved</span>
                          {:else if rating.cap - rating.value > 0}
                            <span class="hl-growth-text">+{rating.cap - rating.value} to cap</span>
                          {:else}
                            <span class="hl-growth-text">At cap</span>
                          {/if}
                        </td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </section>
            {/each}
          </div>
        {/if}
      </Panel>

      {#if view.developmentRecap}
        <HoopLegacyDevelopmentPanel recap={view.developmentRecap} />
      {/if}
    </div>

    <aside class="hl-player-rail">
      <Panel as="section" padding="md" aria-label="Progression history">
        <div class="hl-panel-head">
          <div>
            <p class="hl-kicker">Progression</p>
            <h3>By season</h3>
          </div>
        </div>
        <p class="hl-panel-note">{view.historyNote}</p>
        {#if view.history.length > 0}
          <div class="hl-history-scroll">
            <table>
              <caption class="sr-only">Ratings by completed season</caption>
              <thead>
                <tr>
                  <th scope="col">Season</th>
                  <th scope="col">OVR</th>
                  <th scope="col">GP</th>
                  <th scope="col">PTS</th>
                </tr>
              </thead>
              <tbody>
                {#each view.history as row (row.seasonLabel)}
                  <tr>
                    <th scope="row">{row.seasonLabel}<span>{row.teamLabel}</span></th>
                    <td>{row.overall}</td>
                    <td>{row.gamesPlayed}</td>
                    <td>{row.pointsPerGame}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </Panel>
    </aside>
  </div>

  {#if view.playstyle || view.capBreakers !== null}
    <section class="hl-player-tools" aria-label="Play style and cap breaker tools">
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

<style>
  .hl-player {
    display: grid;
    gap: 1rem;
    margin-top: 1rem;
  }

  :global(.hl-player-hero) {
    display: grid;
    grid-template-columns: minmax(10rem, 15rem) minmax(0, 1fr);
    overflow: hidden;
    border-color: #2b4560;
    background:
      linear-gradient(120deg, color-mix(in srgb, var(--hl-blue) 12%, transparent), transparent 60%),
      var(--hl-panel);
  }

  .hl-player-portrait {
    position: relative;
    min-height: 15rem;
    overflow: hidden;
    border-right: 1px solid var(--hl-line);
    background: linear-gradient(180deg, var(--hl-surface-3), var(--hl-panel));
  }

  :global(.hl-player-face) {
    width: 100%;
    height: 15rem;
  }

  .hl-player-ovr {
    position: absolute;
    right: 0.6rem;
    bottom: 0.6rem;
    display: grid;
    justify-items: center;
    padding: 0.3rem 0.5rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 82%, transparent);
  }

  .hl-player-ovr strong {
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 1.6rem;
    font-weight: 900;
    line-height: 0.9;
  }

  .hl-player-ovr span {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    letter-spacing: 0.1em;
  }

  .hl-player-copy {
    display: grid;
    align-content: start;
    gap: 0.3rem;
    min-width: 0;
    padding: 1.1rem 1.25rem;
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-player-copy h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.8rem, 4vw, 2.6rem);
    font-weight: 900;
    line-height: 0.95;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-player-meta {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .hl-player-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.4rem;
    margin-top: 0.5rem;
    padding-top: 0.65rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-player-facts > div {
    display: grid;
    gap: 0.1rem;
  }

  .hl-player-facts span {
    color: var(--hl-muted);
    font-size: 0.6rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-player-facts strong {
    font-size: 0.8rem;
  }

  .hl-player-note {
    max-width: 42rem;
    margin: 0.35rem 0 0;
    color: var(--hl-muted);
    font-size: 0.74rem;
    line-height: 1.5;
  }

  .hl-player-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.55fr) minmax(16rem, 0.8fr);
    align-items: start;
    gap: 1rem;
  }

  .hl-player-main,
  .hl-player-rail {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }

  .hl-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hl-panel-head h3 {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hl-panel-note {
    margin: 0.5rem 0 0;
    color: var(--hl-muted);
    font-size: 0.7rem;
    line-height: 1.45;
  }

  .hl-ratings-scroll,
  .hl-history-scroll {
    margin-top: 0.8rem;
    overflow-x: auto;
  }

  .hl-rating-group h4 {
    margin: 0.7rem 0 0.25rem;
    color: var(--hl-gold);
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hl-rating-group:first-child h4 {
    margin-top: 0;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--font-mono);
    font-size: 0.74rem;
    white-space: nowrap;
  }

  th,
  td {
    padding: 0.28rem 0.35rem;
    text-align: right;
  }

  thead th {
    border-bottom: 1px solid var(--hl-line);
    color: var(--hl-muted);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  tbody th {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.72rem;
    font-weight: 600;
    text-align: left;
  }

  tbody td {
    color: var(--hl-paper);
    font-weight: 700;
  }

  tbody tr + tr {
    border-top: 1px solid color-mix(in srgb, var(--hl-line) 65%, transparent);
  }

  .hl-cap-note {
    margin-left: 0.3rem;
    color: var(--hl-gold);
    font-family: var(--font-sans);
    font-size: 0.58rem;
    font-weight: 700;
  }

  .hl-history-scroll tbody th span {
    display: block;
    color: var(--hl-muted);
    font-size: 0.6rem;
  }

  .hl-rating-headlines {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem 1.4rem;
    margin: 0.8rem 0 0;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-navy) 42%, transparent);
  }

  .hl-rating-headlines > div {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hl-rating-headlines dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.55rem;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hl-rating-headlines dd {
    margin: 0;
    color: var(--hl-paper);
    font-family: var(--font-sans);
    font-size: 0.76rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .hl-rating-headlines dd strong {
    color: var(--hl-gold);
    font-variant-numeric: tabular-nums;
  }

  .hl-growth-cell {
    min-width: 8.5rem;
    text-align: left;
  }

  .hl-growth-meter {
    display: block;
    height: 0.32rem;
    margin-bottom: 0.22rem;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--hl-navy) 72%, var(--hl-line));
  }

  .hl-growth-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-focus));
    transition: width 200ms ease;
  }

  .hl-growth-fill[data-at-cap='true'] {
    background: linear-gradient(90deg, var(--hl-blue), var(--hl-gold));
  }

  .hl-growth-text {
    color: var(--hl-muted);
    font-family: var(--font-sans);
    font-size: 0.62rem;
    font-weight: 600;
    white-space: normal;
  }

  .hl-player-tools {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }

  .hl-ratings-empty {
    margin: 0.85rem 0 0;
    padding: 0.75rem;
    border: 1px dashed var(--hl-line-strong);
    border-radius: 0.6rem;
    color: var(--hl-muted);
    font-size: 0.74rem;
    line-height: 1.45;
  }

  @media (max-width: 1000px) {
    .hl-player-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 560px) {
    :global(.hl-player-hero) {
      grid-template-columns: 7rem minmax(0, 1fr);
    }

    .hl-player-portrait {
      min-height: 9rem;
    }

    :global(.hl-player-face) {
      height: 9rem;
    }

    .hl-player-copy {
      padding: 0.8rem 0.9rem;
    }

    .hl-player-copy h2 {
      font-size: clamp(1.45rem, 7vw, 1.9rem);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-player * {
      transition: none;
    }
  }

  @media (max-width: 400px) {
    .hl-growth-cell {
      min-width: 7rem;
    }

    .hl-rating-headlines {
      gap: 0.45rem 0.9rem;
    }
  }
</style>
