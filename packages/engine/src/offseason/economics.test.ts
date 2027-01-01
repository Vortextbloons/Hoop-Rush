import { describe, expect, it } from 'bun:test';
import {
  OFFSEASON_BIRD_MAX_CONTRACT_YEARS,
  OFFSEASON_CAP_LINE_DOLLARS,
  OFFSEASON_FIRST_APRON_DOLLARS,
  OFFSEASON_MAX_CONTRACT_YEARS,
  OFFSEASON_MAX_SALARY_DOLLARS,
  OFFSEASON_SECOND_APRON_DOLLARS,
  OFFSEASON_TAX_LINE_DOLLARS,
  franchiseIdSchema,
  playerIdSchema,
  seedFromString,
  seedSchema,
  tradeLeagueSnapshotSchema,
  type TradePlayer,
} from '@hoop-rush/data-contracts';
import { validateTrade } from '../trade/legality.ts';
import {
  applyEarlyExtension,
  buildContractOffer,
  buildExtensionRecord,
  buildOffseasonCapSheet,
  contractGuaranteedDollarsFor,
  contractSalaryScheduleDollars,
  contractTotalDollarsFor,
  decideOption,
  evaluateEarlyExtensionDecision,
  evaluateOfferLegality,
  expectedMarketSalaryDollars,
  isNoTradeClauseEligible,
  maxContractYearsForContractType,
  maxRaisePercentForContractType,
  maxSalaryDollarsForPlayer,
  maxSalaryDollarsForServiceYears,
  maxSalaryTierForServiceYears,
  offseasonApronPenaltyForPayroll,
  offseasonCapRulesFor,
  offseasonEraSalaryScaleForYear,
  offseasonLuxuryTaxFor,
  rookieScaleDollarsForPick,
  yearsOfServiceForPlayer,
  type OffseasonOfferPlayerInfo,
} from './index.ts';

const SEED = seedSchema.parse(seedFromString('offseason-economics-test-seed'));
const SEASON_YEAR = 2026;
const makeOfferId = (() => {
  let next = 0;
  return () => `economics-offer-${String((next += 1))}`;
})();

function offerFor(input: {
  readonly contractType: 'cap-space' | 'bird-rights' | 'room-exception' | 'full-mle' | 'taxpayer-mle' | 'veteran-minimum' | 'rookie-scale';
  readonly salaryDollars: number;
  readonly years: number;
  readonly option?: 'none' | 'team' | 'player' | 'early-termination';
  readonly raisePercent?: number;
  readonly noTradeClause?: boolean;
  readonly teamId?: string;
}) {
  return buildContractOffer({
    offerId: makeOfferId(),
    teamId: input.teamId ?? 'alpha',
    playerId: 'p-1',
    contractType: input.contractType,
    firstYearSalaryDollars: input.salaryDollars,
    years: input.years,
    option: input.option ?? 'none',
    ...(input.raisePercent === undefined ? {} : { raisePercent: input.raisePercent }),
    ...(input.noTradeClause === undefined ? {} : { noTradeClause: input.noTradeClause }),
  });
}

function legality(
  sheet: ReturnType<typeof buildOffseasonCapSheet>,
  offer: ReturnType<typeof offerFor>,
  player: Partial<OffseasonOfferPlayerInfo> = {},
) {
  return evaluateOfferLegality({
    capSheet: sheet,
    offer,
    player: { playerId: 'p-1', age: 27, overall: 80, incumbentTeamId: null, birdRights: false, ...player },
    seasonYear: SEASON_YEAR,
  });
}

const codes = (result: ReturnType<typeof legality>): string[] => result.violations.map((violation) => violation.code);

