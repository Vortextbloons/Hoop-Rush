/** Broadcast primary/secondary team colors keyed by franchise id. */
export interface FranchiseColors {
  readonly primary: string;
  readonly secondary: string;
}

export const FRANCHISE_COLORS: Readonly<Record<string, FranchiseColors>> = {
  hawks: { primary: '#e03a3e', secondary: '#c1d32f' },
  celtics: { primary: '#007a33', secondary: '#ba9653' },
  nets: { primary: '#1a1a1a', secondary: '#ffffff' },
  hornets: { primary: '#00788c', secondary: '#1d1160' },
  bulls: { primary: '#ce1141', secondary: '#000000' },
  cavaliers: { primary: '#860038', secondary: '#fdbb30' },
  mavericks: { primary: '#00538c', secondary: '#b8a99a' },
  nuggets: { primary: '#0e2240', secondary: '#fec524' },
  pistons: { primary: '#c8102e', secondary: '#1d42ba' },
  warriors: { primary: '#1d428a', secondary: '#ffc72c' },
  rockets: { primary: '#ce1141', secondary: '#000000' },
  pacers: { primary: '#002d62', secondary: '#fdbb30' },
  clippers: { primary: '#c8102e', secondary: '#1d428a' },
  lakers: { primary: '#552583', secondary: '#fdb927' },
  grizzlies: { primary: '#5d76a9', secondary: '#12173f' },
  heat: { primary: '#98002e', secondary: '#f9a01b' },
  bucks: { primary: '#00471b', secondary: '#eee1c6' },
  timberwolves: { primary: '#0c2340', secondary: '#78be20' },
  pelicans: { primary: '#0c2340', secondary: '#c8102e' },
  knicks: { primary: '#f58426', secondary: '#006bb6' },
  thunder: { primary: '#007ac1', secondary: '#ef3b24' },
  magic: { primary: '#0077c0', secondary: '#c4ced4' },
  sixers: { primary: '#006bb6', secondary: '#ed174c' },
  suns: { primary: '#1d1160', secondary: '#e56020' },
  blazers: { primary: '#e03a3e', secondary: '#000000' },
  kings: { primary: '#5a2d81', secondary: '#63727a' },
  spurs: { primary: '#c4ced4', secondary: '#000000' },
  raptors: { primary: '#ce1141', secondary: '#000000' },
  jazz: { primary: '#002b5c', secondary: '#f9a01b' },
  wizards: { primary: '#002b5c', secondary: '#e31837' },
};

export function franchiseColorsOf(franchiseId: string): FranchiseColors | null {
  return FRANCHISE_COLORS[franchiseId] ?? null;
}

export function franchiseStyleOf(franchiseId: string): string | null {
  const colors = franchiseColorsOf(franchiseId);
  return colors === null
    ? null
    : `--bracket-team-primary:${colors.primary};--bracket-team-secondary:${colors.secondary}`;
}
