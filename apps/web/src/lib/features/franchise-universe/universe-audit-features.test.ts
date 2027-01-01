import { describe, expect, test } from 'bun:test';
import type { UniverseState } from '@hoop-rush/data-contracts';
import { buildTestLeague } from './universe-test-league.ts';
import { buildUniverseSimRecap, simRecapShouldAutoShow, type UniverseSimRecap } from './universe-sim-recap.ts';
import {
  defaultUniversePauseSettings,
  pausePresetLiveOfferValue,
  pauseSettingsForPreset,
  universePauseHitFor,
} from './universe-pause-conditions.ts';
import { promiseBadgeForRow, promiseTrackerForRun } from './universe-promise-tracker.ts';
import { wirePostAgeLabelFor, wireSimAgeLabel } from './universe-wire-social.ts';
import { stretchStakesFor } from './universe-stretch-stakes.ts';
import { trackedUserPicks, tradeRetrospectivesFor } from './universe-trade-retrospectives.ts';
import { developmentSpotlightForRun } from './universe-development-spotlight.ts';
import { partnerAskOf } from './universe-trade-verdict.ts';

function clone(state: UniverseState): UniverseState {
  return JSON.parse(JSON.stringify(state)) as UniverseState;
}

function statsRow(run: UniverseState, playerId: string, overrides: Partial<UniverseState['season']['playerStats'][number]> = {}) {
  const player = run.players.find((entry) => entry.playerId === playerId)!;
  run.season.playerStats.push({
    playerId: player.playerId,
    teamId: player.teamId,
    gamesPlayed: 20,
    starts: 20,
    seconds: 20 * 60 * 20,
    points: 400,
    rebounds: 100,
    offRebounds: 20,
    assists: 60,
    steals: 10,
    blocks: 5,
    turnovers: 30,
    fouls: 40,
    fgm: 150,
    fga: 320,
    tpm: 40,
    tpa: 110,
    ftm: 60,
    fta: 75,
    ...overrides,
  } as never);
}