describe('season-growing modern cap economics', () => {
  it('grows cap, tax, aprons, max tiers and exceptions by season', () => {
    const base = offseasonCapRulesFor(2026, 2026);
    const next = offseasonCapRulesFor(2027, 2026);
    const later = offseasonCapRulesFor(2030, 2026);
    expect(base.salaryCapDollars).toBe(OFFSEASON_CAP_LINE_DOLLARS);
    expect(base.taxLineDollars).toBe(OFFSEASON_TAX_LINE_DOLLARS);
    expect(base.firstApronDollars).toBe(OFFSEASON_FIRST_APRON_DOLLARS);
    expect(base.secondApronDollars).toBe(OFFSEASON_SECOND_APRON_DOLLARS);
    expect(base.maxSalaryDollars).toBe(OFFSEASON_MAX_SALARY_DOLLARS);
    expect(next.salaryCapDollars).toBeGreaterThan(base.salaryCapDollars);
    expect(next.taxLineDollars).toBeGreaterThan(base.taxLineDollars);
    expect(next.maxSalaryDollars).toBeGreaterThan(base.maxSalaryDollars);
    expect(later.salaryCapDollars).toBeGreaterThan(next.salaryCapDollars);
    expect(later.taxLineDollars).toBeLessThan(later.firstApronDollars);
    expect(later.firstApronDollars).toBeLessThan(later.secondApronDollars);
    expect(offseasonCapRulesFor(2012, 2012).salaryCapDollars).toBe(OFFSEASON_CAP_LINE_DOLLARS);
    expect(offseasonCapRulesFor(2013, 2012).salaryCapDollars).toBeGreaterThan(OFFSEASON_CAP_LINE_DOLLARS);
  });

  it('scales cap lines at real ratios and market salaries with cap growth', () => {
    // Real announced ratios (2024-25/2025-26): tax ~1.215x cap, first
    // apron ~1.267x, second apron ~1.344x. The mean real payroll is
    // ~1.22x the cap, so a typical team sits over the cap but under the
    // first apron instead of every team clearing both aprons.
    const base = offseasonCapRulesFor(2026, 2026);
    expect(base.taxLineDollars / base.salaryCapDollars).toBeCloseTo(1.22, 2);
    expect(base.firstApronDollars / base.salaryCapDollars).toBeCloseTo(1.267, 2);
    expect(base.secondApronDollars / base.salaryCapDollars).toBeCloseTo(1.344, 2);
    // Scaling cap: 6%/yr growth (recent real cap growth with the new TV
    // money), and market salaries scale by the same factor so later
    // seasons do not price stars against a stale flat anchor curve.
    const grown = offseasonCapRulesFor(2030, 2026);
    expect(grown.salaryCapDollars).toBe(Math.round((OFFSEASON_CAP_LINE_DOLLARS * Math.pow(1.06, 4)) / 100_000) * 100_000);
    expect(grown.firstApronDollars / grown.salaryCapDollars).toBeCloseTo(1.267, 2);
    const player = { age: 27, overall: 80 };
    const now = expectedMarketSalaryDollars(player, 2026, 2026);
    const later = expectedMarketSalaryDollars(player, 2030, 2026);
    expect(later).toBeGreaterThan(now * 1.2);
    expect(later).toBeLessThan(now * 1.35);
  });

  it('backtracks the salary scale to older eras and fades it out by 2020', () => {
    // Older catalogs are shallower (opening medians 0.65-0.95x the
    // normalized cap before this scale); the multiplier lifts those
    // markets into the same real band, then fades to 1.0 for modern eras.
    expect(offseasonEraSalaryScaleForYear(2026)).toBe(1);
    expect(offseasonEraSalaryScaleForYear(2020)).toBe(1);
    expect(offseasonEraSalaryScaleForYear(2010)).toBeCloseTo(1.06, 5);
    expect(offseasonEraSalaryScaleForYear(1975)).toBeGreaterThan(1.3);
    expect(offseasonEraSalaryScaleForYear(1960)).toBeGreaterThan(1.3);
    expect(offseasonEraSalaryScaleForYear(1995)).toBeGreaterThan(offseasonEraSalaryScaleForYear(2005));
    // Market pricing applies the same backtrack in older-era seasons.
    const player = { age: 27, overall: 80 };
    expect(expectedMarketSalaryDollars(player, 1975, 1975)).toBeGreaterThan(expectedMarketSalaryDollars(player, 2026, 2026) * 1.25);
  });

  it('prices and enforces 25/30/35 service max tiers', () => {
    expect(maxSalaryTierForServiceYears(6)).toBe('25-percent');
    expect(maxSalaryTierForServiceYears(7)).toBe('30-percent');
    expect(maxSalaryTierForServiceYears(9)).toBe('30-percent');
    expect(maxSalaryTierForServiceYears(10)).toBe('35-percent');
    const cap = offseasonCapRulesFor(SEASON_YEAR).salaryCapDollars;
    expect(maxSalaryDollarsForServiceYears(SEASON_YEAR, 2)).toBe(Math.round(cap * 0.25));
    expect(maxSalaryDollarsForServiceYears(SEASON_YEAR, 8)).toBe(Math.round(cap * 0.3));
    expect(maxSalaryDollarsForServiceYears(SEASON_YEAR, 11)).toBe(Math.round(cap * 0.35));
    expect(maxSalaryDollarsForPlayer({ age: 30 }, SEASON_YEAR)).toBe(Math.round(cap * 0.35));
    expect(yearsOfServiceForPlayer({ age: 27 }, SEASON_YEAR)).toBe(8);
    expect(yearsOfServiceForPlayer({ age: 30, draftYear: 2020 }, 2026)).toBe(6);

    const sheet = buildOffseasonCapSheet({ teamId: 'alpha', payrollDollars: 50_000_000 });
    const player = { age: 27, yearsOfService: 8 } as const;
    expect(codes(legality(sheet, offerFor({ contractType: 'cap-space', salaryDollars: 38_000_000, years: 4 }), player))).toContain(
      'salary-above-player-max',
    );
    expect(legality(sheet, offerFor({ contractType: 'cap-space', salaryDollars: 37_500_000, years: 4 }), player).legal).toBe(true);
  });
});

