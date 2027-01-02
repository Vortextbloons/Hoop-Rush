import { describe, expect, test } from 'bun:test';
import type { StoredUniverseEditionHistory, StoredUniverseEditionSummary, UniverseEditionSaveKind } from '@hoop-rush/persistence';
import {
  checkpointLabel,
  filterSummaries,
  historyResultLabel,
  historyToHistoryListItem,
  isSaveKind,
  kindLabel,
  modeHrefForKind,
  profileDisplayName,
  progressForSummary,
  recordLabel,
  relativeDateLabel,
  resumeHrefForKind,
  resumeHrefForSaveItem,
  scopeOfKind,
  sortHistoryNewest,
  sortSummariesNewest,
  summariesToSaveShelfItems,
  summarizeUniverseProfile,
  summaryToSaveShelfItem,
} from './view-models.ts';

const NOW = new Date('2026-01-15T12:00:00.000Z');

/** Fixture rows: branded id/season types are cast through unknown — tests only exercise mapping logic. */
function summaryRow(overrides: Record<string, unknown> = {}): StoredUniverseEditionSummary {
  const base = {
    saveSchemaVersion: 1,
    runId: 'run-1',
    name: 'My Run',
    kind: 'classic',
    presetId: 'classic',
    createdAtIso: '2026-01-10T12:00:00.000Z',
    updatedAtIso: '2026-01-15T11:00:00.000Z',
    revision: 3,
    checkpoint: 'regular-season',
    statusLabel: 'regular-season',
    seasonKey: '2025-26',
    userTeamId: 'bos',
    teamDisplayName: 'Boston Celtics',
    headline: 'Boston Celtics · 41W 23L',
    userRecord: { wins: 41, losses: 23 },
    revealedThroughRound: 41,
    revealedThroughPlayoffRound: 0,
    rulesDigest: 'a'.repeat(64),
    stateDigest: 'b'.repeat(64),
  };
  return { ...base, ...overrides } as unknown as StoredUniverseEditionSummary;
}

function historyRow(overrides: Record<string, unknown> = {}): StoredUniverseEditionHistory {
  const base = {
    saveSchemaVersion: 1,
    runId: 'run-1',
    kind: 'classic',
    presetId: 'classic',
    name: 'My Run',
    completedAtIso: '2026-01-14T12:00:00.000Z',
    checkpoint: 'complete',
    revision: 9,
    seasonKey: '2025-26',
    userTeamId: 'bos',
    teamDisplayName: 'Boston Celtics',
    headline: 'Season complete · 52W 30L',
    userRecord: { wins: 52, losses: 30 },
    rulesDigest: 'a'.repeat(64),
    stateDigest: 'b'.repeat(64),
  };
  return { ...base, ...overrides } as unknown as StoredUniverseEditionHistory;
}

const KIND_CASES: readonly {
  kind: UniverseEditionSaveKind;
  label: string;
  href: string;
  scope: 'full-roster' | 'classic' | 'sandbox' | 'havoc';
}[] = [
  { kind: 'franchise', label: 'Franchise', href: '/franchise-universe', scope: 'full-roster' },
  { kind: 'rebuild-rush', label: 'Rebuild Rush', href: '/rebuild-rush', scope: 'full-roster' },
  { kind: 'classic', label: 'Classic', href: '/classic', scope: 'classic' },
  { kind: 'sandbox', label: 'Sandbox', href: '/sandbox', scope: 'sandbox' },
  { kind: 'havoc', label: 'Hoop Havoc', href: '/havoc', scope: 'havoc' },
];

