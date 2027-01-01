<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { Newspaper, RotateCcw, Stethoscope, TrendingUp } from '@lucide/svelte';
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import FranchiseUniverseBoxScoreDialog from './FranchiseUniverseBoxScoreDialog.svelte';
  import type { UniverseBoxScoreModalPayload } from './universe-box-score.js';
  import { teamMapOf, teamOf } from './universe-presentation-teams.js';
  import { appearanceWithTeamJersey, teamIdentityOf } from './universe-presentation.js';
  import { useUniverseController } from './universe-context.js';
  import type { UniverseSimRecap, SimRecapNote } from './universe-sim-recap.js';

  // Post-sim recap as a pop-up: the controller sets `recap` after a sim
  // batch when the batch should surface (see `simRecapShouldAutoShow`),
  // which opens the dialog over the hub; any close path (X, backdrop,
  // Escape, Continue) routes through `dismissSimRecap`. Deep-sim batches
  // that stay quiet park their recap in the controller for manual reopen
  // from the hub marquee instead.
  let { run, recap }: { run: UniverseState; recap: UniverseSimRecap | null } = $props();

  const controller = useUniverseController();

  const teamById = $derived(teamMapOf(run.teams));
  const results = $derived(recap?.results ?? []);
  const stretchPlayer = $derived(
    recap?.playerOfStretch ? (run.players.find((player) => player.playerId === recap.playerOfStretch?.playerId) ?? null) : null,
  );
  const wins = $derived(results.filter((result) => result.won).length);
  const losses = $derived(results.length - wins);

  function dismiss(): void {
    controller.dismissSimRecap();
  }

  let boxModal = $state<UniverseBoxScoreModalPayload | null>(null);
  function openGame(gameId: string): void {
    const game = run.season.games.find((entry) => entry.gameId === gameId);
    if (game === undefined) return;
    boxModal = {
      awayTeam: teamOf(teamById, game.awayTeamId),
      homeTeam: teamOf(teamById, game.homeTeamId),
      awayPoints: game.awayPoints,
      homePoints: game.homePoints,
      overtimePeriods: game.overtimePeriods ?? 0,
      gameLabel: `${run.seasonKey} · Regular season`,
      boxScore: game.boxScore ?? null,
      coachingNotes: game.coachingNotes ?? [],
    };
  }

  function linesOf(rows: readonly string[]): string[] {
    return [...rows];
  }

  function opponentTeamOf(gameId: string) {
    const game = run.season.games.find((entry) => entry.gameId === gameId);
    if (game === undefined) return null;
    const opponentId = game.homeTeamId === run.userTeamId ? game.awayTeamId : game.homeTeamId;
    return teamOf(teamById, opponentId);
  }
</script>

