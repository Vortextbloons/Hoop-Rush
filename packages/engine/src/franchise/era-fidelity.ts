import {
  OFFSEASON_CAP_LINE_DOLLARS,
  OFFSEASON_FIRST_APRON_RATIO,
  OFFSEASON_SECOND_APRON_RATIO,
  OFFSEASON_TAX_LINE_RATIO,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  type EraSimulationProfile,
  type FranchiseEraSnapshot,
  type HotSeatPlayer,
  type HotSeatState,
  type ShotZone,
} from '@hoop-rush/data-contracts';
import type { FranchiseEventSink } from './events.ts';
import { clamp, compareIds, round1 } from './util.ts';

/**
 * Validated opening-year salary cap figures (actual dollars, NBA
 * Communications releases). This replaces the sparse "nearest year" table
 * used by the baseline historical scenario economics.
 */
export const ERA_CAP_DOLLARS_BY_YEAR: Readonly<Record<number, number>> = {
  2002: 40_271_000,
  2003: 43_871_000,
  2004: 43_870_000,
  2005: 49_500_000,
  2006: 53_135_000,
  2007: 55_630_000,
  2008: 58_680_000,
  2009: 57_700_000,
  2010: 58_044_000,
  2011: 58_044_000,
  2012: 58_044_000,
  2013: 58_679_000,
  2014: 63_065_000,
  2015: 70_000_000,
  2016: 94_143_000,
  2017: 99_093_000,
  2018: 101_869_000,
  2019: 109_140_000,
  2020: 109_140_000,
  2021: 112_414_000,
  2022: 123_655_000,
  2023: 136_021_000,
  2024: 140_588_000,
  2025: 154_647_000,
  2026: 165_000_000,
};

export function eraCapDollarsForYear(seasonYear: number): number {
  const exact = ERA_CAP_DOLLARS_BY_YEAR[seasonYear];
  if (exact !== undefined) return exact;
  const years = Object.keys(ERA_CAP_DOLLARS_BY_YEAR)
    .map(Number)
    .sort((a, b) => a - b);
  const earliest = years[0] ?? 2002;
  const latest = years[years.length - 1] ?? 2026;
  if (seasonYear < earliest) {
    return Math.round(ERA_CAP_DOLLARS_BY_YEAR[earliest]! * Math.pow(1.04, seasonYear - earliest));
  }
  if (seasonYear > latest) {
    return Math.round(ERA_CAP_DOLLARS_BY_YEAR[latest]! * Math.pow(1.045, seasonYear - latest));
  }
  const lower = [...years].reverse().find((year) => year < seasonYear) ?? earliest;
  const upper = years.find((year) => year > seasonYear) ?? latest;
  const lowerCap = ERA_CAP_DOLLARS_BY_YEAR[lower] ?? 1;
  const upperCap = ERA_CAP_DOLLARS_BY_YEAR[upper] ?? 1;
  const fraction = (seasonYear - lower) / Math.max(1, upper - lower);
  return Math.round(lowerCap + (upperCap - lowerCap) * fraction);
}

export function eraCapGrowthFactor(seasonYear: number, baseSeasonYear: number): number {
  const base = eraCapDollarsForYear(baseSeasonYear);
  const year = eraCapDollarsForYear(seasonYear);
  return year / Math.max(1, base);
}

interface EraStyleAnchor {
  readonly year: number;
  readonly pace: number;
  readonly league3PARate: number;
  readonly leagueTsPct: number;
  readonly leagueFtaPerFga: number;
  readonly leagueFtPct: number;
  readonly turnoverPerPossession: number;
  readonly stealShareOfTurnovers: number;
  readonly offensiveReboundRate: number;
  readonly assistRate: number;
  readonly foulsPerPossession: number;
  readonly shootingFoulShare: number;
  readonly freeThrowAnchorRating: number;
  readonly assistAnchorRating: number;
  readonly zoneMix: Readonly<Record<ShotZone, number>>;
}

