export interface AwardSeal {
  readonly label: string;
  readonly pending: boolean;
}

export function majorAwardSeal(award: {
  readonly decided: boolean;
  readonly winner: unknown;
}): AwardSeal {
  if (!award.decided) return { label: 'Pending', pending: true };
  if (award.winner === null) return { label: 'No qualifier', pending: true };
  return { label: 'Winner', pending: false };
}

export function marginLabel(userPoints: number, opponentPoints: number): string {
  const margin = userPoints - opponentPoints;
  return margin > 0 ? `+${String(margin)}` : String(margin);
}

export interface StoryMoment {
  readonly when: string;
  readonly title: string;
  readonly detail: string;
}
