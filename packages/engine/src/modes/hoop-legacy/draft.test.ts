import { describe, expect, it } from 'bun:test';
import {
  playerIdSchema,
  seedSchema,
  type PlayerId,
  type Position,
  type Seed,
} from '@hoop-rush/data-contracts';
import { buildSimulationPlayer, seedFromString } from '@hoop-rush/test-fixtures';
import {
  HOOP_LEGACY_DRAFT_RULES_VERSION,
  buildHoopLegacyDraftOrder,
  createHoopLegacyUndraftedOffers,
  evaluateHoopLegacyDraftProspect,
  hoopLegacyDraftFactsFromResult,
  hoopLegacyTeamFit,
  runHoopLegacyDraft,
  signHoopLegacyUndraftedProspect,
  type HoopLegacyDraftTeam,
} from './draft.ts';
import { HOOP_LEGACY_CREATION_RULES_VERSION, type HoopLegacyProspect } from './prospect.ts';

const SEED = seedSchema.parse(seedFromString('hoop-legacy-draft-acceptance'));

function makeProspect(input: {
  readonly id: string;
  readonly overall: number;
  readonly potential: number;
  readonly positions?: readonly Position[];
  readonly seed?: Seed;
}): HoopLegacyProspect {
  const playerId: PlayerId = playerIdSchema.parse(input.id);
  const player = buildSimulationPlayer({
    playerId,
    displayName: input.id,
    positions: [...(input.positions ?? ['SG'])],
    overall: input.overall,
  });
  return {
    prospectId: playerId,
    player,
    age: 20,
    overall: input.overall,
    truePotentialOverall: input.potential,
    archetype: 'glue',
    seed: input.seed ?? SEED,
  };
}

function team(
  franchiseId: string,
  roster: HoopLegacyDraftTeam['roster'] = [],
): HoopLegacyDraftTeam {
  return { franchiseId, roster };
}

function rosterAt(position: Position, overall: number, size: number) {
  return Array.from({ length: size }, (_, index) =>
    buildSimulationPlayer({
      playerId: playerIdSchema.parse(`p-fixture-${position.toLowerCase()}-${String(index)}`),
      displayName: `Fixture ${position} ${String(index)}`,
      positions: [position],
      overall,
    }),
  );
}

describe('hoop legacy draft order', () => {
  it('builds a deterministic seeded order with one pick per team per round', () => {
    const teams = [team('celtics'), team('lakers'), team('spurs'), team('heat')];
    const first = buildHoopLegacyDraftOrder({ seed: SEED, teams, rounds: 2 });
    const second = buildHoopLegacyDraftOrder({ seed: SEED, teams, rounds: 2 });

    expect(first).toEqual(second);
    expect(first).toHaveLength(8);
    expect(first.map((entry) => entry.pick)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const round of [1, 2]) {
      const roundEntries = first.filter((entry) => entry.round === round);
      expect(roundEntries).toHaveLength(4);
      expect(new Set(roundEntries.map((entry) => entry.franchiseId)).size).toBe(4);
    }
    expect(first.slice(0, 4).map((entry) => entry.franchiseId)).toEqual(
      first.slice(4).map((entry) => entry.franchiseId),
    );
  });

  it('rejects duplicate franchises and nonpositive rounds', () => {
    expect(() =>
      buildHoopLegacyDraftOrder({ seed: SEED, teams: [team('heat'), team('heat')] }),
    ).toThrow('unique');
    expect(() =>
      buildHoopLegacyDraftOrder({ seed: SEED, teams: [team('heat')], rounds: 0 }),
    ).toThrow('positive integer');
  });
});

describe('hoop legacy draft AI evaluation', () => {
  it('values team need at the prospect positions', () => {
    const prospect = makeProspect({
      id: 'p-draft-fit',
      overall: 70,
      potential: 80,
      positions: ['PG'],
    });
    const stacked = team('stacked', rosterAt('PG', 85, 5));
    const open = team('open', rosterAt('C', 60, 5));

    expect(hoopLegacyTeamFit(open, prospect)).toBeGreaterThan(hoopLegacyTeamFit(stacked, prospect));
    const openRead = evaluateHoopLegacyDraftProspect({ team: open, prospect });
    const stackedRead = evaluateHoopLegacyDraftProspect({ team: stacked, prospect });
    expect(openRead.score).toBeGreaterThan(stackedRead.score);
    expect(openRead.teamFit).toBeGreaterThan(stackedRead.teamFit);
  });

  it('values readiness and upside after fit', () => {
    const roster = team('roster', rosterAt('C', 60, 5));
    const ready = makeProspect({ id: 'p-draft-ready', overall: 76, potential: 86 });
    const raw = makeProspect({ id: 'p-draft-raw', overall: 70, potential: 80 });
    const highUpside = makeProspect({ id: 'p-draft-upside', overall: 70, potential: 90 });

    expect(
      evaluateHoopLegacyDraftProspect({ team: roster, prospect: ready }).score,
    ).toBeGreaterThan(evaluateHoopLegacyDraftProspect({ team: roster, prospect: raw }).score);
    expect(
      evaluateHoopLegacyDraftProspect({ team: roster, prospect: highUpside }).score,
    ).toBeGreaterThan(evaluateHoopLegacyDraftProspect({ team: roster, prospect: raw }).score);
  });
});