/** Packaged era-profile anchors (1960s..2020s) used for year-level interpolation. */
export const ERA_STYLE_ANCHORS: readonly EraStyleAnchor[] = [
  {
    year: 1965,
    pace: 122,
    league3PARate: 0,
    leagueTsPct: 0.4994,
    leagueFtaPerFga: 0.3598,
    leagueFtPct: 0.7275,
    turnoverPerPossession: 0.17,
    stealShareOfTurnovers: 0.3,
    offensiveReboundRate: 0.28,
    assistRate: 0.4985,
    foulsPerPossession: 0.2236,
    shootingFoulShare: 0.55,
    freeThrowAnchorRating: 71,
    assistAnchorRating: 56,
    zoneMix: { rim: 0.3042, shortMid: 0.4179, longMid: 0.2778, cornerThree: 0, aboveBreakThree: 0 },
  },
  {
    year: 1975,
    pace: 115,
    league3PARate: 0,
    leagueTsPct: 0.5117,
    leagueFtaPerFga: 0.2996,
    leagueFtPct: 0.7553,
    turnoverPerPossession: 0.1892,
    stealShareOfTurnovers: 0.4878,
    offensiveReboundRate: 0.3162,
    assistRate: 0.5667,
    foulsPerPossession: 0.2314,
    shootingFoulShare: 0.55,
    freeThrowAnchorRating: 75,
    assistAnchorRating: 59,
    zoneMix: { rim: 0.2744, shortMid: 0.4305, longMid: 0.2952, cornerThree: 0, aboveBreakThree: 0 },
  },
  {
    year: 1985,
    pace: 102.201,
    league3PARate: 0.044,
    leagueTsPct: 0.5227,
    leagueFtaPerFga: 0.3299,
    leagueFtPct: 0.7579,
    turnoverPerPossession: 0.1771,
    stealShareOfTurnovers: 0.5037,
    offensiveReboundRate: 0.3291,
    assistRate: 0.5991,
    foulsPerPossession: 0.2375,
    shootingFoulShare: 0.55,
    freeThrowAnchorRating: 74,
    assistAnchorRating: 60,
    zoneMix: {
      rim: 0.2922,
      shortMid: 0.4231,
      longMid: 0.2407,
      cornerThree: 0.0175,
      aboveBreakThree: 0.0265,
    },
  },
  {
    year: 1995,
    pace: 95.017,
    league3PARate: 0.1477,
    leagueTsPct: 0.5207,
    leagueFtaPerFga: 0.321,
    leagueFtPct: 0.7449,
    turnoverPerPossession: 0.1696,
    stealShareOfTurnovers: 0.5514,
    offensiveReboundRate: 0.313,
    assistRate: 0.6095,
    foulsPerPossession: 0.2361,
    shootingFoulShare: 0.55,
    freeThrowAnchorRating: 73,
    assistAnchorRating: 62,
    zoneMix: {
      rim: 0.2996,
      shortMid: 0.351,
      longMid: 0.2017,
      cornerThree: 0.0581,
      aboveBreakThree: 0.0896,
    },
  },
  {
    year: 2005,
    pace: 93.046,
    league3PARate: 0.2002,
    leagueTsPct: 0.5177,
    leagueFtaPerFga: 0.3104,
    leagueFtPct: 0.7547,
    turnoverPerPossession: 0.1595,
    stealShareOfTurnovers: 0.5391,
    offensiveReboundRate: 0.2769,
    assistRate: 0.5884,
    foulsPerPossession: 0.2314,
    shootingFoulShare: 0.55,
    freeThrowAnchorRating: 74,
    assistAnchorRating: 58,
    zoneMix: {
      rim: 0.283,
      shortMid: 0.3225,
      longMid: 0.1942,
      cornerThree: 0.0818,
      aboveBreakThree: 0.1184,
    },
  },
  {
    year: 2015,
    pace: 92.987,
    league3PARate: 0.2915,
    leagueTsPct: 0.528,
    leagueFtaPerFga: 0.2719,
    leagueFtPct: 0.761,
    turnoverPerPossession: 0.1511,
    stealShareOfTurnovers: 0.5585,
    offensiveReboundRate: 0.2447,
    assistRate: 0.5866,
    foulsPerPossession: 0.2074,
    shootingFoulShare: 0.55,
    freeThrowAnchorRating: 73,
    assistAnchorRating: 63,
    zoneMix: {
      rim: 0.2671,
      shortMid: 0.2782,
      longMid: 0.1633,
      cornerThree: 0.1168,
      aboveBreakThree: 0.1747,
    },
  },
  {
    year: 2023,
    pace: 94.581,
    league3PARate: 0.4036,
    leagueTsPct: 0.5609,
    leagueFtaPerFga: 0.2535,
    leagueFtPct: 0.7801,
    turnoverPerPossession: 0.1422,
    stealShareOfTurnovers: 0.5827,
    offensiveReboundRate: 0.2438,
    assistRate: 0.6222,
    foulsPerPossession: 0.1925,
    shootingFoulShare: 0.55,
    freeThrowAnchorRating: 75,
    assistAnchorRating: 61,
    zoneMix: {
      rim: 0.27,
      shortMid: 0.1947,
      longMid: 0.1318,
      cornerThree: 0.1621,
      aboveBreakThree: 0.2414,
    },
  },
];

