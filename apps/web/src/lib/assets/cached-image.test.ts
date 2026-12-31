import { describe, expect, test } from 'bun:test';
import { cachedImageObjectUrl } from './cached-image';

describe('cachedImageObjectUrl', () => {
  test('resolves null for empty urls', async () => {
    expect(await cachedImageObjectUrl('')).toBeNull();
  });

  test('resolves null when Cache Storage is unavailable (never throws)', async () => {
    // Bun test env has no Cache Storage; browsers without it degrade the same way.
    expect(await cachedImageObjectUrl('https://cdn.example.com/headshot.png')).toBeNull();
  });
});
