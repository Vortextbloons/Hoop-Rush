import { franchiseAbbreviation } from '@hoop-rush/data-contracts';
import { isDarkLogoTeam, teamColorsOf } from '../hot-seat/hot-seat-presentation.js';

/** Inline custom properties for team-tinted surfaces (hero, preview card, save rows). */
export function franchiseTeamVars(teamId: string | null | undefined): string {
  if (teamId === null || teamId === undefined) {
    return '--fu-team:#4c7ea8;--fu-team-2:#737b8a;--fu-team-text:#9ec5e6;--fu-team-ink:#f7f9fc;';
  }
  const { primary, secondary } = teamColorsOf(teamId);
  return `--fu-team:${primary};--fu-team-2:${secondary};--fu-team-text:color-mix(in oklab, ${primary} 58%, #f3f1eb);--fu-team-ink:${isDarkLogoTeam(teamId) ? '#090b0f' : '#f7f9fc'};`;
}

/** Team identity object for TeamLogo fallbacks and color-coded surfaces. */
export function franchiseTeamIdentity(teamId: string) {
  return {
    teamId,
    abbreviation: franchiseAbbreviation(teamId),
    colors: teamColorsOf(teamId),
  };
}

/** Compact franchise nickname for dense pickers ("Portland Trail Blazers" -> "Trail Blazers"). */
export function franchiseTeamNickname(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length <= 1) return name;
  const tail = words.slice(-2).join(' ');
  return tail.toLowerCase() === 'trail blazers' ? tail : (words.at(-1) ?? name);
}
