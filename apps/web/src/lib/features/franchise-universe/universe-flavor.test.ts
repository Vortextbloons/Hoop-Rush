import { describe, expect, test } from 'bun:test';
import { franchiseIdSchema } from '@hoop-rush/data-contracts';
import { flavorMapOf, prospectTraitLabel, standingsTellOf, teamFlavorOf } from './universe-flavor.ts';
import { buildTestLeague } from './universe-test-league.ts';

describe('player flavor contract tells', () => {
  test('a final-year team option reads as an option tell, not a prove-it year', () => {
    const state = buildTestLeague();
    const player = state.players.find((entry) => entry.teamId === state.userTeamId);
    if (player === undefined) throw new Error('missing user player');
    player.contract.optionType = 'team';
    player.contract.yearsRemaining = 1;
    player.contract.rookieScale = false;

    const flavor = flavorMapOf(state).get(player.playerId);
    expect(flavor?.contractTells.join(' ')).toContain('Team option');
    expect(flavor?.contractTells.join(' ')).not.toContain('Prove-it');
  });

  test('three straight rises read as a climbing arc, three drops as a fading one', () => {
    const rising = buildTestLeague();
    const climber = rising.players.find((entry) => entry.teamId === rising.userTeamId);
    if (climber === undefined) throw new Error('missing user player');
    climber.developmentHistory = [70, 72, 74].map((overall) => ({ overall }) as never);
    climber.summaryRatings.overallRating = 76;
    expect(flavorMapOf(rising).get(climber.playerId)?.arcTell).toBe('Climbing arc · +6 over 3 summers');

    const fading = buildTestLeague();
    const fader = fading.players.find((entry) => entry.teamId === fading.userTeamId);
    if (fader === undefined) throw new Error('missing user player');
    fader.developmentHistory = [80, 78, 76].map((overall) => ({ overall }) as never);
    fader.summaryRatings.overallRating = 74;
    expect(flavorMapOf(fading).get(fader.playerId)?.arcTell).toBe('Fading arc · −6 over 3 summers');
  });

  test('stat-line volume reads as iron-man, hack-target, and deep-ball tells', () => {
    const state = buildTestLeague();
    const player = state.players.find((entry) => entry.teamId === state.userTeamId);
    if (player === undefined) throw new Error('missing user player');
    state.season.regularPlayerStats = [
      { playerId: player.playerId, teamId: player.teamId, gamesPlayed: 40, fta: 120, ftm: 66, fga: 400, tpa: 200 },
    ] as never;

    const flavor = flavorMapOf(state).get(player.playerId);
    expect(flavor?.ironManTell).toContain('Iron man');
    expect(flavor?.freeThrowTell).toBe('Hack target · 55% FT');
    expect(flavor?.deepBallTell).toBe('Deep-ball diet · 50% threes');
  });

  test('repeated injury stints and untapped potential surface as tells', () => {
    const state = buildTestLeague();
    const player = state.players.find((entry) => entry.teamId === state.userTeamId);
    if (player === undefined) throw new Error('missing user player');
    player.potentialOverall = Math.round(player.summaryRatings.overallRating) + 8;
    state.injuryEvents.push(
      { playerId: player.playerId, seasonKey: state.seasonKey, injuryLabel: 'ankle sprain' } as never,
      { playerId: player.playerId, seasonKey: state.seasonKey, injuryLabel: 'hamstring strain' } as never,
    );

    const flavor = flavorMapOf(state).get(player.playerId);
    expect(flavor?.potentialTell).toBe('+8 to potential');
    expect(flavor?.injuryStintTell).toBe('2 injury stints this season');
  });

  test('trait keys label for display and unknown keys pass through', () => {
    expect(prospectTraitLabel('gym-rat')).toBe('Gym rat');
    expect(prospectTraitLabel('locker-room-glue')).toBe('Locker-room glue');
    expect(prospectTraitLabel('some-new-trait')).toBe('some-new-trait');
  });

  test('a mixed slope has no arc tell', () => {
    const state = buildTestLeague();
    const player = state.players.find((entry) => entry.teamId === state.userTeamId);
    if (player === undefined) throw new Error('missing user player');
    player.developmentHistory = [72, 75, 74].map((overall) => ({ overall }) as never);
    player.summaryRatings.overallRating = 76;
    expect(flavorMapOf(state).get(player.playerId)?.arcTell).toBeNull();
  });
});

