import { franchiseAbbreviation, type UniverseDestinyMode, type UniverseSetup } from '@hoop-rush/data-contracts';
import { scenarioMetaForId } from '../universe-presentation.js';
import type { UniverseKind, UniverseSetupTeam, UniverseStartingSeason } from './universe-types.js';

export interface VariantCardMeta {
  readonly blurb: string;
  readonly facts: readonly string[];
  readonly stageTitle: string;
}

export const VARIANT_CARDS: Record<UniverseKind, VariantCardMeta> = {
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
  'fantasy-draft': {
    blurb: 'Draft twelve players from one season onto your team and run the year.',
    facts: ['12 picks', 'Ungraded season'],
    stageTitle: 'Draft your roster',
  },
};

export const STAGE_LABELS: Record<UniverseKind, string> = {
  franchise: 'Franchise setup',
  'hot-seat': 'Hot Seat setup',
  'fantasy-draft': 'Fantasy Draft setup',
};

export interface UniverseVariantTeams {
  'fantasy-draft': UniverseSetupTeam | null;
}

export interface UniverseFeaturedTeamSources {
  readonly franchise: UniverseSetupTeam | null;
  readonly universe: UniverseSetupTeam | null;
  readonly variantTeams: UniverseVariantTeams;
}

export interface UniverseSeasonSelection {
  readonly seasonKey: string;
  readonly userTeamId: string;
}

export function injuryFrequencyFromPreset(preset: string): number | undefined {
  return preset === '' ? undefined : Number(preset);
}

export type UniversePickerTeam = UniverseStartingSeason['teams'][number];

export function teamsForSeason(seasons: readonly UniverseStartingSeason[], seasonKey: string): readonly UniversePickerTeam[] {
  return seasons.find((season) => season.seasonKey === seasonKey)?.teams ?? [];
}

export function selectedTeamFor(teams: readonly UniversePickerTeam[], userTeamId: string): UniversePickerTeam | null {
  return teams.find((team) => team.teamId === userTeamId) ?? null;
}

export function canStartFranchiseRun(seasonKey: string, userTeamId: string, busy: boolean): boolean {
  return seasonKey.length > 0 && userTeamId.length > 0 && !busy;
}

export function filterUniverseTeams(teams: readonly UniversePickerTeam[], teamQuery: string): readonly UniversePickerTeam[] {
  const query = teamQuery.trim().toLowerCase();
  if (query.length === 0) return teams;
  return teams.filter((team) => {
    const abbreviation = franchiseAbbreviation(team.teamId).toLowerCase();
    return team.name.toLowerCase().includes(query) || abbreviation.includes(query);
  });
}

export function slotCountsByKind(slots: readonly { readonly kind: UniverseKind }[]): Record<UniverseKind, number> {
  const counts: Record<UniverseKind, number> = { franchise: 0, 'hot-seat': 0, 'fantasy-draft': 0 };
  for (const slot of slots) counts[slot.kind] += 1;
  return counts;
}

export function franchiseFeaturedTeamFor(selectedTeam: UniversePickerTeam | null, seasonKey: string): UniverseSetupTeam | null {
  return selectedTeam !== null && seasonKey.length > 0 ? { teamId: selectedTeam.teamId, name: selectedTeam.name, seasonKey } : null;
}

export function universeFeaturedTeamFor(scenarioId: string | null | undefined): UniverseSetupTeam | null {
  const meta = scenarioMetaForId(scenarioId);
  return meta === null ? null : { teamId: meta.teamId, name: meta.teamName, seasonKey: meta.seasonKey };
}

export function featuredTeamFor(variant: UniverseKind, sources: UniverseFeaturedTeamSources): UniverseSetupTeam | null {
  switch (variant) {
    case 'franchise':
      return sources.franchise;
    case 'hot-seat':
      return sources.universe;
    case 'fantasy-draft':
      return sources.variantTeams['fantasy-draft'];
  }
}

export function featuredDetailFor(variant: UniverseKind, selectedScenarioId: string | null | undefined): string {
  switch (variant) {
    case 'franchise':
      return 'Ungraded · Your clock';
    case 'hot-seat':
      return scenarioMetaForId(selectedScenarioId)?.subtitle ?? '4-season clock';
    case 'fantasy-draft':
      return 'Draft your twelve · Ungraded';
  }
}

export function previewSaveNameFor(selectedTeamName: string | undefined, seasonKey: string, saveName: string): string {
  if (selectedTeamName === undefined || seasonKey.length === 0) return '';
  const entered = saveName.trim().replace(/\s+/g, ' ').slice(0, 48);
  return entered.length > 0 ? entered : `${selectedTeamName} ${seasonKey}`;
}

export function hasCustomSaveNameInput(saveName: string): boolean {
  return saveName.trim().length > 0;
}

export function teamNameHintForSetup(setup: UniverseSetup, variantTeams: UniverseVariantTeams): string | undefined {
  return setup.kind === 'fantasy-draft' ? variantTeams['fantasy-draft']?.name : undefined;
}

export function withInjuryFrequencyForSetup(rawSetup: unknown, injuryFrequency: number | undefined): unknown {
  return injuryFrequency === undefined || typeof rawSetup !== 'object' || rawSetup === null
    ? rawSetup
    : { ...(rawSetup as Record<string, unknown>), injuryFrequency };
}

export function withDestinyForSetup(rawSetup: unknown, destiny: UniverseDestinyMode | undefined): unknown {
  return destiny === undefined || typeof rawSetup !== 'object' || rawSetup === null
    ? rawSetup
    : { ...(rawSetup as Record<string, unknown>), destiny };
}

export function defaultSeasonSelectionFor(seasons: readonly UniverseStartingSeason[]): UniverseSeasonSelection {
  return { seasonKey: seasons[0]?.seasonKey ?? '', userTeamId: seasons[0]?.teams[0]?.teamId ?? '' };
}

export function firstTeamIdForSeason(seasons: readonly UniverseStartingSeason[], seasonKey: string): string {
  return seasons.find((season) => season.seasonKey === seasonKey)?.teams[0]?.teamId ?? '';
}

export function sameUniverseSetupTeam(current: UniverseSetupTeam | null, next: UniverseSetupTeam | null): boolean {
  return current?.teamId === next?.teamId && current?.name === next?.name && current?.seasonKey === next?.seasonKey;
}
