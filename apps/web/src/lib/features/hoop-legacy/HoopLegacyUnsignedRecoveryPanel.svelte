<script lang="ts">
  import { Play, RefreshCw, Trophy } from '@lucide/svelte';
  import type { HoopLegacyRiseRatingKeyFacts } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyPanelHead from './HoopLegacyPanelHead.svelte';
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

<Panel as="section" padding="lg" aria-label="Unsigned recovery tryouts">
  <HoopLegacyPanelHead
    kicker="Unsigned · staying in the league"
    kickerClass="hl-kick"
    title={view.headline}
    level={2}
    titleVariant="recovery"
    roomy
    badgeTone="accent"
    badgeLabel={`${view.remainingAttempts} of ${view.maxAttemptsPerSeason} tryouts left`}
  >
    <p class="hl-copy">{view.description}</p>
  </HoopLegacyPanelHead>

  <p class="mt-3 font-semibold" role="status">{view.playerLabel}</p>
  <p class="hl-note" style="margin-top:0.3rem">
    Used this season: {view.attemptsThisSeason} of {view.maxAttemptsPerSeason} ·
    {view.remainingAttempts} remaining
  </p>

  {#if view.openings.length > 0}
    <fieldset class="hl-fset mt-4" disabled={view.busy}>
      <legend class="hl-legend">Choose a club with an opening</legend>
      {#each view.openings as opening (opening.franchiseId)}
        <label class="hl-opt hl-opt--row" data-selected={opening.selected}>
          <input
            type="radio"
            name="hl-recovery-team"
            value={opening.franchiseId}
            checked={opening.selected}
            onchange={() => onSelectTeam(opening.franchiseId)}
          />
          <span class="hl-opt-copy">
            <strong>{opening.team.label}</strong>
            <span class="hl-sub">
              {opening.rosterSize} on the roster · {opening.rosterSpots} opening{opening.rosterSpots ===
              1
                ? ''
                : 's'} · fit {opening.fit}
            </span>
            <span class="hl-muted text-sm">
              {opening.playersAheadAtPosition} healthier player{opening.playersAheadAtPosition === 1
                ? ''
                : 's'} ahead at your position
            </span>
          </span>
        </label>
      {/each}
    </fieldset>
  {:else}
    <p class="hl-note">No club has an open roster spot right now.</p>
  {/if}

  <fieldset class="hl-fset mt-5" disabled={view.busy}>
    <legend class="hl-legend">Choose the skill to work on</legend>
    <div class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
      {#each view.focusRatings as focus (focus.rating)}
        <label class="hl-opt" data-selected={focus.selected} data-selectable={focus.selectable}>
          <input
            type="radio"
            name="hl-recovery-focus"
            value={focus.rating}
            checked={focus.selected}
            disabled={!focus.selectable}
            onchange={() => onSelectFocus(focus.rating)}
          />
          <strong>{focus.label}</strong>
          <span class="hl-sub">
            {focus.current} → cap {focus.cap}{focus.selectable
              ? ` · ${focus.headroom} to gain`
              : ' · at cap'}
          </span>
        </label>
      {/each}
    </div>
    <p class="hl-muted text-sm">
      The tryout banks one point toward the chosen cap. Skills already at their cap cannot gain, so
      they are not selectable.
    </p>
  </fieldset>

  {#if view.attemptsExhaustedNote !== null}
    <p class="hl-note" role="status">{view.attemptsExhaustedNote}</p>
  {/if}

  <div class="hl-actions">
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
  <p class="hl-note">{view.advanceLeagueNote}</p>

  {#if view.lastAttempt !== null}
    {@const last = view.lastAttempt}
    <div class="hl-card mt-4" data-outcome={last.earnedOffer ? 'offer' : 'declined'}>
      <div class="hl-head gap-2">
        <strong>Last tryout · {last.teamLabel} · {last.seasonLabel}</strong>
        <Badge tone={last.earnedOffer ? 'positive' : 'neutral'}>{last.outcomeLabel}</Badge>
      </div>
      <p class="mt-2">{last.focusLabel}: {last.changeLabel}</p>
      <p class="hl-muted text-sm">{last.evidenceLabel}</p>
      <p class="mt-1">{last.reason}</p>
      {#if view.earnedOfferLabel !== null}
        <p class="mt-2 font-bold text-[var(--hl-positive)]">{view.earnedOfferLabel}</p>
      {/if}
    </div>
  {/if}

  {#if view.attempts.length > 1}
    <details class="mt-4">
      <summary class="cursor-pointer font-bold">All saved tryouts ({view.attempts.length})</summary>
      <ul class="hl-list mt-2">
        {#each [...view.attempts].reverse() as attempt (attempt.attemptId)}
          <li class="hl-row">
            <strong>{attempt.outcomeLabel}</strong>
            <span>{attempt.teamLabel} · {attempt.seasonLabel} · {attempt.changeLabel}</span>
            <span class="hl-muted text-sm">{attempt.reason}</span>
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