function interpolateAnchor(seasonYear: number): EraStyleAnchor {
  const anchors = ERA_STYLE_ANCHORS;
  const first = anchors[0]!;
  const last = anchors[anchors.length - 1]!;
  if (seasonYear <= first.year) return first;
  if (seasonYear >= last.year) return last;
  const upperIndex = anchors.findIndex((anchor) => anchor.year >= seasonYear);
  const lower = anchors[Math.max(0, upperIndex - 1)] ?? first;
  const upper = anchors[Math.max(0, upperIndex)] ?? last;
  const t = (seasonYear - lower.year) / Math.max(1, upper.year - lower.year);
  const lerp = (a: number, b: number): number => a + (b - a) * t;
  const zone = (key: ShotZone): number => lerp(lower.zoneMix[key], upper.zoneMix[key]);
  const zoneMix: Record<ShotZone, number> = {
    rim: zone('rim'),
    shortMid: zone('shortMid'),
    longMid: zone('longMid'),
    cornerThree: zone('cornerThree'),
    aboveBreakThree: zone('aboveBreakThree'),
  };
  const zoneTotal = Object.values(zoneMix).reduce((sum, value) => sum + value, 0);
  for (const key of Object.keys(zoneMix) as ShotZone[]) {
    zoneMix[key] = zoneMix[key] / Math.max(1e-9, zoneTotal);
  }
  return {
    year: seasonYear,
    pace: lerp(lower.pace, upper.pace),
    league3PARate: lerp(lower.league3PARate, upper.league3PARate),
    leagueTsPct: lerp(lower.leagueTsPct, upper.leagueTsPct),
    leagueFtaPerFga: lerp(lower.leagueFtaPerFga, upper.leagueFtaPerFga),
    leagueFtPct: lerp(lower.leagueFtPct, upper.leagueFtPct),
    turnoverPerPossession: lerp(lower.turnoverPerPossession, upper.turnoverPerPossession),
    stealShareOfTurnovers: lerp(lower.stealShareOfTurnovers, upper.stealShareOfTurnovers),
    offensiveReboundRate: lerp(lower.offensiveReboundRate, upper.offensiveReboundRate),
    assistRate: lerp(lower.assistRate, upper.assistRate),
    foulsPerPossession: lerp(lower.foulsPerPossession, upper.foulsPerPossession),
    shootingFoulShare: lerp(lower.shootingFoulShare, upper.shootingFoulShare),
    freeThrowAnchorRating: Math.round(
      lerp(lower.freeThrowAnchorRating, upper.freeThrowAnchorRating),
    ),
    assistAnchorRating: Math.round(lerp(lower.assistAnchorRating, upper.assistAnchorRating)),
    zoneMix,
  };
}