describe('audit §5.1 post-simulation recap', () => {
  test('diffs record, medical, and league movement between snapshots', () => {
    const before = buildTestLeague();
    const after = clone(before);
    after.season.completedRegularSlots = before.season.completedRegularSlots + 5;
    const userStar = after.players.find((player) => player.teamId === after.userTeamId)!;
    after.injuryEvents.push({
      eventId: 'inj-1',
      seasonKey: after.seasonKey,
      seasonYear: after.seasonYear,
      dayOffset: 100,
      slot: after.season.completedRegularSlots,
      phase: 'regular',
      teamId: after.userTeamId,
      playerId: userStar.playerId,
      displayName: userStar.displayName,
      injuryLabel: 'ankle sprain',
      gamesOut: 14,
    } as never);
    const rival = after.teams.find((team) => team.teamId !== after.userTeamId)!;
    after.leagueTransactions.push({
      transactionId: 'tx-1',
      seasonKey: after.seasonKey,
      slot: after.season.completedRegularSlots,
      kind: 'ai-trade',
      teamAId: rival.teamId,
      teamAName: rival.displayName,
      teamBId: after.userTeamId,
      teamBName: 'Team 0',
      teamAOutgoingPlayerNames: ['Team 1 Player 0'],
      teamAOutgoingAssetLabels: [],
      teamBOutgoingPlayerNames: [],
      teamBOutgoingAssetLabels: [],
      teamANetGain: 1,
      teamBNetGain: -1,
      teamCId: null,
      teamCName: null,
      teamCOutgoingPlayerNames: [],
      teamCOutgoingAssetLabels: [],
      teamCNetGain: null,
      summary: 'Team 1 sends Team 1 Player 0 to Team 0.',
    } as never);

    const recap = buildUniverseSimRecap(before, after);
    expect(recap).not.toBeNull();
    expect(recap?.medical.some((note) => note.line.includes(userStar.displayName))).toBe(true);
    expect(recap?.aroundLeague.some((note) => note.line.includes('Team 1 Player 0'))).toBe(true);
    expect(recap?.gamesSimulated).toBe(0);
    // A 14-game injury is exactly the kind of thing a deep sim should stop for.
    expect(recap?.urgent).toBe(true);
  });

  test('minor injuries and quiet batches stay non-urgent; fresh pending offers are urgent', () => {
    const before = buildTestLeague();
    const quiet = clone(before);
    quiet.season.completedRegularSlots = before.season.completedRegularSlots + 5;
    const hurt = quiet.players.find((player) => player.teamId === quiet.userTeamId)!;
    quiet.injuryEvents.push({
      eventId: 'inj-minor',
      seasonKey: quiet.seasonKey,
      seasonYear: quiet.seasonYear,
      dayOffset: 100,
      slot: quiet.season.completedRegularSlots,
      phase: 'regular',
      teamId: quiet.userTeamId,
      playerId: hurt.playerId,
      displayName: hurt.displayName,
      injuryLabel: 'sore knee',
      gamesOut: 3,
    } as never);
    const quietRecap = buildUniverseSimRecap(before, quiet);
    expect(quietRecap?.medical.some((note) => note.line.includes(hurt.displayName))).toBe(true);
    expect(quietRecap?.urgent).toBe(false);

    const offered = clone(quiet);
    offered.incomingTradeOffers.push({
      offerId: 'offer-urgent',
      seasonKey: offered.seasonKey,
      partnerTeamId: 'team-01',
      partnerTeamName: 'Team 1',
      proposal: { sides: [] },
      status: 'pending',
      marketWindow: 'quiet-early',
      createdSlot: offered.season.completedRegularSlots,
      expiresSlot: null,
      resolvedSlot: null,
      edited: false,
      userNetGain: 0,
      partnerNetGain: 0,
    } as never);
    expect(buildUniverseSimRecap(before, offered)?.urgent).toBe(true);
  });

  test('auto-show policy: small batches always surface, deep sims only when something matters', () => {
    const stub = (gamesSimulated: number, urgent: boolean): UniverseSimRecap => ({
      kind: 'sim-recap',
      gamesSimulated,
      urgent,
      recordLine: '',
      seedLine: null,
      results: [],
      playerOfStretch: null,
      biggestWinLine: null,
      nextGameLine: null,
      trending: [],
      rotation: [],
      medical: [],
      aroundLeague: [],
      offers: [],
      attention: [],
    });
    const quiet = { pausedByCondition: false, phaseChanged: false };
    expect(simRecapShouldAutoShow(stub(1, false), quiet)).toBe(true);
    expect(simRecapShouldAutoShow(stub(2, false), quiet)).toBe(true);
    expect(simRecapShouldAutoShow(stub(3, false), quiet)).toBe(false);
    expect(simRecapShouldAutoShow(stub(12, false), quiet)).toBe(false);
    expect(simRecapShouldAutoShow(stub(12, true), quiet)).toBe(true);
    expect(simRecapShouldAutoShow(stub(12, false), { pausedByCondition: true, phaseChanged: false })).toBe(true);
    expect(simRecapShouldAutoShow(stub(12, false), { pausedByCondition: false, phaseChanged: true })).toBe(true);
  });
});

