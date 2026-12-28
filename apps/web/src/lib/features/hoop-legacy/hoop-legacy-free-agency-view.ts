import type {
  HoopLegacyUniverse,
  HoopRushManifest,
  PortraitLibrary,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyCareerSnapshot } from '@hoop-rush/application/hoop-legacy';
import { formatMillions } from '#lib/format.js';
import { hoopLegacyPositionLabel } from './hoop-legacy-builder-presenter.js';
import { hoopLegacyControlledPlayerStateOf } from './hoop-legacy-career-model.js';
import { hoopLegacyPortraitViewOf, hoopLegacyTeamViewOf } from './hoop-legacy-presenter.js';
import { ROLE_LABELS } from './hoop-legacy-view.js';
import type { HoopLegacySetupErrorView } from './hoop-legacy-setup-view.js';

export interface HoopLegacyFreeAgencyViewInput {
  readonly universe: HoopLegacyUniverse;
  readonly careerSnapshot: HoopLegacyCareerSnapshot;
  readonly manifest: HoopRushManifest | null;
  readonly portraitLibrary: PortraitLibrary | null;
  readonly selectedOfferId: string | null;
  readonly busy: boolean;
  readonly error: HoopLegacySetupErrorView | null;
}

function yearsLabel(years: number): string {
  return `${String(years)} year${years === 1 ? '' : 's'}`;
}

/**
 * Renders the saved veteran market the application returns from
 * `openHoopLegacyCareer` / `signHoopLegacyFreeAgent`. Offers stay exactly as
 * stored so the rendered card and the accepted command name the same terms.
 */
export function hoopLegacyFreeAgencyViewOf(input: HoopLegacyFreeAgencyViewInput) {
  const pending = input.careerSnapshot.pendingFreeAgency;
  if (pending === null) return null;
  const career = input.careerSnapshot.career;
  if (career === null) return null;
  const prospect = input.careerSnapshot.draft?.prospects.find(
    (candidate) => candidate.prospectId === career.controlledPlayerId,
  );
  const player = hoopLegacyControlledPlayerStateOf(
    input.universe,
    career,
    input.careerSnapshot.draft,
  );
  const selectedOfferId =
    pending.offers.find((offer) => offer.offerId === input.selectedOfferId)?.offerId ?? null;
  const offers = pending.offers.map((offer) => ({
    offerId: offer.offerId,
    team: hoopLegacyTeamViewOf(input.universe, offer.franchiseId, input.manifest),
    salaryLabel: formatMillions(offer.annualSalary),
    yearsLabel: yearsLabel(offer.yearsRemaining),
    roleLabel: ROLE_LABELS[offer.role.assignment],
    minutesLabel: `${String(offer.role.minutesPerGame)} min / game`,
    perkLabel: offer.perk === 'cap-breaker' ? 'One-time cap breaker' : null,
    selected: offer.offerId === selectedOfferId,
  }));
  const positionLabel = player.positions
    .map((position) => hoopLegacyPositionLabel(position))
    .join(' / ');
  const description =
    offers.length === 0
      ? `${pending.displayName} is ${String(pending.age)} with ${String(pending.overall)} OVR, but no team currently has an open roster spot. Reload the save to check the market again.`
      : `${pending.displayName} is ${String(pending.age)} with ${String(pending.overall)} OVR and no team. ${String(
          offers.length,
        )} club${offers.length === 1 ? ' has' : 's have'} a roster spot and a saved offer. Pick one contract to return to the court.`;
  return {
    seasonLabel: input.universe.seasonKey,
    displayName: pending.displayName,
    age: pending.age,
    overall: pending.overall,
    positionLabel: positionLabel === '' ? 'Position unavailable' : positionLabel,
    portrait: hoopLegacyPortraitViewOf(
      input.portraitLibrary,
      career.controlledPlayerId,
      pending.displayName,
      prospect?.portraitId ?? null,
    ),
    headline: 'Choose your next team',
    description,
    offers,
    selectedOfferId,
    canSign: selectedOfferId !== null && !input.busy,
    busy: input.busy,
    busyLabel: 'Signing the contract…',
    error: input.error,
  };
}

export type HoopLegacyFreeAgencyView = NonNullable<ReturnType<typeof hoopLegacyFreeAgencyViewOf>>;
export type HoopLegacyFreeAgentOfferView = HoopLegacyFreeAgencyView['offers'][number];
