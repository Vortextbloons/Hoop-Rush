import { describe, expect, it } from 'bun:test';
import type {
  OffseasonCapSheet,
  OffseasonContractOption,
  OffseasonContractType,
} from '@hoop-rush/data-contracts';
import {
  OFFSEASON_CAP_LINE_DOLLARS,
  OFFSEASON_FIRST_APRON_DOLLARS,
  OFFSEASON_FULL_MLE_DOLLARS,
  OFFSEASON_MAX_SALARY_DOLLARS,
  OFFSEASON_ROOM_EXCEPTION_DOLLARS,
  OFFSEASON_SECOND_APRON_DOLLARS,
  OFFSEASON_TAXPAYER_MLE_DOLLARS,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
} from '@hoop-rush/data-contracts';
import {
  buildContractOffer,
  buildOffseasonCapSheet,
  evaluateOfferLegality,
  offseasonPayrollTierFor,
  rookieScaleDollarsFor,
  type OffseasonOfferPlayerInfo,
  type OffseasonOfferViolationCode,
} from './index.ts';

const SEASON_YEAR = 2026;

function capSheet(
  payrollDollars: number,
  options: {
    readonly birdRightsFreeAgentIds?: readonly string[];
    readonly usedTools?: readonly OffseasonContractType[];
  } = {},
): OffseasonCapSheet {
  return buildOffseasonCapSheet({
    teamId: 'alpha',
    payrollDollars,
    birdRightsFreeAgentIds: options.birdRightsFreeAgentIds,
    usedTools: options.usedTools,
  });
}

function toolFor(sheet: OffseasonCapSheet, tool: OffseasonContractType) {
  const found = sheet.tools.find((entry) => entry.tool === tool);
  if (found === undefined) throw new Error(`missing tool ${tool}`);
  return found;
}

let offerCounter = 0;
function offerFor(input: {
  readonly contractType: OffseasonContractType;
  readonly salaryDollars: number;
  readonly years: number;
  readonly option?: OffseasonContractOption;
  readonly teamId?: string;
  readonly playerId?: string;
}) {
  offerCounter += 1;
  return buildContractOffer({
    offerId: `test-offer-${String(offerCounter)}`,
    teamId: input.teamId ?? 'alpha',
    playerId: input.playerId ?? 'p-1',
    contractType: input.contractType,
    firstYearSalaryDollars: input.salaryDollars,
    years: input.years,
    option: input.option ?? 'none',
  });
}

function freeAgent(overrides: Partial<OffseasonOfferPlayerInfo> = {}): OffseasonOfferPlayerInfo {
  return {
    playerId: 'p-1',
    age: 27,
    overall: 80,
    incumbentTeamId: null,
    birdRights: false,
    ...overrides,
  };
}

function legality(
  sheet: OffseasonCapSheet,
  offer: ReturnType<typeof offerFor>,
  player: OffseasonOfferPlayerInfo = freeAgent(),
  extra: {
    readonly usedTools?: readonly OffseasonContractType[];
    readonly rosterSize?: number;
    readonly rosterMaxSize?: number;
  } = {},
) {
  return evaluateOfferLegality({
    capSheet: sheet,
    offer,
    player,
    seasonYear: SEASON_YEAR,
    ...extra,
  });
}

function violationCodes(result: ReturnType<typeof legality>): OffseasonOfferViolationCode[] {
  return result.violations.map((violation) => violation.code);
}