describe('raises, Bird Rights length, options, and clauses', () => {
  it('computes raise schedules and allows five years only for Bird Rights', () => {
    expect(
      contractSalaryScheduleDollars({
        salaryDollars: 10_000_000,
        yearsRemaining: 5,
        salaryScheduleDollars: Array.from({ length: 5 }, (_, index) => Math.round(10_000_000 * (1 + (index * 8) / 100))),
      }),
    ).toEqual([10_000_000, 10_800_000, 11_600_000, 12_400_000, 13_200_000]);
    expect(maxContractYearsForContractType('bird-rights')).toBe(OFFSEASON_BIRD_MAX_CONTRACT_YEARS);
    expect(maxContractYearsForContractType('cap-space')).toBe(OFFSEASON_MAX_CONTRACT_YEARS);
    expect(maxRaisePercentForContractType('bird-rights')).toBe(8);
    expect(maxRaisePercentForContractType('full-mle')).toBe(5);

    const birdOffer = offerFor({ contractType: 'bird-rights', salaryDollars: 10_000_000, years: 5, raisePercent: 8, option: 'player' });
    expect(birdOffer.years).toBe(5);
    expect(birdOffer.totalDollars).toBe(contractTotalDollarsFor(10_000_000, 5, 8));
    expect(birdOffer.guaranteedDollars).toBe(contractGuaranteedDollarsFor(10_000_000, 5, 'player', 8));
    const aboveSecond = buildOffseasonCapSheet({ teamId: 'alpha', payrollDollars: 190_000_000, birdRightsFreeAgentIds: ['p-1'] });
    expect(legality(aboveSecond, birdOffer, { age: 32, incumbentTeamId: 'alpha', birdRights: true }).legal).toBe(true);
    expect(() => offerFor({ contractType: 'bird-rights', salaryDollars: 10_000_000, years: 6 })).toThrow();
    expect(() => offerFor({ contractType: 'cap-space', salaryDollars: 10_000_000, years: 5 })).toThrow();
    expect(() => offerFor({ contractType: 'cap-space', salaryDollars: 10_000_000, years: 4, raisePercent: 6 })).toThrow();

    const sheet = buildOffseasonCapSheet({ teamId: 'alpha', payrollDollars: 100_000_000 });
    const offer = offerFor({ contractType: 'cap-space', salaryDollars: 10_000_000, years: 4, raisePercent: 5 });
    expect(legality(sheet, offer).legal).toBe(true);
    const rawOverRaise = {
      ...offer,
      raisePercent: 6,
      totalDollars: contractTotalDollarsFor(10_000_000, 4, 6),
      guaranteedDollars: contractGuaranteedDollarsFor(10_000_000, 4, 'none', 6),
    };
    expect(codes(legality(sheet, rawOverRaise))).toContain('raise-above-tool-max');
  });

  it('supports early termination options decided by the player', () => {
    const etoOffer = offerFor({ contractType: 'cap-space', salaryDollars: 10_000_000, years: 3, option: 'early-termination' });
    expect(etoOffer.option).toBe('early-termination');
    expect(etoOffer.guaranteedDollars).toBe(20_000_000);

    const player: TradePlayer = {
      playerId: playerIdSchema.parse('eto-star'),
      displayName: 'ETO Star',
      teamId: franchiseIdSchema.parse('alpha'),
      age: 28,
      overall: 86,
      positions: ['SF'],
      yearsOfService: 9,
      contract: {
        salaryDollars: 5_000_000,
        yearsRemaining: 1,
        rookieScale: false,
        option: true,
        optionType: 'early-termination',
        birdRights: true,
      },
    };
    const declined = decideOption({
      player,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'balanced',
      seasonYear: SEASON_YEAR,
      seed: SEED,
    });
    expect(declined.optionType).toBe('early-termination');
    expect(declined.exercised).toBe(false);
    expect(declined.reason).toContain('exercises early termination');
    const stayed = decideOption({
      player: { ...player, contract: { ...player.contract, salaryDollars: 45_000_000 } },
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'balanced',
      seasonYear: SEASON_YEAR,
      seed: SEED,
    });
    expect(stayed.exercised).toBe(true);
    expect(stayed.reason).toContain('declines early termination');
  });

  it('enforces no-trade clause eligibility, extension grants, and trade vetoes', () => {
    expect(isNoTradeClauseEligible({ yearsOfService: 7, birdRights: true })).toBe(false);
    expect(isNoTradeClauseEligible({ yearsOfService: 8, birdRights: true })).toBe(true);
    expect(isNoTradeClauseEligible({ yearsOfService: 10, birdRights: false })).toBe(false);
    expect(isNoTradeClauseEligible({ yearsOfService: 10, birdRights: true, incumbentTeamId: 'alpha', teamId: 'beta' })).toBe(false);

    const aboveSecond = buildOffseasonCapSheet({ teamId: 'alpha', payrollDollars: 190_000_000, birdRightsFreeAgentIds: ['p-1'] });
    expect(
      legality(aboveSecond, offerFor({ contractType: 'bird-rights', salaryDollars: 20_000_000, years: 3, noTradeClause: true }), {
        age: 32,
        incumbentTeamId: 'alpha',
        birdRights: true,
      }).legal,
    ).toBe(true);
    expect(
      codes(
        legality(aboveSecond, offerFor({ contractType: 'bird-rights', salaryDollars: 20_000_000, years: 3, noTradeClause: true }), {
          age: 27,
          yearsOfService: 7,
          incumbentTeamId: 'alpha',
          birdRights: true,
        }),
      ),
    ).toContain('no-trade-clause-ineligible');

    const veteran: TradePlayer = {
      playerId: playerIdSchema.parse('vet-ext'),
      displayName: 'Veteran Ext',
      teamId: franchiseIdSchema.parse('alpha'),
      age: 32,
      overall: 86,
      positions: ['PF'],
      yearsOfService: 12,
      contract: { salaryDollars: 20_000_000, yearsRemaining: 2, rookieScale: false, option: false, birdRights: true },
    };
    const decision = evaluateEarlyExtensionDecision({
      player: veteran,
      team: { teamId: 'alpha', displayName: 'Alpha' },
      personality: 'balanced',
      seasonYear: SEASON_YEAR,
      patience: 80,
      seed: SEED,
    });
    const extension = buildExtensionRecord({ player: veteran, team: { teamId: 'alpha', displayName: 'Alpha' }, decision, patience: 80 });
    const extended = applyEarlyExtension(veteran, extension);
    if (decision.accepted === true) expect(extended.contract.noTradeClause).toBe(true);
    else expect(extended).toBe(veteran);

    const snapshot = tradeLeagueSnapshotSchema.parse({
      schemaVersion: 1,
      seasonYear: SEASON_YEAR,
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', wins: 41, losses: 41, draftAssets: [] },
        { teamId: 'beta', displayName: 'Beta', wins: 41, losses: 41, draftAssets: [] },
      ],
      players: [
        {
          playerId: 'alpha-star',
          displayName: 'Alpha Star',
          teamId: 'alpha',
          age: 32,
          overall: 88,
          positions: ['SF'],
          yearsOfService: 12,
          contract: {
            salaryDollars: 30_000_000,
            yearsRemaining: 2,
            rookieScale: false,
            option: false,
            birdRights: true,
            noTradeClause: true,
          },
        },
        {
          playerId: 'beta-role',
          displayName: 'Beta Role',
          teamId: 'beta',
          age: 26,
          overall: 78,
          positions: ['SG'],
          contract: { salaryDollars: 30_000_000, yearsRemaining: 2, rookieScale: false, option: false, birdRights: false },
        },
      ],
    });
    const verdict = validateTrade(snapshot, {
      sides: [
        { teamId: franchiseIdSchema.parse('alpha'), playerIds: [playerIdSchema.parse('alpha-star')], assetIds: [] },
        { teamId: franchiseIdSchema.parse('beta'), playerIds: [playerIdSchema.parse('beta-role')], assetIds: [] },
      ],
    });
    expect(verdict.legal).toBe(false);
    expect(verdict.violations.map((violation) => violation.code)).toContain('no-trade-clause');
  });
});

