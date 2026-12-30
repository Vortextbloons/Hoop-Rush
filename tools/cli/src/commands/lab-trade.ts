import {
  assignTradeGmPersonalities,
  buildTradeLeagueSnapshot,
  createTradeLeagueIndex,
  evaluateTeamTradeSide,
  fairSalaryDollarsFor,
  formatTradeDollars,
  playerBaseTradeValue,
  shopTradeDraftAsset,
  shopTradePlayer,
  tradeProspectsFromDraftCatalog,
  tradeSeasonKey,
  tradeTeamPayrollDollars,
  validateTrade,
  DEFAULT_TRADE_APRON_THRESHOLDS,
  TRADE_GM_PERSONALITIES,
  TRADE_GM_PERSONALITY_LABELS,
  TRADE_PICK_PROTECTION_LABELS,
  type TeamTradeEvaluation,
  type TradeLeagueIndex,
  type TradeLegalityResult,
  type TradeViolation,
} from '@hoop-rush/engine';
import {
  franchiseAbbreviation,
  franchiseIdSchema,
  seedFromString,
  seedSchema,
  tradeGmAssignmentSchema,
  tradeGmPersonalitySchema,
  tradeOfferSchema,
  tradeProposalSchema,
  type SeasonDraftCatalog,
  type Seed,
  type TradeDraftAsset,
  type TradeGmPersonality,
  type TradeLeagueSnapshot,
  type TradeOffer,
  type TradePlayer,
  type TradeProposal,
  type TradeSide,
} from '@hoop-rush/data-contracts';
import { z } from 'zod';
import { UsageError } from '../args.ts';
import { makeReport, type CliReport } from '../report.ts';
import { createPackagedData, type PackagedData } from './data-loader.ts';

export interface TradeLabSample {
  readonly label: string;
  readonly kind: 'player' | 'draft-asset';
  readonly teamId: string;
  readonly targetId: string;
  readonly targetSummary: string;
  readonly offers: readonly TradeOffer[];
}

export interface TradeLabState {
  readonly packaged: PackagedData;
  readonly catalog: SeasonDraftCatalog;
  readonly seasonYear: number;
  readonly seasonKey: string;
  readonly seed: Seed;
  readonly snapshot: TradeLeagueSnapshot;
  readonly gmAssignments: ReturnType<typeof assignTradeGmPersonalities>;
  readonly index: TradeLeagueIndex;
}

export interface CheeseCheckResult {
  readonly id: string;
  readonly name: string;
  readonly blocked: boolean;
  readonly salaryLegal: boolean;
  readonly partnerAccepted: boolean | null;
  readonly verdict: string;
  readonly violations: readonly TradeViolation[];
  readonly details: readonly string[];
  readonly proposal: TradeProposal;
}

export function parseTradeLabSeed(raw: string | undefined): Seed {
  if (raw === undefined || raw.trim() === '') {
    return seedSchema.parse(seedFromString('hoop-trade-lab-seed:1'));
  }
  const trimmed = raw.trim();
  const direct = seedSchema.safeParse(trimmed);
  if (direct.success) return direct.data;
  if (/^\d+$/.test(trimmed)) {
    return seedSchema.parse(seedFromString(`hoop-trade-lab-seed:${trimmed}`));
  }
  throw new UsageError(
    `--seed must be a nonnegative integer or a 16-64 char hex seed (got "${raw}")`,
  );
}

export function latestTradeLabSeason(catalog: SeasonDraftCatalog): number {
  let latest = 1960;
  for (const candidate of catalog.candidates) {
    const year = Number(candidate.seasonKey.slice(0, 4));
    if (Number.isInteger(year) && year > latest) latest = year;
  }
  return latest;
}

export function parseTradeLabSeason(raw: string | undefined, catalog: SeasonDraftCatalog): number {
  if (raw === undefined || raw.trim() === '') {
    return latestTradeLabSeason(catalog);
  }
  const trimmed = raw.trim();
  if (!/^\d{4}$/.test(trimmed)) {
    throw new UsageError(`--season must be a four-digit starting year (got "${raw}")`);
  }
  const year = Number(trimmed);
  const latest = latestTradeLabSeason(catalog);
  if (year < 2002 || year > latest) {
    throw new UsageError(`--season must be between 2002 and ${String(latest)} (got "${raw}")`);
  }
  return year;
}

export function buildTradeLabState(args: { season?: string; seed?: string }): TradeLabState {
  const packaged = createPackagedData();
  const catalog = packaged.draftCatalog();
  const seasonYear = parseTradeLabSeason(args.season, catalog);
  const seed = parseTradeLabSeed(args.seed);
  const teams = packaged.manifest.modernFranchiseSlots.map((slot) => ({
    teamId: slot.franchiseId,
    displayName: slot.displayName,
  }));
  const snapshot = buildTradeLeagueSnapshot({
    seasonYear,
    seed,
    teams,
    prospects: tradeProspectsFromDraftCatalog(catalog),
  });
  const gmAssignments = assignTradeGmPersonalities(snapshot, seed);
  const index = createTradeLeagueIndex(snapshot, gmAssignments, seed);
  return {
    packaged,
    catalog,
    seasonYear,
    seasonKey: tradeSeasonKey(seasonYear),
    seed,
    snapshot,
    gmAssignments,
    index,
  };
}

