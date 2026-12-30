import {
  playerVersionId,
  type FranchiseId,
  type HotSeatPlayer,
  type PlayerId,
  type Position,
  type SeasonKey,
  type Seed,
} from '@hoop-rush/data-contracts';
import { offseasonCapRulesFor } from '../../offseason/index.ts';
import { createRng } from '../../sim/rng.ts';
import { createSyntheticHotSeatPlayer, syntheticNameForSeed } from './player-factory.ts';
import {
  COLLEGE_PROGRAMS,
  OVERSEAS_CLUBS,
  PREP_PROGRAMS,
} from '../../prospect-gen/backgrounds.ts';
import {
  hotSeatProgressionCareerSeed,
  hotSeatReplacementNameSeed,
  hotSeatReplacementSeed,
} from './seeds.ts';

const REPLACEMENT_POSITIONS: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function adjacentPosition(primary: Position): Position {
  return primary === 'PG'
    ? 'SG'
    : primary === 'SG'
      ? 'PG'
      : primary === 'SF'
        ? 'PF'
        : primary === 'PF'
          ? 'SF'
          : 'PF';
}

/**
 * Shared deterministic bench-depth ("replacement") player factory for
 * historical-scenario roster padding and next-season roster refills.
 *
 * Continuity guarantees for existing saves and callers:
 * - The caller supplies the playerId, so each surface keeps its established
 *   ID scheme (`hs-depth-…` for scenarios, `hs-rep-…` for next-season).
 * - Position, age, and overall target are drawn from
 *   hotSeatReplacementSeed in the original order (primary, age, overall),
 *   with the same ranges and the same one-year veteran-minimum contract.
 * - The salary is the dynamic veteran minimum from
 *   offseasonCapRulesFor(capSeasonYear ?? seasonYear,
 *   baseSeasonYear ?? seasonYear): callers pass the run's opening season
 *   as baseSeasonYear so later seasons grow with the cap, while an
 *   omitted base keeps the opening-season salary exactly as before.
 *   Salary selection consumes no RNG draws, so seeded draws are unchanged.
 * - The display name comes from a separate seed stream
 *   (hotSeatReplacementNameSeed) over the shared synthetic name pools, so
 *   adding plausible names — and probing past names already taken across
 *   the league — never shifts the seeded player draws above.
 * - Historical players are untouched: this factory only creates new
 *   synthetic depth players with no draft year.
 */
export function createHotSeatReplacementPlayer(input: {
  readonly runSeed: Seed;
  readonly seasonYear: number;
  readonly seasonKey: SeasonKey;
  readonly teamId: FranchiseId;
  readonly index: number;
  readonly playerId: PlayerId;
  readonly takenNames?: ReadonlySet<string>;
  /** Run opening season the cap grows from; defaults to seasonYear (opening salary). */
  readonly baseSeasonYear?: number;
  /**
   * Season whose cap rules price the contract. Defaults to seasonYear;
   * next-season refills pass the signed season here while keeping
   * seasonYear (and therefore the seeded draws) untouched.
   */
  readonly capSeasonYear?: number;
}): HotSeatPlayer {
  const seed = hotSeatReplacementSeed(input.runSeed, input.seasonYear, input.teamId, input.index);
  const rng = createRng(seed);
  const primary = REPLACEMENT_POSITIONS[rng.nextInt(0, REPLACEMENT_POSITIONS.length - 1)] ?? 'SF';
  const age = 24 + rng.nextInt(0, 6);
  const overall = 64 + rng.nextInt(0, 8);
  // Veteran origin label (drawn after the established draws above so the
  // seeded position/age/overall sequence is unchanged). Depth players get
  // a full identity — archetype, traits, combine, work ethic — instead of
  // the bare synthetic profile non-draft players used to carry.
  const originRoll = rng.next();
  const originDetail =
    originRoll < 0.45
      ? `Veteran · College · ${rng.pick(COLLEGE_PROGRAMS)}`
      : originRoll < 0.75
        ? `Veteran · International · ${rng.pick(OVERSEAS_CLUBS)}`
        : originRoll < 0.9
          ? 'Veteran · G League'
          : `Veteran · Prep Academy · ${rng.pick(PREP_PROGRAMS)}`;
  const displayName = syntheticNameForSeed({
    seed: hotSeatReplacementNameSeed(input.runSeed, input.seasonYear, input.teamId, input.index),
    takenNames: input.takenNames,
  });
  return createSyntheticHotSeatPlayer({
    playerId: input.playerId,
    playerVersionId: playerVersionId(input.playerId, input.teamId, 'hot-seat', input.seasonKey),
    displayName,
    teamId: input.teamId,
    age,
    primaryPosition: primary,
    playablePositions: [primary, adjacentPosition(primary)],
    overall,
    seed,
    trajectorySeed: hotSeatProgressionCareerSeed(input.runSeed, input.playerId),
    contract: {
      salaryDollars: offseasonCapRulesFor(
        input.capSeasonYear ?? input.seasonYear,
        input.baseSeasonYear ?? input.seasonYear,
      ).veteranMinimumDollars,
      yearsRemaining: 1,
      optionType: 'none',
      rookieScale: false,
      birdRights: false,
      contractType: 'veteran-minimum',
      signedSeasonKey: input.seasonKey,
    },
    isRookie: false,
    draftYear: null,
    originDetail,
  });
}
