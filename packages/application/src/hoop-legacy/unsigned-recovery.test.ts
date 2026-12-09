import { expect, test } from 'bun:test';
import {
  HOOP_LEGACY_CAREER_RULES_VERSION,
  REQUIRED_RATING_KEYS,
  eraSimulationProfileSchema,
  hoopLegacyUniverseSchema,
  idSchema,
  parseModernRoster,
  playerVersionIdSchema,
  seedSchema,
  type EraSimulationProfile,
  type HoopLegacyCareer,
  type HoopLegacyDevelopmentCaps,
  type HoopLegacyPlayerState,
  type HoopLegacyRiseRatingKeyFacts,
  type HoopLegacyUniverse,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { evaluateHoopLegacyUnsignedTryout, hoopLegacyPersonId } from '@hoop-rush/engine';
import {
  advanceHoopLegacyOffseason,
  advanceHoopLegacyPlayoffs,
  advanceHoopLegacySeason,
  attemptHoopLegacyUnsignedRecovery,
  createHoopLegacyUniverse,
  hoopLegacyPinnedPlayerVersionId,
  openHoopLegacySeason,
  openHoopLegacyUnsignedRecovery,
  signHoopLegacyFreeAgent,
  toHoopLegacySimulationPlayer,
} from './index.ts';
import { MemoryHoopLegacySeasonRepository, createSeasonSimulators } from './season-test-support.ts';

const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';
const STARTED_AT = '2026-11-28T13:00:00.000Z';
const COMMITTED_AT = '2026-11-28T14:00:00.000Z';

async function loadPackagedRoster(): Promise<ModernRoster> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/modern-roster.json', import.meta.url),
  );
  return parseModernRoster(await file.json());
}

async function loadPackagedProfile(): Promise<EraSimulationProfile> {
  const file = Bun.file(
    new URL('../../../../apps/web/static/data/era-sim/2020s.json', import.meta.url),
  );
  return eraSimulationProfileSchema.parse(await file.json());
}

function capsAt(base: number): HoopLegacyDevelopmentCaps {
  return Object.fromEntries(REQUIRED_RATING_KEYS.map((key) => [key, base])) as never;
}

/** Explicit valid fixture: a veteran cut to free agency on a canonical league. */
async function unsignedCareerUniverse(
  universeId: string,
  repository: MemoryHoopLegacySeasonRepository,
): Promise<{ readonly universe: HoopLegacyUniverse; readonly player: HoopLegacyPlayerState }> {
  const [roster, profile] = await Promise.all([loadPackagedRoster(), loadPackagedProfile()]);
  await createHoopLegacyUniverse(
    { universeId, universeKind: 'standard', seed: SEED, roster, profile, createdAtIso: CREATED_AT },
    { repository },
  );
  const created = repository.universe;
  if (created === null) throw new Error('missing created universe');
  const teams = created.pinnedRoster.franchises.map((franchise) => ({
    franchiseId: franchise.franchiseId,
    roster: franchise.players.map((player) => {
      const simulation = toHoopLegacySimulationPlayer(
        player,
        hoopLegacyPinnedPlayerVersionId(created, franchise.franchiseId, player.playerId),
      );
      return {
        player: simulation,
        personId: hoopLegacyPersonId(created.seed, player.playerId),
        age: player.age,
        contract: { yearsRemaining: 3, annualSalary: 2_000_000 },
        potentialOverall: null,
        availability: { playerId: player.playerId, available: true },
        development: { bankedPoints: 0, plan: null },
      };
    }),
  }));
  const controlledTeam = teams[0];
  if (controlledTeam === undefined) throw new Error('missing controlled team');
  const controlled = controlledTeam.roster[0];
  if (controlled === undefined) throw new Error('missing controlled player');
  controlledTeam.roster = controlledTeam.roster.filter(
    (candidate) => candidate.player.playerId !== controlled.player.playerId,
  );
  const player: HoopLegacyPlayerState = {
    ...controlled,
    contract: { yearsRemaining: 0, annualSalary: controlled.contract.annualSalary },
    developmentCaps: capsAt(92),
  };
  if (player.player.playerVersionId === undefined) throw new Error('missing player version');
  const career: HoopLegacyCareer = {
    careerId: idSchema.parse(`hl-career-${universeId}`),
    controlledPlayerId: player.player.playerId,
    controlledPersonId: player.personId,
    controlledPlayerVersionId: playerVersionIdSchema.parse(player.player.playerVersionId),
    draftId: idSchema.parse(`hl-draft-${universeId}`),
    status: 'free-agent',
    placement: null,
    role: null,
    pendingOffers: [],
    rulesVersion: HOOP_LEGACY_CAREER_RULES_VERSION,
    startedAtIso: STARTED_AT,
  };
  const universe = hoopLegacyUniverseSchema.parse({
    ...created,
    revision: created.revision + 1,
    league: { version: 2, teams, freeAgents: [player] },
  });
  // The parsed universe above drops the career unless it is carried explicitly.
  const withCareer = hoopLegacyUniverseSchema.parse({ ...universe, career });
  repository.universe = withCareer;
  return { universe: withCareer, player };
}