describe('team flavor identity extremes', () => {
  test('the leakiest defense in the league gets a bottom-extreme identity line', () => {
    const state = buildTestLeague();
    const extraTeamIds = ['team-04', 'team-05', 'team-06', 'team-07', 'team-08', 'team-09'] as const;
    for (const [index, teamId] of extraTeamIds.entries()) {
      state.teams.push({
        teamId: franchiseIdSchema.parse(teamId),
        displayName: `Team ${String(index + 4)}`,
        abbreviation: `T${String(index + 4)}`,
        conference: index < 3 ? 'east' : 'west',
      } as never);
    }

    const leakyTeam = state.teams.find((team) => team.teamId === 'team-03');
    if (leakyTeam === undefined) throw new Error('missing leaky team');
    for (const team of state.teams) {
      for (let gameIndex = 0; gameIndex < 10; gameIndex += 1) {
        const isLeaky = team.teamId === leakyTeam.teamId;
        state.season.games.push({
          phase: 'regular',
          gameId: `game-${team.teamId}-${String(gameIndex)}`,
          slot: gameIndex + 1,
          dayOffset: gameIndex * 3,
          homeTeamId: team.teamId,
          awayTeamId: state.userTeamId,
          homePoints: isLeaky ? 100 : 110,
          awayPoints: isLeaky ? 130 : 105,
        } as never);
      }
    }
    state.season.regularPlayerStats = state.teams.map(
      (team) =>
        ({
          playerId: `stats-${team.teamId}`,
          teamId: team.teamId,
          gamesPlayed: 10,
          fga: 900,
          fta: 250,
          tpa: 300,
          turnovers: 130,
          points: 1100,
          rebounds: 420,
          offRebounds: 110,
          assists: 250,
        }) as never,
    );

    const flavor = teamFlavorOf(state, leakyTeam.teamId);
    expect(flavor.identityLine).toContain('Leakiest defense in the league');
  });

  test('a hot streak and a perfect close-game record join the identity line', () => {
    const state = buildTestLeague();
    const extraTeamIds = ['team-04', 'team-05', 'team-06', 'team-07', 'team-08', 'team-09'] as const;
    for (const [index, teamId] of extraTeamIds.entries()) {
      state.teams.push({
        teamId: franchiseIdSchema.parse(teamId),
        displayName: `Team ${String(index + 4)}`,
        abbreviation: `T${String(index + 4)}`,
        conference: index < 3 ? 'east' : 'west',
      } as never);
    }
    const streakTeam = state.teams.find((team) => team.teamId === 'team-03');
    if (streakTeam === undefined) throw new Error('missing streak team');
    for (const team of state.teams) {
      for (let gameIndex = 0; gameIndex < 10; gameIndex += 1) {
        const isStreakTeam = team.teamId === streakTeam.teamId;
        state.season.games.push({
          phase: 'regular',
          gameId: `game-${team.teamId}-${String(gameIndex)}`,
          slot: gameIndex + 1,
          dayOffset: gameIndex * 3,
          homeTeamId: team.teamId,
          awayTeamId: state.userTeamId,
          homePoints: isStreakTeam ? (gameIndex < 2 ? 95 : 108) : 110,
          awayPoints: isStreakTeam ? (gameIndex < 2 ? 118 : 105) : 105,
        } as never);
      }
    }
    state.season.regularPlayerStats = state.teams.map(
      (team) =>
        ({
          playerId: `stats-${team.teamId}`,
          teamId: team.teamId,
          gamesPlayed: 10,
          fga: 900,
          fta: 250,
          tpa: 300,
          turnovers: 130,
          points: 1100,
          rebounds: 420,
          offRebounds: 110,
          assists: 250,
        }) as never,
    );

    const flavor = teamFlavorOf(state, streakTeam.teamId);
    expect(flavor.identityLine).toContain('winners of 8 straight');
    expect(flavor.identityLine).toContain('Closes tight');
  });

  test('the league-worst team deep into the season gets the lottery tell', () => {
    const rows = Array.from({ length: 10 }, (_, index) => ({
      teamId: `team-${String(index).padStart(2, '0')}`,
      wins: (9 - index) * 5,
      losses: 50 - (9 - index) * 5,
      gamesPlayed: 50,
      seed: index + 1,
      abbreviation: `T${String(index)}`,
    }));
    expect(standingsTellOf(rows, 'team-09')).toContain('premium lottery position');
  });
});