export interface EraStyleSnapshot {
  readonly seasonYear: number;
  readonly baseSeasonYear: number;
  readonly evolved: boolean;
  readonly style: EraStyleAnchor;
}

export function eraStyleForSeason(input: {
  readonly seasonYear: number;
  readonly baseSeasonYear: number;
  readonly eraEvolution: boolean;
}): EraStyleSnapshot {
  let style = interpolateAnchor(input.seasonYear);
  const evolutionSteps = input.eraEvolution
    ? Math.max(0, input.seasonYear - input.baseSeasonYear)
    : 0;
  if (evolutionSteps > 0) {
    const threePointShare = clamp(style.league3PARate + evolutionSteps * 0.0075, 0, 0.58);
    const styleDrift = clamp(evolutionSteps * 0.006, 0, 0.06);
    const zoneMix: Record<ShotZone, number> = {
      rim: clamp(style.zoneMix.rim + styleDrift * 0.1, 0.05, 0.6),
      shortMid: clamp(style.zoneMix.shortMid - styleDrift * 0.35, 0.02, 0.6),
      longMid: clamp(style.zoneMix.longMid - styleDrift * 0.55, 0.01, 0.5),
      cornerThree: clamp(style.zoneMix.cornerThree + styleDrift * 0.28, 0, 0.4),
      aboveBreakThree: clamp(style.zoneMix.aboveBreakThree + styleDrift * 0.5, 0, 0.5),
    };
    const zoneTotal = Object.values(zoneMix).reduce((sum, value) => sum + value, 0);
    for (const key of Object.keys(zoneMix) as ShotZone[]) zoneMix[key] /= Math.max(1e-9, zoneTotal);
    style = {
      ...style,
      pace: clamp(style.pace + evolutionSteps * 0.35, 80, 125),
      league3PARate: threePointShare,
      leagueTsPct: clamp(style.leagueTsPct + evolutionSteps * 0.0012, 0.4, 0.65),
      leagueFtaPerFga: clamp(style.leagueFtaPerFga - evolutionSteps * 0.002, 0.1, 0.5),
      assistRate: clamp(style.assistRate + evolutionSteps * 0.0025, 0.3, 0.85),
      turnoverPerPossession: clamp(
        style.turnoverPerPossession - evolutionSteps * 0.0007,
        0.08,
        0.3,
      ),
      offensiveReboundRate: clamp(style.offensiveReboundRate - evolutionSteps * 0.001, 0.15, 0.4),
      zoneMix,
    };
  }
  return {
    seasonYear: input.seasonYear,
    baseSeasonYear: input.baseSeasonYear,
    evolved: evolutionSteps > 0,
    style,
  };
}

export function eraEconomicSnapshot(input: {
  readonly seasonYear: number;
  readonly baseSeasonYear: number;
  readonly eraEvolution?: boolean;
}): FranchiseEraSnapshot {
  const capDollars = eraCapDollarsForYear(input.seasonYear);
  const growthFromOpening = eraCapGrowthFactor(input.seasonYear, input.baseSeasonYear);
  const capLineSimulationDollars = Math.round(OFFSEASON_CAP_LINE_DOLLARS * growthFromOpening);
  const styleSnapshot = eraStyleForSeason({
    seasonYear: input.seasonYear,
    baseSeasonYear: input.baseSeasonYear,
    eraEvolution: input.eraEvolution === true,
  });
  const modernCap = eraCapDollarsForYear(2026);
  return {
    seasonYear: input.seasonYear,
    salaryCapDollars: Math.round(capDollars),
    taxLineDollars: Math.round(capDollars * OFFSEASON_TAX_LINE_RATIO),
    firstApronDollars: Math.round(capDollars * OFFSEASON_FIRST_APRON_RATIO),
    secondApronDollars: Math.round(capDollars * OFFSEASON_SECOND_APRON_RATIO),
    maxSalaryDollars: Math.round(capDollars * 0.35),
    veteranMinimumDollars: Math.round(
      (OFFSEASON_VETERAN_MINIMUM_DOLLARS * capDollars) / Math.max(1, modernCap),
    ),
    capLineSimulationDollars,
    capGrowthFactorFromOpening: round1(growthFromOpening * 1000) / 1000,
    pace: round1(styleSnapshot.style.pace * 10) / 10,
    threePointRate: round1(styleSnapshot.style.league3PARate * 1000) / 1000,
    freeThrowAttemptRate: round1(styleSnapshot.style.leagueFtaPerFga * 1000) / 1000,
    assistRate: round1(styleSnapshot.style.assistRate * 1000) / 1000,
    offensiveReboundRate: round1(styleSnapshot.style.offensiveReboundRate * 1000) / 1000,
    evolved: styleSnapshot.evolved,
  };
}