describe('audit §5.2 pause conditions', () => {
  test('offer pauses are automation-owned (not in the evaluator); injury pauses; presets map to the setting', () => {
    const before = buildTestLeague();
    const after = clone(before);
    after.season.completedRegularSlots += 1;
    after.incomingTradeOffers.push({
      offerId: 'offer-1',
      seasonKey: after.seasonKey,
      partnerTeamId: 'team-01',
      partnerTeamName: 'Team 1',
      proposal: { sides: [] },
      status: 'pending',
      marketWindow: 'quiet-early',
      createdSlot: after.season.completedRegularSlots,
      expiresSlot: null,
      resolvedSlot: null,
      edited: false,
      userNetGain: 0,
      partnerNetGain: 0,
    } as never);
    // The evaluator no longer owns offers: the automation setting does.
    expect(universePauseHitFor(before, after, defaultUniversePauseSettings())).toBeNull();
    expect(pausePresetLiveOfferValue('balanced')).toBe(true);
    expect(pausePresetLiveOfferValue('hands-on')).toBe(true);
    expect(pausePresetLiveOfferValue('fly-through')).toBe(false);

    const hurt = clone(before);
    hurt.season.completedRegularSlots += 1;
    const star = hurt.players.find((player) => player.teamId === hurt.userTeamId)!;
    hurt.injuryEvents.push({
      eventId: 'inj-9',
      seasonKey: hurt.seasonKey,
      seasonYear: hurt.seasonYear,
      dayOffset: 100,
      slot: hurt.season.completedRegularSlots,
      phase: 'regular',
      teamId: hurt.userTeamId,
      playerId: star.playerId,
      displayName: star.displayName,
      injuryLabel: 'knee sprain',
      gamesOut: 18,
    } as never);
    expect(universePauseHitFor(before, hurt, defaultUniversePauseSettings())?.id).toBe('major-injury');
    expect(universePauseHitFor(before, hurt, pauseSettingsForPreset('fly-through'))).toBeNull();
  });

  test('deadline condition fires once when crossing three slots out', () => {
    const before = buildTestLeague();
    const deadline = before.header.tradeDeadlineSlot;
    before.season.completedRegularSlots = deadline - 4;
    const after = clone(before);
    after.season.completedRegularSlots = deadline - 3;
    expect(universePauseHitFor(before, after, defaultUniversePauseSettings())?.id).toBe('deadline-approaching');
    const later = clone(after);
    later.season.completedRegularSlots = deadline - 2;
    expect(universePauseHitFor(after, later, defaultUniversePauseSettings())?.id).not.toBe('deadline-approaching');
  });
});

describe('audit §4.4 promise tracker', () => {
  test('judges actual minutes against the promise and badges the board', () => {
    const run = buildTestLeague();
    const player = run.players.find((entry) => entry.teamId === run.userTeamId)!;
    run.rolePromises = {
      [player.playerId]: { teamId: run.userTeamId, role: 'star', minutes: 34, madeSeasonYear: 2026, expiresSeasonYear: 2028 },
    };
    statsRow(run, player.playerId, { seconds: 20 * 60 * 20 }); // 20 MPG vs 34 promised
    const rows = promiseTrackerForRun(run);
    expect(rows[0]?.status).toBe('falling-behind');
    expect(promiseBadgeForRow(rows[0]!).label).toContain('behind');

    const lapsed = clone(run);
    lapsed.rolePromises![player.playerId] = {
      teamId: run.userTeamId,
      role: 'star',
      minutes: 34,
      madeSeasonYear: 2022,
      expiresSeasonYear: 2024,
    };
    expect(promiseTrackerForRun(lapsed)[0]?.status).toBe('concluding');
  });
});

describe('audit §2.5 wire timestamps use the sim clock', () => {
  test('ages advance with completed slots and read last season correctly', () => {
    const run = buildTestLeague();
    const completed = run.season.completedRegularSlots;
    expect(wireSimAgeLabel(run, completed)).toBe('Today');
    expect(wireSimAgeLabel(run, completed - 3)).toBe('3 games ago');
    expect(wireSimAgeLabel(run, null, '2025-26')).toBe('Last season');
  });

  test('a rumor post resolves its age from the rumor slot', () => {
    const run = buildTestLeague();
    const completed = run.season.completedRegularSlots;
    run.tradeRumors = [
      {
        rumorId: 'rumor-1',
        seasonKey: run.seasonKey,
        marketWindow: 'quiet-early',
        kind: 'quiet-feeler',
        status: 'open',
        slot: completed - 2,
        resolveSlot: completed + 2,
        playerId: null,
        playerName: null,
        teamId: run.userTeamId,
        teamName: 'Team 0',
        partnerTeamId: null,
        partnerTeamName: null,
        thirdTeamId: null,
        thirdTeamName: null,
        headline: 'Phones buzzing',
        detail: 'Buzz.',
        confidence: 50,
        proposal: null,
      } as never,
    ];
    const label = wirePostAgeLabelFor(
      {
        persona: 'insider',
        era: 'modern',
        sparkId: 'hot-seat:rumor:rumor-1',
        playerName: null,
        teamName: null,
        headline: 'Phones buzzing',
        body: 'x',
      },
      run,
    );
    expect(label).toBe('2 games ago');
  });
});

