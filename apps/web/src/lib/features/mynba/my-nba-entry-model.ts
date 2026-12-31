import { franchiseAbbreviation, type MyNbaSetup } from '@hoop-rush/data-contracts';
import { scenarioMetaForId } from '../hot-seat/hot-seat-presentation.js';
import type { MyNbaKind, MyNbaSetupTeam, MyNbaStartingSeason } from './my-nba-types.js';

export interface VariantCardMeta {
  readonly blurb: string;
  readonly facts: readonly string[];
  readonly stageTitle: string;
}

export const VARIANT_CARDS: Record<MyNbaKind, VariantCardMeta> = {
  franchise: {
    blurb: 'Pick any season and any team. Build a dynasty on your own clock.',
    facts: ['Open-ended', 'Any team'],
    stageTitle: 'Build your franchise',
  },
  'hot-seat': {
    blurb: 'Four pressure-cooker eras. Survive the four-year clock or get fired trying.',
    facts: ['4-season clock', 'Owner reviews'],
    stageTitle: 'Take the hot seat',
  },
  historical: {
    blurb: 'Replay a real season, change the ending, and grade it against history.',
    facts: ['One season', 'Graded vs. reality'],
    stageTitle: 'Rewrite a season',
  },
  'fantasy-draft': {
    blurb: 'Draft twelve players from one season onto your team and run the year.',
    facts: ['12 picks', 'Ungraded season'],
    stageTitle: 'Draft your roster',
  },
};

export const STAGE_LABELS: Record<MyNbaKind, string> = {
  franchise: 'Franchise setup',
  'hot-seat': 'Hot Seat setup',
  historical: 'Historical setup',
  'fantasy-draft': 'Fantasy Draft setup',
};

export interface MyNbaVariantTeams {
  historical: MyNbaSetupTeam | null;
  'fantasy-draft': MyNbaSetupTeam | null;
}

export interface MyNbaFeaturedTeamSources {
  readonly franchise: MyNbaSetupTeam | null;
  readonly hotSeat: MyNbaSetupTeam | null;
  readonly variantTeams: MyNbaVariantTeams;
}

export interface MyNbaSeasonSelection {
  readonly seasonKey: string;
  readonly userTeamId: string;
}

export function injuryFrequencyFromPreset(preset: string): number | undefined {
  return preset === '' ? undefined : Number(preset);
}

export type MyNbaPickerTeam = MyNbaStartingSeason['teams'][number];

export function teamsForSeason(
  seasons: readonly MyNbaStartingSeason[],
  seasonKey: string,
): readonly MyNbaPickerTeam[] {
  return seasons.find((season) => season.seasonKey === seasonKey)?.teams ?? [];
}

export function selectedTeamFor(
  teams: readonly MyNbaPickerTeam[],
  userTeamId: string,
): MyNbaPickerTeam | null {
  return teams.find((team) => team.teamId === userTeamId) ?? null;
}

export function canStartFranchiseRun(
  seasonKey: string,
  userTeamId: string,
  busy: boolean,
): boolean {
  return seasonKey.length > 0 && userTeamId.length > 0 && !busy;
}

export function filterMyNbaTeams(
  teams: readonly MyNbaPickerTeam[],
  teamQuery: string,
): readonly MyNbaPickerTeam[] {
  const query = teamQuery.trim().toLowerCase();
  if (query.length === 0) return teams;
  return teams.filter((team) => {
    const abbreviation = franchiseAbbreviation(team.teamId).toLowerCase();
    return team.name.toLowerCase().includes(query) || abbreviation.includes(query);
  });
}

export function slotCountsByKind(
  slots: readonly { readonly kind: MyNbaKind }[],
): Record<MyNbaKind, number> {
  const counts: Record<MyNbaKind, number> = {
    franchise: 0,
    'hot-seat': 0,
    historical: 0,
    'fantasy-draft': 0,
  };
  for (const slot of slots) counts[slot.kind] += 1;
  return counts;
}

export function franchiseFeaturedTeamFor(
  selectedTeam: MyNbaPickerTeam | null,
  seasonKey: string,
): MyNbaSetupTeam | null {
  return selectedTeam !== null && seasonKey.length > 0
    ? { teamId: selectedTeam.teamId, name: selectedTeam.name, seasonKey }
    : null;
}

export function hotSeatFeaturedTeamFor(
  scenarioId: string | null | undefined,
): MyNbaSetupTeam | null {
  const meta = scenarioMetaForId(scenarioId);
  return meta === null
    ? null
    : { teamId: meta.teamId, name: meta.teamName, seasonKey: meta.seasonKey };
}

export function featuredTeamFor(
  variant: MyNbaKind,
  sources: MyNbaFeaturedTeamSources,
): MyNbaSetupTeam | null {
  switch (variant) {
    case 'franchise':
      return sources.franchise;
    case 'hot-seat':
      return sources.hotSeat;
    case 'historical':
      return sources.variantTeams.historical;
    case 'fantasy-draft':
      return sources.variantTeams['fantasy-draft'];
  }
}

export function featuredDetailFor(
  variant: MyNbaKind,
  selectedScenarioId: string | null | undefined,
): string {
  switch (variant) {
    case 'franchise':
      return 'Ungraded · Your clock';
    case 'hot-seat':
      return scenarioMetaForId(selectedScenarioId)?.subtitle ?? '4-season clock';
    case 'historical':
      return 'One-season challenge';
    case 'fantasy-draft':
      return 'Draft your twelve · Ungraded';
  }
}

export function previewSaveNameFor(
  selectedTeamName: string | undefined,
  seasonKey: string,
  saveName: string,
): string {
  if (selectedTeamName === undefined || seasonKey.length === 0) return '';
  const entered = saveName.trim().replace(/\s+/g, ' ').slice(0, 48);
  return entered.length > 0 ? entered : `${selectedTeamName} ${seasonKey}`;
}

export function hasCustomSaveNameInput(saveName: string): boolean {
  return saveName.trim().length > 0;
}

export function teamNameHintForSetup(
  setup: MyNbaSetup,
  variantTeams: MyNbaVariantTeams,
): string | undefined {
  return setup.kind === 'historical'
    ? variantTeams.historical?.name
    : setup.kind === 'fantasy-draft'
      ? variantTeams['fantasy-draft']?.name
      : undefined;
}

export function withInjuryFrequencyForSetup(
  rawSetup: unknown,
  injuryFrequency: number | undefined,
): unknown {
  return injuryFrequency === undefined || typeof rawSetup !== 'object' || rawSetup === null
    ? rawSetup
    : { ...(rawSetup as Record<string, unknown>), injuryFrequency };
}

export function defaultSeasonSelectionFor(
  seasons: readonly MyNbaStartingSeason[],
): MyNbaSeasonSelection {
  return {
    seasonKey: seasons[0]?.seasonKey ?? '',
    userTeamId: seasons[0]?.teams[0]?.teamId ?? '',
  };
}

export function firstTeamIdForSeason(
  seasons: readonly MyNbaStartingSeason[],
  seasonKey: string,
): string {
  return seasons.find((season) => season.seasonKey === seasonKey)?.teams[0]?.teamId ?? '';
}

export function sameMyNbaSetupTeam(
  current: MyNbaSetupTeam | null,
  next: MyNbaSetupTeam | null,
): boolean {
  return (
    current?.teamId === next?.teamId &&
    current?.name === next?.name &&
    current?.seasonKey === next?.seasonKey
  );
}
