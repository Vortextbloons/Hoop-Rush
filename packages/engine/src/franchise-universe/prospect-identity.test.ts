import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  universePlayerIdentitySchema,
  universeProspectSchema,
  universeStateSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  seedFromString,
  seedSchema,
  type UniversePlayer,
  type UniversePlayerSeasonStats,
  type UniverseState,
  type Seed,
  type TradeProposal,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import { offseasonCapRulesFor } from '../offseason/index.ts';
import {
  classStrengthOffsetFor,
  createUniverseProspect,
  createUniverseProspectClass,
} from './player-factory.ts';
import { ORIGIN_PATH_DEFINITIONS } from '../prospect-gen/backgrounds.ts';
import {
  advanceUniverseProgression,
  createSyntheticUniversePlayer,
  evaluateUniverseDraftTrade,
  executeUniverseDraftTrade,
  generateUniverseProspects,
  generateUniverseUdfaProspects,
  historicalDraftYears,
  universeDraftBoard,
  universeUdfaMinimumDollars,
  inviteUniverseSummerLeague,
  revealUniverseLottery,
  runUniverseDraft,
  scoutUniverseProspect,
  scoutReportFor,
  signUniverseUdfa,
  simulateUniverseDraftPicks,
  startUniverseDraft,
  type UniverseInitialTeam,
} from './index.ts';
import { UNIVERSE_TWO_WAY_SALARY_DOLLARS, rosterCountsForTeam } from './roster.ts';
import type { UniverseHistoricalCatalog } from './variants/hot-seat/scenarios/types.ts';
import { createUniverseBaseState } from './state.ts';
import { seasonKeyForYear } from './util.ts';
import {
  careerFactsForCandidate,
  deriveHistoricalIdentity,
  historicalSchemaIdentityFor,
  injuryRiskMultiplier,
  workEthicGrowthMultiplier,
  type HistoricalCareerFacts,
} from './prospect-identity.ts';
import { toUniverseHistoricalPlayer } from './variants/hot-seat/scenarios/players.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`prospect-identity-test:${label}`));
}

function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined)
    throw new Error(`prospect-identity test: expected ${label} to be defined`);
  return value;
}

function draftOf(state: UniverseState) {
  return must(state.draft, 'draft');
}

