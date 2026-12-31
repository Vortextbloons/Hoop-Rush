import { describe, expect, test } from 'bun:test';
import type { WireFeedPost } from '@hoop-rush/data-contracts';
import { wireRepliesForPost } from './universe-wire-social.ts';

function postWithPersona(persona: WireFeedPost['persona'], headline: string): WireFeedPost {
  return { persona, sparkId: null, headline, body: '', teamName: 'Team 1', playerName: 'Some Player' } as never;
}

function replyTextsFor(persona: WireFeedPost['persona']): string[] {
  const texts: string[] = [];
  for (let index = 0; index < 24; index += 1) {
    texts.push(...wireRepliesForPost(postWithPersona(persona, `headline-${String(index)}`)).map((reply) => reply.text));
  }
  return texts;
}

describe('persona-voiced wire replies', () => {
  test('hot-take posts draw hot-take replies', () => {
    const texts = replyTextsFor('hot-take');
    expect(texts.some((text) => text.includes('OUT OF CONTROL') || text.includes('BOOK IT'))).toBe(true);
  });

  test('captain-obvious posts draw captain-obvious replies', () => {
    const texts = replyTextsFor('captain-obvious');
    expect(texts.some((text) => text.includes('Water is wet'))).toBe(true);
  });

  test('stat-nerd posts draw stat-nerd replies', () => {
    const texts = replyTextsFor('stat-nerd');
    expect(texts.some((text) => text.includes('on/off splits'))).toBe(true);
  });

  test('the resident voice of the post persona replies first', () => {
    for (const persona of ['insider', 'captain-obvious', 'stat-nerd'] as const) {
      for (let index = 0; index < 5; index += 1) {
        const replies = wireRepliesForPost(postWithPersona(persona, `matched-${String(index)}`));
        expect(replies[0]?.persona).toBe(persona);
      }
    }
  });

  test('every persona still returns two replies', () => {
    for (const persona of ['insider', 'hot-take', 'stat-nerd', 'petty-fan', 'player-quote', 'captain-obvious'] as const) {
      expect(wireRepliesForPost(postWithPersona(persona, 'anything'))).toHaveLength(2);
    }
  });
});