describe('offseason cap sheet and apron tiers', () => {
  it('classifies payroll exactly at the cap and apron boundaries', () => {
    expect(offseasonPayrollTierFor(0)).toBe('under-cap');
    expect(offseasonPayrollTierFor(OFFSEASON_CAP_LINE_DOLLARS)).toBe('under-cap');
    expect(offseasonPayrollTierFor(OFFSEASON_CAP_LINE_DOLLARS + 1)).toBe(
      'over-cap-below-first-apron',
    );
    expect(offseasonPayrollTierFor(OFFSEASON_FIRST_APRON_DOLLARS)).toBe(
      'over-cap-below-first-apron',
    );
    expect(offseasonPayrollTierFor(OFFSEASON_FIRST_APRON_DOLLARS + 1)).toBe('between-aprons');
    expect(offseasonPayrollTierFor(OFFSEASON_SECOND_APRON_DOLLARS)).toBe('between-aprons');
    expect(offseasonPayrollTierFor(OFFSEASON_SECOND_APRON_DOLLARS + 1)).toBe('above-second-apron');
  });

  it('gives under-cap teams cap space and the Room Exception only', () => {
    const sheet = capSheet(100_000_000);
    expect(sheet.tier).toBe('under-cap');
    expect(sheet.capSpaceDollars).toBe(25_000_000);
    expect(sheet.hardCappedAt).toBe('none');
    expect(toolFor(sheet, 'cap-space').available).toBe(true);
    expect(toolFor(sheet, 'cap-space').maxSalaryDollars).toBe(25_000_000);
    expect(toolFor(sheet, 'room-exception').available).toBe(true);
    expect(toolFor(sheet, 'room-exception').maxSalaryDollars).toBe(
      OFFSEASON_ROOM_EXCEPTION_DOLLARS,
    );
    expect(toolFor(sheet, 'room-exception').maxYears).toBe(2);
    expect(toolFor(sheet, 'full-mle').available).toBe(false);
    expect(toolFor(sheet, 'taxpayer-mle').available).toBe(false);
    expect(toolFor(sheet, 'veteran-minimum').available).toBe(true);
    expect(toolFor(sheet, 'bird-rights').available).toBe(false);
    expect(toolFor(sheet, 'rookie-scale').available).toBe(true);
  });

  it('gives over-cap below-first-apron teams the Full MLE up to 4 years plus minimums', () => {
    const sheet = capSheet(135_000_000, { birdRightsFreeAgentIds: ['p-1'] });
    expect(sheet.tier).toBe('over-cap-below-first-apron');
    expect(sheet.capSpaceDollars).toBe(0);
    expect(toolFor(sheet, 'cap-space').available).toBe(false);
    expect(toolFor(sheet, 'room-exception').available).toBe(false);
    expect(toolFor(sheet, 'full-mle').available).toBe(true);
    expect(toolFor(sheet, 'full-mle').maxSalaryDollars).toBe(OFFSEASON_FULL_MLE_DOLLARS);
    expect(toolFor(sheet, 'full-mle').maxYears).toBe(4);
    expect(toolFor(sheet, 'taxpayer-mle').available).toBe(false);
    expect(toolFor(sheet, 'veteran-minimum').available).toBe(true);
    expect(toolFor(sheet, 'bird-rights').available).toBe(true);
  });

  it('gives teams between the aprons the Taxpayer MLE up to 2 years and blocks full-MLE tools', () => {
    const sheet = capSheet(160_000_000);
    expect(sheet.tier).toBe('between-aprons');
    expect(sheet.hardCappedAt).toBe('first-apron');
    expect(toolFor(sheet, 'taxpayer-mle').available).toBe(true);
    expect(toolFor(sheet, 'taxpayer-mle').maxSalaryDollars).toBe(OFFSEASON_TAXPAYER_MLE_DOLLARS);
    expect(toolFor(sheet, 'taxpayer-mle').maxYears).toBe(2);
    expect(toolFor(sheet, 'full-mle').available).toBe(false);
    expect(toolFor(sheet, 'full-mle').reason.toLowerCase()).toContain(
      'blocked above the first apron',
    );
    expect(toolFor(sheet, 'room-exception').available).toBe(false);
    expect(toolFor(sheet, 'cap-space').available).toBe(false);
    expect(toolFor(sheet, 'veteran-minimum').available).toBe(true);
  });

  it('limits above-second-apron teams to Veteran Minimums and Bird Rights re-signings', () => {
    const sheet = capSheet(190_000_000, { birdRightsFreeAgentIds: ['p-1'] });
    expect(sheet.tier).toBe('above-second-apron');
    expect(sheet.hardCappedAt).toBe('second-apron');
    expect(toolFor(sheet, 'full-mle').available).toBe(false);
    expect(toolFor(sheet, 'taxpayer-mle').available).toBe(false);
    expect(toolFor(sheet, 'room-exception').available).toBe(false);
    expect(toolFor(sheet, 'cap-space').available).toBe(false);
    expect(toolFor(sheet, 'rookie-scale').available).toBe(false);
    expect(toolFor(sheet, 'veteran-minimum').available).toBe(true);
    expect(toolFor(sheet, 'bird-rights').available).toBe(true);
    expect(
      sheet.tools
        .filter((entry) => entry.available)
        .map((entry) => entry.tool)
        .sort(),
    ).toEqual(['bird-rights', 'veteran-minimum']);
  });
});