function buildLeague(seasonYear = 2026): UniverseState {
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: UniverseInitialTeam[] = Array.from({ length: 6 }, (_, i) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(i)}`),
    displayName: `Team ${String(i)}`,
    abbreviation: `T${String(i)}`,
    conference: i < 3 ? 'east' : 'west',
  }));
  const players: UniversePlayer[] = [];
  for (const team of teams) {
    for (let p = 0; p < 8; p += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(p)}`);
      const primary = (['PG', 'SG', 'SF', 'PF', 'C'] as const)[p % 5] ?? 'SF';
      players.push(
        createSyntheticUniversePlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${team.teamId.slice(-1)} Player ${String(p)}`,
          teamId: team.teamId,
          age: 24,
          primaryPosition: primary,
          playablePositions: [primary],
          overall: 70,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 3_000_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: false,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createUniverseBaseState({
    runId: 'run-identity-test',
    runSeed: RUN_SEED,
    seasonYear,
    userTeamId: must(teams[0], 'first team').teamId,
    teams,
    players,
    nowIso: '2026-01-01T00:00:00.000Z',
  });
}

describe('prospect identity generation', () => {
  test('synthetic class carries full identity with varied bodies and unique names', () => {
    const state = buildLeague();
    const prospects = generateUniverseProspects(state, 2027);
    expect(prospects).toHaveLength(60);
    expect(new Set(prospects.map((p) => p.displayName)).size).toBe(60);
    for (const prospect of prospects) {
      expect(prospect.identity).toBeDefined();
      expect(prospect.identity?.strengths.length).toBeGreaterThanOrEqual(1);
      expect(prospect.identity?.weaknesses.length).toBeGreaterThanOrEqual(1);
      expect(prospect.identity?.swingSkill.length).toBeGreaterThan(0);
      expect(prospect.identity?.originLabel.length).toBeGreaterThan(0);
      expect(prospect.identity?.archetypeDetail.length).toBeGreaterThan(0);
      expect(prospect.identity?.injuryHistoryNote.length).toBeGreaterThan(0);
      expect(universeStateSchema.safeParse(state).success).toBe(true);
    }
    const heights = new Set(prospects.map((p) => p.heightInches));
    expect(heights.size).toBeGreaterThan(8);
    const bodyTypes = new Set(prospects.map((p) => p.identity?.bodyType));
    expect(bodyTypes.size).toBeGreaterThanOrEqual(3);
    // Deterministic: regenerating yields identical identities.
    const again = generateUniverseProspects(state, 2027);
    expect(again.map((p) => p.identity)).toEqual(prospects.map((p) => p.identity));
  });

  test('origins respect era boundaries', () => {
    const modern = createUniverseProspect({
      draftYear: 2024,
      index: 3,
      classSeed: RUN_SEED,
      profileSeed: testSeed('era-modern'),
    });
    expect(modern.identity).toBeDefined();
    const oldClass = Array.from({ length: 20 }, (_, i) =>
      createUniverseProspect({
        draftYear: 1988,
        index: i,
        classSeed: RUN_SEED,
        profileSeed: testSeed(`era-old-${String(i)}`),
      }),
    );
    for (const prospect of oldClass) {
      // Prep-to-pro / one-and-done paths (and their labels) did not exist yet.
      expect(prospect.originPath).not.toBe('one-and-done');
      expect(prospect.originPath).not.toBe('prep-academy');
      expect(prospect.identity?.originLabel).not.toContain('Ignite');
      expect(prospect.identity?.originLabel).not.toContain('Overtime Elite');
      expect(prospect.identity?.originLabel).not.toContain('Prep Academy');
      expect(prospect.identity?.originLabel).not.toContain('One-and-Done');
    }
  });
});

describe('generated profile coherence', () => {
  function generatedClasses(draftYear = 2031) {
    return [0, 1, 2].map((classIndex) =>
      createUniverseProspectClass({
        draftYear,
        classSeed: testSeed(`coherence-class-${String(classIndex)}`),
        profileSeedFor: (index) => testSeed(`coherence-${String(classIndex)}-${String(index)}`),
      }),
    );
  }

  test('origin paths, ages, identity, and flavor fields agree', () => {
    for (const prospects of generatedClasses()) {
      expect(new Set(prospects.map((p) => p.displayName)).size).toBe(prospects.length);
      const nicknames = prospects
        .map((p) => p.nickname)
        .filter((nickname): nickname is string => nickname !== null && nickname !== undefined);
      expect(new Set(nicknames).size).toBe(nicknames.length);
      for (const prospect of prospects) {
        universeProspectSchema.parse(prospect);
        const originPath = must(prospect.originPath, 'originPath');
        const [minAge, maxAge] = ORIGIN_PATH_DEFINITIONS[originPath].ageRange;
        expect(prospect.age).toBeGreaterThanOrEqual(minAge);
        expect(prospect.age).toBeLessThanOrEqual(maxAge);
        expect(prospect.identity?.originLabel).toBe(prospect.originDetail);
        expect(prospect.hometown && prospect.hometown.length).toBeGreaterThan(0);
        expect(prospect.country && prospect.country.length).toBeGreaterThan(0);
        expect(prospect.scoutingBio && prospect.scoutingBio.length).toBeGreaterThan(0);
        expect(prospect.shadesOf && prospect.shadesOf.length).toBeGreaterThanOrEqual(1);
        expect(prospect.hypeTag).toBeDefined();
        expect(prospect.hiddenArc).toBeDefined();
      }
    }
  });

  test('centers are never labeled wings/creators and do not handle PnR like guards', () => {
    const prospects = generatedClasses().flat();
    const centers = prospects.filter((p) => p.primaryPosition === 'C');
    const guards = prospects.filter((p) => p.primaryPosition === 'PG');
    expect(centers.length).toBeGreaterThanOrEqual(3);
    expect(guards.length).toBeGreaterThanOrEqual(3);
    for (const center of centers) {
      expect(center.identity?.archetypeDetail).not.toContain('wing');
      expect(center.identity?.archetypeDetail).not.toContain('creator');
      expect(center.tendencies.pickAndRollBallHandlerRate).toBeLessThanOrEqual(20);
    }
    const meanPnr = (rows: typeof prospects) =>
      rows.reduce((sum, p) => sum + p.tendencies.pickAndRollBallHandlerRate, 0) / rows.length;
    expect(meanPnr(centers)).toBeLessThan(meanPnr(guards) - 10);
  });

  test('partial historical class fills to a full 60 with generated prospects', () => {
    const seasonKey = seasonKeySchema.parse('2012-13');
    const makeReal = (playerId: string, pick: number, name: string, index: number) => {
      const base = buildSeasonDraftCandidate({
        franchiseId: 'team-01',
        eraId: '2010s',
        index,
      });
      const id = playerIdSchema.parse(playerId);
      return {
        ...base,
        playerId: id,
        playerVersionId: playerVersionId(
          id,
          franchiseIdSchema.parse('team-01'),
          '2010s',
          seasonKey,
        ),
        franchiseId: franchiseIdSchema.parse('team-01'),
        seasonKey,
        displayName: name,
        age: 21,
        isRookie: false,
        draftYear: 2012,
        draftPick: pick,
      };
    };
    const catalog: UniverseHistoricalCatalog = {
      schemaVersion: 1,
      catalogVersion: 'test-2012-catalog',
      seasons: [
        {
          seasonKey,
          seasonYear: 2012,
          teams: [
            {
              teamId: franchiseIdSchema.parse('team-01'),
              displayName: 'Team 1',
              abbreviation: 'T1',
              conference: 'east',
              roster: [makeReal('p-real-alpha', 1, 'Alpha Wing', 1)],
            },
            {
              teamId: franchiseIdSchema.parse('team-02'),
              displayName: 'Team 2',
              abbreviation: 'T2',
              conference: 'west',
              roster: [
                {
                  ...makeReal('p-real-beta', 2, 'Beta Guard', 2),
                  franchiseId: franchiseIdSchema.parse('team-02'),
                },
              ],
            },
          ],
        },
      ],
    };
    const state = buildLeague(2011);
    const prospects = generateUniverseProspects(state, 2012, testSeed('fill-2012'), catalog);
    expect(prospects).toHaveLength(60);
    expect(new Set(prospects.map((p) => p.displayName)).size).toBe(60);
    for (const prospect of prospects) {
      expect(prospect.displayName).not.toStartWith('Class of');
    }
    const real = prospects.filter((p) => p.historicalPlayerId !== undefined);
    expect(real.map((p) => p.displayName).sort()).toEqual(['Alpha Wing', 'Beta Guard']);
    const generated = prospects.filter((p) => p.historicalPlayerId === undefined);
    expect(generated).toHaveLength(58);
    for (const prospect of generated) {
      expect(prospect.originPath).toBeDefined();
      expect(prospect.displayName).not.toBe('Alpha Wing');
      expect(prospect.displayName).not.toBe('Beta Guard');
    }
  });
});

describe('scout report fog', () => {
  test('basic hides character and combine; workout verifies them', () => {
    const prospect = createUniverseProspect({
      draftYear: 2027,
      index: 2,
      classSeed: RUN_SEED,
      profileSeed: testSeed('fog'),
    });
    const identity = must(prospect.identity, 'prospect identity');
    const basic = scoutReportFor(prospect.prospectId, identity, 'basic', RUN_SEED);
    expect(basic.characterTier).toBe('unknown');
    expect(basic.characterScore).toBeNull();
    expect(basic.workEthicTier).not.toBe('unknown');
    expect(basic.strengths.length).toBeGreaterThan(0);

    const full = scoutReportFor(prospect.prospectId, identity, 'full-workout', RUN_SEED);
    expect(full.characterTier).toBe(identity.characterTier);
    expect(full.characterScore).not.toBeNull();
    expect(full.combineConfidence).toBe('verified');
    expect(full.traits).toEqual(identity.traits);
    // Fogged scores are never a perfect copy of the truth at basic level.
    expect(basic.workEthicScore).not.toBeNull();
  });

  test('unscouted report knows almost nothing', () => {
    const prospect = createUniverseProspect({
      draftYear: 2027,
      index: 1,
      classSeed: RUN_SEED,
      profileSeed: testSeed('fog-unscouted'),
    });
    const identity = must(prospect.identity, 'prospect identity');
    const report = scoutReportFor(prospect.prospectId, identity, 'unscouted', RUN_SEED);
    expect(report.workEthicTier).toBe('unknown');
    expect(report.combine.verticalInches).toBeNull();
    expect(report.traits).toEqual([]);
    expect(report.strengths.length).toBeLessThanOrEqual(2);
  });

  test('draft board reports align with prospects', () => {
    const state = buildLeague();
    startUniverseDraft(state);
    const board = universeDraftBoard(state);
    expect(board).not.toBeNull();
    const confirmedBoard = must(board, 'draft board');
    expect(confirmedBoard.reports).toHaveLength(confirmedBoard.prospects.length);
    expect(new Set(confirmedBoard.reports.map((r) => r.prospectId))).toEqual(
      new Set(confirmedBoard.prospects.map((p) => p.prospectId)),
    );
  });
});

describe('UDFA pool and summer league', () => {
  test('UDFA pool extends past the draft board without name collisions', () => {
    const state = buildLeague();
    startUniverseDraft(state);
    const pool = generateUniverseUdfaProspects(state);
    expect(pool).toHaveLength(15);
    expect(pool.every((p) => p.identity !== undefined)).toBe(true);
    const classNames = new Set(generateUniverseProspects(state, 2027).map((p) => p.displayName));
    for (const prospect of pool) {
      expect(classNames.has(prospect.displayName)).toBe(false);
      expect(Number(prospect.prospectId.split('-p').at(-1))).toBeGreaterThan(60);
    }
  });

  test('summer-league invite is deterministic, capped, and duplicate-safe', () => {
    const state = buildLeague();
    startUniverseDraft(state);
    const invite = inviteUniverseSummerLeague(state, 'hs-2027-p002');
    expect(invite.line.prospectId).toBe('hs-2027-p002');
    expect(invite.line.note.length).toBeGreaterThan(0);
    expect(() => inviteUniverseSummerLeague(state, 'hs-2027-p002')).toThrow(/already invited/);
    expect(() => inviteUniverseSummerLeague(state, 'no-such-prospect')).toThrow(/unknown/);
    const again = buildLeague();
    startUniverseDraft(again);
    const repeat = inviteUniverseSummerLeague(again, 'hs-2027-p002');
    expect(repeat.line).toEqual(invite.line);
  });

  test('UDFA can be invited and signed after the draft with identity intact', () => {
    const state = buildLeague();
    startUniverseDraft(state);
    const pool = generateUniverseUdfaProspects(state);
    const target = must(pool[0], 'first UDFA prospect');
    inviteUniverseSummerLeague(state, target.prospectId);
    expect(() => signUniverseUdfa(state, target.prospectId)).toThrow(/after the draft/);
    revealUniverseLottery(state, 99);
    runUniverseDraft(state);
    const signed = signUniverseUdfa(state, target.prospectId);
    expect(signed.player.teamId).toBe(state.userTeamId);
    expect(signed.player.identity).toEqual(target.identity);
    expect(signed.player.contract.contractType).toBe('veteran-minimum');
    expect(signed.player.isRookie).toBe(true);
    expect(() => signUniverseUdfa(state, target.prospectId)).toThrow(/already signed/);
    // A drafted prospect is not a UDFA.
    const draftedId = must(draftOf(state).picks[0], 'first draft pick').prospectId;
    expect(() => signUniverseUdfa(state, draftedId)).toThrow(/drafted/);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });
});

describe('live draft-night trades', () => {
  test('pick swap rewrites the live order through the trade engine', () => {
    const base = buildLeague();
    base.phase = 'lottery-and-draft';
    startUniverseDraft(base);
    revealUniverseLottery(base, 99);
    const draft = draftOf(base);
    const userSlots = draft.order.filter((slot) => slot.teamId === base.userTeamId);
    const partnerSlots = draft.order.filter((slot) => slot.teamId !== base.userTeamId);
    // Pick values follow the original team's projection, so not every swap
    // clears the partner GM's threshold; find the deterministic acceptable
    // pair (offering a better-projected pick for a worse one) and trade it.
    let traded: {
      state: UniverseState;
      partnerTeamId: UniverseState['userTeamId'];
      userPickId: string;
      partnerPickId: string;
    } | null = null;
    for (const userSlot of userSlots) {
      for (const partnerSlot of partnerSlots) {
        const attempt = structuredClone(base);
        try {
          const result = executeUniverseDraftTrade(attempt, {
            sides: [
              { teamId: attempt.userTeamId, playerIds: [], assetIds: [userSlot.pickId] },
              { teamId: partnerSlot.teamId, playerIds: [], assetIds: [partnerSlot.pickId] },
            ],
          });
          traded = {
            state: attempt,
            partnerTeamId: result.partnerTeamId,
            userPickId: userSlot.pickId,
            partnerPickId: partnerSlot.pickId,
          };
          break;
        } catch {
          continue;
        }
      }
      if (traded !== null) break;
    }
    expect(traded).not.toBeNull();
    const confirmedTrade = must(traded, 'completed draft-night trade');
    const order = draftOf(confirmedTrade.state).order;
    expect(order.find((s) => s.pickId === confirmedTrade.userPickId)?.teamId).toBe(
      confirmedTrade.partnerTeamId,
    );
    expect(order.find((s) => s.pickId === confirmedTrade.partnerPickId)?.teamId).toBe(
      confirmedTrade.state.userTeamId,
    );
    expect(universeStateSchema.parse(confirmedTrade.state)).toEqual(confirmedTrade.state);
  });

  test('CPU contenders trade up for falling talent on draft night', () => {
    let found: UniverseState | null = null;
    for (let attemptIndex = 0; attemptIndex < 16 && found === null; attemptIndex += 1) {
      const state = buildLeague();
      state.runSeed = testSeed(`cpu-trade-up:${String(attemptIndex)}`);
      const buyer = must(
        state.teams.find((team) => team.teamId !== state.userTeamId),
        'cpu buyer team',
      );
      buyer.gmPersonality = 'win-now-desperate';
      state.phase = 'lottery-and-draft';
      startUniverseDraft(state);
      revealUniverseLottery(state, 99);
      const draft = draftOf(state);
      const hasSecond = state.draftAssets.some(
        (asset) =>
          asset.kind === 'pick' &&
          asset.ownerTeamId === buyer.teamId &&
          asset.round === 2 &&
          asset.draftYear === draft.draftYear + 1,
      );
      if (!hasSecond) {
        state.draftAssets.push({
          kind: 'pick',
          pickId: `test-future-2nd-${buyer.teamId as string}`,
          round: 2,
          draftYear: draft.draftYear + 1,
          protection: 'unprotected',
          ownerTeamId: buyer.teamId,
          originalTeamId: buyer.teamId,
        } as never);
      }
      runUniverseDraft(state);
      if (state.leagueTransactions.some((entry) => entry.summary.includes('↔'))) {
        found = state;
      }
    }
    const traded = must(found, 'a CPU draft-night trade-up');
    const entry = traded.leagueTransactions.find((txn) => txn.summary.includes('↔'));
    expect(entry?.teamAId).not.toBe(traded.userTeamId);
    expect(entry?.teamBId).not.toBe(traded.userTeamId);
    expect(draftOf(traded).picks).toHaveLength(draftOf(traded).order.length);
    expect(universeStateSchema.parse(traded)).toEqual(traded);
  });

  test('draft-night trade rejects picks the sender does not own', () => {
    const state = buildLeague();
    state.phase = 'lottery-and-draft';
    startUniverseDraft(state);
    revealUniverseLottery(state, 99);
    const draft = draftOf(state);
    const otherSlot = must(
      draft.order.find((slot) => slot.teamId !== state.userTeamId),
      'partner slot',
    );
    expect(() =>
      executeUniverseDraftTrade(state, {
        sides: [
          { teamId: state.userTeamId, playerIds: [], assetIds: [otherSlot.pickId] },
          { teamId: otherSlot.teamId, playerIds: [], assetIds: [] },
        ],
      }),
    ).toThrow(/not owned/);
  });
});

describe('UDFA pool stability and signing terms', () => {
  function completedDraft(seasonYear?: number): UniverseState {
    const state = buildLeague(seasonYear);
    startUniverseDraft(state);
    revealUniverseLottery(state, 99);
    runUniverseDraft(state);
    expect(state.draft?.completed).toBe(true);
    return state;
  }

  test('pool never rerolls a signed prospect across signings and reload', () => {
    const state = completedDraft();
    const before = generateUniverseUdfaProspects(state);
    const [first, second] = [
      must(before[0], 'first UDFA prospect'),
      must(before[1], 'second UDFA prospect'),
    ];

    signUniverseUdfa(state, first.prospectId);
    expect(generateUniverseUdfaProspects(state)).toEqual(before);

    const reloaded = universeStateSchema.parse(structuredClone(state));
    expect(generateUniverseUdfaProspects(reloaded)).toEqual(before);
    signUniverseUdfa(reloaded, second.prospectId);
    expect(generateUniverseUdfaProspects(reloaded)).toEqual(before);
    const signedSecond = reloaded.players.find((player) => player.playerId === second.prospectId);
    expect(signedSecond?.displayName).toBe(second.displayName);
    expect(signedSecond?.heightInches).toBe(second.heightInches);
  });

  test('standard UDFA pays the applicable veteran minimum for the draft season', () => {
    const state = completedDraft();
    const pool = generateUniverseUdfaProspects(state);
    const signed = signUniverseUdfa(state, must(pool[0], 'first UDFA prospect').prospectId);
    const draftYear = draftOf(state).draftYear;
    const baseSeasonYear = state.header.startedSeasonYear;
    expect(signed.contractKind).toBe('standard');
    expect(signed.player.contract.salaryDollars).toBe(
      offseasonCapRulesFor(draftYear, baseSeasonYear).veteranMinimumDollars,
    );
    expect(signed.player.contract.salaryDollars).toBe(
      universeUdfaMinimumDollars(draftYear, baseSeasonYear),
    );
    expect(signed.player.contract.contractType).toBe('veteran-minimum');
    expect(signed.player.contract.yearsRemaining).toBe(2);
    expect(signed.player.rosterSlot).toBe('standard');
  });

  test('two-way UDFA signing uses roster slots and rejects a third two-way', () => {
    const state = completedDraft();
    const pool = generateUniverseUdfaProspects(state);
    const countsBefore = rosterCountsForTeam(state, state.userTeamId);

    const first = signUniverseUdfa(
      state,
      must(pool[0], 'first UDFA prospect').prospectId,
      undefined,
      {
        contractKind: 'two-way',
      },
    );
    expect(first.contractKind).toBe('two-way');
    expect(first.player.rosterSlot).toBe('two-way');
    expect(first.player.contract.salaryDollars).toBe(
      Math.round(
        offseasonCapRulesFor(draftOf(state).draftYear, state.header.startedSeasonYear)
          .veteranMinimumDollars / 2,
      ),
    );
    expect(first.player.contract.salaryDollars).not.toBe(UNIVERSE_TWO_WAY_SALARY_DOLLARS);
    expect(first.player.contract.yearsRemaining).toBe(1);
    expect(first.player.contract.contractType).toBeUndefined();
    let counts = rosterCountsForTeam(state, state.userTeamId);
    expect(counts.twoWay).toBe(countsBefore.twoWay + 1);
    expect(counts.standardSlotsUsed).toBe(countsBefore.standardSlotsUsed);

    signUniverseUdfa(state, must(pool[1], 'second UDFA prospect').prospectId, undefined, {
      contractKind: 'two-way',
    });
    expect(() =>
      signUniverseUdfa(state, must(pool[2], 'third UDFA prospect').prospectId, undefined, {
        contractKind: 'two-way',
      }),
    ).toThrow(/two-way slots are taken/);
    // The remaining UDFA can still take a standard spot inside the sign limit.
    const standard = signUniverseUdfa(state, must(pool[2], 'third UDFA prospect').prospectId);
    expect(standard.contractKind).toBe('standard');
    counts = rosterCountsForTeam(state, state.userTeamId);
    expect(counts.standardSlotsUsed).toBe(countsBefore.standardSlotsUsed + 1);
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('historical and future UDFA standard and two-way salaries grow from the run opening season', () => {
    for (const seasonYear of [1996, 2030]) {
      const state = completedDraft(seasonYear);
      const draftYear = draftOf(state).draftYear;
      const baseSeasonYear = state.header.startedSeasonYear;
      expect(baseSeasonYear).toBe(seasonYear);
      const minimum = offseasonCapRulesFor(draftYear, baseSeasonYear).veteranMinimumDollars;
      // Header-based growth must differ from the shared 2026 cap base.
      expect(minimum).not.toBe(offseasonCapRulesFor(draftYear).veteranMinimumDollars);

      const pool = generateUniverseUdfaProspects(state);
      const standard = signUniverseUdfa(state, must(pool[0], 'first UDFA prospect').prospectId);
      expect(standard.contractKind).toBe('standard');
      expect(standard.player.contract.salaryDollars).toBe(minimum);
      expect(standard.player.contract.salaryDollars).toBe(
        universeUdfaMinimumDollars(draftYear, baseSeasonYear),
      );

      const twoWay = signUniverseUdfa(
        state,
        must(pool[1], 'second UDFA prospect').prospectId,
        undefined,
        {
          contractKind: 'two-way',
        },
      );
      expect(twoWay.contractKind).toBe('two-way');
      expect(twoWay.player.contract.salaryDollars).toBe(Math.round(minimum / 2));
    }
  });
});

describe('draft-night packages', () => {
  function startedDraft(): UniverseState {
    const state = buildLeague();
    state.phase = 'lottery-and-draft';
    startUniverseDraft(state);
    revealUniverseLottery(state, 99);
    return state;
  }

  function futurePickOf(
    state: UniverseState,
    teamId: string,
    round: 1 | 2,
  ): { pickId: string } | undefined {
    return state.draftAssets.find(
      (asset) =>
        asset.kind === 'pick' &&
        asset.ownerTeamId === teamId &&
        asset.draftYear > draftOf(state).draftYear &&
        asset.round === round,
    );
  }

  test('preview prices a future-pick package without mutating, and execution moves every piece', () => {
    const base = startedDraft();
    const draft = draftOf(base);
    const userLive = draft.order
      .slice(draft.picks.length)
      .filter((slot) => slot.teamId === base.userTeamId);
    const userFuture = futurePickOf(base, base.userTeamId, 1);
    const userPlayer = [...base.players]
      .filter((player) => player.teamId === base.userTeamId)
      .sort(
        (left, right) => left.summaryRatings.overallRating - right.summaryRatings.overallRating,
      )[0];
    expect(userLive.length).toBeGreaterThan(0);
    expect(userFuture).toBeDefined();
    expect(userPlayer).toBeDefined();
    const confirmedUserFuture = must(userFuture, 'user future pick');
    const confirmedUserPlayer = must(userPlayer, 'lowest user player');
    const firstUserLive = must(userLive[0], 'first live user slot');

    let found: TradeProposal | null = null;
    for (const partnerSlot of draft.order.slice(draft.picks.length)) {
      if (found !== null) break;
      if (partnerSlot.teamId === base.userTeamId) continue;
      const partnerTeamId = partnerSlot.teamId;
      const partnerFuture = futurePickOf(base, partnerTeamId, 1);
      const partnerPlayer = [...base.players]
        .filter((player) => player.teamId === partnerTeamId)
        .sort(
          (left, right) => left.summaryRatings.overallRating - right.summaryRatings.overallRating,
        )[0];
      const candidates: TradeProposal[] = [
        {
          sides: [
            { teamId: base.userTeamId, playerIds: [], assetIds: [confirmedUserFuture.pickId] },
            { teamId: partnerTeamId, playerIds: [], assetIds: [partnerSlot.pickId] },
          ],
        },
        {
          sides: [
            {
              teamId: base.userTeamId,
              playerIds: [],
              assetIds: [firstUserLive.pickId, confirmedUserFuture.pickId],
            },
            { teamId: partnerTeamId, playerIds: [], assetIds: [partnerSlot.pickId] },
          ],
        },
        {
          sides: [
            { teamId: base.userTeamId, playerIds: [], assetIds: [firstUserLive.pickId] },
            {
              teamId: partnerTeamId,
              playerIds: [],
              assetIds: [partnerSlot.pickId, partnerFuture?.pickId ?? ''].filter(Boolean),
            },
          ],
        },
        {
          sides: [
            {
              teamId: base.userTeamId,
              playerIds: [confirmedUserPlayer.playerId],
              assetIds: [confirmedUserFuture.pickId],
            },
            {
              teamId: partnerTeamId,
              playerIds: partnerPlayer === undefined ? [] : [partnerPlayer.playerId],
              assetIds: [partnerSlot.pickId],
            },
          ],
        },
      ];
      for (const candidate of candidates) {
        if (evaluateUniverseDraftTrade(base, candidate).executable) {
          found = candidate;
          break;
        }
      }
    }
    expect(found).not.toBeNull();
    const proposal = must(found, 'accepted draft-night proposal');

    const snapshot = structuredClone(base);
    const preview = evaluateUniverseDraftTrade(base, proposal);
    expect(base).toEqual(snapshot);
    expect(preview.executable).toBe(true);
    expect(preview.partnerAccepted).toBe(true);
    expect(preview.rosterCountsAfter).toHaveLength(2);

    const partnerSide = must(proposal.sides[1], 'partner side');
    const userSide = must(proposal.sides[0], 'user side');
    const partnerTeamId = partnerSide.teamId;
    const liveDraft = draftOf(base);
    executeUniverseDraftTrade(base, proposal);
    for (const assetId of userSide.assetIds) {
      const slot = liveDraft.order.find((entry) => entry.pickId === assetId);
      if (slot !== undefined && slot.pickNumber > liveDraft.picks.length) {
        expect(slot.teamId).toBe(partnerTeamId);
      }
      const asset = base.draftAssets.find((entry) => entry.pickId === assetId);
      if (asset !== undefined && asset.draftYear > liveDraft.draftYear) {
        expect(asset.ownerTeamId).toBe(partnerTeamId);
      }
    }
    for (const assetId of partnerSide.assetIds) {
      const slot = liveDraft.order.find((entry) => entry.pickId === assetId);
      if (slot !== undefined && slot.pickNumber > liveDraft.picks.length) {
        expect(slot.teamId).toBe(base.userTeamId);
      }
    }
    for (const playerId of userSide.playerIds) {
      expect(base.players.find((player) => player.playerId === playerId)?.teamId).toBe(
        partnerTeamId,
      );
    }
    expect(universeStateSchema.parse(base)).toEqual(base);
  });

  test('no-trade-clause players cannot be packaged from either side', () => {
    const state = startedDraft();
    const draft = draftOf(state);
    const partnerSlot = must(
      draft.order.slice(draft.picks.length).find((slot) => slot.teamId !== state.userTeamId),
      'partner slot',
    );
    const userPlayer = must(
      state.players.find((player) => player.teamId === state.userTeamId),
      'user player',
    );
    userPlayer.contract.noTradeClause = true;
    const userProposal: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [userPlayer.playerId], assetIds: [] },
        { teamId: partnerSlot.teamId, playerIds: [], assetIds: [partnerSlot.pickId] },
      ],
    };
    const preview = evaluateUniverseDraftTrade(state, userProposal);
    expect(preview.executable).toBe(false);
    expect(preview.reasons[0]).toContain('no-trade clause');
    expect(() => executeUniverseDraftTrade(state, userProposal)).toThrow(/no-trade clause/);

    const partnerPlayer = must(
      state.players.find((player) => player.teamId === partnerSlot.teamId),
      'partner player',
    );
    partnerPlayer.contract.noTradeClause = true;
    const partnerProposal: TradeProposal = {
      sides: [
        {
          teamId: state.userTeamId,
          playerIds: [],
          assetIds: [must(draft.order[draft.picks.length], 'next live slot').pickId],
        },
        { teamId: partnerSlot.teamId, playerIds: [partnerPlayer.playerId], assetIds: [] },
      ],
    };
    // User's first remaining slot may be the partner's own in edge orders; use an owned one.
    must(partnerProposal.sides[0], 'user side').assetIds = [
      draft.order.slice(draft.picks.length).find((slot) => slot.teamId === state.userTeamId)
        ?.pickId ?? '',
    ];
    const partnerPreview = evaluateUniverseDraftTrade(state, partnerProposal);
    expect(partnerPreview.executable).toBe(false);
    expect(partnerPreview.reasons[0]).toContain('no-trade clause');
    expect(() => executeUniverseDraftTrade(state, partnerProposal)).toThrow(/no-trade clause/);
  });

  test('ownership and swap bypasses are rejected in preview and execution', () => {
    const state = startedDraft();
    const draft = draftOf(state);
    const partnerSlot = must(
      draft.order.slice(draft.picks.length).find((slot) => slot.teamId !== state.userTeamId),
      'partner slot',
    );
    const thirdTeamAsset = must(
      state.draftAssets.find(
        (asset) =>
          asset.kind === 'pick' &&
          asset.ownerTeamId !== state.userTeamId &&
          asset.ownerTeamId !== partnerSlot.teamId &&
          asset.draftYear > draft.draftYear,
      ),
      'third-team future pick',
    );
    const notOwned: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [], assetIds: [thirdTeamAsset.pickId] },
        { teamId: partnerSlot.teamId, playerIds: [], assetIds: [partnerSlot.pickId] },
      ],
    };
    expect(evaluateUniverseDraftTrade(state, notOwned).executable).toBe(false);
    expect(() => executeUniverseDraftTrade(state, notOwned)).toThrow(/not owned/);

    state.draftAssets.push({
      kind: 'swap',
      pickId: 'swap-user-2031-r1',
      round: 1,
      draftYear: draft.draftYear + 4,
      protection: 'unprotected',
      ownerTeamId: state.userTeamId,
      counterpartyTeamId: partnerSlot.teamId,
    });
    const swapProposal: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [], assetIds: ['swap-user-2031-r1'] },
        { teamId: partnerSlot.teamId, playerIds: [], assetIds: [partnerSlot.pickId] },
      ],
    };
    const swapPreview = evaluateUniverseDraftTrade(state, swapProposal);
    expect(swapPreview.executable).toBe(false);
    expect(swapPreview.reasons[0]).toContain('swap rights');
    expect(() => executeUniverseDraftTrade(state, swapProposal)).toThrow(/swap rights/);

    const unknownProposal: TradeProposal = {
      sides: [
        { teamId: state.userTeamId, playerIds: [], assetIds: ['pick-does-not-exist'] },
        { teamId: partnerSlot.teamId, playerIds: [], assetIds: [partnerSlot.pickId] },
      ],
    };
    expect(() => executeUniverseDraftTrade(state, unknownProposal)).toThrow(/unknown pick/);
  });
});

describe('historical eras outside the four scenarios', () => {
  test('2019 class resolves real identities from a later snapshot season and graduates them', () => {
    const seasonKey = seasonKeySchema.parse('2023-24');
    const race = buildSeasonDraftCandidate({
      franchiseId: 'team-01',
      eraId: '2010s',
      index: 3,
    });
    const realPlayerId = 'p-hist-2019';
    const realPlayer = {
      ...race,
      playerId: playerIdSchema.parse(realPlayerId),
      playerVersionId: playerVersionId(
        playerIdSchema.parse(realPlayerId),
        franchiseIdSchema.parse('team-01'),
        '2010s',
        seasonKey,
      ),
      franchiseId: franchiseIdSchema.parse('team-01'),
      seasonKey,
      displayName: 'Era Wing 2019',
      age: 23,
      isRookie: false,
      draftYear: 2019,
      draftPick: 1,
      summaryRatings: { ...race.summaryRatings, overallRating: 90 },
    };
    const filler = buildSeasonDraftCandidate({
      franchiseId: 'team-02',
      eraId: '2010s',
      index: 4,
    });
    const catalog: UniverseHistoricalCatalog = {
      schemaVersion: 1,
      catalogVersion: 'test-era-catalog',
      seasons: [
        {
          seasonKey,
          seasonYear: 2023,
          teams: [
            {
              teamId: franchiseIdSchema.parse('team-01'),
              displayName: 'Team 1',
              abbreviation: 'T1',
              conference: 'east',
              roster: [realPlayer],
            },
            {
              teamId: franchiseIdSchema.parse('team-02'),
              displayName: 'Team 2',
              abbreviation: 'T2',
              conference: 'west',
              roster: [{ ...filler, draftYear: 2016, isRookie: false, age: 26 }],
            },
          ],
        },
      ],
    };
    expect(historicalDraftYears(catalog)).toContain(2019);

    const state = buildLeague(2018);
    startUniverseDraft(state);
    expect(draftOf(state).draftYear).toBe(2019);
    const prospects = generateUniverseProspects(state, 2019, draftOf(state).classSeed, catalog);
    const historical = prospects.find((prospect) => prospect.displayName === 'Era Wing 2019');
    expect(historical?.historicalPlayerId).toBe(realPlayerId);

    revealUniverseLottery(state, 99);
    runUniverseDraft(state, catalog);
    expect(state.draft?.completed).toBe(true);
    const graduated = state.players.find((player) => player.playerId === realPlayerId);
    expect(graduated?.displayName).toBe('Era Wing 2019');
    expect(universeStateSchema.parse(state)).toEqual(state);
  });

  test('legacy-shaped v1 draft save loads, keeps the same board, and completes', () => {
    const state = buildLeague();
    state.phase = 'lottery-and-draft';
    startUniverseDraft(state);
    revealUniverseLottery(state, 99);
    const draftYear = draftOf(state).draftYear;
    const classSeed = draftOf(state).classSeed;
    const before = generateUniverseProspects(state, draftYear, classSeed).map((prospect) => ({
      id: prospect.prospectId,
      name: prospect.displayName,
      overall: prospect.trueOverall,
    }));

    const legacy = structuredClone(state);
    const legacyDraft = legacy.draft as unknown as Record<string, unknown>;
    delete legacyDraft['udfaProspects'];
    delete legacyDraft['lotteryRevealCount'];
    delete legacyDraft['summerLeagueInviteIds'];
    delete legacyDraft['summerLeagueLines'];
    delete legacyDraft['workoutProspectIds'];
    delete legacyDraft['udfaSignedProspectIds'];
    const parsed = universeStateSchema.parse(legacy);
    expect(
      generateUniverseProspects(parsed, draftYear, classSeed).map((prospect) => ({
        id: prospect.prospectId,
        name: prospect.displayName,
        overall: prospect.trueOverall,
      })),
    ).toEqual(before);

    runUniverseDraft(parsed);
    expect(parsed.draft?.completed).toBe(true);
    for (const pick of draftOf(parsed).picks) {
      expect(
        parsed.players.some(
          (player) =>
            player.playerId === pick.prospectId ||
            player.playerId === (pick.historicalPlayerId as typeof pick.prospectId),
        ),
      ).toBe(true);
    }
  });
});

describe('identity sim effects', () => {
  test('work-ethic and injury multipliers are monotonic', () => {
    expect(workEthicGrowthMultiplier(undefined)).toBe(1);
    expect(injuryRiskMultiplier(undefined)).toBe(1);
    const baseProspect = createUniverseProspect({
      draftYear: 2027,
      index: 0,
      classSeed: RUN_SEED,
      profileSeed: testSeed('mult'),
    });
    const base = must(baseProspect.identity, 'prospect identity');
    const relentless = workEthicGrowthMultiplier({ ...base, workEthicScore: 95 });
    const low = workEthicGrowthMultiplier({ ...base, workEthicScore: 15 });
    expect(relentless).toBeGreaterThan(1);
    expect(low).toBeLessThan(1);
    expect(injuryRiskMultiplier({ ...base, injuryHistoryTier: 'clean' })).toBeLessThan(
      injuryRiskMultiplier({ ...base, injuryHistoryTier: 'major-red-flag' }),
    );
  });

  test('relentless prospects outgrow identical low-motor twins in progression', () => {
    const makeState = (workEthicScore: number): UniverseState => {
      const state = buildLeague();
      const prospect = createUniverseProspect({
        draftYear: 2027,
        index: 4,
        classSeed: RUN_SEED,
        profileSeed: testSeed('twin'),
      });
      const userPlayers = state.players.filter((p) => p.teamId === state.userTeamId);
      const hero = must(userPlayers[0], 'first user player');
      const twin: UniversePlayer = {
        ...hero,
        age: 20,
        summaryRatings: { overallRating: 70, offenseRating: 70, defenseRating: 70 },
        detailedRatings: prospect.detailedRatings,
        tendencies: prospect.tendencies,
        stamina: prospect.stamina,
        durability: prospect.durability,
        potentialOverall: 85,
        peakOverall: 70,
        identity: { ...must(prospect.identity, 'prospect identity'), workEthicScore },
      };
      state.players = state.players.map((p) => (p.playerId === hero.playerId ? twin : p));
      return state;
    };
    const relentlessState = makeState(96);
    const lowState = makeState(12);
    advanceUniverseProgression(relentlessState);
    advanceUniverseProgression(lowState);
    const heroId = relentlessState.players.find((p) => p.age === 21)?.playerId;
    const relentlessHero = must(
      relentlessState.players.find((p) => p.playerId === heroId),
      'relentless hero',
    );
    const lowHero = must(
      lowState.players.find((p) => p.playerId === heroId),
      'low-motor hero',
    );
    const ratingSum = (player: UniversePlayer): number =>
      Object.values(player.detailedRatings).reduce((sum, v) => sum + v, 0);
    expect(ratingSum(relentlessHero)).toBeGreaterThan(ratingSum(lowHero));
    expect(relentlessHero.summaryRatings.overallRating).toBeGreaterThanOrEqual(
      lowHero.summaryRatings.overallRating,
    );
  });

  test('buried prospects lose ceiling (dynamic potential) while played twins keep pace', () => {
    const makeState = (actualMinutes: number): UniverseState => {
      const state = buildLeague();
      const prospect = createUniverseProspect({
        draftYear: 2027,
        index: 4,
        classSeed: RUN_SEED,
        profileSeed: testSeed('twin'),
      });
      const userPlayers = state.players.filter((p) => p.teamId === state.userTeamId);
      const hero = must(userPlayers[0], 'first user player');
      const twin: UniversePlayer = {
        ...hero,
        // Age 23 puts the Steady peak window (25-27) close enough that a
        // zero-minutes season genuinely falls behind the required pace.
        age: 23,
        trajectory: 'Steady',
        summaryRatings: { overallRating: 70, offenseRating: 70, defenseRating: 70 },
        detailedRatings: prospect.detailedRatings,
        tendencies: prospect.tendencies,
        stamina: prospect.stamina,
        durability: prospect.durability,
        potentialOverall: 92,
        peakOverall: 70,
        identity: { ...must(prospect.identity, 'prospect identity'), workEthicScore: 60 },
      };
      state.players = state.players.map((p) => (p.playerId === hero.playerId ? twin : p));
      const gamesPlayed = actualMinutes > 0 ? 60 : 0;
      const row: UniversePlayerSeasonStats = {
        playerId: hero.playerId,
        teamId: hero.teamId,
        gamesPlayed,
        starts: 0,
        seconds: actualMinutes * gamesPlayed * 60,
        points: 0,
        rebounds: 0,
        offRebounds: 0,
        assists: 0,
        steals: 0,
        blocks: 0,
        turnovers: 0,
        fouls: 0,
        fgm: 0,
        fga: 0,
        tpm: 0,
        tpa: 0,
        ftm: 0,
        fta: 0,
      };
      state.season.playerStats.push(row);
      return state;
    };
    const playedState = makeState(26);
    const buriedState = makeState(0);
    advanceUniverseProgression(playedState);
    advanceUniverseProgression(buriedState);
    const heroId = playedState.players.find((p) => p.age === 24)?.playerId;
    const playedHero = must(
      playedState.players.find((p) => p.playerId === heroId),
      'played hero',
    );
    const buriedHero = must(
      buriedState.players.find((p) => p.playerId === heroId),
      'buried hero',
    );
    expect(buriedHero.potentialOverall).toBeLessThan(92);
    expect(playedHero.potentialOverall).toBeGreaterThanOrEqual(buriedHero.potentialOverall);
    expect(playedHero.summaryRatings.overallRating).toBeGreaterThan(
      buriedHero.summaryRatings.overallRating,
    );
  });
});

describe('historical identity derivation (catalog veterans)', () => {
  const HEALTHY_FACTS: HistoricalCareerFacts = {
    catalogSeasons: 9,
    totalGames: 640,
    peakMinutesPerGame: 34,
    lowAvailabilitySeasons: 0,
    ironSeasons: 6,
  };

  function blankVeteran(): UniversePlayer {
    const playerId = playerIdSchema.parse('hist-vet-blank');
    return createSyntheticUniversePlayer({
      playerId,
      playerVersionId: playerVersionId(
        playerId,
        franchiseIdSchema.parse('lakers'),
        'hot-seat',
        seasonKeyForYear(2026),
      ),
      displayName: 'Blank Veteran',
      teamId: franchiseIdSchema.parse('lakers'),
      age: 24,
      primaryPosition: 'SG',
      playablePositions: ['SG', 'SF'],
      overall: 86,
      seed: testSeed('hist-vet-profile'),
      trajectorySeed: testSeed('hist-vet-career'),
      contract: {
        salaryDollars: 20_000_000,
        yearsRemaining: 3,
        optionType: 'none',
        rookieScale: false,
        birdRights: true,
      },
      isRookie: false,
      draftYear: null,
    });
  }

  test('derives deterministically from career facts — fragile availability flips archetype and schema tiers', () => {
    const veteran = blankVeteran();
    expect(veteran.identity).toBeUndefined();
    const healthy = deriveHistoricalIdentity(veteran, HEALTHY_FACTS, RUN_SEED);
    expect(deriveHistoricalIdentity(veteran, HEALTHY_FACTS, RUN_SEED)).toEqual(healthy);
    // Synthetic health profiles rate durability below the catalog's ~95
    // baseline, so assert the gap below rather than an absolute band.
    expect(healthy.injuryPronenessScore).toBeLessThan(40);

    const fragile = deriveHistoricalIdentity(
      veteran,
      { ...HEALTHY_FACTS, lowAvailabilitySeasons: 3, ironSeasons: 0 },
      RUN_SEED,
    );
    expect(fragile.injuryPronenessScore).toBeGreaterThan(healthy.injuryPronenessScore + 30);
    expect(fragile.archetype).toBe('fragile-high-ceiling');

    const schemaIdentity = universePlayerIdentitySchema.parse(
      historicalSchemaIdentityFor(healthy, veteran),
    );
    expect(schemaIdentity.workEthicScore).toBe(healthy.workEthicScore);
    expect(new Set(schemaIdentity.traits).size).toBe(schemaIdentity.traits.length);
    expect(schemaIdentity.traits.length).toBeLessThanOrEqual(4);
    expect(injuryRiskMultiplier(historicalSchemaIdentityFor(fragile, veteran))).toBeGreaterThan(
      injuryRiskMultiplier(schemaIdentity),
    );
  });

  test('single-candidate facts read anchored availability', () => {
    const candidate = buildSeasonDraftCandidate({
      franchiseId: 'lakers',
      eraId: '1990s',
      index: 3,
    });
    const anchors = must(candidate.anchors, 'fixture anchors');
    const iron = careerFactsForCandidate({
      ...candidate,
      anchors: { ...anchors, gamesPlayed: 78, minutesPerGame: 34 },
    });
    expect(iron).toMatchObject({
      catalogSeasons: 1,
      totalGames: 78,
      lowAvailabilitySeasons: 0,
      ironSeasons: 1,
    });
    const worn = careerFactsForCandidate({
      ...candidate,
      anchors: { ...anchors, gamesPlayed: 41, minutesPerGame: 30 },
    });
    expect(worn.lowAvailabilitySeasons).toBe(1);
    expect(worn.ironSeasons).toBe(0);
  });

  test('historical conversion assigns a deterministic derived identity', () => {
    const candidate = buildSeasonDraftCandidate({
      franchiseId: 'lakers',
      eraId: '1990s',
      index: 3,
    });
    const anchors = must(candidate.anchors, 'fixture anchors');
    const historical = {
      ...candidate,
      summaryRatings: { overallRating: 90, offenseRating: 88, defenseRating: 85 },
      anchors: { ...anchors, gamesPlayed: 78, minutesPerGame: 34 },
      age: 33,
      draftYear: 2011,
      isRookie: false,
    };
    const input = {
      teamId: franchiseIdSchema.parse('lakers'),
      seasonYear: 2026,
      seasonKey: seasonKeyForYear(2026),
      runSeed: RUN_SEED,
      specs: [],
    } as const;
    const converted = toUniverseHistoricalPlayer(historical, input);
    const parsed = universePlayerIdentitySchema.parse(must(converted.identity, 'derived identity'));
    const profile = deriveHistoricalIdentity(
      converted,
      careerFactsForCandidate(historical),
      RUN_SEED,
    );
    expect(parsed.workEthicScore).toBe(profile.workEthicScore);
    expect(toUniverseHistoricalPlayer(historical, input).identity).toEqual(converted.identity);

    const worn = toUniverseHistoricalPlayer(
      { ...historical, anchors: { ...anchors, gamesPlayed: 41, minutesPerGame: 30 } },
      input,
    );
    expect(injuryRiskMultiplier(worn.identity)).toBeGreaterThan(
      injuryRiskMultiplier(converted.identity),
    );
  });
});

describe('draft variance and AI scouting boards', () => {
  test('class strength shifts whole classes between thin and loaded years', () => {
    const years = Array.from({ length: 40 }, (_, index) => 2027 + index);
    const scanned = years.map((year) => ({
      year,
      offset: classStrengthOffsetFor(RUN_SEED, year),
    }));
    const weak = must(
      scanned.reduce((a, b) => (a.offset <= b.offset ? a : b)),
      'weakest year',
    );
    const strong = must(
      scanned.reduce((a, b) => (a.offset >= b.offset ? a : b)),
      'strongest year',
    );
    expect(strong.offset - weak.offset).toBeGreaterThanOrEqual(4);
    const meanOverall = (draftYear: number): number => {
      const prospects = createUniverseProspectClass({
        draftYear,
        classSeed: RUN_SEED,
        profileSeedFor: (index) => testSeed(`class-strength-${String(index)}`),
      });
      return prospects.reduce((sum, prospect) => sum + prospect.trueOverall, 0) / prospects.length;
    };
    expect(meanOverall(strong.year)).toBeGreaterThan(meanOverall(weak.year) + 2);
  });

  test('round 2 follows pre-lottery order, not the drawn top four', () => {
    const state = buildLeague();
    startUniverseDraft(state);
    const draft = draftOf(state);
    const preLotteryOrder = [...draft.lottery.reveal]
      .sort((left, right) => left.preLotterySlot - right.preLotterySlot)
      .map((entry) => entry.teamId);
    const roundTwoOriginals = draft.order
      .filter((slot) => slot.round === 2)
      .slice(0, preLotteryOrder.length)
      .map((slot) => slot.originalTeamId);
    expect(roundTwoOriginals).toEqual(preLotteryOrder);
  });

  test('user workouts do not leak into AI boards, and AI picks stay deterministic', () => {
    let compared = 0;
    for (let attempt = 0; attempt < 12 && compared < 3; attempt += 1) {
      const runSeed = testSeed(`ai-board-leak-${String(attempt)}`);
      const plain = buildLeague();
      plain.runSeed = runSeed;
      startUniverseDraft(plain);
      revealUniverseLottery(plain, 99);
      const plainResult = simulateUniverseDraftPicks(plain);
      if (plainResult.picksMade === 0) continue;
      const expected = draftOf(plain).picks.map((pick) => [pick.pickNumber, pick.prospectId]);

      const workedOut = buildLeague();
      workedOut.runSeed = runSeed;
      startUniverseDraft(workedOut);
      scoutUniverseProspect(workedOut, 'hs-2027-p001');
      revealUniverseLottery(workedOut, 99);
      const workedResult = simulateUniverseDraftPicks(workedOut);
      expect(workedResult.picksMade).toBe(plainResult.picksMade);
      expect(draftOf(workedOut).picks.map((pick) => [pick.pickNumber, pick.prospectId])).toEqual(
        expected,
      );
      compared += 1;
    }
    expect(compared).toBeGreaterThan(0);
  });
});
