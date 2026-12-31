<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { faceEntryFor, loadSharedArt, type SharedArt } from '#lib/assets/shared-art.js';
  import { initialsOf } from '#lib/branding.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import PlayerStatsTable from '#lib/components/PlayerStatsTable.svelte';
  import type { PlayerStatColumn } from '#lib/components/player-stats-table.js';
  import {
    ratioPct,
    perGameText,
    trueShootingPct,
    usagePct,
    usagePossessions,
  } from '#lib/format.js';
  import { gamecastBattleParticipantKindLabel } from './gamecast-battle-labels';
  import type {
    GamecastBattleParticipantLine,
    GamecastBattleSideBox,
  } from './gamecast-battle-view';

  let {
    boxes,
    localSide,
    perGame = false,
    games = 1,
    theme = 'havoc',
    teamIdentity,
  }: {
    boxes: readonly GamecastBattleSideBox[];
    localSide: 'home' | 'away';
    perGame?: boolean;
    games?: number;
    theme?: 'havoc' | 'duel';
    teamIdentity?: Snippet<['home' | 'away']>;
  } = $props();

  let sharedArt = $state.raw<SharedArt | null>(null);
  onMount(() => {
    let active = true;
    void loadSharedArt()
      .then((loaded) => {
        if (active) sharedArt = loaded;
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  });

  const orderedBoxes = $derived([
    ...boxes.filter((box) => box.side === localSide),
    ...boxes.filter((box) => box.side !== localSide),
  ]);

  function faceOf(line: GamecastBattleParticipantLine) {
    return sharedArt === null
      ? null
      : faceEntryFor(sharedArt, {
          playerId: line.sourcePlayerId,
          displayName: line.displayName,
        });
  }

  function statOf(value: number): string {
    return perGame ? perGameText(value, games) : String(value);
  }

  function labelOf(side: 'home' | 'away'): string {
    return side === localSide ? 'You' : 'Opponent';
  }

  function columnsFor(
    teamUsage: number,
  ): readonly PlayerStatColumn<GamecastBattleParticipantLine>[] {
    return [
      {
        key: 'role',
        label: 'Role',
        align: 'start',
        value: (line) => gamecastBattleParticipantKindLabel(line.kind),
        cellClass: 'ui-micro',
      },
      { key: 'points', label: 'Pts', value: (line) => statOf(line.points), cellClass: 'hm-pts' },
      {
        key: 'fieldGoalPct',
        label: 'FG%',
        value: (line) => ratioPct(line.fieldGoalsMade, line.fieldGoalsAttempted),
      },
      {
        key: 'freeThrowPct',
        label: 'FT%',
        value: (line) => ratioPct(line.freeThrowsMade, line.freeThrowsAttempted),
      },
      {
        key: 'trueShootingPct',
        label: 'TS%',
        value: (line) =>
          trueShootingPct(line.points, line.fieldGoalsAttempted, line.freeThrowsAttempted),
      },
      {
        key: 'usagePct',
        label: 'USG%',
        value: (line) =>
          usagePct(
            usagePossessions(line.fieldGoalsAttempted, line.freeThrowsAttempted, line.turnovers),
            teamUsage,
          ),
      },
      { key: 'rebounds', label: 'Reb', value: (line) => statOf(line.rebounds) },
      { key: 'assists', label: 'Ast', value: (line) => statOf(line.assists) },
      { key: 'steals', label: 'Stl', value: (line) => statOf(line.steals) },
      { key: 'blocks', label: 'Blk', value: (line) => statOf(line.blocks) },
      { key: 'turnovers', label: 'TO', value: (line) => statOf(line.turnovers) },
      { key: 'fouls', label: 'PF', value: (line) => statOf(line.fouls) },
    ];
  }

  const boxStats = $derived.by(() =>
    orderedBoxes.map((box) => {
      const teamUsage = box.lines.reduce(
        (total, line) =>
          total +
          usagePossessions(line.fieldGoalsAttempted, line.freeThrowsAttempted, line.turnovers),
        0,
      );
      return {
        box,
        topPoints: Math.max(0, ...box.lines.map((line) => line.points)),
        columns: columnsFor(teamUsage),
      };
    }),
  );
</script>

<div class="hm-boxes-container">
  <div class="hm-boxes" data-havoc-multiplayer-boxes data-theme={theme}>
    {#each boxStats as { box, topPoints, columns } (box.side)}
      <section
        class="hm-box"
        data-side={box.side}
        data-local={box.side === localSide}
        aria-label={`${labelOf(box.side)} box score`}
      >
        <header class="hm-box-head">
          <span class="hm-box-label" data-side={box.side}>
            {#if teamIdentity}{@render teamIdentity(box.side)}{:else}{labelOf(box.side)}{/if}
          </span>
          {#if box.bonusPoints !== 0}
            <span class="hm-box-bonus" data-negative={box.bonusPoints < 0}>
              Team bonus {box.bonusPoints > 0 ? `+${box.bonusPoints}` : box.bonusPoints}
            </span>
          {/if}
          <strong class="hm-box-score" data-negative={box.score < 0}>{statOf(box.score)}</strong>
        </header>
        <ul class="hm-box-cards" aria-label={`${labelOf(box.side)} player card stats`}>
          {#each box.lines as line (line.instanceId)}
            {@const face = faceOf(line)}
            <li
              data-kind={line.kind}
              data-top-scorer={topPoints > 0 && line.points === topPoints}
              data-negative={line.points < 0}
            >
              <div class="hm-box-card-head">
                <span class="hm-box-art">
                  {#if sharedArt !== null && face !== null}
                    <PlayerPortrait
                      player={face}
                      manifest={sharedArt.manifest}
                      size="sm"
                      fallbackInitials={initialsOf(line.displayName)}
                    />
                  {:else}
                    <span class="hm-box-art-initials" aria-hidden="true">
                      {initialsOf(line.displayName)}
                    </span>
                  {/if}
                </span>
                <span class="min-w-0 flex-1">
                  <span class="hm-box-card-name">{line.displayName}</span>
                  <span class="ui-micro block">
                    {line.slot} · {gamecastBattleParticipantKindLabel(line.kind)}
                  </span>
                </span>
                <strong class="hm-box-card-pts">{statOf(line.points)} PTS</strong>
              </div>
              <dl class="hm-box-card-grid">
                {#each columns as column (column.key)}
                  {#if column.key !== 'role' && column.key !== 'points'}
                    <div>
                      <dt>{column.label}</dt>
                      <dd>{column.value(line)}</dd>
                    </div>
                  {/if}
                {/each}
              </dl>
            </li>
          {/each}
        </ul>
        <div class="hm-box-scroll ui-stats-scroll">
          <PlayerStatsTable
            {columns}
            rows={box.lines}
            rowKey={(line) => line.instanceId}
            caption={`${labelOf(box.side)} participant lines`}
            tableClass="min-w-[38rem]"
            playerCellClass="ui-stats-player-cell"
            playerHeadCellClass="ui-stats-player-cell"
            rowAttributes={(line) => ({
              'data-kind': line.kind,
              'data-negative': String(line.points < 0),
              'data-top-scorer': String(topPoints > 0 && line.points === topPoints),
            })}
          >
            {#snippet identity(line)}
              {@const face = faceOf(line)}
              <span class="ui-stats-player">
                <span class="hm-box-art">
                  {#if sharedArt !== null && face !== null}
                    <PlayerPortrait
                      player={face}
                      manifest={sharedArt.manifest}
                      size="sm"
                      fallbackInitials={initialsOf(line.displayName)}
                    />
                  {:else}
                    <span class="hm-box-art-initials" aria-hidden="true">
                      {initialsOf(line.displayName)}
                    </span>
                  {/if}
                </span>
                <span class="ui-stats-player-text">
                  <span class="ui-stats-player-name">{line.displayName}</span>
                  <span class="ui-micro">{line.slot}</span>
                  {#if topPoints > 0 && line.points === topPoints}<span class="hm-top-scorer">
                      Top scorer
                    </span>{/if}
                </span>
              </span>
            {/snippet}
          </PlayerStatsTable>
        </div>
      </section>
    {/each}
  </div>
</div>

<style>
  .hm-boxes-container {
    container: havoc-boxes / inline-size;
    min-width: 0;
  }
  .hm-boxes {
    display: grid;
    gap: 12px;
    grid-template-columns: 1fr;
    --box-border: var(--h-line, var(--color-line-strong));
    --box-card: var(--h-surface-1, var(--color-surface-1));
    --box-head: transparent;
    --box-line: var(--h-line-soft, var(--color-line-soft));
    --box-muted: var(--h-muted-soft, var(--color-muted-foreground));
    --box-accent: var(--h-blue, var(--color-primary));
    --box-opponent: var(--color-opponent);
    --box-highlight: var(--h-gold, var(--color-primary));
  }
  .hm-boxes[data-theme='duel'] {
    --box-border: var(--color-line-soft);
    --box-card: var(--color-surface-1);
    --box-head: linear-gradient(
      180deg,
      color-mix(in srgb, var(--color-card) 92%, white 8%),
      var(--color-card)
    );
    --box-line: var(--color-line-soft);
    --box-muted: var(--color-muted-foreground);
    --box-accent: var(--color-primary);
    --box-opponent: var(--color-opponent);
    --box-highlight: var(--color-primary);
  }
  @container havoc-boxes (min-width: 76rem) {
    .hm-boxes {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
    }
  }
  .hm-box {
    min-width: 0;
    overflow: clip;
    border: 1px solid var(--box-border);
    border-radius: 16px;
    background: var(--box-card);
    --ui-stats-line: var(--box-line);
    --ui-stats-row-line: color-mix(in srgb, var(--box-line) 55%, transparent);
    --ui-stats-muted: var(--box-muted);
    --ui-stats-player-width: 13rem;
  }
  .hm-box-head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--box-line);
    background: var(--box-head);
  }
  .hm-box-label {
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 800;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .hm-box[data-local='true'] .hm-box-label {
    color: var(--box-accent);
  }
  .hm-box[data-local='false'] .hm-box-label {
    color: var(--box-opponent);
  }
  .hm-box-bonus {
    padding: 2px 8px;
    border: 1px solid var(--box-border);
    border-radius: 999px;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--box-highlight);
  }
  .hm-box-bonus[data-negative='true'] {
    color: var(--box-opponent);
  }
  .hm-box-score {
    margin-left: auto;
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
  }
  .hm-box-score[data-negative='true'] {
    color: var(--box-opponent);
  }
  .hm-box-cards {
    display: none;
    margin: 0;
    padding: 0.6rem;
    list-style: none;
  }
  .hm-box-cards li {
    display: grid;
    gap: 0.5rem;
    padding: 0.65rem;
    border: 1px solid var(--box-line);
    border-radius: 10px;
    background: color-mix(in srgb, var(--box-card) 82%, var(--box-line));
  }
  .hm-box-cards li + li {
    margin-top: 0.5rem;
  }
  .hm-box-cards li[data-top-scorer='true'] {
    border-color: var(--box-highlight);
  }
  .hm-box-card-head {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
  }
  .hm-box-art {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    flex-shrink: 0;
  }
  .hm-box-art :global(.player-face) {
    width: 100%;
    height: 100%;
    background: transparent;
    border-radius: 0;
  }
  .hm-box-art-initials {
    font-family: var(--font-display);
    font-size: 0.875rem;
    font-weight: 900;
    opacity: 0.5;
  }
  .hm-box-card-name {
    display: block;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 0.92rem;
    font-weight: 800;
    line-height: 1.1;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hm-box-card-pts {
    flex: none;
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hm-box-cards li[data-negative='true'] .hm-box-card-pts {
    color: var(--box-opponent);
  }
  .hm-box-card-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem 0.5rem;
    margin: 0;
    padding-top: 0.5rem;
    border-top: 1px solid var(--box-line);
  }
  .hm-box-card-grid dt {
    color: var(--box-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hm-box-card-grid dd {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  @container havoc-boxes (max-width: 760px) {
    .hm-box-scroll {
      display: none;
    }
    .hm-box-cards {
      display: grid;
    }
  }
  .hm-box :global(tbody tr[data-kind='replacement']) {
    background: color-mix(in srgb, var(--box-accent) 7%, transparent);
  }
  .hm-box :global(tbody tr[data-kind='clone']) {
    background: color-mix(in srgb, var(--box-opponent) 7%, transparent);
  }
  .hm-box :global(tbody tr[data-top-scorer='true']) {
    background: color-mix(in srgb, var(--box-highlight) 12%, transparent);
  }
  .hm-top-scorer {
    color: var(--box-highlight);
    font-size: 11px;
  }
  .hm-box :global(.hm-pts) {
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 800;
  }
  .hm-box :global(tbody tr[data-negative='true'] .hm-pts) {
    color: var(--box-opponent);
  }
</style>