describe('kind labels, hrefs, and scopes', () => {
  test('maps every save kind', () => {
    for (const { kind, label, href, scope } of KIND_CASES) {
      expect(kindLabel(kind)).toBe(label);
      expect(modeHrefForKind(kind)).toBe(href);
      expect(scopeOfKind(kind)).toBe(scope);
      expect(isSaveKind(kind)).toBe(true);
    }
  });

  test('resume href carries an encoded runId hint', () => {
    expect(resumeHrefForKind('classic')).toBe('/classic');
    expect(resumeHrefForKind('classic', null)).toBe('/classic');
    expect(resumeHrefForKind('franchise', 'run 1/x')).toBe('/franchise-universe?runId=run%201%2Fx');
  });

  test('unknown kinds fall back gracefully', () => {
    expect(kindLabel(null)).toBe('—');
    expect(kindLabel('mystery-mode')).toBe('Mystery Mode');
    expect(isSaveKind('mystery-mode')).toBe(false);
    expect(isSaveKind(undefined)).toBe(false);
    expect(resumeHrefForSaveItem({ presetId: 'mystery-mode', runId: 'r1' })).toBe('/saves');
    expect(resumeHrefForSaveItem({ presetId: 'sandbox', runId: 'r1' })).toBe('/sandbox?runId=r1');
  });
});

describe('checkpoint and record labels', () => {
  test('checkpoint labels', () => {
    expect(checkpointLabel('draft')).toBe('Draft');
    expect(checkpointLabel('preseason')).toBe('Preseason');
    expect(checkpointLabel('regular-season')).toBe('Regular season');
    expect(checkpointLabel('playoffs')).toBe('Playoffs');
    expect(checkpointLabel('complete')).toBe('Season complete');
    expect(checkpointLabel(null)).toBe('—');
  });

  test('record labels', () => {
    expect(recordLabel({ wins: 41, losses: 23 })).toBe('41-23');
    expect(recordLabel({ wins: 0, losses: 0 })).toBe('0-0');
    expect(recordLabel(null)).toBeNull();
    expect(recordLabel(undefined)).toBeNull();
  });

  test('progress derivation', () => {
    expect(progressForSummary(summaryRow({ revealedThroughRound: 41 }))).toBe(0.5);
    expect(progressForSummary(summaryRow({ checkpoint: 'complete', revealedThroughRound: 82 }))).toBe(1);
    expect(progressForSummary(summaryRow({ revealedThroughRound: undefined }))).toBeNull();
    const playoffs = progressForSummary(summaryRow({ checkpoint: 'playoffs', revealedThroughRound: 10 }));
    expect(playoffs).not.toBeNull();
    expect(playoffs!).toBeGreaterThanOrEqual(0.82);
    expect(playoffs!).toBeLessThan(1);
  });
});

describe('summary -> SaveShelfItem mapping', () => {
  test('maps a classic summary fully', () => {
    const item = summaryToSaveShelfItem(summaryRow(), { isActive: true, now: NOW });
    expect(item.runId).toBe('run-1');
    expect(item.name).toBe('My Run');
    expect(item.kind).toBe('Classic');
    expect(item.presetId).toBe('classic');
    expect(item.phaseLabel).toBe('Regular season');
    expect(item.teamLabel).toBe('Boston Celtics');
    expect(item.seasonLabel).toBe('2025-26');
    expect(item.record).toBe('41-23');
    expect(item.updatedAtLabel).toBe('1 hr ago');
    expect(item.isActive).toBe(true);
    expect(item.progress).toBe(0.5);
  });

  test('maps franchise and rebuild summaries without invented progress', () => {
    const franchise = summaryToSaveShelfItem(
      summaryRow({ kind: 'franchise', presetId: 'franchise', revealedThroughRound: undefined, revealedThroughPlayoffRound: undefined }),
      { now: NOW },
    );
    expect(franchise.kind).toBe('Franchise');
    expect(franchise.progress).toBeNull();
    expect(franchise.isActive).toBe(false);
    const rebuild = summaryToSaveShelfItem(
      summaryRow({ kind: 'rebuild-rush', presetId: 'rebuild-rush', userRecord: undefined, teamDisplayName: undefined }),
      { now: NOW },
    );
    expect(rebuild.kind).toBe('Rebuild Rush');
    expect(rebuild.record).toBeNull();
    expect(rebuild.teamLabel).toBe('bos');
  });

  test('bulk mapping sorts newest first and flags active runs', () => {
    const older = summaryRow({ runId: 'run-old', updatedAtIso: '2026-01-12T12:00:00.000Z' });
    const newer = summaryRow({ runId: 'run-new', updatedAtIso: '2026-01-15T12:00:00.000Z' });
    const items = summariesToSaveShelfItems([older, newer], { activeRunIds: new Set(['run-old']), now: NOW });
    expect(items.map((item) => item.runId)).toEqual(['run-new', 'run-old']);
    expect(items.map((item) => item.isActive)).toEqual([false, true]);
  });
});