describe('offseason offer legality', () => {
  it('enforces 1-to-4-year deals and rejects options on one-year contracts', () => {
    for (const years of [1, 2, 3, 4]) {
      const offer = offerFor({
        contractType: 'cap-space',
        salaryDollars: 5_000_000,
        years,
        option: years >= 2 ? 'team' : 'none',
      });
      expect(offer.totalDollars).toBe(5_000_000 * years);
      expect(legality(capSheet(100_000_000), offer).legal).toBe(true);
    }
    expect(() =>
      offerFor({ contractType: 'cap-space', salaryDollars: 5_000_000, years: 5 }),
    ).toThrow();
    expect(() =>
      offerFor({ contractType: 'cap-space', salaryDollars: 5_000_000, years: 0 }),
    ).toThrow();
    expect(() =>
      offerFor({
        contractType: 'cap-space',
        salaryDollars: 5_000_000,
        years: 1,
        option: 'player',
      }),
    ).toThrow();
  });

  it('allows cap space only up to remaining room and the Room Exception up to 2 years', () => {
    const sheet = capSheet(100_000_000);
    expect(
      legality(sheet, offerFor({ contractType: 'cap-space', salaryDollars: 25_000_000, years: 4 }))
        .legal,
    ).toBe(true);
    const overCapSpace = legality(
      sheet,
      offerFor({ contractType: 'cap-space', salaryDollars: 25_100_000, years: 4 }),
    );
    expect(overCapSpace.legal).toBe(false);
    expect(violationCodes(overCapSpace)).toContain('salary-above-tool-max');

    expect(
      legality(
        sheet,
        offerFor({
          contractType: 'room-exception',
          salaryDollars: OFFSEASON_ROOM_EXCEPTION_DOLLARS,
          years: 2,
        }),
      ).legal,
    ).toBe(true);
    const roomTooLong = legality(
      sheet,
      offerFor({
        contractType: 'room-exception',
        salaryDollars: OFFSEASON_ROOM_EXCEPTION_DOLLARS,
        years: 3,
      }),
    );
    expect(roomTooLong.legal).toBe(false);
    expect(violationCodes(roomTooLong)).toContain('years-above-tool-max');
    const roomTooRich = legality(
      sheet,
      offerFor({
        contractType: 'room-exception',
        salaryDollars: OFFSEASON_ROOM_EXCEPTION_DOLLARS + 100_000,
        years: 2,
      }),
    );
    expect(roomTooRich.legal).toBe(false);
    expect(violationCodes(roomTooRich)).toContain('salary-above-tool-max');
  });

  it('allows the Full MLE only over cap below the first apron, up to 4 years and $14M', () => {
    const sheet = capSheet(135_000_000);
    expect(
      legality(
        sheet,
        offerFor({
          contractType: 'full-mle',
          salaryDollars: OFFSEASON_FULL_MLE_DOLLARS,
          years: 4,
          option: 'player',
        }),
      ).legal,
    ).toBe(true);
    const tooRich = legality(
      sheet,
      offerFor({
        contractType: 'full-mle',
        salaryDollars: OFFSEASON_FULL_MLE_DOLLARS + 100_000,
        years: 4,
      }),
    );
    expect(tooRich.legal).toBe(false);
    expect(violationCodes(tooRich)).toContain('salary-above-tool-max');

    const underCap = legality(
      capSheet(100_000_000),
      offerFor({
        contractType: 'full-mle',
        salaryDollars: 10_000_000,
        years: 4,
      }),
    );
    expect(underCap.legal).toBe(false);
    expect(violationCodes(underCap)).toContain('tool-unavailable');

    const betweenAprons = legality(
      capSheet(160_000_000),
      offerFor({
        contractType: 'full-mle',
        salaryDollars: 10_000_000,
        years: 4,
      }),
    );
    expect(betweenAprons.legal).toBe(false);
    expect(violationCodes(betweenAprons)).toContain('apron-tool-blocked');
    expect(
      betweenAprons.violations.some((violation) =>
        violation.message.toLowerCase().includes('blocked above the first apron'),
      ),
    ).toBe(true);

    const aboveSecond = legality(
      capSheet(190_000_000),
      offerFor({
        contractType: 'full-mle',
        salaryDollars: 10_000_000,
        years: 4,
      }),
    );
    expect(aboveSecond.legal).toBe(false);
    expect(violationCodes(aboveSecond)).toContain('apron-tool-blocked');
  });

  it('allows the Taxpayer MLE only between the aprons and caps it at 2 years and $6M', () => {
    const sheet = capSheet(160_000_000);
    expect(
      legality(
        sheet,
        offerFor({
          contractType: 'taxpayer-mle',
          salaryDollars: OFFSEASON_TAXPAYER_MLE_DOLLARS,
          years: 2,
        }),
      ).legal,
    ).toBe(true);
    const tooLong = legality(
      sheet,
      offerFor({
        contractType: 'taxpayer-mle',
        salaryDollars: OFFSEASON_TAXPAYER_MLE_DOLLARS,
        years: 3,
      }),
    );
    expect(tooLong.legal).toBe(false);
    expect(violationCodes(tooLong)).toContain('years-above-tool-max');
    const tooRich = legality(
      sheet,
      offerFor({
        contractType: 'taxpayer-mle',
        salaryDollars: OFFSEASON_TAXPAYER_MLE_DOLLARS + 100_000,
        years: 2,
      }),
    );
    expect(tooRich.legal).toBe(false);
    expect(violationCodes(tooRich)).toContain('salary-above-tool-max');

    const belowFirst = legality(
      capSheet(135_000_000),
      offerFor({
        contractType: 'taxpayer-mle',
        salaryDollars: OFFSEASON_TAXPAYER_MLE_DOLLARS,
        years: 2,
      }),
    );
    expect(belowFirst.legal).toBe(false);
    expect(violationCodes(belowFirst)).toContain('tool-unavailable');

    const aboveSecond = legality(
      capSheet(190_000_000),
      offerFor({
        contractType: 'taxpayer-mle',
        salaryDollars: OFFSEASON_TAXPAYER_MLE_DOLLARS,
        years: 2,
      }),
    );
    expect(aboveSecond.legal).toBe(false);
    expect(violationCodes(aboveSecond)).toContain('apron-tool-blocked');
  });

  it('allows Veteran Minimums everywhere but fixes the salary and 2-year length', () => {
    const aboveSecond = capSheet(190_000_000);
    expect(
      legality(
        aboveSecond,
        offerFor({
          contractType: 'veteran-minimum',
          salaryDollars: OFFSEASON_VETERAN_MINIMUM_DOLLARS,
          years: 2,
        }),
      ).legal,
    ).toBe(true);
    const wrongSalary = legality(
      aboveSecond,
      offerFor({
        contractType: 'veteran-minimum',
        salaryDollars: OFFSEASON_VETERAN_MINIMUM_DOLLARS + 100_000,
        years: 1,
      }),
    );
    expect(wrongSalary.legal).toBe(false);
    expect(violationCodes(wrongSalary)).toContain('vet-minimum-salary-fixed');
    const tooLong = legality(
      aboveSecond,
      offerFor({
        contractType: 'veteran-minimum',
        salaryDollars: OFFSEASON_VETERAN_MINIMUM_DOLLARS,
        years: 3,
      }),
    );
    expect(tooLong.legal).toBe(false);
    expect(violationCodes(tooLong)).toContain('years-above-tool-max');
  });

  it('lets Bird Rights re-sign a team’s own free agent above the cap and above the second apron', () => {
    const aboveSecond = capSheet(190_000_000, { birdRightsFreeAgentIds: ['p-1'] });
    const maxOffer = offerFor({
      contractType: 'bird-rights',
      salaryDollars: OFFSEASON_MAX_SALARY_DOLLARS,
      years: 4,
    });
    expect(
      legality(
        aboveSecond,
        maxOffer,
        freeAgent({ age: 32, incumbentTeamId: 'alpha', birdRights: true }),
      ).legal,
    ).toBe(true);

    const nonOwn = legality(
      aboveSecond,
      maxOffer,
      freeAgent({ age: 32, incumbentTeamId: 'beta', birdRights: true }),
    );
    expect(nonOwn.legal).toBe(false);
    expect(violationCodes(nonOwn)).toContain('bird-rights-ineligible');

    const noRights = legality(
      aboveSecond,
      maxOffer,
      freeAgent({ age: 32, incumbentTeamId: 'alpha', birdRights: false }),
    );
    expect(noRights.legal).toBe(false);
    expect(violationCodes(noRights)).toContain('bird-rights-ineligible');

    const tooRich = legality(
      aboveSecond,
      offerFor({
        contractType: 'bird-rights',
        salaryDollars: OFFSEASON_MAX_SALARY_DOLLARS + 100_000,
        years: 4,
      }),
      freeAgent({ age: 32, incumbentTeamId: 'alpha', birdRights: true }),
    );
    expect(tooRich.legal).toBe(false);
    expect(violationCodes(tooRich)).toContain('salary-above-tool-max');
  });

  it('supports Rookie Scale deals for young players under the cap', () => {
    const sheet = capSheet(100_000_000);
    const scale = rookieScaleDollarsFor(80, SEASON_YEAR);
    const legal = legality(
      sheet,
      offerFor({
        contractType: 'rookie-scale',
        salaryDollars: scale,
        years: 4,
        option: 'team',
      }),
      freeAgent({ age: 21, overall: 80 }),
    );
    expect(legal.legal).toBe(true);

    const tooRich = legality(
      sheet,
      offerFor({
        contractType: 'rookie-scale',
        salaryDollars: scale + 100_000,
        years: 4,
        option: 'team',
      }),
      freeAgent({ age: 21, overall: 80 }),
    );
    expect(tooRich.legal).toBe(false);
    expect(violationCodes(tooRich)).toContain('rookie-scale-salary');

    const tooOld = legality(
      sheet,
      offerFor({
        contractType: 'rookie-scale',
        salaryDollars: scale,
        years: 4,
        option: 'team',
      }),
      freeAgent({ age: 24, overall: 80 }),
    );
    expect(tooOld.legal).toBe(false);
    expect(violationCodes(tooOld)).toContain('rookie-scale-ineligible');

    const playerOption = legality(
      sheet,
      offerFor({
        contractType: 'rookie-scale',
        salaryDollars: scale,
        years: 4,
        option: 'player',
      }),
      freeAgent({ age: 21, overall: 80 }),
    );
    expect(playerOption.legal).toBe(false);
    expect(violationCodes(playerOption)).toContain('rookie-option-invalid');
  });

  it('blocks a second use of one-time exceptions and checks roster capacity', () => {
    const sheet = capSheet(135_000_000);
    const fullMleOffer = offerFor({
      contractType: 'full-mle',
      salaryDollars: OFFSEASON_FULL_MLE_DOLLARS,
      years: 4,
    });
    const reused = legality(sheet, fullMleOffer, freeAgent(), {
      usedTools: ['full-mle'],
    });
    expect(reused.legal).toBe(false);
    expect(violationCodes(reused)).toContain('exception-already-used');

    const alreadyUsedSheet = capSheet(135_000_000, { usedTools: ['full-mle'] });
    expect(toolFor(alreadyUsedSheet, 'full-mle').available).toBe(false);

    const heldSheet = buildOffseasonCapSheet({
      teamId: 'alpha',
      payrollDollars: 100_000_000,
      capHoldDollars: 35_000_000,
      birdRightsFreeAgentIds: ['p-1'],
    });
    expect(heldSheet.tier).toBe('over-cap-below-first-apron');
    expect(heldSheet.capSpaceDollars).toBe(0);
    expect(toolFor(heldSheet, 'bird-rights').available).toBe(true);
    expect(toolFor(heldSheet, 'cap-space').available).toBe(false);

    const fullRoster = legality(
      sheet,
      offerFor({
        contractType: 'veteran-minimum',
        salaryDollars: OFFSEASON_VETERAN_MINIMUM_DOLLARS,
        years: 1,
      }),
      freeAgent(),
      { rosterSize: 10, rosterMaxSize: 10 },
    );
    expect(fullRoster.legal).toBe(false);
    expect(violationCodes(fullRoster)).toContain('roster-full');
  });
});