describe('audit §13 late-season stakes', () => {
  test('produces seed-race lines from standings rows', () => {
    const run = buildTestLeague();
    run.season.completedRegularSlots = 60;
    const row = (teamId: string, displayName: string, wins: number, losses: number, seed: number, qualified: boolean) =>
      ({
        teamId,
        displayName,
        abbreviation: displayName.slice(0, 2).toUpperCase(),
        conference: teamId === 'team-00' || teamId === 'team-01' ? 'east' : 'west',
        wins,
        losses,
        gamesPlayed: wins + losses,
        winPct: wins / Math.max(1, wins + losses),
        pointsFor: 6000,
        pointsAgainst: 5900,
        pointDifferential: 100,
        seed,
        qualified,
        streak: 0,
      }) as never;
    const standings = {
      east: [row('team-01', 'Team 1', 45, 25, 1, true), row('team-00', 'Team 0', 43, 27, 2, true)],
      west: [row('team-02', 'Team 2', 30, 30, 1, true), row('team-03', 'Team 3', 20, 40, 2, false)],
    };
    const stakes = stretchStakesFor(run, standings);
    expect(stakes).not.toBeNull();
    expect(stakes?.headline).toContain('#2');
    // 45-25 vs 43-27 is two games behind, not four (GB halves the diffs).
    expect(stakes?.lines.some((line) => line.includes('2 games behind'))).toBe(true);
  });
});

