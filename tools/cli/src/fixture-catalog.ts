export const FIXTURE_IDS = [
  'equal',
  'strong-medium',
  'strong-weak',
  'sens-shooting',
  'sens-creation',
  'sens-passing',
  'sens-turnovers',
  'sens-defense',
  'sens-rebounding',
  'sens-fouls',
  'sens-pace',
  'sens-shot-mix',
  'roles',
] as const;

export function listFixtureIds(): string[] {
  return [...FIXTURE_IDS];
}
