/**
 * Presentation contract for Hoop Legacy universe setup.
 *
 * The route supplies the published era choices, roster-validated team marks,
 * and representative player art. This view only renders those values and
 * raises the chosen era back to the caller.
 */
import type {
  HoopLegacyOriginStoryId,
  HoopRushManifest,
  PeakPlayerSeason,
} from '@hoop-rush/data-contracts';

export type HoopLegacySetupAction = () => void | Promise<void>;

export type HoopLegacyCareerModeId = 'rise' | 'lab' | 'origin-stories';

export interface HoopLegacyCareerModeView {
  readonly id: HoopLegacyCareerModeId;
  readonly label: string;
  /** One line naming the path and who it is for. */
  readonly description: string;
  /** The universe classification this path creates. */
  readonly classificationLabel: string;
  /** Plain-language rules summary, for example the budget policy. */
  readonly detail: string;
}

export interface HoopLegacyOriginStoryObjectiveView {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

export interface HoopLegacyOriginStoryOptionView {
  readonly id: HoopLegacyOriginStoryId;
  readonly title: string;
  readonly circumstances: string;
  readonly classificationLabel: string;
  readonly objectives: readonly HoopLegacyOriginStoryObjectiveView[];
}

export type HoopLegacyEraPlayerFace = Pick<
  PeakPlayerSeason,
  'playerId' | 'playerExternalId' | 'altIds'
>;

export interface HoopLegacyEraPlayerView extends HoopLegacyEraPlayerFace {
  readonly displayName: string;
  /** The exact roster season the headshot belongs to. */
  readonly seasonLabel: string;
  /** Short basketball reason this player represents the era. */
  readonly note: string;
}

export interface HoopLegacyEraTeamView {
  readonly franchiseId: string;
  readonly teamExternalId: string;
  readonly label: string;
  readonly abbreviation: string;
  readonly logoCandidates?: readonly string[];
  /** The league-format filler has no historical club mark. */
  readonly neutral?: boolean;
  readonly neutralLabel?: string | null;
}

export interface HoopLegacyEraArtworkView {
  readonly src: string;
  readonly alt: string;
}

export interface HoopLegacyEraOptionView {
  readonly id: string;
  /** Product label: 1990s, 2000s, 2010s, or Modern. */
  readonly label: string;
  /** The exact first playable season, as packaged. */
  readonly startingSeasonLabel: string;
  /** Every season the caller validated for this starting era. */
  readonly seasonLabels: readonly string[];
  /** One line describing what this league snapshot contains. */
  readonly description: string;
  /** Explains a supplemental league-format roster when one is present. */
  readonly supplementalNote?: string | null;
  readonly teams: readonly HoopLegacyEraTeamView[];
  readonly player?: HoopLegacyEraPlayerView | null;
  readonly artwork?: HoopLegacyEraArtworkView | null;
  readonly available?: boolean;
  readonly unavailableReason?: string | null;
}

export interface HoopLegacySetupErrorView {
  readonly message: string;
  readonly recoverable: boolean;
}

export interface HoopLegacyUniverseSetupViewProps {
  readonly eras: readonly HoopLegacyEraOptionView[];
  readonly selectedEraId: string | null;
  /** Used for team marks and the representative player's headshot. */
  readonly manifest: HoopRushManifest | null;
  /** Rise, Lab, and Origin Stories. Rise is the default when omitted. */
  readonly careerModes?: readonly HoopLegacyCareerModeView[];
  readonly selectedCareerMode?: HoopLegacyCareerModeId;
  /** Fictional starting builds for the Origin Stories path. */
  readonly stories?: readonly HoopLegacyOriginStoryOptionView[];
  readonly selectedStoryId?: HoopLegacyOriginStoryId | null;
  readonly selectedObjectiveIds?: readonly string[];
  readonly busy?: boolean;
  readonly busyLabel?: string;
  readonly error?: HoopLegacySetupErrorView | null;
  readonly onSelectEra: (eraId: string) => void;
  readonly onSelectCareerMode?: (mode: HoopLegacyCareerModeId) => void;
  readonly onSelectStory?: (storyId: HoopLegacyOriginStoryId) => void;
  readonly onToggleObjective?: (objectiveId: string) => void;
  readonly onContinue: HoopLegacySetupAction;
  readonly onRetry?: HoopLegacySetupAction;
  readonly onBack?: HoopLegacySetupAction;
}

export function hoopLegacyCareerModeLabel(mode: HoopLegacyCareerModeId): string {
  if (mode === 'lab') return 'The Lab';
  if (mode === 'origin-stories') return 'Origin Stories';
  return 'The Rise';
}

export function hoopLegacyEraSeasonCount(option: HoopLegacyEraOptionView): number {
  return option.seasonLabels.length;
}

export function hoopLegacyEraSeasonCountLabel(option: HoopLegacyEraOptionView): string {
  const count = hoopLegacyEraSeasonCount(option);
  return `${String(count)} ${count === 1 ? 'season' : 'seasons'} in era`;
}

/** A compact, exact summary of the packaged season labels. */
export function hoopLegacyEraSeasonRange(option: HoopLegacyEraOptionView): string {
  const first = option.seasonLabels[0];
  const last = option.seasonLabels[option.seasonLabels.length - 1];
  if (first === undefined) return option.startingSeasonLabel;
  if (last === undefined || last === first) return first;
  return `${first} – ${last}`;
}

export function hoopLegacySelectedEra(
  eras: readonly HoopLegacyEraOptionView[],
  selectedEraId: string | null,
): HoopLegacyEraOptionView | null {
  if (selectedEraId === null) return null;
  return eras.find((era) => era.id === selectedEraId) ?? null;
}