describe('summary sorting and filtering', () => {
  test('ties break by created date then run id, input untouched', () => {
    const stamp = '2026-01-15T12:00:00.000Z';
    const a = summaryRow({ runId: 'run-b', updatedAtIso: stamp, createdAtIso: '2026-01-10T12:00:00.000Z' });
    const b = summaryRow({ runId: 'run-a', updatedAtIso: stamp, createdAtIso: '2026-01-10T12:00:00.000Z' });
    const c = summaryRow({ runId: 'run-c', updatedAtIso: stamp, createdAtIso: '2026-01-11T12:00:00.000Z' });
    const input = [a, b, c];
    expect(sortSummariesNewest(input).map((row) => String(row.runId))).toEqual(['run-c', 'run-a', 'run-b']);
    expect(input.map((row) => String(row.runId))).toEqual(['run-b', 'run-a', 'run-c']);
  });

  test('filters by kind and query across name, team, and headline', () => {
    const classic = summaryRow({ runId: 'r1', name: 'Celtics Run' });
    const franchise = summaryRow({
      runId: 'r2',
      kind: 'franchise',
      presetId: 'franchise',
      name: 'Lakers Future',
      teamDisplayName: 'Los Angeles Lakers',
      headline: 'Los Angeles Lakers · 10W 5L',
    });
    const rows = [classic, franchise];
    expect(filterSummaries(rows, { kind: 'franchise' }).map((row) => String(row.runId))).toEqual(['r2']);
    expect(filterSummaries(rows, { query: 'celtics' }).map((row) => String(row.runId))).toEqual(['r1']);
    expect(filterSummaries(rows, { query: '10w 5l' }).map((row) => String(row.runId))).toEqual(['r2']);
    expect(filterSummaries(rows, { query: '  ' })).toHaveLength(2);
    expect(filterSummaries(rows, { kind: 'havoc' })).toHaveLength(0);
  });
});

describe('relative dates', () => {
  test('buckets recent timestamps', () => {
    expect(relativeDateLabel('2026-01-15T11:59:30.000Z', NOW)).toBe('Today');
    expect(relativeDateLabel('2026-01-15T11:30:00.000Z', NOW)).toBe('30 min ago');
    expect(relativeDateLabel('2026-01-15T10:00:00.000Z', NOW)).toBe('2 hrs ago');
    expect(relativeDateLabel('2026-01-14T12:00:00.000Z', NOW)).toBe('Yesterday');
    expect(relativeDateLabel('2026-01-12T12:00:00.000Z', NOW)).toBe('3 days ago');
    expect(relativeDateLabel('2026-01-01T12:00:00.000Z', NOW)).toBe('2 weeks ago');
  });

  test('falls back to compact dates and guards junk', () => {
    expect(relativeDateLabel('2025-11-20T12:00:00.000Z', NOW)).toBe('Nov 20, 2025');
    expect(relativeDateLabel('2026-01-16T12:00:00.000Z', NOW)).toBe('Jan 16, 2026');
    expect(relativeDateLabel('not-a-date', NOW)).toBe('—');
    expect(relativeDateLabel(null, NOW)).toBe('—');
    expect(relativeDateLabel(undefined, NOW)).toBe('—');
  });
});

