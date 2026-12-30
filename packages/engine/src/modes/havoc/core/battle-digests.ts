import type {
  HavocBattleInput,
  HavocBattleResult,
  HavocBattleTape,
  HavocBattleTeamInput,
  JsonData,
} from '@hoop-rush/data-contracts';
import {
  canonicalJson,
  canonicalJsonDataDigest,
  hasCachedCanonicalJson,
  seasonDigestHex,
  seasonDigestState,
  type SeasonDigestState,
} from '@hoop-rush/data-contracts';

/**
 * Digest prefixes are part of the frozen digest discipline: a value written by
 * one prefix must never collide with another. Version them with the rules.
 */
export const HAVOC_BATTLE_INPUT_DIGEST_PREFIX = 'havoc-battle-input-v1:';
export const HAVOC_BATTLE_RESULT_DIGEST_PREFIX = 'havoc-battle-result-v1:';
export const HAVOC_BATTLE_TAPE_DIGEST_PREFIX = 'havoc-battle-tape-v1:';

const cachedTeamJson = new WeakMap<
  readonly unknown[],
  WeakMap<readonly unknown[], WeakMap<readonly unknown[], Map<string, string>>>
>();
const cachedAwayPrefixState = new Map<string, SeasonDigestState>();
const cachedHomeTailState = new WeakMap<
  object,
  Map<string, { readonly json: string; readonly suffix: string }>
>();

function teamJsonOf(team: HavocBattleTeamInput): string {
  let byRep = cachedTeamJson.get(team.starters);
  if (byRep === undefined) {
    byRep = new WeakMap();
    cachedTeamJson.set(team.starters, byRep);
  }
  let byClones = byRep.get(team.replacements);
  if (byClones === undefined) {
    byClones = new WeakMap();
    byRep.set(team.replacements, byClones);
  }
  let byKey = byClones.get(team.clones);
  if (byKey === undefined) {
    byKey = new Map();
    byClones.set(team.clones, byKey);
  }
  const key = `${team.side}|${team.teamId}|${team.displayName}`;
  let json = byKey.get(key);
  if (json === undefined) {
    json = canonicalJson(team);
    byKey.set(key, json);
  }
  return json;
}

export function digestOf(prefix: string, value: JsonData): string {
  // canonicalDigestText always returns a 32-char lowercase hex digest, so a
  // Zod regex parse here would only re-validate engine-produced hex.
  return canonicalJsonDataDigest(prefix, value);
}

function hasCachedTeamFragments(team: HavocBattleTeamInput): boolean {
  return (
    hasCachedCanonicalJson(team.starters) &&
    hasCachedCanonicalJson(team.replacements) &&
    hasCachedCanonicalJson(team.clones)
  );
}

export function havocBattleGameInputDigest(input: HavocBattleInput): string {
  // Locked teams and profiles already carry canonical JSON from validation.
  // Stream the digest across the cached away prefix and home JSON so repeat
  // matchups avoid re-hashing ~100 KB of immutable team data per game.
  if (
    hasCachedCanonicalJson(input.profile) &&
    hasCachedTeamFragments(input.home) &&
    hasCachedTeamFragments(input.away)
  ) {
    const awayJson = teamJsonOf(input.away);
    let prefixState = cachedAwayPrefixState.get(awayJson);
    if (prefixState === undefined) {
      prefixState = seasonDigestState(
        `${HAVOC_BATTLE_INPUT_DIGEST_PREFIX}{"away":${awayJson},"gameNumber":`,
      );
      if (cachedAwayPrefixState.size > 256) {
        const oldest = cachedAwayPrefixState.keys().next().value;
        if (oldest !== undefined) cachedAwayPrefixState.delete(oldest);
      }
      cachedAwayPrefixState.set(awayJson, prefixState);
    }
    const homeJson = teamJsonOf(input.home);
    let byTail = cachedHomeTailState.get(input.profile);
    if (byTail === undefined) {
      byTail = new Map();
      cachedHomeTailState.set(input.profile, byTail);
    }
    const tailKey = `${input.mutationCatalogVersion}|${input.rulesVersion}|${String(input.schemaVersion)}|${input.variant}|${canonicalJson(input.versionSet)}`;
    let tail = byTail.get(tailKey);
    if (tail === undefined) {
      tail = {
        json: canonicalJson(input.profile),
        suffix: `,"mutationCatalogVersion":${JSON.stringify(input.mutationCatalogVersion)},"profile":${canonicalJson(input.profile)},"rulesVersion":${JSON.stringify(input.rulesVersion)},"schemaVersion":${JSON.stringify(input.schemaVersion)},"seed":`,
      };
      byTail.set(tailKey, tail);
    }
    const afterSeed = `,"variant":${JSON.stringify(input.variant)},"versionSet":${canonicalJson(input.versionSet)}}`;
    const middle = `${String(input.gameNumber)},"home":${homeJson}${tail.suffix}${JSON.stringify(input.seed)}${afterSeed}`;
    // seasonDigestHex is hex32 x4 by construction; no redundant Zod parse.
    return seasonDigestHex(middle, prefixState);
  }
  return digestOf(HAVOC_BATTLE_INPUT_DIGEST_PREFIX, input);
}

export function havocBattleGameResultDigest(result: HavocBattleResult): string {
  return digestOf(HAVOC_BATTLE_RESULT_DIGEST_PREFIX, result);
}

export function havocBattleGameTapeDigest(tape: HavocBattleTape): string {
  return digestOf(HAVOC_BATTLE_TAPE_DIGEST_PREFIX, tape);
}
