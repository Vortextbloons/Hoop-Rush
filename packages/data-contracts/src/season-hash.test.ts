import { describe, expect, it } from 'bun:test';
import { z } from 'zod';
import {
  canonicalJson,
  canonicalJsonData,
  canonicalJsonDataDigest,
  immutableCanonicalSchema,
  seasonDigestHex,
  type JsonData,
} from './season-hash.ts';

const schema = immutableCanonicalSchema(
  z.object({
    profile: z.object({ name: z.string(), weights: z.array(z.number()) }),
    players: z.array(z.object({ name: z.string(), rating: z.number().optional() })),
  }),
);

function fixture() {
  return schema.parse({
    profile: { name: 'Era "A"\n🏀', weights: [0, 0.25, 1] },
    players: [{ name: 'First', rating: 80 }, { name: 'Second' }],
  });
}

describe('immutable canonical JSON', () => {
  it('preserves canonical bytes and digests when frozen descendants are reused in game inputs', () => {
    const locked = fixture();
    const input = {
      seed: 'first',
      home: { ...locked, side: 'home' },
      away: { ...locked, side: 'away' },
      profile: locked.profile,
    };
    const expected = canonicalJson(structuredClone(input));
    expect(canonicalJson(input)).toBe(expected);
    expect(seasonDigestHex(canonicalJson(input))).toBe(seasonDigestHex(expected));
    expect(canonicalJson({ ...input, seed: 'second' })).toBe(
      canonicalJson({ ...structuredClone(input), seed: 'second' }),
    );
  });

  it('retains escaping, omitted fields, array order and sorted object keys', () => {
    const locked = fixture();
    expect(canonicalJson({ team: locked, profile: locked.profile })).toBe(
      '{"profile":{"name":"Era \\"A\\"\\n🏀","weights":[0,0.25,1]},"team":{"players":[{"name":"First","rating":80},{"name":"Second"}],"profile":{"name":"Era \\"A\\"\\n🏀","weights":[0,0.25,1]}}}',
    );
  });

  it('prevents nested mutations and does not reuse frozen bytes for mutable clones', () => {
    const locked = fixture();
    const player = locked.players[0];
    if (player === undefined) throw new Error('missing player');
    expect(() => locked.profile.weights.push(2)).toThrow();
    expect(() => {
      player.rating = 1;
    }).toThrow();
    const copy = structuredClone(locked);
    const copiedPlayer = copy.players[0];
    if (copiedPlayer === undefined) throw new Error('missing copied player');
    const before = canonicalJson(copy);
    copy.profile.weights.push(2);
    copiedPlayer.rating = 1;
    expect(canonicalJson(copy)).not.toBe(before);
    expect(canonicalJson(locked)).toBe(before);
  });

  it('does not treat shallow freezing as proof of immutable descendants', () => {
    const input = Object.freeze({ nested: { rating: 80 } });
    expect(canonicalJson(input)).toBe('{"nested":{"rating":80}}');
    input.nested.rating = 1;
    expect(canonicalJson(input)).toBe('{"nested":{"rating":1}}');
  });

  it('revalidates externally supplied frozen copies', () => {
    const locked = fixture();
    expect(schema.parse(locked)).toBe(locked);
    expect(schema.safeParse(Object.freeze({ ...locked, players: [{ name: 1 }] })).success).toBe(
      false,
    );
  });
});