/**
 * Apply era/year fidelity (and optional forward evolution) to an era
 * simulation profile. The base profile is returned untouched when both flags
 * are off, preserving baseline bit-for-bit.
 */
/**
 * Shipped-era profile transform: interpolate the historical style anchors to
 * the exact season year and apply deterministic forward style evolution.
 */
export function hotSeatEraProfileForSeason(
  profile: EraSimulationProfile,
  input: { readonly seasonYear: number; readonly baseSeasonYear: number },
): EraSimulationProfile {
  return applyEraFidelityToProfile({
    profile,
    seasonYear: input.seasonYear,
    baseSeasonYear: input.baseSeasonYear,
    eraFidelity: true,
    eraEvolution: true,
  });
}

export function applyEraFidelityToProfile(input: {
  readonly profile: EraSimulationProfile;
  readonly seasonYear: number;
  readonly baseSeasonYear: number;
  readonly eraFidelity: boolean;
  readonly eraEvolution: boolean;
}): EraSimulationProfile {
  if (!input.eraFidelity && !input.eraEvolution) return input.profile;
  const snapshot = eraStyleForSeason({
    seasonYear: input.seasonYear,
    baseSeasonYear: input.baseSeasonYear,
    eraEvolution: input.eraEvolution,
  });
  const style = snapshot.style;
  return {
    ...input.profile,
    profileVersion:
      input.profile.profileVersion.length > 44
        ? `${input.profile.profileVersion.slice(0, 44)}+era`
        : `${input.profile.profileVersion}+era`,
    parameters: {
      ...input.profile.parameters,
      pace: clamp(style.pace, 1e-6, 130),
      league3PARate: clamp(style.league3PARate, 0, 0.6),
      leagueTsPct: clamp(style.leagueTsPct, 0, 1),
      leagueFtaPerFga: clamp(style.leagueFtaPerFga, 0, 0.6),
      leagueFtPct: clamp(style.leagueFtPct, 0, 1),
      turnoverPerPossession: clamp(style.turnoverPerPossession, 0, 0.4),
      stealShareOfTurnovers: clamp(style.stealShareOfTurnovers, 0, 1),
      offensiveReboundRate: clamp(style.offensiveReboundRate, 0, 0.6),
      assistRate: clamp(style.assistRate, 0, 1),
      foulsPerPossession: clamp(style.foulsPerPossession, 0, 0.6),
      shootingFoulShare: clamp(style.shootingFoulShare, 0, 1),
      freeThrowAnchorRating: clamp(style.freeThrowAnchorRating, 0, 100),
      assistAnchorRating: clamp(style.assistAnchorRating, 0, 100),
      zoneMix: style.zoneMix,
      source: input.eraFidelity
        ? `era-fidelity ${String(input.seasonYear)}${input.eraEvolution ? ' + evolution' : ''} (year-interpolated historical anchors)`
        : input.profile.parameters.source,
    },
  };
}

