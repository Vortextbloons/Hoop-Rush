<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import { rewriteStandings } from '@hoop-rush/engine';
  import ConferenceStandingsTable from '#lib/components/basketball/ConferenceStandingsTable.svelte';
  import type { StandingsExtraColumn } from '#lib/components/basketball/standings.ts';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { teamOf } from './rewrite-presentation.js';

  type StandingsRows = ReturnType<typeof rewriteStandings>['east'];

  type ConfView = 'west' | 'east' | 'both';

  let {
    scenario,
    run,
    confView,
    onConfViewChange,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    confView: ConfView;
    onConfViewChange: (next: ConfView) => void;
  } = $props();

  const standings = $derived(rewriteStandings(run, scenario));

  function gamesBack(
    leader: { wins: number; losses: number },
    row: { wins: number; losses: number },
  ): string {
    const gb = (leader.wins - row.wins + (row.losses - leader.losses)) / 2;
    if (gb <= 0) return '—';
    return gb.toFixed(1);
  }

  function formatStreak(streak: number): string {
    if (streak === 0) return '—';
    return streak > 0 ? `W${streak}` : `L${Math.abs(streak)}`;
  }

  function formatPct(pct: number, games: number): string {
    if (games === 0) return '.000';
    return pct.toFixed(3).replace(/^0/, '');
  }

  function winPace(row: StandingsRows[number]): number {
    return row.gamesPlayed === 0 ? 0 : (row.wins / row.gamesPlayed) * 82;
  }

  function standingsColumns(
    rows: StandingsRows,
    compact: boolean,
  ): readonly StandingsExtraColumn<StandingsRows[number]>[] {
    const leader = rows[0] ?? { wins: 0, losses: 0 };
    const columns: StandingsExtraColumn<StandingsRows[number]>[] = [
      {
        key: 'pct',
        label: 'PCT',
        hideBelow: 'sm',
        value: (row) => formatPct(row.winPct, row.gamesPlayed),
      },
      {
        key: 'gb',
        label: 'GB',
        hideBelow: 'sm',
        tone: () => 'muted',
        value: (row) => gamesBack(leader, row),
      },
    ];
    if (!compact) {
      columns.push(
        {
          key: 'ppg-diff',
          label: 'PPG±',
          hideBelow: 'md',
          tone: (row) => {
            const avg = row.gamesPlayed === 0 ? 0 : row.pointDifferential / row.gamesPlayed;
            return avg > 0.2 ? 'positive' : avg < -0.2 ? 'negative' : 'muted';
          },
          value: (row) =>
            row.gamesPlayed === 0
              ? '—'
              : `${row.pointDifferential / row.gamesPlayed > 0 ? '+' : ''}${(row.pointDifferential / row.gamesPlayed).toFixed(1)}`,
        },
        {
          key: 'streak',
          label: 'STRK',
          align: 'center',
          hideBelow: 'sm',
          tone: (row) => (row.streak > 0 ? 'positive' : row.streak < 0 ? 'negative' : 'muted'),
          value: (row) => formatStreak(row.streak),
        },
      );
    }
    columns.push(
      {
        key: 'pace',
        label: 'PACE',
        hideBelow: 'sm',
        value: (row) => (row.gamesPlayed === 0 ? '—' : winPace(row).toFixed(1)),
      },
      {
        key: 'real',
        label: 'REAL',
        tone: () => 'accent',
        value: (row) => `${String(row.realWins)}–${String(row.realLosses)}`,
      },
      {
        key: 'vs-real',
        label: 'VS REAL',
        tone: (row) => {
          const diff = winPace(row) - row.realWins;
          return diff > 0.5 ? 'positive' : diff < -0.5 ? 'negative' : 'muted';
        },
        value: (row) => {
          if (row.gamesPlayed === 0) return '—';
          const diff = winPace(row) - row.realWins;
          return `${diff > 0 ? '+' : ''}${diff.toFixed(1)}`;
        },
      },
    );
    return columns;
  }
</script>

{#snippet StandingsTable(title: string, rows: StandingsRows, compact: boolean)}
  <Panel as="section" padding="none" class="overflow-hidden" aria-label={`${title} standings`}>
    <div
      class="flex items-center justify-between border-b border-[var(--rw-line)] bg-[#101116] px-3.5 py-2.5"
    >
      <h3 class="m-0 font-display text-[1.05rem] font-extrabold tracking-wide">{title}</h3>
      <span
        class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]"
      >
        TOP 8 QUALIFY
      </span>
    </div>
    <ConferenceStandingsTable
      conferenceLabel=""
      caption={`${title} standings`}
      {rows}
      userTeamId={scenario.teamId}
      cutoffSeed={8}
      extraColumns={standingsColumns(rows, compact)}
      showFullTeamName={!compact}
      viewportClass="overflow-x-auto px-2 pb-2"
    >
      {#snippet teamLogo(row)}
        <TeamLogo
          team={teamOf(scenario, row.teamId)}
          seasonKey={scenario.seasonKey}
          size="sm"
          className="rw-logo"
        />
      {/snippet}
    </ConferenceStandingsTable>
  </Panel>
{/snippet}

<!-- Standings View with East / West / Both switcher -->
<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
  <span
    class="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1.5 font-mono text-[0.6875rem] font-bold tracking-[0.05em] text-[var(--rw-muted)] uppercase"
  >
    <i class="inline-block h-2 w-2 rounded-[0.12rem] bg-[#f8f9fb]"></i><span>
      White is your sim
    </span>
    <b class="ml-1.5 inline-block h-2 w-2 rounded-[0.12rem] bg-[var(--rw-real)]"></b><span
      class="text-[var(--rw-real)]"
    >
      Gold is real {scenario.seasonKey}
    </span>
  </span>
  <SegmentedControl
    label="Conference filter"
    value={confView}
    options={[
      { value: 'east', label: 'East' },
      { value: 'west', label: 'West' },
      { value: 'both', label: 'Both' },
    ]}
    onchange={(next) => onConfViewChange(next)}
  />
</div>

{#if confView === 'both'}
  <div class="grid gap-3.5 min-[1080px]:grid-cols-2 min-[1080px]:items-start">
    {@render StandingsTable('WESTERN CONFERENCE', standings.west, true)}
    {@render StandingsTable('EASTERN CONFERENCE', standings.east, true)}
  </div>
{:else if confView === 'west'}
  {@render StandingsTable('WESTERN CONFERENCE', standings.west, false)}
{:else}
  {@render StandingsTable('EASTERN CONFERENCE', standings.east, false)}
{/if}