describe('history mapping', () => {
  test('maps a completed row', () => {
    const item = historyToHistoryListItem(historyRow(), { now: NOW });
    expect(item.id).toBe('run-1');
    expect(item.modeLabel).toBe('Classic');
    expect(item.title).toBe('My Run');
    expect(item.teamLabel).toBe('Boston Celtics');
    expect(item.franchiseId).toBe('bos');
    expect(item.record).toBe('52-30');
    expect(item.resultLabel).toBe('Season complete');
    expect(item.dateLabel).toBe('Yesterday');
  });

  test('result label honors a champion headline only', () => {
    expect(historyResultLabel(historyRow({ headline: 'Champion · 60W 22L' }))).toBe('Champion');
    expect(historyResultLabel(historyRow({ headline: undefined }))).toBe('Season complete');
  });

  test('history sorts newest completion first with run-id tie-break', () => {
    const stamp = '2026-01-14T12:00:00.000Z';
    const rows = [
      historyRow({ runId: 'run-b', completedAtIso: stamp }),
      historyRow({ runId: 'run-a', completedAtIso: stamp }),
      historyRow({ runId: 'run-c', completedAtIso: '2026-01-15T12:00:00.000Z' }),
    ];
    expect(sortHistoryNewest(rows).map((row) => String(row.runId))).toEqual(['run-c', 'run-a', 'run-b']);
  });

  test('missing team falls back to team id, then dash', () => {
    expect(historyToHistoryListItem(historyRow({ teamDisplayName: undefined })).teamLabel).toBe('bos');
    expect(historyToHistoryListItem(historyRow({ teamDisplayName: undefined, userTeamId: undefined })).teamLabel).toBe('—');
  });
});

describe('profile summary derivations', () => {
  test('counts saves/completed and picks the best completed record', () => {
    const summaries = [summaryRow({ runId: 'live-1' }), summaryRow({ runId: 'live-2', kind: 'franchise', presetId: 'franchise' })];
    const history = [
      historyRow({ runId: 'done-1', userRecord: { wins: 41, losses: 41 } }),
      historyRow({ runId: 'done-2', userRecord: { wins: 52, losses: 30 } }),
      historyRow({ runId: 'done-3', userRecord: { wins: 52, losses: 20 }, completedAtIso: '2026-01-13T12:00:00.000Z' }),
    ];
    const profile = summarizeUniverseProfile(summaries, history);
    expect(profile.saveCount).toBe(2);
    expect(profile.completedCount).toBe(3);
    expect(profile.totalWins).toBe(145);
    expect(profile.totalLosses).toBe(91);
    // Wins tie at 52: fewer losses wins.
    expect(profile.bestRecord).toEqual({ wins: 52, losses: 20 });
    expect(profile.bestRecordLabel).toBe('52-20');
  });

  test('falls back to live-slot records before anything completes', () => {
    const summaries = [
      summaryRow({ runId: 'live-1', userRecord: { wins: 10, losses: 5 } }),
      summaryRow({ runId: 'live-2', userRecord: { wins: 12, losses: 9 } }),
    ];
    const profile = summarizeUniverseProfile(summaries, []);
    expect(profile.completedCount).toBe(0);
    expect(profile.bestRecord).toEqual({ wins: 12, losses: 9 });
    expect(profile.bestRecordLabel).toBe('12-9');
  });

  test('empty store derives zeros and no best record', () => {
    const profile = summarizeUniverseProfile([], []);
    expect(profile).toEqual({ saveCount: 0, completedCount: 0, totalWins: 0, totalLosses: 0, bestRecord: null, bestRecordLabel: null });
  });

  test('profile display name falls back to Player', () => {
    expect(profileDisplayName({ displayName: '  Coach K  ' } as never)).toBe('Coach K');
    expect(profileDisplayName({ displayName: '   ' } as never)).toBe('Player');
    expect(profileDisplayName(null)).toBe('Player');
    expect(profileDisplayName(undefined)).toBe('Player');
  });
});