{#snippet noteRow(note: SimRecapNote, tone: 'ink' | 'muted')}
  {@const notePlayer = note.playerId === null ? null : (run.players.find((player) => String(player.playerId) === note.playerId) ?? null)}
  <div class="hs-recap-note">
    {#if notePlayer !== null}
      <span class="hs-recap-note-avatar">
        <PlayerPortrait
          playerId={notePlayer.playerId}
          displayName={notePlayer.displayName}
          appearance={appearanceWithTeamJersey(notePlayer)}
          variant="circle"
          size="fill"
        />
      </span>
    {:else if note.teamId !== null}
      <span class="hs-recap-note-logo" aria-hidden="true">
        <TeamLogo team={teamIdentityOf(teamOf(teamById, note.teamId))} seasonKey={run.seasonKey} size="sm" />
      </span>
    {/if}
    <p class={['m-0 min-w-0 text-[0.98rem] leading-snug', tone === 'ink' ? 'text-[var(--hs-ink)]' : 'text-[var(--hs-muted)]']}>
      {note.line}
    </p>
  </div>
{/snippet}

<DialogShell
  open={recap !== null}
  onOpenChange={(open) => {
    if (!open) dismiss();
  }}
  layout="sheet"
  grabHandle
  size="xl"
  width="min(46rem, calc(100vw - 2rem))"
  maxWidth="min(46rem, calc(100vw - 2rem))"
  contentClass="hs-dialog hs-theme hs-sim-recap-dialog"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close simulation recap"
  footerClass="hs-recap-footer"
>
  {#snippet header()}
    <div class="hs-recap-heading">
      <p class="hs-label m-0 text-[var(--hs-rim-text)]">Simulation recap · {run.seasonKey}</p>
      <Dialog.Title>
        <span class="hs-recap-title">
          Last {recap?.gamesSimulated ?? 0} game{recap?.gamesSimulated === 1 ? '' : 's'}
          {#if results.length > 0}
            <span class="hs-recap-record">{wins}–{losses}</span>
          {/if}
        </span>
      </Dialog.Title>
      <Dialog.Description class="sr-only">
        Results, standouts, and notes from the last {recap?.gamesSimulated ?? 0} simulated games.
        {#if recap?.seedLine}
          {recap.seedLine}.
        {/if}
      </Dialog.Description>
      {#if recap !== null}
        <div class="flex flex-wrap gap-1.5">
          <Badge tone="neutral">{recap.recordLine}</Badge>
          {#if recap.seedLine !== null}
            <Badge tone="accent">{recap.seedLine}</Badge>
          {/if}
        </div>
      {/if}
    </div>
  {/snippet}

  {#if recap !== null}
    <div class="hs-recap-body">
      {#if recap.results.length > 0}
        <div class="hs-recap-scorebug" role="group" aria-label="Game results in this stretch">
          {#each recap.results as result (result.gameId)}
            {@const opponentTeam = opponentTeamOf(result.gameId)}
            <button
              type="button"
              class="hs-recap-chip"
              data-won={result.won ? 'true' : undefined}
              aria-label={`${result.won ? 'Won' : 'Lost'} ${result.userPoints} to ${result.opponentPoints} against ${result.opponentAbbreviation}. View box score.`}
              onclick={() => openGame(result.gameId)}
            >
              <strong>{result.won ? 'W' : 'L'}</strong>
              {#if opponentTeam !== null}
                <span class="hs-recap-chip-logo" aria-hidden="true">
                  <TeamLogo team={teamIdentityOf(opponentTeam)} seasonKey={run.seasonKey} size="md" />
                </span>
              {/if}
              <span class="hs-recap-chip-opp">{result.opponentAbbreviation}</span>
              <span class="hs-recap-chip-score">{result.userPoints}–{result.opponentPoints}</span>
            </button>
          {/each}
        </div>
      {/if}

      <div class="hs-recap-highlights">
        {#if stretchPlayer !== null && recap.playerOfStretch !== null}
          <div class="hs-recap-player">
            <span class="hs-recap-portrait">
              <PlayerPortrait
                playerId={stretchPlayer.playerId}
                displayName={stretchPlayer.displayName}
                appearance={appearanceWithTeamJersey(stretchPlayer)}
                variant="circle"
                size="fill"
              />
            </span>
            <span class="min-w-0">
              <span class="hs-recap-player-label">Player of the stretch</span>
              <strong class="hs-recap-player-name">{stretchPlayer.displayName}</strong>
              <span class="hs-recap-player-line">
                {recap.playerOfStretch.pointsPerGame.toFixed(1)} PTS · {recap.playerOfStretch.reboundsPerGame.toFixed(1)} REB · {recap.playerOfStretch.assistsPerGame.toFixed(
                  1,
                )} AST
              </span>
            </span>
            <Button size="sm" tone="ghost" onclick={() => controller.openPlayerProfile(stretchPlayer.playerId)}>Profile</Button>
          </div>
        {/if}
        <div class="hs-recap-facts">
          {#if recap.biggestWinLine !== null}
            <span>{recap.biggestWinLine}</span>
          {/if}
          {#if recap.nextGameLine !== null}
            <span>{recap.nextGameLine}</span>
          {/if}
        </div>
      </div>

      <div class="hs-recap-notes">
        {#if recap.trending.length > 0}
          <section class="hs-recap-section" aria-label="Trending up">
            <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-good)]">
              <TrendingUp size={15} aria-hidden="true" /> Trending up
            </p>
            {#each recap.trending as note (note.line)}
              {@render noteRow(note, 'ink')}
            {/each}
          </section>
        {/if}

        {#if recap.rotation.length > 0}
          <section class="hs-recap-section" aria-label="Rotation">
            <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-rim-text)]">
              <RotateCcw size={15} aria-hidden="true" /> Rotation
            </p>
            {#each linesOf(recap.rotation) as line (line)}
              <p class="m-0 text-[0.98rem] leading-snug text-[var(--hs-muted)]">{line}</p>
            {/each}
          </section>
        {/if}

        {#if recap.medical.length > 0}
          <section class="hs-recap-section" aria-label="Medical">
            <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-warn)]">
              <Stethoscope size={15} aria-hidden="true" /> Medical
            </p>
            {#each recap.medical as note (note.line)}
              {@render noteRow(note, 'muted')}
            {/each}
          </section>
        {/if}

        {#if recap.aroundLeague.length > 0}
          <section class="hs-recap-section" aria-label="Around the league">
            <p class="hs-label m-0 inline-flex items-center gap-1.5 text-[var(--hs-rim-text)]">
              <Newspaper size={15} aria-hidden="true" /> Around the league
            </p>
            {#each recap.aroundLeague as note (note.line)}
              {@render noteRow(note, 'muted')}
            {/each}
          </section>
        {/if}

        {#if recap.offers.length > 0}
          <section class="hs-recap-section" aria-label="Trade inbox">
            <p class="hs-label m-0 text-[var(--hs-rim-text)]">Trade inbox</p>
            {#each recap.offers as note (note.line)}
              {@render noteRow(note, 'muted')}
            {/each}
          </section>
        {/if}

        {#if recap.attention.length > 0}
          <section class="hs-recap-section" aria-label="Needs attention">
            <p class="hs-label m-0 text-[var(--hs-warn)]">Needs attention</p>
            {#each recap.attention as note (note.line)}
              {@render noteRow(note, 'ink')}
            {/each}
          </section>
        {/if}
      </div>
    </div>
  {/if}

  {#snippet footer()}
    <Button tone="primary" onclick={dismiss}>Continue</Button>
  {/snippet}
</DialogShell>

<FranchiseUniverseBoxScoreDialog {run} {boxModal} onClose={() => (boxModal = null)} animate />

<style>
  .hs-recap-heading {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }
  .hs-recap-title {
    display: block;
    font-family: var(--hs-font-display);
    font-size: clamp(1.9rem, 5vw, 2.5rem);
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-recap-record {
    margin-left: 0.4rem;
    color: var(--hs-rim-text);
    font-variant-numeric: tabular-nums;
  }
  .hs-recap-body {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
    padding-top: 0.35rem;
  }
  /* Notes sections share a two-column grid on wider dialogs so the whole
     recap reads at a glance instead of scrolling through stacked blocks. */
  .hs-recap-notes {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.55rem 1.25rem;
    min-width: 0;
  }
  @media (min-width: 720px) {
    .hs-recap-notes {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .hs-recap-note {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-recap-note-avatar {
    display: block;
    flex: none;
    width: 2.6rem;
    height: 2.6rem;
    overflow: hidden;
    border-radius: 999px;
    border: 1px solid var(--hs-line-strong);
    background: var(--hs-surface-2);
  }
  .hs-recap-note-logo {
    display: inline-flex;
    flex: none;
    align-items: center;
  }
  /* Scorebug: every result in the batch as a tappable chip that opens its
     box score. Flat on the dialog surface — no band around the chips, so
     the dialog itself is the only box. */
  .hs-recap-scorebug {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr));
    gap: 0.55rem;
  }
  .hs-recap-chip {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-height: 3.4rem;
    padding: 0.5rem 0.75rem;
    border: none;
    border-radius: 0.5rem;
    background: color-mix(in oklab, var(--hs-bad) 14%, transparent);
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.95rem;
    text-align: left;
    cursor: pointer;
  }
  .hs-recap-chip-logo {
    display: inline-flex;
    flex: none;
    align-items: center;
  }
  .hs-recap-chip[data-won='true'] {
    background: color-mix(in oklab, var(--hs-good) 16%, transparent);
  }
  .hs-recap-chip strong {
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    line-height: 1;
  }
  .hs-recap-chip[data-won='true'] strong {
    color: var(--hs-good-ink);
  }
  .hs-recap-chip:not([data-won='true']) strong {
    color: var(--hs-bad-ink);
  }
  .hs-recap-chip-opp {
    font-family: var(--hs-font-display);
    font-size: 1.08rem;
    font-weight: 800;
    letter-spacing: 0.02em;
  }
  .hs-recap-chip-score {
    margin-left: auto;
    font-family: var(--hs-font-mono);
    font-size: 0.98rem;
    font-weight: 700;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-recap-chip:hover {
    filter: brightness(1.3);
  }
  .hs-recap-chip:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-recap-highlights {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: minmax(0, 1fr);
  }
  @media (min-width: 720px) {
    .hs-recap-highlights {
      grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
      align-items: center;
    }
    .hs-recap-facts {
      border-left: 1px solid var(--hs-line-soft);
      padding-left: 1rem;
    }
  }
  /* Flat on the dialog surface like the scorebug — portrait, name, and
     stat line only, no card around them. */
  .hs-recap-player {
    display: flex;
    align-items: center;
    gap: 0.9rem;
    min-width: 0;
  }
  .hs-recap-portrait {
    display: block;
    flex: none;
    width: 5rem;
    height: 5rem;
    overflow: hidden;
    border-radius: 999px;
    border: 2px solid color-mix(in oklab, var(--hs-rim) 45%, transparent);
    background: var(--hs-surface-2);
    box-shadow: 0 8px 20px rgb(0 0 0 / 0.35);
  }
  .hs-recap-player-label {
    display: block;
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--hs-rim-text);
  }
  .hs-recap-player-name {
    display: block;
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    overflow-wrap: break-word;
    color: var(--hs-ink);
  }
  .hs-recap-player-line {
    display: block;
    font-family: var(--hs-font-mono);
    font-size: 1rem;
    font-weight: 700;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-recap-facts {
    display: grid;
    gap: 0.35rem;
    font-family: var(--hs-font-mono);
    font-size: 0.98rem;
    line-height: 1.45;
    color: var(--hs-muted);
  }
  .hs-recap-section {
    display: grid;
    align-content: start;
    gap: 0.35rem;
    min-width: 0;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  /* Footer element is rendered by DialogShell, so these selectors must be
     global to reach it (the class name is unique to this dialog). */
  :global(.hs-recap-footer) {
    justify-content: flex-end;
  }
  :global(.hs-recap-footer .ui-btn) {
    min-height: 2.75rem;
    padding-inline: 1.4rem;
  }
</style>
