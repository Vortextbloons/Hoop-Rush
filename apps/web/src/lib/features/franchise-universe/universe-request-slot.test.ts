import { describe, expect, test } from 'bun:test';
import { UniverseRequestSlot } from './universe-request-slot.ts';

function countingSlot() {
  let posts = 0;
  const slot = new UniverseRequestSlot<string>(() => {
    posts += 1;
  });
  return { slot, posts: () => posts };
}

describe('UniverseRequestSlot', () => {
  test('consumeOnce hands out each post exactly once and bumps the counter callback', () => {
    const { slot, posts } = countingSlot();
    expect(posts()).toBe(0);
    expect(slot.consumeOnce()).toBeNull();

    slot.post('a');
    expect(posts()).toBe(1);
    expect(slot.consumeOnce()).toBe('a');
    expect(slot.consumeOnce()).toBeNull();

    slot.post('b');
    slot.post('c');
    expect(posts()).toBe(3);
    expect(slot.consumeOnce()).toBe('c');
    expect(slot.consumeOnce()).toBeNull();
  });

  test('take drains without consuming the counter guard', () => {
    const { slot } = countingSlot();
    slot.post('a');
    expect(slot.take()).toBe('a');
    expect(slot.take()).toBeNull();
    // consumeOnce still fires once for the post even after a take.
    expect(slot.consumeOnce()).toBeNull();
    expect(slot.consumeOnce()).toBeNull();
  });
});
