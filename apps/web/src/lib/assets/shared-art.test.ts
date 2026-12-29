import { describe, expect, test } from 'bun:test';
import { playersIndexSchema } from '@hoop-rush/data-contracts';
import { playerFaceIndex } from './player-face-lookup';
import {
  faceEntryFor,
  headshotPlayerFor,
  isLegacyHeadshotUrl,
  teamBadgeFallback,
  type SharedArt,
} from './shared-art';

const playersIndex = playersIndexSchema.parse({
  schemaVersion: 4,
  dataVersion: 'data-v1',
  players: [
    {
      playerId: 'p1',
      franchiseId: 'lakers',
      eraId: '1990s',
      seasonKey: '1990-91',
      displayName: 'Player One',
      playerExternalId: '111',
      firstName: 'Player',
      lastName: 'One',
      altIds: { bbref: 'player01', nbaHeadshotAvailable: true, photoUrl: null },
      positionsPlayable: ['PG'],
      overall: 80,
      offense: 80,
      defense: 80,
      selectionScore: 1,
    },
  ],
});

const art: SharedArt = {
  manifest: null as unknown as SharedArt['manifest'],
  faceIndex: playerFaceIndex(playersIndex),
};

describe('shared-art headshots', () => {
  test('caller external id wins; catalog entry supplies missing alt ids', () => {
    const entry = faceEntryFor(art, { playerId: 'p1', displayName: 'Player One' });
    expect(entry?.playerExternalId).toBe('111');
    const subject = headshotPlayerFor({ playerId: 'p1', playerExternalId: '999' }, entry);
    expect(subject.playerExternalId).toBe('999');
    expect(subject.altIds?.bbref).toBe('player01');
  });

  test('falls back to entry external id and a permissive default alt-id shape', () => {
    const subject = headshotPlayerFor({ playerId: 'missing' }, null);
    expect(subject.playerExternalId).toBe('');
    expect(subject.altIds).toEqual({ nbaHeadshotAvailable: true, photoUrl: null });
  });

  test('team badge fallback derives abbreviation and colors from a team identity', () => {
    expect(
      teamBadgeFallback({
        abbreviation: 'LAL',
        colors: { primary: '#552583', secondary: '#FDB927' },
      }),
    ).toEqual({ abbreviation: 'LAL', primaryColor: '#552583', secondaryColor: '#FDB927' });
  });

  test('legacy detection only matches basketball-reference portraits', () => {
    expect(isLegacyHeadshotUrl('https://www.basketball-reference.com/players/x01.jpg')).toBe(true);
    expect(isLegacyHeadshotUrl('https://cdn.nba.com/headshots/nba/latest/260x190/111.png')).toBe(
      false,
    );
  });
});
