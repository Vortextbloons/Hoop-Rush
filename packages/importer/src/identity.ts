const PLAYER_NAME_CORRECTIONS: Readonly<Record<string, readonly [string, string]>> = {
  '2397': ['Yao', 'Ming'],
  '201146': ['Yi', 'Jianlian'],
  '2403': ['Nene', 'Hilario'],
  '1642905': ['Hansen', 'Yang'],
  '76353': ['Joe Barry', 'Carroll'],
};
export function canonicalPlayerName(
  externalId: string,
  firstName: string,
  lastName: string,
): readonly [string, string] {
  const corrected = PLAYER_NAME_CORRECTIONS[externalId];
  if (corrected !== undefined) return corrected;
  const firstTokens = firstName.trim().split(/\s+/).filter(Boolean);
  const lastTokens = lastName.trim().split(/\s+/).filter(Boolean);
  const boundary = firstTokens.at(-1)?.toLowerCase();
  if (
    firstTokens.length > 1 &&
    lastTokens.length > 1 &&
    boundary !== undefined &&
    lastTokens[0]?.toLowerCase() === boundary
  ) {
    return [firstName.trim(), lastTokens.slice(1).join(' ')];
  }
  return [firstName, lastName];
}