type RecoverySnapshot = NonNullable<Awaited<ReturnType<typeof openHoopLegacyUnsignedRecovery>>>;

function findTryout(
  snapshot: RecoverySnapshot,
  want: 'declined' | 'offer',
): { readonly franchiseId: string; readonly focusRating: HoopLegacyRiseRatingKeyFacts } | null {
  const universe = snapshot.universe;
  const league = universe.league;
  if (league?.version !== 2 || snapshot.career === null) return null;
  const state = league.freeAgents.find(
    (candidate) => candidate.player.playerId === snapshot.career?.controlledPlayerId,
  );
  if (state === undefined) return null;
  let best: {
    readonly franchiseId: string;
    readonly focusRating: HoopLegacyRiseRatingKeyFacts;
    readonly evidenceScore: number;
  } | null = null;
  for (const opening of snapshot.openings) {
    const team = league.teams.find((candidate) => candidate.franchiseId === opening.franchiseId);
    if (team === undefined) continue;
    for (const focusRating of REQUIRED_RATING_KEYS) {
      const result = evaluateHoopLegacyUnsignedTryout({
        seed: universe.seed,
        seasonKey: universe.seasonKey,
        player: {
          player: state.player,
          age: state.age,
          ...(state.developmentCaps === undefined
            ? {}
            : { developmentCaps: state.developmentCaps }),
        },
        team: {
          franchiseId: team.franchiseId,
          roster: team.roster.map((candidate) => ({
            player: candidate.player,
            age: candidate.age,
          })),
        },
        focusRating,
      });
      if (result.outcome !== want) continue;
      if (best === null || result.evidenceScore > best.evidenceScore) {
        best = {
          franchiseId: team.franchiseId,
          focusRating: focusRating as never,
          evidenceScore: result.evidenceScore,
        };
      }
    }
  }
  return best;
}

