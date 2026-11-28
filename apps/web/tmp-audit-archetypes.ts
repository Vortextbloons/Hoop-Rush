import { readFileSync, writeFileSync } from 'node:fs';
import {
  buildPlayerProfile,
  buildPlayerProfileReferences,
  defaultSlotForPositions,
} from './src/lib/players/player-profile.ts';

interface Card {
  cardId: string;
  displayName: string;
  playerId: string;
  seasonKey: string;
  franchiseId: string;
  eraId: string;
  family: string;
  availability: string;
  rarity: string;
  positions: string[];
  heightInches: number;
  weightLbs: number;
  summarySource: { overallRating: number; offenseRating: number; defenseRating: number };
  detailedRatings: Record<string, number>;
  tendencies: Record<string, number>;
  anchors: Record<string, number>;
}

const data = JSON.parse(readFileSync('./static/data/collection/catalog.json', 'utf8')) as {
  cards: Card[];
};
const cards = data.cards.filter((card) => card.availability === 'active');
const samples = cards.map((card) => ({
  positions: card.positions,
  ratings: card.detailedRatings,
  tendencies: card.tendencies,
}));
const references = buildPlayerProfileReferences(samples as never);

interface Row {
  name: string;
  overall: number;
  positions: string;
  season: string;
  team: string;
  family: string;
  slot: string;
  archetype: string;
  strengths: string[];
  weaknesses: string[];
  usage: number;
  ratings: Record<string, number>;
  tendencies: Record<string, number>;
}

const rows: Row[] = cards.map((card) => {
  const slot = defaultSlotForPositions(card.positions, card.heightInches);
  const profile = buildPlayerProfile(
    {
      displayName: card.displayName,
      franchiseLabel: card.franchiseId,
      seasonKey: card.seasonKey,
      positions: card.positions,
      heightInches: card.heightInches,
      weightLbs: card.weightLbs,
      overall: card.summarySource.overallRating,
      offense: card.summarySource.offenseRating,
      defense: card.summarySource.defenseRating,
      ratings: card.detailedRatings as never,
      tendencies: card.tendencies as never,
      anchors: card.anchors as never,
      slot,
    },
    references.forSlot(slot),
  );
  return {
    name: card.displayName,
    overall: card.summarySource.overallRating,
    positions: card.positions.join('/'),
    season: card.seasonKey,
    team: card.franchiseId,
    family: card.family,
    slot,
    archetype: profile.archetype,
    strengths: profile.strengths.map((trait) => trait.label),
    weaknesses: profile.weaknesses.map((trait) => trait.label),
    usage: card.tendencies.usageRate,
    ratings: card.detailedRatings,
    tendencies: card.tendencies,
  };
});

function grouped(key: (row: Row) => string | readonly string[]): Record<string, Row[]> {
  const groups: Record<string, Row[]> = {};
  for (const row of rows) {
    const values = typeof key(row) === 'string' ? [key(row)] : key(row);
    for (const value of values) {
      (groups[value] ??= []).push(row);
    }
  }
  for (const value of Object.values(groups)) value.sort((a, b) => b.overall - a.overall);
  return groups;
}

const archetypes = grouped((row) => row.archetype);
const strengths = grouped((row) => row.strengths);
const weaknesses = grouped((row) => row.weaknesses);

const slim = (row: Row) => ({
  name: row.name,
  overall: row.overall,
  pos: row.positions,
  season: row.season,
  team: row.team,
  family: row.family,
  usage: Number(row.usage.toFixed(1)),
  strengths: row.strengths,
  weaknesses: row.weaknesses,
  ratings: {
    inside: row.ratings.insideScoring,
    three: row.ratings.threePoint,
    handle: row.ratings.ballHandling,
    pass: row.ratings.passing,
    perimD: row.ratings.perimeterDefense,
    intD: row.ratings.interiorDefense,
    steal: row.ratings.steal,
    block: row.ratings.block,
    str: row.ratings.strength,
    spd: row.ratings.speed,
    vert: row.ratings.vertical,
    orb: row.ratings.offensiveRebound,
    drb: row.ratings.defensiveRebound,
  },
  tendencies: {
    shot: row.tendencies.shotRate,
    pass: row.tendencies.passRate,
    three: row.tendencies.threePointRate,
    rim: row.tendencies.rimFrequency,
    post: row.tendencies.postUpRate,
    pnr: row.tendencies.pickAndRollBallHandlerRate,
    roll: row.tendencies.pickAndRollRollManRate,
    iso: row.tendencies.isolationRate,
    cut: row.tendencies.cutRate,
    ft: row.tendencies.freeThrowRate,
    tov: row.tendencies.turnoverRate,
  },
});

const report = {
  total: rows.length,
  archetypeCounts: Object.fromEntries(
    Object.entries(archetypes)
      .map(([name, list]) => [name, list.length])
      .sort((a, b) => b[1] - a[1]),
  ),
  archetypeTop: Object.fromEntries(
    Object.entries(archetypes)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, list]) => [name, list.slice(0, 12).map(slim)]),
  ),
  strengthCounts: Object.fromEntries(
    Object.entries(strengths)
      .map(([name, list]) => [name, list.length])
      .sort((a, b) => b[1] - a[1]),
  ),
  strengthTop: Object.fromEntries(
    Object.entries(strengths)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, list]) => [name, list.slice(0, 10).map(slim)]),
  ),
  weaknessCounts: Object.fromEntries(
    Object.entries(weaknesses)
      .map(([name, list]) => [name, list.length])
      .sort((a, b) => b[1] - a[1]),
  ),
  weaknessTop: Object.fromEntries(
    Object.entries(weaknesses)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, list]) => [name, list.slice(0, 10).map(slim)]),
  ),
};

writeFileSync('./tmp-archetype-audit.json', JSON.stringify(report, null, 2));
console.log('players', rows.length);
console.log('archetypes', report.archetypeCounts);
console.log('strengths', report.strengthCounts);
console.log('weaknesses', report.weaknessCounts);
