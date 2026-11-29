import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  franchiseAbbreviation,
  type HoopLegacyGameFacts,
  type HoopLegacyScheduledFixture,
  type HoopLegacyUniverse,
  type ModernRosterFranchise,
} from '@hoop-rush/data-contracts';
import type {
  HoopLegacyFixtureView,
  HoopLegacyScoreView,
  HoopLegacyTeamView,
  HoopLegacyUniverseView,
} from './hoop-legacy-view.js';

function franchiseOf(
  universe: HoopLegacyUniverse,
  franchiseId: string,
): ModernRosterFranchise | undefined {
  return universe.pinnedRoster.franchises.find(
    (franchise) => franchise.franchiseId === franchiseId,
  );
}

function teamViewOf(universe: HoopLegacyUniverse, franchiseId: string): HoopLegacyTeamView {
  return {
    id: franchiseId,
    label: franchiseOf(universe, franchiseId)?.displayName ?? franchiseId,
    abbreviation: franchiseAbbreviation(franchiseId),
  };
}

export function hoopLegacyUniverseViewOf(universe: HoopLegacyUniverse): HoopLegacyUniverseView {
  return {
    id: universe.universeId,
    name: 'Modern League',
    seasonLabel: universe.seasonKey,
    teamCount: universe.pinnedRoster.franchises.length,
  };
}

export function hoopLegacyFixtureViewOf(
  universe: HoopLegacyUniverse,
  fixture: HoopLegacyScheduledFixture,
): HoopLegacyFixtureView {
  return {
    id: fixture.fixtureId,
    label: `Game ${String(fixture.scheduleOrder + 1)} of ${String(HOOP_LEGACY_SEASON_FIXTURE_COUNT)}`,
    home: teamViewOf(universe, fixture.homeFranchiseId),
    away: teamViewOf(universe, fixture.awayFranchiseId),
  };
}

export function hoopLegacyScoreViewOf(facts: HoopLegacyGameFacts): HoopLegacyScoreView {
  return {
    home: facts.homePoints,
    away: facts.awayPoints,
    overtimePeriods: facts.overtimePeriods,
  };
}
