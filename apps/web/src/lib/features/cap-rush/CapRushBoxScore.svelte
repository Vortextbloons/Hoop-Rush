<script lang="ts">
  import type {
    CapRushBoxScore,
    CapRushBoxParticipant,
    CapRushTeamBox,
  } from '@hoop-rush/data-contracts';
  import LeagueBoxScore from '#lib/components/basketball/LeagueBoxScore.svelte';
  import type { LeagueBoxTeam } from '#lib/components/basketball/league-box.js';
  import type { PlayerStatColumn } from '#lib/components/player-stats-table.js';
  import { formatShootingPercentage } from '#lib/format.js';

  let {
    box,
    label,
    userTeamId = null,
  }: {
    box: CapRushBoxScore;
    label: string;
    userTeamId?: string | null;
  } = $props();

  const boxColumns: readonly PlayerStatColumn<CapRushBoxParticipant>[] = [
    { key: 'slot', label: 'Pos', align: 'center', value: (line) => line.slot },
    { key: 'minutes', label: 'Min', value: (line) => line.minutes },
    { key: 'points', label: 'PTS', value: (line) => line.points, cellClass: 'font-bold' },
    { key: 'rebounds', label: 'REB', value: (line) => line.rebounds },
    { key: 'assists', label: 'AST', value: (line) => line.assists },
    { key: 'steals', label: 'STL', value: (line) => line.steals },
    { key: 'blocks', label: 'BLK', value: (line) => line.blocks },
    { key: 'turnovers', label: 'TO', value: (line) => line.turnovers },
    { key: 'fouls', label: 'PF', value: (line) => line.fouls },
    {
      key: 'fieldGoals',
      label: 'FG',
      value: (line) => `${line.fieldGoalsMade}-${line.fieldGoalsAttempted}`,
    },
    {
      key: 'threes',
      label: '3P',
      value: (line) => `${line.threesMade}-${line.threesAttempted}`,
    },
    {
      key: 'freeThrows',
      label: 'FT',
      value: (line) => `${line.freeThrowsMade}-${line.freeThrowsAttempted}`,
    },
    {
      key: 'adjustments',
      label: 'Adj',
      value: (line) =>
        line.adjustments !== 0 ? `${line.adjustments > 0 ? '+' : ''}${line.adjustments}` : '—',
    },
  ];

  function footnotesOf(team: CapRushTeamBox): string[] {
    const notes: string[] = [];
    if (team.adjustments !== 0) {
      notes.push(`adjustments ${team.adjustments > 0 ? '+' : ''}${team.adjustments}`);
    }
    if (team.teamBonusPoints !== 0) {
      notes.push(`team bonus ${team.teamBonusPoints > 0 ? '+' : ''}${team.teamBonusPoints}`);
    }
    return notes;
  }

  function toLeagueTeam(team: CapRushTeamBox): LeagueBoxTeam<CapRushBoxParticipant> {
    const starters = team.participants.filter((line) => line.kind === 'starter').length;
    return {
      teamId: team.teamId,
      displayName: team.displayName,
      points: team.points,
      periods: team.periods,
      footnotes: footnotesOf(team),
      footer: `${starters} starters · ${team.participants.length} recorded participants`,
      participants: team.participants,
    };
  }

  const teams = $derived([toLeagueTeam(box.away), toLeagueTeam(box.home)]);
</script>

<LeagueBoxScore
  {label}
  {teams}
  {userTeamId}
  overtimePeriods={box.overtimePeriods}
  columns={boxColumns}
  rowKey={(line) => line.playerId + line.slot + line.kind}
  rowAttributes={(line) => ({ 'data-kind': line.kind })}
>
  {#snippet identity(line: CapRushBoxParticipant)}
    <span class="flex min-w-0 items-center gap-1.5">
      <span class="truncate" title={line.displayName}>{line.displayName}</span>
      {#if line.kind !== 'starter'}
        <span class="font-mono text-[11px] text-muted-foreground uppercase">
          {line.kind === 'clone' ? 'C' : 'R'}
        </span>
      {/if}
    </span>
  {/snippet}
  {#snippet cell(line: CapRushBoxParticipant, column: PlayerStatColumn<CapRushBoxParticipant>)}
    {#if column.key === 'fieldGoals'}
      {line.fieldGoalsMade}-{line.fieldGoalsAttempted}
      <span class="hidden text-[11px] text-muted-foreground sm:inline">
        ({formatShootingPercentage(line.fieldGoalsMade, line.fieldGoalsAttempted)})
      </span>
    {:else if column.key === 'adjustments'}
      <span class={line.adjustments !== 0 ? 'text-accent' : 'text-muted-foreground'}>
        {column.value(line)}
      </span>
    {:else}
      {column.value(line)}
    {/if}
  {/snippet}
</LeagueBoxScore>