test('unsigned veteran earns a real offer through tryouts, survives a season outside, and signs once', async () => {
  const universeId = 'legacy-unsigned-recovery';
  const repository = new MemoryHoopLegacySeasonRepository();
  const { player } = await unsignedCareerUniverse(universeId, repository);
  const dependencies = { repository, ...createSeasonSimulators() };

  const opened = await openHoopLegacyUnsignedRecovery({ universeId }, { repository });
  if (opened === null || opened.player === null) throw new Error('expected unsigned recovery');
  expect(opened.canAttempt).toBe(true);
  expect(opened.openings.length).toBeGreaterThan(0);

  // A rejected opportunity: the weakest honest evidence still banks its work.
  const declinePick = findTryout(opened, 'declined');
  if (declinePick === null) throw new Error('expected a declinable tryout in this fixture');
  const ratingBefore = player.player.ratings[declinePick.focusRating];
  const declined = await attemptHoopLegacyUnsignedRecovery(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'recovery-decline-1',
      franchiseId: declinePick.franchiseId,
      focusRating: declinePick.focusRating,
      committedAtIso: COMMITTED_AT,
    },
    { repository },
  );
  expect(declined.kind).toBe('committed');
  if (declined.kind !== 'committed') throw new Error('expected a committed decline');
  expect(declined.receipt.outcome).toBe('declined');
  expect(declined.receipt.offerId).toBeNull();
  expect(declined.receipt.ratingBefore).toBe(ratingBefore);
  expect(declined.receipt.ratingAfter).toBe(Math.min(92, ratingBefore + 1));
  expect(String(declined.lastAttempt?.franchiseId)).toBe(declinePick.franchiseId);
  expect(declined.offers.some((offer) => offer.franchiseId === declinePick.franchiseId)).toBe(
    false,
  );
  expect(declined.career?.status).toBe('free-agent');

  // Retry is replayed without duplicate facts, gains, or revision movement.
  const replay = await attemptHoopLegacyUnsignedRecovery(
    {
      universeId,
      expectedRevision: opened.universe.revision,
      commandId: 'recovery-decline-1',
      franchiseId: declinePick.franchiseId,
      focusRating: declinePick.focusRating,
      committedAtIso: COMMITTED_AT,
    },
    { repository },
  );
  expect(replay.kind).toBe('replayed');
  if (replay.kind !== 'replayed') throw new Error('expected a replayed tryout');
  expect(replay.universe.revision).toBe(declined.universe.revision);
  expect(replay.attempts).toHaveLength(1);

  // Reopen proves the saved attempt and the banked point survive independently.
  const reopened = await openHoopLegacyUnsignedRecovery({ universeId }, { repository });
  expect(reopened?.attempts).toHaveLength(1);
  const leagueAfterDecline = reopened?.universe.league;
  if (leagueAfterDecline?.version !== 2) throw new Error('missing canonical league');
  const savedPlayer = leagueAfterDecline.freeAgents.find(
    (candidate) => candidate.player.playerId === player.player.playerId,
  );
  expect(savedPlayer?.player.ratings[declinePick.focusRating]).toBe(Math.min(92, ratingBefore + 1));
  expect(savedPlayer?.developmentCaps).toEqual(player.developmentCaps);
  expect(savedPlayer?.personId).toBe(player.personId);

  // The NBA calendar runs a full season without the unsigned athlete.
  const playLeagueOnlySeason = async (tag: string) => {
    let season = await openHoopLegacySeason({ universeId }, dependencies);
    if (season === null) throw new Error('missing season');
    for (let batch = 0; batch < 60 && season.stage === 'regular-season'; batch += 1) {
      const outcome = await advanceHoopLegacySeason(
        {
          universeId,
          expectedRevision: season.universe.revision,
          expectedFixtureIndex: season.universe.nextFixtureIndex,
          commandId: `${tag}-regular-${String(batch)}`,
          maxFixtures: 64,
          committedAtIso: COMMITTED_AT,
        },
        dependencies,
      );
      if (outcome.kind === 'stale') throw new Error('unexpected stale regular batch');
      season = outcome;
    }
    for (let batch = 0; batch < 40 && season.stage === 'postseason'; batch += 1) {
      const outcome = await advanceHoopLegacyPlayoffs(
        {
          universeId,
          expectedRevision: season.universe.revision,
          expectedPlayoffGames: season.checkpoint.playoffGamesPlayed,
          commandId: `${tag}-playoff-${String(batch)}`,
          maxGames: 30,
          committedAtIso: COMMITTED_AT,
        },
        dependencies,
      );
      if (outcome.kind === 'stale') throw new Error('unexpected stale playoff batch');
      season = outcome;
      if (outcome.kind === 'season-complete') break;
    }
    expect(season.stage).toBe('complete');
    const offseason = await advanceHoopLegacyOffseason(
      {
        universeId,
        expectedRevision: season.universe.revision,
        expectedSeasonKey: season.universe.seasonKey,
        commandId: `${tag}-offseason`,
        committedAtIso: COMMITTED_AT,
        career: null,
        trades: [],
        waivers: [],
      },
      dependencies,
    );
    expect(offseason.kind).toBe('committed');
    if (offseason.kind !== 'committed') throw new Error('expected a committed offseason');
    return offseason;
  };

  const firstRollover = await playLeagueOnlySeason('recovery-season-1');
  expect(firstRollover.career?.status).toBe('free-agent');
  const afterSeasonOne = await openHoopLegacyUnsignedRecovery({ universeId }, { repository });
  if (afterSeasonOne === null || afterSeasonOne.player === null) {
    throw new Error('expected the unsigned athlete after rollover');
  }
  expect(afterSeasonOne.player.age).toBe(player.age + 1);
  expect(afterSeasonOne.attempts).toHaveLength(1);
  expect(afterSeasonOne.attemptsThisSeason).toBe(0);
  expect(afterSeasonOne.offers.length).toBeGreaterThan(0);
  const leagueAfterSeason = afterSeasonOne.universe.league;
  if (leagueAfterSeason?.version !== 2) throw new Error('missing canonical league');
  const agedPlayer = leagueAfterSeason.freeAgents.find(
    (candidate) => candidate.player.playerId === player.player.playerId,
  );
  expect(agedPlayer?.personId).toBe(player.personId);
  expect(agedPlayer?.player.playerVersionId).toBe(player.player.playerVersionId);
  expect(agedPlayer?.developmentCaps).toEqual(player.developmentCaps);
  expect(agedPlayer?.player.ratings[declinePick.focusRating]).toBe(Math.min(92, ratingBefore + 1));

  // Work the openings until one club makes a real offer, rolling seasons if needed.
  let signedOffer: NonNullable<(typeof afterSeasonOne.offers)[number]> | null = null;
  let snapshot: RecoverySnapshot = afterSeasonOne;
  for (let season = 1; season <= 3 && signedOffer === null; season += 1) {
    for (let attempt = 0; attempt < 3 && signedOffer === null; attempt += 1) {
      const pick = findTryout(snapshot, 'offer') ?? findTryout(snapshot, 'declined');
      if (pick === null) throw new Error('expected an available tryout opening');
      const outcome = await attemptHoopLegacyUnsignedRecovery(
        {
          universeId,
          expectedRevision: snapshot.universe.revision,
          commandId: `recovery-earn-s${String(season)}-a${String(attempt)}`,
          franchiseId: pick.franchiseId,
          focusRating: pick.focusRating,
          committedAtIso: COMMITTED_AT,
        },
        { repository },
      );
      expect(outcome.kind).toBe('committed');
      if (outcome.kind !== 'committed') throw new Error('expected a committed tryout');
      snapshot = outcome;
      if (outcome.receipt.outcome === 'offer') {
        const offer = outcome.offers.find(
          (candidate) => candidate.offerId === outcome.receipt.offerId,
        );
        if (offer === undefined) throw new Error('earned offer missing from saved market');
        signedOffer = offer;
      }
    }
    if (signedOffer === null) {
      await playLeagueOnlySeason(`recovery-season-${String(season + 1)}`);
      const next = await openHoopLegacyUnsignedRecovery({ universeId }, { repository });
      if (next === null) throw new Error('expected recovery after another season');
      snapshot = next;
    }
  }
  if (signedOffer === null) throw new Error('expected an earned offer within three seasons');
  const earnedOffer = signedOffer;

  // The earned offer signs through the normal veteran path, exactly once.
  const signed = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: snapshot.universe.revision,
      commandId: 'recovery-signing',
      offer: earnedOffer,
      signedAtIso: COMMITTED_AT,
    },
    { repository },
  );
  expect(signed.kind).toBe('committed');
  if (signed.kind !== 'committed') throw new Error('expected a committed signing');
  expect(signed.career?.status).toBe('active');
  expect(signed.career?.placement).toEqual({
    kind: 'free-agent',
    franchiseId: earnedOffer.franchiseId,
  });
  expect(signed.career?.controlledPlayerId).toBe(player.player.playerId);
  expect(signed.career?.controlledPersonId).toBe(player.personId);
  const signedLeague = signed.universe.league;
  if (signedLeague?.version !== 2) throw new Error('missing canonical league');
  const signedTeam = signedLeague.teams.find(
    (candidate) => candidate.franchiseId === earnedOffer.franchiseId,
  );
  const signedPlayer = signedTeam?.roster.find(
    (candidate) => candidate.player.playerId === player.player.playerId,
  );
  expect(signedPlayer?.developmentCaps).toEqual(player.developmentCaps);
  expect(signedPlayer?.contract).toEqual({
    yearsRemaining: earnedOffer.yearsRemaining,
    annualSalary: earnedOffer.annualSalary,
  });

  const signingReplay = await signHoopLegacyFreeAgent(
    {
      universeId,
      expectedRevision: snapshot.universe.revision,
      commandId: 'recovery-signing',
      offer: earnedOffer,
      signedAtIso: COMMITTED_AT,
    },
    { repository },
  );
  expect(signingReplay.kind).toBe('replayed');
  expect(repository.universe?.revision).toBe(signed.universe.revision);
});