// Frozen vectors captured from the former Rust/Wasm canonicalizer
// (`canonical.rs`) before its removal. The pure-TypeScript implementation
// must reproduce these canonical texts and digests byte-for-byte, including
// the UTF-16LE prefix behavior (prefix hashed code-unit by code-unit,
// lone surrogates included). The second digest column uses the prefix
// 'multiplayer\u0000🏀\ud800:'.
describe('canonicalJsonData frozen vectors (formerly Rust/Wasm)', () => {
  const UTF16_PREFIX = 'multiplayer\u0000🏀\ud800:';
  const vectors: readonly (readonly [JsonData, string, string, string])[] = [
    [null, 'null', '77074ba4f73b50b84b48206e00467e34', '88690e0204add68eb703efdcd7500e32'],
    [true, 'true', '4db211e5983bfd61af876d9756cddeb5', '95e8eb0368eb90b76a66dcad654be933'],
    [false, 'false', '0b069958e940d01ccfd8847a10131748', 'c5d727aeb4ba7c1a99da85602b9f0f7e'],
    [0, '0', '350ca8af9a5452ab2d2f8d418447f1df', '81251b8d9258b661d15f846758e025dd'],
    [-0, '0', '350ca8af9a5452ab2d2f8d418447f1df', '81251b8d9258b661d15f846758e025dd'],
    [1e-30, '1e-30', 'bd5826c9e3d2f4e52bc4222f2f66d339', '6817d29b92005bcfbf74b551f9e0a3eb'],
    [1e25, '1e+25', 'b2a7aba9b8f75215cdd7a313a4b72199', 'e8c2f74fb2d771b334c503b17a8bc89f'],
    [
      Number.MAX_SAFE_INTEGER,
      '9007199254740991',
      'acb189ab2d8befd7187d6da5652f561b',
      '90731341006a5dc5b47bb023b5ff2251',
    ],
    [NaN, 'null', '77074ba4f73b50b84b48206e00467e34', '88690e0204add68eb703efdcd7500e32'],
    [Infinity, 'null', '77074ba4f73b50b84b48206e00467e34', '88690e0204add68eb703efdcd7500e32'],
    ['', '""', 'ffcaaa856beaf41994ae8c6baa6e2e35', '0c3d8e0f347aae8b0e3af1edb7fe171f'],
    [
      'quotes " slash \\ controls \n\r\t\u0000 🏀 \ud800 \udfff',
      '"quotes \\" slash \\\\ controls \\n\\r\\t\\u0000 🏀 \\ud800 \\udfff"',
      '88fba7aea5c43e8a37a51ad094ef53de',
      'e6cb941c75f8d4700bf3a8361872466c',
    ],
    [[], '[]', '741638a5a99a6e013d712db700467055', '1cff40139ddabbd792fd5a8da87177e3'],
    [{}, '{}', '5465b825c94aee815d21ae37dff68c15', '3cafc0937e2a3b57b2addb0d882193a3'],
    [
      { omitted: undefined, present: null },
      '{"present":null}',
      '968a4af95cea8245cf38ec67ce12b1e9',
      'bf0bb683f026d587cf3f837165a96953',
    ],
    [
      { '2': 2, '10': 10, 'a"': 1, 'a\\': 2, '\ue000': 3, '🏀': 4, '\ud800': 5, '\u0000': 6 },
      '{"\\u0000":6,"10":10,"2":2,"a\\"":1,"a\\\\":2,"\\ud800":5,"🏀":4,"\ue000":3}',
      '45da329043c1976498bd3b222c273ca0',
      '456687e651bc6a8233da2138d2855c16',
    ],
    [
      [{ z: [1, 2.5, -4], a: { nested: true } }, null],
      '[{"a":{"nested":true},"z":[1,2.5,-4]},null]',
      '81917f697d6deb4576447e5bbc9ac8f9',
      '7843f29701b9b6fb6c726e21be8643c7',
    ],
    [
      { b: 1, a: 2 },
      '{"a":2,"b":1}',
      'af62f0e33a2634cf97e1f949a76dc4f3',
      'e2951df560bfb5e90011796b3746fc65',
    ],
  ];

  it('matches the frozen canonical texts and digests exactly', () => {
    for (const [value, canonical, digest, utf16Digest] of vectors) {
      expect(canonicalJsonData(value)).toBe(canonical);
      expect(canonicalJsonDataDigest('', value)).toBe(digest);
      expect(canonicalJsonDataDigest(UTF16_PREFIX, value)).toBe(utf16Digest);
      expect(canonicalJsonDataDigest('\udfff\ue000:', value)).toBe(
        seasonDigestHex(`\udfff\ue000:${canonical}`),
      );
    }
    expect(canonicalJsonDataDigest('havoc-battle-input-v1:', null)).toBe(
      '6eb2c7438bc65effb9c4cae1e78a8673',
    );
  });

  it('keeps array undefined as null, matching the former JSON.stringify-fed Wasm path', () => {
    const value = [undefined, 1] as unknown as JsonData;
    expect(canonicalJsonData(value)).toBe('[null,1]');
    expect(canonicalJsonDataDigest('', value)).toBe('3b1682f327e786d737a0f57143f95fe3');
    expect(canonicalJsonDataDigest(UTF16_PREFIX, value)).toBe('875976a57523bf91254d419b2eac27b5');
    expect(canonicalJsonData({ arr: [undefined] } as unknown as JsonData)).toBe('{"arr":[null]}');
  });

  it('preserves canonical bytes and UTF-16 digests across generated JSON values', () => {
    const values: JsonData[] = [...vectors.map(([value]) => value)];
    for (let i = 0; i < 200; i++) {
      values.push({
        z: Array.from({ length: i % 17 }, (_, j) => ({
          score: (i * j) / 7,
          'a"b': `Player ${String(i)} 🏀 ${String(j)}`,
        })),
        '10': i,
        '2': i + 1,
        a: { '🏀': i % 2 === 0, '\ue000': [i, null, `\ud800${String(i)}`] },
      });
    }
    for (const value of values) {
      const expected = canonicalJson(value);
      expect(canonicalJsonData(value)).toBe(expected);
      for (const prefix of ['', 'havoc-battle-input-v1:', UTF16_PREFIX]) {
        expect(canonicalJsonDataDigest(prefix, value)).toBe(seasonDigestHex(prefix + expected));
      }
    }
  });

  it('keeps output and digests stable across large and alternating calls', () => {
    const large = {
      roster: Array.from({ length: 3000 }, (_, i) => ({ z: i, a: `Player ${String(i)} 🏀` })),
    };
    const expected = canonicalJson(large);
    expect(canonicalJsonData(large)).toBe(expected);
    expect(canonicalJsonDataDigest('large:', large)).toBe('1b909e930f92d8bff22bd3c9f3813aa3');
    expect(canonicalJsonData({ z: 1, a: 2 })).toBe('{"a":2,"z":1}');
    expect(canonicalJsonDataDigest('', null)).toBe(seasonDigestHex('null'));
    expect(canonicalJsonData(large)).toBe(expected);
  });
});