describe('hoop legacy first draft', () => {
  it('selects the user when their board is strongest and records the exact pick', () => {
    const teams = [team('team-a'), team('team-b')];
    const user = makeProspect({ id: 'p-user-strong', overall: 90, potential: 95 });
    const prospects = [
      user,
      makeProspect({ id: 'p-ai-low', overall: 50, potential: 55 }),
      makeProspect({ id: 'p-ai-mid', overall: 60, potential: 65 }),
    ];
    const input = {
      seed: SEED,
      teams,
      prospects,
      userProspectId: user.prospectId,
      rounds: 1,
    } as const;
    const first = runHoopLegacyDraft(input);
    const second = runHoopLegacyDraft(input);

    expect(first).toEqual(second);
    expect(first.userOutcome.kind).toBe('drafted');
    if (first.userOutcome.kind !== 'drafted') return;
    const userPick = first.picks.find((pick) => pick.prospectId === user.prospectId);
    if (userPick === undefined) throw new Error('draft fixture lost the user pick');
    expect(first.userOutcome.pick).toBe(userPick.pick);
    expect(first.userOutcome.franchiseId).toBe(userPick.franchiseId);
    expect(first.undraftedOffers).toEqual([]);
    expect(new Set(first.picks.map((pick) => pick.prospectId)).size).toBe(first.picks.length);
  });

  it('returns deterministic undrafted offers and a viable signing route', () => {
    const teams = [team('team-a'), team('team-b')];
    const user = makeProspect({ id: 'p-user-weak', overall: 45, potential: 50 });
    const prospects = [
      user,
      makeProspect({ id: 'p-ai-strong', overall: 82, potential: 88 }),
      makeProspect({ id: 'p-ai-solid', overall: 76, potential: 80 }),
    ];
    const input = {
      seed: SEED,
      teams,
      prospects,
      userProspectId: user.prospectId,
      rounds: 1,
      undraftedOfferLimit: 2,
    } as const;
    const result = runHoopLegacyDraft(input);

    expect(result.userOutcome.kind).toBe('undrafted');
    expect(result.undraftedOffers.every((offer) => offer.prospectId === user.prospectId)).toBe(
      true,
    );
    expect(result.undraftedOffers.length).toBeGreaterThan(0);
    expect(result.undraftedOffers.length).toBeLessThanOrEqual(2);
    const offer = result.undraftedOffers[0];
    expect(offer).toBeDefined();
    if (offer === undefined) return;
    const signing = signHoopLegacyUndraftedProspect({ offer, prospect: user });
    expect(signing.franchiseId).toBe(offer.franchiseId);
    expect(signing.player.playerId).toBe(user.prospectId);

    const facts = hoopLegacyDraftFactsFromResult(result, signing);
    expect(facts.signedFranchiseId).toBe(offer.franchiseId);
    expect(facts.signedContractKind).toBe(offer.contractKind);
    expect(facts.undraftedOffers[0]?.teamFit).toBe(offer.teamFit);
    expect(facts.prospects).toEqual(prospects);
    expect(facts.picks).toHaveLength(result.picks.length);
  });

  it('stores a reloadable set of draft facts', () => {
    const teams = [team('team-a')];
    const user = makeProspect({ id: 'p-user-facts', overall: 65, potential: 75 });
    const result = runHoopLegacyDraft({
      seed: SEED,
      teams,
      prospects: [user, makeProspect({ id: 'p-ai-facts', overall: 60, potential: 70 })],
      userProspectId: user.prospectId,
      rounds: 1,
    });
    const facts = hoopLegacyDraftFactsFromResult(result);

    expect(facts.factsVersion).toBe(1);
    expect(facts.rulesVersion).toBe(HOOP_LEGACY_DRAFT_RULES_VERSION);
    expect(facts.creationRulesVersion).toBe(HOOP_LEGACY_CREATION_RULES_VERSION);
    expect(facts.draftId).toBe(result.draftId);
    expect(facts.seed).toBe(SEED);
    expect(facts.order).toEqual(result.order);
    expect(facts.userProspectId).toBe(user.prospectId);
    expect(facts.signedFranchiseId).toBeNull();
    expect(facts.prospects).toEqual(result.prospects);
  });

  it('lists offers for teams with roster room and refuses a mismatched signing', () => {
    const user = makeProspect({ id: 'p-user-offer', overall: 50, potential: 60 });
    const open = team('open');
    const full = {
      franchiseId: 'full',
      roster: Array.from({ length: 20 }, (_, index) =>
        buildSimulationPlayer({
          playerId: playerIdSchema.parse(`p-full-${String(index)}`),
          displayName: `Full ${String(index)}`,
          positions: ['C'],
        }),
      ),
    };
    const offers = createHoopLegacyUndraftedOffers({
      seed: SEED,
      teams: [full, open],
      prospect: user,
    });

    expect(offers).toHaveLength(1);
    expect(offers[0]?.franchiseId).toBe('open');
    const foreignOffer = {
      franchiseId: 'open',
      prospectId: playerIdSchema.parse('p-someone-else'),
      contractKind: 'two-way' as const,
      teamFit: 100,
    };
    expect(() => signHoopLegacyUndraftedProspect({ offer: foreignOffer, prospect: user })).toThrow(
      'different prospect',
    );
  });
});