describe('luxury tax and apron penalties', () => {
  it('computes progressive actual luxury tax bills and repeater add-on', () => {
    const taxLine = offseasonCapRulesFor(SEASON_YEAR).taxLineDollars;
    expect(offseasonLuxuryTaxFor(taxLine, SEASON_YEAR).billDollars).toBe(0);
    expect(offseasonLuxuryTaxFor(taxLine + 2_000_000, SEASON_YEAR).billDollars).toBe(3_000_000);
    const bill = offseasonLuxuryTaxFor(taxLine + 20_000_000, SEASON_YEAR);
    expect(bill.overTaxDollars).toBe(20_000_000);
    expect(bill.billDollars).toBe(5_000_000 * 1.5 + 5_000_000 * 1.75 + 5_000_000 * 2.5 + 5_000_000 * 3.25);
    expect(bill.brackets).toHaveLength(4);
    const repeater = offseasonLuxuryTaxFor(taxLine + 2_000_000, SEASON_YEAR, SEASON_YEAR, { repeater: true });
    expect(repeater.billDollars).toBe(5_000_000);
    expect(repeater.brackets[0]?.rate).toBe(2.5);
  });

  it('includes apron hard caps, aggregation blocks, and frozen first-round picks', () => {
    const firstApron = offseasonApronPenaltyForPayroll(OFFSEASON_FIRST_APRON_DOLLARS + 1, SEASON_YEAR);
    expect(firstApron.hardCappedAt).toBe('first-apron');
    expect(firstApron.draftPickPenalty).toBe('none');
    const secondApron = offseasonApronPenaltyForPayroll(OFFSEASON_SECOND_APRON_DOLLARS + 1, SEASON_YEAR);
    expect(secondApron.hardCappedAt).toBe('second-apron');
    expect(secondApron.tradeAggregationBlocked).toBe(true);
    expect(secondApron.draftPickPenalty).toBe('frozen-first-rounder');
    expect(secondApron.draftPickPenaltyYear).toBe(SEASON_YEAR + 1);
  });

  it('uses snapshot apron thresholds for trade legality', () => {
    const snapshot = tradeLeagueSnapshotSchema.parse({
      schemaVersion: 1,
      seasonYear: SEASON_YEAR,
      apronThresholds: { salaryCapDollars: 1_000_000, firstApronDollars: 5_000_000, secondApronDollars: 10_000_000 },
      teams: [
        { teamId: 'alpha', displayName: 'Alpha', wins: 41, losses: 41, draftAssets: [] },
        { teamId: 'beta', displayName: 'Beta', wins: 41, losses: 41, draftAssets: [] },
      ],
      players: [
        {
          playerId: 'a-1',
          displayName: 'Alpha',
          teamId: 'alpha',
          age: 27,
          overall: 80,
          positions: ['SF'],
          contract: { salaryDollars: 20_000_000, yearsRemaining: 2, rookieScale: false, option: false, birdRights: false },
        },
        {
          playerId: 'b-1',
          displayName: 'Beta',
          teamId: 'beta',
          age: 27,
          overall: 80,
          positions: ['SF'],
          contract: { salaryDollars: 25_000_000, yearsRemaining: 2, rookieScale: false, option: false, birdRights: false },
        },
      ],
    });
    const result = validateTrade(snapshot, {
      sides: [
        { teamId: franchiseIdSchema.parse('alpha'), playerIds: [playerIdSchema.parse('a-1')], assetIds: [] },
        { teamId: franchiseIdSchema.parse('beta'), playerIds: [playerIdSchema.parse('b-1')], assetIds: [] },
      ],
    });
    expect(result.legal).toBe(false);
    expect(result.violations.map((violation) => violation.code)).toContain('second-apron-matching');
  });
});