export interface EraRepriceSample {
  readonly playerId: string;
  readonly displayName: string;
  readonly teamId: string;
  readonly oldSalaryDollars: number;
  readonly newSalaryDollars: number;
}

export interface EraRepriceSummary {
  readonly repricedPlayers: number;
  readonly totalPayrollDeltaDollars: number;
  readonly maxIncreaseDollars: number;
  readonly maxDecreaseDollars: number;
  readonly changed: readonly EraRepriceSample[];
}

/**
 * Era price model: cap share driven by overall production, age curve, and
 * era positional value (bigs command a premium in low-3P eras; guards/wings
 * in spaced eras), capped at the era max contract.
 */
export function eraFairSalaryDollarsForPlayer(
  player: HotSeatPlayer,
  input: {
    readonly seasonYear: number;
    readonly baseSeasonYear: number;
    readonly eraEvolution?: boolean;
  },
): number {
  const overall = player.summaryRatings.overallRating;
  const profile = eraStyleForSeason({
    seasonYear: input.seasonYear,
    baseSeasonYear: input.baseSeasonYear,
    eraEvolution: input.eraEvolution === true,
  }).style;
  const spaceFactor = clamp(profile.league3PARate / 0.4, 0, 1.3);
  const big = player.positions.playable.includes('C') || player.positions.playable.includes('PF');
  const guard =
    player.positions.playable.includes('PG') || player.positions.playable.includes('SG');
  const positionValue = big
    ? 1 + (1 - spaceFactor) * 0.16
    : guard
      ? 1 + spaceFactor * 0.08
      : 1 + spaceFactor * 0.05;
  const ageFactor =
    player.age <= 21
      ? 0.78
      : player.age <= 24
        ? 0.9
        : player.age <= 31
          ? 1.05
          : player.age <= 34
            ? 0.9
            : player.age <= 37
              ? 0.68
              : 0.45;
  const durabilityFactor = clamp(0.86 + (player.durability.rating - 55) / 220, 0.78, 1.08);
  const baseShare = (() => {
    if (overall >= 91) return 0.35;
    if (overall >= 88) return 0.31;
    if (overall >= 85) return 0.26;
    if (overall >= 82) return 0.21;
    if (overall >= 79) return 0.16;
    if (overall >= 76) return 0.12;
    if (overall >= 73) return 0.085;
    if (overall >= 70) return 0.058;
    if (overall >= 67) return 0.038;
    return 0.022;
  })();
  const share = clamp(baseShare * positionValue * ageFactor * durabilityFactor, 0.018, 0.35);
  const capSimulation =
    OFFSEASON_CAP_LINE_DOLLARS * eraCapGrowthFactor(input.seasonYear, input.baseSeasonYear);
  return Math.round((share * capSimulation) / 100_000) * 100_000;
}