describe('audit §12 trade retrospectives and pick tracking', () => {
  test('attributes deals by destination cycle and tracks rival-owned firsts', () => {
    const run = buildTestLeague();
    const moved = run.players.find((player) => player.teamId === 'team-01')!;
    statsRow(run, moved.playerId, { points: 600, rebounds: 200, assists: 100, gamesPlayed: 20 });
    run.leagueTransactions.push({
      transactionId: 'tx-9',
      seasonKey: run.seasonKey,
      slot: 30,
      kind: 'ai-trade',
      teamAId: 'team-01',
      teamAName: 'Team 1',
      teamBId: 'team-02',
      teamBName: 'Team 2',
      teamAOutgoingPlayerNames: [moved.displayName],
      teamAOutgoingAssetLabels: [],
      teamBOutgoingPlayerNames: [],
      teamBOutgoingAssetLabels: ['2028 1st-round pick (top-3)'],
      teamANetGain: 2,
      teamBNetGain: -2,
      teamCId: null,
      teamCName: null,
      teamCOutgoingPlayerNames: [],
      teamCOutgoingAssetLabels: [],
      teamCNetGain: null,
      summary: 'Team 1 sends a star to Team 2.',
    } as never);
    const retros = tradeRetrospectivesFor(run);
    // No player ids on this fixture deal: legacy path, never graded.
    expect(retros[0]?.tracked).toBe(false);
    expect(retros[0]?.verdict).toContain('not graded');
    expect(
      retros[0]?.lines.some(
        (line) => line.playerName === moved.displayName && line.seasonLine !== null && line.receivedByTeamName === 'Team 2',
      ),
    ).toBe(true);

    // Tracked three-team deal: each player credits exactly one receiver.
    const pA = run.players.find((player) => player.teamId === 'team-01')!;
    const pB = run.players.find((player) => player.teamId === 'team-02')!;
    const pC = run.players.find((player) => player.teamId === 'team-03')!;
    run.leagueTransactions.push({
      transactionId: 'tx-3team',
      seasonKey: run.seasonKey,
      slot: 31,
      kind: 'ai-trade',
      teamAId: 'team-01',
      teamAName: 'Team 1',
      teamBId: 'team-02',
      teamBName: 'Team 2',
      teamAOutgoingPlayerNames: [pA.displayName],
      teamAOutgoingPlayerIds: [pA.playerId],
      teamAOutgoingAssetLabels: [],
      teamBOutgoingPlayerNames: [pB.displayName],
      teamBOutgoingPlayerIds: [pB.playerId],
      teamBOutgoingAssetLabels: [],
      teamANetGain: 3,
      teamBNetGain: 1,
      teamCId: 'team-03',
      teamCName: 'Team 3',
      teamCOutgoingPlayerNames: [pC.displayName],
      teamCOutgoingPlayerIds: [pC.playerId],
      teamCOutgoingAssetLabels: [],
      teamCNetGain: -4,
      summary: 'Three-team shuffle.',
    } as never);
    const trackedDeal = tradeRetrospectivesFor(run).find((deal) => deal.transactionId === 'tx-3team')!;
    expect(trackedDeal.tracked).toBe(true);
    expect(trackedDeal.verdict).toContain('Priced at the time');
    expect(trackedDeal.verdict).not.toContain('winning');
    expect(trackedDeal.lines.find((line) => line.playerName === pA.displayName)?.receivedByTeamName).toBe('Team 2');
    expect(trackedDeal.lines.find((line) => line.playerName === pB.displayName)?.receivedByTeamName).toBe('Team 3');
    expect(trackedDeal.lines.find((line) => line.playerName === pC.displayName)?.receivedByTeamName).toBe('Team 1');

    const ownFirst = run.draftAssets.find(
      (asset) => asset.kind === 'pick' && asset.round === 1 && asset.originalTeamId === run.userTeamId && asset.draftYear > run.seasonYear,
    )!;
    ownFirst.ownerTeamId = 'team-01' as never;
    const tracked = trackedUserPicks(run);
    expect(tracked.some((pick) => pick.pickId === ownFirst.pickId && pick.tone === 'negative')).toBe(true);
  });
});

describe('audit §15 development spotlight', () => {
  test('surfaces in-season overall-review gains', () => {
    const run = buildTestLeague();
    const player = run.players.find((entry) => entry.teamId === run.userTeamId)!;
    player.overallReview = {
      seasonKey: run.seasonKey,
      abilityOverall: 80,
      performanceOverall: 82,
      impactOverall: 79,
      overall: 81,
      previousOverall: 78,
      delta: 3,
      sampleGames: 30,
      reasons: ['Production ahead of kit'],
      updatedAtSlot: 30,
    } as never;
    const lines = developmentSpotlightForRun(run);
    expect(lines.some((line) => line.playerId === player.playerId && line.headline.includes('+3'))).toBe(true);
  });
});

describe('audit §3.6 partner asks', () => {
  test('names the missing lead guard when the partner shops for creation', () => {
    const run = buildTestLeague();
    const partnerId = 'team-01' as const;
    for (const player of run.players) {
      if (player.teamId !== partnerId) continue;
      if (player.positions.primary === 'PG' || player.positions.playable.includes('PG')) {
        player.positions = {
          ...player.positions,
          primary: 'SG',
          playable: player.positions.playable.filter((pos) => pos !== 'PG').concat('SG') as never,
        };
      }
    }
    const userBig = run.players.find((player) => player.teamId === run.userTeamId && player.positions.playable.includes('C'))!;
    const partnerPiece = run.players.find((player) => player.teamId === partnerId)!;
    const proposal = {
      sides: [
        { teamId: run.userTeamId, playerIds: [userBig.playerId], assetIds: [] },
        { teamId: partnerId, playerIds: [partnerPiece.playerId], assetIds: [] },
      ],
    } as never;
    const evaluation = { partner: { teamId: partnerId, accepted: false } } as never;
    const ask = partnerAskOf(run, proposal, evaluation);
    expect(ask).toContain('lead guard');
  });
});
