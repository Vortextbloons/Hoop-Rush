import type { UniversePlayerLeader } from '@hoop-rush/data-contracts';
import type { ArchiveLeaderGroup } from './universe-leaders-meta.ts';

const ARCHIVE_LEADER_ORDER = [
  { category: 'points' as const, label: 'Points', unit: 'PPG' },
  { category: 'rebounds' as const, label: 'Rebounds', unit: 'RPG' },
  { category: 'assists' as const, label: 'Assists', unit: 'APG' },
];

export function archiveLeaderGroups(
  leaders: readonly UniversePlayerLeader[],
): readonly ArchiveLeaderGroup[] {
  const groups: ArchiveLeaderGroup[] = [];
  for (const spec of ARCHIVE_LEADER_ORDER) {
    const rows = leaders
      .filter((leader) => leader.category === spec.category)
      .sort(
        (left, right) => right.value - left.value || left.playerId.localeCompare(right.playerId),
      )
      .map((leader) => ({
        playerId: leader.playerId,
        displayName: leader.displayName,
        teamName: leader.teamName,
        value: leader.value,
        displayValue: leader.displayValue,
      }));
    if (rows.length > 0) {
      groups.push({
        category: spec.category,
        label: spec.label,
        unit: spec.unit,
        leaders: rows,
      });
    }
  }
  return groups;
}