export function repriceContractsForEra(input: {
  readonly state: HotSeatState;
  readonly emit: FranchiseEventSink;
  readonly blend?: number;
}): EraRepriceSummary {
  const blend = input.blend ?? 0.55;
  let beforeTotal = 0;
  let afterTotal = 0;
  let repricedPlayers = 0;
  let maxIncrease = 0;
  let maxDecrease = 0;
  const changed: EraRepriceSample[] = [];
  for (const player of [...input.state.players].sort((left, right) =>
    compareIds(left.playerId, right.playerId),
  )) {
    const oldSalary = player.contract.salaryDollars;
    beforeTotal += oldSalary;
    const fair = eraFairSalaryDollarsForPlayer(player, {
      seasonYear: input.state.seasonYear,
      baseSeasonYear: input.state.header.startedSeasonYear,
    });
    const blended = Math.round((oldSalary * (1 - blend) + fair * blend) / 100_000) * 100_000;
    // Keep rookie-scale deals anchored to their seeded scale when already close;
    // era fidelity mainly corrects the veteran placeholder band model.
    const maxShare = 0.35;
    const capSimulation =
      OFFSEASON_CAP_LINE_DOLLARS *
      eraCapGrowthFactor(input.state.seasonYear, input.state.header.startedSeasonYear);
    const clamped = Math.max(
      Math.round(
        (OFFSEASON_VETERAN_MINIMUM_DOLLARS *
          eraCapGrowthFactor(input.state.seasonYear, input.state.header.startedSeasonYear)) /
          100_000,
      ) * 100_000,
      Math.min(
        Math.round((maxShare * capSimulation) / 100_000) * 100_000,
        Math.max(100_000, blended),
      ),
    );
    const newSalary = player.contract.rookieScale
      ? Math.round(oldSalary * (1 - blend * 0.35) + clamped * (blend * 0.35))
      : clamped;
    player.contract.salaryDollars = newSalary;
    if (player.contract.salaryScheduleDollars !== undefined) {
      const ratio = oldSalary > 0 ? newSalary / oldSalary : 1;
      player.contract.salaryScheduleDollars = player.contract.salaryScheduleDollars.map(
        (value) => Math.round((value * ratio) / 100_000) * 100_000,
      );
    }
    afterTotal += newSalary;
    const delta = newSalary - oldSalary;
    if (delta !== 0) {
      repricedPlayers += 1;
      maxIncrease = Math.max(maxIncrease, delta);
      maxDecrease = Math.min(maxDecrease, delta);
      changed.push({
        playerId: player.playerId,
        displayName: player.displayName,
        teamId: player.teamId,
        oldSalaryDollars: oldSalary,
        newSalaryDollars: newSalary,
      });
    }
  }
  changed.sort(
    (left, right) =>
      Math.abs(right.newSalaryDollars - right.oldSalaryDollars) -
        Math.abs(left.newSalaryDollars - left.oldSalaryDollars) ||
      compareIds(left.playerId, right.playerId),
  );
  const summary: EraRepriceSummary = {
    repricedPlayers,
    totalPayrollDeltaDollars: afterTotal - beforeTotal,
    maxIncreaseDollars: maxIncrease,
    maxDecreaseDollars: maxDecrease,
    changed: changed.slice(0, 12),
  };
  input.emit({
    kind: 'era-reprice',
    teamId: null,
    headline: `Era salary model repriced ${String(repricedPlayers)} contracts`,
    detail: `League payroll moved ${summary.totalPayrollDeltaDollars >= 0 ? '+' : '-'}$${(Math.abs(summary.totalPayrollDeltaDollars) / 1_000_000).toFixed(1)}M (max raise $${(maxIncrease / 1_000_000).toFixed(1)}M, max cut $${(Math.abs(maxDecrease) / 1_000_000).toFixed(1)}M) using ${String(input.state.seasonYear)} cap shares, age curve, and era positional value.`,
    importance: 2,
  });
  return summary;
}

export function eraSummary(input: {
  readonly state: HotSeatState;
  readonly config: { readonly eraFidelity: boolean; readonly eraEvolution: boolean };
  readonly snapshots?: readonly FranchiseEraSnapshot[];
  readonly reprice?: EraRepriceSummary | null;
}): {
  snapshots: FranchiseEraSnapshot[];
  current: FranchiseEraSnapshot;
  repricedPlayers: number;
  payrollDeltaDollars: number;
} {
  const current = eraEconomicSnapshot({
    seasonYear: input.state.seasonYear,
    baseSeasonYear: input.state.header.startedSeasonYear,
    eraEvolution: input.config.eraEvolution,
  });
  const recorded = input.snapshots ?? [];
  return {
    snapshots:
      recorded.length > 0
        ? recorded.filter(
            (snapshot, index, all) =>
              all.findIndex((entry) => entry.seasonYear === snapshot.seasonYear) === index,
          )
        : [current],
    current,
    repricedPlayers: input.reprice?.repricedPlayers ?? 0,
    payrollDeltaDollars: input.reprice?.totalPayrollDeltaDollars ?? 0,
  };
}
