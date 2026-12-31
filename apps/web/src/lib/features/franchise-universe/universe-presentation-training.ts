import type {
  UniverseOffseasonProgram,
  UniverseTrainingFocus,
  OffseasonContractOption,
  OffseasonContractType,
} from '@hoop-rush/data-contracts';

export function moraleTone(morale: number): 'positive' | 'accent' | 'negative' {
  if (morale >= 65) return 'positive';
  if (morale >= 45) return 'accent';
  return 'negative';
}

export function trainingFocusLabel(focus: UniverseTrainingFocus): string {
  switch (focus) {
    case 'shooting':
      return 'Shooting';
    case 'defense':
      return 'Defense';
    case 'playmaking':
      return 'Playmaking';
    case 'rebounding':
      return 'Rebounding';
    case 'athleticism':
      return 'Athleticism';
    case 'iq':
      return 'Basketball IQ';
  }
}

export function trainingFocusHint(focus: UniverseTrainingFocus): string {
  switch (focus) {
    case 'shooting':
      return 'Extra finishing, midrange and three-point work in every session.';
    case 'defense':
      return 'Slides, closeouts and shell drills — perimeter and interior work.';
    case 'playmaking':
      return 'Ball-handling and passing reps that sharpen offensive reads.';
    case 'rebounding':
      return 'Box-out circuits and pursuit work on both boards.';
    case 'athleticism':
      return 'Speed, vertical and strength work — the physical edge.';
    case 'iq':
      return 'Film, positioning and decision-making for both ends.';
  }
}

export function offseasonProgramLabel(program: UniverseOffseasonProgram): string {
  switch (program) {
    case 'skills':
      return 'Skills';
    case 'strength':
      return 'Strength';
    case 'recovery':
      return 'Recovery';
    case 'chemistry':
      return 'Chemistry';
  }
}

export function offseasonProgramHint(program: UniverseOffseasonProgram): string {
  switch (program) {
    case 'skills':
      return 'Shooting and IQ gains; lighter on the body.';
    case 'strength':
      return 'Athleticism and rebounding gains, with real soreness.';
    case 'recovery':
      return 'Engineered rest — slower gains, gentler aging curve.';
    case 'chemistry':
      return 'Team bonding that steadies morale through the summer.';
  }
}

export function contractTypeLabel(type: OffseasonContractType): string {
  switch (type) {
    case 'cap-space':
      return 'Cap space';
    case 'bird-rights':
      return 'Bird rights';
    case 'room-exception':
      return 'Room MLE';
    case 'full-mle':
      return 'Full MLE';
    case 'taxpayer-mle':
      return 'Taxpayer MLE';
    case 'veteran-minimum':
      return 'Vet min';
    case 'rookie-scale':
      return 'Rookie scale';
  }
}

export function optionTypeLabel(option: OffseasonContractOption): string {
  switch (option) {
    case 'team':
      return 'Team option';
    case 'player':
      return 'Player option';
    case 'early-termination':
      return 'Early termination';
    case 'none':
      return 'Fully guaranteed';
  }
}

export function negotiationStatusLabel(
  status:
    | 'meeting'
    | 'bid-live'
    | 'countered'
    | 'offer-sheet'
    | 'sign-and-trade'
    | 'matched'
    | 'won'
    | 'lost'
    | 'closed',
): string {
  switch (status) {
    case 'meeting':
      return 'Agent meeting';
    case 'bid-live':
      return 'Bid live';
    case 'countered':
      return 'Camp countered';
    case 'offer-sheet':
      return 'Offer sheet live';
    case 'sign-and-trade':
      return 'Sign-and-trade';
    case 'matched':
      return 'Matched by incumbent';
    case 'won':
      return 'Signed';
    case 'lost':
      return 'Lost';
    case 'closed':
      return 'Closed';
  }
}

/** Broadcast pitch dimensions, in the order the meeting room reads them. */