describe('rookie scale by draft pick', () => {
  it('prices picks 1-60 descending with cap growth and enforces pick scale', () => {
    const pick1 = rookieScaleDollarsForPick(1, SEASON_YEAR);
    const pick14 = rookieScaleDollarsForPick(14, SEASON_YEAR);
    const pick30 = rookieScaleDollarsForPick(30, SEASON_YEAR);
    const pick60 = rookieScaleDollarsForPick(60, SEASON_YEAR);
    expect(pick1).toBeGreaterThan(pick14);
    expect(pick14).toBeGreaterThan(pick30);
    expect(pick30).toBeGreaterThan(pick60);
    expect(rookieScaleDollarsForPick(1, 2027, 2026)).toBeGreaterThan(pick1);
    expect(() => rookieScaleDollarsForPick(61, SEASON_YEAR)).toThrow();

    const sheet = buildOffseasonCapSheet({ teamId: 'alpha', payrollDollars: 100_000_000 });
    const player = { age: 20, overall: 92, rookieScalePick: 30, yearsOfService: 0 };
    expect(legality(sheet, offerFor({ contractType: 'rookie-scale', salaryDollars: pick30, years: 4, option: 'team' }), player).legal).toBe(
      true,
    );
    expect(
      codes(legality(sheet, offerFor({ contractType: 'rookie-scale', salaryDollars: pick1, years: 4, option: 'team' }), player)),
    ).toContain('rookie-scale-salary');
  });
});
