<script lang="ts">
  import { Play, RefreshCw, Trophy } from '@lucide/svelte';
  import type { HoopLegacyRiseRatingKeyFacts } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { HoopLegacyUnsignedRecoveryView } from './hoop-legacy-unsigned-recovery-view.js';

  let {
    view,
    onSelectTeam,
    onSelectFocus,
    onAttempt,
    onAdvanceLeague,
    onRetry,
  }: {
    readonly view: HoopLegacyUnsignedRecoveryView;
    readonly onSelectTeam: (franchiseId: string) => void;
    readonly onSelectFocus: (rating: HoopLegacyRiseRatingKeyFacts) => void;
    readonly onAttempt: () => void;
    readonly onAdvanceLeague: () => void;
    readonly onRetry?: () => void;
  } = $props();

  function run(action: (() => void) | undefined): void {
    if (action !== undefined) action();
  }
</script>

<Panel as="section" padding="lg" class="hl-recovery" aria-label="Unsigned recovery tryouts">
  <div class="hl-recovery-head">
    <div>
      <p class="hl-kicker">Unsigned · staying in the league</p>
      <h2>{view.headline}</h2>
      <p>{view.description}</p>
    </div>
    <Badge tone="accent">
      {view.remainingAttempts} of {view.maxAttemptsPerSeason} tryouts left
    </Badge>
  </div>

  <p class="hl-recovery-player" role="status">{view.playerLabel}</p>
  <p class="hl-recovery-count">
    Used this season: {view.attemptsThisSeason} of {view.maxAttemptsPerSeason} ·{' '}
    {view.remainingAttempts}
    remaining
  </p>

  {#if view.openings.length > 0}
    <fieldset class="hl-recovery-fieldset" disabled={view.busy}>
      <legend>Choose a club with an opening</legend>
      {#each view.openings as opening (opening.franchiseId)}
        <label class="hl-recovery-opening" data-selected={opening.selected}>
          <input
            type="radio"
            name="hl-recovery-team"
            value={opening.franchiseId}
            checked={opening.selected}
            onchange={() => onSelectTeam(opening.franchiseId)}
          />
          <span class="hl-recovery-opening-copy">
            <strong>{opening.team.label}</strong>
            <span>
              {opening.rosterSize} on the roster · {opening.rosterSpots} opening{opening.rosterSpots ===
              1
                ? ''
                : 's'} · fit {opening.fit}
            </span>
            <span class="hl-recovery-muted">
              {opening.playersAheadAtPosition} healthier player{opening.playersAheadAtPosition === 1
                ? ''
                : 's'} ahead at your position
            </span>
          </span>
        </label>
      {/each}
    </fieldset>
  {:else}
    <p class="hl-recovery-empty">No club has an open roster spot right now.</p>
  {/if}

  <fieldset class="hl-recovery-fieldset" disabled={view.busy}>
    <legend>Choose the skill to work on</legend>
    <div class="hl-recovery-focus-grid">
      {#each view.focusRatings as focus (focus.rating)}
        <label
          class="hl-recovery-focus"
          data-selected={focus.selected}
          data-selectable={focus.selectable}
        >
          <input
            type="radio"
            name="hl-recovery-focus"
            value={focus.rating}
            checked={focus.selected}
            disabled={!focus.selectable}
            onchange={() => onSelectFocus(focus.rating)}
          />
          <span>
            <strong>{focus.label}</strong>
            <span>
              {focus.current} → cap {focus.cap}{focus.selectable
                ? ` · ${focus.headroom} to gain`
                : ' · at cap'}
            </span>
          </span>
        </label>
      {/each}
    </div>
    <p class="hl-recovery-muted">
      The tryout banks one point toward the chosen cap. Skills already at their cap cannot gain, so
      they are not selectable.
    </p>
  </fieldset>

  {#if view.attemptsExhaustedNote !== null}
    <p class="hl-recovery-note" role="status">{view.attemptsExhaustedNote}</p>
  {/if}

  <div class="hl-recovery-actions">
    <Button
      tone="primary"
      loading={view.busy}
      disabled={!view.canAttempt}
      onclick={() => run(onAttempt)}
    >
      <Trophy size={16} aria-hidden="true" />
      {view.busy
        ? view.busyLabel
        : view.selectedTeamLabel !== null && view.selectedFocusLabel !== null
          ? `Try out with the ${view.selectedTeamLabel} · work on ${view.selectedFocusLabel}`
          : 'Choose a club and a skill to try out'}
    </Button>
    <Button
      tone="secondary"
      disabled={!view.canAdvanceLeague || view.busy}
      onclick={() => run(onAdvanceLeague)}
    >
      <Play size={16} aria-hidden="true" />
      {view.advanceLeagueLabel}
    </Button>
  </div>
  <p class="hl-recovery-muted">{view.advanceLeagueNote}</p>

  {#if view.lastAttempt !== null}
    {@const last = view.lastAttempt}
    <div class="hl-recovery-last" data-outcome={last.earnedOffer ? 'offer' : 'declined'}>
      <div class="hl-recovery-last-head">
        <strong>
          Last tryout · {last.teamLabel} · {last.seasonLabel}
        </strong>
        <Badge tone={last.earnedOffer ? 'positive' : 'neutral'}>{last.outcomeLabel}</Badge>
      </div>
      <p>{last.focusLabel}: {last.changeLabel}</p>
      <p class="hl-recovery-muted">{last.evidenceLabel}</p>
      <p>{last.reason}</p>
      {#if view.earnedOfferLabel !== null}
        <p class="hl-recovery-earned">{view.earnedOfferLabel}</p>
      {/if}
    </div>
  {/if}

  {#if view.attempts.length > 1}
    <details class="hl-recovery-history">
      <summary>All saved tryouts ({view.attempts.length})</summary>
      <ul>
        {#each [...view.attempts].reverse() as attempt (attempt.attemptId)}
          <li>
            <strong>{attempt.outcomeLabel}</strong>
            <span>
              {attempt.teamLabel} · {attempt.seasonLabel} · {attempt.changeLabel}
            </span>
            <span class="hl-recovery-muted">{attempt.reason}</span>
          </li>
        {/each}
      </ul>
    </details>
  {/if}

  {#if view.error !== null}
    {@const recoveryError = view.error}
    <Alert tone="danger" title="The tryout did not finish">
      {recoveryError.message}
      {#snippet actions()}
        {#if recoveryError.recoverable && onRetry}
          <Button tone="primary" onclick={() => run(onRetry)}>
            <RefreshCw size={15} aria-hidden="true" />
            Try again
          </Button>
        {/if}
      {/snippet}
    </Alert>
  {/if}
</Panel>

<style>
  :global(.hl-recovery) {
    border-color: #2b4560;
    background:
      linear-gradient(150deg, color-mix(in srgb, var(--hl-blue) 10%, transparent), transparent 50%),
      var(--hl-panel);
  }

  .hl-recovery-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hl-recovery-head h2 {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 3vw, 2rem);
    font-weight: 900;
    line-height: 1;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-recovery-head p {
    max-width: 58ch;
    margin: 0.4rem 0 0;
    color: var(--hl-muted);
    font-size: 0.82rem;
    line-height: 1.5;
  }

  .hl-kicker {
    color: var(--hl-focus);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .hl-recovery-player {
    margin: 0.9rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.1rem;
    font-weight: 800;
  }

  .hl-recovery-count,
  .hl-recovery-note,
  .hl-recovery-empty {
    margin: 0.35rem 0 0;
    color: var(--hl-muted);
    font-size: 0.74rem;
    line-height: 1.5;
  }

  .hl-recovery-fieldset {
    display: grid;
    gap: 0.5rem;
    margin: 1rem 0 0;
    padding: 0;
    border: 0;
  }

  .hl-recovery-fieldset legend {
    margin-bottom: 0.3rem;
    color: var(--hl-paper);
    font-size: 0.8rem;
    font-weight: 700;
  }

  .hl-recovery-opening,
  .hl-recovery-focus {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hl-line);
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
    cursor: pointer;
  }

  .hl-recovery-opening[data-selected='true'],
  .hl-recovery-focus[data-selected='true'] {
    border-color: color-mix(in srgb, var(--hl-gold) 60%, var(--hl-line));
    background: color-mix(in srgb, var(--hl-gold) 8%, var(--hl-panel));
  }

  .hl-recovery-focus[data-selectable='false'] {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .hl-recovery-opening input,
  .hl-recovery-focus input {
    margin-top: 0.2rem;
    accent-color: var(--hl-gold);
  }

  .hl-recovery-opening-copy,
  .hl-recovery-focus span {
    display: grid;
    min-width: 0;
    gap: 0.08rem;
  }

  .hl-recovery-opening-copy strong,
  .hl-recovery-focus strong {
    color: var(--hl-paper);
    font-size: 0.82rem;
  }

  .hl-recovery-opening-copy span,
  .hl-recovery-focus span span {
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .hl-recovery-focus-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .hl-recovery-muted {
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .hl-recovery-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin-top: 1rem;
  }

  .hl-recovery-last {
    display: grid;
    gap: 0.3rem;
    margin-top: 1rem;
    padding: 0.75rem 0.85rem;
    border: 1px solid var(--hl-line);
    border-left: 3px solid var(--hl-muted);
    border-radius: 0.65rem;
    background: color-mix(in srgb, var(--hl-navy) 35%, transparent);
  }

  .hl-recovery-last[data-outcome='offer'] {
    border-left-color: var(--hl-gold);
  }

  .hl-recovery-last-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .hl-recovery-last p {
    margin: 0;
    color: var(--hl-paper);
    font-size: 0.76rem;
    line-height: 1.5;
  }

  .hl-recovery-last p.hl-recovery-muted,
  .hl-recovery-last p.hl-recovery-earned {
    color: var(--hl-muted);
  }

  .hl-recovery-earned {
    color: var(--hl-gold) !important;
    font-weight: 700;
  }

  .hl-recovery-history {
    margin-top: 0.8rem;
    color: var(--hl-muted);
    font-size: 0.74rem;
  }

  .hl-recovery-history summary {
    cursor: pointer;
    color: var(--hl-paper);
    font-weight: 700;
  }

  .hl-recovery-history ul {
    display: grid;
    gap: 0.4rem;
    margin: 0.5rem 0 0;
    padding-left: 1.1rem;
  }

  .hl-recovery-history li {
    display: grid;
    gap: 0.1rem;
  }

  @media (max-width: 760px) {
    .hl-recovery-focus-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 560px) {
    .hl-recovery-actions {
      display: grid;
      grid-template-columns: 1fr;
    }

    .hl-recovery-actions :global(.ui-btn) {
      width: 100%;
    }
  }
</style>
