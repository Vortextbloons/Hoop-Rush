<script lang="ts">
  import { resolveDynamicPath } from '#lib/paths.js';
  import type { ChallengeRun, HoopRushManifest } from '@hoop-rush/data-contracts';
  import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
  import type { ChallengePhase } from '@hoop-rush/application/challenge';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  import { buildChallengeCalendar } from './challenge-calendar.js';
  let {
    manifest,
    run,
    phase,
    error,
    modeLabel,
    draftHref,
    resultHref,
    onCancel,
    onResume,
  }: {
    manifest: HoopRushManifest | null;
    run: ChallengeRun;
    phase: ChallengePhase;
    error: string | null;
    modeLabel: string;
    draftHref: string;
    resultHref: string | null;
    onCancel: () => void;
    onResume: () => void;
  } = $props();
  function franchiseLabel(franchiseId: string | null): string {
    return franchiseId ? franchiseAbbreviation(franchiseId) : 'Mixed';
  }
  const record = $derived(run.aggregates.team);
  const latest = $derived(run.games.at(-1) ?? null);
  const calendar = $derived(buildChallengeCalendar(run));
  const latestOpponent = $derived.by(() => {
    if (!latest) return null;
    const entry = run.bracket.schedule[latest.gameNumber - 1];
    return run.bracket.opponents.find((o) => o.opponentId === entry?.opponentId) ?? null;
  });
  const franchise = $derived(
    manifest?.modernFranchiseSlots.find((e) => e.franchiseId === run.franchiseId) ?? null,
  );
  const latestOpponentSlot = $derived(
    latestOpponent && manifest
      ? (manifest.modernFranchiseSlots.find((e) => e.franchiseId === latestOpponent.teamId) ?? null)
      : null,
  );
  const latestResult = $derived(
    latest === null
      ? null
      : {
          won: latest.winner === 'home',
          label: latestOpponent?.displayName ?? 'Opponent',
          scoreLabel: `${String(latest.home.box.points)}–${String(latest.away.box.points)}`,
        },
  );
  $effect(() => {
    if (typeof document === 'undefined') return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  });
</script>

<div
  class="fixed inset-0 z-50 overflow-x-hidden overflow-y-auto overscroll-none bg-background [scrollbar-gutter:stable]"
>
  <div
    class="mx-auto flex w-full max-w-4xl flex-col px-3 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-10"
    style="padding-top: max(1.5rem, env(safe-area-inset-top)); padding-left: max(0.75rem, env(safe-area-inset-left)); padding-right: max(0.75rem, env(safe-area-inset-right));"
  >
    <p class="ui-label">
      {modeLabel} · {franchiseLabel(run.franchiseId)}
    </p>
    <h1 class="font-display mt-2 text-2xl font-extrabold tracking-tight uppercase sm:text-3xl">
      {#if phase === 'paused'}
        Paused
      {:else if phase === 'error'}
        Stopped
      {:else if phase === 'completing'}
        Saving results
      {:else}
        Playing
      {/if}
    </h1>

    <div
      class="mt-6 flex flex-col gap-4 border border-line-strong bg-card p-4 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center sm:p-5"
    >
      <div class="flex min-w-0 items-center gap-2 sm:gap-3">
        <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center">
          {#if franchise && manifest}
            <TeamLogo
              {manifest}
              franchiseId={franchise.franchiseId}
              teamExternalId={franchise.teamExternalId}
              alt=""
              className="h-7 w-7 sm:h-8 sm:w-8"
            />
          {/if}
        </span>
        <div class="min-w-0">
          <p
            class="font-display truncate text-sm font-extrabold tracking-tight uppercase sm:text-base"
          >
            {run.homeDisplayName}
          </p>
          <p class="font-mono text-xs text-muted-foreground">
            {franchiseLabel(run.franchiseId)}
          </p>
        </div>
      </div>
      <div class="flex flex-col items-center gap-1.5">
        <p
          class="font-mono flex items-baseline justify-center gap-2 text-4xl font-extrabold tracking-tight tabular-nums sm:text-5xl"
          role="group"
          aria-label={latest === null
            ? 'No games played yet'
            : `Latest score ${String(latest.home.box.points)} to ${String(latest.away.box.points)}`}
        >
          <span
            class="inline-block w-[3ch] text-right {latest?.winner === 'home'
              ? 'text-primary'
              : 'text-muted-foreground'}"
          >
            {latest?.home.box.points ?? '–'}
          </span>
          <span class="text-muted-foreground" aria-hidden="true">–</span>
          <span
            class="inline-block w-[3ch] text-left {latest?.winner === 'away'
              ? 'text-primary'
              : 'text-muted-foreground'}"
          >
            {latest?.away.box.points ?? '–'}
          </span>
        </p>
        <p
          class="rounded-full border border-border px-3 py-1 text-center font-mono text-xs tabular-nums uppercase"
        >
          Game {run.games.length} · {record?.wins ?? 0}–{record?.losses ?? 0}
        </p>
      </div>
      <div class="flex min-w-0 items-center justify-end gap-2 sm:gap-3">
        <div class="min-w-0 text-right">
          <p
            class="font-display truncate text-sm font-extrabold tracking-tight uppercase sm:text-base"
          >
            {latestOpponent?.displayName ?? 'Waiting for the first tip…'}
          </p>
          <p class="font-mono truncate text-xs text-muted-foreground">
            {latestOpponent?.seasonKey ?? 'Medium difficulty'}
          </p>
        </div>
        <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center">
          {#if latestOpponent && latestOpponentSlot && manifest}
            <TeamLogo
              {manifest}
              franchiseId={latestOpponent.teamId}
              teamExternalId={latestOpponentSlot.teamExternalId}
              alt=""
              className="h-7 w-7 sm:h-8 sm:w-8"
            />
          {/if}
        </span>
      </div>
    </div>

    <div class="mt-6">
      <SeasonSimSurface
        eyebrow={modeLabel}
        title="Season schedule"
        metrics={[
          {
            label: 'Record',
            value: `${String(record?.wins ?? 0)}–${String(record?.losses ?? 0)}`,
          },
          { label: 'Played', value: `${String(run.games.length)} / 82` },
        ]}
        statusLabel={calendar.nextGame === null
          ? 'Season complete'
          : `Game ${String(calendar.nextGame.gameNumber)} of 82`}
        months={calendar.months}
        games={calendar.games}
        label="82-game schedule"
        simulating={phase === 'running'}
        onStop={phase === 'running' ? onCancel : undefined}
        stopLabel="Pause"
        {latestResult}
      >
        {#snippet simActions()}
          {#if phase === 'paused'}
            <Button class="min-h-11" onclick={onResume}>Resume</Button>
            <ActionLink tone="secondary" href={resolveDynamicPath(draftHref)}>
              Leave the challenge
            </ActionLink>
          {:else if phase === 'error' && error}
            <Button class="min-h-11" onclick={onResume}>Retry</Button>
            <ActionLink tone="secondary" href={resolveDynamicPath(resultHref ?? draftHref)}>
              View progress so far
            </ActionLink>
          {/if}
        {/snippet}
      </SeasonSimSurface>
    </div>

    {#if phase === 'error' && error}
      <p class="mt-4 text-sm text-destructive" role="alert">
        Couldn't finish the run. Try again. <span class="text-muted-foreground">{error}</span>
      </p>
    {/if}
  </div>
</div>
