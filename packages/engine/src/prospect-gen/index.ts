export { progressionTrajectoryForArc, toDraftProspect, toScoutedProspect } from './adapters.ts';
export {
  BASE_REGION_WEIGHTS,
  BLOODLINE_TRAITS,
  CLASS_THEME_DEFINITIONS,
  COLLEGE_PROGRAMS,
  HIDDEN_ARCS,
  MOCK_BLOODLINE_ARCHIVE,
  ORIGIN_PATH_DEFINITIONS,
  OVERSEAS_CLUBS,
  PREP_PROGRAMS,
  PRIMARY_SKILL_PHRASES,
  ROLLABLE_ORIGIN_PATHS,
  SMALL_SCHOOLS,
  bloodlineTraitFor,
  chooseClassTheme,
  chooseHiddenArc,
  chooseMotivation,
  chooseOriginPath,
  choosePosition,
  chooseRegion,
  relationLabel,
  type BloodlineTraitDefinition,
  type ClassThemeDefinition,
  type OriginPathDefinition,
} from './backgrounds.ts';
export {
  classThemeLabel,
  generateProspectDraftClass,
  type GenerateProspectDraftClassInput,
  type GenerateProspectDraftClassResult,
} from './class-generator.ts';
export {
  prospectDynastyDigest,
  simulateProspectDynasty,
  spotlightForClass,
  type ClassSpotlight,
  type ProspectDynastyAudit,
  type SimulateProspectDynastyInput,
  type SimulateProspectDynastyResult,
  type WeirdBuildEntry,
} from './dynasty.ts';
export { MOCK_PORTRAIT_DECK_ID, MOCK_STANDARD_PORTRAIT_COUNTS, createMockPortraitDeckManifest } from './mock-deck.ts';
export {
  MONIKER_BIG_TEMPLATES,
  MONIKER_NOUNS,
  MONIKER_PLACE_SUFFIX_TEMPLATES,
  REAL_LEGEND_NAMES,
  REGION_NAME_POOLS,
  type RegionCity,
  type RegionNamePool,
} from './name-pools.ts';
export {
  generateHypeNickname,
  generateProspectName,
  heritageForName,
  isRealLegendName,
  normalizeNameKey,
  regionNamePool,
  type GeneratedProspectName,
  type GenerateNameInput,
  type HypeNicknameInput,
} from './names.ts';
export {
  REGION_BUCKET_FALLBACK_ORDER,
  countPortraitDeckTags,
  createPortraitDeckState,
  dealClassPortraits,
  lotteryPickCountFor,
  retirePortraitDealsBeforeYear,
  rollPortraitRecipe,
  type DealClassPortraitsInput,
  type DealClassPortraitsResult,
  type PortraitDealCandidate,
  type PortraitDealRecord,
  type PortraitDeckState,
  type PortraitFallbackEvent,
} from './portrait-deck.ts';
export {
  DEFAULT_PORTRAIT_BLUEPRINT_HEADROOM_PCT,
  buildPortraitGenerationBlueprint,
  fillPortraitPromptTemplate,
  type BuildPortraitGenerationBlueprintInput,
} from './portrait-blueprint.ts';
export { draftSkillsOf, generateProspectCore, retireAgeForArc, type GenerateProspectCoreInput, type ProspectCore } from './profiles.ts';
export {
  ageLookForAge,
  buildTagFor,
  clamp,
  eraFilterForYear,
  formatHeight,
  positionLabel,
  round2,
  roundTo,
  seededRngSeed,
} from './util.ts';
