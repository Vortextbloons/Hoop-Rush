import { modernRosterSchema, type ModernRoster } from '../modern-roster.ts';

export function parseModernRoster(value: unknown): ModernRoster {
  return modernRosterSchema.parse(value);
}