function compareIds(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function formatMillions(dollars: number): string {
  return `$${(dollars / 1_000_000).toFixed(1)}M`;
}

function teamName(index: TradeLeagueIndex, teamId: string): string {
  return index.teamById.get(teamId)?.displayName ?? teamId;
}

function contractFlags(player: TradePlayer): string {
  const flags: string[] = [];
  if (player.contract.rookieScale) flags.push('rookie scale');
  if (player.contract.option) flags.push('option');
  if (player.contract.birdRights) flags.push('bird rights');
  return flags.length === 0 ? '' : ` [${flags.join(', ')}]`;
}

function describePlayer(index: TradeLeagueIndex, player: TradePlayer): string {
  const team = franchiseAbbreviation(player.teamId);
  return `${player.displayName} ${team} (${player.positions.join('/')}, ${String(player.overall)} OVR, age ${String(player.age)}, ${formatMillions(player.contract.salaryDollars)} x${String(player.contract.yearsRemaining)}${contractFlags(player)})`;
}

function describeDraftAsset(index: TradeLeagueIndex, asset: TradeDraftAsset): string {
  const round = asset.round === 1 ? '1st' : '2nd';
  const protection = TRADE_PICK_PROTECTION_LABELS[asset.protection];
  if (asset.kind === 'swap') {
    const counterparty = teamName(index, asset.counterpartyTeamId);
    return `${String(asset.year)} ${round}-round pick swap (${protection}, with ${counterparty})`;
  }
  const original = teamName(index, asset.originalTeamId);
  return `${String(asset.year)} ${round}-round pick (${protection}, via ${original})`;
}

function describeRefs(index: TradeLeagueIndex, side: TradeSide): string[] {
  const parts: string[] = [];
  for (const playerId of side.playerIds) {
    const player = index.playerById.get(playerId);
    if (player !== undefined) parts.push(describePlayer(index, player));
  }
  for (const assetId of side.assetIds) {
    const asset = index.assetById.get(assetId);
    if (asset !== undefined) parts.push(describeDraftAsset(index, asset));
  }
  return parts;
}

function targetPlayerSummary(index: TradeLeagueIndex, player: TradePlayer): string {
  return `${player.displayName} · ${teamName(index, player.teamId)} · ${player.positions.join('/')}, ${String(player.overall)} OVR, age ${String(player.age)}, ${formatMillions(player.contract.salaryDollars)} x${String(player.contract.yearsRemaining)}${contractFlags(player)}`;
}

function targetAssetSummary(
  index: TradeLeagueIndex,
  teamId: string,
  asset: TradeDraftAsset,
): string {
  return `${describeDraftAsset(index, asset)} owned by ${teamName(index, teamId)}`;
}

function selectSuperstarTarget(index: TradeLeagueIndex): {
  readonly player: TradePlayer;
  readonly offers: readonly TradeOffer[];
} {
  const sorted = [...index.snapshot.players].sort((left, right) => {
    if (right.overall !== left.overall) return right.overall - left.overall;
    const leftValue = playerBaseTradeValue(left, index.snapshot.seasonYear);
    const rightValue = playerBaseTradeValue(right, index.snapshot.seasonYear);
    if (rightValue !== leftValue) return rightValue - leftValue;
    return compareIds(left.playerId, right.playerId);
  });
  const topStars = sorted.slice(0, 5);
  let fallback: { player: TradePlayer; offers: readonly TradeOffer[] } | null = null;
  for (const star of topStars) {
    const offers = shopTradePlayer(index, star.teamId, star.playerId, { maxOffers: 5 });
    if (offers.length >= 3) return { player: star, offers };
    if (fallback === null && offers.length > 0) fallback = { player: star, offers };
  }
  const star = fallback?.player ?? topStars[0] ?? sorted[0];
  if (star === undefined) throw new UsageError('trade lab: the snapshot has no players');
  if (fallback !== null) return fallback;
  const offers = shopTradePlayer(index, star.teamId, star.playerId, { maxOffers: 5 });
  return { player: star, offers };
}

function selectBloatedVeteranTarget(index: TradeLeagueIndex): {
  readonly player: TradePlayer;
  readonly bloatDollars: number;
  readonly offers: readonly TradeOffer[];
} | null {
  const candidates = index.snapshot.players
    .map((player) => ({
      player,
      bloatDollars:
        player.contract.salaryDollars -
        fairSalaryDollarsFor(player.overall, index.snapshot.seasonYear),
    }))
    .filter(
      (entry) =>
        entry.player.age >= 30 &&
        entry.player.contract.yearsRemaining >= 2 &&
        entry.bloatDollars > 0,
    )
    .sort((left, right) => {
      if (right.bloatDollars !== left.bloatDollars) return right.bloatDollars - left.bloatDollars;
      if (right.player.contract.salaryDollars !== left.player.contract.salaryDollars) {
        return right.player.contract.salaryDollars - left.player.contract.salaryDollars;
      }
      if (right.player.age !== left.player.age) return right.player.age - left.player.age;
      return compareIds(left.player.playerId, right.player.playerId);
    });
  if (candidates.length === 0) return null;

  let firstWithOffers: {
    player: TradePlayer;
    bloatDollars: number;
    offers: readonly TradeOffer[];
  } | null = null;
  for (const candidate of candidates.slice(0, 6)) {
    const offers = shopTradePlayer(index, candidate.player.teamId, candidate.player.playerId, {
      maxOffers: 5,
    });
    if (offers.length >= 3) {
      return { ...candidate, offers };
    }
    if (offers.length > 0 && firstWithOffers === null) {
      firstWithOffers = { ...candidate, offers };
    }
  }
  if (firstWithOffers !== null) return firstWithOffers;
  const fallback = candidates[0];
  if (fallback === undefined) return null;
  const offers = shopTradePlayer(index, fallback.player.teamId, fallback.player.playerId, {
    maxOffers: 5,
  });
  return { ...fallback, offers };
}

function selectUnprotectedFirstTarget(index: TradeLeagueIndex): {
  readonly teamId: string;
  readonly asset: TradeDraftAsset;
  readonly offers: readonly TradeOffer[];
} {
  const candidates: Array<{
    teamId: string;
    asset: TradeDraftAsset;
    wins: number;
  }> = [];
  for (const team of index.snapshot.teams) {
    for (const asset of team.draftAssets) {
      if (asset.kind === 'pick' && asset.round === 1 && asset.protection === 'unprotected') {
        const originalWins = index.teamById.get(asset.originalTeamId)?.wins ?? 41;
        candidates.push({ teamId: team.teamId, asset, wins: originalWins });
      }
    }
  }
  candidates.sort((left, right) => {
    if (left.wins !== right.wins) return left.wins - right.wins;
    if (left.asset.year !== right.asset.year) return left.asset.year - right.asset.year;
    const teamCompare = compareIds(left.teamId, right.teamId);
    if (teamCompare !== 0) return teamCompare;
    return compareIds(left.asset.assetId, right.asset.assetId);
  });
  const chosen = candidates[0];
  if (chosen === undefined) {
    throw new UsageError('trade lab: the snapshot has no unprotected first-round pick');
  }
  const offers = shopTradeDraftAsset(index, chosen.teamId, chosen.asset.assetId, {
    maxOffers: 5,
  });
  return { teamId: chosen.teamId, asset: chosen.asset, offers };
}

function combinationsOfFour<T>(items: readonly T[]): T[][] {
  const combos: T[][] = [];
  for (let a = 0; a < items.length; a += 1) {
    for (let b = a + 1; b < items.length; b += 1) {
      for (let c = b + 1; c < items.length; c += 1) {
        for (let d = c + 1; d < items.length; d += 1) {
          const first = items[a];
          const second = items[b];
          const third = items[c];
          const fourth = items[d];
          if (
            first === undefined ||
            second === undefined ||
            third === undefined ||
            fourth === undefined
          ) {
            continue;
          }
          combos.push([first, second, third, fourth]);
        }
      }
    }
  }
  return combos;
}

function makeProposal(first: TradeSide, second: TradeSide): TradeProposal {
  return { sides: [first, second] };
}

function summarizeViolations(violations: readonly TradeViolation[]): string {
  if (violations.length === 0) return 'none';
  return violations.map((violation) => `${violation.code}: ${violation.message}`).join(' | ');
}

function runFourBenchForStarCheck(index: TradeLeagueIndex): CheeseCheckResult {
  const star = [...index.snapshot.players].sort((left, right) => {
    if (right.overall !== left.overall) return right.overall - left.overall;
    return compareIds(left.playerId, right.playerId);
  })[0];
  if (star === undefined) throw new Error('trade lab: snapshot has no players');
  const sellerId = star.teamId;
  const buyers = index.teams
    .filter((team) => team.teamId !== sellerId)
    .map((team) => ({
      team,
      payroll: index.payrollByTeam.get(team.teamId) ?? 0,
    }))
    .sort((left, right) => {
      if (left.payroll !== right.payroll) return left.payroll - right.payroll;
      return compareIds(left.team.teamId, right.team.teamId);
    });

  interface Scenario {
    buyerId: string;
    bench: TradePlayer[];
    proposal: TradeProposal;
    legality: TradeLegalityResult;
    sellerEvaluation: TeamTradeEvaluation;
  }

  let legalRejected: Scenario | null = null;
  let legalAccepted: Scenario | null = null;
  let fallback: Scenario | null = null;

  outer: for (const buyer of buyers) {
    const roster = [...(index.playersByTeam.get(buyer.team.teamId) ?? [])].sort((left, right) => {
      if (left.overall !== right.overall) return left.overall - right.overall;
      if (left.contract.salaryDollars !== right.contract.salaryDollars) {
        return left.contract.salaryDollars - right.contract.salaryDollars;
      }
      return compareIds(left.playerId, right.playerId);
    });
    const pool = roster.slice(0, 6);
    for (const bench of combinationsOfFour(pool)) {
      if (bench.some((player) => player.overall > 75)) continue;
      const proposal = makeProposal(
        {
          teamId: buyer.team.teamId,
          playerIds: bench.map((player) => player.playerId),
          assetIds: [],
        },
        {
          teamId: sellerId,
          playerIds: [star.playerId],
          assetIds: [],
        },
      );
      const legality = validateTrade(index.snapshot, proposal);
      const sellerEvaluation = evaluateTeamTradeSide(
        index,
        sellerId,
        { playerIds: bench.map((player) => player.playerId), assetIds: [] },
        { playerIds: [star.playerId], assetIds: [] },
      );
      const scenario: Scenario = {
        buyerId: buyer.team.teamId,
        bench,
        proposal,
        legality,
        sellerEvaluation,
      };
      if (legality.legal) {
        if (sellerEvaluation.accepted) {
          legalAccepted = scenario;
          break outer;
        }
        if (legalRejected === null) legalRejected = scenario;
      } else if (fallback === null) {
        fallback = scenario;
      }
    }
  }

  const chosen = legalRejected ?? legalAccepted ?? fallback;
  if (chosen === null) {
    throw new Error('trade lab: could not construct a four-bench-for-star scenario');
  }
  const sellerEvaluation = chosen.sellerEvaluation;
  const benchValue = sellerEvaluation.incomingValue;
  const starValue = sellerEvaluation.outgoingValue;
  const salaryLegal = chosen.legality.legal;
  const partnerAccepted = sellerEvaluation.accepted;
  const blocked = !salaryLegal || !partnerAccepted;
  const benchNames = chosen.bench
    .map(
      (player) =>
        `${player.displayName} (${String(player.overall)} OVR, ${formatMillions(player.contract.salaryDollars)})`,
    )
    .join(', ');
  const verdict = blocked
    ? !salaryLegal && !partnerAccepted
      ? `Blocked: salary matching rejected the deal and ${teamName(index, sellerId)}'s GM rejected the bench package (${benchValue.toFixed(1)} pts vs ${star.displayName} at ${starValue.toFixed(1)} pts).`
      : salaryLegal && !partnerAccepted
        ? `Blocked: salary matching allowed it, but ${teamName(index, sellerId)}'s ${TRADE_GM_PERSONALITY_LABELS[sellerEvaluation.personality]} GM rejected ${benchValue.toFixed(1)} pts of bench talent for ${star.displayName} (${starValue.toFixed(1)} pts).`
        : `Blocked: salary matching rejected the deal (${summarizeViolations(chosen.legality.violations)}).`
    : 'EXPLOIT ACCEPTED: the AI GM accepted four bench players for a superstar.';
  return {
    id: 'four-bench-for-star',
    name: 'Trade 4 low-OVR bench players for a top-5 star',
    blocked,
    salaryLegal,
    partnerAccepted,
    verdict,
    violations: chosen.legality.violations.map((violation) => ({
      code: violation.code,
      teamId: violation.teamId,
      message: violation.message,
    })),
    details: [
      `star: ${describePlayer(index, star)}`,
      `seller GM: ${teamName(index, sellerId)} (${TRADE_GM_PERSONALITY_LABELS[sellerEvaluation.personality]})`,
      `buyer: ${teamName(index, chosen.buyerId)}`,
      `package: ${benchNames}`,
      `anti-cheese value: 4-man bench package = ${benchValue.toFixed(1)} pts vs ${star.displayName} = ${starValue.toFixed(1)} pts (${((benchValue / Math.max(1, starValue)) * 100).toFixed(0)}% of star value)`,
      ...(sellerEvaluation.vetoes.length > 0
        ? [`GM veto: ${sellerEvaluation.vetoes.join(' ')}`]
        : []),
    ],
    proposal: chosen.proposal,
  };
}

function runDumpBadContractCheck(index: TradeLeagueIndex, veteran: TradePlayer): CheeseCheckResult {
  const badTeamId = veteran.teamId;
  const contenders = [...index.teams]
    .filter((team) => team.teamId !== badTeamId)
    .sort((left, right) => {
      if (right.wins !== left.wins) return right.wins - left.wins;
      return compareIds(left.teamId, right.teamId);
    });
  interface Scenario {
    contenderId: string;
    proposal: TradeProposal;
    legality: TradeLegalityResult;
    contenderEvaluation: TeamTradeEvaluation;
    payroll: number;
  }
  let apronBlocked: Scenario | null = null;
  let fallback: Scenario | null = null;
  for (const contender of contenders) {
    const proposal = makeProposal(
      {
        teamId: badTeamId,
        playerIds: [veteran.playerId],
        assetIds: [],
      },
      {
        teamId: contender.teamId,
        playerIds: [],
        assetIds: [],
      },
    );
    const legality = validateTrade(index.snapshot, proposal);
    const contenderEvaluation = evaluateTeamTradeSide(
      index,
      contender.teamId,
      { playerIds: [veteran.playerId], assetIds: [] },
      { playerIds: [], assetIds: [] },
    );
    const payroll = tradeTeamPayrollDollars(index.snapshot, contender.teamId);
    const scenario: Scenario = {
      contenderId: contender.teamId,
      proposal,
      legality,
      contenderEvaluation,
      payroll,
    };
    const hasContenderViolation = legality.violations.some(
      (violation) =>
        violation.teamId === contender.teamId &&
        (violation.code === 'first-apron-matching' ||
          violation.code === 'second-apron-matching' ||
          violation.code === 'below-first-apron-matching'),
    );
    if (hasContenderViolation) {
      apronBlocked = scenario;
      break;
    }
    if (fallback === null && (!legality.legal || !contenderEvaluation.accepted)) {
      fallback = scenario;
    }
  }
  const chosen = apronBlocked ?? fallback;
  if (chosen === null) {
    const contender = contenders[0];
    if (contender === undefined) {
      throw new Error('trade lab: no contender available for the dump test');
    }
    const proposal = makeProposal(
      { teamId: badTeamId, playerIds: [veteran.playerId], assetIds: [] },
      { teamId: contender.teamId, playerIds: [], assetIds: [] },
    );
    const legality = validateTrade(index.snapshot, proposal);
    const contenderEvaluation = evaluateTeamTradeSide(
      index,
      contender.teamId,
      { playerIds: [veteran.playerId], assetIds: [] },
      { playerIds: [], assetIds: [] },
    );
    const salaryLegal = legality.legal;
    const partnerAccepted = contenderEvaluation.accepted;
    return {
      id: 'dump-bad-contract',
      name: 'Dump a bloated veteran contract on a contender',
      blocked: !salaryLegal || !partnerAccepted,
      salaryLegal,
      partnerAccepted,
      verdict:
        !salaryLegal || !partnerAccepted
          ? `Blocked: ${teamName(index, contender.teamId)} rejected the dump (${contenderEvaluation.incomingValue.toFixed(1)} pts incoming, ${salaryLegal ? 'salary legal' : 'salary illegal'}).`
          : 'EXPLOIT ACCEPTED: a contender absorbed the bloated contract for nothing.',
      violations: legality.violations.map((violation) => ({
        code: violation.code,
        teamId: violation.teamId,
        message: violation.message,
      })),
      details: [`veteran: ${describePlayer(index, veteran)}`],
      proposal,
    };
  }
  const salaryLegal = chosen.legality.legal;
  const partnerAccepted = chosen.contenderEvaluation.accepted;
  const blocked = !salaryLegal || !partnerAccepted;
  const contender = index.teamById.get(chosen.contenderId);
  const verdict = blocked
    ? !salaryLegal
      ? `Blocked: ${teamName(index, chosen.contenderId)} (${String(contender?.wins ?? 0)} wins, ${formatMillions(chosen.payroll)} payroll) is over the apron ladder and cannot absorb ${formatMillions(veteran.contract.salaryDollars)} without matching salary.`
      : `Blocked: ${teamName(index, chosen.contenderId)}'s GM rejected the contract (${chosen.contenderEvaluation.incomingValue.toFixed(1)} pts incoming).`
    : 'EXPLOIT ACCEPTED: a contender absorbed the bloated contract for nothing.';
  return {
    id: 'dump-bad-contract',
    name: 'Dump a bloated veteran contract on a contender',
    blocked,
    salaryLegal,
    partnerAccepted,
    verdict,
    violations: chosen.legality.violations.map((violation) => ({
      code: violation.code,
      teamId: violation.teamId,
      message: violation.message,
    })),
    details: [
      `veteran: ${describePlayer(index, veteran)}`,
      `contender: ${teamName(index, chosen.contenderId)} (${String(contender?.wins ?? 0)} wins, ${formatMillions(chosen.payroll)} payroll)`,
      `GM: ${TRADE_GM_PERSONALITY_LABELS[chosen.contenderEvaluation.personality]} · incoming ${chosen.contenderEvaluation.incomingValue.toFixed(1)} pts, outgoing ${chosen.contenderEvaluation.outgoingValue.toFixed(1)} pts`,
    ],
    proposal: chosen.proposal,
  };
}

function runSecondApronAggregationCheck(index: TradeLeagueIndex): CheeseCheckResult {
  const teamsByPayroll = [...index.teams]
    .map((team) => ({
      team,
      payroll: tradeTeamPayrollDollars(index.snapshot, team.teamId),
    }))
    .sort((left, right) => {
      if (right.payroll !== left.payroll) return right.payroll - left.payroll;
      return compareIds(left.team.teamId, right.team.teamId);
    });
  const secondApron = DEFAULT_TRADE_APRON_THRESHOLDS.secondApronDollars;

  interface Scenario {
    teamId: string;
    outgoing: TradePlayer[];
    incoming: TradePlayer;
    proposal: TradeProposal;
    legality: TradeLegalityResult;
    projectedPayroll: number;
    payroll: number;
  }
  let clean: Scenario | null = null;
  let fallback: Scenario | null = null;

  for (const entry of teamsByPayroll) {
    const teamId = entry.team.teamId;
    const roster = [...(index.playersByTeam.get(teamId) ?? [])].sort((left, right) => {
      if (right.contract.salaryDollars !== left.contract.salaryDollars) {
        return right.contract.salaryDollars - left.contract.salaryDollars;
      }
      return compareIds(left.playerId, right.playerId);
    });
    if (roster.length < 2) continue;
    const targets = index.snapshot.players.filter((player) => player.teamId !== teamId);
    for (let first = 0; first < roster.length; first += 1) {
      const playerA = roster[first];
      if (playerA === undefined) continue;
      for (let second = first + 1; second < roster.length; second += 1) {
        const playerB = roster[second];
        if (playerB === undefined) continue;
        const pair = [playerA, playerB];
        const pairSalary = playerA.contract.salaryDollars + playerB.contract.salaryDollars;
        const maxPairSalary = Math.max(
          playerA.contract.salaryDollars,
          playerB.contract.salaryDollars,
        );
        for (const target of targets) {
          const targetSalary = target.contract.salaryDollars;
          if (targetSalary <= maxPairSalary || targetSalary > pairSalary) continue;
          const projected = entry.payroll - pairSalary + targetSalary;
          if (projected <= secondApron) continue;
          const proposal = makeProposal(
            {
              teamId,
              playerIds: [playerA.playerId, playerB.playerId],
              assetIds: [],
            },
            {
              teamId: target.teamId,
              playerIds: [target.playerId],
              assetIds: [],
            },
          );
          const legality = validateTrade(index.snapshot, proposal);
          const aggregation = legality.violations.find(
            (violation) =>
              violation.code === 'second-apron-aggregation' && violation.teamId === teamId,
          );
          if (aggregation === undefined) continue;
          const scenario: Scenario = {
            teamId,
            outgoing: pair,
            incoming: target,
            proposal,
            legality,
            projectedPayroll: projected,
            payroll: entry.payroll,
          };
          const onlyAggregation = legality.violations.every(
            (violation) =>
              violation.code === 'second-apron-aggregation' && violation.teamId === teamId,
          );
          if (onlyAggregation) {
            clean = scenario;
            break;
          }
          if (fallback === null) fallback = scenario;
        }
        if (clean !== null) break;
      }
      if (clean !== null) break;
    }
    if (clean !== null) break;
  }

  const chosen = clean ?? fallback;
  if (chosen === null) {
    const firstTeam = index.teams[0];
    const secondTeam = index.teams[1];
    if (firstTeam === undefined || secondTeam === undefined) {
      throw new Error('trade lab: snapshot needs two teams');
    }
    return {
      id: 'second-apron-aggregation',
      name: 'Illegal second-apron salary aggregation (two players for one bigger contract)',
      blocked: false,
      salaryLegal: true,
      partnerAccepted: null,
      verdict: 'FAIL: could not construct a second-apron aggregation scenario in this snapshot.',
      violations: [],
      details: [`second apron line: ${formatTradeDollars(secondApron)}`],
      proposal: makeProposal(
        { teamId: firstTeam.teamId, playerIds: [], assetIds: [] },
        { teamId: secondTeam.teamId, playerIds: [], assetIds: [] },
      ),
    };
  }
  const blocked = !chosen.legality.legal;
  const outgoingNames = chosen.outgoing
    .map((player) => `${player.displayName} (${formatMillions(player.contract.salaryDollars)})`)
    .join(' + ');
  const combinedOutgoing = chosen.outgoing.reduce(
    (total, player) => total + player.contract.salaryDollars,
    0,
  );
  return {
    id: 'second-apron-aggregation',
    name: 'Illegal second-apron salary aggregation (two players for one bigger contract)',
    blocked,
    salaryLegal: false,
    partnerAccepted: null,
    verdict: blocked
      ? `Blocked: ${teamName(index, chosen.teamId)} is ${formatMillions(chosen.payroll)} pre-trade / ${formatMillions(chosen.projectedPayroll)} post-trade, over the ${formatTradeDollars(secondApron)} second apron; ${outgoingNames} (${formatMillions(combinedOutgoing)}) cannot be aggregated for ${chosen.incoming.displayName} (${formatMillions(chosen.incoming.contract.salaryDollars)}).`
      : 'EXPLOIT ACCEPTED: second-apron salary aggregation was allowed.',
    violations: chosen.legality.violations.map((violation) => ({
      code: violation.code,
      teamId: violation.teamId,
      message: violation.message,
    })),
    details: [
      `team: ${teamName(index, chosen.teamId)} · payroll ${formatMillions(chosen.payroll)} to projected ${formatMillions(chosen.projectedPayroll)} (second apron ${formatTradeDollars(secondApron)})`,
      `aggregation: ${outgoingNames} = ${formatMillions(combinedOutgoing)} for ${chosen.incoming.displayName} (${formatMillions(chosen.incoming.contract.salaryDollars)})`,
    ],
    proposal: chosen.proposal,
  };
}

export const labTradePayloadSchema = z.object({
  schemaVersion: z.literal(1),
  command: z.literal('lab trade'),
  seasonYear: z.number().int(),
  seasonKey: z.string(),
  seed: z.string(),
  dataVersion: z.string(),
  teamCount: z.number().int(),
  playerCount: z.number().int(),
  gmAssignments: z.array(tradeGmAssignmentSchema).length(30),
  gmCounts: z.array(
    z.object({
      personality: tradeGmPersonalitySchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  shopSamples: z.array(
    z.object({
      label: z.string(),
      kind: z.enum(['player', 'draft-asset']),
      teamId: franchiseIdSchema,
      targetId: z.string(),
      targetSummary: z.string(),
      offers: z.array(tradeOfferSchema),
    }),
  ),
  cheeseStressTest: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      blocked: z.boolean(),
      salaryLegal: z.boolean(),
      partnerAccepted: z.boolean().nullable(),
      verdict: z.string(),
      violations: z.array(
        z.object({
          code: z.string(),
          teamId: z.string().nullable(),
          message: z.string(),
        }),
      ),
      details: z.array(z.string()),
      proposal: tradeProposalSchema,
    }),
  ),
  allCheeseBlocked: z.boolean(),
});

export type LabTradePayload = z.infer<typeof labTradePayloadSchema>;

function formatOfferLines(index: TradeLeagueIndex, offer: TradeOffer, order: number): string[] {
  const lines: string[] = [];
  const partner = teamName(index, offer.partnerTeamId);
  const partnerGm = TRADE_GM_PERSONALITY_LABELS[offer.partnerPersonality];
  lines.push(
    `  ${String(order)}. ${partner} (${partnerGm}) · return ${offer.returnValueToShopTeam.toFixed(1)} pts vs outgoing ${offer.outgoingValueFromShopTeam.toFixed(1)} pts · partner ${offer.partnerIncomingValue.toFixed(1)} vs ${offer.partnerOutgoingValue.toFixed(1)} (threshold ${String(offer.partnerAcceptanceThreshold)})`,
  );
  const emptySide: TradeSide = { teamId: offer.shopTeamId, playerIds: [], assetIds: [] };
  const shopReceives = describeRefs(index, offer.proposal.sides[1] ?? emptySide);
  const shopSends = describeRefs(index, offer.proposal.sides[0] ?? emptySide);
  lines.push(
    `     ${teamName(index, offer.shopTeamId)} receives: ${shopReceives.length === 0 ? 'nothing (salary dump)' : shopReceives.join('; ')}`,
  );
  lines.push(`     ${teamName(index, offer.shopTeamId)} sends: ${shopSends.join('; ')}`);
  lines.push(`     why: ${offer.reason}`);
  return lines;
}

export function formatLabTradeLines(
  state: TradeLabState,
  samples: readonly TradeLabSample[],
  cheese: readonly CheeseCheckResult[],
): string[] {
  const lines: string[] = [];
  lines.push(
    `Trade Lab: ${state.seasonKey} · seed ${state.seed} · data ${state.packaged.manifest.dataVersion} · ${String(state.snapshot.teams.length)} teams · ${String(state.snapshot.players.length)} players`,
  );
  const counts = new Map<string, number>();
  for (const assignment of state.gmAssignments) {
    counts.set(assignment.personality, (counts.get(assignment.personality) ?? 0) + 1);
  }
  lines.push(
    `GM personalities: ${TRADE_GM_PERSONALITIES.map(
      (personality) =>
        `${TRADE_GM_PERSONALITY_LABELS[personality]} ${String(counts.get(personality) ?? 0)}`,
    ).join(' · ')}`,
  );

  for (const sample of samples) {
    lines.push('');
    lines.push(`SHOP ${sample.kind === 'player' ? 'PLAYER' : 'PICK'}: ${sample.label}`);
    lines.push(`  target: ${sample.targetSummary}`);
    lines.push(`  offers (${String(sample.offers.length)}):`);
    if (sample.offers.length === 0) {
      lines.push('    (no legal, realistic offers accepted by another GM)');
    }
    sample.offers.forEach((offer, index) => {
      lines.push(...formatOfferLines(state.index, offer, index + 1));
    });
  }

  lines.push('');
  lines.push('CHEESE STRESS TEST');
  for (const check of cheese) {
    lines.push(`  [${check.blocked ? 'PASS' : 'FAIL'}] ${check.name}`);
    lines.push(`    verdict: ${check.verdict}`);
    lines.push(
      `    salary legal: ${check.salaryLegal ? 'yes' : 'no'} · partner GM accepted: ${check.partnerAccepted === null ? 'n/a' : check.partnerAccepted ? 'yes' : 'no'}`,
    );
    for (const detail of check.details) lines.push(`    ${detail}`);
    for (const violation of check.violations) {
      lines.push(`    violation [${violation.code}]: ${violation.message}`);
    }
  }
  return lines;
}

export function labTrade(args: { season?: string; seed?: string }): CliReport {
  const state = buildTradeLabState(args);
  const { index } = state;

  const superstar = selectSuperstarTarget(index);
  const bloat = selectBloatedVeteranTarget(index);
  const unprotectedFirst = selectUnprotectedFirstTarget(index);

  const shopSamples: TradeLabSample[] = [
    {
      label: 'Superstar',
      kind: 'player',
      teamId: superstar.player.teamId,
      targetId: superstar.player.playerId,
      targetSummary: targetPlayerSummary(index, superstar.player),
      offers: superstar.offers,
    },
  ];
  if (bloat !== null) {
    shopSamples.push({
      label: `Bloated veteran contract (${formatMillions(bloat.bloatDollars)} over market)`,
      kind: 'player',
      teamId: bloat.player.teamId,
      targetId: bloat.player.playerId,
      targetSummary: targetPlayerSummary(index, bloat.player),
      offers: bloat.offers,
    });
  }
  shopSamples.push({
    label: 'Unprotected 1st-round pick',
    kind: 'draft-asset',
    teamId: unprotectedFirst.teamId,
    targetId: unprotectedFirst.asset.assetId,
    targetSummary: targetAssetSummary(index, unprotectedFirst.teamId, unprotectedFirst.asset),
    offers: unprotectedFirst.offers,
  });

  const bloatPlayer =
    bloat?.player ??
    [...index.snapshot.players]
      .map((player) => ({
        player,
        bloatDollars:
          player.contract.salaryDollars -
          fairSalaryDollarsFor(player.overall, index.snapshot.seasonYear),
      }))
      .sort((left, right) => right.bloatDollars - left.bloatDollars)[0]?.player;
  if (bloatPlayer === undefined) throw new Error('trade lab: no bloated-veteran candidate found');

  const cheese: CheeseCheckResult[] = [
    runFourBenchForStarCheck(index),
    runDumpBadContractCheck(index, bloatPlayer),
    runSecondApronAggregationCheck(index),
  ];
  const allCheeseBlocked = cheese.every((check) => check.blocked);
  const gmCounts = TRADE_GM_PERSONALITIES.map((personality: TradeGmPersonality) => ({
    personality,
    count: state.gmAssignments.filter((assignment) => assignment.personality === personality)
      .length,
  }));

  const payload = labTradePayloadSchema.parse({
    schemaVersion: 1,
    command: 'lab trade',
    seasonYear: state.seasonYear,
    seasonKey: state.seasonKey,
    seed: state.seed,
    dataVersion: state.packaged.manifest.dataVersion,
    teamCount: state.snapshot.teams.length,
    playerCount: state.snapshot.players.length,
    gmAssignments: state.gmAssignments,
    gmCounts,
    shopSamples: shopSamples.map((sample) => ({
      label: sample.label,
      kind: sample.kind,
      teamId: sample.teamId,
      targetId: sample.targetId,
      targetSummary: sample.targetSummary,
      offers: sample.offers,
    })),
    cheeseStressTest: cheese.map((check) => ({
      id: check.id,
      name: check.name,
      blocked: check.blocked,
      salaryLegal: check.salaryLegal,
      partnerAccepted: check.partnerAccepted,
      verdict: check.verdict,
      violations: check.violations.map((violation) => ({
        code: violation.code,
        teamId: violation.teamId,
        message: violation.message,
      })),
      details: check.details,
      proposal: check.proposal,
    })),
    allCheeseBlocked,
  });

  const details = formatLabTradeLines(state, shopSamples, cheese);
  const failures = allCheeseBlocked
    ? []
    : ['one or more cheese stress tests were not blocked by the trade engine'];

  return makeReport(
    'lab trade',
    {
      seasonYear: state.seasonYear,
      seasonKey: state.seasonKey,
      seed: state.seed,
      teamCount: state.snapshot.teams.length,
      playerCount: state.snapshot.players.length,
    },
    {
      details,
      failures,
      payload,
      exitCode: failures.length === 0 ? 0 : 1,
    },
  );
}
