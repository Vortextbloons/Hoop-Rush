/**
 * Generic presentation helpers for shared broadcast report screens.
 * Modes map their own domain objects into these shapes; grading, history,
 * and simulation accounting stay with the owning mode.
 */

export interface AwardSeal {
  readonly label: string;
  readonly pending: boolean;
}

/** Seal shown on a major-award card from its decided/winner state. */
export function majorAwardSeal(award: {
  readonly decided: boolean;
  readonly winner: unknown;
}): AwardSeal {
  if (!award.decided) return { label: 'Pending', pending: true };
  if (award.winner === null) return { label: 'No qualifier', pending: true };
  return { label: 'Winner', pending: false };
}

/** Signed margin label, e.g. `+12`, `-4`, `0`. */
export function marginLabel(userPoints: number, opponentPoints: number): string {
  const margin = userPoints - opponentPoints;
  return margin > 0 ? `+${String(margin)}` : String(margin);
}

export interface StoryMoment {
  readonly when: string;
  readonly title: string;
  readonly detail: string;
}
